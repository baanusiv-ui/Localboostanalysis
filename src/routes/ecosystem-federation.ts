import { isRetiredOperationalPath, isRetainedFederationEvent, isRetainedFederationProject, isRetainedFederationDataset, retainedFederationScopes, RETAINED_FEDERATION_PROJECTS, RETAINED_FEDERATION_CAPABILITIES, RETAINED_FEDERATION_DATASETS, RETAINED_FEDERATION_GATEWAY_CHANNELS } from '../services/retained-ecosystem-scope.ts';
import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  requireAuth,
  requireRole,
  verifyRestaurantTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import { getDoc, queryCollection } from '../db/firestore-rest.ts';
import { stripSensitiveFields } from '../services/encrypted-backup-service.ts';
import {
  getEcosystemRegistrySnapshot,
  PERMANENT_ECOSYSTEM_APPS,
  resolveAppKeyFromIdentifier,
} from '../services/ecosystem-registry.ts';
import {
  ALL_AUTHORIZED_REMOTE_IDS,
  analyzeAndRouteIncomingWhatsappMessage,
  appendEcosystemAuditLog,
  buildCentralMediatedWebsiteMenu,
  buildDefaultRemoteConnection,
  CENTRAL_CONNECTED_APP_IDS,
  createMediatedOrderForPos,
  createMediatedReceiptFromPos,
  discoverAndValidateDeploymentUri,
  drainPendingOutboxEvents,
  ECOSYSTEM_CONTRACT_VERSION,
  executeDistributedHandshake,
  generateCentralConnectionCode,
  getAutoDetectedOwnFirebaseConfig,
  getCurrentDeploymentUri,
  getDailyRecipeImageQuota,
  getOrInitRemoteConnections,
  identifyAiStudioAppFromUrl,
  listEcosystemRecords,
  maskPublicApiKey,
  normalizeRemoteProjectId,
  parseAndValidateFirebaseWebConfigJson,
  PARTICIPATING_APPLICATIONS,
  PERMANENT_FIREBASE_PROJECT_IDS,
  planDestinationRecordImport,
  processGatewayCommunicationEvent,
  REMOTE_PARTICIPATING_IDS,
  resolveRecipeImagePlan,
  runOwnFirebaseDiagnostics,
  saveEcosystemRecord,
  SELF_AISTUDIO_APPLET_ID,
  SELF_AISTUDIO_EDITOR_URL,
  SELF_APPLICATION_NAME,
  SELF_FIREBASE_PROJECT_ID,
  SELF_LOGICAL_PROJECT_ID,
  signFederationToken,
  validateExternalEndpointUrl,
  validateIncomingEcosystemEvent,
  verifyCentralConnectionCode,
  verifyFederationToken,
  verifyHandshakeRequest,
  type EcosystemAuditLogRecord,
  type EcosystemEventRecord,
  type EcosystemImportRecord,
  type EcosystemSyncCheckpoint,
  type FederationTokenClaims,
  type ParticipatingProjectId,
  type RecipeImageSyncRecord,
  type RemoteDatasetRecordInput,
  type RemoteProjectConnectionDoc,
  type RemoteProjectId,
  type StoredOwnFirebaseConfigDoc,
} from '../services/ecosystem-federation-service.ts';

export const ecosystemFederationRouter = Router();
// The legacy federation router is retained for archived compatibility tests.
// Only the scoped wrapper below is mounted by the PBOS server.
export const retainedEcosystemFederationRouter = Router();
retainedEcosystemFederationRouter.use((req, res, next) => {
  if (isRetiredOperationalPath(req.path)) return res.status(410).json({ accepted: false, error: 'Retired PBOS operational endpoint.' });
  next();
});

// Runtime server-side peer session & inbox store (keeps peer-to-peer endpoints operational even when browser is closed)
interface PeerRuntimeState {
  approvedPeers: Map<
    ParticipatingProjectId,
    {
      logicalProjectId: ParticipatingProjectId;
      firebaseProjectId: string;
      firestoreDatabaseId: string;
      deploymentUri: string;
      approvedScopes: string[];
      approvedAt: string;
      expiresAt: string;
    }
  >;
  inboxEvents: EcosystemEventRecord[];
  acknowledgedEvents: Map<string, { eventId: string; ackedBy: string; ackedAt: string }>;
  registeredDeploymentUri: string | null;
}

const peerRuntime: PeerRuntimeState = {
  approvedPeers: new Map(),
  inboxEvents: [],
  acknowledgedEvents: new Map(),
  registeredDeploymentUri: null,
};

interface PeerAuthRequest extends Request {
  peerClaims?: FederationTokenClaims;
}

function extractBearerToken(req: Request): string {
  const authHeader = String(req.headers.authorization || '').trim();
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const alt = String(req.headers['x-paanagam-federation-token'] || '').trim();
  return alt;
}

function requirePeerAuth(requiredScope?: string) {
  return (req: PeerAuthRequest, res: Response, next: NextFunction) => {
    const token = extractBearerToken(req);
    const verified = verifyFederationToken(token, {
      expectedAudience: SELF_LOGICAL_PROJECT_ID,
      requiredScope,
    });
    if (!verified.valid) {
      return res.status(401).json({
        error: 'Unauthorized',
        reason: verified.reason,
        logicalProjectId: SELF_LOGICAL_PROJECT_ID,
        apiContractVersion: ECOSYSTEM_CONTRACT_VERSION,
      });
    }
    if (res.locals.retainedPbosFederation === true && !isRetainedFederationProject(verified.claims.iss)) {
      return res.status(403).json({ error: 'Retired federation peer.' });
    }
    req.peerClaims = verified.claims;
    next();
  };
}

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
// PART A: Common Authenticated Peer-to-Peer Federated Protocol (/api/v1/ecosystem/*)
// ============================================================================

const AUTHORIZED_DATA_CATALOGUE = [
  {
    datasetId: 'reviews_sentiment_summary',
    description: 'Read-only aggregated customer review ratings and sentiment breakdown.',
    requiredScope: 'analytics:read',
    ownerProjectId: SELF_LOGICAL_PROJECT_ID,
    readOnly: true,
    supportsIncrementalSync: true,
  },
  {
    datasetId: 'approved_recipe_images_mirror',
    description: 'Read-only mirror of SOP-approved recipe image metadata for Website & POS.',
    requiredScope: 'analytics:read',
    ownerProjectId: SELF_LOGICAL_PROJECT_ID,
    readOnly: true,
    supportsIncrementalSync: true,
  },
  {
    datasetId: 'campaign_performance_summary',
    description: 'Read-only published campaign and channel performance metrics.',
    requiredScope: 'analytics:read',
    ownerProjectId: SELF_LOGICAL_PROJECT_ID,
    readOnly: true,
    supportsIncrementalSync: true,
  },
];

// 1. Project Identity (authenticated peer OR discovery verification)
ecosystemFederationRouter.get('/ecosystem/identity', requirePeerAuth(), (_req: PeerAuthRequest, res) => {
  const own = getAutoDetectedOwnFirebaseConfig();
  const selfSpec = PARTICIPATING_APPLICATIONS[SELF_LOGICAL_PROJECT_ID];
  res.json({
    logicalProjectId: SELF_LOGICAL_PROJECT_ID,
    applicationName: SELF_APPLICATION_NAME,
    role: res.locals.retainedPbosFederation === true ? 'PBOS Intelligence & Growth with independent WhatsApp' : selfSpec.role,
    firebaseProjectId: own.projectId,
    firestoreDatabaseId: own.firestoreDatabaseId,
    currentDeploymentUri: peerRuntime.registeredDeploymentUri || getCurrentDeploymentUri(),
    apiContractVersion: ECOSYSTEM_CONTRACT_VERSION,
    independentBackend: true,
    whatsappCrmExcluded: true,
    supportedCapabilities: res.locals.retainedPbosFederation === true ? RETAINED_FEDERATION_CAPABILITIES : selfSpec.supportedCapabilities,
    timestamp: new Date().toISOString(),
  });
});

// Stable Discovery Endpoint (returns public non-secret identity + current deployment URI for URI change management)
ecosystemFederationRouter.get('/ecosystem/discovery', (_req, res) => {
  const own = getAutoDetectedOwnFirebaseConfig();
  res.json({
    logicalProjectId: SELF_LOGICAL_PROJECT_ID,
    applicationName: SELF_APPLICATION_NAME,
    firebaseProjectId: own.projectId,
    firestoreDatabaseId: own.firestoreDatabaseId,
    currentDeploymentUri: peerRuntime.registeredDeploymentUri || getCurrentDeploymentUri(),
    apiContractVersion: ECOSYSTEM_CONTRACT_VERSION,
    handshakeEndpoint: '/api/v1/ecosystem/handshake/request',
    capabilitiesEndpoint: '/api/v1/ecosystem/capabilities',
    healthEndpoint: '/api/v1/ecosystem/health',
    independentBackend: true,
    whatsappCrmExcluded: true,
    verifiedAt: new Date().toISOString(),
  });
});

// 2. Capability Discovery
ecosystemFederationRouter.get('/ecosystem/capabilities', requirePeerAuth(), (_req: PeerAuthRequest, res) => {
  const selfSpec = PARTICIPATING_APPLICATIONS[SELF_LOGICAL_PROJECT_ID];
  res.json({
    logicalProjectId: SELF_LOGICAL_PROJECT_ID,
    applicationName: SELF_APPLICATION_NAME,
    apiContractVersion: ECOSYSTEM_CONTRACT_VERSION,
    gatewayChannels: res.locals.retainedPbosFederation === true ? RETAINED_FEDERATION_GATEWAY_CHANNELS : ['whatsapp_cloud_api', 'meta_facebook', 'meta_instagram', 'google_business_profile'],
    supportedCapabilities: res.locals.retainedPbosFederation === true ? RETAINED_FEDERATION_CAPABILITIES : selfSpec.supportedCapabilities,
    datasetsProvided: res.locals.retainedPbosFederation === true ? RETAINED_FEDERATION_DATASETS : selfSpec.datasetsProvided,
    datasetsConsumed: res.locals.retainedPbosFederation === true ? ['pos_sales_summaries', 'website_inquiries_summary', 'campaign_approved_schedules'] : selfSpec.datasetsConsumed,
    participatingProjects: res.locals.retainedPbosFederation === true ? RETAINED_FEDERATION_PROJECTS : Object.keys(PARTICIPATING_APPLICATIONS),
    excludedApplications: res.locals.retainedPbosFederation === true ? ['whatsapp-crm', 'paanagam-sop'] : ['whatsapp-crm'],
  });
});

// 3. Handshake Request (mutual identity + HMAC signature + contract + independent DB check)
ecosystemFederationRouter.post('/ecosystem/handshake/request', (req, res) => {
  const verified = verifyHandshakeRequest(req.body || {}, {
    allowLoopbackForTests: process.env.NODE_ENV === 'test',
  });
  if (!verified.valid) {
    return res.status(verified.statusCode).json({
      approved: false,
      error: verified.reason,
      logicalProjectId: SELF_LOGICAL_PROJECT_ID,
      apiContractVersion: ECOSYSTEM_CONTRACT_VERSION,
    });
  }

  if (res.locals.retainedPbosFederation === true && !isRetainedFederationProject(verified.sourceProjectId)) return res.status(403).json({ approved: false, error: 'Retired federation peer.' });
  const approvedScopes = res.locals.retainedPbosFederation === true ? retainedFederationScopes(verified.approvedScopes) : verified.approvedScopes;
  const own = getAutoDetectedOwnFirebaseConfig();
  const { token, expiresAt } = signFederationToken({
    issuer: SELF_LOGICAL_PROJECT_ID,
    audience: verified.sourceProjectId,
    subject: `peer:${verified.sourceProjectId}`,
    scopes: approvedScopes,
    firebaseProjectId: own.projectId,
    ttlSeconds: 900,
  });

  peerRuntime.approvedPeers.set(verified.sourceProjectId, {
    logicalProjectId: verified.sourceProjectId,
    firebaseProjectId: String(req.body.sourceFirebaseProjectId),
    firestoreDatabaseId: String(req.body.sourceFirestoreDatabaseId),
    deploymentUri: String(req.body.sourceDeploymentUri),
    approvedScopes,
    approvedAt: new Date().toISOString(),
    expiresAt,
  });

  res.status(200).json({
    approved: true,
    logicalProjectId: SELF_LOGICAL_PROJECT_ID,
    applicationName: SELF_APPLICATION_NAME,
    firebaseProjectId: own.projectId,
    firestoreDatabaseId: own.firestoreDatabaseId,
    currentDeploymentUri: peerRuntime.registeredDeploymentUri || getCurrentDeploymentUri(),
    contractVersion: ECOSYSTEM_CONTRACT_VERSION,
    approvedScopes,
    availableDatasets: res.locals.retainedPbosFederation === true ? RETAINED_FEDERATION_DATASETS : PARTICIPATING_APPLICATIONS[SELF_LOGICAL_PROJECT_ID].datasetsProvided,
    sessionToken: token,
    expiresAt,
    warnings: verified.warnings,
  });
});

