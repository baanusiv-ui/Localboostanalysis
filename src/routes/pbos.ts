/**
 * Paanagam Business OS (PBOS) — Unified Operational & Public Storefront Routes
 *
 * - pbosProtectedRouter (mounted at /api/v1/pbos):
 *     Strictly enforces requireAuth, verified backend role permissions, organisation scope,
 *     and fail-closed outlet isolation across all roles.
 *     Cashiers are explicitly blocked (403) from financial dashboards & restricted cash balances.
 *     Customers are explicitly blocked (403) from ALL internal business records.
 *
 * - pbosPublicRouter (mounted at /api/public/pbos):
 *     Unauthenticated public-facing Paanagam Café storefront endpoints (Tamil + English menu,
 *     live inventory availability, online ordering, privacy-protected order status & QR receipts).
 *     NEVER leaks internal costs, BOMs, staff data, or financial balances.
 */

import { reconcileBankBatch, reverseCanonicalBankBatch } from '../services/pbos-canonical-bank-settlement.ts';
import type { FinanceContext } from '../services/pbos-finance-scope.ts';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  canViewRestrictedFinancials,
  DEFAULT_PBOS_OUTLET_ID,
  hasPbosPermission,
  isInternalStaffRole,
  verifyOrganisationScope,
  verifyOutletAccess,
  type PbosPermission,
} from '../lib/pbos-rbac.ts';
import { PbosPersistenceError, resolvePbosPersistenceAdapter } from '../services/pbos-firestore-store.ts';
import { posWorkspace, holdCart, cancelHeldCart, refundCommercialBill, savePrinter, redactBillCosts } from '../services/pbos-pos-service.ts';
import {
  importBankStatement,
  matchBankSettlement,
  parseBankStatementCsv,
  revertBankMatch,
  saveBankAccount,
} from '../services/pbos-bank-reconciliation.ts';
import {
  openShift,
  getOrCreateActiveShift,
  closeShift,
  formatWhatsAppShiftClosingReport,
  DEFAULT_PETTY_CASH_FLOAT_PAISE,
  DEFAULT_OPENING_CASH_FLOAT_PAISE,
} from '../services/pbos-shift-service.ts';
import {
  recordPettyCashExpense,
  decidePettyCashExpense,
  recordDailyExpense,
  recordInvestmentTransaction,
  getGeneralLedger,
  getFinancialStatements,
  getGstComplianceReport,
  generateFinanceCsvExport,
} from '../services/pbos-finance-service.ts';
import {
  adjustInventoryAndSyncWebsite,
  confirmBillPayment,
  evaluateInactiveCustomersForWinBack,
  getPbosOperationalState,
  getPrivacyProtectedOrderStatus,
  getPrivacyProtectedReceipt,
  getPublicStorefrontPayload,
  ingestReviewAndAnalyzeSentiment,
  publishRecipeAndRecalculateBom,
  recordBillAndRunWorkflows,
  requestBillReceipt,
  recordPurchaseAndAddFifoLot,
  recordShiftClosing,
  retryFailedReceiptDispatches,
  submitPublicWebsiteOrder,
  syncOfflineBillsBatch,
  updatePosOrderStatus,
} from '../services/pbos-internal-workflows.ts';
import {
  approveMigrationCutover,
  createSourceBackupSnapshot,
  executeMigrationRun,
  getMigrationConsoleStatus,
  reconcileMigrationRun,
  rollbackMigrationRun,
  runMigrationPreflight,
  type MigrationSourceApp,
} from '../services/pbos-migration-service.ts';

function resolveRouteErrorStatus(err: any, fallbackStatus = 400): number {
  if (err instanceof PbosPersistenceError) return err.statusCode;
  if (typeof err?.statusCode === 'number' && err.statusCode >= 400) return err.statusCode;
  return fallbackStatus;
}

export function requirePbosPermission(permission: PbosPermission) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.memberRole) {
      return res.status(403).json({
        error: 'Forbidden: Verified workspace role is missing.',
        code: 'MISSING_VERIFIED_ROLE',
      });
    }
    const role = req.memberRole;
    if (!isInternalStaffRole(role)) {
      return res.status(403).json({
        error: 'Forbidden: Customers cannot access internal PBOS business records.',
        code: 'CUSTOMER_INTERNAL_ACCESS_DENIED',
      });
    }
    if (!hasPbosPermission(role, permission)) {
      return res.status(403).json({
        error: `Forbidden: Role '${role}' lacks required permission '${permission}'.`,
        code: 'PBOS_PERMISSION_DENIED',
        requiredPermission: permission,
      });
    }

    if (req.organisationId !== undefined) {
      const orgCheck = verifyOrganisationScope({
        requestedOrganisationId:
          (req.headers['x-organisation-id'] as string | undefined) ||
          (req.query?.organisationId as string | undefined) ||
          req.body?.organisationId,
        verifiedOrganisationId: req.organisationId,
      });
      if (!orgCheck.allowed) {
        return res.status(403).json({
          error: orgCheck.reason || 'Forbidden: Organisation scope violation.',
          code: 'ORGANISATION_SCOPE_DENIED',
        });
      }
    }

    const requestedOutlet = String(
      req.headers['x-outlet-id'] ||
        req.query?.outletId ||
        req.body?.outletId ||
        DEFAULT_PBOS_OUTLET_ID
    );
    const outletCheck = verifyOutletAccess({
      role,
      requestedOutletId: requestedOutlet,
      assignedOutletIds: req.assignedOutletIds,
      authorizedOutletIds: req.authorizedOutletIds,
    });
    if (!outletCheck.allowed) {
      return res.status(403).json({
        error: outletCheck.reason || 'Forbidden: Outlet access denied.',
        code: 'OUTLET_ISOLATION_DENIED',
      });
    }
    req.outletId = outletCheck.outletId;
    next();
  };
}

