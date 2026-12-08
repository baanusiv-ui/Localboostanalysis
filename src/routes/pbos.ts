import { publicStorefrontRateLimiter } from '../middleware/rate-limit.ts';
import { getReceiptEngagementOptions, recordReceiptEngagement, submitReceiptFeedback, getReceiptRetentionIntelligence } from '../services/pbos-receipt-engagement.ts';
import {createWebsiteMonitoringAccess} from '../services/website-monitoring-access.ts';
import {createVerifiedWebsiteLookup} from '../services/website-monitoring-registry.ts';
import { openCashierShift, getCashierShift, closeCashierShift } from '../services/pbos-shift-service.ts';
import { recordPettyCashEntry } from '../services/pbos-finance-service.ts';
import { reconcileBankBatch } from '../services/pbos-bank-reconciliation.ts';
import {
  getFacilitiesWorkspace,
  upsertFacilitiesEquipment,
  recordEbReading,
  upsertSmartPlug,
  upsertCctvCamera,
  recordGasWaterUtility,
  upsertComplianceLicence,
} from '../services/pbos-facilities-service.ts';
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

import { Router, type Request, type Response, type NextFunction } from 'express';
import { requireAuth, resolveVerifiedMemberFromBackend, type AuthRequest } from '../middleware/auth.ts';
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
import { importBankStatement } from '../services/pbos-bank-reconciliation.ts';
import { getFinanceLedger, recordDailyOperatingExpense, registerBusinessBankAccount } from '../services/pbos-ledger-service.ts';
import { getCapitalRegister, postCapitalRecord, postCapitalAction, approveAssetSchedule } from '../services/pbos-capital-service.ts';
import { approveCapitalTerms } from '../services/pbos-capital-terms-service.ts';