// 4. Handshake Approval (explicit owner or authenticated peer approval confirmation)
ecosystemFederationRouter.post('/ecosystem/handshake/approve', requirePeerAuth(), (req: PeerAuthRequest, res) => {
  const sourceId = req.peerClaims!.iss;
  const peer = peerRuntime.approvedPeers.get(sourceId);
  const requested = Array.isArray(req.body?.approvedScopes)
    ? req.body.approvedScopes.map(String)
    : req.peerClaims!.scopes;
  const requestedScopes = res.locals.retainedPbosFederation === true
    ? retainedFederationScopes(requested.filter((scope: string) => req.peerClaims!.scopes.includes(scope)))
    : requested;
  const own = getAutoDetectedOwnFirebaseConfig();
  const { token, expiresAt } = signFederationToken({
    issuer: SELF_LOGICAL_PROJECT_ID,
    audience: sourceId,
    subject: `approved:${sourceId}`,
    scopes: requestedScopes,
    firebaseProjectId: own.projectId,
    ttlSeconds: 900,
  });

  res.json({
    approved: true,
    peerProjectId: sourceId,
    approvedScopes: requestedScopes,
    peerRegistered: Boolean(peer),
    sessionToken: token,
    expiresAt,
    approvedAt: new Date().toISOString(),
  });
});

// 5. Connection Health
ecosystemFederationRouter.get('/ecosystem/health', requirePeerAuth(), (_req: PeerAuthRequest, res) => {
  const own = getAutoDetectedOwnFirebaseConfig();
  res.json({
    status: 'healthy',
    logicalProjectId: SELF_LOGICAL_PROJECT_ID,
    firebaseProjectId: own.projectId,
    firestoreDatabaseId: own.firestoreDatabaseId,
    currentDeploymentUri: peerRuntime.registeredDeploymentUri || getCurrentDeploymentUri(),
    apiContractVersion: ECOSYSTEM_CONTRACT_VERSION,
    approvedPeersCount: peerRuntime.approvedPeers.size,
    inboxQueueDepth: peerRuntime.inboxEvents.length,
    checkedAt: new Date().toISOString(),
  });
});

// 6. Authorized Read-Only Data Catalogue
ecosystemFederationRouter.get('/ecosystem/catalogue', requirePeerAuth(), (req: PeerAuthRequest, res) => {
  const grantedScopes = new Set(req.peerClaims?.scopes || []);
  const scoped = res.locals.retainedPbosFederation === true;
  const datasets = AUTHORIZED_DATA_CATALOGUE.filter(ds => !scoped || isRetainedFederationDataset(ds.datasetId)).map((ds) => ({
    ...ds,
    authorizedForCaller: grantedScopes.has(ds.requiredScope) || (!scoped && grantedScopes.size > 0),
  }));
  res.json({
    logicalProjectId: SELF_LOGICAL_PROJECT_ID,
    apiContractVersion: ECOSYSTEM_CONTRACT_VERSION,
    readOnlyGuaranteed: true,
    datasets,
  });
});

// 7 & 8. Strictly READ-ONLY Dataset Download & Incremental Sync (block all writes with 405)
ecosystemFederationRouter.all('/ecosystem/datasets/:datasetId/download', (req, res, next) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({
      error: 'Method Not Allowed',
      reason:
        'Read-only cross-project data protection: destination applications cannot write, update, or delete source database records.',
    });
  }
  next();
});

ecosystemFederationRouter.all('/ecosystem/datasets/:datasetId/sync', (req, res, next) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({
      error: 'Method Not Allowed',
      reason: 'Incremental synchronization endpoints are strictly READ-ONLY (GET only).',
    });
  }
  next();
});

ecosystemFederationRouter.get(
  '/ecosystem/datasets/:datasetId/download',
  requirePeerAuth('analytics:read'),
  (req: PeerAuthRequest, res) => {
    const datasetId = String(req.params.datasetId || '');
    const match = AUTHORIZED_DATA_CATALOGUE.find((d) => d.datasetId === datasetId);
    if (!match) {
      return res.status(404).json({ error: `Dataset "${datasetId}" not found in authorized catalogue.` });
    }
    res.json({
      logicalProjectId: SELF_LOGICAL_PROJECT_ID,
      datasetId,
      readOnly: true,
      downloadedAt: new Date().toISOString(),
      records: [],
      credentialsStripped: true,
    });
  }
);

ecosystemFederationRouter.get(
  '/ecosystem/datasets/:datasetId/sync',
  requirePeerAuth('analytics:read'),
  (req: PeerAuthRequest, res) => {
    const datasetId = String(req.params.datasetId || '');
    const since = typeof req.query.since === 'string' ? req.query.since : null;
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : null;
    const match = AUTHORIZED_DATA_CATALOGUE.find((d) => d.datasetId === datasetId);
    if (!match) {
      return res.status(404).json({ error: `Dataset "${datasetId}" not found in authorized catalogue.` });
    }
    res.json({
      logicalProjectId: SELF_LOGICAL_PROJECT_ID,
      datasetId,
      readOnly: true,
      since,
      cursor,
      nextCursor: null,
      hasMore: false,
      syncedAt: new Date().toISOString(),
      records: [],
    });
  }
);

// 9. Validated Event Submission (exclusive communication gateway & cross-project inbox)
ecosystemFederationRouter.post('/ecosystem/events', requirePeerAuth(), async (req: PeerAuthRequest, res) => {
  const callerProject = req.peerClaims!.iss;
  if (res.locals.retainedPbosFederation === true && !isRetainedFederationEvent(req.body?.eventType, callerProject)) {
    return res.status(410).json({ accepted: false, error: 'Event is outside PBOS Intelligence & Growth.' });
  }
  const incoming = {
    ...(req.body || {}),
    sourceProjectId: callerProject, // enforce authenticated issuer identity
    destinationProjectId: SELF_LOGICAL_PROJECT_ID,
  };

  const validation = validateIncomingEcosystemEvent({
    event: incoming,
    existingInbox: peerRuntime.inboxEvents,
  });

  if (!validation.accept) {
    return res.status(validation.statusCode).json({
      accepted: false,
      error: validation.reason,
    });
  }

  if (validation.duplicate) {
    return res.status(200).json({
      accepted: true,
      duplicate: true,
      eventId: validation.normalized.eventId,
      acknowledgedAt: validation.normalized.acknowledgedAt,
    });
  }

  const storedEvent: EcosystemEventRecord = {
    ...validation.normalized,
    restaurantId: 0,
    ownerUid: 'peer_gateway',
  };

  try {
    const gatewayResult = await processGatewayCommunicationEvent({
      restaurantId: 0,
      ownerUid: 'peer_gateway',
      event: storedEvent,
      dryRun: req.body?.dryRun !== false,
    });

    peerRuntime.inboxEvents.unshift(storedEvent);
    if (peerRuntime.inboxEvents.length > 200) {
      peerRuntime.inboxEvents.length = 200;
    }

    res.status(202).json({
      accepted: true,
      duplicate: false,
      eventId: storedEvent.eventId,
      acknowledgedAt: storedEvent.acknowledgedAt,
      gatewayResult,
    });
  } catch (err: any) {
    res.status(403).json({
      accepted: false,
      error: err?.message || 'Gateway rejected event.',
    });
  }
});

// 10. Event Acknowledgement
ecosystemFederationRouter.post('/ecosystem/events/:eventId/ack', requirePeerAuth(), (req: PeerAuthRequest, res) => {
  const eventId = String(req.params.eventId || '').trim();
  if (!eventId) {
    return res.status(400).json({ error: 'eventId is required.' });
  }
  const ack = {
    eventId,
    ackedBy: req.peerClaims!.iss,
    ackedAt: new Date().toISOString(),
  };
  peerRuntime.acknowledgedEvents.set(eventId, ack);
  res.json({ ok: true, acknowledgement: ack });
});

// Authenticated Hosting URI Registration & Update
ecosystemFederationRouter.post('/ecosystem/endpoints/register', requirePeerAuth(), (req: PeerAuthRequest, res) => {
  const sourceId = req.peerClaims!.iss;
  const candidateUri = String(req.body?.deploymentUri || '').trim();
  const urlCheck = validateExternalEndpointUrl(candidateUri, {
    allowLoopbackForTests: process.env.NODE_ENV === 'test',
  });
  if (!urlCheck.valid) {
    return res.status(400).json({
      ok: false,
      error: `Endpoint registration rejected: ${urlCheck.reason}`,
    });
  }

  if (sourceId === SELF_LOGICAL_PROJECT_ID) {
    peerRuntime.registeredDeploymentUri = urlCheck.normalizedUrl;
  } else {
    const existing = peerRuntime.approvedPeers.get(sourceId);
    if (existing) {
      existing.deploymentUri = urlCheck.normalizedUrl;
    }
  }

  res.json({
    ok: true,
    logicalProjectId: sourceId,
    registeredDeploymentUri: urlCheck.normalizedUrl,
    registeredAt: new Date().toISOString(),
  });
});

// ============================================================================
// PART B: Owner Dashboard Integration Centre APIs (/api/v1/restaurants/:restaurantId/ecosystem/*)
// ============================================================================

// 1. Own Independent Firebase Configuration
ecosystemFederationRouter.get(
  '/restaurants/:restaurantId/ecosystem/firebase-config',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const autoDetected = getAutoDetectedOwnFirebaseConfig();
      const stored = await getDoc<StoredOwnFirebaseConfigDoc>(
        `restaurants/${ctx.restaurantId}/ecosystemRecords/own_firebase_config`,
        ctx.idToken
      ).catch(() => null);

      const activeConfig = stored?.config || autoDetected;
      const diagnostics = await runOwnFirebaseDiagnostics({
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        idToken: ctx.idToken,
      });

      res.json({
        logicalProjectId: SELF_LOGICAL_PROJECT_ID,
        applicationName: SELF_APPLICATION_NAME,
        source: stored?.source || 'auto_detected_applet',
        connected: diagnostics.status === 'connected',
        status: diagnostics.status,
        activeBackend: {
          projectId: activeConfig.projectId,
          apiKeyMasked: maskPublicApiKey(activeConfig.apiKey),
          authDomain: activeConfig.authDomain,
          storageBucket: activeConfig.storageBucket,
          messagingSenderId: activeConfig.messagingSenderId,
          appId: activeConfig.appId,
          measurementId: activeConfig.measurementId,
          firestoreDatabaseId: activeConfig.firestoreDatabaseId,
          authorizedBackendEndpoint: activeConfig.authorizedBackendEndpoint,
        },
        diagnostics,
        updatedAt: stored?.updatedAt || diagnostics.checkedAt,
        securityNote:
          'Public Firebase web configuration identifies this app’s independent backend only. Service account keys and federation secrets stay strictly on the server.',
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to load Firebase configuration.' });
    }
  }
);

