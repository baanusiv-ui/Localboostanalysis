import { Router, type Request, type Response } from 'express';
import { RETAINED_CANONICAL_EVENTS, RETAINED_EVENT_ALIASES, RETAINED_ROUTING_EVENTS, isRetiredOperationalPath } from '../services/retained-ecosystem-scope.ts';
import {
  requireAuth,
  requireRole,
  verifyRestaurantTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import { queryCollection } from '../db/firestore-rest.ts';
import { verifyAppRequestAsync } from '../lib/pos-handshake.ts';
import {
  deriveEcosystemDisplayStatusAndDimensions,
  ECOSYSTEM_APP_ORDER,
  getEcosystemRegistrySnapshot,
  isPreviewCookieGatedUrl,
  PERMANENT_ECOSYSTEM_APPS,
  probeEcosystemAppConnection,
  recordAppHeartbeat,
  registerDynamicAppEndpoint,
  resolveAppKeyFromIdentifier,
  type EcosystemAppKey,
} from '../services/ecosystem-registry.ts';
import {
  acknowledgeRoutedEvent,
  applyWhatsAppReceiptWebhookStatus,
  classifyAndRouteWhatsAppMessage,
  getRetainedRoutingMonitorSnapshot,
  routeEcosystemEvent,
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
  buildIntelligenceDataDownload,
  getInMemoryHubTelemetryState,
  getPaginatedPosTelemetryDataset,
  handleHubExchangeRequest,
  handleIntelligenceSyncRequest,
  processHubTelemetryUpdate,
} from '../services/hub-telemetry-service.ts';

export const ecosystemRoutingRouter = Router();
ecosystemRoutingRouter.use((req, res, next) => {
  if (isRetiredOperationalPath(req.path)) {
    return res.status(410).json({ ok: false, error: 'Retired PBOS operational endpoint. Use the authoritative application.' });
  }
  next();
});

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
  const auth = await verifyAppRequestAsync({
    headers: req.headers,
    method: 'POST',
    path: req.originalUrl ? req.originalUrl.split('?')[0] : '/api/v1/routing/events',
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
    retainedOnly: true,
  });

  return res.status(result.statusCode).json(result);
});

/**
 * POST /api/v1/routing/endpoints/register
 * POST /api/intelligence/register (standardized canonical registration endpoint)
 * Authenticated dynamic hosting URL + metadata registration so connections survive Cloud Run URL changes.
 */
const handleEndpointRegistration = async (req: Request, res: Response) => {
  const auth = await verifyAppRequestAsync({
    headers: req.headers,
    method: 'POST',
    path: req.originalUrl ? req.originalUrl.split('?')[0] : req.path,
    body: req.body,
  });
  if (!auth.valid) {
    return res.status(auth.statusCode).json({ ok: false, error: auth.reason });
  }

  const deploymentUrl = String(
    req.body?.deploymentUrl || req.body?.endpointUrl || req.body?.baseUrl || ''
  ).trim();
  const webhookUrl = req.body?.webhookUrl ? String(req.body.webhookUrl).trim() : undefined;
  const firebaseProjectId =
    typeof req.body?.firebaseProjectId === 'string'
      ? req.body.firebaseProjectId.trim()
      : typeof req.body?.projectId === 'string'
        ? req.body.projectId.trim()
        : undefined;
  const capabilities = Array.isArray(req.body?.capabilities)
    ? req.body.capabilities.map((c: unknown) => String(c).trim()).filter(Boolean)
    : undefined;
  const eventSchemaVersion =
    typeof req.body?.eventSchemaVersion === 'string'
      ? req.body.eventSchemaVersion.trim()
      : typeof req.body?.schemaVersion === 'string'
        ? req.body.schemaVersion.trim()
        : undefined;
  const authIdentity =
    typeof req.body?.authIdentity === 'string'
      ? req.body.authIdentity.trim()
      : typeof req.body?.identity === 'string'
        ? req.body.identity.trim()
        : undefined;

  if (auth.originApp === 'sop') return res.status(410).json({ ok: false, error: 'SOP integration is retired from PBOS.' });
  const reg = registerDynamicAppEndpoint({
    appKey: auth.originApp,
    deploymentUrl,
    webhookUrl,
    firebaseProjectId,
    capabilities,
    eventSchemaVersion,
    authIdentity,
    allowLoopback: process.env.NODE_ENV === 'test',
  });
  if (!reg.ok) {
    return res.status(400).json({ ok: false, error: reg.error });
  }

  const spec = PERMANENT_ECOSYSTEM_APPS[auth.originApp];
  return res.json({
    ok: true,
    appKey: auth.originApp,
    identity: spec.logicalProjectId,
    authMode: auth.authMode,
    firebaseProjectId: reg.record.discoveredFirebaseProjectId || spec.firebaseProjectId,
    firestoreDatabaseId: spec.firestoreDatabaseId,
    previewCookieGateWarning: reg.record.isPreviewEndpoint
      ? 'Registered URL is an AI Studio preview host (ais-dev/ais-pre) which enforces browser cookie checks for server-to-server requests. Deploy to a public Cloud Run URL for live production automation.'
      : null,
    record: reg.record,
  });
};

