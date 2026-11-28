import { Router, type Request, type Response } from 'express';
import {
  requireAuth,
  requireRole,
  verifyRestaurantTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import { queryCollection } from '../db/firestore-rest.ts';
import { verifyAppRequest } from '../lib/pos-handshake.ts';
import {
  ECOSYSTEM_APP_ORDER,
  getEcosystemRegistrySnapshot,
  PERMANENT_ECOSYSTEM_APPS,
  probeAllEcosystemApps,
  probeEcosystemAppConnection,
  registerDynamicAppEndpoint,
  resolveAppKeyFromIdentifier,
  type EcosystemAppKey,
} from '../services/ecosystem-registry.ts';
import {
  applyWhatsAppReceiptWebhookStatus,
  classifyAndRouteWhatsAppMessage,
  getRoutingMonitorSnapshot,
  routeEcosystemEvent,
  SUPPORTED_ROUTING_EVENT_TYPES,
} from '../services/data-routing-engine.ts';
import {
  createFirestoreReconciliationAdapter,
  executePosDuplicateReconciliationAndPurge,
  queryPosDashboardAnalyticsOnDemand,
} from '../services/pos-reconciliation-service.ts';
import {
  buildPersonalizedLoyaltyUpgrade,
  syncEligibleRewardAcrossEcosystem,
} from '../services/personalized-loyalty-service.ts';
import type {
  CommunicationPreferenceRecord,
  CustomerRecord,
  LoyaltyAccountRecord,
  LoyaltyRewardRecord,
  LoyaltyTransactionRecord,
} from '../lib/api.ts';
import {
  handleHubExchangeRequest,
  getInMemoryHubTelemetryState,
  processHubTelemetryUpdate,
} from '../services/hub-telemetry-service.ts';

export const ecosystemRoutingRouter = Router();

async function verifyOwnerCtx(req: AuthRequest, res: Response) {
  const restaurantId = Number(req.params.restaurantId);
  if (!Number.isFinite(restaurantId) || restaurantId <= 0) {
    res.status(400).json({ error: 'Invalid restaurantId.' });
    return null;
  }
  const uid = req.user?.uid;
  const idToken = req.idToken;
  if (!uid || !idToken || !req.organisationId) {
    res.status(401).json({ error: 'Authentication required.' });
    return null;
  }
  if (req.memberRole !== 'owner') {
    res.status(403).json({ error: 'Owner authorization required.' });
    return null;
  }
  const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId, idToken);
  if (!restaurant || restaurant.ownerUid !== uid) {
    res.status(403).json({ error: 'Restaurant ownership verification failed.' });
    return null;
  }
  return {
    restaurantId,
    organisationId: req.organisationId,
    restaurant,
    ownerUid: uid,
    ownerEmail: req.user?.email || '',
    idToken,
  };
}

// ============================================================================
// PART 1: Machine-to-Machine Authenticated Stateless Routing Endpoints
// ============================================================================

/**
 * POST /api/v1/routing/events
 * Accepts HMAC-SHA256 signed events from POS, Website, SOP, or Intelligence
 * and immediately routes them without storing business payloads.
 */
ecosystemRoutingRouter.post('/routing/events', async (req: Request, res: Response) => {
  const auth = verifyAppRequest({
    headers: req.headers,
    method: 'POST',
    path: '/api/v1/routing/events',
    body: req.body,
  });
  if (!auth.valid) {
    return res.status(auth.statusCode).json({
      ok: false,
      error: auth.reason,
      payloadRetained: false,
    });
  }

  const result = await routeEcosystemEvent({
    rawEnvelope: req.body,
    authenticatedOrigin: auth.originApp,
  });

  return res.status(result.statusCode).json(result);
});

/**
 * POST /api/v1/routing/endpoints/register
 * Authenticated dynamic hosting URL registration so connections survive Cloud Run URL changes.
 */
ecosystemRoutingRouter.post('/routing/endpoints/register', (req: Request, res: Response) => {
  const auth = verifyAppRequest({
    headers: req.headers,
    method: 'POST',
    path: '/api/v1/routing/endpoints/register',
    body: req.body,
  });
  if (!auth.valid) {
    return res.status(auth.statusCode).json({ ok: false, error: auth.reason });
  }

  const deploymentUrl = String(req.body?.deploymentUrl || '').trim();
  const webhookUrl = req.body?.webhookUrl ? String(req.body.webhookUrl).trim() : undefined;
  const reg = registerDynamicAppEndpoint({
    appKey: auth.originApp,
    deploymentUrl,
    webhookUrl,
    allowLoopback: process.env.NODE_ENV === 'test',
  });
  if (!reg.ok) {
    return res.status(400).json({ ok: false, error: reg.error });
  }
  return res.json({
    ok: true,
    appKey: auth.originApp,
    record: reg.record,
  });
});