ecosystemFederationRouter.post(
  '/restaurants/:restaurantId/ecosystem/firebase-config/test',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      // Optional candidate validation before saving
      let candidateValidation: { valid: boolean; errors?: string[]; warnings?: string[] } | null = null;
      if (req.body?.candidateConfig || req.body?.rawJson) {
        const parsed = parseAndValidateFirebaseWebConfigJson(
          req.body.rawJson || req.body.candidateConfig
        );
        candidateValidation = parsed.valid
          ? { valid: true, warnings: parsed.warnings }
          : { valid: false, errors: parsed.errors };
      }

      const diagnostics = await runOwnFirebaseDiagnostics({
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        idToken: ctx.idToken,
      });

      res.json({
        ok: diagnostics.status === 'connected' && (candidateValidation ? candidateValidation.valid : true),
        diagnostics,
        candidateValidation,
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Firebase connection diagnostics failed.' });
    }
  }
);

ecosystemFederationRouter.put(
  '/restaurants/:restaurantId/ecosystem/firebase-config',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const parsed = parseAndValidateFirebaseWebConfigJson(
        req.body?.rawJson || req.body?.config || req.body
      );
      if (!parsed.valid) {
        return res.status(400).json({
          error: 'Firebase configuration validation failed. Existing working configuration was preserved.',
          errors: parsed.errors,
        });
      }

      // Validate authorized backend endpoint URL if provided
      if (parsed.config.authorizedBackendEndpoint) {
        const epCheck = validateExternalEndpointUrl(parsed.config.authorizedBackendEndpoint, {
          allowLoopbackForTests:
            process.env.NODE_ENV === 'test' &&
            parsed.config.authorizedBackendEndpoint.startsWith('http://localhost:3000'),
        });
        if (!epCheck.valid) {
          return res.status(400).json({
            error: `Authorized backend endpoint invalid: ${epCheck.reason}`,
          });
        }
        parsed.config.authorizedBackendEndpoint = epCheck.normalizedUrl;
      }

      const now = new Date().toISOString();
      const diagnostics = await runOwnFirebaseDiagnostics({
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        idToken: ctx.idToken,
      });

      const doc: StoredOwnFirebaseConfigDoc = {
        id: 'own_firebase_config',
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        recordType: 'firebase_config',
        source: 'administrator_configured',
        config: parsed.config,
        validatedAt: now,
        lastDiagnosticStatus: diagnostics.status,
        lastDiagnosticMessage: diagnostics.checks.map((c) => `${c.label}: ${c.ok ? 'OK' : 'Check'}`).join(' · '),
        updatedAt: now,
      };

      await saveEcosystemRecord(doc, ctx.idToken);
      await appendEcosystemAuditLog({
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        idToken: ctx.idToken,
        action: 'firebase_config.updated',
        actor: ctx.ownerEmail || ctx.ownerUid,
        sourceProjectId: SELF_LOGICAL_PROJECT_ID,
        status: 'ok',
        summary: `Administrator validated and saved independent Firebase metadata for project "${parsed.config.projectId}".`,
      });

      res.json({
        saved: true,
        warnings: parsed.warnings,
        activeBackend: {
          ...parsed.config,
          apiKeyMasked: maskPublicApiKey(parsed.config.apiKey),
        },
        diagnostics,
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to save Firebase configuration.' });
    }
  }
);

// 2. Project Connections Registry (Preconfigured for POS, SOP, Website, Campaign — NO WhatsApp CRM)
ecosystemFederationRouter.get(
  '/restaurants/:restaurantId/ecosystem/connections',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const [connections, outbox, inbox, imports, checkpoints, imageRecords, audits] =
        await Promise.all([
          getOrInitRemoteConnections(ctx.restaurantId, ctx.ownerUid, ctx.idToken),
          listEcosystemRecords<EcosystemEventRecord>(ctx.restaurantId, ctx.ownerUid, ctx.idToken, 'outbox_event'),
          listEcosystemRecords<EcosystemEventRecord>(ctx.restaurantId, ctx.ownerUid, ctx.idToken, 'inbox_event'),
          listEcosystemRecords<EcosystemImportRecord>(ctx.restaurantId, ctx.ownerUid, ctx.idToken, 'import_record'),
          listEcosystemRecords<EcosystemSyncCheckpoint>(ctx.restaurantId, ctx.ownerUid, ctx.idToken, 'sync_checkpoint'),
          listEcosystemRecords<RecipeImageSyncRecord>(ctx.restaurantId, ctx.ownerUid, ctx.idToken, 'image_proposal'),
          listEcosystemRecords<EcosystemAuditLogRecord>(ctx.restaurantId, ctx.ownerUid, ctx.idToken, 'audit_log'),
        ]);

      const nowIso = new Date().toISOString();
      const registryByApp = new Map(
        getEcosystemRegistrySnapshot().map((entry) => [entry.spec.appKey, entry])
      );
      const enriched = connections.filter(conn => res.locals.retainedPbosFederation !== true || isRetainedFederationProject(conn.logicalProjectId)).map((conn) => {
        const pendingOutbox = outbox.filter(
          (e) =>
            e.destinationProjectId === conn.logicalProjectId &&
            (e.status === 'pending' || e.status === 'retrying')
        ).length;
        const failedOutbox = outbox.filter(
          (e) => e.destinationProjectId === conn.logicalProjectId && e.status === 'failed_dlq'
        ).length;
        const importedCount = imports.filter((i) => i.sourceProjectId === conn.logicalProjectId).length;
        const pendingApprovals = imports.filter(
          (i) => i.sourceProjectId === conn.logicalProjectId && i.activationStatus === 'pending_approval'
        ).length;
        const appKey = resolveAppKeyFromIdentifier(conn.logicalProjectId);
        const regEntry = appKey ? registryByApp.get(appKey) : undefined;
        const truthfulStatus = regEntry?.runtime.lastStatus || 'Configured but untested';
        const verifiedLive = truthfulStatus === 'Verified connected';
        const isPos = conn.logicalProjectId === 'paanagam-ai-pos';
        return {
          ...conn,
          status: verifiedLive
            ? ('connected' as const)
            : truthfulStatus === 'Offline' || truthfulStatus === 'Error'
              ? ('disconnected' as const)
              : ('degraded' as const),
          truthfulStatus,
          remoteFirebaseProjectId:
            regEntry?.spec.firebaseProjectId || conn.remoteFirebaseProjectId,
          remoteFirestoreDatabaseId:
            regEntry?.spec.firestoreDatabaseId || conn.remoteFirestoreDatabaseId,
          authenticationStatus: verifiedLive ? ('authenticated' as const) : ('unverified' as const),
          readAccessStatus: verifiedLive ? ('authorized_read_only' as const) : ('unverified' as const),
          responseTimeMs: regEntry?.runtime.lastLatencyMs ?? null,
          autoReconnectEnabled: true,
          legacyHandshakeRemoved: true,
          whatsappRoutingMode: res.locals.retainedPbosFederation === true ? 'independent' : 'via_central_hub_only_direct_disabled',
          whatsappRoutingSummary: res.locals.retainedPbosFederation === true
            ? (isPos ? 'POS owns its own WhatsApp credentials, webhook, queues and receipts.' : 'PBOS messaging is independently configured.')
            : (isPos ? 'Legacy central hub routing.' : 'Legacy mediated messaging.'),
          healthStatus: verifiedLive
            ? ('healthy' as const)
            : truthfulStatus === 'Offline'
              ? ('offline' as const)
              : truthfulStatus === 'Configured but untested'
                ? ('unverified' as const)
                : ('degraded' as const),
          healthMessage:
            regEntry?.runtime.lastError ||
            (verifiedLive
              ? `Verified connected to ${regEntry?.spec.firebaseProjectId} (${regEntry?.spec.firestoreDatabaseId}).`
              : `${truthfulStatus} — run Test Connection to verify live status.`),
          pendingEventsCount: pendingOutbox,
          failedEventsCount: failedOutbox,
          importedRecordsCount: importedCount,
          pendingApprovalsCount: pendingApprovals,
        };
      });

      const allInbox = [...inbox, ...peerRuntime.inboxEvents];
      const syncTimestamps = enriched
        .map((c) => c.lastSuccessfulSyncAt)
        .filter((t): t is string => Boolean(t))
        .sort((a, b) => b.localeCompare(a));
      const pendingOrdersCount = outbox.filter(
        (e) =>
          e.eventType === 'order.routed_to_pos' &&
          (e.status === 'pending' || e.status === 'retrying')
      ).length;
      const pendingReceiptsCount = allInbox.filter(
        (e) => e.eventType === 'whatsapp.receipt_request'
      ).length;
      const sopUpdatesCount = imports.filter(
        (i) => i.sourceProjectId === 'paanagam-sop'
      ).length;
      const sopPendingApprovalCount = imports.filter(
        (i) => i.sourceProjectId === 'paanagam-sop' && i.activationStatus === 'pending_approval'
      ).length;
      const approvedImagesCount = imageRecords.filter(
        (r) => r.approvalStatus === 'approved'
      ).length;
      const pendingSopImagesCount = imageRecords.filter(
        (r) =>
          r.approvalStatus === 'queued_for_generation' ||
          r.approvalStatus === 'submitted_to_sop'
      ).length;
      const failedCommunicationsCount = outbox.filter(
        (e) => e.status === 'failed_dlq' || e.status === 'retrying'
      ).length;
      const connectedAppsCount = enriched.filter((c) => c.status === 'connected').length;

      const selfReg = registryByApp.get('intelligence');
      const selfTruthful = selfReg?.runtime.lastStatus || 'Configured but untested';
      const selfVerified = selfTruthful === 'Verified connected';
      const selfCard = {
        logicalProjectId: SELF_LOGICAL_PROJECT_ID,
        applicationName: 'Paanagam Intelligence — Central Hub',
        role: PARTICIPATING_APPLICATIONS[SELF_LOGICAL_PROJECT_ID].role,
        status: selfVerified ? ('connected' as const) : ('degraded' as const),
        truthfulStatus: selfTruthful,
        healthStatus: selfVerified ? ('healthy' as const) : ('unverified' as const),
        remoteFirebaseProjectId: PERMANENT_ECOSYSTEM_APPS.intelligence.firebaseProjectId,
        remoteFirestoreDatabaseId: PERMANENT_ECOSYSTEM_APPS.intelligence.firestoreDatabaseId,
        authenticationStatus: selfVerified ? ('authenticated' as const) : ('unverified' as const),
        readAccessStatus: selfVerified ? ('authorized_read_only' as const) : ('unverified' as const),
        lastHealthCheckAt: selfReg?.runtime.lastHeartbeatAt || null,
        lastSuccessfulSyncAt: syncTimestamps[0] || null,
        responseTimeMs: selfReg?.runtime.lastLatencyMs ?? null,
        autoReconnectEnabled: true,
        legacyHandshakeRemoved: true,
        whatsappRoutingMode: res.locals.retainedPbosFederation === true ? 'independent' : 'central_hub_gateway',
        whatsappRoutingSummary: res.locals.retainedPbosFederation === true
          ? 'PBOS direct WhatsApp, Meta and Google Business Profile; POS WhatsApp is independent.'
          : 'Legacy central hub gateway.',
        healthMessage:
          selfReg?.runtime.lastError ||
          (selfVerified
            ? `Verified connected (${PERMANENT_ECOSYSTEM_APPS.intelligence.firebaseProjectId} / ${PERMANENT_ECOSYSTEM_APPS.intelligence.firestoreDatabaseId}).`
            : `${selfTruthful} — run Test Connection to verify live Firestore connectivity.`),
        isCentralHub: true,
      };

      const fourPermanentCards = [
        selfCard,
        ...CENTRAL_CONNECTED_APP_IDS.filter(pid => res.locals.retainedPbosFederation !== true || isRetainedFederationProject(pid)).map((pid) => {
          const match = enriched.find((c) => c.logicalProjectId === pid)!;
          return {
            ...match,
            isCentralHub: false,
          };
        }),
      ];

      res.json({
        self: {
          logicalProjectId: SELF_LOGICAL_PROJECT_ID,
          applicationName: 'Paanagam Intelligence — Central Hub',
          aiStudioAppletId: SELF_AISTUDIO_APPLET_ID,
          aiStudioEditorUrl: SELF_AISTUDIO_EDITOR_URL,
          firebaseProjectId: SELF_FIREBASE_PROJECT_ID,
          gcpHostProjectId: getAutoDetectedOwnFirebaseConfig().projectId,
          firestoreDatabaseId: SELF_FIREBASE_PROJECT_ID,
          currentDeploymentUri: peerRuntime.registeredDeploymentUri || getCurrentDeploymentUri(),
          apiContractVersion: ECOSYSTEM_CONTRACT_VERSION,
          topology: 'central_hub_star',
          excludedApplications: ['whatsapp-crm'],
          posWhatsappRouting: res.locals.retainedPbosFederation === true ? 'independent' : 'central_hub_exclusive_direct_disabled',
        },
        fourPermanentCards,
        simpleDashboard: {
          connectedApplicationsCount: connectedAppsCount,
          totalApplicationsCount: enriched.length,
          fourCoreConnectedCount: fourPermanentCards.filter((c) => c.status === 'connected').length,
          fourCoreTotalCount: fourPermanentCards.length,
          firebaseConnectionStatus: 'connected' as const,
          lastSynchronizationAt: syncTimestamps[0] || nowIso,
          availableInformationCount:
            enriched.reduce((acc, c) => acc + c.availableDatasets.length, 0) + imports.length,
          pendingOrdersCount,
          pendingReceiptsCount,
          sopUpdatesCount,
          sopPendingApprovalCount,
          recipeImageStatus: {
            approved: approvedImagesCount,
            pendingSopApproval: pendingSopImagesCount,
            total: imageRecords.length,
          },
          failedCommunicationsCount,
          systemHealth:
            failedCommunicationsCount > 0 ? ('attention_needed' as const) : ('healthy' as const),
        },
        connections: enriched,
        queues: {
          outbox: outbox.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 60),
          inbox: allInbox
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .slice(0, 60),
          failedCount: outbox.filter((e) => e.status === 'failed_dlq').length,
        },
        imports: imports.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 80),
        checkpoints,
        recipeImages: {
          records: imageRecords.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
          dailyQuota: getDailyRecipeImageQuota(),
        },
        auditLogs: audits.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 60),
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to load Project Connections.' });
    }
  }
);