export const pbosProtectedRouter = Router();
pbosProtectedRouter.use(requireAuth);
/** Canonical writes are opt-in until historical ownership and ledger migration are verified. */
export function canonicalFinanceContext(req: AuthRequest): FinanceContext {
  if (process.env.PBOS_CANONICAL_FINANCE_ENABLED !== '1') throw new PbosPersistenceError('CANONICAL_FINANCE_DISABLED','Canonical finance is not enabled',503);
  const orgId = req.organisationId;
  if (typeof orgId !== 'number' || !Number.isSafeInteger(orgId) || !req.user?.uid || !req.outletId || !req.memberRole) throw new PbosPersistenceError('FINANCE_SCOPE_DENIED','Verified finance scope required',403);
  return {orgId,outletId:req.outletId,uid:req.user.uid,role:req.memberRole,assignedOutletIds:req.assignedOutletIds,authorizedOutletIds:req.authorizedOutletIds};
}
pbosProtectedRouter.post('/finance/canonical/bank-settlements', requirePbosPermission('finance:reconcile'), async (req: AuthRequest,res) => {
  try { const c=canonicalFinanceContext(req); res.status(201).json(await reconcileBankBatch(resolvePbosPersistenceAdapter(req.idToken),c,req.body ?? {})); }
  catch(err:any){res.status(resolveRouteErrorStatus(err,500)).json({error:err.message,code:err.code});}
});
pbosProtectedRouter.post('/finance/canonical/bank-settlements/:id/reverse', requirePbosPermission('finance:reconcile'), async (req: AuthRequest,res) => {
  try { const c=canonicalFinanceContext(req); res.json(await reverseCanonicalBankBatch(resolvePbosPersistenceAdapter(req.idToken),c,String(req.params.id),req.body?.reason)); }
  catch(err:any){res.status(resolveRouteErrorStatus(err,500)).json({error:err.message,code:err.code});}
});

pbosProtectedRouter.get('/pos/bank-reconciliation', requirePbosPermission('finance:reconcile'), async (req: AuthRequest, res) => {
  try {
    const adapter = resolvePbosPersistenceAdapter(req.idToken);
    res.json({
      transactions: (await adapter.queryDocs('pbosBankTransactions', { field: 'outletId', value: req.outletId! })).map((row) => row.data),
      accounts: (await adapter.queryDocs('pbosBankAccounts', { field: 'outletId', value: req.outletId! })).map((row) => row.data),
    });
  } catch (err: any) { res.status(resolveRouteErrorStatus(err, 503)).json({ error: err.message }); }
});
pbosProtectedRouter.post('/pos/bank-statement', requirePbosPermission('finance:reconcile'), async (req: AuthRequest, res) => {
  try { res.json(await importBankStatement(resolvePbosPersistenceAdapter(req.idToken), req.outletId!, req.user!.uid, req.body?.rows)); }
  catch (err: any) { res.status(resolveRouteErrorStatus(err, 400)).json({ error: err.message, code: err.code }); }
});
pbosProtectedRouter.post('/pos/bank-statement/parse-csv', requirePbosPermission('finance:reconcile'), async (req: AuthRequest, res) => {
  try {
    const rows = parseBankStatementCsv(String(req.body?.csvText || ''), String(req.body?.bankAccountId || ''));
    res.json({ ok: true, rows, count: rows.length });
  } catch (err: any) { res.status(resolveRouteErrorStatus(err, 400)).json({ error: err.message, code: err.code }); }
});
pbosProtectedRouter.post('/pos/bank-match', requirePbosPermission('finance:reconcile'), async (req: AuthRequest, res) => {
  try {
    const feePaise = Number.isSafeInteger(req.body?.feePaise) ? Number(req.body?.feePaise) : undefined;
    res.json(await matchBankSettlement(resolvePbosPersistenceAdapter(req.idToken), req.outletId!, req.user!.uid, req.body?.statementId, req.body?.billIds, { feePaise }));
  } catch (err: any) { res.status(resolveRouteErrorStatus(err, 400)).json({ error: err.message, code: err.code }); }
});
pbosProtectedRouter.post('/pos/bank-unmatch', requirePbosPermission('finance:reconcile'), async (req: AuthRequest, res) => {
  try {
    res.json(
      await revertBankMatch(
        resolvePbosPersistenceAdapter(req.idToken),
        req.outletId!,
        req.user!.uid,
        req.body?.statementId,
        String(req.body?.reason ?? req.body?.reversalReason ?? '')
      )
    );
  } catch (err: any) { res.status(resolveRouteErrorStatus(err, 400)).json({ error: err.message, code: err.code }); }
});
pbosProtectedRouter.post('/pos/bank-accounts', requirePbosPermission('finance:reconcile'), async (req: AuthRequest, res) => {
  try {
    const account = await saveBankAccount(resolvePbosPersistenceAdapter(req.idToken), {
      outletId: req.outletId!,
      accountNumber: req.body?.accountNumber,
      bankName: req.body?.bankName,
      ifscCode: req.body?.ifscCode,
      branchName: req.body?.branchName,
      accountType: req.body?.accountType,
      active: req.body?.active,
      createdByUid: req.user!.uid,
    });
    res.status(201).json({ ok: true, account });
  } catch (err: any) { res.status(resolveRouteErrorStatus(err, 400)).json({ error: err.message, code: err.code }); }
});

