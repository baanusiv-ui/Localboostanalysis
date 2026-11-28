/**
 * Paanagam Business OS (PBOS) — Unified Operational & Public Storefront Routes
 *
 * - pbosProtectedRouter (mounted at /api/v1/pbos):
 *     Strictly enforces requireAuth, 7-role RBAC permissions, and outlet isolation.
 *     Cashiers are explicitly blocked (403) from financial dashboards & restricted cash balances.
 *     Customers are explicitly blocked (403) from ALL internal business records.
 *
 * - pbosPublicRouter (mounted at /api/public/pbos):
 *     Unauthenticated public-facing Paanagam Café storefront endpoints (Tamil + English menu,
 *     live inventory availability, online ordering, privacy-protected order status & QR receipts).
 *     NEVER leaks internal costs, BOMs, staff data, or financial balances.
 */

import { Router, type Request, type Response, type NextFunction } from 'express';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  canViewRestrictedFinancials,
  DEFAULT_PBOS_OUTLET_ID,
  hasPbosPermission,
  isInternalStaffRole,
  verifyOutletAccess,
  type PbosPermission,
} from '../lib/pbos-rbac.ts';
import {
  adjustInventoryAndSyncWebsite,
  evaluateInactiveCustomersForWinBack,
  getPbosOperationalState,
  getPrivacyProtectedOrderStatus,
  getPrivacyProtectedReceipt,
  getPublicStorefrontPayload,
  ingestReviewAndAnalyzeSentiment,
  publishRecipeAndRecalculateBom,
  recordBillAndRunWorkflows,
  recordShiftClosing,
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

export function requirePbosPermission(permission: PbosPermission) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const role = req.memberRole || 'customer';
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
    const requestedOutlet = String(
      req.headers['x-outlet-id'] || req.query.outletId || req.body?.outletId || DEFAULT_PBOS_OUTLET_ID
    );
    const outletCheck = verifyOutletAccess({
      role,
      requestedOutletId: requestedOutlet,
      assignedOutletIds: (req as any).assignedOutletIds,
    });
    if (!outletCheck.allowed) {
      return res.status(403).json({
        error: outletCheck.reason || 'Forbidden: Outlet access denied.',
        code: 'OUTLET_ISOLATION_DENIED',
      });
    }
    (req as any).outletId = outletCheck.outletId;
    next();
  };
}

export const pbosProtectedRouter = Router();
pbosProtectedRouter.use(requireAuth);

// 1. Unified PBOS Operational Overview (role-filtered: strips financial balances for non-finance roles!)
pbosProtectedRouter.get('/overview', (req: AuthRequest, res: Response) => {
  const role = req.memberRole || 'customer';
  if (!isInternalStaffRole(role)) {
    return res.status(403).json({
      error: 'Forbidden: Customers cannot access internal PBOS operational overview.',
      code: 'CUSTOMER_INTERNAL_ACCESS_DENIED',
    });
  }
  const outletId = String(req.headers['x-outlet-id'] || req.query.outletId || DEFAULT_PBOS_OUTLET_ID);
  const outletCheck = verifyOutletAccess({
    role,
    requestedOutletId: outletId,
    assignedOutletIds: (req as any).assignedOutletIds,
  });
  if (!outletCheck.allowed) {
    return res.status(403).json({ error: outletCheck.reason, code: 'OUTLET_ISOLATION_DENIED' });
  }

  const state = getPbosOperationalState(outletCheck.outletId);
  const canSeeFinance = canViewRestrictedFinancials(role);

  res.json({
    ok: true,
    application: 'Paanagam Business OS (PBOS)',
    outletId: state.outletId,
    role,
    canViewRestrictedFinancials: canSeeFinance,
    catalog: canSeeFinance
      ? state.catalog
      : state.catalog.map(({ unitCostInr: _c, grossMarginPct: _m, ...safe }) => safe),
    ordersCount: state.orders.length,
    activeOrdersCount: state.orders.filter((o) => !['completed', 'cancelled'].includes(o.status)).length,
    lowStockCount: state.inventory.filter((i) => i.totalQuantity <= i.reorderThreshold).length,
    publishedRecipesCount: state.recipes.filter((r) => r.status === 'published').length,
    loyaltyMembersCount: state.loyaltyCustomers.length,
    winBackEligibleCount: state.winBackRecommendations.length,
    reviewsCount: state.reviews.length,
    recentWorkflows: state.workflowLogs.slice(0, 20),
    // Strictly omit revenue, GST, and cash balances when role is Cashier, Kitchen, or Marketing
    analytics: canSeeFinance ? state.analytics : null,
  });
});