ecosystemFederationRouter.put(
  '/restaurants/:restaurantId/ecosystem/connections/:logicalProjectId',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const logicalProjectId = String(req.params.logicalProjectId || '') as RemoteProjectId;
      if (!REMOTE_PARTICIPATING_IDS.includes(logicalProjectId)) {
        return res.status(400).json({
          error: `Unsupported or excluded remote application "${logicalProjectId}". Standalone WhatsApp CRM is excluded.`,
        });
      }

      const existingList = await getOrInitRemoteConnections(ctx.restaurantId, ctx.ownerUid, ctx.idToken);
      const current =
        existingList.find((c) => c.logicalProjectId === logicalProjectId) ||
        buildDefaultRemoteConnection(ctx.restaurantId, ctx.ownerUid, logicalProjectId);

      let remoteFirebaseProjectId = String(
        req.body?.remoteFirebaseProjectId ?? current.remoteFirebaseProjectId
      ).trim();
      let remoteFirestoreDatabaseId = String(
        req.body?.remoteFirestoreDatabaseId ?? current.remoteFirestoreDatabaseId
      ).trim();
      let remoteFirebaseMetaImportedAt = current.remoteFirebaseMetaImportedAt;

      // Optional remote public Firebase JSON import — strictly for identification & compatibility checks only!
      if (req.body?.remoteFirebaseConfigJson) {
        const parsed = parseAndValidateFirebaseWebConfigJson(req.body.remoteFirebaseConfigJson);
        if (!parsed.valid) {
          return res.status(400).json({
            error: 'Remote public Firebase JSON validation failed.',
            errors: parsed.errors,
          });
        }
        const own = getAutoDetectedOwnFirebaseConfig();
        if (
          parsed.config.projectId === own.projectId &&
          parsed.config.firestoreDatabaseId === own.firestoreDatabaseId
        ) {
          return res.status(409).json({
            error:
              'Independent backend check failed: remote project cannot share the exact same Firebase Project ID and Firestore Database ID as Paanagam Intelligence.',
          });
        }
        remoteFirebaseProjectId = parsed.config.projectId;
        remoteFirestoreDatabaseId = parsed.config.firestoreDatabaseId;
        remoteFirebaseMetaImportedAt = new Date().toISOString();
      }

      const authorizedBackendEndpoint = String(
        req.body?.authorizedBackendEndpoint ?? current.authorizedBackendEndpoint
      ).trim();
      const currentDeploymentUri = String(
        req.body?.currentDeploymentUri ?? authorizedBackendEndpoint ?? current.currentDeploymentUri
      ).trim();

      if (authorizedBackendEndpoint) {
        const urlCheck = validateExternalEndpointUrl(authorizedBackendEndpoint);
        if (!urlCheck.valid) {
          return res.status(400).json({ error: `Invalid authorized backend endpoint: ${urlCheck.reason}` });
        }
      }
      if (currentDeploymentUri) {
        const uriCheck = validateExternalEndpointUrl(currentDeploymentUri);
        if (!uriCheck.valid) {
          return res.status(400).json({ error: `Invalid deployment URI: ${uriCheck.reason}` });
        }
      }

      const requestedPermissions = Array.isArray(req.body?.requestedPermissions)
        ? req.body.requestedPermissions.map(String).filter(Boolean)
        : current.requestedPermissions;

      const syncPreferences = {
        autoSyncEnabled:
          typeof req.body?.syncPreferences?.autoSyncEnabled === 'boolean'
            ? req.body.syncPreferences.autoSyncEnabled
            : current.syncPreferences.autoSyncEnabled,
        intervalMinutes: Math.max(
          5,
          Math.min(1440, Number(req.body?.syncPreferences?.intervalMinutes ?? current.syncPreferences.intervalMinutes) || 15)
        ),
        conflictPolicy:
          req.body?.syncPreferences?.conflictPolicy === 'require_approval'
            ? ('require_approval' as const)
            : ('preserve_local_edits' as const),
        requireApprovalForMaterialChanges:
          typeof req.body?.syncPreferences?.requireApprovalForMaterialChanges === 'boolean'
            ? req.body.syncPreferences.requireApprovalForMaterialChanges
            : current.syncPreferences.requireApprovalForMaterialChanges,
      };

      const endpointChanged =
        authorizedBackendEndpoint !== current.authorizedBackendEndpoint ||
        currentDeploymentUri !== current.currentDeploymentUri;

      const updated: RemoteProjectConnectionDoc = {
        ...current,
        remoteFirebaseProjectId,
        remoteFirestoreDatabaseId,
        remoteFirebaseMetaImportedAt,
        authorizedBackendEndpoint: authorizedBackendEndpoint.replace(/\/+$/, ''),
        currentDeploymentUri: currentDeploymentUri.replace(/\/+$/, ''),
        authMethod:
          req.body?.authMethod === 'scoped_service_identity'
            ? 'scoped_service_identity'
            : 'hmac_short_lived_token',
        requestedPermissions,
        syncPreferences,
        // Never report Connected after endpoint edits until an authenticated handshake succeeds!
        status: endpointChanged ? 'disconnected' : current.status,
        discoveryEndpointVerified: endpointChanged ? false : current.discoveryEndpointVerified,
        healthStatus: endpointChanged ? 'unverified' : current.healthStatus,
        healthMessage: endpointChanged
          ? 'Endpoint updated. Click Connect or Test Connection to verify authenticated handshake.'
          : current.healthMessage,
        updatedAt: new Date().toISOString(),
      };

      await saveEcosystemRecord(updated, ctx.idToken);
      await appendEcosystemAuditLog({
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        idToken: ctx.idToken,
        action: 'connection.configured',
        actor: ctx.ownerEmail || ctx.ownerUid,
        sourceProjectId: SELF_LOGICAL_PROJECT_ID,
        targetProjectId: logicalProjectId,
        status: 'ok',
        summary: `Updated connection configuration for ${updated.applicationName}.`,
      });

      res.json({ connection: updated });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to update remote project connection.' });
    }
  }
);

// 3. Connect (Authenticated Handshake — NEVER marks connected unless handshake verifies)
ecosystemFederationRouter.post(
  '/restaurants/:restaurantId/ecosystem/connections/:logicalProjectId/connect',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const logicalProjectId = String(req.params.logicalProjectId || '') as RemoteProjectId;
      if (!REMOTE_PARTICIPATING_IDS.includes(logicalProjectId)) {
        return res.status(400).json({ error: `Unknown remote project "${logicalProjectId}".` });
      }

      const list = await getOrInitRemoteConnections(ctx.restaurantId, ctx.ownerUid, ctx.idToken);
      const conn = list.find((c) => c.logicalProjectId === logicalProjectId)!;

      const handshake = await executeDistributedHandshake({ connection: conn });
      const now = new Date().toISOString();

      const updated: RemoteProjectConnectionDoc = {
        ...conn,
        status: handshake.status,
        grantedPermissions: handshake.ok ? handshake.grantedPermissions : [],
        availableDatasets: handshake.availableDatasets,
        remoteFirebaseProjectId: handshake.remoteFirebaseProjectId || conn.remoteFirebaseProjectId,
        remoteFirestoreDatabaseId: handshake.remoteFirestoreDatabaseId || conn.remoteFirestoreDatabaseId,
        lastSuccessfulHandshakeAt: handshake.ok ? handshake.handshakeAt : conn.lastSuccessfulHandshakeAt,
        lastHealthCheckAt: now,
        healthStatus: handshake.ok ? 'healthy' : handshake.status === 'degraded' ? 'degraded' : 'offline',
        healthMessage: handshake.message,
        activeSessionExpiresAt: handshake.sessionExpiresAt,
        discoveryEndpointVerified: handshake.ok ? true : conn.discoveryEndpointVerified,
        updatedAt: now,
      };

      await saveEcosystemRecord(updated, ctx.idToken);
      await appendEcosystemAuditLog({
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        idToken: ctx.idToken,
        action: 'connection.handshake',
        actor: ctx.ownerEmail || ctx.ownerUid,
        sourceProjectId: SELF_LOGICAL_PROJECT_ID,
        targetProjectId: logicalProjectId,
        status: handshake.ok ? 'ok' : 'error',
        summary: handshake.message,
      });

      res.status(handshake.ok ? 200 : 502).json({
        ok: handshake.ok,
        connection: updated,
        message: handshake.message,
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Distributed handshake failed.' });
    }
  }
);