pbosProtectedRouter.get('/pos/workspace', requirePbosPermission('billing:read'), async (req: AuthRequest, res) => {
  try { res.json(await posWorkspace(resolvePbosPersistenceAdapter(req.idToken), req.outletId!)); }
  catch (err: any) { res.status(resolveRouteErrorStatus(err, 503)).json({ error: err.message, code: err.code }); }
});
pbosProtectedRouter.post('/pos/held', requirePbosPermission('billing:create'), async (req: AuthRequest, res) => {
  try { res.status(201).json({ held: await holdCart(resolvePbosPersistenceAdapter(req.idToken), req.outletId!, req.user!.uid, req.body) }); }
  catch (err: any) { res.status(resolveRouteErrorStatus(err, 400)).json({ error: err.message, code: err.code }); }
});
pbosProtectedRouter.delete('/pos/held/:id', requirePbosPermission('billing:create'), async (req: AuthRequest, res) => {
  try { await cancelHeldCart(resolvePbosPersistenceAdapter(req.idToken), req.outletId!, req.params.id, req.user!.uid); res.json({ ok: true }); }
  catch (err: any) { res.status(resolveRouteErrorStatus(err, 400)).json({ error: err.message, code: err.code }); }
});
pbosProtectedRouter.post('/pos/refunds', requirePbosPermission('finance:reconcile'), async (req: AuthRequest, res) => {
  try { res.json({ record: await refundCommercialBill(resolvePbosPersistenceAdapter(req.idToken), req.outletId!, req.user!.uid, req.body) }); }
  catch (err: any) { res.status(resolveRouteErrorStatus(err, 400)).json({ error: err.message, code: err.code }); }
});
pbosProtectedRouter.put('/pos/printer', requirePbosPermission('billing:print_receipt'), async (req: AuthRequest, res) => {
  try { res.json({ config: await savePrinter(resolvePbosPersistenceAdapter(req.idToken), req.outletId!, req.body) }); }
  catch (err: any) { res.status(resolveRouteErrorStatus(err, 400)).json({ error: err.message, code: err.code }); }
});
pbosProtectedRouter.post('/pos/receipt-request', requirePbosPermission('billing:print_receipt'), async (req: AuthRequest, res) => {
  try { const result = await requestBillReceipt({ adapter: resolvePbosPersistenceAdapter(req.idToken), outletId: req.outletId!,
    billId: req.body?.billId, customerPhone: req.body?.customerPhone, consent: req.body?.consent === true, recordedByUid: req.user!.uid });
    res.json({ delivery: result.receiptDelivery }); }
  catch (err: any) { res.status(resolveRouteErrorStatus(err, 400)).json({ error: err.message, code: err.code }); }
});

// 1. Unified PBOS Operational Overview (role-filtered: strips financial balances for non-finance roles!)
pbosProtectedRouter.get('/overview', async (req: AuthRequest, res: Response) => {
  try {
    if (!req.memberRole) {
      return res.status(403).json({ error: 'Forbidden: Verified workspace role required.' });
    }
    const role = req.memberRole;
    if (!isInternalStaffRole(role)) {
      return res.status(403).json({
        error: 'Forbidden: Customers cannot access internal PBOS operational overview.',
        code: 'CUSTOMER_INTERNAL_ACCESS_DENIED',
      });
    }
    const outletId = String(
      req.headers['x-outlet-id'] || req.query?.outletId || DEFAULT_PBOS_OUTLET_ID
    );
    const outletCheck = verifyOutletAccess({
      role,
      requestedOutletId: outletId,
      assignedOutletIds: req.assignedOutletIds,
      authorizedOutletIds: req.authorizedOutletIds,
    });
    if (!outletCheck.allowed) {
      return res.status(403).json({ error: outletCheck.reason, code: 'OUTLET_ISOLATION_DENIED' });
    }

    const state = await getPbosOperationalState(outletCheck.outletId, { idToken: req.idToken });
    const canSeeFinance = canViewRestrictedFinancials(role);

    res.json({
      ok: true,
      application: 'Paanagam Business OS (PBOS)',
      outletId: state.outletId,
      storageDriver: state.storageDriver,
      role,
      canViewRestrictedFinancials: canSeeFinance,
      catalog: canSeeFinance
        ? state.catalog
        : state.catalog.map(({ unitCostInr: _c, grossMarginPct: _m, ...safe }) => safe),
      ordersCount: state.orders.length,
      activeOrdersCount: state.orders.filter(
        (o) => !['completed', 'cancelled'].includes(o.status)
      ).length,
      lowStockCount: state.inventory.filter((i) => i.totalQuantity <= i.reorderThreshold).length,
      publishedRecipesCount: state.recipes.filter((r) => r.status === 'published').length,
      loyaltyMembersCount: state.loyaltyCustomers.length,
      winBackEligibleCount: state.winBackRecommendations.length,
      reviewsCount: state.reviews.length,
      recentWorkflows: canSeeFinance ? state.workflowLogs.slice(0, 20) : state.workflowLogs.slice(0, 20).map(
        ({ executionId, workflow, status, executedAt }) => ({ executionId, workflow, status, executedAt })
      ),
      // Strictly omit revenue, GST, and cash balances when role is Cashier, Kitchen, or Marketing
      analytics: canSeeFinance ? state.analytics : null,
    });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 500)).json({
      error: err?.message || 'Unable to load PBOS overview.',
    });
  }
});

// 2. POS Billing, Payment Confirmation, Bill QR & Offline Sync
pbosProtectedRouter.get('/bills', requirePbosPermission('billing:read'), async (req: AuthRequest, res: Response) => {
  try {
    const outletId = req.outletId!;
    const state = await getPbosOperationalState(outletId, { idToken: req.idToken });
    res.json({ ok: true, outletId, bills: state.bills.slice(0, 100).map((b) => canViewRestrictedFinancials(req.memberRole) ? b : redactBillCosts(b)) });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Unable to load bills.' });
  }
});

