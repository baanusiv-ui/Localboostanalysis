import { fetchWebsiteAdminOverview } from '../services/website-admin-bridge.ts';
import { getFacilitiesWorkspace, upsertFacilitiesEquipment, recordEbReading, upsertSmartPlug, recordGasWaterUtility } from '../services/pbos-facilities-service.ts';
import { publicStorefrontRateLimiter } from '../middleware/rate-limit.ts';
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
  retryFailedReceiptDispatches,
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

// Restore the original facilities intelligence API using the existing PBOS policy.
function facilitiesScope(req: AuthRequest) {
  if (!req.user?.uid || !req.organisationId || !req.outletId) {
    throw new PbosPersistenceError('FACILITIES_SCOPE_REQUIRED', 'Verified facilities scope required', 403);
  }
  // Reject conflicting outlet values rather than selecting a different outlet in a handler.
  for (const value of [req.headers['x-outlet-id'], req.query?.outletId, req.body?.outletId]) {
    if (value !== undefined && String(value).trim().toLowerCase() !== req.outletId) {
      throw new PbosPersistenceError('FACILITIES_SCOPE_MISMATCH', 'Conflicting outlet scope', 403);
    }
  }
  return { organisationId: req.organisationId, outletId: req.outletId, ownerUid: req.ownerUid || req.user.uid, updatedBy: req.user.uid };
}
function facilitiesText(value: unknown, field: string, optional = false): string {
  if (optional && (value === undefined || value === '')) return '';
  if (typeof value !== 'string' || !value.trim() || value.length > 200) {
    throw new PbosPersistenceError('FACILITIES_INVALID_INPUT', `Invalid ${field}`, 422);
  }
  return value.trim();
}
function facilitiesNumber(value: unknown, field: string, integer = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER || (integer && !Number.isSafeInteger(value))) {
    throw new PbosPersistenceError('FACILITIES_INVALID_INPUT', `Invalid ${field}`, 422);
  }
  return value;
}
function facilitiesDate(value: unknown, field: string): string {
  const date = facilitiesText(value, field);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date) {
    throw new PbosPersistenceError('FACILITIES_INVALID_INPUT', `Invalid ${field}`, 422);
  }
  return date;
}
const facilitiesOwnerOnly = (req: AuthRequest, res: Response, next: NextFunction) => {
  if (req.memberRole !== 'owner' && req.memberRole !== 'administrator') return res.status(403).json({error:'Owner or administrator required'});
  next();
};
function facilitiesFailure(res: Response, err: unknown) {
  const status = err instanceof PbosPersistenceError ? err.statusCode : 503;
  return res.status(status).json({error: status === 422 || status === 403 ? (err as Error).message : 'Facilities data unavailable; retry or check persistence configuration.'});
}
pbosProtectedRouter.get('/facilities/workspace', requirePbosPermission('settings:read'), facilitiesOwnerOnly, async (req: AuthRequest, res: Response) => {
  try {
    const scope = facilitiesScope(req);
    res.setHeader('Cache-Control','no-store');
    res.json({ok:true, ...(await getFacilitiesWorkspace(scope.organisationId, scope.outletId, req.idToken))});
  } catch (err) { facilitiesFailure(res,err); }
});
pbosProtectedRouter.post('/facilities/equipment', requirePbosPermission('settings:governance'), facilitiesOwnerOnly, async (req: AuthRequest,res:Response) => {
  try {
    const scope = facilitiesScope(req), body = req.body || {};
    const record = await upsertFacilitiesEquipment({...scope,
      name:facilitiesText(body.name,'equipment name'), category:facilitiesText(body.category,'category'),
      brand:facilitiesText(body.brand,'brand',true), model:facilitiesText(body.model,'model',true),
      serialNumber:facilitiesText(body.serialNumber,'serial number',true), qrCodeId:facilitiesText(body.qrCodeId,'QR ID',true),
      maintenanceScheduleDays:facilitiesNumber(body.maintenanceScheduleDays ?? 30,'maintenance days',true),
      repairExpensePaise:0, downtimeHours:0, condition:'good'
    },req.idToken);
    res.status(201).json({ok:true,record});
  } catch(err) { facilitiesFailure(res,err); }
});
pbosProtectedRouter.post('/facilities/eb-readings', requirePbosPermission('settings:governance'), facilitiesOwnerOnly, async (req:AuthRequest,res:Response) => {
  try {
    const scope = facilitiesScope(req), body = req.body || {};
    const previousReadingKwh = facilitiesNumber(body.previousReadingKwh,'previous reading');
    const currentReadingKwh = facilitiesNumber(body.currentReadingKwh,'current reading');
    const periodStart=facilitiesDate(body.periodStart,'period start'), periodEnd=facilitiesDate(body.periodEnd,'period end');
    if(currentReadingKwh<previousReadingKwh || periodEnd<periodStart) throw new PbosPersistenceError('FACILITIES_INVALID_INPUT','Invalid meter reading or billing period',422);
    const record=await recordEbReading({...scope,meterNumber:facilitiesText(body.meterNumber,'meter number'),readingDate:facilitiesDate(body.readingDate,'reading date'),
      previousReadingKwh,currentReadingKwh,tariffPaisePerKwh:facilitiesNumber(body.tariffPaisePerKwh,'tariff',true),
      fixedChargePaise:facilitiesNumber(body.fixedChargePaise ?? 0,'fixed charge',true),periodStart,periodEnd,paymentStatus:'pending'},req.idToken);
    res.status(201).json({ok:true,record});
  } catch(err){facilitiesFailure(res,err);}
});
pbosProtectedRouter.post('/facilities/smart-plugs',requirePbosPermission('settings:governance'),facilitiesOwnerOnly,async(req:AuthRequest,res:Response)=>{
  try{
    const scope=facilitiesScope(req),body=req.body||{};
    const record=await upsertSmartPlug({...scope,deviceName:facilitiesText(body.deviceName,'device name'),equipmentCategory:facilitiesText(body.equipmentCategory,'equipment category'),status:'unverified',monitoringOnly:true},req.idToken);
    res.status(201).json({ok:true,record});
  }catch(err){facilitiesFailure(res,err);}
});
pbosProtectedRouter.post('/facilities/gas-water',requirePbosPermission('settings:governance'),facilitiesOwnerOnly,async(req:AuthRequest,res:Response)=>{
  try{
    const scope=facilitiesScope(req),body=req.body||{};
    const utilityType=body.utilityType as 'lpg_cylinder'|'water'|'internet'|'purifier_filter'|'other';
    if(!['lpg_cylinder','water','internet','purifier_filter','other'].includes(utilityType)) throw new PbosPersistenceError('FACILITIES_INVALID_INPUT','Invalid utility type',422);
    const weights=utilityType==='lpg_cylinder'?{tareWeightKg:facilitiesNumber(body.tareWeightKg,'tare weight'),netWeightKg:facilitiesNumber(body.netWeightKg,'net weight'),currentWeightKg:facilitiesNumber(body.currentWeightKg,'current weight')}:undefined;
    if(weights && (weights.netWeightKg<=0 || weights.currentWeightKg<weights.tareWeightKg || weights.currentWeightKg>weights.tareWeightKg+weights.netWeightKg)) throw new PbosPersistenceError('FACILITIES_INVALID_INPUT','Invalid cylinder weights',422);
    const record=await recordGasWaterUtility({...scope,utilityType,label:facilitiesText(body.label,'utility label'),pricePaise:facilitiesNumber(body.pricePaise,'price',true),recordedDate:facilitiesDate(body.recordedDate,'record date'),...weights},req.idToken);
    res.status(201).json({ok:true,record});
  }catch(err){facilitiesFailure(res,err);}
});
// Legacy CCTV and licence records are included read-only in the workspace.
// Registration remains in the already restored ComplianceFacilitiesModule.

// Website remains the authoritative admin data source; only the mapped PBOS owner may read it.
pbosProtectedRouter.get('/website/admin-overview',requirePbosPermission('website:manage'),async(req:AuthRequest,res:Response)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.memberRole!=='owner'||!req.user?.uid||!req.organisationId) return res.status(403).json({error:'Verified owner required'});
  const result=await fetchWebsiteAdminOverview({uid:req.user.uid,organisationId:req.organisationId});
  if(result.state==='access_denied') return res.status(403).json({error:'Website owner mapping does not match'});
  return res.json(result);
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