ecosystemRoutingRouter.post('/routing/endpoints/register', handleEndpointRegistration);
ecosystemRoutingRouter.post('/intelligence/register', handleEndpointRegistration);
ecosystemRoutingRouter.post('/v1/intelligence/register', handleEndpointRegistration);

/**
 * POST /api/intelligence/heartbeat (and /api/v1/intelligence/heartbeat)
 * Authenticated periodic or on-deploy heartbeat that keeps liveness current and auto-updates changed URLs.
 */
const handleAppHeartbeat = async (req: Request, res: Response) => {
  const auth = await verifyAppRequestAsync({
    headers: req.headers,
    method: 'POST',
    path: req.originalUrl ? req.originalUrl.split('?')[0] : req.path,
    body: req.body,
  });
  if (!auth.valid) {
    return res.status(auth.statusCode).json({ ok: false, error: auth.reason });
  }

  const deploymentUrl = String(
    req.body?.deploymentUrl || req.body?.endpointUrl || req.body?.baseUrl || ''
  ).trim() || undefined;
  const webhookUrl = req.body?.webhookUrl ? String(req.body.webhookUrl).trim() : undefined;
  const capabilities = Array.isArray(req.body?.capabilities)
    ? req.body.capabilities.map((c: unknown) => String(c).trim()).filter(Boolean)
    : undefined;
  const eventSchemaVersion =
    typeof req.body?.eventSchemaVersion === 'string'
      ? req.body.eventSchemaVersion.trim()
      : typeof req.body?.schemaVersion === 'string'
        ? req.body.schemaVersion.trim()
        : undefined;

  if (auth.originApp === 'sop') return res.status(410).json({ ok: false, error: 'SOP integration is retired from PBOS.' });
  const hb = recordAppHeartbeat({
    appKey: auth.originApp,
    deploymentUrl,
    webhookUrl,
    capabilities,
    eventSchemaVersion,
    allowLoopback: process.env.NODE_ENV === 'test',
  });
  if (!hb.ok) {
    return res.status(400).json({ ok: false, error: hb.error });
  }

  return res.json({
    ok: true,
    appKey: auth.originApp,
    identity: PERMANENT_ECOSYSTEM_APPS[auth.originApp].logicalProjectId,
    authMode: auth.authMode,
    endpointUpdated: hb.endpointUpdated,
    lastHeartbeatAt: hb.record.lastHeartbeatAt,
    previewCookieGateWarning: hb.record.isPreviewEndpoint
      ? 'Heartbeat URL is a cookie-gated preview host; publish a production Cloud Run URL.'
      : null,
  });
};

ecosystemRoutingRouter.post('/intelligence/heartbeat', handleAppHeartbeat);
ecosystemRoutingRouter.post('/v1/intelligence/heartbeat', handleAppHeartbeat);

/**
 * POST /api/intelligence/events/acknowledge
 * POST /api/integration/v1/events/ack
 * Authenticated destination acknowledgment for routed events (metadata only; zero payload storage).
 */