pbosProtectedRouter.post('/bills', requirePbosPermission('billing:create'), async (req: AuthRequest, res: Response) => {
  try {
    if (req.body?.actorUid && req.body.actorUid !== req.user!.uid) return res.status(403).json({ error: 'Billing session changed. Recover this capture under its original user.' });
    const outletId = req.outletId!;
    const rawStatus = req.body?.paymentStatus;
    if (rawStatus !== undefined && rawStatus !== 'confirmed' && rawStatus !== 'pending') {
      return res.status(400).json({ error: "paymentStatus must be 'confirmed' or 'pending'." });
    }
    const paymentStatus: 'confirmed' | 'pending' = rawStatus === 'pending' ? 'pending' : 'confirmed';

    const result = await recordBillAndRunWorkflows({
      outletId,
      orderId: req.body?.orderId || null,
      sourceChannel: req.body?.sourceChannel || 'pos_counter',
      paymentMode: req.body?.paymentMode,
      paymentStatus,
      paymentReference: req.body?.paymentReference || null,
      customerName: req.body?.customerName,
      customerPhone: req.body?.customerPhone,
      whatsappOptIn: Boolean(req.body?.whatsappOptIn),
      // Counter clients select catalog SKUs; server owns pricing and tax rates.
      items: Array.isArray(req.body?.items) ? req.body.items.map((item: any) => ({ sku: item?.sku, qty: item?.qty })) : [],
      idempotencyKey: req.body?.idempotencyKey,
      clientReference: req.body?.clientReference,
      createdByRole: req.memberRole!,
      createdByUid: req.user!.uid,
      commercial: req.body?.commercial,
      shiftId: req.body?.shiftId || null,
      offlineCreatedAt: req.body?.offlineCreatedAt || null,
      idToken: req.idToken,
    });

    const canSeeFinance = canViewRestrictedFinancials(req.memberRole);
    res.status(result.duplicate ? 200 : 201).json({
      ok: true,
      duplicate: result.duplicate,
      bill: canSeeFinance ? result.bill : redactBillCosts(result.bill),
      receiptDelivery: result.receiptDelivery,
      loyaltyProfile: result.loyaltyProfile,
      rewardIssued: result.rewardIssued,
      workflowsTriggered: canSeeFinance ? result.workflowsTriggered : result.workflowsTriggered.map(({ executionId, workflow, status, executedAt }) => ({ executionId, workflow, status, executedAt })),
      analytics: canSeeFinance ? result.analytics : null,
    });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 400)).json({
      error: err?.message || 'Unable to record bill.',
      code: err?.code,
    });
  }
});

pbosProtectedRouter.post(
  '/bills/:billId/confirm-payment',
  requirePbosPermission('billing:create'),
  async (req: AuthRequest, res: Response) => {
    try {
      const outletId = req.outletId!;
      const result = await confirmBillPayment({
        tenders: req.body?.tenders,
        billId: req.params.billId,
        outletId,
        paymentMode: req.body?.paymentMode,
        paymentReference: req.body?.paymentReference,
        customerPhone: req.body?.customerPhone,
        whatsappOptIn: req.body?.whatsappOptIn,
        idToken: req.idToken,
      });
      const canSeeFinance = canViewRestrictedFinancials(req.memberRole);
      res.json({
        ok: true,
        bill: canSeeFinance ? result.bill : redactBillCosts(result.bill),
        receiptDelivery: result.receiptDelivery,
        loyaltyProfile: result.loyaltyProfile,
        workflowsTriggered: canSeeFinance ? result.workflowsTriggered : result.workflowsTriggered.map(({ executionId, workflow, status, executedAt }) => ({ executionId, workflow, status, executedAt })),
        analytics: canSeeFinance ? result.analytics : null,
      });
    } catch (err: any) {
      res.status(resolveRouteErrorStatus(err, 400)).json({
        error: err?.message || 'Unable to confirm payment.',
        code: err?.code,
      });
    }
  }
);

pbosProtectedRouter.post(
  '/bills/offline-sync',
  requirePbosPermission('billing:offline_sync'),
  async (req: AuthRequest, res: Response) => {
    try {
      const outletId = req.outletId!;
      const offlineBills = Array.isArray(req.body?.offlineBills) ? req.body.offlineBills.map((bill: any) => ({
        ...bill,
        items: Array.isArray(bill?.items) ? bill.items.map((item: any) => ({ sku: item?.sku, qty: item?.qty })) : [],
      })) : [];
      const result = await syncOfflineBillsBatch({
        createdByUid: req.user!.uid,
        outletId,
        createdByRole: req.memberRole!,
        offlineBills,
        idToken: req.idToken,
      });
      res.json({ ok: true, outletId, ...result, bills: result.bills.map((b) => canViewRestrictedFinancials(req.memberRole) ? b : redactBillCosts(b)) });
    } catch (err: any) {
      res.status(resolveRouteErrorStatus(err, 400)).json({
        error: err?.message || 'Offline POS sync failed.',
        code: err?.code,
      });
    }
  }
);

pbosProtectedRouter.post(
  '/events/retry',
  requirePbosPermission('automations:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const outletId = req.outletId!;
      const result = await retryFailedReceiptDispatches({
        outletId,
        idToken: req.idToken,
      });
      res.json({ ok: true, outletId, ...result });
    } catch (err: any) {
      res.status(resolveRouteErrorStatus(err, 500)).json({
        error: err?.message || 'Retry processing failed.',
      });
    }
  }
);

// 3. Live Orders & KDS
pbosProtectedRouter.get('/orders', requirePbosPermission('orders:read'), async (req: AuthRequest, res: Response) => {
  try {
    const outletId = req.outletId!;
    const state = await getPbosOperationalState(outletId, { idToken: req.idToken });
    res.json({ ok: true, outletId, orders: state.orders.slice(0, 100) });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Unable to load orders.' });
  }
});

pbosProtectedRouter.post(
  '/orders/:orderId/status',
  requirePbosPermission('orders:confirm'),
  async (req: AuthRequest, res: Response) => {
    try {
      const nextStatus = String(req.body?.status || '').trim();
      if (!['confirmed', 'preparing', 'ready', 'completed', 'cancelled'].includes(nextStatus)) {
        return res.status(400).json({ error: 'Invalid order status.' });
      }
      const result = await updatePosOrderStatus({
        outletId: req.outletId!,
        orderId: req.params.orderId,
        nextStatus: nextStatus as any,
        note: req.body?.note,
        idToken: req.idToken,
      });
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(resolveRouteErrorStatus(err, 404)).json({ error: err?.message || 'Order not found.' });
    }
  }
);

// 4. FIFO Inventory, Purchases & Expiry -> Live Website Sync
pbosProtectedRouter.get('/inventory', requirePbosPermission('inventory:read'), async (req: AuthRequest, res: Response) => {
  try {
    const outletId = req.outletId!;
    const state = await getPbosOperationalState(outletId, { idToken: req.idToken });
    res.json({
      ok: true,
      outletId,
      inventory: state.inventory,
      purchases: state.purchases,
      catalog: state.catalog,
    });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Unable to load inventory.' });
  }
});