/**
 * POST /api/v1/routing/whatsapp/receipt-status
 * Receives Meta WhatsApp delivery status updates (sent/delivered/read/failed)
 * and routes status back to POS without retaining invoice payloads.
 */
ecosystemRoutingRouter.post('/routing/whatsapp/receipt-status', async (req: Request, res: Response) => {
  const auth = verifyAppRequest({
    headers: req.headers,
    method: 'POST',
    path: '/api/v1/routing/whatsapp/receipt-status',
    body: req.body,
  });
  if (!auth.valid) {
    return res.status(auth.statusCode).json({ ok: false, error: auth.reason });
  }

  const providerMessageId = String(req.body?.providerMessageId || '').trim();
  const deliveryStatus = String(req.body?.deliveryStatus || '').trim().toLowerCase() as
    | 'sent'
    | 'delivered'
    | 'read'
    | 'failed';
  if (!providerMessageId || !['sent', 'delivered', 'read', 'failed'].includes(deliveryStatus)) {
    return res.status(400).json({ ok: false, error: 'Valid providerMessageId and deliveryStatus are required.' });
  }

  const outcome = await applyWhatsAppReceiptWebhookStatus({
    providerMessageId,
    deliveryStatus,
    errorMessage: req.body?.errorMessage ? String(req.body.errorMessage) : null,
  });
  return res.json({ ok: true, ...outcome });
});

// ============================================================================
// PART 2: Owner Dashboard APIs (Registry, Truthful Probes, Monitor, Reconciliation, Loyalty)
// ============================================================================

/**
 * GET /api/v1/restaurants/:restaurantId/routing/overview
 * Returns permanent 4-app registry, truthful live status (never fabricated!), routing monitor metadata,
 * WhatsApp receipt tracking (API Submitted vs Delivery Status), and external integration status.
 */
ecosystemRoutingRouter.get(
  '/restaurants/:restaurantId/routing/overview',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const runLiveProbe = req.query.probe === 'true';
      const probes = runLiveProbe ? await probeAllEcosystemApps() : null;
      const registry = getEcosystemRegistrySnapshot();
      const monitor = getRoutingMonitorSnapshot();

      const cards = registry.map(({ spec, runtime }) => {
        const probed = probes?.find((p) => p.appKey === spec.appKey);
        const status = probed?.status || runtime.lastStatus;
        return {
          appKey: spec.appKey,
          logicalProjectId: spec.logicalProjectId,
          shortCode: spec.shortCode,
          displayName: spec.displayName,
          brandColorHex: spec.brandColorHex,
          brandColorName: spec.brandColorName,
          firebaseProjectId: spec.firebaseProjectId,
          firestoreDatabaseId: spec.firestoreDatabaseId,
          role: spec.role,
          isCentralGateway: spec.isCentralGateway,
          status,
          verifiedLive: status === 'Verified connected',
          serviceAvailable: status === 'Verified connected',
          hideCredentialsForm: status === 'Verified connected',
          deploymentUrl: runtime.deploymentUrl,
          webhookUrl: runtime.webhookUrl,
          keyVersion: runtime.keyVersion,
          keyFingerprint: runtime.keyFingerprint,
          lastHeartbeatAt: probed?.lastHeartbeatAt ?? runtime.lastHeartbeatAt,
          lastSuccessfulTransferAt: runtime.lastSuccessfulTransferAt,
          failedTransferCount: runtime.failedTransferCount,
          latencyMs: probed?.latencyMs ?? runtime.lastLatencyMs,
          probeMethod: probed?.probeMethod ?? runtime.lastProbeMethod,
          errorMessage: probed?.errorMessage ?? runtime.lastError,
        };
      });

      res.json({
        checkedAt: new Date().toISOString(),
        statelessGateway: true,
        payloadRetainedCount: 0,
        supportedEventTypes: SUPPORTED_ROUTING_EVENT_TYPES,
        apps: cards,
        monitor,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load routing overview.' });
    }
  }
);

/**
 * POST /api/v1/restaurants/:restaurantId/routing/apps/:appKey/probe
 * Runs a real, truthful connectivity probe for a single app or all apps ('all').
 */