const handleEventAcknowledge = async (req: Request, res: Response) => {
  const auth = await verifyAppRequestAsync({
    headers: req.headers,
    method: 'POST',
    path: req.originalUrl ? req.originalUrl.split('?')[0] : req.path,
    body: req.body,
  });
  if (!auth.valid) {
    return res.status(auth.statusCode).json({ ok: false, error: auth.reason, payloadRetained: false });
  }

  const eventId = String(req.body?.eventId || req.body?.id || '').trim();
  if (!eventId || eventId.length > 128) {
    return res.status(400).json({ ok: false, error: 'Valid eventId is required.', payloadRetained: false });
  }
  const rawStatus = String(req.body?.status || req.body?.ackStatus || 'acknowledged').trim().toLowerCase();
  const ackStatus: 'acknowledged' | 'failed' | 'rejected' =
    rawStatus === 'failed' || rawStatus === 'error'
      ? 'failed'
      : rawStatus === 'rejected'
        ? 'rejected'
        : 'acknowledged';

  const result = acknowledgeRoutedEvent({
    authenticatedApp: auth.originApp,
    eventId,
    idempotencyKey: typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
    ackStatus,
    destinationAckId: typeof req.body?.destinationAckId === 'string' ? req.body.destinationAckId : null,
    errorMessage: typeof req.body?.errorMessage === 'string' ? req.body.errorMessage : null,
    retainedOnly: true,
  });
  return res.status(result.statusCode).json(result);
};

ecosystemRoutingRouter.post('/intelligence/events/acknowledge', handleEventAcknowledge);
ecosystemRoutingRouter.post('/v1/intelligence/events/acknowledge', handleEventAcknowledge);
ecosystemRoutingRouter.post('/integration/v1/events/ack', handleEventAcknowledge);

/**
 * GET /api/integration/v1/manifest (and /api/intelligence/manifest)
 * Public-safe machine-readable integration contract manifest (ZERO secrets or keys exposed).
 */