pbosProtectedRouter.post(
  '/inventory/adjust',
  requirePbosPermission('inventory:write'),
  async (req: AuthRequest, res: Response) => {
    try {
      const outletId = req.outletId!;
      const result = await adjustInventoryAndSyncWebsite({
        outletId,
        ingredientCode: String(req.body?.ingredientCode || ''),
        quantityDelta: Number(req.body?.quantityDelta || 0),
        unitCostInr: req.body?.unitCostInr !== undefined ? Number(req.body.unitCostInr) : undefined,
        expiryDate: req.body?.expiryDate,
        lotId: req.body?.lotId,
        idToken: req.idToken,
      });
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Inventory update failed.' });
    }
  }
);

pbosProtectedRouter.post(
  '/purchases',
  requirePbosPermission('inventory:write'),
  async (req: AuthRequest, res: Response) => {
    try {
      const outletId = req.outletId!;
      const result = await recordPurchaseAndAddFifoLot({
        outletId,
        ingredientCode: String(req.body?.ingredientCode || ''),
        quantityPurchased: Number(req.body?.quantityPurchased || 0),
        unitCostInr: Number(req.body?.unitCostInr || 0),
        supplierName: String(req.body?.supplierName || ''),
        invoiceRef: String(req.body?.invoiceRef || ''),
        expiryDate: String(
          req.body?.expiryDate || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)
        ),
        lotId: req.body?.lotId,
        recordedByRole: req.memberRole!,
        idToken: req.idToken,
      });
      res.status(201).json({ ok: true, ...result });
    } catch (err: any) {
      res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Purchase recording failed.' });
    }
  }
);

// 5. Recipes, BOM Costing & SOP
pbosProtectedRouter.get('/recipes', requirePbosPermission('recipes_sop:read'), async (req: AuthRequest, res: Response) => {
  try {
    const outletId = req.outletId!;
    const state = await getPbosOperationalState(outletId, { idToken: req.idToken });
    const canSeeCost = canViewRestrictedFinancials(req.memberRole);
    res.json({
      ok: true,
      outletId,
      recipes: canSeeCost
        ? state.recipes
        : state.recipes.map(({ calculatedUnitCostInr: _c, grossMarginPct: _m, ...safe }) => safe),
    });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Unable to load recipes.' });
  }
});

pbosProtectedRouter.post(
  '/recipes/publish',
  requirePbosPermission('recipes_sop:publish'),
  async (req: AuthRequest, res: Response) => {
    try {
      const outletId = req.outletId!;
      const result = await publishRecipeAndRecalculateBom({
        outletId,
        sku: String(req.body?.sku || ''),
        productName: req.body?.productName,
        tamilName: req.body?.tamilName,
        prepMinutes: req.body?.prepMinutes,
        sopStepsEn: req.body?.sopStepsEn,
        sopStepsTa: req.body?.sopStepsTa,
        trainingChecklist: req.body?.trainingChecklist,
        approvedImageUrl: req.body?.approvedImageUrl,
        bomIngredients: req.body?.bomIngredients || [],
        idToken: req.idToken,
      });
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Recipe publish failed.' });
    }
  }
);

// 6. Finance Dashboard & Restricted Cash Balances — STRICTLY BLOCKED FOR CASHIERS, KITCHEN, MARKETING, CUSTOMERS
pbosProtectedRouter.get(
  '/finance/summary',
  requirePbosPermission('finance:read'),
  requirePbosPermission('finance:cash_balances'),
  async (req: AuthRequest, res: Response) => {
    try {
      const outletId = req.outletId!;
      const state = await getPbosOperationalState(outletId, { idToken: req.idToken });
      res.json({
        ok: true,
        outletId,
        analytics: state.analytics,
        shiftClosings: state.shiftClosings.slice(0, 30),
        gstBreakdown: {
          taxableSalesInr:
            Math.round((state.analytics.confirmedRevenueInr - state.analytics.totalGstInr) * 100) /
            100,
          cgstInr: Math.round((state.analytics.totalGstInr / 2) * 100) / 100,
          sgstInr: Math.round((state.analytics.totalGstInr / 2) * 100) / 100,
          totalGstInr: state.analytics.totalGstInr,
        },
        restrictedCashBalances: {
          expectedCashDrawerInr: state.analytics.cashSalesInr,
          upiSettlementInr: state.analytics.upiSalesInr,
          cardSettlementInr: state.analytics.cardSalesInr,
        },
      });
    } catch (err: any) {
      res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Unable to load finance summary.' });
    }
  }
);

// 7. Shifts Management & Blind Cashier Closing
pbosProtectedRouter.post('/shifts/open', requirePbosPermission('staff_operations:shift_close'), async (req: AuthRequest, res) => {
  try {
    const adapter = resolvePbosPersistenceAdapter(req.idToken);
    const shift = await openShift(adapter, {
      outletId: req.outletId!,
      cashierUid: req.user!.uid,
      cashierName: String(req.user?.name || req.user?.email || 'Cashier'),
      deviceId: req.body?.deviceId,
      openingCashPaise: req.body?.openingCashPaise,
      openingPettyCashPaise: req.body?.openingPettyCashPaise,
    });
    res.status(201).json({ ok: true, shift });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Failed to open shift.' });
  }
});

pbosProtectedRouter.get('/shifts/active', requirePbosPermission('staff_operations:shift_close'), async (req: AuthRequest, res) => {
  try {
    const adapter = resolvePbosPersistenceAdapter(req.idToken);
    const shift = await getOrCreateActiveShift(
      adapter,
      req.outletId!,
      req.user!.uid,
      String(req.user?.name || req.user?.email || 'Cashier')
    );
    res.json({ ok: true, shift });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Failed to retrieve active shift.' });
  }
});

pbosProtectedRouter.get('/shifts', requirePbosPermission('staff_operations:read'), async (req: AuthRequest, res) => {
  try {
    const adapter = resolvePbosPersistenceAdapter(req.idToken);
    const shifts = (await adapter.queryDocs('pbosShifts', { field: 'outletId', value: req.outletId! }))
      .map((d) => d.data)
      .sort((a: any, b: any) => Date.parse(b.openedAt || '') - Date.parse(a.openedAt || ''));
    res.json({ ok: true, shifts: shifts.slice(0, 100) });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Failed to list shifts.' });
  }
});