ecosystemRoutingRouter.post(
  '/restaurants/:restaurantId/routing/apps/:appKey/probe',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const raw = String(req.params.appKey || '').toLowerCase();
      if (raw === 'all') {
        const results = await probeAllEcosystemApps();
        return res.json({ ok: true, results });
      }
      const appKey = resolveAppKeyFromIdentifier(raw);
      if (!appKey) {
        return res.status(400).json({ error: `Unknown ecosystem app "${raw}".` });
      }
      const result = await probeEcosystemAppConnection(appKey);
      return res.json({ ok: result.verifiedLive, result });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Connection probe failed.' });
    }
  }
);

/**
 * PUT /api/v1/restaurants/:restaurantId/routing/apps/:appKey/endpoint
 * Updates dynamic HTTPS deployment URL for POS, Website, SOP, or Intelligence.
 */
ecosystemRoutingRouter.put(
  '/restaurants/:restaurantId/routing/apps/:appKey/endpoint',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const appKey = resolveAppKeyFromIdentifier(String(req.params.appKey || ''));
      if (!appKey || !ECOSYSTEM_APP_ORDER.includes(appKey)) {
        return res.status(400).json({ error: 'Invalid ecosystem appKey.' });
      }
      const deploymentUrl = String(req.body?.deploymentUrl || '').trim();
      const webhookUrl = req.body?.webhookUrl ? String(req.body.webhookUrl).trim() : undefined;

      const reg = registerDynamicAppEndpoint({
        appKey,
        deploymentUrl,
        webhookUrl,
        allowLoopback: process.env.NODE_ENV !== 'production',
      });
      if (!reg.ok) {
        return res.status(400).json({ error: reg.error });
      }
      const probe = await probeEcosystemAppConnection(appKey);
      return res.json({ ok: true, record: reg.record, probe });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to update endpoint URL.' });
    }
  }
);

/**
 * POST /api/v1/restaurants/:restaurantId/routing/pos-reconciliation
 * Executes backup-first duplicate POS collection reconciliation & auto-purge (dryRun optional).
 */
ecosystemRoutingRouter.post(
  '/restaurants/:restaurantId/routing/pos-reconciliation',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const dryRun = req.body?.dryRun !== false;
      const adapter = createFirestoreReconciliationAdapter({
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        idToken: ctx.idToken,
      });

      const report = await executePosDuplicateReconciliationAndPurge({
        restaurantId: ctx.restaurantId,
        restaurantName: String(ctx.restaurant.name || 'Paanagam Café'),
        adapter,
        dryRun,
      });

      res.json({ ok: true, report });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'POS duplicate reconciliation failed.' });
    }
  }
);

/**
 * GET /api/v1/restaurants/:restaurantId/routing/pos-analytics/live
 * On-demand read-only POS analytics query (never copies POS sales/expenses into Intelligence).
 */
ecosystemRoutingRouter.get(
  '/restaurants/:restaurantId/routing/pos-analytics/live',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;
      const analytics = await queryPosDashboardAnalyticsOnDemand();
      res.json(analytics);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to query live POS analytics.' });
    }
  }
);

/**
 * POST /api/v1/restaurants/:restaurantId/routing/whatsapp/classify-order
 * Classifies Tamil/English WhatsApp messages and routes validated orders deterministically to POS.
 */
ecosystemRoutingRouter.post(
  '/restaurants/:restaurantId/routing/whatsapp/classify-order',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const text = String(req.body?.text || '').trim();
      const customerPhone = String(req.body?.customerPhone || '').trim();
      if (!text || !customerPhone) {
        return res.status(400).json({ error: 'text and customerPhone are required.' });
      }

      const menuDocs = await queryCollection<Record<string, any>>(
        `restaurants/${ctx.restaurantId}`,
        'menuItems',
        [{ field: 'ownerUid', op: 'EQUAL', value: ctx.ownerUid }],
        ctx.idToken
      ).catch(() => []);

      const authoritativeMenu = menuDocs.map((m) => ({
        sku: String(m.sku || m.id || ''),
        name: String(m.name || ''),
        tamilName: m.tamilName ? String(m.tamilName) : undefined,
        priceInr: Number(String(m.price || '0').replace(/[^\d.]/g, '')) || 0,
        inStock: m.inStock !== false,
      }));

      const outcome = await classifyAndRouteWhatsAppMessage({
        messageId: String(req.body?.messageId || `wa_${Date.now()}`),
        customerPhone,
        customerName: req.body?.customerName ? String(req.body.customerName) : null,
        text,
        customerConfirmed: Boolean(req.body?.customerConfirmed),
        authoritativeMenu,
        useGemini: req.body?.useGemini !== false,
      });

      res.json({ ok: true, outcome });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'WhatsApp order classification failed.' });
    }
  }
);