import { openCanonicalShift, submitPettyExpense, decidePettyExpense, closeCanonicalShift, blindShiftView, normalizeCanonicalShift } from '../services/pbos-shift-accounting.ts';
import {
  acknowledgeProcurementAlert,
  adjustInventoryAndSyncWebsite,
  confirmBillPayment,
  cancelPendingCounterBill,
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
pbosProtectedRouter.use((req: AuthRequest, res, next) => {
  const requested = [req.headers['x-organisation-id'], req.headers['x-org-id'], req.query?.organisationId, req.query?.orgId, req.body?.organisationId, req.body?.orgId];
  if (!verifyOrganisationScope({ verifiedOrganisationId: req.organisationId }).allowed ||
      requested.some(value => value !== undefined && !verifyOrganisationScope({ requestedOrganisationId: String(value), verifiedOrganisationId: req.organisationId }).allowed)) {
    return res.status(403).json({ code: 'ORGANISATION_SCOPE_DENIED', error: 'Verified organisation scope required.' });
  }
  next();
});
// Monitoring configuration is restricted to verified owner/admin and registered websites.
function monitoringContext(req:AuthRequest){
 const store=resolvePbosPersistenceAdapter(req.idToken);
 return {service:createWebsiteMonitoringAccess(store,createVerifiedWebsiteLookup(store)),actor:{role:req.memberRole!,organizationId:req.organisationId!,authorizedOutletIds:req.authorizedOutletIds||[]},scope:{organizationId:String(req.organisationId),outletId:req.outletId!,websiteId:String(req.params.websiteId)}};
}
pbosProtectedRouter.get('/growth/monitoring/:websiteId',requirePbosPermission('settings:governance'),async(req:AuthRequest,res)=>{
 try{const {service,actor,scope}=monitoringContext(req);res.json({config:await service.read(actor,scope)});}
 catch{res.status(403).json({error:'Monitoring configuration unavailable or access denied'});}
});
pbosProtectedRouter.put('/growth/monitoring/:websiteId',requirePbosPermission('settings:governance'),async(req:AuthRequest,res)=>{
 if(typeof req.body?.enabled!=='boolean')return res.status(422).json({error:'Explicit boolean enabled required'});
 try{const {service,actor,scope}=monitoringContext(req);res.json({config:await service.save(actor,scope,req.body.enabled)});}
 catch{res.status(403).json({error:'Monitoring configuration unavailable or access denied'});}
});
function requireBankApprover(req: AuthRequest, res: Response, next: NextFunction) {
  if (!['owner', 'accountant'].includes(String(req.memberRole || '').toLowerCase())) return res.status(403).json({ code: 'BANK_APPROVAL_DENIED', error: 'Only an owner or accountant can approve bank changes.' });
  next();
}
function financeContext(req:AuthRequest) { return {orgId:req.organisationId!,outletId:req.outletId!,uid:req.user!.uid,role:req.memberRole!,assignedOutletIds:req.assignedOutletIds,authorizedOutletIds:req.authorizedOutletIds}; }
pbosProtectedRouter.post('/finance/capital/terms',requirePbosPermission('finance:reconcile'),requireBankApprover,async(req:AuthRequest,res)=>{
  try{res.status(201).json({terms:await approveCapitalTerms(resolvePbosPersistenceAdapter(req.idToken),financeContext(req),req.body)});}
  catch(e:any){res.status(resolveRouteErrorStatus(e)).json({error:e.message,code:e.code});}
});
pbosProtectedRouter.get('/finance/capital',requirePbosPermission('finance:read'),async(req:AuthRequest,res)=>{
  try{res.json(await getCapitalRegister(resolvePbosPersistenceAdapter(req.idToken),financeContext(req)));}
  catch(e:any){res.status(resolveRouteErrorStatus(e)).json({error:e.message,code:e.code});}
});
pbosProtectedRouter.post('/finance/capital',requirePbosPermission('finance:reconcile'),requireBankApprover,async(req:AuthRequest,res)=>{
  try{res.status(201).json({record:await postCapitalRecord(resolvePbosPersistenceAdapter(req.idToken),financeContext(req),req.body)});}
  catch(e:any){res.status(resolveRouteErrorStatus(e)).json({error:e.message,code:e.code});}
});
pbosProtectedRouter.post('/finance/capital/actions',requirePbosPermission('finance:reconcile'),requireBankApprover,async(req:AuthRequest,res)=>{
  try{res.status(201).json({action:await postCapitalAction(resolvePbosPersistenceAdapter(req.idToken),financeContext(req),req.body)});}
  catch(e:any){res.status(resolveRouteErrorStatus(e)).json({error:e.message,code:e.code});}
});
pbosProtectedRouter.post('/finance/capital/schedules',requirePbosPermission('finance:reconcile'),requireBankApprover,async(req:AuthRequest,res)=>{
  try{res.status(201).json({schedule:await approveAssetSchedule(resolvePbosPersistenceAdapter(req.idToken),financeContext(req),req.body)});}
  catch(e:any){res.status(resolveRouteErrorStatus(e)).json({error:e.message,code:e.code});}
});
pbosProtectedRouter.get('/finance/ledger', requirePbosPermission('finance:read'), async (req: AuthRequest,res) => {
  try { res.json(await getFinanceLedger(resolvePbosPersistenceAdapter(req.idToken),financeContext(req),{
    from: req.query.from === undefined ? undefined : String(req.query.from), to: req.query.to === undefined ? undefined : String(req.query.to) })); }
  catch(e:any) { res.status(resolveRouteErrorStatus(e)).json({error:e.message,code:e.code}); }
});
pbosProtectedRouter.post('/finance/expenses', requirePbosPermission('finance:reconcile'), async (req: AuthRequest,res) => {
  try { res.status(201).json({expense:await recordDailyOperatingExpense(resolvePbosPersistenceAdapter(req.idToken),financeContext(req),req.body)}); }
  catch(e:any) { res.status(resolveRouteErrorStatus(e)).json({error:e.message,code:e.code}); }
});
pbosProtectedRouter.post('/finance/bank-accounts',requirePbosPermission('finance:reconcile'),requireBankApprover,async(req:AuthRequest,res)=>{
  try{res.status(201).json({account:await registerBusinessBankAccount(resolvePbosPersistenceAdapter(req.idToken),financeContext(req),req.body)});}
  catch(e:any){res.status(resolveRouteErrorStatus(e)).json({error:e.message,code:e.code});}
});
pbosProtectedRouter.post('/cashier-shifts/open',requirePbosPermission('staff_operations:shift_close'),async(req:AuthRequest,res)=>{try{res.status(201).json(await openCashierShift(resolvePbosPersistenceAdapter(req.idToken),financeContext(req),req.body?.openingFloatPaise));}catch(e:any){res.status(resolveRouteErrorStatus(e)).json({error:e.message});}});
pbosProtectedRouter.get('/cashier-shifts/:id',requirePbosPermission('staff_operations:shift_close'),async(req:AuthRequest,res)=>{try{res.json(await getCashierShift(resolvePbosPersistenceAdapter(req.idToken),financeContext(req),req.params.id));}catch(e:any){res.status(resolveRouteErrorStatus(e)).json({error:e.message});}});
pbosProtectedRouter.post('/cashier-shifts/:id/close',requirePbosPermission('staff_operations:shift_close'),async(req:AuthRequest,res)=>{try{res.json(await closeCashierShift(resolvePbosPersistenceAdapter(req.idToken),financeContext(req),req.params.id,req.body?.countedCashPaise));}catch(e:any){res.status(resolveRouteErrorStatus(e)).json({error:e.message});}});
pbosProtectedRouter.post('/finance/petty-cash',requirePbosPermission('finance:reconcile'),async(req:AuthRequest,res)=>{try{res.status(201).json(await recordPettyCashEntry(resolvePbosPersistenceAdapter(req.idToken),financeContext(req),req.body));}catch(e:any){res.status(resolveRouteErrorStatus(e)).json({error:e.message});}});
pbosProtectedRouter.post('/finance/bank-settlements',requirePbosPermission('finance:reconcile'),requireBankApprover,async(req:AuthRequest,res)=>{try{res.json(await reconcileBankBatch(resolvePbosPersistenceAdapter(req.idToken),financeContext(req),req.body));}catch(e:any){res.status(resolveRouteErrorStatus(e)).json({error:e.message});}});

pbosProtectedRouter.get('/pos/shifts', requirePbosPermission('staff_operations:shift_close'), async (req: AuthRequest, res) => {
  try {
    const adapter = resolvePbosPersistenceAdapter(req.idToken);
    const restricted = canViewRestrictedFinancials(req.memberRole!);
    const shifts = (await adapter.queryDocs<any>('pbos_cashier_shifts', { field: 'outletId', value: req.outletId! }))
      .map(r => r.data).filter(s => s.orgId === req.organisationId && ['OPEN','CLOSED'].includes(s.status)).map(normalizeCanonicalShift)
      .filter(s => restricted || s.cashierUid === req.user!.uid);
    const expenses = (await adapter.queryDocs<any>('pbosPettyExpenses', { field: 'outletId', value: req.outletId! }))
      .map(r => r.data).filter(e => e.orgId === req.organisationId && (restricted || e.createdByUid === req.user!.uid));
    res.json({ shifts: restricted ? shifts : shifts.map(blindShiftView), expenses });
  } catch (err: any) { res.status(resolveRouteErrorStatus(err, 503)).json({ error: err.message }); }
});
pbosProtectedRouter.post('/pos/shifts', requirePbosPermission('staff_operations:shift_close'), async (req: AuthRequest, res) => {
  try {
    const targetUid = String(req.body?.cashierUid || '');
    if (targetUid !== req.user!.uid) {
      const assignee = await resolveVerifiedMemberFromBackend({ uid: targetUid, email: '', requestedOrganisationId: req.organisationId, idToken: req.idToken! });
      const scope = assignee && verifyOutletAccess({ role: assignee.role, requestedOutletId: req.outletId!, assignedOutletIds: assignee.assignedOutletIds, authorizedOutletIds: assignee.authorizedOutletIds });
      if (!assignee || assignee.status !== 'active' || assignee.organisationId !== req.organisationId || !hasPbosPermission(assignee.role, 'staff_operations:shift_close') || !scope?.allowed) {
        return res.status(403).json({ error: 'Assigned cashier must be an active authorized member at this outlet.', code: 'SHIFT_ASSIGNEE_DENIED' });
      }
    }
    res.status(201).json(await openCanonicalShift(resolvePbosPersistenceAdapter(req.idToken), req.outletId!, req.user!.uid, req.body, req.organisationId));
  }
  catch (err: any) { res.status(resolveRouteErrorStatus(err)).json({ error: err.message, code: err.code }); }
});
pbosProtectedRouter.post('/pos/shifts/close', requirePbosPermission('staff_operations:shift_close'), async (req: AuthRequest, res) => {
  try { res.json(await closeCanonicalShift(resolvePbosPersistenceAdapter(req.idToken), req.outletId!, req.user!.uid, req.body, req.organisationId)); }
  catch (err: any) { res.status(resolveRouteErrorStatus(err)).json({ error: err.message, code: err.code }); }
});
pbosProtectedRouter.post('/pos/petty-expenses', requirePbosPermission('staff_operations:shift_close'), async (req: AuthRequest, res) => {
  try { res.status(201).json(await submitPettyExpense(resolvePbosPersistenceAdapter(req.idToken), req.outletId!, req.user!.uid, req.body, req.organisationId)); }
  catch (err: any) { res.status(resolveRouteErrorStatus(err)).json({ error: err.message, code: err.code }); }
});
pbosProtectedRouter.post('/pos/petty-expenses/:id/decision', requirePbosPermission('pos:petty_expense_approve'), async (req: AuthRequest, res) => {
  try {
    if (typeof req.body?.approve !== 'boolean') return res.status(422).json({ error: 'Explicit boolean approval required.' });
    res.json(await decidePettyExpense(resolvePbosPersistenceAdapter(req.idToken), req.outletId!, req.user!.uid, String(req.params.id), req.body.approve, req.organisationId));
  } catch (err: any) { res.status(resolveRouteErrorStatus(err)).json({ error: err.message, code: err.code }); }
});
pbosProtectedRouter.get('/pos/bank-reconciliation', requirePbosPermission('finance:reconcile'), async (req: AuthRequest, res) => {
  try { const adapter = resolvePbosPersistenceAdapter(req.idToken); res.json({
    transactions: (await adapter.queryDocs('pbosBankTransactions', { field: 'outletId', value: req.outletId! })).map((row) => row.data).filter(row => row.orgId === req.organisationId),
    accounts: (await adapter.queryDocs('pbosBankAccounts', { field: 'outletId', value: req.outletId! })).map((row) => row.data).filter(row => row.orgId === req.organisationId),
  }); } catch (err: any) { res.status(resolveRouteErrorStatus(err, 503)).json({ error: err.message }); }
});
pbosProtectedRouter.post('/pos/bank-statement', requirePbosPermission('finance:reconcile'), requireBankApprover, async (req: AuthRequest, res) => {
  try { res.json(await importBankStatement(resolvePbosPersistenceAdapter(req.idToken), req.outletId!, req.user!.uid, req.body?.rows, financeContext(req))); }
  catch (err: any) { res.status(resolveRouteErrorStatus(err, 400)).json({ error: err.message, code: err.code }); }
});
pbosProtectedRouter.post('/pos/bank-match', requirePbosPermission('finance:reconcile'), requireBankApprover, async (req: AuthRequest, res) => {
  try { res.json(await reconcileBankBatch(resolvePbosPersistenceAdapter(req.idToken),financeContext(req),req.body)); }
  catch (err: any) { res.status(resolveRouteErrorStatus(err, 400)).json({ error: err.message, code: err.code }); }
});

pbosProtectedRouter.get('/pos/workspace', requirePbosPermission('billing:read'), async (req: AuthRequest, res) => {
  try { res.json({ ...await posWorkspace(resolvePbosPersistenceAdapter(req.idToken), req.outletId!, req.organisationId), orgId: req.organisationId }); }
  catch (err: any) { res.status(resolveRouteErrorStatus(err, 503)).json({ error: err.message, code: err.code }); }
});
pbosProtectedRouter.post('/pos/held', requirePbosPermission('billing:create'), async (req: AuthRequest, res) => {
  try { res.status(201).json({ held: await holdCart(resolvePbosPersistenceAdapter(req.idToken), req.outletId!, req.user!.uid, req.body, req.organisationId) }); }
  catch (err: any) { res.status(resolveRouteErrorStatus(err, 400)).json({ error: err.message, code: err.code }); }
});
pbosProtectedRouter.delete('/pos/held/:id', requirePbosPermission('billing:create'), async (req: AuthRequest, res) => {
  try { await cancelHeldCart(resolvePbosPersistenceAdapter(req.idToken), req.outletId!, req.params.id, req.user!.uid, req.organisationId); res.json({ ok: true }); }
  catch (err: any) { res.status(resolveRouteErrorStatus(err, 400)).json({ error: err.message, code: err.code }); }
});
pbosProtectedRouter.post('/pos/refunds', requirePbosPermission('billing:refund'), async (req: AuthRequest, res) => {
  try { res.json({ record: await refundCommercialBill(resolvePbosPersistenceAdapter(req.idToken), req.outletId!, req.user!.uid, req.body, req.organisationId) }); }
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
      orgId: req.organisationId!,
      commercial: req.body?.commercial,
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

pbosProtectedRouter.post('/bills/:billId/cancel-pending',requirePbosPermission('billing:create'),async(req:AuthRequest,res)=>{
 try{
  if(!['owner','manager','cashier'].includes(String(req.memberRole||'').toLowerCase()))return res.status(403).json({code:'CANCEL_DENIED',error:'Authorized counter staff required.'});
  const bill=await cancelPendingCounterBill(resolvePbosPersistenceAdapter(req.idToken),{orgId:req.organisationId!,outletId:req.outletId!,uid:req.user!.uid},req.params.billId);
  res.json({ok:true,bill:canViewRestrictedFinancials(req.memberRole)?bill:redactBillCosts(bill)});
 }catch(e:any){res.status(resolveRouteErrorStatus(e)).json({error:e.message,code:e.code});}
});
pbosProtectedRouter.post(
  '/bills/:billId/confirm-payment',
  requirePbosPermission('billing:create'),
  async (req: AuthRequest, res: Response) => {
    try {
      const outletId = req.outletId!;
      const result = await confirmBillPayment({
        orgId: req.organisationId,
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
        orgId: req.organisationId!,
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
      procurementAlerts: state.procurementAlerts,
      purchases: state.purchases,
      catalog: state.catalog,
    });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Unable to load inventory.' });
  }
});

pbosProtectedRouter.post(
  '/inventory/procurement-alerts/:alertId/acknowledge',
  requirePbosPermission('inventory:write'),
  async (req: AuthRequest, res: Response) => {
    try {
      const alert = await acknowledgeProcurementAlert({
        outletId: req.outletId!,
        alertId: String(req.params.alertId || ''),
        actorUid: req.user!.uid,
        idToken: req.idToken,
      });
      res.json({ ok: true, alert });
    } catch (err: any) {
      res.status(resolveRouteErrorStatus(err, 400)).json({
        error: err?.message || 'Unable to acknowledge procurement alert.',
      });
    }
  }
);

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
        inputGstRatePct: req.body?.inputGstRatePct,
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

// 7. Staff Shift Closing (Blind count for cashiers — cash variance revealed ONLY to management!)
pbosProtectedRouter.post(
  '/shifts/close',
  requirePbosPermission('staff_operations:shift_close'),
  async (req: AuthRequest, res: Response) => {
    try {
      const outletId = req.outletId!;
      const record = await closeCashierShift(resolvePbosPersistenceAdapter(req.idToken),financeContext(req),req.body?.shiftId,req.body?.countedCashPaise);
      res.status(201).json({ok:true,shiftClosing:record});
    } catch (err: any) {
      res.status(resolveRouteErrorStatus(err, 500)).json({ error: err?.message || 'Shift closing failed.' });
    }
  }
);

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
pbosProtectedRouter.get('/migration/status', requirePbosPermission('migration:manage'), async (req: AuthRequest, res: Response) => {
  try {
    const status = await getMigrationConsoleStatus(resolvePbosPersistenceAdapter(req.idToken));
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

pbosProtectedRouter.post('/migration/backup', requirePbosPermission('migration:manage'), async (req: AuthRequest, res: Response) => {
  try {
    const sourceApp = String(req.body?.sourceApp || '') as MigrationSourceApp;
    if (!['pos', 'website', 'sop'].includes(sourceApp)) {
      return res.status(400).json({ error: 'sourceApp must be one of: pos, website, sop.' });
    }
    const backup = await createSourceBackupSnapshot(sourceApp, undefined, resolvePbosPersistenceAdapter(req.idToken));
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
      stateStore: resolvePbosPersistenceAdapter(req.idToken),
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

pbosProtectedRouter.post('/migration/reconcile', requirePbosPermission('migration:manage'), async (req: AuthRequest, res: Response) => {
  try {
    const runId = String(req.body?.runId || '');
    const reconciliation = await reconcileMigrationRun(runId, undefined, resolvePbosPersistenceAdapter(req.idToken));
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
      stateStore: resolvePbosPersistenceAdapter(req.idToken),
    });
    res.json({ ok: true, run });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Cutover approval rejected.' });
  }
});

pbosProtectedRouter.post('/migration/rollback', requirePbosPermission('migration:manage'), async (req: AuthRequest, res: Response) => {
  try {
    const runId = String(req.body?.runId || '');
    const result = await rollbackMigrationRun(runId, undefined, resolvePbosPersistenceAdapter(req.idToken));
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Rollback failed.' });
  }
});

// ============================================================================
// PUBLIC STOREFRONT ROUTER (Mounted at /api/public/pbos — zero auth required)
// ============================================================================
export const pbosPublicRouter = Router();

pbosProtectedRouter.get('/facilities/workspace', requirePbosPermission('settings:read'), async (req: AuthRequest, res: Response) => {
  try {
    if (req.memberRole !== 'owner') {
      return res.status(403).json({ error: 'Owner authorization required for Facilities & Utilities' });
    }
    const outletId = req.outletId!;
    const data = await getFacilitiesWorkspace(req.organisationId!, outletId, req.idToken);
    res.json({ ok: true, ...data });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Failed to load facilities workspace' });
  }
});

pbosProtectedRouter.post('/facilities/equipment', requirePbosPermission('settings:read'), async (req: AuthRequest, res: Response) => {
  try {
    if (req.memberRole !== 'owner') {
      return res.status(403).json({ error: 'Owner authorization required' });
    }
    const outletId = req.outletId!;
    const record = await upsertFacilitiesEquipment({
      ...req.body,
      organisationId: req.organisationId!,
      outletId,
      updatedBy: req.user?.email || req.user?.uid || 'owner',
    }, req.idToken);
    res.json({ ok: true, record });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Failed to save equipment' });
  }
});

pbosProtectedRouter.post('/facilities/eb-readings', requirePbosPermission('settings:read'), async (req: AuthRequest, res: Response) => {
  try {
    if (req.memberRole !== 'owner') {
      return res.status(403).json({ error: 'Owner authorization required' });
    }
    const outletId = req.outletId!;
    const record = await recordEbReading({
      ...req.body,
      organisationId: req.organisationId!,
      outletId,
      updatedBy: req.user?.email || req.user?.uid || 'owner',
    }, req.idToken);
    res.json({ ok: true, record });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Failed to save EB reading' });
  }
});

pbosProtectedRouter.post('/facilities/smart-plugs', requirePbosPermission('settings:read'), async (req: AuthRequest, res: Response) => {
  try {
    if (req.memberRole !== 'owner') {
      return res.status(403).json({ error: 'Owner authorization required' });
    }
    const outletId = req.outletId!;
    const record = await upsertSmartPlug({
      ...req.body,
      organisationId: req.organisationId!,
      outletId,
      updatedBy: req.user?.email || req.user?.uid || 'owner',
    }, req.idToken);
    res.json({ ok: true, record });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Failed to save smart plug' });
  }
});

pbosProtectedRouter.post('/facilities/cctv', requirePbosPermission('settings:read'), async (req: AuthRequest, res: Response) => {
  try {
    if (req.memberRole !== 'owner') {
      return res.status(403).json({ error: 'Owner authorization required' });
    }
    const outletId = req.outletId!;
    const record = await upsertCctvCamera({
      ...req.body,
      organisationId: req.organisationId!,
      outletId,
      updatedBy: req.user?.email || req.user?.uid || 'owner',
    }, req.idToken);
    res.json({ ok: true, record });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Failed to save CCTV camera' });
  }
});

pbosProtectedRouter.post('/facilities/gas-water', requirePbosPermission('settings:read'), async (req: AuthRequest, res: Response) => {
  try {
    if (req.memberRole !== 'owner') {
      return res.status(403).json({ error: 'Owner authorization required' });
    }
    const outletId = req.outletId!;
    const record = await recordGasWaterUtility({
      ...req.body,
      organisationId: req.organisationId!,
      outletId,
      updatedBy: req.user?.email || req.user?.uid || 'owner',
    }, req.idToken);
    res.json({ ok: true, record });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Failed to save utility record' });
  }
});

pbosProtectedRouter.post('/facilities/compliance', requirePbosPermission('settings:read'), async (req: AuthRequest, res: Response) => {
  try {
    if (req.memberRole !== 'owner') {
      return res.status(403).json({ error: 'Owner authorization required' });
    }
    const outletId = req.outletId!;
    const record = await upsertComplianceLicence({
      ...req.body,
      organisationId: req.organisationId!,
      outletId,
      updatedBy: req.user?.email || req.user?.uid || 'owner',
    }, req.idToken);
    res.json({ ok: true, record });
  } catch (err: any) {
    res.status(resolveRouteErrorStatus(err, 400)).json({ error: err?.message || 'Failed to save compliance record' });
  }
});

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


// Smart receipt engagement: explicit customer actions, never inferred from a GET or a review-link click.
pbosPublicRouter.get('/receipts/:receiptToken/engagement', publicStorefrontRateLimiter, async (req: Request,res:Response)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  try{
    const options=await getReceiptEngagementOptions(resolvePbosPersistenceAdapter(),req.params.receiptToken);
    if(!options)return res.status(404).json({error:'Receipt engagement unavailable.'});
    res.json({ok:true,...options});
  }catch{res.status(503).json({error:'Receipt engagement unavailable.'});}
});
pbosPublicRouter.post('/receipts/:receiptToken/engagement', publicStorefrontRateLimiter, async (req:Request,res:Response)=>{
  res.setHeader('Cache-Control','no-store');
  try{
    const result=await recordReceiptEngagement(resolvePbosPersistenceAdapter(),req.params.receiptToken,req.body?.event);
    if(!result)return res.status(404).json({error:'Receipt engagement unavailable.'});
    res.json({ok:true,...result});
  }catch(e){const status=e instanceof PbosPersistenceError?e.statusCode:503;res.status(status).json({error:status===422?'Invalid receipt event.':'Receipt engagement unavailable.'});}
});
pbosPublicRouter.post('/receipts/:receiptToken/feedback', publicStorefrontRateLimiter, async(req:Request,res:Response)=>{
  res.setHeader('Cache-Control','no-store');
  try{
    const result=await submitReceiptFeedback(resolvePbosPersistenceAdapter(),req.params.receiptToken,req.body?.rating,req.body?.comment);
    if(!result)return res.status(404).json({error:'Receipt engagement unavailable.'});
    res.status(result.recorded?201:200).json({ok:true,...result});
  }catch(e){const status=e instanceof PbosPersistenceError?e.statusCode:503;res.status(status).json({error:status===422?'Invalid rating or feedback.':'Receipt feedback unavailable.'});}
});
pbosProtectedRouter.get('/intelligence/customer-retention',requirePbosPermission('customers_loyalty:read'),async(req:AuthRequest,res:Response)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.memberRole!=='owner'||!req.organisationId||!req.outletId)return res.status(403).json({error:'Verified owner access required.'});
  try{
    const data=await getReceiptRetentionIntelligence(resolvePbosPersistenceAdapter(req.idToken),{orgId:req.organisationId,outletId:req.outletId},{from:req.query.from===undefined?undefined:String(req.query.from),to:req.query.to===undefined?undefined:String(req.query.to)});
    res.json({ok:true,...data});
  }catch(e){const status=e instanceof PbosPersistenceError?e.statusCode:503;res.status(status).json({error:status===422?'Invalid reporting period.':'Customer retention intelligence unavailable.'});}
});