pbosProtectedRouter.post(
  '/shifts/close',
  requirePbosPermission('staff_operations:shift_close'),
  async (req: AuthRequest, res: Response) => {
    try {
      const outletId = req.outletId!;
      const adapter = resolvePbosPersistenceAdapter(req.idToken);
      const cashierUid = req.user!.uid;
      const cashierName = String(req.user?.name || req.user?.email || 'Cashier');

      let targetShiftId = String(req.body?.shiftId || '').trim();
      if (!targetShiftId) {
        const active = await getOrCreateActiveShift(adapter, outletId, cashierUid, cashierName);
        targetShiftId = active.id;
      }

      let denominations = req.body?.denominations;
      if (!denominations || typeof denominations !== 'object') {
        const declaredCashInr = Number(req.body?.declaredCashInr || 0);
        const totalPaise = Math.max(0, Math.round(declaredCashInr * 100));
        denominations = {
          500: Math.floor(totalPaise / 50000),
          200: 0,
          100: 0,
          50: 0,
          20: 0,
          10: 0,
          coinsPaise: totalPaise % 50000,
        };
      }

      const countedPettyCashPaise = Number.isSafeInteger(Number(req.body?.countedPettyCashPaise))
        ? Math.round(Number(req.body?.countedPettyCashPaise))
        : Math.round(Number(req.body?.countedPettyCashInr || 0) * 100);

      const closingResult = await closeShift(adapter, {
        shiftId: targetShiftId,
        outletId,
        cashierUid,
        cashierName,
        denominations,
        countedPettyCashPaise,
        configuredPettyFloatPaise: req.body?.configuredPettyFloatPaise,
      });

      const waReport = formatWhatsAppShiftClosingReport(closingResult.managementReport);
      try {
        await adapter.setDoc('pbosInternalEvents', `wa_shift_${closingResult.closedShift.id}`, {
          workflow: 'shift_closing_whatsapp_report',
          outletId,
          reportText: waReport,
          shiftId: closingResult.closedShift.id,
          createdAt: new Date().toISOString(),
        });
      } catch (waErr) {
        console.warn('[PBOS] Shift closing WhatsApp report event error:', waErr);
      }

      if (!canViewRestrictedFinancials(req.memberRole)) {
        return res.status(201).json({
          ok: true,
          blindSubmission: true,
          cashierView: closingResult.cashierView,
          closedShift: closingResult.closedShift,
          shiftId: closingResult.closedShift.id,
          message: 'Shift closed successfully. Count recorded blindly and cash variance computed.',
        });
      }

      res.status(201).json({
        ok: true,
        blindSubmission: false,
        closedShift: closingResult.closedShift,
        managementReport: closingResult.managementReport,
        cashierView: closingResult.cashierView,
        whatsappReport: waReport,
      });
    } catch (err: any) {
      res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Shift closing failed.' });
    }
  }
);

// 8. Petty Cash Vouchers
pbosProtectedRouter.post('/finance/petty-cash', requirePbosPermission('staff_operations:shift_close'), async (req: AuthRequest, res) => {
  try {
    const adapter = resolvePbosPersistenceAdapter(req.idToken);
    const expense = await recordPettyCashExpense(adapter, {
      outletId: req.outletId!,
      shiftId: req.body?.shiftId,
      voucherNumber: req.body?.voucherNumber,
      category: req.body?.category,
      payee: req.body?.payee,
      description: req.body?.description,
      amountPaise: Number(req.body?.amountPaise ?? Math.round(Number(req.body?.amountInr || 0) * 100)),
      supportingEvidenceUrl: req.body?.supportingEvidenceUrl,
      createdByUid: req.user!.uid,
      createdByName: String(req.user?.name || req.user?.email || 'Cashier'),
    });
    res.status(201).json({ ok: true, expense });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Failed to record petty cash voucher.' });
  }
});

pbosProtectedRouter.get('/finance/petty-cash', requirePbosPermission('staff_operations:read'), async (req: AuthRequest, res) => {
  try {
    const adapter = resolvePbosPersistenceAdapter(req.idToken);
    const expenses = (await adapter.queryDocs('pbosPettyCashExpenses', { field: 'outletId', value: req.outletId! }))
      .map((d) => d.data)
      .sort((a: any, b: any) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));
    res.json({ ok: true, expenses: expenses.slice(0, 150) });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Failed to list petty cash expenses.' });
  }
});

pbosProtectedRouter.post('/finance/petty-cash/:id/decide', requirePbosPermission('staff_operations:manage'), async (req: AuthRequest, res) => {
  try {
    const adapter = resolvePbosPersistenceAdapter(req.idToken);
    const decision = req.body?.decision === 'REJECTED' ? 'REJECTED' : 'APPROVED';
    const expense = await decidePettyCashExpense(adapter, {
      outletId: req.outletId!,
      expenseId: req.params.id,
      decision,
      approvedBy: String(req.user?.name || req.user?.email || 'Manager'),
    });
    res.json({ ok: true, expense });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Failed to decide petty cash expense.' });
  }
});

// 9. Daily Expenses Register
pbosProtectedRouter.post('/finance/daily-expenses', requirePbosPermission('finance:reconcile'), async (req: AuthRequest, res) => {
  try {
    const adapter = resolvePbosPersistenceAdapter(req.idToken);
    const expense = await recordDailyExpense(adapter, {
      outletId: req.outletId!,
      category: req.body?.category || 'HOUSEKEEPING',
      description: req.body?.description || 'Operating expense',
      payee: req.body?.payee || 'Vendor',
      amountPaise: Number(req.body?.amountPaise ?? Math.round(Number(req.body?.amountInr || 0) * 100)),
      paymentAccountCode: req.body?.paymentAccountCode,
      sourceRef: req.body?.sourceRef,
      approvedBy: String(req.user?.name || req.user?.email || 'Manager'),
    });
    res.status(201).json({ ok: true, expense });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Failed to record daily expense.' });
  }
});