/**
 * GET /api/v1/restaurants/:restaurantId/routing/loyalty/personalized
 * Preserves all existing loyalty balances & ledger transactions while computing personalized rewards,
 * favourite products, visit streaks, VIP tiers, and consent-checked win-back offers.
 */
ecosystemRoutingRouter.get(
  '/restaurants/:restaurantId/routing/loyalty/personalized',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const rParent = `restaurants/${ctx.restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: ctx.ownerUid }];

      const [customers, loyaltyAccounts, loyaltyTransactions, loyaltyRewards, preferences] =
        await Promise.all([
          queryCollection<CustomerRecord>(rParent, 'customers', ownerFilter, ctx.idToken).catch(() => []),
          queryCollection<LoyaltyAccountRecord>(rParent, 'loyaltyAccounts', ownerFilter, ctx.idToken).catch(() => []),
          queryCollection<LoyaltyTransactionRecord>(rParent, 'loyaltyTransactions', ownerFilter, ctx.idToken).catch(() => []),
          queryCollection<LoyaltyRewardRecord>(rParent, 'loyaltyRewards', ownerFilter, ctx.idToken).catch(() => []),
          queryCollection<CommunicationPreferenceRecord>(rParent, 'communicationPreferences', ownerFilter, ctx.idToken).catch(() => []),
        ]);

      const analytics = await buildPersonalizedLoyaltyUpgrade({
        customers,
        loyaltyAccounts,
        loyaltyTransactions,
        loyaltyRewards,
        preferences,
        posOrdersOnDemand: [],
        useGeminiCopy: req.query.useGemini === 'true',
      });

      res.json({
        ok: true,
        ecosystemApps: Object.values(PERMANENT_ECOSYSTEM_APPS).map((a) => ({
          appKey: a.appKey,
          displayName: a.displayName,
        })),
        analytics,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to compute personalized loyalty analytics.' });
    }
  }
);

/**
 * POST /api/v1/restaurants/:restaurantId/routing/loyalty/sync-reward
 * Syncs an eligible personalized reward automatically to POS and Website.
 */
ecosystemRoutingRouter.post(
  '/restaurants/:restaurantId/routing/loyalty/sync-reward',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const { rewardCode, customerId, recommendation } = req.body || {};
      if (!rewardCode || !customerId || !recommendation) {
        return res.status(400).json({ error: 'rewardCode, customerId, and recommendation are required.' });
      }

      const synced = await syncEligibleRewardAcrossEcosystem({
        rewardCode: String(rewardCode),
        customerId: Number(customerId),
        recommendation,
      });
      res.json({ ok: !synced.blockedReason, ...synced });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to sync reward across ecosystem.' });
    }
  }
);

/**
 * POST /api/hub/telemetry (and /api/v1/hub/telemetry)
 * Receives automatic versioned POS analysis updates from baanusiv-ui/paanagam-ai-pos.
 * Authenticates POS, validates schema, prevents duplicates, processes in memory (zero DB duplication),
 * and acknowledges successfully processed updates.
 */
const handleTelemetryPost = async (req: Request, res: Response) => {
  const result = await processHubTelemetryUpdate({
    rawEnvelope: req.body,
    headers: req.headers as Record<string, string | string[] | undefined>,
    method: req.method,
    path: req.path,
    useGemini: req.query.useGemini !== 'false',
  });
  return res.status(result.statusCode).json(result);
};

ecosystemRoutingRouter.post('/hub/telemetry', handleTelemetryPost);
ecosystemRoutingRouter.post('/v1/hub/telemetry', handleTelemetryPost);

/**
 * POST /api/hub/exchange (and /api/v1/hub/exchange)
 * Handles secure data exchange and on-demand read-only POS queries.
 */
const handleExchangePost = async (req: Request, res: Response) => {
  const result = await handleHubExchangeRequest({
    rawBody: req.body,
    headers: req.headers as Record<string, string | string[] | undefined>,
    method: req.method,
    path: req.path,
  });
  return res.status(result.statusCode).json(result.responseData);
};

ecosystemRoutingRouter.post('/hub/exchange', handleExchangePost);
ecosystemRoutingRouter.post('/v1/hub/exchange', handleExchangePost);

/**
 * GET /api/v1/restaurants/:restaurantId/hub/telemetry
 * Owner dashboard endpoint to inspect the latest in-memory POS telemetry state.
 */
ecosystemRoutingRouter.get(
  '/restaurants/:restaurantId/hub/telemetry',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    const restaurantId = Number(req.params.restaurantId);
    const state = getInMemoryHubTelemetryState(restaurantId);
    return res.json({ ok: true, restaurantId, telemetryState: state });
  }
);
