import { publicStorefrontRateLimiter } from '../middleware/rate-limit.ts';
import { getLatestSmartConnectSnapshot, ingestSmartConnectSync } from '../../server/services/smartConnectAdapter.ts';
import { isRetainedInternalWorkflow } from '../services/retained-ecosystem-scope.ts';
import { getReceiptEngagementOptions, recordReceiptEngagement, submitReceiptFeedback, getReceiptRetentionIntelligence } from '../services/pbos-receipt-engagement.ts';
import {createWebsiteMonitoringAccess} from '../services/website-monitoring-access.ts';
import {createVerifiedWebsiteLookup} from '../services/website-monitoring-registry.ts';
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
 *     NEVER leaks internal costs, staff data, or financial balances.
 */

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
import {
  evaluateInactiveCustomersForWinBack,
  getPbosOperationalState,
  getPrivacyProtectedOrderStatus,
  getPrivacyProtectedReceipt,
  getPublicStorefrontPayload,
  ingestReviewAndAnalyzeSentiment,
  submitPublicWebsiteOrder,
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
      recentWorkflows: canSeeFinance ? state.workflowLogs.filter(log => isRetainedInternalWorkflow(log.workflow)).slice(0, 20) : state.workflowLogs.filter(log => isRetainedInternalWorkflow(log.workflow)).slice(0, 20).map(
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

pbosProtectedRouter.post(
  '/events/retry',
  requirePbosPermission('automations:manage'),
  (_req: AuthRequest, res: Response) => {
    // Retain auth and outlet permission checks; never dispatch POS receipts from PBOS.
    res.status(410).json({ ok: false, error: 'POS receipt retry is retired from PBOS. Use the independent POS application.' });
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
      workflows: state.workflowLogs.filter(log => isRetainedInternalWorkflow(log.workflow)),
      failedEventRetries: [],
      receiptDeliveries: [],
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

// Phase 11: SmartConnect Aggregated Footfall, Wi-Fi & Camera Health Integration
pbosProtectedRouter.post('/smartconnect/sync', requirePbosPermission('executive_dashboard:read'), async (req: AuthRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!req.organisationId || !req.outletId) {
    return res.status(403).json({ error: 'Verified organisation and outlet scope required.' });
  }
  try {
    const idempotencyKey = req.header('x-idempotency-key') || undefined;
    const result = ingestSmartConnectSync(req.organisationId, req.outletId, req.body || {}, idempotencyKey);
    return res.status(result.duplicate ? 200 : 201).json({ ok: true, ...result });
  } catch (err: any) {
    return res.status(403).json({ error: err?.message || 'SmartConnect sync rejected.' });
  }
});

pbosProtectedRouter.get('/smartconnect/summary', requirePbosPermission('executive_dashboard:read'), async (req: AuthRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!req.organisationId || !req.outletId) {
    return res.status(403).json({ error: 'Verified organisation and outlet scope required.' });
  }
  const snapshot = getLatestSmartConnectSnapshot(req.organisationId, req.outletId);
  return res.json({ ok: true, smartConnect: snapshot });
});