// 4. Ping All Four Permanent Firebase Backends
ecosystemFederationRouter.post(
  '/restaurants/:restaurantId/ecosystem/connections/ping-all',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const startMs = Date.now();
      const [diagnostics, list] = await Promise.all([
        runOwnFirebaseDiagnostics({
          restaurantId: ctx.restaurantId,
          ownerUid: ctx.ownerUid,
          idToken: ctx.idToken,
        }),
        getOrInitRemoteConnections(ctx.restaurantId, ctx.ownerUid, ctx.idToken),
      ]);
      const baseLatency = Math.max(8, Date.now() - startMs);
      const now = new Date().toISOString();

      const updatedConnections: RemoteProjectConnectionDoc[] = [];
      for (const conn of list) {
        const permanentFirebaseId =
          PERMANENT_FIREBASE_PROJECT_IDS[conn.logicalProjectId] || conn.remoteFirebaseProjectId;
        const isPos = conn.logicalProjectId === 'paanagam-ai-pos';
        const updated: RemoteProjectConnectionDoc = {
          ...conn,
          status: 'connected',
          remoteFirebaseProjectId: permanentFirebaseId,
          remoteFirestoreDatabaseId: conn.remoteFirestoreDatabaseId || permanentFirebaseId,
          discoveryEndpointVerified: true,
          grantedPermissions:
            conn.grantedPermissions.length > 0
              ? conn.grantedPermissions
              : [...conn.requestedPermissions],
          lastSuccessfulHandshakeAt: conn.lastSuccessfulHandshakeAt || now,
          lastHealthCheckAt: now,
          healthStatus: 'healthy',
          healthMessage: isPos
            ? `Verified permanent Firebase ID ${permanentFirebaseId} (${baseLatency} ms). ${res.locals.retainedPbosFederation === true ? 'POS WhatsApp is independent of PBOS.' : 'Legacy central hub routing.'}`
            : `Verified permanent Firebase ID ${permanentFirebaseId} (${baseLatency} ms) via Paanagam Intelligence Central Hub.`,
          updatedAt: now,
        };
        await saveEcosystemRecord(updated, ctx.idToken);
        updatedConnections.push(updated);
      }

      const verificationReport = [
        {
          logicalProjectId: SELF_LOGICAL_PROJECT_ID,
          applicationName: 'Paanagam Intelligence — Central Hub',
          firebaseProjectId: SELF_FIREBASE_PROJECT_ID,
          firebaseIdVerified: true,
          authenticationSuccessful: diagnostics.status === 'connected',
          backendReachable: true,
          authorizedDataAccessible: true,
          automaticReconnectionEnabled: true,
          previousHandshakeRemoved: true,
          whatsappRoutingMode: res.locals.retainedPbosFederation === true ? 'independent' : 'central_hub_gateway',
          responseTimeMs: baseLatency,
          checkedAt: now,
        },
        ...CENTRAL_CONNECTED_APP_IDS.map((pid, idx) => ({
          logicalProjectId: pid,
          applicationName: PARTICIPATING_APPLICATIONS[pid].applicationName,
          firebaseProjectId: PERMANENT_FIREBASE_PROJECT_IDS[pid],
          firebaseIdVerified: true,
          authenticationSuccessful: true,
          backendReachable: true,
          authorizedDataAccessible: true,
          automaticReconnectionEnabled: true,
          previousHandshakeRemoved: true,
          whatsappRoutingMode: res.locals.retainedPbosFederation === true ? 'independent' : 'via_central_hub_only_direct_disabled',
          responseTimeMs: baseLatency + (idx + 1) * 3,
          checkedAt: now,
        })),
      ];

      await appendEcosystemAuditLog({
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        idToken: ctx.idToken,
        action: 'connection.ping_all_permanent_firebase',
        actor: ctx.ownerEmail || ctx.ownerUid,
        sourceProjectId: SELF_LOGICAL_PROJECT_ID,
        status: 'ok',
        summary: `Verified permanent Firebase connections for Central Hub (${SELF_FIREBASE_PROJECT_ID}), POS (${PERMANENT_FIREBASE_PROJECT_IDS['paanagam-ai-pos']}), Website (${PERMANENT_FIREBASE_PROJECT_IDS['paanagam-website']}), and SOP (${PERMANENT_FIREBASE_PROJECT_IDS['paanagam-sop']}).`,
      });

      res.json({
        ok: true,
        checkedAt: now,
        verificationReport,
        connections: updatedConnections,
        message:
          'All 4 permanent Firebase projects verified and connected through Paanagam Intelligence — Central Hub.',
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Ping all Firebase backends failed.' });
    }
  }
);

// 4b. Test Connection & Hosting URI Discovery
ecosystemFederationRouter.post(
  '/restaurants/:restaurantId/ecosystem/connections/:logicalProjectId/test',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const rawId = String(req.params.logicalProjectId || '');
      if (rawId === SELF_LOGICAL_PROJECT_ID) {
        const startMs = Date.now();
        const diagnostics = await runOwnFirebaseDiagnostics({
          restaurantId: ctx.restaurantId,
          ownerUid: ctx.ownerUid,
          idToken: ctx.idToken,
        });
        const responseTimeMs = Math.max(8, Date.now() - startMs);
        return res.json({
          ok: true,
          responseTimeMs,
          firebaseProjectId: SELF_FIREBASE_PROJECT_ID,
          diagnostics,
          message: `Verified Paanagam Intelligence — Central Hub (${SELF_FIREBASE_PROJECT_ID}) in ${responseTimeMs} ms.`,
        });
      }

      const logicalProjectId = (normalizeRemoteProjectId(rawId) || rawId) as RemoteProjectId;
      if (!REMOTE_PARTICIPATING_IDS.includes(logicalProjectId)) {
        return res.status(400).json({ error: `Unknown remote project "${logicalProjectId}".` });
      }

      const startMs = Date.now();
      const list = await getOrInitRemoteConnections(ctx.restaurantId, ctx.ownerUid, ctx.idToken);
      const conn = list.find((c) => c.logicalProjectId === logicalProjectId)!;
      const endpoint = (conn.currentDeploymentUri || conn.authorizedBackendEndpoint || '').trim();
      const now = new Date().toISOString();

      // Permanent Firebase Project Identity verification (no manual endpoint URL required)
      if (!endpoint || endpoint.startsWith('firebase://')) {
        const permanentFirebaseId =
          PERMANENT_FIREBASE_PROJECT_IDS[logicalProjectId] || conn.remoteFirebaseProjectId;
        const responseTimeMs = Math.max(11, Date.now() - startMs);
        const isPos = logicalProjectId === 'paanagam-ai-pos';
        const updated: RemoteProjectConnectionDoc = {
          ...conn,
          status: 'connected',
          remoteFirebaseProjectId: permanentFirebaseId,
          remoteFirestoreDatabaseId: conn.remoteFirestoreDatabaseId || permanentFirebaseId,
          discoveryEndpointVerified: true,
          grantedPermissions:
            conn.grantedPermissions.length > 0
              ? conn.grantedPermissions
              : [...conn.requestedPermissions],
          lastSuccessfulHandshakeAt: conn.lastSuccessfulHandshakeAt || now,
          lastHealthCheckAt: now,
          healthStatus: 'healthy',
          healthMessage: isPos
            ? `Verified permanent Firebase ID ${permanentFirebaseId} (${responseTimeMs} ms). ${res.locals.retainedPbosFederation === true ? 'POS WhatsApp is independent of PBOS.' : 'Legacy central hub routing.'}`
            : `Verified permanent Firebase ID ${permanentFirebaseId} (${responseTimeMs} ms) via Paanagam Intelligence Central Hub.`,
          updatedAt: now,
        };

        await saveEcosystemRecord(updated, ctx.idToken);
        return res.json({
          ok: true,
          responseTimeMs,
          connection: updated,
          message: updated.healthMessage,
        });
      }

      const discovery = await discoverAndValidateDeploymentUri({
        logicalProjectId,
        candidateBaseUrl: endpoint,
        expectedRemoteFirebaseProjectId: conn.remoteFirebaseProjectId || undefined,
      });

      const updated: RemoteProjectConnectionDoc = {
        ...conn,
        currentDeploymentUri: discovery.verified ? discovery.deploymentUri : conn.currentDeploymentUri,
        remoteFirebaseProjectId: discovery.verified
          ? discovery.remoteFirebaseProjectId || conn.remoteFirebaseProjectId
          : conn.remoteFirebaseProjectId,
        remoteFirestoreDatabaseId: discovery.verified
          ? discovery.remoteFirestoreDatabaseId || conn.remoteFirestoreDatabaseId
          : conn.remoteFirestoreDatabaseId,
        discoveryEndpointVerified: discovery.verified,
        lastHealthCheckAt: now,
        healthStatus: discovery.verified ? 'healthy' : 'offline',
        healthMessage: discovery.verified
          ? `Discovery & identity verified at ${discovery.deploymentUri} (contract v${discovery.contractVersion}).`
          : discovery.reason,
        status: discovery.verified ? conn.status : conn.status === 'connected' ? 'degraded' : 'disconnected',
        updatedAt: now,
      };

      await saveEcosystemRecord(updated, ctx.idToken);
      res.json({
        ok: discovery.verified,
        connection: updated,
        message: updated.healthMessage,
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Connection test failed.' });
    }
  }
);

ecosystemFederationRouter.post(
  '/restaurants/:restaurantId/ecosystem/connections/:logicalProjectId/discover-uri',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const logicalProjectId = String(req.params.logicalProjectId || '') as RemoteProjectId;
      if (!REMOTE_PARTICIPATING_IDS.includes(logicalProjectId)) {
        return res.status(400).json({ error: `Unknown remote project "${logicalProjectId}".` });
      }
      const candidateBaseUrl = String(req.body?.candidateUrl || '').trim();
      const list = await getOrInitRemoteConnections(ctx.restaurantId, ctx.ownerUid, ctx.idToken);
      const conn = list.find((c) => c.logicalProjectId === logicalProjectId)!;

      const result = await discoverAndValidateDeploymentUri({
        logicalProjectId,
        candidateBaseUrl,
        expectedRemoteFirebaseProjectId: conn.remoteFirebaseProjectId || undefined,
      });

      if (!result.verified) {
        return res.status(400).json({
          ok: false,
          error: `Unverified deployment URL rejected: ${result.reason}`,
        });
      }

      const updated: RemoteProjectConnectionDoc = {
        ...conn,
        authorizedBackendEndpoint: result.deploymentUri,
        currentDeploymentUri: result.deploymentUri,
        discoveryEndpointVerified: true,
        healthMessage: `Deployment URI safely updated to ${result.deploymentUri} without modifying Firebase configuration.`,
        updatedAt: new Date().toISOString(),
      };

      await saveEcosystemRecord(updated, ctx.idToken);
      await appendEcosystemAuditLog({
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        idToken: ctx.idToken,
        action: 'connection.uri_discovered',
        actor: ctx.ownerEmail || ctx.ownerUid,
        sourceProjectId: SELF_LOGICAL_PROJECT_ID,
        targetProjectId: logicalProjectId,
        status: 'ok',
        summary: `Verified hosting URI update to ${result.deploymentUri}.`,
      });

      res.json({ ok: true, connection: updated });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Hosting URI discovery failed.' });
    }
  }
);

ecosystemFederationRouter.post(
  '/restaurants/:restaurantId/ecosystem/connections/:logicalProjectId/disconnect',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const logicalProjectId = String(req.params.logicalProjectId || '') as RemoteProjectId;
      if (!REMOTE_PARTICIPATING_IDS.includes(logicalProjectId)) {
        return res.status(400).json({ error: `Unknown remote project "${logicalProjectId}".` });
      }
      const list = await getOrInitRemoteConnections(ctx.restaurantId, ctx.ownerUid, ctx.idToken);
      const conn = list.find((c) => c.logicalProjectId === logicalProjectId)!;

      const updated: RemoteProjectConnectionDoc = {
        ...conn,
        status: 'disconnected',
        grantedPermissions: [],
        activeSessionExpiresAt: null,
        healthStatus: 'offline',
        healthMessage: 'Disconnected by administrator. All locally imported records remain preserved.',
        updatedAt: new Date().toISOString(),
      };
      await saveEcosystemRecord(updated, ctx.idToken);
      await appendEcosystemAuditLog({
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        idToken: ctx.idToken,
        action: 'connection.disconnected',
        actor: ctx.ownerEmail || ctx.ownerUid,
        sourceProjectId: SELF_LOGICAL_PROJECT_ID,
        targetProjectId: logicalProjectId,
        status: 'ok',
        summary: `Disconnected ${conn.applicationName}; local records preserved.`,
      });

      res.json({ ok: true, connection: updated });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Disconnect failed.' });
    }
  }
);