pbosProtectedRouter.get('/finance/daily-expenses', requirePbosPermission('finance:read'), async (req: AuthRequest, res) => {
  try {
    const adapter = resolvePbosPersistenceAdapter(req.idToken);
    const expenses = (await adapter.queryDocs('pbosDailyExpenses', { field: 'outletId', value: req.outletId! }))
      .map((d) => d.data)
      .sort((a: any, b: any) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));
    res.json({ ok: true, expenses: expenses.slice(0, 150) });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Failed to list daily expenses.' });
  }
});

// 10. Investments & Capital
pbosProtectedRouter.post('/finance/investments', requirePbosPermission('settings:governance'), async (req: AuthRequest, res) => {
  try {
    const adapter = resolvePbosPersistenceAdapter(req.idToken);
    const investment = await recordInvestmentTransaction(adapter, {
      outletId: req.outletId!,
      investorName: req.body?.investorName,
      type: req.body?.type,
      ownershipPercent: req.body?.ownershipPercent,
      principalPaise: Number(req.body?.principalPaise ?? Math.round(Number(req.body?.principalInr || 0) * 100)),
      interestRatePercent: req.body?.interestRatePercent,
      depositAccountCode: req.body?.depositAccountCode,
      postedByUid: req.user!.uid,
    });
    res.status(201).json({ ok: true, investment });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Failed to record investment.' });
  }
});

pbosProtectedRouter.get('/finance/investments', requirePbosPermission('finance:read'), async (req: AuthRequest, res) => {
  try {
    const adapter = resolvePbosPersistenceAdapter(req.idToken);
    const investments = (await adapter.queryDocs('pbosInvestments', { field: 'outletId', value: req.outletId! }))
      .map((d) => d.data)
      .sort((a: any, b: any) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));
    res.json({ ok: true, investments });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Failed to list investments.' });
  }
});

// 11. General Ledger, Financial Statements, GST Compliance & CSV Exports
pbosProtectedRouter.get('/finance/general-ledger', requirePbosPermission('finance:read'), async (req: AuthRequest, res) => {
  try {
    const adapter = resolvePbosPersistenceAdapter(req.idToken);
    const gl = await getGeneralLedger(adapter, {
      outletId: req.outletId!,
      startDate: req.query?.startDate as string,
      endDate: req.query?.endDate as string,
    });
    res.json({ ok: true, ...gl });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Failed to load general ledger.' });
  }
});

pbosProtectedRouter.get('/finance/statements', requirePbosPermission('finance:read'), async (req: AuthRequest, res) => {
  try {
    const adapter = resolvePbosPersistenceAdapter(req.idToken);
    const statements = await getFinancialStatements(adapter, {
      outletId: req.outletId!,
      startDate: req.query?.startDate as string,
      endDate: req.query?.endDate as string,
    });
    res.json({ ok: true, ...statements });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Failed to load financial statements.' });
  }
});

pbosProtectedRouter.get('/finance/gst-report', requirePbosPermission('finance:read'), async (req: AuthRequest, res) => {
  try {
    const adapter = resolvePbosPersistenceAdapter(req.idToken);
    const gstReport = await getGstComplianceReport(adapter, {
      outletId: req.outletId!,
      startDate: req.query?.startDate as string,
      endDate: req.query?.endDate as string,
    });
    res.json({ ok: true, ...gstReport });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Failed to load GST report.' });
  }
});

pbosProtectedRouter.get('/finance/export', requirePbosPermission('finance:read'), async (req: AuthRequest, res) => {
  try {
    const adapter = resolvePbosPersistenceAdapter(req.idToken);
    const exportType = (req.query?.type as 'gstr1' | 'trial_balance' | 'expenses' | 'general_ledger') || 'gstr1';
    let data: any = {};
    if (exportType === 'gstr1') {
      data = await getGstComplianceReport(adapter, { outletId: req.outletId! });
    } else if (exportType === 'trial_balance' || exportType === 'general_ledger') {
      data = await getGeneralLedger(adapter, { outletId: req.outletId! });
    } else if (exportType === 'expenses') {
      const expenses = (await adapter.queryDocs('pbosDailyExpenses', { field: 'outletId', value: req.outletId! })).map((d) => d.data);
      data = { expenses };
    }
    const csvContent = generateFinanceCsvExport(exportType, data);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="pbos-${exportType}-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(csvContent);
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Failed to generate export.' });
  }
});

// 8. Loyalty Win-Back & Review Sentiment Automations
pbosProtectedRouter.post(
  '/loyalty/win-back/evaluate',
  requirePbosPermission('customers_loyalty:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const outletId = req.outletId!;
      const result = await evaluateInactiveCustomersForWinBack({
        outletId,
        inactivityThresholdDays: Number(req.body?.inactivityThresholdDays || 21),
        idToken: req.idToken,
      });
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Win-back evaluation failed.' });
    }
  }
);

pbosProtectedRouter.post(
  '/reviews/ingest',
  requirePbosPermission('seo_geo:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const outletId = req.outletId!;
      const result = await ingestReviewAndAnalyzeSentiment({
        outletId,
        source: req.body?.source || 'google',
        authorName: String(req.body?.authorName || 'Guest'),
        rating: Number(req.body?.rating || 5),
        reviewText: String(req.body?.reviewText || ''),
        useGemini: req.body?.useGemini !== false,
        idToken: req.idToken,
      });
      res.status(201).json({ ok: true, ...result });
    } catch (err: any) {
      res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Review sentiment analysis failed.' });
    }
  }
);

pbosProtectedRouter.get('/workflows', requirePbosPermission('automations:read'), async (req: AuthRequest, res: Response) => {
  try {
    const outletId = req.outletId!;
    const state = await getPbosOperationalState(outletId, { idToken: req.idToken });
    res.json({
      ok: true,
      outletId,
      workflows: state.workflowLogs,
      failedEventRetries: state.failedEventRetries,
      receiptDeliveries: state.receiptDeliveries,
    });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Unable to load workflows.' });
  }
});