// 2. POS Billing, Bill QR & Offline Sync
pbosProtectedRouter.get('/bills', requirePbosPermission('billing:read'), (req: AuthRequest, res: Response) => {
  const outletId = (req as any).outletId || DEFAULT_PBOS_OUTLET_ID;
  const state = getPbosOperationalState(outletId);
  res.json({ ok: true, outletId, bills: state.bills.slice(0, 100) });
});

pbosProtectedRouter.post('/bills', requirePbosPermission('billing:create'), async (req: AuthRequest, res: Response) => {
  try {
    const outletId = (req as any).outletId || DEFAULT_PBOS_OUTLET_ID;
    const result = await recordBillAndRunWorkflows({
      outletId,
      orderId: req.body?.orderId || null,
      sourceChannel: req.body?.sourceChannel || 'pos_counter',
      paymentMode: req.body?.paymentMode || 'upi',
      paymentStatus: req.body?.paymentStatus || 'confirmed',
      customerName: req.body?.customerName,
      customerPhone: req.body?.customerPhone,
      whatsappOptIn: Boolean(req.body?.whatsappOptIn),
      items: req.body?.items || [],
      idempotencyKey: req.body?.idempotencyKey,
      createdByRole: req.memberRole || 'cashier',
      offlineCreatedAt: req.body?.offlineCreatedAt || null,
    });

    const canSeeFinance = canViewRestrictedFinancials(req.memberRole);
    res.status(result.duplicate ? 200 : 201).json({
      ok: true,
      duplicate: result.duplicate,
      bill: result.bill,
      loyaltyProfile: result.loyaltyProfile,
      rewardIssued: result.rewardIssued,
      workflowsTriggered: result.workflowsTriggered,
      analytics: canSeeFinance ? result.analytics : null,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to record bill.' });
  }
});

pbosProtectedRouter.post(
  '/bills/offline-sync',
  requirePbosPermission('billing:offline_sync'),
  async (req: AuthRequest, res: Response) => {
    try {
      const outletId = (req as any).outletId || DEFAULT_PBOS_OUTLET_ID;
      const offlineBills = Array.isArray(req.body?.offlineBills) ? req.body.offlineBills : [];
      const result = await syncOfflineBillsBatch({
        outletId,
        createdByRole: req.memberRole || 'cashier',
        offlineBills,
      });
      res.json({ ok: true, outletId, ...result });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Offline POS sync failed.' });
    }
  }
);

// 3. Live Orders & KDS
pbosProtectedRouter.get('/orders', requirePbosPermission('orders:read'), (req: AuthRequest, res: Response) => {
  const outletId = (req as any).outletId || DEFAULT_PBOS_OUTLET_ID;
  const state = getPbosOperationalState(outletId);
  res.json({ ok: true, outletId, orders: state.orders.slice(0, 100) });
});

pbosProtectedRouter.post(
  '/orders/:orderId/status',
  requirePbosPermission('orders:confirm'),
  (req: AuthRequest, res: Response) => {
    try {
      const nextStatus = String(req.body?.status || '').trim();
      if (!['confirmed', 'preparing', 'ready', 'completed', 'cancelled'].includes(nextStatus)) {
        return res.status(400).json({ error: 'Invalid order status.' });
      }
      const result = updatePosOrderStatus({
        orderId: req.params.orderId,
        nextStatus: nextStatus as any,
        note: req.body?.note,
      });
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(404).json({ error: err?.message || 'Order not found.' });
    }
  }
);

// 4. FIFO Inventory & Expiry -> Live Website Sync
pbosProtectedRouter.get('/inventory', requirePbosPermission('inventory:read'), (req: AuthRequest, res: Response) => {
  const outletId = (req as any).outletId || DEFAULT_PBOS_OUTLET_ID;
  const state = getPbosOperationalState(outletId);
  res.json({ ok: true, outletId, inventory: state.inventory, catalog: state.catalog });
});

pbosProtectedRouter.post(
  '/inventory/adjust',
  requirePbosPermission('inventory:write'),
  (req: AuthRequest, res: Response) => {
    try {
      const outletId = (req as any).outletId || DEFAULT_PBOS_OUTLET_ID;
      const result = adjustInventoryAndSyncWebsite({
        outletId,
        ingredientCode: String(req.body?.ingredientCode || ''),
        quantityDelta: Number(req.body?.quantityDelta || 0),
        unitCostInr: req.body?.unitCostInr !== undefined ? Number(req.body.unitCostInr) : undefined,
        expiryDate: req.body?.expiryDate,
        lotId: req.body?.lotId,
      });
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Inventory update failed.' });
    }
  }
);

// 5. Recipes, BOM Costing & SOP
pbosProtectedRouter.get('/recipes', requirePbosPermission('recipes_sop:read'), (req: AuthRequest, res: Response) => {
  const outletId = (req as any).outletId || DEFAULT_PBOS_OUTLET_ID;
  const state = getPbosOperationalState(outletId);
  const canSeeCost = canViewRestrictedFinancials(req.memberRole);
  res.json({
    ok: true,
    outletId,
    recipes: canSeeCost
      ? state.recipes
      : state.recipes.map(({ calculatedUnitCostInr: _c, grossMarginPct: _m, ...safe }) => safe),
  });
});

pbosProtectedRouter.post(
  '/recipes/publish',
  requirePbosPermission('recipes_sop:publish'),
  (req: AuthRequest, res: Response) => {
    try {
      const outletId = (req as any).outletId || DEFAULT_PBOS_OUTLET_ID;
      const result = publishRecipeAndRecalculateBom({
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
      });
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Recipe publish failed.' });
    }
  }
);

// 6. Finance Dashboard & Restricted Cash Balances — STRICTLY BLOCKED FOR CASHIERS, KITCHEN, MARKETING, CUSTOMERS
pbosProtectedRouter.get(
  '/finance/summary',
  requirePbosPermission('finance:read'),
  requirePbosPermission('finance:cash_balances'),
  (req: AuthRequest, res: Response) => {
    const outletId = (req as any).outletId || DEFAULT_PBOS_OUTLET_ID;
    const state = getPbosOperationalState(outletId);
    res.json({
      ok: true,
      outletId,
      analytics: state.analytics,
      shiftClosings: state.shiftClosings.slice(0, 30),
      gstBreakdown: {
        taxableSalesInr: Math.round((state.analytics.confirmedRevenueInr - state.analytics.totalGstInr) * 100) / 100,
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
  }
);

// 7. Staff Shift Closing (Blind count for cashiers — cash variance revealed ONLY to management!)
pbosProtectedRouter.post(
  '/shifts/close',
  requirePbosPermission('staff_operations:shift_close'),
  (req: AuthRequest, res: Response) => {
    const outletId = (req as any).outletId || DEFAULT_PBOS_OUTLET_ID;
    const record = recordShiftClosing({
      outletId,
      closedByRole: req.memberRole || 'cashier',
      closedByName: String(req.user?.name || req.user?.email || 'Staff'),
      declaredCashInr: Number(req.body?.declaredCashInr || 0),
    });

    if (!canViewRestrictedFinancials(req.memberRole)) {
      return res.status(201).json({
        ok: true,
        blindSubmission: true,
        shiftId: record.shiftId,
        shiftDate: record.shiftDate,
        declaredCashInr: record.declaredCashInr,
        closedAt: record.closedAt,
        message: 'Shift count recorded. Cash balance reconciliation is restricted to Management/Owner.',
      });
    }

    res.status(201).json({ ok: true, blindSubmission: false, shiftClosing: record });
  }
);

// 8. Loyalty Win-Back & Review Sentiment Automations
pbosProtectedRouter.post(
  '/loyalty/win-back/evaluate',
  requirePbosPermission('customers_loyalty:manage'),
  (req: AuthRequest, res: Response) => {
    const outletId = (req as any).outletId || DEFAULT_PBOS_OUTLET_ID;
    const result = evaluateInactiveCustomersForWinBack({
      outletId,
      inactivityThresholdDays: Number(req.body?.inactivityThresholdDays || 21),
    });
    res.json({ ok: true, ...result });
  }
);

pbosProtectedRouter.post(
  '/reviews/ingest',
  requirePbosPermission('seo_geo:manage'),
  async (req: AuthRequest, res: Response) => {
    try {
      const outletId = (req as any).outletId || DEFAULT_PBOS_OUTLET_ID;
      const result = await ingestReviewAndAnalyzeSentiment({
        outletId,
        source: req.body?.source || 'google',
        authorName: String(req.body?.authorName || 'Guest'),
        rating: Number(req.body?.rating || 5),
        reviewText: String(req.body?.reviewText || ''),
        useGemini: req.body?.useGemini !== false,
      });
      res.status(201).json({ ok: true, ...result });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Review sentiment analysis failed.' });
    }
  }
);

pbosProtectedRouter.get('/workflows', requirePbosPermission('automations:read'), (req: AuthRequest, res: Response) => {
  const outletId = (req as any).outletId || DEFAULT_PBOS_OUTLET_ID;
  const state = getPbosOperationalState(outletId);
  res.json({ ok: true, outletId, workflows: state.workflowLogs });
});

// 9. Firebase Consolidation & Migration Console (OWNER / ADMINISTRATOR ONLY)
pbosProtectedRouter.get('/migration/status', requirePbosPermission('migration:manage'), (_req, res) => {
  res.json({ ok: true, ...getMigrationConsoleStatus() });
});

pbosProtectedRouter.post('/migration/preflight', requirePbosPermission('migration:manage'), async (_req, res) => {
  const report = await runMigrationPreflight();
  res.json({ ok: true, report });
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
    res.status(502).json({
      error: err?.message || 'Unable to access source database for backup. Verify IAM roles/datastore.viewer.',
    });
  }
});

pbosProtectedRouter.post('/migration/run', requirePbosPermission('migration:manage'), async (req: AuthRequest, res) => {
  try {
    const sourceApp = String(req.body?.sourceApp || '') as MigrationSourceApp;
    const mode = req.body?.mode === 'live' ? 'live' : 'dry_run';
    if (!['pos', 'website', 'sop'].includes(sourceApp)) {
      return res.status(400).json({ error: 'sourceApp must be one of: pos, website, sop.' });
    }
    const run = await executeMigrationRun({
      sourceApp,
      mode,
      outletId: (req as any).outletId || DEFAULT_PBOS_OUTLET_ID,
    });
    res.status(run.status === 'failed' ? 502 : 201).json({ ok: run.status !== 'failed', run });
  } catch (err: any) {
    res.status(502).json({ error: err?.message || 'Migration execution failed.' });
  }
});

pbosProtectedRouter.post('/migration/reconcile', requirePbosPermission('migration:manage'), async (req, res) => {
  try {
    const runId = String(req.body?.runId || '');
    const reconciliation = await reconcileMigrationRun(runId);
    res.json({ ok: true, reconciliation });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Reconciliation failed.' });
  }
});

pbosProtectedRouter.post('/migration/cutover', requirePbosPermission('migration:manage'), (req: AuthRequest, res) => {
  try {
    const runId = String(req.body?.runId || '');
    const run = approveMigrationCutover({
      runId,
      approvedByUid: req.user?.uid || 'owner',
    });
    res.json({ ok: true, run });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Cutover approval rejected.' });
  }
});

pbosProtectedRouter.post('/migration/rollback', requirePbosPermission('migration:manage'), async (req, res) => {
  try {
    const runId = String(req.body?.runId || '');
    const result = await rollbackMigrationRun(runId);
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Rollback failed.' });
  }
});

// ============================================================================
// PUBLIC STOREFRONT ROUTER (Mounted at /api/public/pbos — zero auth required)
// ============================================================================
export const pbosPublicRouter = Router();

pbosPublicRouter.get('/storefront', (req: Request, res: Response) => {
  const outletId = String(req.query.outletId || DEFAULT_PBOS_OUTLET_ID);
  res.setHeader('Cache-Control', 'public, max-age=30');
  res.json(getPublicStorefrontPayload(outletId));
});

pbosPublicRouter.post('/orders', (req: Request, res: Response) => {
  try {
    const outletId = String(req.body?.outletId || DEFAULT_PBOS_OUTLET_ID);
    const result = submitPublicWebsiteOrder({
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
    res.status(400).json({ error: err?.message || 'Unable to place online order.' });
  }
});

pbosPublicRouter.get('/orders/:orderId', (req: Request, res: Response) => {
  const token = String(req.query.token || req.query.phoneLast4 || '');
  const order = getPrivacyProtectedOrderStatus(req.params.orderId, token);
  if (!order) {
    return res.status(404).json({
      error: 'Order not found or verification token does not match.',
    });
  }
  res.json({ ok: true, order });
});

pbosPublicRouter.get('/receipts/:receiptToken', (req: Request, res: Response) => {
  const receipt = getPrivacyProtectedReceipt(req.params.receiptToken);
  if (!receipt) {
    return res.status(404).json({ error: 'Receipt not found or link expired.' });
  }
  res.json({ ok: true, receipt });
});