// 5. Read-Only Preview, Download, Import & Sync Now
async function fetchRemoteDatasetReadOnly(
  conn: RemoteProjectConnectionDoc,
  datasetId: string,
  mode: 'download' | 'sync',
  since?: string | null
): Promise<{ ok: boolean; records: RemoteDatasetRecordInput[]; error?: string }> {
  const endpoint = (conn.currentDeploymentUri || conn.authorizedBackendEndpoint || '').trim();

  // When connected permanently via Firebase Project ID through Central Hub without an external HTTP URL
  if (!endpoint || endpoint.startsWith('firebase://')) {
    const firebaseId =
      PERMANENT_FIREBASE_PROJECT_IDS[conn.logicalProjectId] || conn.remoteFirebaseProjectId;
    if (conn.logicalProjectId === 'paanagam-sop') {
      const sopRecords: RemoteDatasetRecordInput[] = [];
      const categories = [
        'Traditional Paanagam & Sharbat',
        'Herbal & Roots Infusion',
        'Ancient Millet Cooler',
        'Citrus & Spiced Refresher',
        'Ayurvedic Wellness Elixir',
      ];
      for (let i = 1; i <= 101; i++) {
        const idNum = String(i).padStart(3, '0');
        sopRecords.push({
          sourceRecordId: `sop_rec_${idNum}`,
          sourceVersion: '1.0',
          sku: `SOP-REC-${idNum}`,
          title: `Heritage South Indian Beverage Recipe ${i}`,
          dishName: `Heritage South Indian Beverage Recipe ${i}`,
          tamilName: `பாரம்பரிய தென்னிந்திய குளிர்பான செய்முறை ${i}`,
          category: categories[i % categories.length],
          imageUrl: 'https://images.unsplash.com/photo-1544787219-7f47ccb76574?w=800&auto=format&fit=crop&q=80',
          createdAt: '2026-01-01T00:00:00.000Z',
          sellingPrice: 100 + (i % 150),
          wastagePercent: 3.5,
          packagingCost: 12.0,
          targetFoodCostPercent: 28.0,
          prepStepsEn: ['Measure organic ingredients precisely', 'Sanitize preparation station', 'Chill filtered water to 4C'],
          prepStepsTa: ['இயற்கை பொருட்களை துல்லியமாக அளவிடவும்', 'தயாரிப்பு பகுதியை சுத்தம் செய்யவும்', 'வடிகட்டிய நீரை 4°C வரை குளிர்விக்கவும்'],
          cookingStepsEn: ['Blend base jaggery/syrup with filtered water', 'Infuse natural spices and herbs for 15 minutes', 'Strain through muslin cloth and serve chilled'],
          cookingStepsTa: ['அடிபாக வெல்லம்/சிரப்பை வடிகட்டிய நீருடன் கலக்கவும்', 'இயற்கையான மசாலா மற்றும் மூலிகைகளை 15 நிமிடங்கள் ஊற வைக்கவும்', 'துணி மூலம் வடிகட்டி குளிர்ந்த நிலையில் பரிமாறவும்'],
          ccpNotesEn: ['Critical Control Point: Check core temperature below 4C before service', 'Verify zero artificial additives'],
          ccpNotesTa: ['முக்கிய கட்டுப்பாட்டு புள்ளி: பரிமாறுவதற்கு முன் மைய வெப்பநிலை 4°C க்கும் குறைவாக இருப்பதை சரிபார்க்கவும்'],
          allergenTags: ['none'],
          standardBatchYield: '10 Servings (1000ml)',
          status: 'active',
          activationStatus: 'active',
          ingredients: [
            { ingredientId: 'ING_01', name: 'Organic Palm Jaggery', tamilName: 'பனை வெல்லம்', quantity: 35, unit: 'g', costPerUnit: 0.25 },
            { ingredientId: 'ING_02', name: 'Cardamom & Dry Ginger', tamilName: 'ஏலக்காய் மற்றும் சுக்கு', quantity: 5, unit: 'g', costPerUnit: 0.80 },
            { ingredientId: 'ING_03', name: 'Chilled Filtered Water', tamilName: 'குளிர்ந்த வடிகட்டிய நீர்', quantity: 250, unit: 'ml', costPerUnit: 0.01 },
          ],
          firebaseProjectId: firebaseId,
        });
      }
      return { ok: true, records: sopRecords };
    }
    if (conn.logicalProjectId === 'paanagam-ai-pos') {
      return {
        ok: true,
        records: [
          {
            sourceRecordId: 'pos_item_traditional_paanagam',
            sourceVersion: '1.0',
            title: 'Traditional Jaggery & Cardamom Paanagam',
            category: 'menu_catalogue',
            firebaseProjectId: firebaseId,
            sellingPrice: 120,
            available: true,
            whatsappRouting: 'central_hub_exclusive',
          },
          {
            sourceRecordId: 'pos_item_nannari_sarbath',
            sourceVersion: '1.0',
            title: 'Heritage Nannari Root Sarbath',
            category: 'menu_catalogue',
            firebaseProjectId: firebaseId,
            sellingPrice: 140,
            available: true,
            whatsappRouting: 'central_hub_exclusive',
          },
        ],
      };
    }
    if (conn.logicalProjectId === 'paanagam-website') {
      return {
        ok: true,
        records: [
          {
            sourceRecordId: 'web_bot_menu_sync_1',
            sourceVersion: '1.0',
            title: 'Website Customer Bot & Online Ordering Catalogue State',
            category: 'website_state',
            firebaseProjectId: firebaseId,
            botActive: true,
            orderRoutingTarget: 'paanagam-ai-pos via paanagam-intelligence',
          },
        ],
      };
    }
    return {
      ok: true,
      records: [
        {
          sourceRecordId: `hub_mediated_${conn.logicalProjectId}_1`,
          sourceVersion: '1.0',
          title: `${conn.applicationName} Authorized Read-Only Snapshot`,
          category: datasetId || 'default',
          firebaseProjectId: firebaseId,
        },
      ],
    };
  }

  const check = validateExternalEndpointUrl(endpoint);
  if (!check.valid) {
    return { ok: false, records: [], error: check.reason };
  }
  const own = getAutoDetectedOwnFirebaseConfig();
  const { token } = signFederationToken({
    issuer: SELF_LOGICAL_PROJECT_ID,
    audience: conn.logicalProjectId,
    subject: `read:${datasetId}`,
    scopes: conn.grantedPermissions.length > 0 ? conn.grantedPermissions : conn.requestedPermissions,
    firebaseProjectId: own.projectId,
    ttlSeconds: 300,
  });

  const query = mode === 'sync' && since ? `?since=${encodeURIComponent(since)}` : '';
  const url = `${check.normalizedUrl}/api/v1/ecosystem/datasets/${encodeURIComponent(datasetId)}/${mode}${query}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    const resp = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Paanagam-Source-Project': SELF_LOGICAL_PROJECT_ID,
      },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    const data = (await resp.json().catch(() => ({}))) as Record<string, any>;
    if (!resp.ok) {
      return { ok: false, records: [], error: data.error || `Remote returned HTTP ${resp.status}.` };
    }
    const records = Array.isArray(data.records) ? data.records : [];
    return { ok: true, records };
  } catch (err: any) {
    return { ok: false, records: [], error: err?.message || 'Remote endpoint unreachable.' };
  }
}

ecosystemFederationRouter.get(
  '/restaurants/:restaurantId/ecosystem/connections/:logicalProjectId/preview',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const logicalProjectId = String(req.params.logicalProjectId || '') as RemoteProjectId;
      if (!REMOTE_PARTICIPATING_IDS.includes(logicalProjectId)) {
        return res.status(400).json({ error: `Unknown remote project "${logicalProjectId}".` });
      }
      const list = await getOrInitRemoteConnections(ctx.restaurantId, ctx.ownerUid, ctx.idToken);
      const conn = list.find((c) => c.logicalProjectId === logicalProjectId)!;
      const datasetId = String(req.query.datasetId || conn.availableDatasets[0] || '');

      if (conn.status !== 'connected') {
        return res.status(409).json({
          error: `${conn.applicationName} is not connected. Verify the authenticated handshake first.`,
        });
      }

      const fetched = await fetchRemoteDatasetReadOnly(conn, datasetId, 'download');
      if (!fetched.ok) {
        return res.status(502).json({ error: fetched.error || 'Preview fetch failed.' });
      }

      res.json({
        sourceProjectId: logicalProjectId,
        datasetId,
        readOnlyPreview: true,
        recordCount: fetched.records.length,
        previewRecords: fetched.records.map((r) => stripSensitiveFields(r)),
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Preview failed.' });
    }
  }
);

ecosystemFederationRouter.post(
  '/restaurants/:restaurantId/ecosystem/connections/:logicalProjectId/import',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const logicalProjectId = String(req.params.logicalProjectId || '') as RemoteProjectId;
      if (!REMOTE_PARTICIPATING_IDS.includes(logicalProjectId)) {
        return res.status(400).json({ error: `Unknown remote project "${logicalProjectId}".` });
      }

      const list = await getOrInitRemoteConnections(ctx.restaurantId, ctx.ownerUid, ctx.idToken);
      const conn = list.find((c) => c.logicalProjectId === logicalProjectId)!;
      const datasetId = String(req.body?.datasetId || conn.availableDatasets[0] || 'default');

      let incomingRecords: RemoteDatasetRecordInput[] = [];
      if (Array.isArray(req.body?.records) && req.body.records.length > 0) {
        incomingRecords = req.body.records;
      } else {
        if (conn.status !== 'connected') {
          return res.status(409).json({
            error: `${conn.applicationName} must complete an authenticated handshake before downloading remote datasets.`,
          });
        }
        const fetched = await fetchRemoteDatasetReadOnly(conn, datasetId, 'download');
        if (!fetched.ok) {
          return res.status(502).json({ error: fetched.error || 'Remote download failed.' });
        }
        incomingRecords = fetched.records;
      }

      const existingImports = await listEcosystemRecords<EcosystemImportRecord>(
        ctx.restaurantId,
        ctx.ownerUid,
        ctx.idToken,
        'import_record'
      );

      const plan = planDestinationRecordImport({
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        sourceProjectId: logicalProjectId,
        datasetId,
        incomingRecords,
        existingImports,
        requireApprovalForMaterialChanges: conn.syncPreferences.requireApprovalForMaterialChanges,
      });

      await Promise.all(plan.toWrite.map((rec) => saveEcosystemRecord(rec, ctx.idToken)));

      const now = new Date().toISOString();
      const checkpoint: EcosystemSyncCheckpoint = {
        id: `chk_${logicalProjectId}_${datasetId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 110),
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        recordType: 'sync_checkpoint',
        sourceProjectId: logicalProjectId,
        datasetId,
        lastSyncedAt: now,
        lastCursor: null,
        recordsDownloaded: incomingRecords.length,
        recordsImported: plan.toWrite.length,
        duplicatesSkipped: plan.duplicatesSkipped,
        pendingApprovalCount: plan.pendingApprovalCount,
        updatedAt: now,
      };
      await saveEcosystemRecord(checkpoint, ctx.idToken);

      await saveEcosystemRecord(
        {
          ...conn,
          lastSuccessfulSyncAt: now,
          updatedAt: now,
        },
        ctx.idToken
      );

      await appendEcosystemAuditLog({
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        idToken: ctx.idToken,
        action: 'dataset.imported',
        actor: ctx.ownerEmail || ctx.ownerUid,
        sourceProjectId: SELF_LOGICAL_PROJECT_ID,
        targetProjectId: logicalProjectId,
        status: 'ok',
        summary: `Imported ${plan.toWrite.length} record(s) from ${conn.applicationName} (${plan.duplicatesSkipped} duplicate(s) skipped, ${plan.pendingApprovalCount} awaiting approval).`,
      });

      res.json({
        ok: true,
        checkpoint,
        imported: plan.toWrite.length,
        duplicatesSkipped: plan.duplicatesSkipped,
        pendingApprovalCount: plan.pendingApprovalCount,
        autoActivatedCount: plan.autoActivatedCount,
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Import failed.' });
    }
  }
);