// 9. Firebase Consolidation & Migration Console (OWNER / ADMINISTRATOR ONLY)
pbosProtectedRouter.get('/migration/status', requirePbosPermission('migration:manage'), async (_req, res) => {
  try {
    const status = await getMigrationConsoleStatus();
    res.json({ ok: true, ...status });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Unable to load migration status.' });
  }
});

pbosProtectedRouter.post('/migration/preflight', requirePbosPermission('migration:manage'), async (_req, res) => {
  try {
    const report = await runMigrationPreflight();
    res.json({ ok: true, report });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Migration preflight failed.' });
  }
});

pbosProtectedRouter.post('/migration/backup', requirePbosPermission('migration:manage'), async (req, res) => {
  try {
    const sourceApp = String(req.body?.sourceApp || '') as MigrationSourceApp;
    if (!['pos', 'website', 'sop'].includes(sourceApp)) {
      return res.status(400).json({ error: 'sourceApp must be one of: pos, website, sop.' });
    }
    const backup = await createSourceBackupSnapshot(sourceApp);
    res.status(201).json({ ok: true, backup });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 502)).json({
      error: err?.message || 'Unable to access source database for backup. Verify IAM roles/datastore.viewer.',
    });
  }
});

pbosProtectedRouter.post('/migration/run', requirePbosPermission('migration:manage'), async (req: AuthRequest, res: Response) => {
  try {
    const sourceApp = String(req.body?.sourceApp || '') as MigrationSourceApp;
    const mode = req.body?.mode === 'live' ? 'live' : 'dry_run';
    if (!['pos', 'website', 'sop'].includes(sourceApp)) {
      return res.status(400).json({ error: 'sourceApp must be one of: pos, website, sop.' });
    }
    const run = await executeMigrationRun({
      sourceApp,
      mode,
      outletId: req.outletId || DEFAULT_PBOS_OUTLET_ID,
      resumeFromRunId: req.body?.resumeFromRunId ? String(req.body.resumeFromRunId) : undefined,
      administratorApproval: mode === 'live' && req.user?.uid ? {
        approvedByUid: req.user.uid,
        backupId: String(req.body?.approvedBackupId || ''),
        checksumSha256: String(req.body?.approvedChecksumSha256 || ''),
      } : undefined,
    });
    res.status(run.status === 'failed' ? 502 : 201).json({ ok: run.status !== 'failed', run });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 502)).json({ error: err?.message || 'Migration execution failed.' });
  }
});

pbosProtectedRouter.post('/migration/reconcile', requirePbosPermission('migration:manage'), async (req, res) => {
  try {
    const runId = String(req.body?.runId || '');
    const reconciliation = await reconcileMigrationRun(runId);
    res.json({ ok: true, reconciliation });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Reconciliation failed.' });
  }
});

pbosProtectedRouter.post('/migration/cutover', requirePbosPermission('migration:manage'), async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user?.uid) {
      return res.status(401).json({ error: 'Unauthorized: Verified user identity is required for cutover approval.' });
    }
    const runId = String(req.body?.runId || '');
    const run = await approveMigrationCutover({
      runId,
      approvedByUid: req.user.uid,
    });
    res.json({ ok: true, run });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Cutover approval rejected.' });
  }
});

pbosProtectedRouter.post('/migration/rollback', requirePbosPermission('migration:manage'), async (req, res) => {
  try {
    const runId = String(req.body?.runId || '');
    const result = await rollbackMigrationRun(runId);
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Rollback failed.' });
  }
});

// ============================================================================
// PUBLIC STOREFRONT ROUTER (Mounted at /api/public/pbos — zero auth required)
// ============================================================================
export const pbosPublicRouter = Router();

pbosPublicRouter.get('/storefront', async (req: Request, res: Response) => {
  try {
    const outletId = String(req.query.outletId || DEFAULT_PBOS_OUTLET_ID);
    const payload = await getPublicStorefrontPayload(outletId);
    res.setHeader('Cache-Control', 'public, max-age=30');
    res.json(payload);
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 503)).json({
      error: err?.message || 'Public storefront data unavailable.',
    });
  }
});

pbosPublicRouter.post('/orders', async (req: Request, res: Response) => {
  try {
    const outletId = String(req.body?.outletId || DEFAULT_PBOS_OUTLET_ID);
    const result = await submitPublicWebsiteOrder({
      outletId,
      customerName: String(req.body?.customerName || ''),
      customerPhone: String(req.body?.customerPhone || ''),
      serviceMode: req.body?.serviceMode || 'pickup',
      notes: req.body?.notes,
      items: Array.isArray(req.body?.items) ? req.body.items : [],
      idempotencyKey: req.body?.idempotencyKey,
    });
    res.status(result.duplicate ? 200 : 201).json({
      ok: true,
      duplicate: result.duplicate,
      order: {
        orderId: result.order.orderId,
        orderNumber: result.order.orderNumber,
        status: result.order.status,
        serviceMode: result.order.serviceMode,
        totalInr: result.order.totalInr,
        items: result.order.items,
        trackingToken: result.order.trackingToken,
        createdAt: result.order.createdAt,
      },
    });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Unable to place online order.' });
  }
});

pbosPublicRouter.get('/orders/:orderId', async (req: Request, res: Response) => {
  try {
    const token = String(req.query.token || req.query.phoneLast4 || '');
    const order = await getPrivacyProtectedOrderStatus(req.params.orderId, token);
    if (!order) {
      return res.status(404).json({
        error: 'Order not found or verification token does not match.',
      });
    }
    res.json({ ok: true, order });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 503)).json({ error: err?.message || 'Order status lookup failed.' });
  }
});

pbosPublicRouter.get('/receipts/:receiptToken', async (req: Request, res: Response) => {
  try {
    const receipt = await getPrivacyProtectedReceipt(req.params.receiptToken);
    if (!receipt) {
      return res.status(404).json({ error: 'Receipt not found or link expired.' });
    }
    res.json({ ok: true, receipt });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 503)).json({ error: err?.message || 'Receipt lookup failed.' });
  }
});