const handleIntegrationManifest = (_req: Request, res: Response) => {
  const intelligenceUrl = (
    process.env.PRODUCTION_APP_URL ||
    process.env.PAANAGAM_INTELLIGENCE_URL ||
    process.env.APP_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');

  return res.json({
    ok: true,
    contractVersion: '2.0',
    generatedAt: new Date().toISOString(),
    hub: {
      identity: PERMANENT_ECOSYSTEM_APPS.intelligence.logicalProjectId,
      firebaseProjectId: PERMANENT_ECOSYSTEM_APPS.intelligence.firebaseProjectId,
      firestoreDatabaseId: PERMANENT_ECOSYSTEM_APPS.intelligence.firestoreDatabaseId,
      reportedUrl: intelligenceUrl || null,
      isPreviewCookieGated: isPreviewCookieGatedUrl(intelligenceUrl),
      statelessRoutingGateway: true,
      payloadRetained: false,
    },
    applications: ECOSYSTEM_APP_ORDER.filter((key) => key !== 'sop').map((appKey) => {
      const spec = PERMANENT_ECOSYSTEM_APPS[appKey];
      return {
        appKey: spec.appKey,
        identity: spec.logicalProjectId,
        legacyAliases: spec.legacyAliases || [],
        displayName: spec.displayName,
        firebaseProjectId: spec.firebaseProjectId,
        firestoreDatabaseId: spec.firestoreDatabaseId,
        authoritativeDatasets: spec.authoritativeDatasets,
        isCentralGateway: spec.isCentralGateway,
      };
    }),
    authentication: {
      modes: [
        {
          name: 'hmac_sha256',
          headers: ['x-paanagam-app', 'x-paanagam-timestamp', 'x-paanagam-nonce', 'x-paanagam-signature'],
          canonicalFormat: '<appKey>|<METHOD>|<PATH>|<ISO_TIMESTAMP>|<NONCE>|<SHA256_HEX_BODY>',
          timestampSkewWindowSeconds: 300,
          replayProtectionWindowSeconds: 600,
          keyRotationSupported: true,
        },
        {
          name: 'website_token_hmac',
          headers: [
            'x-paanagam-token',
            'x-paanagam-timestamp',
            'x-paanagam-nonce',
            'x-paanagam-signature',
          ],
          notes: 'Scoped per-app X-Paanagam-Token verified alongside HMAC-SHA256 X-Paanagam-Signature.',
        },
      ],
      secretsExposedInManifest: false,
    },
    endpoints: {
      register: '/api/intelligence/register',
      heartbeat: '/api/intelligence/heartbeat',
      routeEvent: '/api/v1/routing/events',
      acknowledgeEvent: '/api/intelligence/events/acknowledge',
      acknowledgeEventCompat: '/api/integration/v1/events/ack',
      manifest: '/api/integration/v1/manifest',
      telemetry: '/api/hub/telemetry',
      exchange: '/api/hub/exchange',
    },
    events: {
      schemaVersion: '2.0',
      canonical: RETAINED_CANONICAL_EVENTS,
      legacyToCanonicalMap: RETAINED_EVENT_ALIASES,
      envelopeFields: [
        'eventId',
        'eventType',
        'originApp (or source)',
        'destinationApp (or destination)',
        'outletId (or outlet)',
        'timestamp',
        'schemaVersion',
        'idempotencyKey',
        'payload',
      ],
    },
  });
};

ecosystemRoutingRouter.get('/integration/v1/manifest', handleIntegrationManifest);
ecosystemRoutingRouter.get('/intelligence/manifest', handleIntegrationManifest);

/**
 * POST /api/v1/routing/whatsapp/receipt-status
 * Receives Meta WhatsApp delivery status updates (sent/delivered/read/failed)
 * and routes status back to POS without retaining invoice payloads.
 */
ecosystemRoutingRouter.post('/routing/whatsapp/receipt-status', async (req: Request, res: Response) => {
  const auth = await verifyAppRequestAsync({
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
      const probes = runLiveProbe ? await Promise.all(ECOSYSTEM_APP_ORDER.filter((key) => key !== 'sop').map((key) => probeEcosystemAppConnection(key))) : null;
      const registry = getEcosystemRegistrySnapshot().filter(({ spec }) => spec.appKey !== 'sop');
      const monitor = getRetainedRoutingMonitorSnapshot();

      const cards = registry.map(({ spec, runtime }) => {
        const probed = probes?.find((p) => p.appKey === spec.appKey);
        const status = probed?.status || runtime.lastStatus;
        const effectiveProjectId =
          probed?.firebaseProjectId || runtime.discoveredFirebaseProjectId || spec.firebaseProjectId;
        const projectVerified =
          probed?.firebaseProjectIdVerified ??
          Boolean(runtime.firebaseProjectIdVerified || spec.firebaseProjectIdVerifiedBySpec);
        const derivedMeta =
          probed
            ? { displayStatus: probed.displayStatus, dimensions: probed.dimensions }
            : deriveEcosystemDisplayStatusAndDimensions({
                appKey: spec.appKey,
                status,
                deploymentUrl: runtime.deploymentUrl,
                lastHeartbeatAt: runtime.lastHeartbeatAt,
                lastSuccessfulTransferAt: runtime.lastSuccessfulTransferAt,
                errorCode: null,
                errorMessage: runtime.lastError,
                probeMethod: runtime.lastProbeMethod,
              });
        return {
          appKey: spec.appKey,
          logicalProjectId: spec.logicalProjectId,
          shortCode: spec.shortCode,
          displayName: spec.displayName,
          brandColorHex: spec.brandColorHex,
          brandColorName: spec.brandColorName,
          firebaseProjectId: effectiveProjectId,
          firebaseProjectIdVerified: projectVerified,
          firestoreDatabaseId: spec.firestoreDatabaseId,
          role: spec.role,
          isCentralGateway: spec.isCentralGateway,
          status,
          displayStatus: derivedMeta.displayStatus,
          dimensions: derivedMeta.dimensions,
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
        supportedEventTypes: RETAINED_ROUTING_EVENTS,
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
        const results = await Promise.all(ECOSYSTEM_APP_ORDER.filter((key) => key !== 'sop').map((key) => probeEcosystemAppConnection(key)));
        return res.json({ ok: true, results });
      }
      const appKey = resolveAppKeyFromIdentifier(raw);
      if (!appKey || appKey === 'sop') {
        return res.status(400).json({ error: `Unknown or retired ecosystem app "${raw}".` });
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
      if (!appKey || appKey === 'sop' || !ECOSYSTEM_APP_ORDER.includes(appKey)) {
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
 * POST /api/intelligence/telemetry/push (and /api/v1/intelligence/telemetry/push)
 * Receives automatic versioned POS analysis updates from baanusiv-ui/paanagam-ai-pos.
 * Authenticates POS, validates schema, prevents duplicates via metadata-only idempotency,
 * processes in memory (zero DB duplication), and returns durable acknowledgment.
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
ecosystemRoutingRouter.post('/intelligence/telemetry/push', handleTelemetryPost);
ecosystemRoutingRouter.post('/v1/intelligence/telemetry/push', handleTelemetryPost);

/**
 * GET /api/intelligence/telemetry/:dataset (and /api/v1/intelligence/telemetry/:dataset)
 * Paginated retrieval for all 18 POS datasets without silent truncation.
 * Accepts either signed app handshake headers OR authenticated owner/manager session token.
 */
const handleTelemetryDatasetGet = async (req: Request, res: Response) => {
  const appAuth = await verifyAppRequestAsync({
    headers: req.headers as Record<string, string | string[] | undefined>,
    method: req.method,
    path: req.path,
    body: '',
  });
  if (!appAuth.valid) {
    // Allow authenticated browser owner/manager sessions as well
    return requireAuth(req as AuthRequest, res, () => {
      const restaurantId = Number(req.query.restaurantId || 1);
      const result = getPaginatedPosTelemetryDataset({
        restaurantId,
        dataset: String(req.params.dataset || ''),
        page: Number(req.query.page || 1),
        limit: Number(req.query.limit || 50),
        since: typeof req.query.since === 'string' ? req.query.since : null,
      });
      return res.status(result.statusCode).json(result);
    });
  }

  const restaurantId = Number(req.query.restaurantId || 1);
  const result = getPaginatedPosTelemetryDataset({
    restaurantId,
    dataset: String(req.params.dataset || ''),
    page: Number(req.query.page || 1),
    limit: Number(req.query.limit || 50),
    since: typeof req.query.since === 'string' ? req.query.since : null,
  });
  return res.status(result.statusCode).json(result);
};

ecosystemRoutingRouter.get('/intelligence/telemetry/:dataset', handleTelemetryDatasetGet);
ecosystemRoutingRouter.get('/v1/intelligence/telemetry/:dataset', handleTelemetryDatasetGet);

/**
 * POST /api/intelligence/sync (and /api/v1/intelligence/sync)
 * Batch incremental synchronization & cursor exchange with baanusiv-ui/paanagam-ai-pos.
 */
const handleIntelligenceSync = async (req: Request, res: Response) => {
  const result = await handleIntelligenceSyncRequest({
    rawBody: req.body,
    headers: req.headers as Record<string, string | string[] | undefined>,
    method: req.method,
    path: req.path,
    useGemini: req.query.useGemini !== 'false',
  });
  return res.status(result.statusCode).json(result.data);
};

ecosystemRoutingRouter.post('/intelligence/sync', handleIntelligenceSync);
ecosystemRoutingRouter.post('/v1/intelligence/sync', handleIntelligenceSync);

/**
 * GET /api/intelligence/data/download (and /api/v1/intelligence/data/download)
 * Authenticated on-demand download of live in-memory POS telemetry datasets (no permanent DB duplication).
 */
const handleIntelligenceDownload = async (req: Request, res: Response) => {
  const appAuth = await verifyAppRequestAsync({
    headers: req.headers as Record<string, string | string[] | undefined>,
    method: req.method,
    path: req.path,
    body: '',
  });
  const respondDownload = () => {
    const restaurantId = Number(req.query.restaurantId || 1);
    const dataset = typeof req.query.dataset === 'string' ? req.query.dataset : null;
    const payload = buildIntelligenceDataDownload({ restaurantId, dataset });
    return res.json(payload);
  };
  if (!appAuth.valid) {
    return requireAuth(req as AuthRequest, res, respondDownload);
  }
  return respondDownload();
};

ecosystemRoutingRouter.get('/intelligence/data/download', handleIntelligenceDownload);
ecosystemRoutingRouter.get('/v1/intelligence/data/download', handleIntelligenceDownload);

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