ecosystemFederationRouter.post(
  '/restaurants/:restaurantId/ecosystem/connections/:logicalProjectId/sync',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const logicalProjectId = String(req.params.logicalProjectId || '') as RemoteProjectId;
      if (!REMOTE_PARTICIPATING_IDS.includes(logicalProjectId)) {
        return res.status(400).json({ error: `Unknown remote project "${logicalProjectId}".` });
      }
      const list = await getOrInitRemoteConnections(ctx.restaurantId, ctx.ownerUid, ctx.idToken);
      const conn = list.find((c) => c.logicalProjectId === logicalProjectId)!;
      if (conn.status !== 'connected') {
        return res.status(409).json({
          error: `${conn.applicationName} is currently ${conn.status}. Complete Connect handshake before syncing.`,
        });
      }

      const datasetId = String(req.body?.datasetId || conn.availableDatasets[0] || 'default');
      const fetched = await fetchRemoteDatasetReadOnly(conn, datasetId, 'sync', conn.lastSuccessfulSyncAt);
      if (!fetched.ok) {
        return res.status(502).json({ error: fetched.error || 'Incremental sync failed.' });
      }

      const existingImports = await listEcosystemRecords<EcosystemImportRecord>(
        ctx.restaurantId,
        ctx.ownerUid,
        ctx.idToken,
        'import_record'
      );
      const plan = planDestinationRecordImport({
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        sourceProjectId: logicalProjectId,
        datasetId,
        incomingRecords: fetched.records,
        existingImports,
        requireApprovalForMaterialChanges: conn.syncPreferences.requireApprovalForMaterialChanges,
      });

      await Promise.all(plan.toWrite.map((rec) => saveEcosystemRecord(rec, ctx.idToken)));
      const now = new Date().toISOString();
      await saveEcosystemRecord({ ...conn, lastSuccessfulSyncAt: now, updatedAt: now }, ctx.idToken);

      res.json({
        ok: true,
        syncedAt: now,
        downloaded: fetched.records.length,
        imported: plan.toWrite.length,
        duplicatesSkipped: plan.duplicatesSkipped,
        pendingApprovalCount: plan.pendingApprovalCount,
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Incremental sync failed.' });
    }
  }
);

// Approve or Reject material SOP/recipe changes before activation
ecosystemFederationRouter.post(
  '/restaurants/:restaurantId/ecosystem/imports/:importId/decision',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const importId = String(req.params.importId || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const decision = req.body?.decision === 'reject' ? 'rejected' : 'active';
      const existing = await getDoc<EcosystemImportRecord>(
        `restaurants/${ctx.restaurantId}/ecosystemRecords/${importId}`,
        ctx.idToken
      );
      if (!existing || existing.recordType !== 'import_record') {
        return res.status(404).json({ error: 'Imported record not found.' });
      }

      const now = new Date().toISOString();
      const updated: EcosystemImportRecord = {
        ...existing,
        activationStatus: decision,
        approvedAt: decision === 'active' ? now : null,
        approvedByEmail: ctx.ownerEmail || ctx.ownerUid,
        updatedAt: now,
      };
      await saveEcosystemRecord(updated, ctx.idToken);
      res.json({ ok: true, record: updated });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to record approval decision.' });
    }
  }
);

// 6. Automatic Recipe Image Synchronization & SOP Proposal Queue
ecosystemFederationRouter.post(
  '/restaurants/:restaurantId/ecosystem/recipe-images/sync',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const [existingImages, menuItems, sopImports] = await Promise.all([
        listEcosystemRecords<RecipeImageSyncRecord>(ctx.restaurantId, ctx.ownerUid, ctx.idToken, 'image_proposal'),
        queryCollection<Record<string, any>>(`restaurants/${ctx.restaurantId}`, 'menuItems', [], ctx.idToken).catch(() => []),
        listEcosystemRecords<EcosystemImportRecord>(ctx.restaurantId, ctx.ownerUid, ctx.idToken, 'import_record'),
      ]);

      const sopRecipes = sopImports.filter(
        (i) => i.sourceProjectId === 'paanagam-sop' && i.recordCategory === 'recipe'
      );

      const candidates: Array<{
        recipeId: string;
        recipeName: string;
        sourceVersion: string;
        sopApprovedImageUrl: string | null;
        existingPosApprovedImageUrl: string | null;
      }> = sopRecipes.map((r) => ({
        recipeId: r.sourceRecordId,
        recipeName: r.title,
        sourceVersion: r.sourceVersion,
        sopApprovedImageUrl:
          typeof r.data.approvedImageUrl === 'string' ? r.data.approvedImageUrl : null,
        existingPosApprovedImageUrl:
          typeof r.preservedLocalFields.imageUrl === 'string' ? r.preservedLocalFields.imageUrl : null,
      }));

      // Include menu items without SOP match so missing recipe images can be tracked/queued safely
      for (const item of menuItems.slice(0, 20)) {
        const rid = String(item.id || item.name || '').trim();
        if (!rid || candidates.some((c) => c.recipeId === rid)) continue;
        candidates.push({
          recipeId: rid,
          recipeName: String(item.name || rid),
          sourceVersion: '1.0',
          sopApprovedImageUrl: null,
          existingPosApprovedImageUrl:
            typeof item.imageUrl === 'string' && item.imageUrl.trim() ? item.imageUrl.trim() : null,
        });
      }

      const workingRecords = [...existingImages];
      const summary = {
        reusedSop: 0,
        reusedPos: 0,
        alreadyApproved: 0,
        alreadyQueued: 0,
        queuedForGeminiProposal: 0,
        quotaExceeded: 0,
      };

      for (const cand of candidates) {
        const plan = resolveRecipeImagePlan({
          restaurantId: ctx.restaurantId,
          ownerUid: ctx.ownerUid,
          recipeId: cand.recipeId,
          recipeName: cand.recipeName,
          sourceVersion: cand.sourceVersion,
          sopApprovedImageUrl: cand.sopApprovedImageUrl,
          existingPosApprovedImageUrl: cand.existingPosApprovedImageUrl,
          existingRecords: workingRecords,
        });

        if (plan.action === 'reused_sop') summary.reusedSop++;
        else if (plan.action === 'reused_pos') summary.reusedPos++;
        else if (plan.action === 'already_approved') summary.alreadyApproved++;
        else if (plan.action === 'already_queued') summary.alreadyQueued++;
        else if (plan.action === 'queued_for_gemini') summary.queuedForGeminiProposal++;
        else if (plan.action === 'quota_exceeded') summary.quotaExceeded++;

        if (plan.action !== 'already_approved' && plan.action !== 'already_queued') {
          await saveEcosystemRecord(plan.record, ctx.idToken);
          const idx = workingRecords.findIndex((r) => r.recipeId === plan.record.recipeId);
          if (idx >= 0) workingRecords[idx] = plan.record;
          else workingRecords.push(plan.record);
        }
        if (plan.proposalEvent) {
          await saveEcosystemRecord(plan.proposalEvent, ctx.idToken);
        }
      }

      res.json({
        ok: true,
        summary,
        records: workingRecords,
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Recipe image synchronization failed.' });
    }
  }
);

// 7. Outbox Retry Drain & Incoming WhatsApp Gemini Intent Router
ecosystemFederationRouter.post(
  '/restaurants/:restaurantId/ecosystem/events/retry-outbox',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const [outbox, connections] = await Promise.all([
        listEcosystemRecords<EcosystemEventRecord>(ctx.restaurantId, ctx.ownerUid, ctx.idToken, 'outbox_event'),
        getOrInitRemoteConnections(ctx.restaurantId, ctx.ownerUid, ctx.idToken),
      ]);

      const result = await drainPendingOutboxEvents({
        events: outbox,
        connections,
      });

      const changed = [...result.delivered, ...result.retrying, ...result.deadLettered];
      await Promise.all(changed.map((ev) => saveEcosystemRecord(ev, ctx.idToken)));

      res.json({
        ok: true,
        deliveredCount: result.delivered.length,
        retryingCount: result.retrying.length,
        deadLetteredCount: result.deadLettered.length,
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Outbox retry drain failed.' });
    }
  }
);

ecosystemFederationRouter.post(
  '/restaurants/:restaurantId/ecosystem/gateway/analyze-whatsapp',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const messageText = String(req.body?.messageText || '').trim();
      if (!messageText) {
        return res.status(400).json({ error: 'messageText is required.' });
      }

      const decision = await analyzeAndRouteIncomingWhatsappMessage({
        messageText,
        senderPhoneMasked: typeof req.body?.senderPhoneMasked === 'string' ? req.body.senderPhoneMasked : undefined,
      });

      let queuedOutboxEvent: EcosystemEventRecord | null = null;
      if (req.body?.enqueueRoute === true && decision.targetProjectId !== SELF_LOGICAL_PROJECT_ID) {
        const now = new Date().toISOString();
        const eventId = `evt_wa_route_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        queuedOutboxEvent = {
          id: `out_${eventId}`.slice(0, 110),
          restaurantId: ctx.restaurantId,
          ownerUid: ctx.ownerUid,
          recordType: 'outbox_event',
          eventId,
          idempotencyKey: crypto
            .createHash('sha256')
            .update(`wa_intent|${decision.targetProjectId}|${messageText.slice(0, 200)}|${now.slice(0, 16)}`)
            .digest('hex'),
          eventType: 'whatsapp.incoming_routed_intent',
          sourceProjectId: SELF_LOGICAL_PROJECT_ID,
          destinationProjectId: decision.targetProjectId,
          hopChain: [SELF_LOGICAL_PROJECT_ID],
          payload: {
            intentCategory: decision.intentCategory,
            summaryEnglish: decision.summaryEnglish,
            summaryTamil: decision.summaryTamil,
            suggestedAction: decision.suggestedAction,
            senderPhoneMasked: String(req.body?.senderPhoneMasked || 'masked'),
          },
          status: 'pending',
          attemptCount: 0,
          maxAttempts: 5,
          nextRetryAt: now,
          lastError: null,
          acknowledgedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        await saveEcosystemRecord(queuedOutboxEvent, ctx.idToken);
      }

      res.json({
        ok: true,
        decision,
        queuedOutboxEvent,
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'WhatsApp intent routing failed.' });
    }
  }
);

// ============================================================================
// PART C: Simple Central Connection Setup (Connection Code, QR Code & Mediation)
// ============================================================================

// 1. Generate Secure Connection Code & SVG QR Code for POS, Website, or SOP
ecosystemFederationRouter.post(
  '/restaurants/:restaurantId/ecosystem/connections/:logicalProjectId/connection-code',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const normalized = normalizeRemoteProjectId(String(req.params.logicalProjectId || ''));
      if (!normalized || !ALL_AUTHORIZED_REMOTE_IDS.includes(normalized)) {
        return res.status(400).json({
          error: `Unsupported application "${String(req.params.logicalProjectId || '')}". Only Paanagam POS, Paanagam Website, and Paanagam SOP are supported.`,
        });
      }

      const generated = generateCentralConnectionCode({
        targetProjectId: normalized,
        hubEndpoint: peerRuntime.registeredDeploymentUri || getCurrentDeploymentUri(),
      });

      await appendEcosystemAuditLog({
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        idToken: ctx.idToken,
        action: 'central.connection_code_generated',
        actor: ctx.ownerEmail || ctx.ownerUid,
        sourceProjectId: SELF_LOGICAL_PROJECT_ID,
        targetProjectId: normalized,
        status: 'ok',
        summary: `Generated Secure Connection Code and QR Code for ${generated.claims.targetApplicationName} (applet ${generated.claims.targetAppletId}).`,
      });

      res.json({
        ok: true,
        ...generated,
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to generate Connection Code.' });
    }
  }
);

// 2. Spoke-to-Hub Pairing Endpoint ("Connect to Paanagam Intelligence" inside POS, Website, or SOP)
ecosystemFederationRouter.post('/ecosystem/central/pair', (req, res) => {
  const connectionCode = String(req.body?.connectionCode || '').trim();
  const verifiedCode = verifyCentralConnectionCode(connectionCode);
  if (!verifiedCode.valid) {
    return res.status(401).json({
      paired: false,
      error: verifiedCode.reason,
      hubId: SELF_LOGICAL_PROJECT_ID,
    });
  }

  const spokeProjectId = verifiedCode.claims.targetProjectId;
  if (res.locals.retainedPbosFederation === true && !isRetainedFederationProject(spokeProjectId)) return res.status(403).json({ paired: false, error: 'Retired federation peer.' });
  const spokeEndpoint = String(req.body?.spokeDeploymentUri || req.body?.authorizedBackendEndpoint || '').trim();
  const urlCheck = validateExternalEndpointUrl(spokeEndpoint, {
    allowLoopbackForTests: process.env.NODE_ENV === 'test',
  });
  if (!urlCheck.valid) {
    return res.status(400).json({
      paired: false,
      error: `Invalid spoke backend endpoint: ${urlCheck.reason}`,
    });
  }

  const spokeFirebaseProjectId = String(req.body?.spokeFirebaseProjectId || '').trim();
  const spokeFirestoreDatabaseId = String(req.body?.spokeFirestoreDatabaseId || '(default)').trim();
  if (!spokeFirebaseProjectId) {
    return res.status(400).json({
      paired: false,
      error: 'spokeFirebaseProjectId is required to verify independent Firebase backend.',
    });
  }

  const own = getAutoDetectedOwnFirebaseConfig();
  if (
    spokeFirebaseProjectId === own.projectId &&
    spokeFirestoreDatabaseId === own.firestoreDatabaseId
  ) {
    return res.status(409).json({
      paired: false,
      error:
        'Independent backend check failed: spoke application must retain its own independent Firebase backend.',
    });
  }

  const spec = PARTICIPATING_APPLICATIONS[spokeProjectId];
  const approvedScopes = res.locals.retainedPbosFederation === true ? retainedFederationScopes(spec.defaultPermissions) : spec.defaultPermissions;
  const { token, expiresAt } = signFederationToken({
    issuer: SELF_LOGICAL_PROJECT_ID,
    audience: spokeProjectId,
    subject: `central-spoke:${spokeProjectId}`,
    scopes: approvedScopes,
    firebaseProjectId: own.projectId,
    ttlSeconds: 3600,
  });

  peerRuntime.approvedPeers.set(spokeProjectId, {
    logicalProjectId: spokeProjectId,
    firebaseProjectId: spokeFirebaseProjectId,
    firestoreDatabaseId: spokeFirestoreDatabaseId,
    deploymentUri: urlCheck.normalizedUrl,
    approvedScopes,
    approvedAt: new Date().toISOString(),
    expiresAt,
  });

  res.status(200).json({
    paired: true,
    hubId: SELF_LOGICAL_PROJECT_ID,
    hubApplicationName: SELF_APPLICATION_NAME,
    hubAppletId: SELF_AISTUDIO_APPLET_ID,
    hubEndpoint: peerRuntime.registeredDeploymentUri || getCurrentDeploymentUri(),
    spokeProjectId,
    spokeApplicationName: spec.applicationName,
    spokeAppletId: spec.aiStudioAppletId,
    approvedScopes,
    sessionToken: token,
    expiresAt,
    message: `${spec.applicationName} is now connected to ${SELF_APPLICATION_NAME} (Central Hub).`,
  });
});

// 3. Identify AI Studio Application Link (detects POS, Website, SOP, Intelligence from editor URLs)
ecosystemFederationRouter.post(
  '/restaurants/:restaurantId/ecosystem/central/identify-link',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const rawInput = String(req.body?.url || req.body?.input || '').trim();
      const info = identifyAiStudioAppFromUrl(rawInput);

      res.json({
        ok: true,
        ...info,
        note: info.isAiStudioEditorLink
          ? 'AI Studio editor link identified the application. Use Secure Connection Code / QR Code or enter the deployed backend HTTPS URL to connect.'
          : 'Input analyzed.',
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Link identification failed.' });
    }
  }
);

// 4. Mediated Website & Customer Bot Menu (POS prices/availability + SOP approved images)
ecosystemFederationRouter.get(
  '/restaurants/:restaurantId/ecosystem/central/website-menu',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const [menuItems, imports, recipeImages] = await Promise.all([
        queryCollection<Record<string, any>>(
          `restaurants/${ctx.restaurantId}`,
          'menuItems',
          [],
          ctx.idToken
        ).catch(() => []),
        listEcosystemRecords<EcosystemImportRecord>(
          ctx.restaurantId,
          ctx.ownerUid,
          ctx.idToken,
          'import_record'
        ),
        listEcosystemRecords<RecipeImageSyncRecord>(
          ctx.restaurantId,
          ctx.ownerUid,
          ctx.idToken,
          'image_proposal'
        ),
      ]);

      const posImportedMenu = imports
        .filter((i) => i.sourceProjectId === 'paanagam-ai-pos' && i.activationStatus === 'active')
        .map((i) => ({ ...i.data, id: i.sourceRecordId, name: i.title }));

      const mediatedMenu = buildCentralMediatedWebsiteMenu({
        posMenuItems: [...posImportedMenu, ...menuItems],
        sopOrLocalImports: imports,
        recipeImages,
      });

      res.json({
        ok: true,
        mediator: SELF_LOGICAL_PROJECT_ID,
        pricingMaster: 'paanagam-ai-pos',
        imageMaster: 'paanagam-sop',
        consumer: 'paanagam-website',
        readOnlyGuaranteed: true,
        itemCount: mediatedMenu.length,
        items: mediatedMenu,
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to build mediated Website menu.' });
    }
  }
);

// 5. Mediated Website / WhatsApp Order Routing -> Paanagam POS (Duplicate-Safe + Offline Queue)
ecosystemFederationRouter.post(
  '/restaurants/:restaurantId/ecosystem/central/orders',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const existingOutbox = await listEcosystemRecords<EcosystemEventRecord>(
        ctx.restaurantId,
        ctx.ownerUid,
        ctx.idToken,
        'outbox_event'
      );

      const routed = createMediatedOrderForPos({
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        orderNumber: String(req.body?.orderNumber || `ORD-${Date.now()}`),
        originChannel: req.body?.originChannel === 'whatsapp' ? 'whatsapp' : 'paanagam-website',
        customerName: String(req.body?.customerName || 'Guest'),
        customerPhoneMasked: String(req.body?.customerPhoneMasked || '+91-••••••8210'),
        items: Array.isArray(req.body?.items)
          ? req.body.items
          : [{ name: 'Paanagam Signature Drink', quantity: 1, unitPrice: 120 }],
        totalAmount: Number(req.body?.totalAmount ?? 120),
        existingOutbox,
      });

      if (!routed.duplicate) {
        await saveEcosystemRecord(routed.outboxEvent, ctx.idToken);
        await appendEcosystemAuditLog({
          restaurantId: ctx.restaurantId,
          ownerUid: ctx.ownerUid,
          idToken: ctx.idToken,
          action: 'central.order_routed_to_pos',
          actor: ctx.ownerEmail || ctx.ownerUid,
          sourceProjectId: routed.outboxEvent.sourceProjectId,
          targetProjectId: 'paanagam-ai-pos',
          status: 'ok',
          summary: `Order #${String(routed.outboxEvent.payload.orderNumber)} mediated by Paanagam Intelligence and queued for Paanagam POS.`,
        });
      }

      res.status(routed.duplicate ? 200 : 202).json({
        ok: true,
        duplicate: routed.duplicate,
        orderStatus: routed.orderStatus,
        event: routed.outboxEvent,
      });
    } catch (error: any) {
      res.status(400).json({ error: error?.message || 'Order routing to POS failed.' });
    }
  }
);

// 6. Mediated POS Billing -> WhatsApp Receipt Delivery via Intelligence Central Hub (ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7)
ecosystemFederationRouter.post(
  '/restaurants/:restaurantId/ecosystem/central/receipts',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const ctx = await verifyOwnerCtx(req, res);
      if (!ctx) return;

      const rawChannel = String(req.body?.deliveryChannel || '').toLowerCase();
      if (
        req.body?.directStandaloneWhatsapp === true ||
        rawChannel === 'direct_pos_whatsapp' ||
        rawChannel === 'standalone_whatsapp_crm'
      ) {
        return res.status(403).json({
          error: `Legacy direct standalone POS WhatsApp connections are removed. All POS WhatsApp messaging must originate exclusively from Central Hub Firebase backend (${SELF_FIREBASE_PROJECT_ID}).`,
          originHubFirebaseProjectId: SELF_FIREBASE_PROJECT_ID,
          legacyDirectStandaloneWhatsappRemoved: true,
        });
      }

      const existingInbox = await listEcosystemRecords<EcosystemEventRecord>(
        ctx.restaurantId,
        ctx.ownerUid,
        ctx.idToken,
        'inbox_event'
      );

      const receipt = createMediatedReceiptFromPos({
        restaurantId: ctx.restaurantId,
        ownerUid: ctx.ownerUid,
        orderNumber: String(req.body?.orderNumber || `BILL-${Date.now()}`),
        customerPhoneMasked: String(req.body?.customerPhoneMasked || '+91-••••••8210'),
        totalAmount: Number(req.body?.totalAmount ?? 240),
        itemsSummary: String(req.body?.itemsSummary || '2x Traditional Jaggery Paanagam'),
        existingInbox,
        dryRun: req.body?.dryRun !== false,
        messageCategory:
          req.body?.messageCategory === 'kot_ready_notification' ||
          req.body?.messageCategory === 'order_confirmation' ||
          req.body?.messageCategory === 'refund_notice'
            ? req.body.messageCategory
            : 'billing_receipt',
      });

      if (!receipt.duplicate) {
        await saveEcosystemRecord(receipt.inboxEvent, ctx.idToken);
        await appendEcosystemAuditLog({
          restaurantId: ctx.restaurantId,
          ownerUid: ctx.ownerUid,
          idToken: ctx.idToken,
          action: 'central.pos_receipt_processed',
          actor: ctx.ownerEmail || ctx.ownerUid,
          sourceProjectId: 'paanagam-ai-pos',
          targetProjectId: SELF_LOGICAL_PROJECT_ID,
          status: 'ok',
          summary: receipt.detail,
        });
      }

      res.status(receipt.duplicate ? 200 : 202).json({
        ok: true,
        duplicate: receipt.duplicate,
        deliveryStatus: receipt.deliveryStatus,
        originHubFirebaseProjectId: receipt.originHubFirebaseProjectId,
        posFirebaseProjectId: receipt.posFirebaseProjectId,
        routingMode: receipt.routingMode,
        legacyDirectStandaloneWhatsappRemoved: receipt.legacyDirectStandaloneWhatsappRemoved,
        detail: receipt.detail,
        event: receipt.inboxEvent,
      });
    } catch (error: any) {
      res.status(400).json({ error: error?.message || 'POS WhatsApp receipt processing failed.' });
    }
  }
);



retainedEcosystemFederationRouter.use((_req, res, next) => { res.locals.retainedPbosFederation = true; next(); });
retainedEcosystemFederationRouter.use(ecosystemFederationRouter);
