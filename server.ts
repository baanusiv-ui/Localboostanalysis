import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  deleteDoc,
  getDoc,
  getFirestoreTargetInfo,
  loadGeneratedMedia,
  nextNumericId,
  patchDoc,
  queryCollection,
  saveGeneratedMedia,
  setDoc,
} from './src/db/firestore-rest.ts';
import { decryptCredential, encryptCredential } from './src/lib/crypto.ts';
import { readWhatsappWebhookToken as readStoredWhatsappWebhookToken } from './src/lib/whatsappWebhookCredential.ts';
import {
  buildGoogleAuthorizationUrl,
  evaluateGmbConnectionStatus,
  exchangeGoogleAuthorizationCode,
  FIREBASE_APPLET_OAUTH_CLIENT_ID,
  getGoogleOAuthBackendConfig,
  getPublicGoogleOAuthConfigStatus,
  isCredentialMismatchedWithActiveClient,
  refreshGoogleAccessToken,
  sanitizeEnvCredential,
  type GmbConnectionEvaluationResult,
  type GoogleOAuthClientOverride,
} from './src/lib/google-oauth.ts';
import {
  bumpDistributedAuthWatermark,
  requireAuth,
  requireRole,
  verifyRestaurantTenant,
  type AuthRequest,
} from './src/middleware/auth.ts';
import {
  adminGovernanceRateLimiter,
  authRateLimiter,
  webhookRateLimiter,
} from './src/middleware/rate-limit.ts';
import { adminAuth, getMasterFirestore } from './src/lib/firebase-admin.ts';
import { createReadinessHandler } from './src/routes/readiness.ts';
import { validateGbpHoursUpdate, selectGbpWriteLocation, normalizeGbpWriteLocation, isUsableGbpWriteGrant } from './src/services/gbp-hours-write-guard.ts';
import { createFirestoreAdminPbosAdapter } from './src/services/pbos-firestore-store.ts';
import { resolveTrustedMetaRedirect, issuePbosMetaOAuthState, consumePbosMetaOAuthState } from './src/services/pbos-meta-oauth-state.ts';
import { issuePbosGoogleOAuthState, consumePbosGoogleOAuthState } from './src/services/pbos-google-oauth-state.ts';
import { claimPbosWhatsappAutoReply, extractPbosWhatsappEvents, stagePbosWhatsappEvents } from './src/services/pbos-whatsapp-inbox.ts';
import { startPbosWhatsappInboxWorker } from './src/services/pbos-whatsapp-inbox-worker.ts';
import {
  generateCampaignCaptionAndPrompt,
  generateGrowthRecommendations,
  generateImageFromPrompt,
  generateLocalSeoKeywords,
  generateReviewReplyDraft,
  generateVideoBriefAndScript,
} from './src/services/ai-orchestrator.ts';
import {
  assertReadOnlyPosMethod,
  computeLaunchReadinessScore,
  ensureNativeModulesBootstrapped,
  nativeModulesRouter,
} from './src/routes/native-modules.ts';
import { wacrmLeadRouter } from './src/routes/wacrm-lead.ts';
import { auditLoggingService } from './src/services/audit-logging-service.ts';
import {
  validateContentCompliance,
  type CompliancePlatform,
  type ComplianceValidationReport,
} from './src/services/compliance-validator-agent.ts';
import {
  getActiveAiProviderSummary,
  validateAiConfigAtStartup,
} from './src/services/ai-provider.ts';
import { aiRateLimiter, classifyGeminiApiError, handleAiRouteError } from './src/middleware/ai-error.ts';
import { runDeterministicIntelligenceSuite } from './src/services/intelligence-engine.ts';
import { DEFAULT_META_ID } from './src/db/seed.ts';
import {
  isLegacySeededApprovalEvent,
  isSimulatedWhatsappMessage,
  purgeLegacyTestData,
} from './src/db/purge-test-data.ts';
import {
  ensureSqlOrganisationAndRestaurant,
  getSqlWorkspaceSummary,
} from './src/db/sql-repository.ts';
import { isSqlConfigured } from './src/db/users.ts';
import { localboostIntegrationRouter } from './src/routes/localboost-integration.ts';
import {
  metaFeedbackWebhookRouter,
  reviewsIntelligenceRouter,
} from './src/routes/reviews-intelligence.ts';
import { crmRouter, publicQrRouter } from './src/routes/crm.ts';
import { contentStudioRouter } from './src/routes/content-studio.ts';
import { syncRouter } from './src/routes/sync.ts';
import { dataIntelligenceRouter } from './src/routes/data-intelligence.ts';
import { competitorInsightsRouter } from './src/routes/competitor-insights.ts';
import { socialIntelligenceRouter } from './src/routes/social-intelligence.ts';
import { ownerDashboardChatRouter } from './src/routes/owner-dashboard-chat.ts';
import { reviewResponderRouter } from './src/routes/review-responder.ts';
import { startReviewResponderScheduler } from './src/services/review-responder-service.ts';
import { masterUpgradeRouter } from './src/routes/master-upgrade.ts';
import { retainedEcosystemFederationRouter } from './src/routes/ecosystem-federation.ts';
import { ecosystemRoutingRouter } from './src/routes/ecosystem-routing.ts';
import { geoSeoAutomationRouter } from './src/routes/geo-seo-automation.ts';
import { publicCrawlerRouter, publicWebsiteApiRouter } from './src/routes/public-website.ts';
import { pbosProtectedRouter, pbosPublicRouter } from './src/routes/pbos.ts';
import { digitalGrowthRouter } from './src/routes/digital-growth.ts';
import { marketingOsProtectedRouter } from './src/routes/marketing-os.ts';
import { complianceFacilitiesRouter } from './src/routes/compliance-facilities.ts';
import { startComplianceDeadlineScheduler } from './src/services/compliance-deadline-monitor.ts';
import { startConfiguredWebsiteMonitoring } from './src/services/website-monitoring-runtime.ts';
import { startMasterUpgradeScheduler } from './src/services/self-healing-service.ts';
import { normalizeCompetitorVerifiedFields } from './src/services/competitor-insights-agent.ts';
import { geminiDataAnalyst } from './src/services/gemini-data-analyst.ts';
import { LOCAL_EXPRESS_PORT, getPaanagamHandshakeSecret } from './src/lib/pos-handshake.ts';
import { probePosExport } from './src/services/pos-signed-export.ts';
import {
  fetchAuthorizedMetaPages,
  fetchMetaAccountMetrics,
  normalizeMetaMetricsWindowDays,
} from './src/services/meta-account-metrics.ts';
import {
  buildMetaGraphMessagePayload,
  buildWhatsappAutoReplyAnalytics,
  buildWhatsappAutoReplyRecord,
  buildWhatsappMessageRecord,
  computeMetaWebhookSignature,
  DEFAULT_META_BUSINESS_ID,
  DEFAULT_WHATSAPP_AUTO_REPLY_PRESETS,
  DEFAULT_WHATSAPP_AUTO_REPLY_SETTINGS,
  DEFAULT_WHATSAPP_BUSINESS_ACCOUNT_ID,
  DEFAULT_WHATSAPP_DISPLAY_PHONE,
  DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
  LEGACY_WHATSAPP_PHONE_NUMBER_ID,
  drainPendingWebhookMessages,
  enqueuePendingWebhookMessages,
  isAutoReplyOnCooldown,
  markAutoReplyDispatched,
  matchWhatsappAutoReply,
  parseMetaWebhookMessages,
  parseMetaWebhookPayload,
  redactWhatsappSecrets,
  registerRuntimeWhatsappOwnerSession,
  registerRuntimeWhatsappWebhookConfig,
  resolveEffectiveWhatsappPhoneNumberId,
  resolveEffectiveWhatsappWabaId,
  resolveRuntimeWhatsappOwnerSession,
  sanitizeAutoReplyKeywords,
  validateE164Digits,
  verifyMetaWebhookSignature,
  verifyWebhookChallenge,
  type WhatsappAutoReplyRecord,
  type WhatsappAutoReplySettings,
  type WhatsappMessageRecord,
  type WhatsappOutboundMode,
} from './src/lib/whatsapp.ts';
import {
  NAMAKKAL_MARKET_META_CONFIG,
  PAANAGAM_WHATSAPP_CONFIG,
  PERMANENT_META_LEGAL_URLS,
  discoverMetaAdAccounts,
  isCrossAppSecretReuse,
  isObsoleteWhatsappAssetId,
  isWhatsappIntegrationEnabled,
  isWhatsappMockModeEnabled,
  resolveNamakkalMetaAppId,
  resolveNamakkalMetaBusinessId,
  resolveNamakkalMetaConfigId,
  resolveProductionUrls,
  resolveWhatsappAppSecret,
  resolveWhatsappBusinessPortfolioId,
  resolveWhatsappGraphApiVersion,
  resolveWhatsappMetaAppId,
  verifyMetaSignedRequest,
  verifyWhatsappGraphApiVersionCompatibility,
} from './src/config/metaWhatsappConfig.ts';
import {
  probeWhatsAppCloudAccountAndTemplates,
} from './src/services/whatsapp-cloud-webhook.ts';
import {
  analyzeAndDraftWhatsappReply,
  attachAiSuggestionToMessage,
  buildWhatsappInboxPayload,
  dismissAiSuggestion,
  dispatchWhatsappOutboundMessage,
  fetchWhatsappMediaBinary,
  getWhatsappAutomations,
  getWhatsappDeadLetters,
  getWhatsappHealthTelemetry,
  markConversationReadByOperator,
  mergeMessagesWithStore,
  processMetaWebhookPayload,
  recordWebhookSignatureTelemetry,
  recordWebhookVerificationTelemetry,
  updateWhatsappAutomations,
  updateWhatsappConversationTags,
  whatsappRealtimeBus,
  type WhatsappRealtimeEvent,
} from './src/services/whatsapp-service.ts';
import { isValidWhatsappTagKey, type WhatsappTagKey } from './src/lib/whatsapp-tags.ts';
import {
  GBP_QUOTA_USER_MESSAGE,
  gbpSyncManager,
  hasValidCachedPerformance,
  makeDefaultBusinessProfileId,
  type GbpSyncStateRecord,
} from './src/services/gbp-sync-manager.ts';
import {
  buildPomelliExternalBrief,
  extractBusinessDnaWithGemini,
  generateOnBrandCampaignsWithGemini,
  sanitizeBusinessDnaProfile,
  type BusinessDnaProfile,
} from './src/services/pomelli-brand-studio.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function readWhatsappWebhookToken(stored: unknown): string {
  return readStoredWhatsappWebhookToken(stored, process.env.NODE_ENV === 'production' && !isWhatsappMockModeEnabled(process.env));
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('X-Frame-Options', 'DENY');
  }
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  next();
});
app.use(
  express.json({
    limit: '15mb',
    verify: (req, _res, buf) => {
      (req as any).rawBody = buf;
    },
  })
);
app.use('/api/v1', publicQrRouter);
app.use('/api/v1', nativeModulesRouter);
app.use('/api/v1', reviewsIntelligenceRouter);
app.use('/api', metaFeedbackWebhookRouter);
app.use('/api/v1', crmRouter);
app.use('/api/v1', contentStudioRouter);
app.use('/api/v1', syncRouter);
app.use('/api/v1', dataIntelligenceRouter);
app.use('/api/v1', competitorInsightsRouter);
app.use('/api/v1', socialIntelligenceRouter);
app.use('/api/v1', ownerDashboardChatRouter);
app.use('/api/v1', reviewResponderRouter);
app.use('/api/v1', masterUpgradeRouter);
app.use('/api/v1', retainedEcosystemFederationRouter);
app.use('/api/v1', ecosystemRoutingRouter);
app.use('/api', ecosystemRoutingRouter);
app.use('/api/v1', geoSeoAutomationRouter);
app.use('/api/v1', publicWebsiteApiRouter);
app.use('/api/v1', complianceFacilitiesRouter);
app.use('/api/v1/pbos', pbosProtectedRouter);
app.use('/api/v1/pbos', digitalGrowthRouter);
app.use('/api/v1/pbos/make', (_req, res) => res.status(410).json({ ok: false, error: 'Make integration retired.' }));
app.use('/api/v1/pbos', marketingOsProtectedRouter);
app.use('/api/v1/make', (_req, res) => res.status(410).json({ ok: false, error: 'Make integration retired.' }));
app.use('/api/v1/marketing-os/callbacks/make', (_req, res) => res.status(410).json({ ok: false, error: 'Make integration retired.' }));
app.use('/api/public/pbos', pbosPublicRouter);
app.use('/api/wacrm', wacrmLeadRouter);
app.get('/wacrm-widget.js', (_req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.sendFile(path.resolve(__dirname, 'public', 'wacrm-widget.js'));
});
app.use('/', publicCrawlerRouter);
app.use('/integration/localboost/v1', localboostIntegrationRouter);

const parsedEnvPort = Number(process.env.PORT);
const PORT =
  Number.isInteger(parsedEnvPort) && parsedEnvPort > 0 && parsedEnvPort < 65536
    ? parsedEnvPort
    : LOCAL_EXPRESS_PORT;
const FALLBACK_DEV_APP_URL = 'https://ais-dev-gcrimvoqaxc2hy6q52kzfw-628429809448.asia-east1.run.app';

async function logAudit(params: {
  organisationId: number;
  restaurantId?: number;
  ownerUid: string;
  actorUid: string;
  actorEmail?: string | null;
  action: string;
  entityType: string;
  entityId: string | number;
  targetLabel?: string | null;
  outcome?: 'success' | 'failure' | 'denied' | 'blocked' | 'queued' | 'pending';
  outcomeReason?: string | null;
  metadata?: Record<string, unknown>;
  idToken: string;
}) {
  try {
    await auditLoggingService.logPlatformAuditEvent({
      organisationId: params.organisationId,
      restaurantId: params.restaurantId ?? null,
      ownerUid: params.ownerUid,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail ?? null,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      targetLabel: params.targetLabel ?? null,
      outcome: params.outcome,
      outcomeReason: params.outcomeReason ?? null,
      metadata: params.metadata ?? {},
      idToken: params.idToken,
    });
  } catch (err) {
    console.error('Audit log error:', err);
  }
}

// Health check (Built-in Gemini + Stateless 4-App Gateway — zero OpenRouter references)
app.get('/api/health', (_req, res) => {
  const aiSummary = getActiveAiProviderSummary();
  const firestoreTarget = getFirestoreTargetInfo();
  const configuredProdUrl = String(
    process.env.PRODUCTION_APP_URL || process.env.PAANAGAM_INTELLIGENCE_URL || ''
  ).trim();
  res.json({
    status: 'ok',
    service: 'paanagam-intelligence-api',
    ...(process.env.NODE_ENV==='test'&&process.env.PBOS_TEST_HARNESS==='1'?{testHarnessInstance:process.env.PBOS_TEST_INSTANCE}:{}),
    identity: 'paanagam-intelligence',
    version: 'v2',
    database: 'firestore',
    firebaseProjectId: firestoreTarget.projectId,
    firestoreDatabaseId: firestoreTarget.databaseId,
    statelessRoutingGateway: true,
    cookieGateFree: true,
    standaloneProductionMode: process.env.NODE_ENV === 'production',
    productionUrlConfigured: Boolean(configuredProdUrl),
    timestamp: new Date().toISOString(),
    aiGateway: {
      provider: aiSummary.provider,
      model: aiSummary.model,
      environment: aiSummary.environment,
      connectionStatus: (aiSummary.provider==='openrouter'?aiSummary.openrouterConfigured:aiSummary.provider==='openai'?aiSummary.openaiConfigured:aiSummary.geminiConfigured) ? 'configured' : 'missing',
      maskedKey: aiSummary.maskedPrimaryKey,
      architecture: aiSummary.architecture,
    },
  });
});

app.get('/api/health/ai', (_req, res) => {
  const aiSummary = getActiveAiProviderSummary();
  res.json({
    status: 'ok',
    checkedAt: new Date().toISOString(),
    provider: aiSummary.provider,
    model: aiSummary.model,
    environment: aiSummary.environment,
    connectionStatus: aiSummary.airouterConfigured || aiSummary.geminiConfigured ? 'configured' : 'missing',
    maskedKey: aiSummary.maskedPrimaryKey,
    architecture: 'airouter-primary-gemini-fallback',
  });
});

// Check the configured named Firestore using a read-only, non-business sentinel.
// A missing sentinel is valid; a failed read must not be reported as ready.
app.get('/api/health/ready', createReadinessHandler(
  async () => { await getMasterFirestore().doc('pbosHealthProbe/readiness').get(); },
  () => {
    const ai = getActiveAiProviderSummary();
    return Boolean(ai.airouterConfigured || ai.geminiConfigured || ai.openaiConfigured || ai.openrouterConfigured);
  },
));

// Serve generated media buffers cached on server
app.get('/api/media/:mediaId', (req, res) => {
  const media = loadGeneratedMedia(req.params.mediaId);
  if (!media) {
    return res.status(404).json({ error: 'Media asset not found' });
  }
  res.setHeader('Content-Type', media.mimeType);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.send(media.buffer);
});

// Auth & Session Context
app.get('/api/v1/auth/me', authRateLimiter, requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!req.memberRole || !req.organisationId) {
      return res.status(403).json({ error: 'Forbidden: Verified workspace membership required.' });
    }
    const orgId = req.organisationId;
    const uid = req.user!.uid;
    const token = req.idToken!;

    const [org, allOrgRestaurants, members] = await Promise.all([
      getDoc<Record<string, any>>(`organisations/${orgId}`, token).catch(() => ({ id: orgId, name: 'Organisation', plan: 'growth_pro' })),
      queryCollection<Record<string, any>>(
        null,
        'restaurants',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      ).catch(() => queryCollection<Record<string, any>>(
        null,
        'restaurants',
        [{ field: 'organisationId', op: 'EQUAL', value: orgId }],
        token
      )).catch(() => []),
      queryCollection<Record<string, any>>(
        `organisations/${orgId}`,
        'members',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      ).catch(() => queryCollection<Record<string, any>>(
        `organisations/${orgId}`,
        'members',
        [{ field: 'userUid', op: 'EQUAL', value: uid }],
        token
      )).catch(() => []),
    ]);

    const orgRestaurants = (allOrgRestaurants || [])
      .filter((r) => r && (r.organisationId === orgId || r.ownerUid === uid))
      .sort((a, b) => Number(a.id || 0) - Number(b.id || 0));

    const sortedMembers = [...(members || [])].sort((a, b) => Number(a.id || 0) - Number(b.id || 0));

    res.json({
      user: {
        uid,
        email: req.user!.email,
        name: req.user!.name || req.user!.email || 'Team Member',
        role: req.memberRole,
        assignedOutletIds: req.assignedOutletIds || [],
      },
      organisation: org || { id: orgId, name: 'Organisation', plan: 'growth_pro' },
      restaurants: orgRestaurants,
      members: sortedMembers,
    });
  } catch (error: any) {
    console.error('GET /auth/me failed:', error);
    res.status(500).json({ error: error.message || 'Failed to load workspace' });
  }
});

// Cloud SQL Relational Workspace Summary (authenticated, tenant-isolated by uid)
app.get('/api/v1/sql/workspace-summary', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!isSqlConfigured()) {
      return res.json({ configured: false, data: null });
    }
    const summary = await getSqlWorkspaceSummary(req.user!.uid);
    res.json({ configured: true, data: summary });
  } catch (error: any) {
    console.error('GET /sql/workspace-summary failed:', error);
    res.status(500).json({ error: error?.message || 'Failed to fetch workspace summary' });
  }
});

app.post('/api/v1/sql/sync-restaurant', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!isSqlConfigured()) {
      return res.status(503).json({ error: 'Relational database is not configured.' });
    }
    const uid = req.user!.uid;
    const email = req.user!.email || `${uid}@localboost.app`;
    const body = req.body || {};
    const name = String(body.name || '').trim();
    if (!name) {
      return res.status(400).json({ error: 'Restaurant name is required.' });
    }
    const synced = await ensureSqlOrganisationAndRestaurant({
      ownerUid: uid,
      ownerEmail: email,
      ownerName: req.user!.name || email,
      organisationName: body.organisationName ? String(body.organisationName) : undefined,
      restaurant: {
        name,
        cuisineCategories: Array.isArray(body.cuisineCategories) ? body.cuisineCategories : undefined,
        services: Array.isArray(body.services) ? body.services : undefined,
        brandDescription: body.brandDescription ? String(body.brandDescription) : undefined,
        serviceArea: body.serviceArea ? String(body.serviceArea) : undefined,
        languages: Array.isArray(body.languages) ? body.languages : undefined,
        website: body.website ? String(body.website) : undefined,
      },
    });
    res.status(200).json(synced);
  } catch (error: any) {
    console.error('POST /sql/sync-restaurant failed:', error);
    res.status(500).json({ error: error?.message || 'Failed to sync restaurant record' });
  }
});

// Create new restaurant under organisation
app.post('/api/v1/restaurants', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const orgId = req.organisationId!;
    const uid = req.user!.uid;
    const token = req.idToken!;

    const {
      name,
      cuisineCategories = [],
      services = [],
      brandDescription = '',
      brandVoice = 'Warm & inviting',
      serviceArea = '',
      languages = ['English', 'Tamil'],
      website = '',
      city = 'Chennai',
      address = '',
      phone = '',
    } = req.body;

    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'Restaurant name is required.' });
    }

    const now = new Date().toISOString();
    const restaurantId = nextNumericId();
    const created = await setDoc(
      `restaurants/${restaurantId}`,
      {
        id: restaurantId,
        organisationId: orgId,
        ownerUid: uid,
        name: String(name).trim(),
        cuisineCategories: Array.isArray(cuisineCategories) ? cuisineCategories : [],
        services: Array.isArray(services) ? services : [],
        brandDescription: String(brandDescription || ''),
        brandVoice: String(brandVoice || 'Warm & inviting'),
        targetCustomers: '',
        serviceArea: String(serviceArea || ''),
        languages: Array.isArray(languages) ? languages : ['English', 'Tamil'],
        brandColors: { primary: '#0F172A', secondary: '#F8FAFC', accent: '#1D4ED8' },
        website: String(website || ''),
        logoUrl: '/src/assets/images/restaurant_brand_mark_1794876830447.jpg',
        coverImageUrl: '/src/assets/images/dining_room_interior_1794876832350.jpg',
        createdAt: now,
        updatedAt: now,
      },
      token
    );

    const writes: Promise<any>[] = [];

    if (address || phone) {
      const locId = nextNumericId();
      writes.push(
        setDoc(
          `restaurants/${restaurantId}/locations/${locId}`,
          {
            id: locId,
            restaurantId,
            ownerUid: uid,
            name: `${created.name} Primary`,
            address: address || 'Address pending',
            city: city || 'Chennai',
            phone: phone || 'Phone pending',
            email: '',
            openingHours: { Mon: '08:00 – 22:00', Sun: '08:00 – 22:00' },
            isPrimary: true,
            createdAt: now,
          },
          token
        )
      );
    }

    const gProfId = nextNumericId();
    writes.push(
      setDoc(
        `restaurants/${restaurantId}/googleProfiles/${gProfId}`,
        {
          id: gProfId,
          restaurantId,
          ownerUid: uid,
          isVerifiedSource: false,
          placeName: '',
          completenessScore: null,
          auditChecks: [
            {
              key: 'connection',
              label: 'Google Business Profile API Link',
              status: 'unavailable',
              detail: 'Connect Google Business Profile to retrieve live metrics.',
            },
          ],
          performanceMetrics: {
            profileViews: null,
            directionRequests: null,
            callClicks: null,
            websiteClicks: null,
          },
          lastAuditAt: null,
        },
        token
      )
    );

    for (const provider of ['google_business', 'instagram', 'facebook', 'whatsapp']) {
      const intId = nextNumericId();
      writes.push(
        setDoc(
          `restaurants/${restaurantId}/integrations/${intId}`,
          {
            id: intId,
            restaurantId,
            ownerUid: uid,
            provider,
            accountIdentity: 'Not connected',
            status: 'disconnected',
            permissions: [],
            lastSyncAt: null,
            tokenExpiresAt: null,
            metadata: {},
            updatedAt: now,
          },
          token
        )
      );
    }

    await Promise.all(writes);

    await logAudit({
      organisationId: orgId,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: 'restaurant.created',
      entityType: 'restaurant',
      entityId: restaurantId,
      idToken: token,
    });

    res.status(201).json(created);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to create restaurant' });
  }
});

// Unified workspace snapshot for a restaurant (tenant isolated)
app.get('/api/v1/restaurants/:restaurantId/workspace', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) {
      return res.status(404).json({ error: 'Restaurant not found in your organisation.' });
    }

    const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
    const rParent = `restaurants/${restaurantId}`;

    await purgeLegacyTestData({
      restaurantId,
      ownerUid: uid,
      idToken: token,
    });

    const initialReviews = await queryCollection<any>(rParent, 'reviews', ownerFilter, token);
    await ensureNativeModulesBootstrapped({
      restaurantId,
      ownerUid: uid,
      idToken: token,
      reviewsCount: initialReviews.length,
    });

    const [
      locationsList,
      menuList,
      integrationsList,
      googleRows,
      keywordsList,
      competitorsList,
      campaignsList,
      contentList,
      assetsList,
      rawEventsList,
      recommendationsList,
      notificationsList,
      aiRunsList,
      auditsList,
      launchPlansList,
      launchTasksList,
      launchActivitiesList,
      launchBudgetItemsList,
      growthGoalsList,
      posSalesSummariesList,
      posProductStatsList,
      posPaymentSummariesList,
      posRecipesBomList,
      posPurchaseLotsList,
      posStockMovementsList,
      posOperatingExpensesList,
      intelligenceReportsList,
      posSyncLogsList,
      consultantThreadsList,
      consultantMessagesList,
      externalActionApprovalsList,
      gbpSyncStatesList,
    ] = await Promise.all([
      queryCollection<any>(rParent, 'locations', ownerFilter, token),
      queryCollection<any>(rParent, 'menuItems', ownerFilter, token),
      queryCollection<any>(rParent, 'integrations', ownerFilter, token),
      queryCollection<any>(rParent, 'googleProfiles', ownerFilter, token),
      queryCollection<any>(rParent, 'keywords', ownerFilter, token),
      queryCollection<any>(rParent, 'competitors', ownerFilter, token),
      queryCollection<any>(rParent, 'campaigns', ownerFilter, token),
      queryCollection<any>(rParent, 'contentItems', ownerFilter, token),
      queryCollection<any>(rParent, 'assets', ownerFilter, token),
      queryCollection<any>(rParent, 'approvalEvents', ownerFilter, token),
      queryCollection<any>(rParent, 'recommendations', ownerFilter, token),
      queryCollection<any>(rParent, 'notifications', ownerFilter, token),
      queryCollection<any>(rParent, 'aiRuns', ownerFilter, token),
      queryCollection<any>(`organisations/${req.organisationId!}`, 'auditLogs', ownerFilter, token),
      queryCollection<any>(rParent, 'launchPlans', ownerFilter, token),
      queryCollection<any>(rParent, 'launchTasks', ownerFilter, token),
      queryCollection<any>(rParent, 'launchActivities', ownerFilter, token),
      queryCollection<any>(rParent, 'launchBudgetItems', ownerFilter, token),
      queryCollection<any>(rParent, 'growthGoals', ownerFilter, token),
      queryCollection<any>(rParent, 'posSalesSummaries', ownerFilter, token),
      queryCollection<any>(rParent, 'posProductStats', ownerFilter, token),
      queryCollection<any>(rParent, 'posPaymentSummaries', ownerFilter, token).catch(() => []),
      queryCollection<any>(rParent, 'posRecipesBom', ownerFilter, token).catch(() => []),
      queryCollection<any>(rParent, 'posPurchaseLots', ownerFilter, token).catch(() => []),
      queryCollection<any>(rParent, 'posStockMovements', ownerFilter, token).catch(() => []),
      queryCollection<any>(rParent, 'posOperatingExpenses', ownerFilter, token).catch(() => []),
      queryCollection<any>(rParent, 'intelligenceReports', ownerFilter, token).catch(() => []),
      queryCollection<any>(rParent, 'posSyncLogs', ownerFilter, token),
      queryCollection<any>(rParent, 'consultantThreads', ownerFilter, token),
      queryCollection<any>(rParent, 'consultantMessages', ownerFilter, token),
      queryCollection<any>(rParent, 'externalActionApprovals', ownerFilter, token),
      queryCollection<any>(rParent, 'gbpSyncStates', ownerFilter, token).catch(() => []),
    ]);

    const eventsList = rawEventsList.filter((ev) => !isLegacySeededApprovalEvent(ev));
    const reviewsList = initialReviews;

    locationsList.sort((a, b) => Number(a.id) - Number(b.id));
    menuList.sort((a, b) => Number(a.id) - Number(b.id));
    integrationsList.sort((a, b) => Number(a.id) - Number(b.id));

    const waIntegration = integrationsList.find((i: any) => i.provider === 'whatsapp');
    const resolvedWaPhoneId = resolveEffectiveWhatsappPhoneNumberId(waIntegration?.metadata?.phoneNumberId);
    if (waIntegration && waIntegration.metadata?.phoneNumberId === LEGACY_WHATSAPP_PHONE_NUMBER_ID) {
      const nextMeta = {
        ...(waIntegration.metadata || {}),
        phoneNumberId: resolvedWaPhoneId,
        wabaId:
          waIntegration.metadata?.wabaId ||
          process.env.WHATSAPP_BUSINESS_ACCOUNT_ID ||
          process.env.WHATSAPP_WABA_ID ||
          DEFAULT_WHATSAPP_BUSINESS_ACCOUNT_ID,
      };
      waIntegration.metadata = nextMeta;
      void patchDoc(
        `restaurants/${restaurantId}/integrations/${waIntegration.id}`,
        { metadata: nextMeta, updatedAt: new Date().toISOString() },
        token
      ).catch(() => {});
    }
    registerRuntimeWhatsappOwnerSession({
      restaurantId,
      organisationId: req.organisationId!,
      restaurantName: String(restaurant.name || 'Paanagam'),
      uid,
      token,
      webhookVerifyToken: readWhatsappWebhookToken(waIntegration?.metadata?.webhookVerifyToken),
      phoneNumberId: resolvedWaPhoneId,
    });
    keywordsList.sort((a, b) => Number(b.opportunityScore || 0) - Number(a.opportunityScore || 0));
    reviewsList.sort((a, b) => Number(b.id) - Number(a.id));
    competitorsList.sort((a, b) => Number(b.id) - Number(a.id));
    campaignsList.sort((a, b) => Number(b.id) - Number(a.id));
    contentList.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    assetsList.sort((a, b) => Number(b.id) - Number(a.id));
    eventsList.sort((a, b) => Number(b.id) - Number(a.id));
    recommendationsList.sort((a, b) => Number(b.id) - Number(a.id));
    notificationsList.sort((a, b) => Number(b.id) - Number(a.id));
    aiRunsList.sort((a, b) => Number(b.id) - Number(a.id));
    auditsList.sort((a, b) => Number(b.id) - Number(a.id));
    launchTasksList.sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')));
    launchActivitiesList.sort((a, b) => String(a.activityDate || '').localeCompare(String(b.activityDate || '')));
    launchBudgetItemsList.sort((a, b) => Number(a.id) - Number(b.id));
    growthGoalsList.sort((a, b) => Number(a.id) - Number(b.id));
    posSalesSummariesList.sort((a, b) => String(a.periodDate || '').localeCompare(String(b.periodDate || '')));
    posProductStatsList.sort((a, b) => Number(b.revenue || 0) - Number(a.revenue || 0));
    posPaymentSummariesList.sort((a, b) => String(b.periodDate || '').localeCompare(String(a.periodDate || '')));
    posPurchaseLotsList.sort((a, b) => String(a.purchasedAt || '').localeCompare(String(b.purchasedAt || '')));
    posStockMovementsList.sort((a, b) => String(b.movementDate || '').localeCompare(String(a.movementDate || '')));
    posOperatingExpensesList.sort((a, b) => String(b.expenseDate || '').localeCompare(String(a.expenseDate || '')));
    intelligenceReportsList.sort((a, b) => String(b.generatedAt || '').localeCompare(String(a.generatedAt || '')));
    posSyncLogsList.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    consultantThreadsList.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    consultantMessagesList.sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
    externalActionApprovalsList.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    const googleProfile = googleRows[0] || null;
    const avgRating =
      reviewsList.length > 0
        ? Number((reviewsList.reduce((acc, r) => acc + Number(r.rating), 0) / reviewsList.length).toFixed(2))
        : null;
    const repliedCount = reviewsList.filter(
      (r) => r.replyStatus === 'approved' || r.replyStatus === 'published'
    ).length;
    const publishedCount = contentList.filter((c) => c.approvalStatus === 'published').length;
    const connectedChannels = integrationsList.filter((i) => i.status === 'connected').length;
    const posConnected = integrationsList.some((i) => i.provider === 'pos' && i.status === 'connected');

    const profileCompleteness =
      (restaurant.brandDescription ? 10 : 0) +
      (locationsList.length > 0 ? 10 : 0) +
      (menuList.length >= 2 ? 10 : 0);
    const googleComponent =
      googleProfile?.isVerifiedSource && googleProfile.completenessScore
        ? Math.round((googleProfile.completenessScore / 100) * 25)
        : 0;
    const reviewComponent = avgRating ? Math.round((avgRating / 5) * 25) : 0;
    const engagementComponent = Math.min(
      20,
      connectedChannels * 5 + publishedCount * 5 + repliedCount * 3
    );
    const growthScore = profileCompleteness + googleComponent + reviewComponent + engagementComponent;

    const launchPlan = launchPlansList[0] || null;
    const launchReadinessScore = computeLaunchReadinessScore({
      launchPlan,
      launchTasks: launchTasksList,
      launchActivities: launchActivitiesList,
      launchBudgetItems: launchBudgetItemsList,
      posConnected,
    });

    const pendingExternalApprovals = externalActionApprovalsList.filter(
      (a) => a.status === 'pending_owner_approval'
    ).length;

    const intelligenceSuite = runDeterministicIntelligenceSuite({
      restaurantId,
      restaurantName: restaurant.name,
      salesSummaries: posSalesSummariesList,
      productStats: posProductStatsList,
      paymentSummaries: posPaymentSummariesList,
      recipesBom: posRecipesBomList,
      purchaseLots: posPurchaseLotsList,
      stockMovements: posStockMovementsList,
      operatingExpenses: posOperatingExpensesList,
      menuItems: menuList,
      locations: locationsList,
      reviews: reviewsList,
      keywords: keywordsList,
      competitors: competitorsList,
      googleProfile,
      growthGoals: growthGoalsList,
      launchActivities: launchActivitiesList,
      integrations: integrationsList,
    });

    const gmbIntegrationRow = integrationsList.find((i: any) => i.provider === 'google_business');
    const gbpSyncState = gbpSyncManager.getCachedStatusForRestaurant({
      restaurantId,
      ownerUid: uid,
      restaurantName: String(restaurant.name || ''),
      cachedPerformance: googleProfile?.performanceMetrics || null,
      cachedPlaceName: googleProfile?.placeName || null,
      cachedCompletenessScore:
        typeof googleProfile?.completenessScore === 'number'
          ? googleProfile.completenessScore
          : null,
      lastSyncAt: gmbIntegrationRow?.lastSyncAt || googleProfile?.lastAuditAt || null,
      firestoreSyncDoc: gbpSyncStatesList[0] || null,
      integrationStatus: gmbIntegrationRow?.status || null,
      tokenExpiresAt: gmbIntegrationRow?.tokenExpiresAt || null,
    });

    // Ensure cached scheduler metrics (e.g. pulled while browser was closed) are immediately visible
    const hydratedGoogleProfile =
      googleProfile &&
      !hasValidCachedPerformance(googleProfile.performanceMetrics) &&
      hasValidCachedPerformance(gbpSyncState.cached_performance)
        ? {
            ...googleProfile,
            performanceMetrics: gbpSyncState.cached_performance,
          }
        : googleProfile;

    const assetById = new Map<number, Record<string, any>>();
    for (const a of assetsList) {
      if (a && typeof a.id === 'number') assetById.set(a.id, a);
    }

    const enrichedContentItems = contentList.map((item: Record<string, any>) => {
      const linkedAsset = item.selectedAssetId ? assetById.get(Number(item.selectedAssetId)) : undefined;
      const complianceReport = validateContentCompliance({
        title: item.title,
        platform: item.platform,
        caption: item.caption,
        hashtags: Array.isArray(item.hashtags) ? item.hashtags : [],
        cta: item.cta,
        hasMedia: Boolean(linkedAsset || item.selectedAssetId),
        mediaType: linkedAsset?.type === 'video' ? 'video' : linkedAsset ? 'image' : null,
        mediaFormat: linkedAsset?.outputFormat || null,
        mediaUrl: linkedAsset?.dataUrl || null,
        aspectRatio: linkedAsset?.aspectRatio || null,
      });
      return {
        ...item,
        complianceReport,
      };
    });

    res.json({
      restaurant,
      locations: locationsList,
      menuItems: menuList,
      integrations: integrationsList.map((integration: any) => integration.provider === 'whatsapp' ? redactWhatsappSecrets(integration) : integration),
      googleProfile: hydratedGoogleProfile,
      gbpSyncState,
      keywords: keywordsList,
      reviews: reviewsList,
      competitors: competitorsList,
      campaigns: campaignsList,
      contentItems: enrichedContentItems,
      assets: assetsList,
      approvalEvents: eventsList.slice(0, 60),
      recommendations: recommendationsList,
      notifications: notificationsList,
      aiRuns: aiRunsList.slice(0, 40),
      auditLogs: auditsList.slice(0, 60),
      launchPlan,
      launchTasks: launchTasksList,
      launchActivities: launchActivitiesList,
      launchBudgetItems: launchBudgetItemsList,
      launchReadinessScore,
      growthGoals: growthGoalsList,
      posSalesSummaries: posSalesSummariesList,
      posProductStats: posProductStatsList,
      posPaymentSummaries: posPaymentSummariesList,
      posRecipesBom: posRecipesBomList,
      posPurchaseLots: posPurchaseLotsList,
      posStockMovements: posStockMovementsList,
      posOperatingExpenses: posOperatingExpensesList,
      intelligenceReports: intelligenceReportsList.slice(0, 10),
      intelligenceSuite,
      posSyncLogs: posSyncLogsList.slice(0, 50),
      consultantThreads: consultantThreadsList,
      consultantMessages: consultantMessagesList,
      externalActionApprovals: externalActionApprovalsList,
      aiProviderInfo: getActiveAiProviderSummary(),
      metrics: {
        growthScore,
        launchReadinessScore,
        growthBreakdown: {
          profileFoundation: { score: profileCompleteness, max: 30 },
          googleHealth: {
            score: googleProfile?.isVerifiedSource ? googleComponent : null,
            max: 25,
            unavailable: !googleProfile?.isVerifiedSource,
          },
          reviewHealth: { score: avgRating ? reviewComponent : null, max: 25, avgRating },
          channelExecution: { score: engagementComponent, max: 20 },
        },
        avgRating,
        totalReviews: reviewsList.length,
        pendingApprovals:
          contentList.filter(
            (c) => c.approvalStatus === 'pending_approval' || c.approvalStatus === 'ready_for_review'
          ).length + pendingExternalApprovals,
        publishedPosts: publishedCount,
        activeCampaigns: campaignsList.filter((c) => c.status === 'active').length,
      },
    });
  } catch (error: any) {
    console.error('Workspace fetch error:', error);
    res.status(500).json({ error: error.message || 'Failed to load restaurant workspace' });
  }
});

// Update Restaurant Profile
app.put('/api/v1/restaurants/:restaurantId', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const existing = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!existing) return res.status(404).json({ error: 'Restaurant not found.' });

    const {
      name,
      cuisineCategories,
      services,
      brandDescription,
      brandVoice,
      targetCustomers,
      serviceArea,
      languages,
      brandColors,
      website,
      logoUrl,
      coverImageUrl,
    } = req.body || {};

    const nextName =
      name !== undefined ? String(name).trim().slice(0, 160) : String(existing.name || '').trim();
    if (!nextName) {
      return res.status(400).json({ error: 'Restaurant name is required.' });
    }

    const cleanArray = (val: unknown, fallback: string[], maxItems: number) => {
      if (!Array.isArray(val)) return fallback;
      return val
        .map((entry) => String(entry || '').trim().slice(0, 80))
        .filter(Boolean)
        .slice(0, maxItems);
    };

    const existingColors = (existing.brandColors && typeof existing.brandColors === 'object'
      ? existing.brandColors
      : { primary: '#0F172A', secondary: '#F8FAFC', accent: '#1D4ED8' }) as Record<string, string>;
    const nextBrandColors =
      brandColors && typeof brandColors === 'object'
        ? {
            primary: String((brandColors as any).primary || existingColors.primary || '#0F172A').slice(0, 32),
            secondary: String((brandColors as any).secondary || existingColors.secondary || '#F8FAFC').slice(0, 32),
            accent: String((brandColors as any).accent || existingColors.accent || '#1D4ED8').slice(0, 32),
          }
        : existingColors;

    const updated = await patchDoc(
      `restaurants/${restaurantId}`,
      {
        name: nextName,
        cuisineCategories: cleanArray(cuisineCategories, existing.cuisineCategories || [], 20),
        services: cleanArray(services, existing.services || [], 20),
        brandDescription:
          brandDescription !== undefined
            ? String(brandDescription || '').trim().slice(0, 2000)
            : existing.brandDescription || '',
        brandVoice:
          brandVoice !== undefined
            ? String(brandVoice || '').trim().slice(0, 500)
            : existing.brandVoice || '',
        targetCustomers:
          targetCustomers !== undefined
            ? String(targetCustomers || '').trim().slice(0, 500)
            : existing.targetCustomers || '',
        serviceArea:
          serviceArea !== undefined
            ? String(serviceArea || '').trim().slice(0, 300)
            : existing.serviceArea || '',
        languages: cleanArray(languages, existing.languages || ['English', 'Tamil'], 10),
        brandColors: nextBrandColors,
        website:
          website !== undefined ? String(website || '').trim().slice(0, 500) : existing.website || '',
        logoUrl:
          logoUrl !== undefined ? String(logoUrl || '').trim().slice(0, 500) : existing.logoUrl || '',
        coverImageUrl:
          coverImageUrl !== undefined
            ? String(coverImageUrl || '').trim().slice(0, 500)
            : existing.coverImageUrl || '',
        updatedAt: new Date().toISOString(),
      },
      token
    );

    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: 'restaurant.updated',
      entityType: 'restaurant',
      entityId: restaurantId,
      metadata: { name: nextName },
      idToken: token,
    });

    res.json(updated);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update restaurant profile' });
  }
});

// Add Location
app.post('/api/v1/restaurants/:restaurantId/locations', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const existing = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!existing) return res.status(404).json({ error: 'Restaurant not found.' });

    const { name, address, city, phone = '', email = '', openingHours = {}, isPrimary = false } = req.body || {};
    const cleanName = String(name || '').trim().slice(0, 160);
    const cleanAddress = String(address || '').trim().slice(0, 400);
    const cleanCity = String(city || '').trim().slice(0, 120);
    if (!cleanName || !cleanAddress || !cleanCity) {
      return res.status(400).json({ error: 'Location name, address, and city are required.' });
    }

    if (Boolean(isPrimary)) {
      const siblingLocs = await queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'locations',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      );
      await Promise.all(
        siblingLocs
          .filter((l) => l.isPrimary)
          .map((l) =>
            patchDoc(`restaurants/${restaurantId}/locations/${l.id}`, { isPrimary: false }, token)
          )
      );
    }

    const locId = nextNumericId();
    const loc = await setDoc(
      `restaurants/${restaurantId}/locations/${locId}`,
      {
        id: locId,
        restaurantId,
        ownerUid: uid,
        name: cleanName,
        address: cleanAddress,
        city: cleanCity,
        phone: String(phone || '').trim().slice(0, 60),
        email: String(email || '').trim().slice(0, 254),
        openingHours: typeof openingHours === 'object' && openingHours ? openingHours : {},
        isPrimary: Boolean(isPrimary),
        createdAt: new Date().toISOString(),
      },
      token
    );

    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: 'location.created',
      entityType: 'location',
      entityId: locId,
      metadata: { name: cleanName },
      idToken: token,
    });

    res.status(201).json(loc);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to add location' });
  }
});

// Update Location
app.put('/api/v1/restaurants/:restaurantId/locations/:locationId', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const locationId = Number(req.params.locationId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const existingLoc = await getDoc<Record<string, any>>(
      `restaurants/${restaurantId}/locations/${locationId}`,
      token
    );
    if (!existingLoc || existingLoc.ownerUid !== uid) {
      return res.status(404).json({ error: 'Location not found.' });
    }

    const { name, address, city, phone, email, openingHours, isPrimary } = req.body || {};
    const cleanName =
      name !== undefined ? String(name).trim().slice(0, 160) : String(existingLoc.name || '').trim();
    const cleanAddress =
      address !== undefined ? String(address).trim().slice(0, 400) : String(existingLoc.address || '').trim();
    const cleanCity =
      city !== undefined ? String(city).trim().slice(0, 120) : String(existingLoc.city || '').trim();

    if (!cleanName || !cleanAddress || !cleanCity) {
      return res.status(400).json({ error: 'Location name, address, and city are required.' });
    }

    const nextIsPrimary = isPrimary !== undefined ? Boolean(isPrimary) : Boolean(existingLoc.isPrimary);
    if (nextIsPrimary) {
      const siblingLocs = await queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'locations',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      );
      await Promise.all(
        siblingLocs
          .filter((l) => l.id !== locationId && l.isPrimary)
          .map((l) =>
            patchDoc(`restaurants/${restaurantId}/locations/${l.id}`, { isPrimary: false }, token)
          )
      );
    }

    const updatedLoc = await patchDoc(
      `restaurants/${restaurantId}/locations/${locationId}`,
      {
        name: cleanName,
        address: cleanAddress,
        city: cleanCity,
        phone:
          phone !== undefined ? String(phone || '').trim().slice(0, 60) : existingLoc.phone || '',
        email:
          email !== undefined ? String(email || '').trim().slice(0, 254) : existingLoc.email || '',
        openingHours:
          openingHours && typeof openingHours === 'object'
            ? openingHours
            : existingLoc.openingHours || {},
        isPrimary: nextIsPrimary,
      },
      token
    );

    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: 'location.updated',
      entityType: 'location',
      entityId: locationId,
      metadata: { name: cleanName, isPrimary: nextIsPrimary },
      idToken: token,
    });

    res.json(updatedLoc);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update location' });
  }
});

// Delete Location
app.delete('/api/v1/restaurants/:restaurantId/locations/:locationId', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const locationId = Number(req.params.locationId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const existingLoc = await getDoc<Record<string, any>>(
      `restaurants/${restaurantId}/locations/${locationId}`,
      token
    );
    if (!existingLoc || existingLoc.ownerUid !== uid) {
      return res.status(404).json({ error: 'Location not found.' });
    }

    await deleteDoc(`restaurants/${restaurantId}/locations/${locationId}`, token);
    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: 'location.deleted',
      entityType: 'location',
      entityId: locationId,
      metadata: { name: existingLoc.name },
      idToken: token,
    });

    res.json({ deleted: true, id: locationId });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to delete location' });
  }
});

// Add Menu Item
app.post('/api/v1/restaurants/:restaurantId/menu', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const existing = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!existing) return res.status(404).json({ error: 'Restaurant not found.' });

    const { name, tamilName = '', category, price, description = '', isSignature = false } = req.body || {};
    const cleanName = String(name || '').trim().slice(0, 160);
    const cleanCategory = String(category || '').trim().slice(0, 100);
    const cleanPrice = String(price || '').trim().slice(0, 40);
    if (!cleanName || !cleanCategory || !cleanPrice) {
      return res.status(400).json({ error: 'Item name, category, and price are required.' });
    }

    const itemId = nextNumericId();
    const item = await setDoc(
      `restaurants/${restaurantId}/menuItems/${itemId}`,
      {
        id: itemId,
        restaurantId,
        ownerUid: uid,
        name: cleanName,
        tamilName: String(tamilName || '').trim().slice(0, 200),
        category: cleanCategory,
        price: cleanPrice,
        description: String(description || '').trim().slice(0, 1000),
        isSignature: Boolean(isSignature),
        createdAt: new Date().toISOString(),
      },
      token
    );

    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: 'menu_item.created',
      entityType: 'menu_item',
      entityId: itemId,
      metadata: { name: cleanName },
      idToken: token,
    });

    res.status(201).json(item);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to add menu item' });
  }
});

// Update Menu Item
app.put('/api/v1/restaurants/:restaurantId/menu/:itemId', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const itemId = Number(req.params.itemId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const existingItem = await getDoc<Record<string, any>>(
      `restaurants/${restaurantId}/menuItems/${itemId}`,
      token
    );
    if (!existingItem || existingItem.ownerUid !== uid) {
      return res.status(404).json({ error: 'Menu item not found.' });
    }

    const { name, tamilName, category, price, description, isSignature } = req.body || {};
    const cleanName =
      name !== undefined ? String(name).trim().slice(0, 160) : String(existingItem.name || '').trim();
    const cleanCategory =
      category !== undefined
        ? String(category).trim().slice(0, 100)
        : String(existingItem.category || '').trim();
    const cleanPrice =
      price !== undefined ? String(price).trim().slice(0, 40) : String(existingItem.price || '').trim();

    if (!cleanName || !cleanCategory || !cleanPrice) {
      return res.status(400).json({ error: 'Item name, category, and price are required.' });
    }

    const updatedItem = await patchDoc(
      `restaurants/${restaurantId}/menuItems/${itemId}`,
      {
        name: cleanName,
        tamilName:
          tamilName !== undefined
            ? String(tamilName || '').trim().slice(0, 200)
            : existingItem.tamilName || '',
        category: cleanCategory,
        price: cleanPrice,
        description:
          description !== undefined
            ? String(description || '').trim().slice(0, 1000)
            : existingItem.description || '',
        isSignature:
          isSignature !== undefined ? Boolean(isSignature) : Boolean(existingItem.isSignature),
      },
      token
    );

    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: 'menu_item.updated',
      entityType: 'menu_item',
      entityId: itemId,
      metadata: { name: cleanName },
      idToken: token,
    });

    res.json(updatedItem);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update menu item' });
  }
});

// Delete Menu Item
app.delete('/api/v1/restaurants/:restaurantId/menu/:itemId', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const itemId = Number(req.params.itemId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const existingItem = await getDoc<Record<string, any>>(
      `restaurants/${restaurantId}/menuItems/${itemId}`,
      token
    );
    if (!existingItem || existingItem.ownerUid !== uid) {
      return res.status(404).json({ error: 'Menu item not found.' });
    }

    await deleteDoc(`restaurants/${restaurantId}/menuItems/${itemId}`, token);
    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: 'menu_item.deleted',
      entityType: 'menu_item',
      entityId: itemId,
      metadata: { name: existingItem.name },
      idToken: token,
    });

    res.json({ deleted: true, id: itemId });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to delete menu item' });
  }
});

// Integrations: Connect / Reconnect / Disconnect
app.post('/api/v1/restaurants/:restaurantId/integrations/:provider/connect', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const provider = req.params.provider;
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const { accountIdentity } = req.body;
    if (!accountIdentity || !String(accountIdentity).trim()) {
      return res.status(400).json({ error: 'Account handle or business identity is required.' });
    }

    const permissionsMap: Record<string, string[]> = {
      google_business: ['business.manage', 'locations.read', 'reviews.reply', 'local_posts.publish'],
      instagram: ['pages_show_list', 'instagram_basic', 'instagram_content_publish'],
      facebook: ['pages_manage_posts', 'pages_read_engagement'],
      whatsapp: ['whatsapp_business_messaging', 'whatsapp_business_management'],
    };

    const existingRows = await queryCollection<Record<string, any>>(
      `restaurants/${restaurantId}`,
      'integrations',
      [
        { field: 'ownerUid', op: 'EQUAL', value: uid },
        { field: 'provider', op: 'EQUAL', value: provider },
      ],
      token
    );

    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 60 * 86400 * 1000).toISOString();

    let updatedIntegration: Record<string, any>;
    if (existingRows[0]) {
      updatedIntegration = await patchDoc(
        `restaurants/${restaurantId}/integrations/${existingRows[0].id}`,
        {
          accountIdentity: String(accountIdentity).trim(),
          status: 'connected',
          permissions: permissionsMap[provider] || ['read', 'publish'],
          lastSyncAt: now,
          tokenExpiresAt: expiresAt,
          updatedAt: now,
        },
        token
      );
    } else {
      const intId = nextNumericId();
      updatedIntegration = await setDoc(
        `restaurants/${restaurantId}/integrations/${intId}`,
        {
          id: intId,
          restaurantId,
          ownerUid: uid,
          provider,
          accountIdentity: String(accountIdentity).trim(),
          status: 'connected',
          permissions: permissionsMap[provider] || ['read', 'publish'],
          lastSyncAt: now,
          tokenExpiresAt: expiresAt,
          metadata: {},
          updatedAt: now,
        },
        token
      );
    }

    if (provider === 'google_business') {
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const [locs, menu, gRows] = await Promise.all([
        queryCollection<any>(`restaurants/${restaurantId}`, 'locations', ownerFilter, token),
        queryCollection<any>(`restaurants/${restaurantId}`, 'menuItems', ownerFilter, token),
        queryCollection<any>(`restaurants/${restaurantId}`, 'googleProfiles', ownerFilter, token),
      ]);

      const hasHours = locs.some((l) => Object.keys(l.openingHours || {}).length >= 5);
      const hasCategories = (restaurant.cuisineCategories || []).length >= 2;
      const hasMenu = menu.length >= 3;
      const hasPhotos = Boolean(restaurant.logoUrl && restaurant.coverImageUrl);
      const hasWebsite = Boolean(restaurant.website);

      const checks = [
        {
          key: 'connection',
          label: 'Verified Business Account Identity',
          status: 'pass' as const,
          detail: `Synced as "${String(accountIdentity).trim()}"`,
        },
        {
          key: 'hours',
          label: 'Opening Hours Consistency',
          status: hasHours ? ('pass' as const) : ('warning' as const),
          detail: hasHours
            ? `${locs.length} location(s) have verified operating hours.`
            : 'Complete 7-day opening hours in Restaurant Profile.',
        },
        {
          key: 'categories',
          label: 'Cuisine & Service Categories',
          status: hasCategories ? ('pass' as const) : ('warning' as const),
          detail: hasCategories
            ? `${restaurant.cuisineCategories.length} categories configured.`
            : 'Add at least 2 cuisine categories.',
        },
        {
          key: 'menu',
          label: 'Menu & Signature Dish Coverage',
          status: hasMenu ? ('pass' as const) : ('warning' as const),
          detail: `${menu.length} menu items documented in LocalBoost.`,
        },
        {
          key: 'photos',
          label: 'Brand Logo & Dining Room Photos',
          status: hasPhotos ? ('pass' as const) : ('fail' as const),
          detail: hasPhotos ? 'Logo and interior photography present.' : 'Upload logo and interior photos.',
        },
        {
          key: 'website',
          label: 'Website & Contact Consistency',
          status: hasWebsite ? ('pass' as const) : ('warning' as const),
          detail: hasWebsite ? restaurant.website : 'Website URL missing in Restaurant Profile.',
        },
      ];

      const passCount = checks.filter((c) => c.status === 'pass').length;
      const score = Math.round((passCount / checks.length) * 100);

      const profilePayload = {
        isVerifiedSource: true,
        placeName: String(accountIdentity).trim(),
        completenessScore: score,
        auditChecks: checks,
        performanceMetrics: {
          profileViews: null,
          directionRequests: null,
          callClicks: null,
          websiteClicks: null,
        },
        lastAuditAt: now,
      };

      if (gRows[0]) {
        await patchDoc(`restaurants/${restaurantId}/googleProfiles/${gRows[0].id}`, profilePayload, token);
      } else {
        const gProfId = nextNumericId();
        await setDoc(
          `restaurants/${restaurantId}/googleProfiles/${gProfId}`,
          { id: gProfId, restaurantId, ownerUid: uid, ...profilePayload },
          token
        );
      }
    }

    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: `integration.connected.${provider}`,
      entityType: 'integration',
      entityId: updatedIntegration.id,
      idToken: token,
    });

    res.json(updatedIntegration);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to connect integration' });
  }
});

app.post('/api/v1/restaurants/:restaurantId/integrations/:provider/disconnect', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const provider = req.params.provider;
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    if (provider === 'google_business') {
      const cred = await getDoc<Record<string, any>>(
        `restaurants/${restaurantId}/credentials/google_business`,
        token
      );
      if (cred) {
        try {
          const decrypted = decryptCredential<{ accessToken?: string }>(
            cred.encryptedPayload,
            cred.iv,
            cred.authTag
          );
          if (decrypted.accessToken) {
            await fetch('https://oauth2.googleapis.com/revoke', {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams({ token: decrypted.accessToken }).toString(),
            }).catch(() => {});
          }
        } catch (decryptErr) {
          console.warn('Could not decrypt credential during disconnect:', decryptErr);
        }
        await deleteDoc(`restaurants/${restaurantId}/credentials/google_business`, token);
      }
      clearGmbConnectionStatusCache(restaurantId);
      gbpSyncManager.clearOAuthSession(restaurantId);
    } else if (provider === 'pos') {
      await deleteDoc(`restaurants/${restaurantId}/credentials/pos`, token).catch(() => {});
    } else if (provider === 'facebook' || provider === 'instagram') {
      await deleteDoc(`restaurants/${restaurantId}/credentials/meta`, token).catch(() => {});
    }

    const intRows = await queryCollection<Record<string, any>>(
      `restaurants/${restaurantId}`,
      'integrations',
      [
        { field: 'ownerUid', op: 'EQUAL', value: uid },
        { field: 'provider', op: 'EQUAL', value: provider },
      ],
      token
    );

    let updated: Record<string, any> | null = null;
    if (intRows[0]) {
      const prevMeta = (intRows[0].metadata || {}) as Record<string, any>;
      updated = await patchDoc(
        `restaurants/${restaurantId}/integrations/${intRows[0].id}`,
        {
          status: 'disconnected',
          permissions: [],
          tokenExpiresAt: null,
          metadata:
            provider === 'google_business'
              ? { presetApplied: true }
              : provider === 'facebook' || provider === 'instagram'
                ? {
                    metaId: String(prevMeta.metaId || DEFAULT_META_ID),
                    metaAppId: String(prevMeta.metaAppId || DEFAULT_META_ID),
                    metaIdConfigured: true,
                  }
                : {},
          updatedAt: new Date().toISOString(),
        },
        token
      );
    }

    if (provider === 'google_business') {
      const gRows = await queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'googleProfiles',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      );
      if (gRows[0]) {
        await patchDoc(
          `restaurants/${restaurantId}/googleProfiles/${gRows[0].id}`,
          {
            isVerifiedSource: false,
            completenessScore: null,
            auditChecks: [
              {
                key: 'connection',
                label: 'Google Business Profile API Link',
                status: 'unavailable',
                detail: 'Disconnected by owner and OAuth2 token revoked. Live profile audit unavailable.',
              },
            ],
            performanceMetrics: {
              profileViews: null,
              directionRequests: null,
              callClicks: null,
              websiteClicks: null,
            },
          },
          token
        );
      }
      clearGmbConnectionStatusCache(restaurantId);
      gbpSyncManager.clearOAuthSession(restaurantId);
    }

    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: `integration.disconnected.${provider}`,
      entityType: 'integration',
      entityId: restaurantId,
      idToken: token,
    });

    res.json(updated || { provider, status: 'disconnected' });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to disconnect integration' });
  }
});

interface GoogleApiErrorEntry {
  id: string;
  timestamp: string;
  stage: string;
  httpStatus: number | null;
  code: string;
  message: string;
  remediation: string;
}

function parseGoogleHttpApiError(
  stage: string,
  httpStatus: number | null,
  payload: any,
  fallbackMessage?: string
): GoogleApiErrorEntry {
  const errObj = payload?.error && typeof payload.error === 'object' ? payload.error : {};
  const details: Array<any> = Array.isArray(errObj.details) ? errObj.details : [];
  const reasonDetail = details.find((d) => typeof d?.reason === 'string')?.reason;
  const activationUrl = details.find((d) => typeof d?.metadata?.activationUrl === 'string')?.metadata
    ?.activationUrl;

  const code = String(
    reasonDetail ||
      errObj.status ||
      payload?.error ||
      (httpStatus ? `HTTP_${httpStatus}` : 'OAUTH_ERROR')
  );
  const message = String(
    errObj.message || payload?.error_description || fallbackMessage || `Google API returned HTTP ${httpStatus || 'error'}.`
  );

  let remediation =
    'Re-authorize Google Business OAuth2 and confirm the selected Google account has Manager or Owner access to the Business Profile.';

  if (httpStatus === 401 || code === 'UNAUTHENTICATED' || code === 'TOKEN_EXPIRED') {
    remediation =
      'Access token is expired or revoked. Click "Re-authorize OAuth2" to issue a fresh encrypted token.';
  } else if (
    code === 'SERVICE_DISABLED' ||
    message.toLowerCase().includes('has not been used in project') ||
    message.toLowerCase().includes('is disabled')
  ) {
    remediation = activationUrl
      ? `Enable the Google Business Profile API in Google Cloud Console (${activationUrl}) and verify API access approval.`
      : 'Enable My Business Account Management API & My Business Business Information API in Google Cloud Console for this project.';
  } else if (
    code === 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' ||
    message.toLowerCase().includes('insufficient authentication scopes')
  ) {
    remediation =
      'Token is missing the https://www.googleapis.com/auth/business.manage scope. Re-authorize and approve all requested permissions.';
  } else if (httpStatus === 403 || code === 'PERMISSION_DENIED') {
    remediation =
      'Google rejected API access (403 Forbidden). Confirm your Cloud project is approved for Google Business Profile API quota and that the signed-in Google account manages a Business Profile.';
  } else if (httpStatus === 429 || code === 'RATE_LIMIT_EXCEEDED' || code === 'RESOURCE_EXHAUSTED') {
    remediation =
      'Google Business Profile API rate limit or quota exceeded (typically 0 QPM until GBP API access is approved by Google).';
  }

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    stage,
    httpStatus,
    code,
    message: message.slice(0, 500),
    remediation,
  };
}

async function appendGoogleDiagnosticError(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
  entry: GoogleApiErrorEntry;
  markStatus?: 'error' | 'expired';
}) {
  const { restaurantId, ownerUid, idToken, entry, markStatus } = params;
  const existingRows = await queryCollection<Record<string, any>>(
    `restaurants/${restaurantId}`,
    'integrations',
    [
      { field: 'ownerUid', op: 'EQUAL', value: ownerUid },
      { field: 'provider', op: 'EQUAL', value: 'google_business' },
    ],
    idToken
  );

  const nowIso = new Date().toISOString();
  if (existingRows[0]) {
    const prevMeta = (existingRows[0].metadata || {}) as Record<string, any>;
    const prevErrors = Array.isArray(prevMeta.apiErrors) ? prevMeta.apiErrors : [];
    const nextErrors = [entry, ...prevErrors].slice(0, 10);
    await patchDoc(
      `restaurants/${restaurantId}/integrations/${existingRows[0].id}`,
      {
        ...(markStatus && existingRows[0].status !== 'connected' ? { status: markStatus } : {}),
        metadata: {
          ...prevMeta,
          apiNotice: entry.message,
          apiErrors: nextErrors,
        },
        updatedAt: nowIso,
      },
      idToken
    );
  } else {
    const intId = nextNumericId();
    await setDoc(
      `restaurants/${restaurantId}/integrations/${intId}`,
      {
        id: intId,
        restaurantId,
        ownerUid,
        provider: 'google_business',
        accountIdentity: 'Google Business Profile',
        status: markStatus || 'error',
        permissions: ['https://www.googleapis.com/auth/business.manage'],
        lastSyncAt: null,
        tokenExpiresAt: null,
        metadata: {
          apiNotice: entry.message,
          apiErrors: [entry],
        },
        updatedAt: nowIso,
      },
      idToken
    );
  }
}

function toPerformanceLocationResource(rawLocationName: string): string {
  const cleaned = String(rawLocationName || '').trim().replace(/^\/+/, '');
  if (!cleaned) return '';
  if (cleaned.includes('/locations/')) {
    const locId = cleaned.split('/locations/').pop()?.split('/')[0]?.trim();
    return locId ? `locations/${locId}` : cleaned;
  }
  if (cleaned.startsWith('locations/')) {
    const locId = cleaned.slice('locations/'.length).split('/')[0]?.trim();
    return locId ? `locations/${locId}` : cleaned;
  }
  return `locations/${cleaned}`;
}

function toV4AccountLocationResource(accountName: string, rawLocationName: string): string {
  const cleanedLoc = String(rawLocationName || '').trim().replace(/^\/+/, '');
  if (cleanedLoc.startsWith('accounts/') && cleanedLoc.includes('/locations/')) {
    return cleanedLoc;
  }
  const cleanedAcc = String(accountName || '').trim().replace(/^\/+/, '');
  const accPart = cleanedAcc.startsWith('accounts/') ? cleanedAcc : cleanedAcc ? `accounts/${cleanedAcc}` : '';
  const locPart = cleanedLoc.startsWith('locations/') ? cleanedLoc : cleanedLoc ? `locations/${cleanedLoc}` : '';
  if (accPart && locPart) return `${accPart}/${locPart}`;
  return locPart || cleanedLoc;
}

function formatGoogleTimeOfDay(timeObj: any): string {
  if (!timeObj || typeof timeObj !== 'object') return '00:00';
  const h = Number(timeObj.hours ?? 0);
  const m = Number(timeObj.minutes ?? 0);
  if (h === 24 && m === 0) return '24:00';
  return `${String(Math.max(0, Math.min(23, h))).padStart(2, '0')}:${String(Math.max(0, Math.min(59, m))).padStart(2, '0')}`;
}

function formatGoogleDateObj(dateObj: any): string {
  if (!dateObj || typeof dateObj !== 'object') return '';
  const y = Number(dateObj.year);
  const m = Number(dateObj.month);
  const d = Number(dateObj.day);
  if (!y || !m || !d) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function formatMoneyObj(money: any): string | null {
  if (!money || typeof money !== 'object') return null;
  const currency = String(money.currencyCode || 'INR').trim();
  const units = Number(money.units ?? 0);
  const nanos = Number(money.nanos ?? 0);
  if (Number.isNaN(units)) return null;
  const total = units + nanos / 1e9;
  return `${currency === 'INR' ? '₹' : `${currency} `}${Number.isInteger(total) ? total : total.toFixed(2)}`;
}

function parseGoogleMediaItems(mediaJson: any) {
  const items: Array<any> = Array.isArray(mediaJson?.mediaItems) ? mediaJson.mediaItems : [];
  return items.slice(0, 24).map((item) => ({
    name: String(item?.name || ''),
    mediaFormat: String(item?.mediaFormat || 'PHOTO'),
    category: String(item?.locationAssociation?.category || 'ADDITIONAL'),
    googleUrl: item?.googleUrl ? String(item.googleUrl) : null,
    thumbnailUrl: item?.thumbnailUrl ? String(item.thumbnailUrl) : (item?.googleUrl ? String(item.googleUrl) : null),
    description: item?.description ? String(item.description).slice(0, 300) : null,
    createTime: item?.createTime ? String(item.createTime) : null,
  }));
}

function parseGoogleFoodMenus(foodMenusJson: any) {
  const rawMenus: Array<any> = Array.isArray(foodMenusJson?.menus) ? foodMenusJson.menus : [];
  const sectionsOut: Array<{
    sectionName: string;
    description: string | null;
    items: Array<{ name: string; description: string | null; price: string | null; calories: string | null }>;
  }> = [];
  for (const menu of rawMenus) {
    const sections: Array<any> = Array.isArray(menu?.sections) ? menu.sections : [];
    for (const sec of sections) {
      const sectionName = String(
        sec?.labels?.[0]?.displayName || menu?.labels?.[0]?.displayName || 'Menu Section'
      ).trim();
      const description = sec?.labels?.[0]?.description ? String(sec.labels[0].description) : null;
      const itemsList: Array<any> = Array.isArray(sec?.items) ? sec.items : [];
      const parsedItems = itemsList.slice(0, 60).map((it) => ({
        name: String(it?.labels?.[0]?.displayName || 'Menu Item').trim(),
        description: it?.labels?.[0]?.description ? String(it.labels[0].description) : null,
        price: formatMoneyObj(it?.attributes?.price),
        calories:
          it?.attributes?.dietaryRestriction
            ? Array.isArray(it.attributes.dietaryRestriction)
              ? it.attributes.dietaryRestriction.join(', ')
              : String(it.attributes.dietaryRestriction)
            : null,
      }));
      sectionsOut.push({ sectionName, description, items: parsedItems });
    }
  }
  return sectionsOut;
}

interface GoogleSyncResult {
  synced: boolean;
  performanceSynced: boolean;
  performanceApiError: string | null;
  account: string;
  accountId?: string;
  locations: Array<{ index: number; name: string; title: string; accountName?: string }>;
  selectedLocationIndex: number;
  completenessScore: number | null;
  apiNotice: string | null;
  tokenRejected?: boolean;
  rateLimited?: boolean;
  retryAfterMs?: number | null;
  attemptsUsed?: number;
  performanceMetrics?: Record<string, any> | null;
  profileDetails?: Record<string, any> | null;
  recordedErrors?: GoogleApiErrorEntry[];
}

async function persistGbpSyncStateToFirestore(
  record: GbpSyncStateRecord,
  idToken?: string
): Promise<void> {
  if (!idToken || !record.restaurant_id || !record.owner_uid) return;
  const docId =
    record.business_profile_id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) ||
    makeDefaultBusinessProfileId(record.restaurant_id);
  const docPath = `restaurants/${record.restaurant_id}/gbpSyncStates/${docId}`;
  const docPayload = gbpSyncManager.toFirestoreDoc(record);

  try {
    const existingDoc = await getDoc<Record<string, any>>(docPath, idToken).catch(() => null);
    if (existingDoc) {
      // Honor immutable fields (restaurantId, ownerUid, business_profile_id, created_at) enforced by firestore.rules
      await patchDoc(
        docPath,
        {
          account_id: docPayload.account_id,
          last_sync_started_at: docPayload.last_sync_started_at,
          last_successful_sync_at: docPayload.last_successful_sync_at,
          next_sync_at: docPayload.next_sync_at,
          sync_status: docPayload.sync_status,
          retry_count: docPayload.retry_count,
          last_error: docPayload.last_error,
          request_lock: docPayload.request_lock,
          updated_at: docPayload.updated_at,
        },
        idToken
      );
      if (typeof existingDoc.created_at === 'string' && existingDoc.created_at !== record.created_at) {
        gbpSyncManager.store.upsert({
          ...record,
          created_at: existingDoc.created_at,
        });
      }
    } else {
      await setDoc(docPath, docPayload, idToken);
    }
  } catch (err: any) {
    console.warn('[GBP Sync Firestore Mirror] Failed to mirror sync state:', err?.message || err);
  }
}

async function syncGoogleBusinessWithToken(params: {
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
  restaurantName: string;
  googleAccessToken: string;
  googleEmail: string;
  oauthClientId?: string;
  expiresAt: Date;
  locationIndex: number;
  isInitialExchange: boolean;
  fallbackLocationResource?: string | null;
}): Promise<GoogleSyncResult> {
  const {
    restaurantId,
    ownerUid,
    idToken,
    restaurantName,
    googleAccessToken,
    googleEmail,
    oauthClientId,
    expiresAt,
    locationIndex,
    isInitialExchange,
    fallbackLocationResource,
  } = params;

  const detectedErrors: GoogleApiErrorEntry[] = [];
  let maxAttemptsUsed = 0;

  const accountsFetch = await gbpSyncManager.rateLimiter.fetchWithBackoff({
    service: 'mybusinessaccountmanagement',
    url: 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts',
    init: {
      headers: { Authorization: `Bearer ${googleAccessToken}` },
    },
    dedupeKey: `accounts:${restaurantId}`,
  });
  maxAttemptsUsed = Math.max(maxAttemptsUsed, accountsFetch.attemptsUsed);
  const accountsJson: any = accountsFetch.json || {};

  if (accountsFetch.status === 401) {
    const errEntry = parseGoogleHttpApiError(
      'accounts_api',
      401,
      accountsJson,
      'Google OAuth2 access token rejected or expired.'
    );
    return {
      synced: false,
      performanceSynced: false,
      performanceApiError: errEntry.message,
      account: googleEmail || restaurantName,
      locations: [],
      selectedLocationIndex: 0,
      completenessScore: null,
      apiNotice: errEntry.message,
      tokenRejected: true,
      attemptsUsed: maxAttemptsUsed,
      recordedErrors: [errEntry],
    };
  }

  if (accountsFetch.rateLimited) {
    const errEntry = parseGoogleHttpApiError(
      'accounts_api',
      429,
      accountsJson,
      GBP_QUOTA_USER_MESSAGE
    );
    return {
      synced: false,
      performanceSynced: false,
      performanceApiError: GBP_QUOTA_USER_MESSAGE,
      account: googleEmail || restaurantName,
      locations: [],
      selectedLocationIndex: 0,
      completenessScore: null,
      apiNotice: GBP_QUOTA_USER_MESSAGE,
      rateLimited: true,
      retryAfterMs: accountsFetch.retryAfterMs,
      attemptsUsed: maxAttemptsUsed,
      recordedErrors: [errEntry],
    };
  }

  let apiNotice: string | null = null;
  let primaryAccount: { name: string; accountName?: string; type?: string } | null = null;
  let gLocations: Array<any> = [];

  if (!accountsFetch.ok) {
    const errEntry = parseGoogleHttpApiError(
      'accounts_api',
      accountsFetch.status,
      accountsJson,
      `Google Business Account Management API returned HTTP ${accountsFetch.status}. Verify API access is enabled on your Google Cloud project.`
    );
    detectedErrors.push(errEntry);
    apiNotice = errEntry.message;
  } else {
    const accounts: Array<{ name: string; accountName?: string; type?: string }> =
      accountsJson.accounts || [];
    if (accounts.length === 0) {
      apiNotice =
        'OAuth2 authorization verified, but 0 Google Business Profile accounts were returned for this Google user.';
    } else {
      primaryAccount = accounts[0];
      // Scan accessible Google Business accounts via centralized rate-limited coordinator
      for (const acc of accounts.slice(0, 10)) {
        const locationsFetch = await gbpSyncManager.rateLimiter.fetchWithBackoff({
          service: 'mybusinessbusinessinformation',
          url: `https://mybusinessbusinessinformation.googleapis.com/v1/${acc.name}/locations?pageSize=50&readMask=name,title,storefrontAddress,websiteUri,regularHours,specialHours,categories,phoneNumbers,profile,openInfo`,
          init: {
            headers: { Authorization: `Bearer ${googleAccessToken}` },
          },
          dedupeKey: `locations:${restaurantId}:${acc.name}`,
        });
        maxAttemptsUsed = Math.max(maxAttemptsUsed, locationsFetch.attemptsUsed);
        const locationsJson: any = locationsFetch.json || {};

        if (locationsFetch.status === 401) {
          const errEntry = parseGoogleHttpApiError(
            'locations_api',
            401,
            locationsJson,
            'Google OAuth2 access token expired.'
          );
          return {
            synced: false,
            performanceSynced: false,
            performanceApiError: errEntry.message,
            account: acc.accountName || acc.name,
            accountId: acc.name,
            locations: [],
            selectedLocationIndex: 0,
            completenessScore: null,
            apiNotice: errEntry.message,
            tokenRejected: true,
            attemptsUsed: maxAttemptsUsed,
            recordedErrors: [errEntry],
          };
        }

        if (locationsFetch.rateLimited) {
          const errEntry = parseGoogleHttpApiError(
            'locations_api',
            429,
            locationsJson,
            GBP_QUOTA_USER_MESSAGE
          );
          return {
            synced: false,
            performanceSynced: false,
            performanceApiError: GBP_QUOTA_USER_MESSAGE,
            account: acc.accountName || acc.name,
            accountId: acc.name,
            locations: [],
            selectedLocationIndex: 0,
            completenessScore: null,
            apiNotice: GBP_QUOTA_USER_MESSAGE,
            rateLimited: true,
            retryAfterMs: locationsFetch.retryAfterMs,
            attemptsUsed: maxAttemptsUsed,
            recordedErrors: [errEntry],
          };
        }

        if (!locationsFetch.ok) {
          const errEntry = parseGoogleHttpApiError(
            'locations_api',
            locationsFetch.status,
            locationsJson,
            `Google Business Information API returned HTTP ${locationsFetch.status}.`
          );
          detectedErrors.push(errEntry);
          if (!apiNotice) {
            apiNotice = `Business Information API (HTTP ${locationsFetch.status}): ${errEntry.message}`;
          }
          continue;
        }

        const accLocs: Array<any> = Array.isArray(locationsJson.locations)
          ? locationsJson.locations
          : [];
        if (accLocs.length > 0) {
          if (gLocations.length === 0) {
            primaryAccount = acc;
          }
          for (const loc of accLocs) {
            gLocations.push({
              ...loc,
              _parentAccountName: acc.name,
              _parentAccountDisplay: acc.accountName || acc.name,
            });
          }
        }
      }

      if (gLocations.length > 0) {
        // Clear non-fatal errors from other personal/secondary accounts once valid locations are found
        apiNotice = null;
      } else if (!apiNotice) {
        apiNotice = `Connected ${accounts.length} Google Business account(s) (${primaryAccount.accountName || primaryAccount.name}), but 0 storefront locations were returned.`;
      }
    }
  }

  let resolvedIndex = locationIndex;
  if (isInitialExchange && locationIndex === 0 && gLocations.length > 1) {
    const normalizedRest = restaurantName.toLowerCase().replace(/[^a-z0-9\u0B80-\u0BFF]+/g, ' ').trim();
    const matchedIdx = gLocations.findIndex((loc) => {
      const title = String(loc?.title || '').toLowerCase();
      return normalizedRest
        .split(' ')
        .filter((w) => w.length >= 3)
        .some((w) => title.includes(w));
    });
    if (matchedIdx >= 0) {
      resolvedIndex = matchedIdx;
    }
  }

  const safeIndex =
    gLocations.length > 0 ? Math.min(Math.max(0, resolvedIndex), gLocations.length - 1) : 0;
  const targetLoc = gLocations[safeIndex];
  const accountLabel =
    targetLoc?._parentAccountDisplay ||
    primaryAccount?.accountName ||
    primaryAccount?.name ||
    googleEmail ||
    `${restaurantName} (Google OAuth2)`;
  const placeName = targetLoc?.title || accountLabel;

  let checks: Array<{
    key: string;
    label: string;
    status: 'pass' | 'warning' | 'fail' | 'unavailable';
    detail: string;
  }>;
  let score: number | null = null;
  let isVerifiedSource = false;

  if (targetLoc) {
    isVerifiedSource = true;
    const hasHours = Boolean(targetLoc?.regularHours?.periods?.length);
    const hasCategories = Boolean(targetLoc?.categories?.primaryCategory);
    const hasAddress = Boolean(
      targetLoc?.storefrontAddress?.locality || targetLoc?.storefrontAddress?.addressLines?.length
    );
    const hasWebsite = Boolean(targetLoc?.websiteUri);
    const hasPhone = Boolean(targetLoc?.phoneNumbers?.primaryPhone);

    checks = [
      {
        key: 'connection',
        label: 'Google Business Profile OAuth2 Session',
        status: 'pass',
        detail: `Verified via Google OAuth2 (${googleEmail || accountLabel}) · Credential encrypted in backend vault`,
      },
      {
        key: 'location',
        label: 'Verified Storefront Location',
        status: 'pass',
        detail: `${targetLoc.title}${hasAddress ? ` · ${targetLoc.storefrontAddress?.locality || ''}` : ''}`,
      },
      {
        key: 'hours',
        label: 'Opening Hours on Google Profile',
        status: hasHours ? 'pass' : 'warning',
        detail: hasHours
          ? `${targetLoc.regularHours.periods.length} operating period(s) published on Google.`
          : 'Regular opening hours missing on Google Business Profile.',
      },
      {
        key: 'categories',
        label: 'Primary Cuisine Category',
        status: hasCategories ? 'pass' : 'warning',
        detail: hasCategories
          ? targetLoc.categories.primaryCategory.displayName || 'Category configured'
          : 'Primary category not returned.',
      },
      {
        key: 'website',
        label: 'Website & Primary Phone',
        status: hasWebsite && hasPhone ? 'pass' : 'warning',
        detail: `${targetLoc?.websiteUri || 'Website missing'} · ${targetLoc?.phoneNumbers?.primaryPhone || 'Phone missing'}`,
      },
    ];
    const passCount = checks.filter((c) => c.status === 'pass').length;
    score = Math.round((passCount / checks.length) * 100);
  } else {
    checks = [
      {
        key: 'connection',
        label: 'Google OAuth2 Backend Token Exchange',
        status: 'pass',
        detail: `OAuth2 token verified for ${googleEmail || 'Google User'} and stored encrypted on backend.`,
      },
      {
        key: 'location',
        label: 'Google Business Profile API Location Feed',
        status: 'unavailable',
        detail: apiNotice || 'No Business Profile storefront location available from Google API.',
      },
    ];
  }

  const mappedLocations = gLocations.map((loc, idx) => ({
    index: idx,
    name: String(loc.name || `location-${idx}`),
    title: String(loc.title || `Location ${idx + 1}`),
    accountName: String(loc._parentAccountName || primaryAccount?.name || ''),
  }));

  const nowIso = new Date().toISOString();

  // Extract structured location hours, photos/media, and food menus
  let syncedPhotos: Array<any> = [];
  let syncedMenus: Array<any> = [];
  let profileDetailsNote: string | null = null;
  const targetAccountName = String(targetLoc?._parentAccountName || primaryAccount?.name || '');
  const targetLocationName = targetLoc?.name ? String(targetLoc.name) : '';

  if (targetAccountName && targetLocationName) {
    const v4LocPath = toV4AccountLocationResource(targetAccountName, targetLocationName);
    if (v4LocPath.includes('accounts/') && v4LocPath.includes('/locations/')) {
      const [mediaFetch, menusFetch] = await Promise.all([
        gbpSyncManager.rateLimiter.fetchWithBackoff({
          service: 'mybusiness',
          url: `https://mybusiness.googleapis.com/v4/${v4LocPath}/media?pageSize=24`,
          init: { headers: { Authorization: `Bearer ${googleAccessToken}` } },
          dedupeKey: `media:${restaurantId}:${v4LocPath}`,
          maxRetries: 1,
        }),
        gbpSyncManager.rateLimiter.fetchWithBackoff({
          service: 'mybusiness',
          url: `https://mybusiness.googleapis.com/v4/${v4LocPath}/foodMenus`,
          init: { headers: { Authorization: `Bearer ${googleAccessToken}` } },
          dedupeKey: `foodMenus:${restaurantId}:${v4LocPath}`,
          maxRetries: 1,
        }),
      ]);

      maxAttemptsUsed = Math.max(maxAttemptsUsed, mediaFetch.attemptsUsed, menusFetch.attemptsUsed);
      if (mediaFetch.ok) {
        syncedPhotos = parseGoogleMediaItems(mediaFetch.json);
      } else if (mediaFetch.status !== 404) {
        profileDetailsNote =
          mediaFetch.json?.error?.message || `Media feed unavailable (HTTP ${mediaFetch.status}).`;
      }
      if (menusFetch.ok) {
        syncedMenus = parseGoogleFoodMenus(menusFetch.json);
      } else if (menusFetch.status !== 404 && !profileDetailsNote) {
        profileDetailsNote =
          menusFetch.json?.error?.message || `Food menus feed unavailable (HTTP ${menusFetch.status}).`;
      }
    }
  }

  const parsedRegularHours = Array.isArray(targetLoc?.regularHours?.periods)
    ? targetLoc.regularHours.periods.map((p: any) => ({
        openDay: String(p?.openDay || ''),
        openTime: formatGoogleTimeOfDay(p?.openTime),
        closeDay: String(p?.closeDay || p?.openDay || ''),
        closeTime: formatGoogleTimeOfDay(p?.closeTime),
      }))
    : [];

  const parsedSpecialHours = Array.isArray(targetLoc?.specialHours?.specialHourPeriods)
    ? targetLoc.specialHours.specialHourPeriods.map((sp: any) => ({
        startDate: formatGoogleDateObj(sp?.startDate),
        endDate: formatGoogleDateObj(sp?.endDate || sp?.startDate),
        closed: Boolean(sp?.closed),
        openTime: sp?.closed ? null : formatGoogleTimeOfDay(sp?.openTime),
        closeTime: sp?.closed ? null : formatGoogleTimeOfDay(sp?.closeTime),
      }))
    : [];

  const formattedAddressParts = [
    ...(Array.isArray(targetLoc?.storefrontAddress?.addressLines)
      ? targetLoc.storefrontAddress.addressLines
      : []),
    targetLoc?.storefrontAddress?.locality,
    targetLoc?.storefrontAddress?.administrativeArea,
    targetLoc?.storefrontAddress?.postalCode,
  ]
    .map((s) => String(s || '').trim())
    .filter(Boolean);

  const builtProfileDetails = targetLoc
    ? {
        accountName: targetAccountName || null,
        locationName: targetLocationName || null,
        title: String(targetLoc?.title || placeName),
        description: targetLoc?.profile?.description ? String(targetLoc.profile.description) : null,
        primaryCategory: targetLoc?.categories?.primaryCategory?.displayName
          ? String(targetLoc.categories.primaryCategory.displayName)
          : null,
        additionalCategories: Array.isArray(targetLoc?.categories?.additionalCategories)
          ? targetLoc.categories.additionalCategories
              .map((c: any) => String(c?.displayName || '').trim())
              .filter(Boolean)
          : [],
        address: formattedAddressParts.length > 0 ? formattedAddressParts.join(', ') : null,
        primaryPhone: targetLoc?.phoneNumbers?.primaryPhone
          ? String(targetLoc.phoneNumbers.primaryPhone)
          : null,
        websiteUri: targetLoc?.websiteUri ? String(targetLoc.websiteUri) : null,
        openInfoStatus: targetLoc?.openInfo?.status ? String(targetLoc.openInfo.status) : null,
        regularHours: parsedRegularHours,
        specialHours: parsedSpecialHours,
        photos: syncedPhotos,
        menus: syncedMenus,
        syncedAt: nowIso,
        apiNote: profileDetailsNote,
      }
    : null;

  if (targetLoc) {
    checks.push(
      {
        key: 'photos',
        label: 'Google Business Photos & Media',
        status: syncedPhotos.length >= 3 ? 'pass' : syncedPhotos.length > 0 ? 'warning' : 'warning',
        detail:
          syncedPhotos.length > 0
            ? `${syncedPhotos.length} verified photo/media item(s) synced from Google Business Profile.`
            : profileDetailsNote || 'No GBP photos returned yet.',
      },
      {
        key: 'menus',
        label: 'Google Business Food Menus',
        status: syncedMenus.length > 0 ? 'pass' : 'warning',
        detail:
          syncedMenus.length > 0
            ? `${syncedMenus.length} menu section(s) synced on Google Business Profile.`
            : 'No structured food menu sections found on Google Business Profile.',
      }
    );
    const passCount = checks.filter((c) => c.status === 'pass').length;
    score = Math.round((passCount / checks.length) * 100);
  }

  // Fetch real 30-day performance metrics from Google Business Profile Performance API v1
  let performanceSynced = false;
  let performanceApiError: string | null = null;
  let fetchedPerfMetrics: {
    dataSource: 'google_performance_api' | 'unavailable';
    syncedAt: string | null;
    locationResource: string | null;
    apiError: string | null;
    dateRangeStart: string | null;
    dateRangeEnd: string | null;
    profileViews: number | null;
    searchViewsTotal: number | null;
    mapsViewsTotal: number | null;
    directionRequests: number | null;
    callClicks: number | null;
    websiteClicks: number | null;
    dailyViewsTrend: Array<{
      date: string;
      searchViews: number;
      mapsViews: number;
      directionRequests: number;
      callClicks: number;
      websiteClicks: number;
    }>;
  } = {
    dataSource: 'unavailable',
    syncedAt: null,
    locationResource: null,
    apiError: null,
    dateRangeStart: null,
    dateRangeEnd: null,
    profileViews: null,
    searchViewsTotal: null,
    mapsViewsTotal: null,
    directionRequests: null,
    callClicks: null,
    websiteClicks: null,
    dailyViewsTrend: [],
  };

  const rawPerfLocationCandidate = targetLoc?.name
    ? String(targetLoc.name)
    : fallbackLocationResource
      ? String(fallbackLocationResource)
      : '';

  if (rawPerfLocationCandidate) {
    const perfLocationResource = toPerformanceLocationResource(rawPerfLocationCandidate);
    fetchedPerfMetrics.locationResource = perfLocationResource;
    try {
      const endUtc = new Date();
      const startUtc = new Date(endUtc.getTime() - 29 * 24 * 60 * 60 * 1000);
      const dateRangeStart = startUtc.toISOString().slice(0, 10);
      const dateRangeEnd = endUtc.toISOString().slice(0, 10);

      const params = new URLSearchParams();
      [
        'BUSINESS_IMPRESSIONS_DESKTOP_SEARCH',
        'BUSINESS_IMPRESSIONS_MOBILE_SEARCH',
        'BUSINESS_IMPRESSIONS_DESKTOP_MAPS',
        'BUSINESS_IMPRESSIONS_MOBILE_MAPS',
        'BUSINESS_DIRECTION_REQUESTS',
        'CALL_CLICKS',
        'WEBSITE_CLICKS',
      ].forEach((m) => params.append('dailyMetrics', m));
      params.set('dailyRange.startDate.year', String(startUtc.getUTCFullYear()));
      params.set('dailyRange.startDate.month', String(startUtc.getUTCMonth() + 1));
      params.set('dailyRange.startDate.day', String(startUtc.getUTCDate()));
      params.set('dailyRange.endDate.year', String(endUtc.getUTCFullYear()));
      params.set('dailyRange.endDate.month', String(endUtc.getUTCMonth() + 1));
      params.set('dailyRange.endDate.day', String(endUtc.getUTCDate()));

      const perfFetch = await gbpSyncManager.rateLimiter.fetchWithBackoff({
        service: 'businessprofileperformance',
        url: `https://businessprofileperformance.googleapis.com/v1/${perfLocationResource}:fetchMultiDailyMetricsTimeSeries?${params.toString()}`,
        init: {
          headers: { Authorization: `Bearer ${googleAccessToken}` },
        },
        dedupeKey: `perf:${restaurantId}:${perfLocationResource}`,
      });
      maxAttemptsUsed = Math.max(maxAttemptsUsed, perfFetch.attemptsUsed);
      const perfJson: any = perfFetch.json || {};

      if (perfFetch.status === 401) {
        const perfErr = parseGoogleHttpApiError(
          'performance_api',
          401,
          perfJson,
          'Google OAuth2 access token expired while querying Performance API.'
        );
        return {
          synced: false,
          performanceSynced: false,
          performanceApiError: perfErr.message,
          account: accountLabel,
          accountId: targetLoc?._parentAccountName || primaryAccount?.name || '',
          locations: mappedLocations,
          selectedLocationIndex: safeIndex,
          completenessScore: score,
          apiNotice: perfErr.message,
          tokenRejected: true,
          attemptsUsed: maxAttemptsUsed,
          recordedErrors: [perfErr],
        };
      }

      if (perfFetch.rateLimited) {
        const perfErr = parseGoogleHttpApiError(
          'performance_api',
          429,
          perfJson,
          GBP_QUOTA_USER_MESSAGE
        );
        return {
          synced: false,
          performanceSynced: false,
          performanceApiError: GBP_QUOTA_USER_MESSAGE,
          account: accountLabel,
          accountId: targetLoc?._parentAccountName || primaryAccount?.name || '',
          locations: mappedLocations,
          selectedLocationIndex: safeIndex,
          completenessScore: score,
          apiNotice: GBP_QUOTA_USER_MESSAGE,
          rateLimited: true,
          retryAfterMs: perfFetch.retryAfterMs,
          attemptsUsed: maxAttemptsUsed,
          recordedErrors: [perfErr],
        };
      }

      if (!perfFetch.ok) {
        const perfErr = parseGoogleHttpApiError(
          'performance_api',
          perfFetch.status,
          perfJson,
          `Business Profile Performance API returned HTTP ${perfFetch.status}. Enable the Business Profile Performance API in Google Cloud Console to load real 30-day Search, Maps, Direction, Website, and Call metrics.`
        );
        detectedErrors.push(perfErr);
        const formattedPerfErr = perfErr.message.includes('HTTP ')
          ? perfErr.message
          : `Business Profile Performance API (HTTP ${perfFetch.status}): ${perfErr.message}`;
        performanceApiError = formattedPerfErr;
        fetchedPerfMetrics.apiError = formattedPerfErr;
        if (!apiNotice) apiNotice = formattedPerfErr;
      } else {
        const dayMap = new Map<
          string,
          {
            searchViews: number;
            mapsViews: number;
            directionRequests: number;
            callClicks: number;
            websiteClicks: number;
          }
        >();
        for (let i = 0; i < 30; i += 1) {
          const d = new Date(startUtc.getTime() + i * 24 * 60 * 60 * 1000);
          const key = d.toISOString().slice(0, 10);
          dayMap.set(key, {
            searchViews: 0,
            mapsViews: 0,
            directionRequests: 0,
            callClicks: 0,
            websiteClicks: 0,
          });
        }

        let searchSum = 0;
        let mapsSum = 0;
        let directionSum = 0;
        let callSum = 0;
        let websiteSum = 0;

        const multiSeries: Array<any> = Array.isArray(perfJson?.multiDailyMetricTimeSeries)
          ? perfJson.multiDailyMetricTimeSeries
          : [];
        for (const group of multiSeries) {
          const seriesList: Array<any> = Array.isArray(group?.dailyMetricTimeSeries)
            ? group.dailyMetricTimeSeries
            : [];
          for (const item of seriesList) {
            const metric = String(item?.dailyMetric || '');
            const datedValues: Array<any> = Array.isArray(item?.timeSeries?.datedValues)
              ? item.timeSeries.datedValues
              : [];
            for (const dv of datedValues) {
              const val = Number(dv?.value ?? 0);
              if (Number.isNaN(val)) continue;
              const y = Number(dv?.date?.year);
              const m = Number(dv?.date?.month);
              const d = Number(dv?.date?.day);
              const dateKey =
                y && m && d
                  ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
                  : '';

              if (
                metric === 'BUSINESS_IMPRESSIONS_DESKTOP_SEARCH' ||
                metric === 'BUSINESS_IMPRESSIONS_MOBILE_SEARCH'
              ) {
                searchSum += val;
                const slot = dayMap.get(dateKey);
                if (slot) slot.searchViews += val;
              } else if (
                metric === 'BUSINESS_IMPRESSIONS_DESKTOP_MAPS' ||
                metric === 'BUSINESS_IMPRESSIONS_MOBILE_MAPS'
              ) {
                mapsSum += val;
                const slot = dayMap.get(dateKey);
                if (slot) slot.mapsViews += val;
              } else if (metric === 'BUSINESS_DIRECTION_REQUESTS') {
                directionSum += val;
                const slot = dayMap.get(dateKey);
                if (slot) slot.directionRequests += val;
              } else if (metric === 'CALL_CLICKS') {
                callSum += val;
                const slot = dayMap.get(dateKey);
                if (slot) slot.callClicks += val;
              } else if (metric === 'WEBSITE_CLICKS') {
                websiteSum += val;
                const slot = dayMap.get(dateKey);
                if (slot) slot.websiteClicks += val;
              }
            }
          }
        }

        performanceSynced = true;
        fetchedPerfMetrics = {
          dataSource: 'google_performance_api',
          syncedAt: nowIso,
          locationResource: perfLocationResource,
          apiError: null,
          dateRangeStart,
          dateRangeEnd,
          profileViews: searchSum + mapsSum,
          searchViewsTotal: searchSum,
          mapsViewsTotal: mapsSum,
          directionRequests: directionSum,
          callClicks: callSum,
          websiteClicks: websiteSum,
          dailyViewsTrend: Array.from(dayMap.entries()).map(([date, counts]) => ({
            date,
            searchViews: counts.searchViews,
            mapsViews: counts.mapsViews,
            directionRequests: counts.directionRequests,
            callClicks: counts.callClicks,
            websiteClicks: counts.websiteClicks,
          })),
        };
      }
    } catch (perfErr: any) {
      const msg = perfErr?.message || 'Network failure contacting Google Business Profile Performance API.';
      performanceApiError = msg;
      fetchedPerfMetrics.apiError = msg;
      console.warn('Business Profile Performance API fetch failed:', msg);
    }
  } else {
    performanceApiError =
      apiNotice || 'No verified Google Business storefront location found to query Performance API metrics.';
    fetchedPerfMetrics.apiError = performanceApiError;
  }

  const integrationMetadata = {
    googleAccountName: targetLoc?._parentAccountName || primaryAccount?.name || '',
    googleEmail,
    ...(oauthClientId ? { oauthClientId } : {}),
    locationsCount: mappedLocations.length,
    locations: mappedLocations,
    selectedLocationIndex: safeIndex,
    selectedLocationName: targetLoc?.title || '',
    storageMode: 'server_encrypted_aes256_gcm',
    lastOAuthExchangeAt: isInitialExchange ? nowIso : undefined,
    apiNotice,
    performanceSynced,
    performanceApiError,
  };

  let preservedScore: number | null = score;
  let nextPerfMetrics: Record<string, any> = fetchedPerfMetrics;

  if (idToken) {
    const existingRows = await queryCollection<Record<string, any>>(
      `restaurants/${restaurantId}`,
      'integrations',
      [
        { field: 'ownerUid', op: 'EQUAL', value: ownerUid },
        { field: 'provider', op: 'EQUAL', value: 'google_business' },
      ],
      idToken
    );

    const permissions = ['https://www.googleapis.com/auth/business.manage'];
    if (existingRows[0]) {
      const prevMeta = (existingRows[0].metadata || {}) as Record<string, unknown>;
      const prevErrors = Array.isArray(prevMeta.apiErrors) ? prevMeta.apiErrors : [];
      const nextErrors =
        detectedErrors.length > 0 ? [...detectedErrors, ...prevErrors].slice(0, 10) : prevErrors;

      await patchDoc(
        `restaurants/${restaurantId}/integrations/${existingRows[0].id}`,
        {
          accountIdentity: placeName,
          status: 'connected',
          permissions,
          lastSyncAt: performanceSynced ? nowIso : (existingRows[0].lastSyncAt || nowIso),
          tokenExpiresAt: expiresAt.toISOString(),
          metadata: {
            ...prevMeta,
            ...integrationMetadata,
            apiErrors: nextErrors,
            lastOAuthExchangeAt:
              integrationMetadata.lastOAuthExchangeAt ?? prevMeta.lastOAuthExchangeAt ?? nowIso,
          },
          updatedAt: nowIso,
        },
        idToken
      );
    } else {
      const intId = nextNumericId();
      await setDoc(
        `restaurants/${restaurantId}/integrations/${intId}`,
        {
          id: intId,
          restaurantId,
          ownerUid,
          provider: 'google_business',
          accountIdentity: placeName,
          status: 'connected',
          permissions,
          lastSyncAt: performanceSynced ? nowIso : null,
          tokenExpiresAt: expiresAt.toISOString(),
          metadata: {
            ...integrationMetadata,
            apiErrors: detectedErrors,
            lastOAuthExchangeAt: integrationMetadata.lastOAuthExchangeAt ?? nowIso,
          },
          updatedAt: nowIso,
        },
        idToken
      );
    }

    const gRows = await queryCollection<Record<string, any>>(
      `restaurants/${restaurantId}`,
      'googleProfiles',
      [{ field: 'ownerUid', op: 'EQUAL', value: ownerUid }],
      idToken
    );

    const existingProfile = gRows[0] || null;
    const existingPerf = (existingProfile?.performanceMetrics || {}) as Record<string, any>;
    const hasPreviousRealPerf =
      existingPerf.dataSource === 'google_performance_api' &&
      Array.isArray(existingPerf.dailyViewsTrend) &&
      existingPerf.dailyViewsTrend.length > 0;

    // Preserve the last verified real Google Performance API snapshot if the latest refresh failed
    nextPerfMetrics = performanceSynced
      ? fetchedPerfMetrics
      : hasPreviousRealPerf
        ? {
            ...existingPerf,
            apiError: performanceApiError,
          }
        : fetchedPerfMetrics;

    preservedScore =
      score !== null
        ? score
        : typeof existingProfile?.completenessScore === 'number'
          ? existingProfile.completenessScore
          : null;
    const preservedPlaceName =
      targetLoc?.title ||
      (typeof existingProfile?.placeName === 'string' && existingProfile.placeName.trim()
        ? existingProfile.placeName
        : placeName);
    const existingChecks: Array<any> = Array.isArray(existingProfile?.auditChecks)
      ? existingProfile.auditChecks
      : [];
    const preservedChecks =
      targetLoc
        ? checks
        : existingChecks.length > 0
          ? [
              ...checks.filter((c) => c.key === 'connection' || c.key === 'location'),
              ...existingChecks.filter((c) => c.key !== 'connection' && c.key !== 'location'),
            ].slice(0, 12)
          : checks;

    const existingDetails = (existingProfile?.profileDetails || null) as Record<string, any> | null;
    const nextProfileDetails = builtProfileDetails
      ? {
          ...builtProfileDetails,
          photos:
            builtProfileDetails.photos.length > 0
              ? builtProfileDetails.photos
              : Array.isArray(existingDetails?.photos)
                ? existingDetails.photos
                : [],
          menus:
            builtProfileDetails.menus.length > 0
              ? builtProfileDetails.menus
              : Array.isArray(existingDetails?.menus)
                ? existingDetails.menus
                : [],
        }
      : existingDetails;

    const profilePayload = {
      isVerifiedSource: isVerifiedSource || Boolean(existingProfile?.isVerifiedSource),
      placeName: preservedPlaceName,
      completenessScore: preservedScore,
      auditChecks: preservedChecks,
      performanceMetrics: nextPerfMetrics,
      ...(nextProfileDetails ? { profileDetails: nextProfileDetails } : {}),
      lastAuditAt: performanceSynced ? nowIso : (existingProfile?.lastAuditAt || nowIso),
    };

    if (existingProfile) {
      await patchDoc(`restaurants/${restaurantId}/googleProfiles/${existingProfile.id}`, profilePayload, idToken);
    } else {
      const gProfId = nextNumericId();
      await setDoc(
        `restaurants/${restaurantId}/googleProfiles/${gProfId}`,
        { id: gProfId, restaurantId, ownerUid, ...profilePayload },
        idToken
      );
    }
  }

  return {
    synced: isVerifiedSource,
    performanceSynced,
    performanceApiError,
    account: accountLabel,
    accountId: targetLoc?._parentAccountName || primaryAccount?.name || '',
    locations: mappedLocations,
    selectedLocationIndex: safeIndex,
    completenessScore: preservedScore,
    apiNotice,
    attemptsUsed: maxAttemptsUsed,
    performanceMetrics: performanceSynced ? nextPerfMetrics : null,
    profileDetails: builtProfileDetails,
  };
}

// Register centralized 1-hour server-side GBP sync executor & Firestore mirror hook
gbpSyncManager.setExecutor(async (ctx) => {
  const res = await syncGoogleBusinessWithToken({
    restaurantId: ctx.record.restaurant_id,
    ownerUid: ctx.record.owner_uid,
    idToken: ctx.idToken,
    restaurantName: ctx.record.restaurant_name,
    googleAccessToken: ctx.accessToken,
    googleEmail: ctx.googleEmail,
    oauthClientId: ctx.oauthClientId,
    expiresAt: ctx.tokenExpiresAt,
    locationIndex: ctx.record.location_index,
    isInitialExchange: ctx.trigger === 'oauth_connect',
    fallbackLocationResource: ctx.record.cached_performance?.locationResource || null,
  });

  return {
    success: res.synced || res.performanceSynced,
    performanceSynced: res.performanceSynced,
    rateLimited: res.rateLimited,
    tokenRejected: res.tokenRejected,
    retryAfterMs: res.retryAfterMs,
    attemptsUsed: res.attemptsUsed,
    accountId: res.accountId || res.account,
    placeName: res.account,
    completenessScore: res.completenessScore,
    performanceMetrics: res.performanceSynced ? (res.performanceMetrics as any) : null,
    errorMessage: res.performanceApiError || res.apiNotice,
    raw: res,
  };
});

// Backend-only in-memory cache of AES-256-GCM decrypted workspace Google OAuth Client credentials
// (enables background 1-hour scheduler refresh even without an active user idToken; NEVER exposed to frontend)
const workspaceGoogleOAuthClientCache = new Map<number, GoogleOAuthClientOverride>();
const gmbConnectionStatusCache = new Map<
  number,
  { result: GmbConnectionEvaluationResult; expiresAtMs: number; tokenExpiresAtMs: number | null }
>();
const GMB_STATUS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes (bypassed automatically when <10m before token expiry or ?force=true)

function clearGmbConnectionStatusCache(restaurantId: number): void {
  gmbConnectionStatusCache.delete(restaurantId);
}

async function loadWorkspaceGoogleOAuthClientConfig(
  restaurantId: number,
  idToken?: string | null
): Promise<GoogleOAuthClientOverride | null> {
  if (idToken) {
    try {
      const cfgDoc = await getDoc<Record<string, any>>(
        `restaurants/${restaurantId}/credentials/google_oauth_client_config`,
        idToken
      );
      if (cfgDoc?.encryptedPayload && cfgDoc?.iv && cfgDoc?.authTag) {
        const decrypted = decryptCredential<{
          clientId?: string;
          clientSecret?: string;
        }>(cfgDoc.encryptedPayload, cfgDoc.iv, cfgDoc.authTag);
        const clientId = sanitizeEnvCredential(decrypted?.clientId);
        const clientSecret = sanitizeEnvCredential(decrypted?.clientSecret);
        if (clientId || clientSecret) {
          const override: GoogleOAuthClientOverride = { clientId, clientSecret };
          workspaceGoogleOAuthClientCache.set(restaurantId, override);
          return override;
        }
      }
    } catch {
      // Fall back to cache / environment variables
    }
  }
  return workspaceGoogleOAuthClientCache.get(restaurantId) || null;
}

gbpSyncManager.setClientConfigResolver(async (restaurantId, idToken) =>
  loadWorkspaceGoogleOAuthClientConfig(restaurantId, idToken)
);

gbpSyncManager.setTokenRefresher(async (ctx) => {
  // Background renewal must read the current dedicated vault; a cached grant
  // may have been revoked or replaced while another instance was running.
  const restaurantId = ctx.record.restaurant_id;
  const ownerUid = ctx.record.owner_uid;
  const db = getMasterFirestore();
  const restaurantRef = db.collection('restaurants').doc(String(restaurantId));
  const credentialRef = restaurantRef.collection('credentials').doc('google_business');
  const configRef = restaurantRef.collection('credentials').doc('google_oauth_client_config');
  const [tenant, snapshot, configSnapshot] = await Promise.all([restaurantRef.get(), credentialRef.get(), configRef.get()]);
  const row = snapshot.data();
  if (!tenant.exists || tenant.data()?.ownerUid !== ownerUid || !row || row.ownerUid !== ownerUid ||
      Number(row.restaurantId) !== restaurantId || row.provider !== 'google_business') {
    throw new Error('GBP stored grant no longer belongs to the configured restaurant owner.');
  }
  const stored = decryptCredential<{ refreshToken?: string; accessToken?: string; email?: string; scope?: string; oauthClientId?: string }>(
    row.encryptedPayload, row.iv, row.authTag);
  const config = configSnapshot.data();
  let clientOverride: GoogleOAuthClientOverride | null = null;
  if (config) {
    if (config.ownerUid !== ownerUid || Number(config.restaurantId) !== restaurantId) throw new Error('GBP OAuth client configuration identity mismatch.');
    clientOverride = decryptCredential<GoogleOAuthClientOverride>(config.encryptedPayload, config.iv, config.authTag);
  }
  const cfg = getGoogleOAuthBackendConfig(null, clientOverride);
  if (!cfg.configured || !stored.refreshToken || !stored.oauthClientId || stored.oauthClientId !== cfg.clientId ||
      (ctx.oauthClientId && ctx.oauthClientId !== stored.oauthClientId) || stored.refreshToken !== ctx.refreshToken) {
    throw new Error('GBP offline grant changed or OAuth client mismatch; reload the current vault.');
  }
  const refreshed = await refreshGoogleAccessToken(stored.refreshToken, { clientOverride });
  const effectiveRefreshToken = refreshed.refreshToken || stored.refreshToken;
  const expiresAt = new Date(Date.now() + refreshed.expiresIn * 1000);
  const scope = refreshed.scope || stored.scope || ctx.scope;
  if (!String(scope).split(/\s+/).includes('https://www.googleapis.com/auth/business.manage')) throw new Error('GBP scope could not be verified.');
  const encrypted = encryptCredential({ accessToken: refreshed.accessToken, refreshToken: effectiveRefreshToken,
    email: stored.email || ctx.googleEmail, scope, oauthClientId: cfg.clientId });
  // Compare against the original snapshots to avoid resurrecting a disconnected or superseded grant.
  await db.runTransaction(async tx => {
    const [current, currentConfig, currentTenant] = await Promise.all([tx.get(credentialRef), tx.get(configRef), tx.get(restaurantRef)]);
    if (!current.exists || !current.updateTime?.isEqual(snapshot.updateTime!) ||
        currentConfig.exists !== configSnapshot.exists ||
        (currentConfig.exists && !currentConfig.updateTime?.isEqual(configSnapshot.updateTime!)) ||
        currentTenant.data()?.ownerUid !== ownerUid) throw new Error('GBP grant changed during refresh; retry with current credentials.');
    tx.update(credentialRef, { ...encrypted, tokenScope: scope, expiresAt: expiresAt.toISOString(), updatedAt: new Date().toISOString() });
  });
  clearGmbConnectionStatusCache(restaurantId);
  return { accessToken: refreshed.accessToken, refreshToken: effectiveRefreshToken, expiresAt, scope, oauthClientId: cfg.clientId };
});

gbpSyncManager.setOnStateChanged(async (record, idToken) => {
  await persistGbpSyncStateToFirestore(record, idToken);
});

function renderGoogleOAuthCallbackHtml(payload: {
  ok: boolean;
  email?: string | null;
  synced?: boolean;
  performanceSynced?: boolean;
  message: string;
}): string {
  const safeJson = JSON.stringify({
    type: 'GOOGLE_OAUTH_CALLBACK',
    ...payload,
  }).replace(/</g, '\\u003c');
  const safeTitle = payload.ok
    ? 'Google Business Profile Connected'
    : 'Google OAuth Authorization Failed';
  const safeMessage = String(payload.message || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${safeTitle}</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; padding: 32px; color: #0f172a; background: #f8fafc; }
      .card { max-width: 460px; margin: 40px auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 24px; }
      h1 { font-size: 16px; margin: 0 0 8px; }
      p { font-size: 13px; color: #475569; margin: 0; line-height: 1.5; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${safeTitle}</h1>
      <p>${safeMessage}</p>
    </div>
    <script>
      (function () {
        var msg = ${safeJson};
        try {
          if (typeof BroadcastChannel !== 'undefined') {
            var bc = new BroadcastChannel('localboost_google_oauth');
            bc.postMessage(msg);
            setTimeout(function () { try { bc.close(); } catch (e) {} }, 300);
          }
        } catch (e) {}
        try {
          localStorage.setItem(
            'localboost_google_oauth_event',
            JSON.stringify(Object.assign({}, msg, { ts: Date.now() }))
          );
        } catch (e) {}
        if (window.opener && !window.opener.closed) {
          try { window.opener.postMessage(msg, '*'); } catch (e) {}
          setTimeout(function () { window.close(); }, 350);
        } else {
          setTimeout(function () { window.location.href = '/'; }, 900);
        }
      })();
    </script>
  </body>
</html>`;
}

function resolveRequestOriginCandidate(req: express.Request): string | null {
  const bodyOrigin = typeof (req.body as any)?.origin === 'string' ? (req.body as any).origin.trim() : '';
  if (bodyOrigin.startsWith('https://')) {
    return bodyOrigin;
  }
  const queryOrigin = typeof req.query?.origin === 'string' ? req.query.origin.trim() : '';
  if (queryOrigin.startsWith('https://')) {
    return queryOrigin;
  }
  const originHeader = req.headers.origin;
  if (typeof originHeader === 'string' && originHeader.trim()) {
    return originHeader.trim();
  }
  const forwardedProto = String(req.headers['x-forwarded-proto'] || 'https')
    .split(',')[0]
    .trim();
  const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  if (forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`;
  }
  return null;
}

// Read non-secret backend Google OAuth2 configuration status & stored session validity
app.get('/api/v1/restaurants/:restaurantId/google/oauth/config', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const clientOverride = await loadWorkspaceGoogleOAuthClientConfig(restaurantId, token);
    const publicConfig = getPublicGoogleOAuthConfigStatus(
      resolveRequestOriginCandidate(req),
      clientOverride
    );
    const [credRow, intRows] = await Promise.all([
      getDoc<Record<string, any>>(`restaurants/${restaurantId}/credentials/google_business`, token).catch(() => null),
      queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'integrations',
        [
          { field: 'ownerUid', op: 'EQUAL', value: uid },
          { field: 'provider', op: 'EQUAL', value: 'google_business' },
        ],
        token
      ).catch(() => []),
    ]);

    const integration = intRows[0] || null;
    let hasStoredCredential = false;
    let hasRefreshToken = false;
    let storedAccountEmail: string | null =
      typeof integration?.metadata?.googleEmail === 'string'
        ? integration.metadata.googleEmail
        : null;
    let clientMatchesActive = false;

    if (credRow?.encryptedPayload && credRow?.iv && credRow?.authTag) {
      try {
        const decrypted = decryptCredential<{
          accessToken?: string;
          refreshToken?: string;
          email?: string;
          oauthClientId?: string;
        }>(credRow.encryptedPayload, credRow.iv, credRow.authTag);
        if (decrypted?.accessToken) {
          hasStoredCredential = true;
          hasRefreshToken = Boolean(decrypted.refreshToken);
          if (decrypted.email) storedAccountEmail = decrypted.email;
          clientMatchesActive = !isCredentialMismatchedWithActiveClient(
            decrypted.oauthClientId,
            clientOverride
          );
        }
      } catch {
        hasStoredCredential = false;
      }
    }

    res.json({
      ...publicConfig,
      hasStoredCredential,
      hasRefreshToken,
      storedAccountEmail,
      clientMatchesActive,
      needsReauthorization: !hasStoredCredential || !clientMatchesActive,
    });
  } catch (error: any) {
    console.error('Google OAuth config check error:', error);
    res.status(500).json({ error: error.message || 'Failed to inspect Google OAuth configuration' });
  }
});

// Securely store Google OAuth Client ID and Client Secret in AES-256-GCM backend vault
// (NEVER returns Client Secret; preserves existing working GMB tokens if Client ID is unchanged)
app.post('/api/v1/restaurants/:restaurantId/google/oauth/config', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const existingOverride = await loadWorkspaceGoogleOAuthClientConfig(restaurantId, token);
    const existingCfg = getGoogleOAuthBackendConfig(resolveRequestOriginCandidate(req), existingOverride);

    const nextClientId = sanitizeEnvCredential(req.body?.clientId);
    const submittedSecret = sanitizeEnvCredential(req.body?.clientSecret);
    const nextClientSecret = submittedSecret || existingCfg.clientSecret;

    if (!nextClientId) {
      return res.status(400).json({ error: 'Please enter a valid Google OAuth Client ID.' });
    }
    if (!nextClientSecret) {
      return res.status(400).json({
        error: 'Please enter the Google OAuth Client Secret (stored encrypted on the backend only).',
      });
    }

    const encrypted = encryptCredential({
      clientId: nextClientId,
      clientSecret: nextClientSecret,
    });
    const nowIso = new Date().toISOString();

    await setDoc(
      `restaurants/${restaurantId}/credentials/google_oauth_client_config`,
      {
        restaurantId,
        ownerUid: uid,
        provider: 'google_oauth_client_config',
        encryptedPayload: encrypted.encryptedPayload,
        iv: encrypted.iv,
        authTag: encrypted.authTag,
        tokenScope: 'oauth_client_config',
        expiresAt: '2099-12-31T00:00:00.000Z',
        updatedAt: nowIso,
      },
      token
    );

    const nextOverride: GoogleOAuthClientOverride = {
      clientId: nextClientId,
      clientSecret: nextClientSecret,
    };
    workspaceGoogleOAuthClientCache.set(restaurantId, nextOverride);
    clearGmbConnectionStatusCache(restaurantId);

    const publicConfig = getPublicGoogleOAuthConfigStatus(
      resolveRequestOriginCandidate(req),
      nextOverride
    );

    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: 'integration.oauth_config_saved.google_business',
      entityType: 'integration',
      entityId: restaurantId,
      metadata: {
        hasClientId: publicConfig.hasClientId,
        hasClientSecret: publicConfig.hasClientSecret,
        clientIdMasked: publicConfig.clientIdMasked,
        storageMode: 'server_encrypted_aes256_gcm',
      },
      idToken: token,
    }).catch(() => {});

    res.json({
      saved: true,
      ...publicConfig,
    });
  } catch (error: any) {
    console.error('Google OAuth config save error:', error?.message || error);
    res.status(500).json({ error: error?.message || 'Failed to save Google OAuth configuration.' });
  }
});

// Smart Google Business Profile real connection verification endpoint
// Checks: OAuth validity, access token validity, refresh token availability, automatic token refresh,
// Google Business Profile API accessibility, and connected account/location.
app.get('/api/v1/restaurants/:restaurantId/google/connection-status', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const force = String(req.query.force || '').toLowerCase() === 'true';
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const requestOrigin = resolveRequestOriginCandidate(req);
    const clientOverride = await loadWorkspaceGoogleOAuthClientConfig(restaurantId, token);
    const publicConfig = getPublicGoogleOAuthConfigStatus(requestOrigin, clientOverride);

    if (!force) {
      const cached = gmbConnectionStatusCache.get(restaurantId);
      const nowMs = Date.now();
      const tokenNeedsProactiveRefresh =
        cached?.tokenExpiresAtMs != null && cached.tokenExpiresAtMs <= nowMs + 10 * 60 * 1000;
      if (
        cached &&
        cached.expiresAtMs > nowMs &&
        cached.result.state === 'CONNECTED' &&
        !tokenNeedsProactiveRefresh
      ) {
        return res.json({
          ...cached.result,
          oauthConfig: publicConfig,
        });
      }
    }

    const [credRow, intRows, profileRows] = await Promise.all([
      getDoc<Record<string, any>>(`restaurants/${restaurantId}/credentials/google_business`, token),
      queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'integrations',
        [
          { field: 'ownerUid', op: 'EQUAL', value: uid },
          { field: 'provider', op: 'EQUAL', value: 'google_business' },
        ],
        token
      ).catch(() => []),
      queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'googleProfiles',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      ).catch(() => []),
    ]);

    const integration = intRows[0] || null;
    const gProfile = profileRows[0] || null;

    let storedSession: {
      accessToken: string;
      refreshToken?: string | null;
      email?: string | null;
      scope?: string | null;
      oauthClientId?: string | null;
      expiresAt?: string | null;
    } | null = null;
    let latestEncryptedCred: {
      encryptedPayload: string;
      iv: string;
      authTag: string;
      expiresAt: string;
      updatedAt: string;
    } | null = null;

    if (credRow?.encryptedPayload && credRow?.iv && credRow?.authTag) {
      try {
        const decrypted = decryptCredential<{
          accessToken?: string;
          refreshToken?: string;
          email?: string;
          scope?: string;
          oauthClientId?: string;
        }>(credRow.encryptedPayload, credRow.iv, credRow.authTag);
        if (decrypted?.accessToken || decrypted?.refreshToken) {
          storedSession = {
            accessToken: decrypted.accessToken || '',
            refreshToken: decrypted.refreshToken || null,
            email: decrypted.email || null,
            scope: decrypted.scope || (typeof credRow.tokenScope === 'string' ? credRow.tokenScope : null),
            oauthClientId: decrypted.oauthClientId || null,
            expiresAt: typeof credRow.expiresAt === 'string' ? credRow.expiresAt : null,
          };
          latestEncryptedCred = {
            encryptedPayload: String(credRow.encryptedPayload),
            iv: String(credRow.iv),
            authTag: String(credRow.authTag),
            expiresAt: typeof credRow.expiresAt === 'string' ? credRow.expiresAt : new Date().toISOString(),
            updatedAt: typeof credRow.updatedAt === 'string' ? credRow.updatedAt : new Date().toISOString(),
          };
        }
      } catch {
        storedSession = null;
      }
    }

    // The GBP-specific server vault is authoritative. Do not revive a deleted grant from local scheduler state.
    if (!storedSession) gbpSyncManager.clearOAuthSession(restaurantId);

    const existingLocations = Array.isArray(integration?.metadata?.locations)
      ? integration.metadata.locations
      : [];
    const selectedIdx = Number(integration?.metadata?.selectedLocationIndex ?? 0);
    const selectedLoc =
      existingLocations[selectedIdx] || existingLocations[0] || null;

    const wasNeverConnected =
      integration?.status === 'disconnected' &&
      !integration?.lastSyncAt &&
      !integration?.metadata?.lastOAuthExchangeAt &&
      (!integration?.accountIdentity || integration.accountIdentity === 'Not connected');

    const evaluation = await evaluateGmbConnectionStatus({
      clientOverride,
      storedSession,
      integrationStatus: wasNeverConnected ? null : (integration?.status || null),
      existingAccountName:
        typeof integration?.metadata?.googleAccountName === 'string'
          ? integration.metadata.googleAccountName
          : null,
      existingLocationName: typeof selectedLoc?.name === 'string' ? selectedLoc.name : null,
      existingLocationTitle:
        (typeof integration?.metadata?.selectedLocationName === 'string' &&
          integration.metadata.selectedLocationName) ||
        (typeof selectedLoc?.title === 'string' ? selectedLoc.title : null) ||
        (typeof gProfile?.placeName === 'string' ? gProfile.placeName : null),
      existingEmail:
        typeof integration?.metadata?.googleEmail === 'string'
          ? integration.metadata.googleEmail
          : null,
      onTokenRefreshed: async (refreshed) => {
        const effectiveRefreshToken = refreshed.refreshToken || storedSession?.refreshToken || null;
        const reEncrypted = encryptCredential({
          accessToken: refreshed.accessToken,
          ...(effectiveRefreshToken ? { refreshToken: effectiveRefreshToken } : {}),
          email: refreshed.email || '',
          scope: refreshed.scope,
          oauthClientId: refreshed.oauthClientId,
        });
        const nowIso = new Date().toISOString();
        latestEncryptedCred = {
          encryptedPayload: reEncrypted.encryptedPayload,
          iv: reEncrypted.iv,
          authTag: reEncrypted.authTag,
          expiresAt: refreshed.expiresAt.toISOString(),
          updatedAt: nowIso,
        };
        await setDoc(
          `restaurants/${restaurantId}/credentials/google_business`,
          {
            restaurantId,
            ownerUid: uid,
            provider: 'google_business',
            encryptedPayload: reEncrypted.encryptedPayload,
            iv: reEncrypted.iv,
            authTag: reEncrypted.authTag,
            tokenScope: refreshed.scope,
            expiresAt: refreshed.expiresAt.toISOString(),
            updatedAt: nowIso,
          },
          token
        );

        gbpSyncManager.hydrateCredentialForKeepAlive({
          restaurantId,
          ownerUid: uid,
          restaurantName: String(restaurant.name || ''),
          encryptedCredential: latestEncryptedCred,
        });

        if (integration?.id) {
          await patchDoc(
            `restaurants/${restaurantId}/integrations/${integration.id}`,
            {
              status: 'connected',
              tokenExpiresAt: refreshed.expiresAt.toISOString(),
              updatedAt: nowIso,
            },
            token
          ).catch(() => {});
        }
      },
    });

    if (evaluation.state === 'CONNECTED') {
      // Self-heal stale integration status (e.g., if stuck at 'disconnected'/'expired') and hydrate scheduler keep-alive
      const nowIso = new Date().toISOString();
      if (latestEncryptedCred) {
        gbpSyncManager.hydrateCredentialForKeepAlive({
          restaurantId,
          ownerUid: uid,
          restaurantName: String(restaurant.name || ''),
          encryptedCredential: latestEncryptedCred,
          accountId: evaluation.accountName,
        });
      }
      if (integration?.id && integration.status !== 'connected') {
        const prevMeta = (integration.metadata || {}) as Record<string, unknown>;
        await patchDoc(
          `restaurants/${restaurantId}/integrations/${integration.id}`,
          {
            status: 'connected',
            accountIdentity:
              evaluation.locationTitle ||
              evaluation.accountEmail ||
              integration.accountIdentity ||
              restaurant.name,
            permissions: ['https://www.googleapis.com/auth/business.manage'],
            ...(latestEncryptedCred?.expiresAt ? { tokenExpiresAt: latestEncryptedCred.expiresAt } : {}),
            metadata: {
              ...prevMeta,
              ...(evaluation.accountName ? { googleAccountName: evaluation.accountName } : {}),
              ...(evaluation.locationTitle ? { selectedLocationName: evaluation.locationTitle } : {}),
              ...(evaluation.accountEmail ? { googleEmail: evaluation.accountEmail } : {}),
            },
            updatedAt: nowIso,
          },
          token
        ).catch(() => {});
      }

      const parsedExp = latestEncryptedCred?.expiresAt ? Date.parse(latestEncryptedCred.expiresAt) : NaN;
      gmbConnectionStatusCache.set(restaurantId, {
        result: evaluation,
        expiresAtMs: Date.now() + GMB_STATUS_CACHE_TTL_MS,
        tokenExpiresAtMs: Number.isFinite(parsedExp) ? parsedExp : null,
      });
    } else {
      clearGmbConnectionStatusCache(restaurantId);
    }

    res.json({
      ...evaluation,
      oauthConfig: publicConfig,
      quotaTelemetry: gbpSyncManager.getQuotaAndCacheTelemetry(),
    });
  } catch (error: any) {
    console.error('Google connection-status check error:', error?.message || error);
    res.status(500).json({
      state: 'API_ERROR',
      connected: false,
      message: 'Failed to verify Google Business Profile connection status.',
      error: error?.message || 'Unexpected backend error checking GMB connection.',
      canRetry: true,
      autoRefreshed: false,
      checkedAt: new Date().toISOString(),
    });
  }
});

// Generate backend Google OAuth2 authorization URL (Authorization Code + Offline Refresh Token flow)
app.post('/api/v1/restaurants/:restaurantId/google/oauth/authorize-url', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const requestOrigin = resolveRequestOriginCandidate(req);
    const clientOverride = await loadWorkspaceGoogleOAuthClientConfig(restaurantId, token);
    const cfg = getGoogleOAuthBackendConfig(requestOrigin, clientOverride);
    if (!cfg.configured) {
      return res.status(503).json({
        error:
          'Google OAuth credentials are not configured on the backend server. Save your Google OAuth Client ID and Client Secret first.',
        code: 'OAUTH_NOT_CONFIGURED',
        redirectUri: cfg.redirectUri,
      });
    }

    const intRows = await queryCollection<Record<string, any>>(
      `restaurants/${restaurantId}`,
      'integrations',
      [
        { field: 'ownerUid', op: 'EQUAL', value: uid },
        { field: 'provider', op: 'EQUAL', value: 'google_business' },
      ],
      token
    ).catch(() => []);

    const existingEmail =
      (typeof req.body?.loginHint === 'string' && req.body.loginHint.trim()) ||
      (typeof intRows[0]?.metadata?.googleEmail === 'string' && intRows[0].metadata.googleEmail.trim()) ||
      req.user?.email ||
      null;
    const locationIndex = Number(req.body?.locationIndex ?? intRows[0]?.metadata?.selectedLocationIndex ?? 0);

    const stateRecord = await issuePbosGoogleOAuthState(createFirestoreAdminPbosAdapter(), {
      clientId: cfg.clientId,
      restaurantId,
      ownerUid: uid,
      organisationId: req.organisationId!,
      idToken: token,
      locationIndex: Number.isFinite(locationIndex) ? locationIndex : 0,
      loginHint: existingEmail,
      originCandidate: cfg.activeOrigin,
    });

    const { url, redirectUri, scopes } = buildGoogleAuthorizationUrl({
      state: stateRecord.state,
      includeVisibilityReadScopes: req.body?.includeVisibilityReadScopes === true,
      loginHint: existingEmail,
      redirectUriOverride: stateRecord.redirectUri,
      clientOverride,
    });

    res.json({
      url,
      redirectUri,
      scopes,
      loginHint: existingEmail,
    });
  } catch (error: any) {
    console.error('Google OAuth authorize-url error:', error);
    res.status(500).json({ error: error.message || 'Failed to build Google OAuth authorization URL' });
  }
});

// Backend Google OAuth2 callback route (exchanges code with backend Client ID + Client Secret)
const handleGoogleOAuthCallback = async (req: express.Request, res: express.Response) => {
  try {
    const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
    const oauthErrorDesc =
      typeof req.query.error_description === 'string' ? req.query.error_description : '';
    const stateParam = typeof req.query.state === 'string' ? req.query.state : '';
    const codeParam = typeof req.query.code === 'string' ? req.query.code : '';

    if (oauthError) {
      return res.status(400).send(
        renderGoogleOAuthCallbackHtml({
          ok: false,
          message: `Google OAuth denied (${oauthError}): ${oauthErrorDesc || 'Authorization was cancelled.'}`,
        })
      );
    }

    const pending = await consumePbosGoogleOAuthState(createFirestoreAdminPbosAdapter(), stateParam);
    if (!pending) {
      return res.status(400).send(
        renderGoogleOAuthCallbackHtml({
          ok: false,
          message: 'OAuth state is missing, invalid, or expired. Close this window and click Authorize again.',
        })
      );
    }

    if (!codeParam) return res.status(400).send(renderGoogleOAuthCallbackHtml({ ok: false, message: 'Google authorization code missing.' }));
    const verifiedActor = await adminAuth.verifyIdToken(pending.idToken, true);
    if (verifiedActor.uid !== pending.ownerUid || !await verifyRestaurantTenant(pending.restaurantId, pending.organisationId, pending.idToken)) {
      return res.status(403).send(renderGoogleOAuthCallbackHtml({ ok: false, message: 'Google authorization workspace is no longer valid.' }));
    }
    const clientOverride = await loadWorkspaceGoogleOAuthClientConfig(
      pending.restaurantId,
      pending.idToken
    );
    const cfg = getGoogleOAuthBackendConfig(pending.origin, clientOverride);
    if (cfg.clientId !== pending.clientId || cfg.redirectUri !== pending.redirectUri) {
      return res.status(409).send(renderGoogleOAuthCallbackHtml({ ok: false, message: 'Google OAuth configuration changed. Please start authorization again.' }));
    }
    if (!cfg.configured) {
      return res.status(503).send(
        renderGoogleOAuthCallbackHtml({
          ok: false,
          message: 'Backend Google OAuth credentials (Client ID / Client Secret) are not configured.',
        })
      );
    }

    const exchanged = await exchangeGoogleAuthorizationCode(codeParam, {
      redirectUriOverride: pending.redirectUri,
      clientOverride,
    });
    const tokenInfoRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(exchanged.accessToken)}`
    );
    const tokenInfo: any = await tokenInfoRes.json().catch(() => ({}));
    if (!tokenInfoRes.ok || tokenInfo.error) {
      return res.status(401).send(
        renderGoogleOAuthCallbackHtml({
          ok: false,
          message: tokenInfo?.error_description || 'Google access token validation failed after code exchange.',
        })
      );
    }

    const grantedScope = String(tokenInfo.scope || exchanged.scope || '');
    if (!grantedScope.includes('business.manage')) {
      return res.status(403).send(
        renderGoogleOAuthCallbackHtml({
          ok: false,
          message:
            'Google OAuth grant did not include https://www.googleapis.com/auth/business.manage. Please approve Google Business Profile access.',
        })
      );
    }

    const restaurant = await verifyRestaurantTenant(
      pending.restaurantId,
      pending.organisationId,
      pending.idToken
    );
    if (!restaurant) {
      return res.status(404).send(
        renderGoogleOAuthCallbackHtml({
          ok: false,
          message: 'Workspace restaurant could not be verified.',
        })
      );
    }

    const expiresAt = new Date(Date.now() + exchanged.expiresIn * 1000);
    const googleEmail = String(tokenInfo.email || pending.loginHint || '');
    const oauthClientId = cfg.clientId;

    // Preserve the previous grant only for the same verified Google account and OAuth client.
    // A missing email is not evidence of identity.
    const priorCredential = await getDoc<Record<string, any>>(
      `restaurants/${pending.restaurantId}/credentials/google_business`, pending.idToken
    );
    if (priorCredential?.encryptedPayload && priorCredential?.iv && priorCredential?.authTag) {
      const prior = decryptCredential<{ email?: string; scope?: string }>(priorCredential.encryptedPayload, priorCredential.iv, priorCredential.authTag);
      if (prior.email && (!tokenInfo.email || String(tokenInfo.email).toLowerCase() !== prior.email.toLowerCase())) {
        return res.status(409).send(renderGoogleOAuthCallbackHtml({
          ok: false, message: 'Google account does not match the existing Business Profile grant. Existing credentials were preserved.',
        }));
      }
      const previousScopes = new Set(String(prior.scope || '').split(/\s+/));
      const nextScopes = new Set(grantedScope.split(/\s+/));
      const lostReadScope = ['https://www.googleapis.com/auth/webmasters.readonly', 'https://www.googleapis.com/auth/analytics.readonly'].some(scope => previousScopes.has(scope) && !nextScopes.has(scope));
      if (lostReadScope) return res.status(409).send(renderGoogleOAuthCallbackHtml({ ok: false, message: 'Existing visibility read permissions were not granted again. Previous Google credentials were preserved. Reauthorize including Search Console and Analytics.' }));
    }
    // Preserve any existing offline refreshToken for the same OAuth Client ID if Google omits it on re-consent
    let effectiveRefreshToken = exchanged.refreshToken || null;
    if (!effectiveRefreshToken) {
      const prevCred = await getDoc<Record<string, any>>(
        `restaurants/${pending.restaurantId}/credentials/google_business`,
        pending.idToken
      ).catch(() => null);
      if (prevCred?.encryptedPayload && prevCred?.iv && prevCred?.authTag) {
        try {
          const prevDec = decryptCredential<{ refreshToken?: string; oauthClientId?: string; email?: string }>(
            prevCred.encryptedPayload,
            prevCred.iv,
            prevCred.authTag
          );
          if (prevDec?.refreshToken && prevDec.oauthClientId === oauthClientId && prevDec.email && tokenInfo.email && prevDec.email.toLowerCase() === String(tokenInfo.email).toLowerCase()) {
            effectiveRefreshToken = prevDec.refreshToken;
          }
        } catch {
          // Ignore undecryptable prior credential
        }
      }
    }

    if (!effectiveRefreshToken) return res.status(409).send(renderGoogleOAuthCallbackHtml({
      ok: false, message: 'Offline Google access was not granted. Existing credentials were preserved; authorize with offline access.',
    }));
    const encrypted = encryptCredential({
      accessToken: exchanged.accessToken,
      ...(effectiveRefreshToken ? { refreshToken: effectiveRefreshToken } : {}),
      email: googleEmail,
      scope: grantedScope,
      oauthClientId,
    });

    const nowIso = new Date().toISOString();
    await setDoc(
      `restaurants/${pending.restaurantId}/credentials/google_business`,
      {
        restaurantId: pending.restaurantId,
        ownerUid: pending.ownerUid,
        provider: 'google_business',
        encryptedPayload: encrypted.encryptedPayload,
        iv: encrypted.iv,
        authTag: encrypted.authTag,
        tokenScope: grantedScope,
        expiresAt: expiresAt.toISOString(),
        updatedAt: nowIso,
      },
      pending.idToken
    );

    // Immediately mark the google_business integration doc as 'connected' so even if onOAuthAuthorized
    // defers live sync (within 60-min window or rate-limit cooldown), status is never left stuck as 'disconnected'.
    const existingIntRows = await queryCollection<Record<string, any>>(
      `restaurants/${pending.restaurantId}`,
      'integrations',
      [
        { field: 'ownerUid', op: 'EQUAL', value: pending.ownerUid },
        { field: 'provider', op: 'EQUAL', value: 'google_business' },
      ],
      pending.idToken
    ).catch(() => []);
    if (existingIntRows[0]?.id) {
      const prevMeta = (existingIntRows[0].metadata || {}) as Record<string, unknown>;
      await patchDoc(
        `restaurants/${pending.restaurantId}/integrations/${existingIntRows[0].id}`,
        {
          status: 'connected',
          accountIdentity:
            existingIntRows[0].accountIdentity && existingIntRows[0].accountIdentity !== 'Not connected'
              ? existingIntRows[0].accountIdentity
              : googleEmail || restaurant.name,
          permissions: ['https://www.googleapis.com/auth/business.manage'],
          tokenExpiresAt: expiresAt.toISOString(),
          metadata: {
            ...prevMeta,
            googleEmail,
            oauthClientId,
            lastOAuthExchangeAt: nowIso,
          },
          updatedAt: nowIso,
        },
        pending.idToken
      ).catch(() => {});
    } else {
      const intId = nextNumericId();
      await setDoc(
        `restaurants/${pending.restaurantId}/integrations/${intId}`,
        {
          id: intId,
          restaurantId: pending.restaurantId,
          ownerUid: pending.ownerUid,
          provider: 'google_business',
          accountIdentity: googleEmail || restaurant.name,
          status: 'connected',
          permissions: ['https://www.googleapis.com/auth/business.manage'],
          lastSyncAt: null,
          tokenExpiresAt: expiresAt.toISOString(),
          metadata: {
            googleEmail,
            oauthClientId,
            lastOAuthExchangeAt: nowIso,
          },
          updatedAt: nowIso,
        },
        pending.idToken
      ).catch(() => {});
    }

    const authRes = await gbpSyncManager.onOAuthAuthorized({
      restaurantId: pending.restaurantId,
      ownerUid: pending.ownerUid,
      restaurantName: restaurant.name,
      googleAccessToken: exchanged.accessToken,
      googleRefreshToken: effectiveRefreshToken,
      googleEmail,
      oauthClientId,
      grantedScope,
      expiresAt,
      locationIndex: pending.locationIndex,
      idToken: pending.idToken,
    });

    const rawSync = (authRes.executionResult?.raw as GoogleSyncResult | undefined) || null;

    await logAudit({
      organisationId: pending.organisationId,
      restaurantId: pending.restaurantId,
      ownerUid: pending.ownerUid,
      actorUid: pending.ownerUid,
      action: 'integration.oauth_connected.google_business',
      entityType: 'integration',
      entityId: pending.restaurantId,
      metadata: {
        googleEmail,
        hasRefreshToken: Boolean(exchanged.refreshToken),
        locationsCount: rawSync?.locations?.length || 0,
        ranLiveSync: authRes.ranLiveSync,
        storageMode: 'server_encrypted_aes256_gcm',
      },
      idToken: pending.idToken,
    }).catch(() => {});

    clearGmbConnectionStatusCache(pending.restaurantId);

    return res.status(200).send(
      renderGoogleOAuthCallbackHtml({
        ok: true,
        email: googleEmail || null,
        synced: rawSync?.synced ?? authRes.syncState.has_cached_performance,
        performanceSynced: rawSync?.performanceSynced ?? false,
        message: `Connected ${googleEmail || 'Google Business account'} securely. Returning to LocalBoost...`,
      })
    );
  } catch (error: any) {
    console.error('Google OAuth callback error:', error?.message || error);
    return res.status(500).send(
      renderGoogleOAuthCallbackHtml({
        ok: false,
        message: error?.message || 'Google OAuth callback processing failed.',
      })
    );
  }
};

app.get(['/api/auth/google/callback', '/api/auth/google/callback/'], handleGoogleOAuthCallback);

// Refresh Google Business Profile access token using vaulted refresh_token + backend credentials
app.post('/api/v1/restaurants/:restaurantId/google/oauth/refresh', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const clientOverride = await loadWorkspaceGoogleOAuthClientConfig(restaurantId, token);
    const cfg = getGoogleOAuthBackendConfig(null, clientOverride);
    if (!cfg.configured) {
      return res.status(503).json({
        error: 'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be configured on the backend before refreshing tokens.',
      });
    }

    const credRow = await getDoc<Record<string, any>>(
      `restaurants/${restaurantId}/credentials/google_business`,
      token
    );
    if (!credRow?.encryptedPayload || !credRow?.iv || !credRow?.authTag) {
      return res.status(404).json({
        error: 'No stored Google Business OAuth credential found. Authorize Google Business Profile first.',
      });
    }

    const decrypted = decryptCredential<{
      accessToken?: string;
      refreshToken?: string;
      email?: string;
      scope?: string;
      oauthClientId?: string;
    }>(credRow.encryptedPayload, credRow.iv, credRow.authTag);

    if (isCredentialMismatchedWithActiveClient(decrypted?.oauthClientId, clientOverride)) {
      return res.status(409).json({
        error: 'Stored credential was created with a previous Google OAuth Client ID and cannot be refreshed. Click Authorize Google Business Profile to re-authorize.',
        code: 'OAUTH_CLIENT_MISMATCH',
      });
    }

    if (!decrypted?.refreshToken) {
      return res.status(400).json({
        error: 'No offline refresh token stored for this session. Re-authorize Google Business Profile to grant offline access.',
      });
    }

    const refreshed = await refreshGoogleAccessToken(decrypted.refreshToken, { clientOverride });
    const expiresAt = new Date(Date.now() + refreshed.expiresIn * 1000);
    const scope = refreshed.scope || decrypted.scope || String(credRow.tokenScope || 'https://www.googleapis.com/auth/business.manage');
    const googleEmail = decrypted.email || req.user?.email || '';

    const effectiveRefreshToken = refreshed.refreshToken || decrypted.refreshToken;
    const reEncrypted = encryptCredential({
      accessToken: refreshed.accessToken,
      ...(effectiveRefreshToken ? { refreshToken: effectiveRefreshToken } : {}),
      email: googleEmail,
      scope,
      oauthClientId: cfg.clientId,
    });

    const nowIso = new Date().toISOString();
    await setDoc(
      `restaurants/${restaurantId}/credentials/google_business`,
      {
        restaurantId,
        ownerUid: uid,
        provider: 'google_business',
        encryptedPayload: reEncrypted.encryptedPayload,
        iv: reEncrypted.iv,
        authTag: reEncrypted.authTag,
        tokenScope: scope,
        expiresAt: expiresAt.toISOString(),
        updatedAt: nowIso,
      },
      token
    );

    const existingRecord = gbpSyncManager.store.getByRestaurantId(restaurantId);
    if (existingRecord) {
      gbpSyncManager.store.upsert({
        ...existingRecord,
        encrypted_credential: {
          encryptedPayload: reEncrypted.encryptedPayload,
          iv: reEncrypted.iv,
          authTag: reEncrypted.authTag,
          expiresAt: expiresAt.toISOString(),
          updatedAt: nowIso,
        },
        token_expired: false,
        paused_reason: null,
        updated_at: nowIso,
      });
    }

    clearGmbConnectionStatusCache(restaurantId);

    res.json({
      refreshed: true,
      email: googleEmail || null,
      expiresAt: expiresAt.toISOString(),
      hasRefreshToken: Boolean(refreshed.refreshToken),
    });
  } catch (error: any) {
    console.error('Google OAuth refresh error:', error?.message || error);
    res.status(400).json({ error: error?.message || 'Failed to refresh Google OAuth access token' });
  }
});

// Clear obsolete Google OAuth credentials & stale session state (preserves restaurant & cached performance)
app.post('/api/v1/restaurants/:restaurantId/google/oauth/reset', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    await deleteDoc(`restaurants/${restaurantId}/credentials/google_business`, token).catch(() => {});

    const intRows = await queryCollection<Record<string, any>>(
      `restaurants/${restaurantId}`,
      'integrations',
      [
        { field: 'ownerUid', op: 'EQUAL', value: uid },
        { field: 'provider', op: 'EQUAL', value: 'google_business' },
      ],
      token
    ).catch(() => []);

    if (intRows[0]) {
      const prevMeta = (intRows[0].metadata || {}) as Record<string, any>;
      const { oauthClientId: _oldClient, apiErrors: _oldErrs, performanceApiError: _oldPerfErr, ...preservedMeta } = prevMeta;
      await patchDoc(
        `restaurants/${restaurantId}/integrations/${intRows[0].id}`,
        {
          status: 'disconnected',
          tokenExpiresAt: null,
          metadata: {
            ...preservedMeta,
            oauthResetAt: new Date().toISOString(),
          },
          updatedAt: new Date().toISOString(),
        },
        token
      ).catch(() => {});
    }

    clearGmbConnectionStatusCache(restaurantId);
    const syncState = gbpSyncManager.clearOAuthSession(restaurantId);
    const record = gbpSyncManager.store.getByRestaurantId(restaurantId);
    if (record) {
      await persistGbpSyncStateToFirestore(record, token).catch(() => {});
    }

    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: 'integration.oauth_reset.google_business',
      entityType: 'integration',
      entityId: restaurantId,
      metadata: { reason: 'credential_reset' },
      idToken: token,
    }).catch(() => {});

    res.json({
      reset: true,
      syncState,
      message: 'Obsolete Google OAuth credentials and session state cleared. Authorize again with the active backend OAuth client.',
    });
  } catch (error: any) {
    console.error('Google OAuth reset error:', error);
    res.status(500).json({ error: error.message || 'Failed to clear Google OAuth session' });
  }
});

// Legacy direct token exchange endpoint (preserved for compatibility; enforces active backend GOOGLE_CLIENT_ID)
app.post('/api/v1/restaurants/:restaurantId/google/oauth/exchange', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const headerToken = req.headers['x-google-access-token'];
    const bodyToken = req.body?.accessToken;
    const googleAccessToken =
      typeof headerToken === 'string' && headerToken.trim()
        ? headerToken.trim()
        : typeof bodyToken === 'string' && bodyToken.trim()
          ? bodyToken.trim()
          : '';

    if (!googleAccessToken) {
      return res.status(400).json({
        error: 'Google OAuth2 access token is missing for backend exchange.',
      });
    }

    const tokenInfoRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(googleAccessToken)}`
    );
    const tokenInfo: any = await tokenInfoRes.json().catch(() => ({}));

    if (!tokenInfoRes.ok || tokenInfo.error) {
      const errEntry = parseGoogleHttpApiError(
        'token_validation',
        tokenInfoRes.status,
        tokenInfo,
        tokenInfo?.error_description || 'Google OAuth2 token validation failed.'
      );
      await appendGoogleDiagnosticError({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        entry: errEntry,
        markStatus: 'error',
      }).catch(() => {});
      return res.status(401).json({
        error: errEntry.message,
      });
    }

    const grantedScope = String(tokenInfo.scope || '');
    if (!grantedScope.includes('business.manage')) {
      const errEntry: GoogleApiErrorEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toISOString(),
        stage: 'scope_check',
        httpStatus: 403,
        code: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT',
        message:
          'Google OAuth2 grant did not include the required https://www.googleapis.com/auth/business.manage permission.',
        remediation:
          'Re-authorize and check the Google Business Profile permission checkbox on the consent screen.',
      };
      await appendGoogleDiagnosticError({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        entry: errEntry,
        markStatus: 'error',
      }).catch(() => {});
      return res.status(403).json({
        error: errEntry.message,
      });
    }

    const expiresInSec = Math.max(60, Number(tokenInfo.expires_in) || 3500);
    const expiresAt = new Date(Date.now() + expiresInSec * 1000);
    const googleEmail = String(tokenInfo.email || req.user?.email || '');
    const backendCfg = getGoogleOAuthBackendConfig();
    const oauthClientId = String(
      tokenInfo.azp ||
        tokenInfo.aud ||
        backendCfg.clientId ||
        FIREBASE_APPLET_OAUTH_CLIENT_ID
    );
    const isFirebaseAppletClient = oauthClientId === FIREBASE_APPLET_OAUTH_CLIENT_ID;
    if (
      backendCfg.hasClientId &&
      oauthClientId &&
      oauthClientId !== backendCfg.clientId &&
      !isFirebaseAppletClient
    ) {
      return res.status(409).json({
        error: 'Access token belongs to a different Google OAuth Client ID than the configured backend GOOGLE_CLIENT_ID. Use the server OAuth authorization flow or Firebase Quick Connect instead.',
      });
    }

    const encrypted = encryptCredential({
      accessToken: googleAccessToken,
      email: googleEmail,
      scope: grantedScope,
      oauthClientId,
    });

    const nowIso = new Date().toISOString();
    await setDoc(
      `restaurants/${restaurantId}/credentials/google_business`,
      {
        restaurantId,
        ownerUid: uid,
        provider: 'google_business',
        encryptedPayload: encrypted.encryptedPayload,
        iv: encrypted.iv,
        authTag: encrypted.authTag,
        tokenScope: grantedScope,
        expiresAt: expiresAt.toISOString(),
        updatedAt: nowIso,
      },
      token
    );

    const locationIndex = Number(req.body?.locationIndex || 0);
    const authRes = await gbpSyncManager.onOAuthAuthorized({
      restaurantId,
      ownerUid: uid,
      restaurantName: restaurant.name,
      googleAccessToken,
      googleEmail,
      oauthClientId,
      grantedScope,
      expiresAt,
      locationIndex,
      idToken: token,
    });

    const rawSync = (authRes.executionResult?.raw as GoogleSyncResult | undefined) || null;

    if (authRes.executionResult?.tokenRejected) {
      await deleteDoc(`restaurants/${restaurantId}/credentials/google_business`, token);
      const errEntry = rawSync?.recordedErrors?.[0];
      const intRows = await queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'integrations',
        [
          { field: 'ownerUid', op: 'EQUAL', value: uid },
          { field: 'provider', op: 'EQUAL', value: 'google_business' },
        ],
        token
      );
      if (intRows[0]) {
        const prevMeta = (intRows[0].metadata || {}) as Record<string, any>;
        const prevErrors = Array.isArray(prevMeta.apiErrors) ? prevMeta.apiErrors : [];
        await patchDoc(
          `restaurants/${restaurantId}/integrations/${intRows[0].id}`,
          {
            status: 'expired',
            metadata: {
              ...prevMeta,
              ...(errEntry ? { apiErrors: [errEntry, ...prevErrors].slice(0, 10) } : {}),
            },
            updatedAt: new Date().toISOString(),
          },
          token
        );
      }
      return res.status(401).json({
        error: authRes.executionResult.errorMessage || 'Google Business OAuth2 token was rejected.',
        code: 'TOKEN_EXPIRED',
        syncState: authRes.syncState,
      });
    }

    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: 'integration.oauth_connected.google_business',
      entityType: 'integration',
      entityId: restaurantId,
      metadata: {
        googleEmail,
        oauthClientId,
        locationsCount: rawSync?.locations?.length || 0,
        ranLiveSync: authRes.ranLiveSync,
        deferredReason: authRes.deferredReason,
        storageMode: 'server_encrypted_aes256_gcm',
      },
      idToken: token,
    });

    res.json({
      connected: true,
      synced: rawSync?.synced ?? authRes.syncState.has_cached_performance,
      performanceSynced: rawSync?.performanceSynced ?? false,
      performanceApiError:
        rawSync?.performanceApiError ?? authRes.deferredReason ?? authRes.syncState.last_error,
      account: rawSync?.account || googleEmail || restaurant.name,
      email: googleEmail,
      oauthClientId,
      expiresAt: expiresAt.toISOString(),
      locations: rawSync?.locations || [],
      selectedLocationIndex: rawSync?.selectedLocationIndex ?? locationIndex,
      completenessScore: rawSync?.completenessScore ?? null,
      apiNotice: rawSync?.apiNotice ?? authRes.deferredReason,
      storageMode: 'server_encrypted_aes256_gcm',
      syncState: authRes.syncState,
    });
  } catch (error: any) {
    console.error('Google OAuth2 exchange error:', error);
    res.status(500).json({ error: error.message || 'Failed to exchange Google OAuth2 token' });
  }
});

// Read-only cached GBP synchronization status (NEVER triggers outbound Google API requests)
app.get('/api/v1/restaurants/:restaurantId/google/sync-status', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
    const [googleRows, integrationRows, syncStateRows] = await Promise.all([
      queryCollection<Record<string, any>>(`restaurants/${restaurantId}`, 'googleProfiles', ownerFilter, token).catch(() => []),
      queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'integrations',
        [
          { field: 'ownerUid', op: 'EQUAL', value: uid },
          { field: 'provider', op: 'EQUAL', value: 'google_business' },
        ],
        token
      ).catch(() => []),
      queryCollection<Record<string, any>>(`restaurants/${restaurantId}`, 'gbpSyncStates', ownerFilter, token).catch(() => []),
    ]);

    const gProfile = googleRows[0] || null;
    const gIntegration = integrationRows[0] || null;
    const syncState = gbpSyncManager.getCachedStatusForRestaurant({
      restaurantId,
      ownerUid: uid,
      restaurantName: restaurant.name,
      cachedPerformance: gProfile?.performanceMetrics || null,
      cachedPlaceName: gProfile?.placeName || null,
      cachedCompletenessScore:
        typeof gProfile?.completenessScore === 'number' ? gProfile.completenessScore : null,
      lastSyncAt: gIntegration?.lastSyncAt || gProfile?.lastAuditAt || null,
      firestoreSyncDoc: syncStateRows[0] || null,
      integrationStatus: gIntegration?.status || null,
      tokenExpiresAt: gIntegration?.tokenExpiresAt || null,
    });

    // If the background hourly scheduler fetched newer metrics while no user was active,
    // reconcile them into Firestore using this authenticated read session (zero Google API calls).
    const storedRecord = gbpSyncManager.store.getByRestaurantId(restaurantId);
    if (
      storedRecord &&
      hasValidCachedPerformance(storedRecord.cached_performance) &&
      storedRecord.cached_performance?.syncedAt &&
      storedRecord.cached_performance.syncedAt !== gProfile?.performanceMetrics?.syncedAt &&
      gProfile
    ) {
      await patchDoc(
        `restaurants/${restaurantId}/googleProfiles/${gProfile.id}`,
        {
          performanceMetrics: storedRecord.cached_performance,
          lastAuditAt: storedRecord.cached_performance.syncedAt,
        },
        token
      ).catch(() => {});
      await persistGbpSyncStateToFirestore(storedRecord, token);
    }

    res.json({
      syncState,
      quotaTelemetry: gbpSyncManager.getQuotaAndCacheTelemetry(),
      googleProfile:
        gProfile &&
        !hasValidCachedPerformance(gProfile.performanceMetrics) &&
        hasValidCachedPerformance(syncState.cached_performance)
          ? { ...gProfile, performanceMetrics: syncState.cached_performance }
          : gProfile,
      cachedOnly: true,
    });
  } catch (error: any) {
    console.error('Google Business sync-status error:', error);
    res.status(500).json({ error: error.message || 'Failed to read cached GBP sync status' });
  }
});

// Read-only Google API quota & cache telemetry (0 Google API requests consumed)
app.get('/api/v1/restaurants/:restaurantId/google/quota-status', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const syncState = gbpSyncManager.getCachedStatusForRestaurant({
      restaurantId,
      ownerUid: uid,
      restaurantName: restaurant.name,
    });
    res.json({
      checkedAt: new Date().toISOString(),
      quotaTelemetry: gbpSyncManager.getQuotaAndCacheTelemetry(),
      syncState,
      oauthConfig: getPublicGoogleOAuthConfigStatus(resolveRequestOriginCandidate(req)),
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Failed to read Google API quota telemetry' });
  }
});

// Persist active GBP storefront location selection across multiple discovered profiles
app.post('/api/v1/restaurants/:restaurantId/google/select-location', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const requestedIndexRaw = req.body?.locationIndex;
    const requestedLocationName = typeof req.body?.locationName === 'string' ? req.body.locationName.trim() : '';

    const [intRows, gProfileRows] = await Promise.all([
      queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'integrations',
        [
          { field: 'ownerUid', op: 'EQUAL', value: uid },
          { field: 'provider', op: 'EQUAL', value: 'google_business' },
        ],
        token
      ).catch(() => []),
      queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'googleProfiles',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      ).catch(() => []),
    ]);

    const integration = intRows[0] || null;
    if (!integration) {
      return res.status(404).json({ error: 'Google Business Profile integration is not connected yet.' });
    }

    const meta = (integration.metadata || {}) as Record<string, any>;
    const locations: Array<{ index?: number; name: string; title: string; accountName?: string }> =
      Array.isArray(meta.locations) ? meta.locations : [];

    let chosenLoc =
      (requestedLocationName
        ? locations.find((l) => l.name === requestedLocationName)
        : undefined) ||
      (typeof requestedIndexRaw === 'number' || (typeof requestedIndexRaw === 'string' && requestedIndexRaw !== '')
        ? locations.find((l, idx) => Number(l.index ?? idx) === Number(requestedIndexRaw)) ||
          locations[Number(requestedIndexRaw)]
        : undefined);

    if (!chosenLoc && locations.length === 0) {
      return res.status(409).json({
        error: 'No discovered Google Business locations stored yet. Complete OAuth connection first.',
      });
    }
    if (!chosenLoc) {
      return res.status(400).json({ error: 'Selected Google Business location was not found.' });
    }

    const chosenIndex = Number(chosenLoc.index ?? locations.indexOf(chosenLoc));
    const chosenAccount = String(chosenLoc.accountName || meta.googleAccountName || '');
    const nowIso = new Date().toISOString();

    await patchDoc(
      `restaurants/${restaurantId}/integrations/${integration.id}`,
      {
        accountIdentity: chosenLoc.title,
        metadata: {
          ...meta,
          selectedLocationIndex: chosenIndex,
          selectedLocationName: chosenLoc.title,
          selectedLocationResource: chosenLoc.name,
          ...(chosenAccount ? { googleAccountName: chosenAccount } : {}),
        },
        updatedAt: nowIso,
      },
      token
    );

    if (gProfileRows[0]?.id) {
      await patchDoc(
        `restaurants/${restaurantId}/googleProfiles/${gProfileRows[0].id}`,
        {
          placeName: chosenLoc.title,
        },
        token
      ).catch(() => {});
    }

    const updatedSyncState = gbpSyncManager.updateLocationSelection({
      restaurantId,
      ownerUid: uid,
      restaurantName: restaurant.name,
      locationIndex: chosenIndex,
      accountId: chosenAccount || null,
      placeName: chosenLoc.title,
    });

    clearGmbConnectionStatusCache(restaurantId);

    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: 'integration.google_business.location_selected',
      entityType: 'integration',
      entityId: restaurantId,
      metadata: {
        locationIndex: chosenIndex,
        locationName: chosenLoc.name,
        locationTitle: chosenLoc.title,
      },
      idToken: token,
    }).catch(() => {});

    res.json({
      selected: true,
      selectedLocationIndex: chosenIndex,
      locationName: chosenLoc.name,
      locationTitle: chosenLoc.title,
      accountName: chosenAccount || null,
      syncState: updatedSyncState,
    });
  } catch (error: any) {
    console.error('Google Business select-location error:', error);
    res.status(500).json({ error: error?.message || 'Failed to update selected Google Business location.' });
  }
});

// Owner-approved update to Business Hours on Google Business Profile (never auto-published)
app.post('/api/v1/restaurants/:restaurantId/google/profile/update', requireAuth, requireRole(['owner']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant || restaurant.ownerUid !== uid) return res.status(403).json({ error: 'Verified restaurant owner required.' });

    const { ownerApproved, regularHours, specialHours } = req.body || {};
    if (ownerApproved !== true) {
      return res.status(409).json({
        error: 'Explicit owner approval (ownerApproved: true) is required before updating live Google Business Profile hours.',
        code: 'OWNER_APPROVAL_REQUIRED',
      });
    }

    let validatedHours: ReturnType<typeof validateGbpHoursUpdate>;
    try {
      validatedHours = validateGbpHoursUpdate({ regularHours, specialHours });
    } catch {
      return res.status(400).json({ error: 'Invalid or incomplete business hours; provide explicit days, dates and times.' });
    }

    const [credRow, intRows, gProfileRows] = await Promise.all([
      getDoc<Record<string, any>>(`restaurants/${restaurantId}/credentials/google_business`, token).catch(() => null),
      queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'integrations',
        [
          { field: 'ownerUid', op: 'EQUAL', value: uid },
          { field: 'provider', op: 'EQUAL', value: 'google_business' },
        ],
        token
      ).catch(() => []),
      queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'googleProfiles',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      ).catch(() => []),
    ]);

    if (!credRow?.encryptedPayload || !credRow?.iv || !credRow?.authTag || credRow.ownerUid !== uid ||
        Number(credRow.restaurantId) !== restaurantId || credRow.provider !== 'google_business') {
      return res.status(401).json({ error: 'Google Business Profile OAuth2 session is required to update live profile details.' });
    }

    const decrypted = decryptCredential<{ accessToken?: string; scope?: string }>(
      credRow.encryptedPayload, credRow.iv, credRow.authTag
    );
    const accessToken = decrypted?.accessToken || '';
    if (!isUsableGbpWriteGrant({ accessToken, scope: decrypted?.scope || credRow.tokenScope, expiresAt: credRow.expiresAt })) {
      return res.status(409).json({ error: 'Current Google Business authorization is expired or unverified. Complete scheduled renewal or reconnect before writing.' });
    }

    const verifiedIntegrations = intRows.filter(row => row.ownerUid === uid &&
      Number(row.restaurantId) === restaurantId && row.provider === 'google_business');
    const integration = verifiedIntegrations.length === 1 ? verifiedIntegrations[0] : null;
    const perfLoc = selectGbpWriteLocation(integration?.metadata);
    if (!perfLoc) {
      return res.status(409).json({ error: 'Select exactly one discovered Google Business location before writing.' });
    }
    // Never use an older cached profile as the destination of an external mutation.
    const gProfile = gProfileRows.find(row => row.ownerUid === uid && Number(row.restaurantId) === restaurantId &&
      normalizeGbpWriteLocation(row.profileDetails?.locationName) === perfLoc) || null;
    const { updateMasks, patchPayload } = validatedHours;

    const updateFetch = await gbpSyncManager.rateLimiter.fetchWithBackoff({
      service: 'mybusinessbusinessinformation',
      url: `https://mybusinessbusinessinformation.googleapis.com/v1/${perfLoc}?updateMask=${encodeURIComponent(updateMasks.join(','))}`,
      init: {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(patchPayload),
      },
      dedupeKey: `patch-location:${restaurantId}:${perfLoc}:${JSON.stringify(patchPayload)}`,
      maxRetries: 1,
    });

    if (!updateFetch.ok) {
      return res.status(updateFetch.status === 401 ? 401 : updateFetch.status === 403 ? 403 : 502).json({
        error:
          `Google Business Information API rejected profile update (HTTP ${updateFetch.status}).`,
      });
    }

    const nowIso = new Date().toISOString();
    if (gProfile?.id) {
      const prevDetails = (gProfile.profileDetails || {}) as Record<string, any>;
      await patchDoc(
        `restaurants/${restaurantId}/googleProfiles/${gProfile.id}`,
        {
          profileDetails: {
            ...prevDetails,
            ...(Array.isArray(regularHours) ? { regularHours } : {}),
            ...(Array.isArray(specialHours) ? { specialHours } : {}),
            syncedAt: nowIso,
          },
          lastAuditAt: nowIso,
        },
        token
      ).catch(() => {});
    }

    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: 'integration.google_business.profile_updated',
      entityType: 'google_profile',
      entityId: restaurantId,
      metadata: {
        locationName: perfLoc,
        updateMasks,
        ownerApproved: true,
      },
      idToken: token,
    }).catch(() => {});

    res.json({
      updated: true,
      locationName: perfLoc,
      updatedFields: updateMasks,
      updatedAt: nowIso,
    });
  } catch (error: any) {
    console.error('Google Business profile update failed; provider details withheld.');
    res.status(500).json({ error: 'Failed to update Google Business Profile.' });
  }
});

// Step 2 of secure OAuth2 flow: Strictly governed by the 1-hour server-side scheduler (no manual override)
app.post('/api/v1/restaurants/:restaurantId/google/sync', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const policyDecision = gbpSyncManager.requestManualSync({
      restaurantId,
      ownerUid: uid,
      restaurantName: restaurant.name,
    });

    return res.status(policyDecision.status).json({
      synced: false,
      allowed: false,
      code: policyDecision.code,
      error: policyDecision.error,
      quotaNotice: policyDecision.syncState.quota_notice,
      syncState: policyDecision.syncState,
    });
  } catch (error: any) {
    console.error('Google Business sync policy guard error:', error);
    res.status(500).json({ error: error.message || 'Failed to evaluate Google Business sync policy' });
  }
});

const ALLOWED_GOOGLE_MAPS_HOSTS = new Set([
  'maps.app.goo.gl',
  'goo.gl',
  'maps.google.com',
  'www.google.com',
  'google.com',
]);

const CHROME_DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function isPrivateOrBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  if (/^\d+$/.test(host)) return true; // decimal IP
  if (host === '::1' || host === '::' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }
  return false;
}

function parseSafePublicHttpUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (isPrivateOrBlockedHostname(parsed.hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function fetchWithAbortTimeout(
  url: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const { timeoutMs = 8000, ...rest } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...rest, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function inspectPublicWebsiteMetadata(rawWebsiteUrl: string): Promise<{
  websiteTitle: string | null;
  websiteDescription: string | null;
  websitePhone: string | null;
}> {
  const fallback = { websiteTitle: null, websiteDescription: null, websitePhone: null };
  let currentUrl = parseSafePublicHttpUrl(rawWebsiteUrl);
  if (!currentUrl) return fallback;

  try {
    let response: Response | null = null;
    for (let hop = 0; hop < 3; hop += 1) {
      const res = await fetchWithAbortTimeout(currentUrl.toString(), {
        timeoutMs: 4000,
        redirect: 'manual',
        headers: {
          'User-Agent': CHROME_DESKTOP_UA,
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) break;
        const nextUrl = parseSafePublicHttpUrl(new URL(location, currentUrl).toString());
        if (!nextUrl) return fallback;
        currentUrl = nextUrl;
        continue;
      }
      response = res;
      break;
    }

    if (!response || !response.ok) return fallback;
    const html = (await response.text()).slice(0, 150000);

    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const websiteTitle = titleMatch?.[1] ? decodeHtmlEntities(titleMatch[1]).slice(0, 160) : null;

    const descMatchA = html.match(
      /<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]+content=["']([\s\S]*?)["']/i
    );
    const descMatchB = html.match(
      /<meta[^>]+content=["']([\s\S]*?)["'][^>]+(?:name|property)=["'](?:description|og:description)["']/i
    );
    const rawDesc = descMatchA?.[1] || descMatchB?.[1] || '';
    const websiteDescription = rawDesc ? decodeHtmlEntities(rawDesc).slice(0, 500) : null;

    const telMatch = html.match(/href=["']tel:([^"']+)["']/i);
    const websitePhone = telMatch?.[1] ? decodeHtmlEntities(telMatch[1]).slice(0, 40) : null;

    return { websiteTitle, websiteDescription, websitePhone };
  } catch {
    return fallback;
  }
}

async function fetchGoogleMapsPlaceFromUrl(rawUrl: string) {
  let inputUrl: URL;
  try {
    inputUrl = new URL(rawUrl.trim());
  } catch {
    throw new Error('Please enter a valid Google Maps link (e.g., https://maps.app.goo.gl/...).');
  }

  if (inputUrl.protocol !== 'https:' && inputUrl.protocol !== 'http:') {
    throw new Error('Only HTTP/HTTPS Google Maps URLs are supported.');
  }

  const host = inputUrl.hostname.toLowerCase();
  if (!ALLOWED_GOOGLE_MAPS_HOSTS.has(host)) {
    throw new Error('URL must be a Google Maps link (maps.app.goo.gl, goo.gl, or google.com/maps).');
  }

  const headers = {
    'User-Agent': CHROME_DESKTOP_UA,
    'Accept-Language': 'en-IN,en;q=0.9',
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  };

  // Resolve short links to full /maps/place/... URL
  const initialRes = await fetchWithAbortTimeout(inputUrl.toString(), {
    timeoutMs: 8000,
    redirect: 'follow',
    headers,
  });

  if (!initialRes.ok) {
    throw new Error(`Google Maps returned HTTP ${initialRes.status} while resolving link.`);
  }

  let resolvedUrlObj: URL;
  try {
    resolvedUrlObj = new URL(initialRes.url || inputUrl.toString());
  } catch {
    resolvedUrlObj = inputUrl;
  }

  const resolvedHost = resolvedUrlObj.hostname.toLowerCase();
  if (!ALLOWED_GOOGLE_MAPS_HOSTS.has(resolvedHost) && !resolvedHost.endsWith('.google.com')) {
    throw new Error('Short link did not resolve to a Google Maps listing.');
  }

  let html = '';
  const needsEnNormalize =
    resolvedUrlObj.searchParams.get('hl') !== 'en' || resolvedUrlObj.searchParams.get('gl') !== 'in';

  if (needsEnNormalize) {
    resolvedUrlObj.searchParams.set('hl', 'en');
    resolvedUrlObj.searchParams.set('gl', 'in');
    const enRes = await fetchWithAbortTimeout(resolvedUrlObj.toString(), {
      timeoutMs: 8000,
      redirect: 'follow',
      headers,
    });
    html = await enRes.text();
  } else {
    html = await initialRes.text();
  }

  const previewMatch = html.match(/(\/maps\/preview\/place\?[^"\\]+)/);
  if (!previewMatch?.[1]) {
    throw new Error('Could not find a Google Maps place payload at this link. Make sure the link points to a specific business pin.');
  }

  const previewPath = previewMatch[1]
    .replace(/\\u0026/g, '&')
    .replace(/\\x26/g, '&')
    .replace(/&amp;/g, '&');

  const previewRes = await fetchWithAbortTimeout(`https://www.google.com${previewPath}`, {
    timeoutMs: 8000,
    headers: {
      'User-Agent': CHROME_DESKTOP_UA,
      'Accept-Language': 'en-IN,en;q=0.9',
    },
  });

  if (!previewRes.ok) {
    throw new Error(`Google Maps place preview returned HTTP ${previewRes.status}.`);
  }

  const rawBody = await previewRes.text();
  const cleanJson = rawBody.replace(/^\)\]\}'\r?\n/, '');
  const parsed = JSON.parse(cleanJson);
  const place = parsed?.[6];
  if (!Array.isArray(place)) {
    throw new Error('Unexpected Google Maps place payload structure.');
  }

  const placeName = typeof place[11] === 'string' ? place[11].trim() : '';
  if (!placeName) {
    throw new Error('Google Maps listing name could not be extracted from this link.');
  }

  const category =
    Array.isArray(place[13]) && typeof place[13][0] === 'string' ? place[13][0].trim() : null;
  const addressLines: string[] = Array.isArray(place[2])
    ? place[2].filter((line: unknown): line is string => typeof line === 'string' && line.trim().length > 0)
    : [];
  const formattedAddress = String(place[39] || place[18] || addressLines.join(', ') || '').trim();
  const streetAddress = addressLines[0] || formattedAddress;
  const city =
    typeof place[183]?.[1]?.[3] === 'string'
      ? place[183][1][3].trim()
      : addressLines[1] || '';
  const postalCode =
    typeof place[183]?.[1]?.[4] === 'string' ? place[183][1][4].trim() : '';

  const plusCode =
    typeof place[183]?.[2]?.[2]?.[0] === 'string'
      ? place[183][2][2][0].trim()
      : typeof place[183]?.[2]?.[1]?.[0] === 'string'
        ? place[183][2][1][0].trim()
        : null;

  const coordinates =
    typeof place[9]?.[2] === 'number' && typeof place[9]?.[3] === 'number'
      ? { lat: place[9][2], lng: place[9][3] }
      : null;

  const website = typeof place[7]?.[0] === 'string' && place[7][0].trim() ? place[7][0].trim() : null;
  const mapsPhone =
    typeof place[178]?.[0]?.[0] === 'string' && place[178][0][0].trim()
      ? place[178][0][0].trim()
      : null;
  const openingStatus =
    typeof place[203]?.[4] === 'string' && place[203][4].trim() ? place[203][4].trim() : null;
  const hasRegularHours = Boolean(Array.isArray(place[34]?.[1]) && place[34][1].length > 0);
  const rating = typeof place[4]?.[7] === 'number' ? place[4][7] : null;
  const reviewCount = typeof place[4]?.[8] === 'number' ? place[4][8] : null;

  const photoBlob = JSON.stringify(place[37] ?? place[72] ?? '');
  const photoMatch = photoBlob.match(/(\d+\s+Photos?)/i);
  const photoCountText = photoMatch?.[1] || (Array.isArray(place[37]?.[0]) && place[37][0].length > 0 ? `${place[37][0].length} Photo(s)` : null);

  const placeId = typeof place[78] === 'string' ? place[78] : null;
  const featureId = typeof place[10] === 'string' ? place[10] : null;
  const kgMid = typeof place[89] === 'string' ? place[89] : null;
  const timeZone = typeof place[30] === 'string' ? place[30] : null;

  const siteMeta = website
    ? await inspectPublicWebsiteMetadata(website)
    : { websiteTitle: null, websiteDescription: null, websitePhone: null };

  let englishName: string | null = null;
  if (siteMeta.websiteTitle) {
    const firstToken = siteMeta.websiteTitle.split(/[|–—-]/)[0]?.trim() || '';
    if (firstToken && /^[A-Za-z0-9\s&'.-]+$/.test(firstToken) && firstToken.length <= 80) {
      englishName = firstToken;
    }
  }

  const completenessGaps: string[] = [];
  if (!mapsPhone) {
    completenessGaps.push(
      siteMeta.websitePhone
        ? `Phone number is missing on Google Maps (website lists ${siteMeta.websitePhone}).`
        : 'Phone number is missing on the Google Maps listing.'
    );
  }
  if (!hasRegularHours) {
    completenessGaps.push(
      openingStatus
        ? `Regular weekly opening hours are not published yet (Maps shows "${openingStatus}").`
        : 'Regular weekly opening hours are not published on Google Maps.'
    );
  }
  if (!reviewCount || reviewCount === 0) {
    completenessGaps.push('No Google reviews published yet — ready for launch review requests.');
  }
  if (!website) {
    completenessGaps.push('Website URL is not linked on Google Maps.');
  }

  return {
    sourceUrl: rawUrl.trim(),
    resolvedUrl: resolvedUrlObj.toString(),
    placeName,
    englishName,
    category,
    formattedAddress,
    streetAddress,
    city,
    postalCode,
    plusCode,
    coordinates,
    website,
    websiteTitle: siteMeta.websiteTitle,
    websiteDescription: siteMeta.websiteDescription,
    websitePhone: siteMeta.websitePhone,
    mapsPhone,
    openingStatus,
    hasRegularHours,
    rating,
    reviewCount,
    photoCountText,
    placeId,
    featureId,
    kgMid,
    timeZone,
    completenessGaps,
    fetchedAt: new Date().toISOString(),
  };
}

// Fetch live business details from a Google Maps share URL and optionally apply them to the restaurant profile
app.post('/api/v1/restaurants/:restaurantId/google/fetch-maps-url', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const { mapsUrl, applyToProfile = false } = req.body || {};
    if (!mapsUrl || typeof mapsUrl !== 'string') {
      return res.status(400).json({ error: 'Please provide a Google Maps link.' });
    }

    const place = await fetchGoogleMapsPlaceFromUrl(mapsUrl);
    const nowIso = new Date().toISOString();

    if (applyToProfile) {
      const [locs, gProfs, intRows] = await Promise.all([
        queryCollection<Record<string, any>>(
          `restaurants/${restaurantId}`,
          'locations',
          [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
          token
        ),
        queryCollection<Record<string, any>>(
          `restaurants/${restaurantId}`,
          'googleProfiles',
          [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
          token
        ),
        queryCollection<Record<string, any>>(
          `restaurants/${restaurantId}`,
          'integrations',
          [
            { field: 'ownerUid', op: 'EQUAL', value: uid },
            { field: 'provider', op: 'EQUAL', value: 'google_business' },
          ],
          token
        ),
      ]);

      const nextName =
        place.englishName && place.englishName.toLowerCase() !== place.placeName.toLowerCase()
          ? `${place.englishName} (${place.placeName})`.slice(0, 160)
          : place.placeName.slice(0, 160);

      const existingCategories = Array.isArray(restaurant.cuisineCategories)
        ? restaurant.cuisineCategories.filter((c: unknown): c is string => typeof c === 'string')
        : [];
      const mergedCategories = place.category
        ? [place.category, ...existingCategories.filter((c: string) => c.toLowerCase() !== place.category!.toLowerCase())].slice(0, 20)
        : existingCategories.slice(0, 20);

      await patchDoc(
        `restaurants/${restaurantId}`,
        {
          name: nextName,
          cuisineCategories: mergedCategories,
          website: (place.website || restaurant.website || '').slice(0, 500),
          serviceArea: (place.formattedAddress || restaurant.serviceArea || '').slice(0, 300),
          ...(place.websiteDescription
            ? {
                brandDescription: `${nextName}${place.websiteTitle ? ` — ${place.websiteTitle}` : ''}. ${place.websiteDescription}`.slice(0, 2000),
              }
            : {}),
          updatedAt: nowIso,
        },
        token
      );

      const primaryLoc = locs.find((l) => l.isPrimary) || locs[0];
      const locationCity = [place.city, place.postalCode].filter(Boolean).join(' ').trim() || restaurant.serviceArea || 'India';
      const resolvedPhone = (place.mapsPhone || place.websitePhone || primaryLoc?.phone || '').slice(0, 60);
      const locationName = `${place.englishName || place.placeName}${place.city ? ` — ${place.city}` : ''}`.slice(0, 160);

      if (primaryLoc) {
        await patchDoc(
          `restaurants/${restaurantId}/locations/${primaryLoc.id}`,
          {
            name: locationName,
            address: (place.streetAddress || place.formattedAddress || primaryLoc.address || '').slice(0, 400),
            city: locationCity.slice(0, 120),
            phone: resolvedPhone,
          },
          token
        );
      } else {
        const newLocId = nextNumericId();
        await setDoc(
          `restaurants/${restaurantId}/locations/${newLocId}`,
          {
            id: newLocId,
            restaurantId,
            ownerUid: uid,
            name: locationName,
            address: (place.streetAddress || place.formattedAddress || '').slice(0, 400),
            city: locationCity.slice(0, 120),
            phone: resolvedPhone,
            email: req.user?.email || '',
            openingHours: place.openingStatus ? { Status: place.openingStatus } : {},
            isPrimary: true,
            createdAt: nowIso,
          },
          token
        );
      }

      const displayPlaceName = `${place.placeName}${place.formattedAddress ? ` — ${place.formattedAddress}` : ''}`.slice(0, 240);
      let completenessScore = 30; // base verified Maps pin + name
      if (place.category) completenessScore += 15;
      if (place.website) completenessScore += 15;
      if (place.photoCountText) completenessScore += 10;
      if (place.mapsPhone) completenessScore += 15;
      if (place.hasRegularHours) completenessScore += 15;
      completenessScore = Math.min(100, Math.round(completenessScore));

      const auditChecks = [
        {
          key: 'connection',
          label: 'Google Business Profile Identity & Maps Pin',
          status: 'pass',
          detail: `Verified ${place.placeName}${place.placeId ? ` (Place ID: ${place.placeId})` : ''}${place.category ? ` · ${place.category}` : ''}.`,
        },
        {
          key: 'website',
          label: 'Website & Phone Number Consistency',
          status: place.website && place.mapsPhone ? 'pass' : 'warning',
          detail:
            place.website && place.mapsPhone
              ? `Website (${place.website}) and Maps phone (${place.mapsPhone}) are both published.`
              : place.website
                ? `Website ${place.website} is linked, but phone${place.websitePhone ? ` (${place.websitePhone})` : ''} is missing on Google Maps.`
                : 'Website URL is missing from the Google Maps listing.',
        },
        {
          key: 'hours',
          label: 'Opening Hours on Google Profile',
          status: place.hasRegularHours ? 'pass' : 'warning',
          detail: place.hasRegularHours
            ? 'Regular weekly opening hours are published on Google Maps.'
            : place.openingStatus
              ? `Google Maps shows "${place.openingStatus}" — regular weekly opening hours are not published yet.`
              : 'Regular weekly opening hours are not published on Google Maps.',
        },
        {
          key: 'categories',
          label: 'Primary Category & Owner Photos',
          status: place.category && place.photoCountText ? 'pass' : 'warning',
          detail: `${place.category ? `Primary category "${place.category}"` : 'Category missing'}${place.photoCountText ? ` and ${place.photoCountText} detected` : ' — add owner photos'} on Google Maps.`,
        },
      ];

      if (gProfs[0]) {
        await patchDoc(
          `restaurants/${restaurantId}/googleProfiles/${gProfs[0].id}`,
          {
            placeName: displayPlaceName,
            completenessScore,
            auditChecks,
            lastAuditAt: nowIso,
          },
          token
        );
      } else {
        const gpId = nextNumericId();
        await setDoc(
          `restaurants/${restaurantId}/googleProfiles/${gpId}`,
          {
            id: gpId,
            restaurantId,
            ownerUid: uid,
            isVerifiedSource: false,
            placeName: displayPlaceName,
            completenessScore,
            auditChecks,
            performanceMetrics: {},
            lastAuditAt: nowIso,
          },
          token
        );
      }

      const gInt = intRows[0];
      if (gInt) {
        const prevMeta = (gInt.metadata || {}) as Record<string, any>;
        await patchDoc(
          `restaurants/${restaurantId}/integrations/${gInt.id}`,
          {
            lastSyncAt: nowIso,
            metadata: {
              ...prevMeta,
              mapsShortUrl: place.sourceUrl,
              placeId: place.placeId,
              featureId: place.featureId,
              plusCode: place.plusCode,
              coordinates: place.coordinates,
              fetchedMapsPlace: place,
              paanagamMapsSynced: true,
            },
            updatedAt: nowIso,
          },
          token
        );
      } else {
        const intId = nextNumericId();
        await setDoc(
          `restaurants/${restaurantId}/integrations/${intId}`,
          {
            id: intId,
            restaurantId,
            ownerUid: uid,
            provider: 'google_business',
            accountIdentity: displayPlaceName.slice(0, 240),
            status: 'disconnected',
            permissions: [],
            lastSyncAt: nowIso,
            tokenExpiresAt: null,
            metadata: {
              mapsShortUrl: place.sourceUrl,
              placeId: place.placeId,
              featureId: place.featureId,
              plusCode: place.plusCode,
              coordinates: place.coordinates,
              fetchedMapsPlace: place,
              paanagamMapsSynced: true,
            },
            updatedAt: nowIso,
          },
          token
        );
      }

      await logAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'integration.google_maps_fetched',
        entityType: 'google_profile',
        entityId: restaurantId,
        metadata: {
          sourceUrl: place.sourceUrl,
          placeId: place.placeId,
          placeName: place.placeName,
          applied: true,
        },
        idToken: token,
      });
    }

    res.json({ place, applied: Boolean(applyToProfile) });
  } catch (error: any) {
    console.error('Google Maps link fetch error:', error);
    res.status(400).json({ error: error.message || 'Failed to fetch details from Google Maps link' });
  }
});

// Step 3: Google Business OAuth2 & API Permission Diagnostic Tool
app.get('/api/v1/restaurants/:restaurantId/google/diagnostics', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const [intRows, credRow] = await Promise.all([
      queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'integrations',
        [
          { field: 'ownerUid', op: 'EQUAL', value: uid },
          { field: 'provider', op: 'EQUAL', value: 'google_business' },
        ],
        token
      ),
      getDoc<Record<string, any>>(
        `restaurants/${restaurantId}/credentials/google_business`,
        token
      ),
    ]);

    const integration = intRows[0] || null;
    const meta = (integration?.metadata || {}) as Record<string, any>;
    const integrationStatus = String(integration?.status || 'disconnected');
    const storedErrors: GoogleApiErrorEntry[] = Array.isArray(meta.apiErrors) ? meta.apiErrors : [];
    const newErrors: GoogleApiErrorEntry[] = [];
    const liveProbes: Array<{
      id: string;
      label: string;
      endpoint: string;
      status: 'pass' | 'warning' | 'fail' | 'skipped';
      httpStatus: number | null;
      detail: string;
      errorCode?: string | null;
      remediation?: string | null;
    }> = [];

    const requiredScope = 'https://www.googleapis.com/auth/business.manage';
    let grantedScopes: string[] = [];
    let hasBusinessManage = false;

    // 1. Check Encrypted Vault Integrity
    let decryptedToken = '';
    let decryptedEmail: string | null = typeof meta.googleEmail === 'string' && meta.googleEmail ? meta.googleEmail : null;
    let oauthClientId: string | null = typeof meta.oauthClientId === 'string' && meta.oauthClientId ? meta.oauthClientId : null;
    let vaultIntegrity: 'verified' | 'missing' | 'corrupted' = 'missing';

    const publicOAuthCfg = getPublicGoogleOAuthConfigStatus();
    liveProbes.push({
      id: 'backend_oauth_config',
      label: 'Backend Google OAuth2 Environment Configuration',
      endpoint: publicOAuthCfg.redirectUri,
      status: publicOAuthCfg.configured ? 'pass' : 'fail',
      httpStatus: null,
      detail: publicOAuthCfg.configured
        ? `GOOGLE_CLIENT_ID (${publicOAuthCfg.clientIdMasked}) and GOOGLE_CLIENT_SECRET are loaded securely on the backend.`
        : `Missing backend environment variables: ${!publicOAuthCfg.hasClientId ? 'GOOGLE_CLIENT_ID' : ''}${!publicOAuthCfg.hasClientId && !publicOAuthCfg.hasClientSecret ? ' and ' : ''}${!publicOAuthCfg.hasClientSecret ? 'GOOGLE_CLIENT_SECRET' : ''}.`,
      remediation: publicOAuthCfg.configured
        ? null
        : `Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend environment variables and register ${publicOAuthCfg.redirectUri} as an Authorized redirect URI in Google Cloud Console.`,
    });

    if (credRow) {
      try {
        const decrypted = decryptCredential<{ accessToken: string; refreshToken?: string; email?: string; scope?: string; oauthClientId?: string }>(
          credRow.encryptedPayload,
          credRow.iv,
          credRow.authTag
        );
        if (decrypted?.accessToken) {
          decryptedToken = decrypted.accessToken;
          if (decrypted.email) decryptedEmail = decrypted.email;
          if (decrypted.oauthClientId) oauthClientId = decrypted.oauthClientId;
          if (decrypted.scope) {
            grantedScopes = decrypted.scope.split(/\s+/).filter(Boolean);
            hasBusinessManage = grantedScopes.includes(requiredScope);
          }
          const clientMismatch = isCredentialMismatchedWithActiveClient(decrypted.oauthClientId);
          vaultIntegrity = clientMismatch ? 'corrupted' : 'verified';
          liveProbes.push({
            id: 'vault',
            label: 'Backend Credential Vault (AES-256-GCM)',
            endpoint: `restaurants/${restaurantId}/credentials/google_business`,
            status: clientMismatch ? 'warning' : 'pass',
            httpStatus: 200,
            detail: clientMismatch
              ? 'Stored OAuth credential was minted by a previous Google Client ID and must be re-authorized.'
              : `Encrypted OAuth2 credential verified on the server (${decrypted.refreshToken ? 'offline refresh token stored' : 'access token only'}).`,
            remediation: clientMismatch
              ? 'Click Clear Stale OAuth Session and re-authorize Google Business Profile with the new backend OAuth credentials.'
              : null,
          });
        } else {
          vaultIntegrity = 'corrupted';
          liveProbes.push({
            id: 'vault',
            label: 'Backend Credential Vault (AES-256-GCM)',
            endpoint: `restaurants/${restaurantId}/credentials/google_business`,
            status: 'fail',
            httpStatus: null,
            detail: 'Vault record exists but decrypted payload has no access token.',
            errorCode: 'VAULT_EMPTY',
            remediation: 'Reconnect Google Business OAuth2 to issue a new encrypted credential.',
          });
        }
      } catch {
        vaultIntegrity = 'corrupted';
        const vaultErr: GoogleApiErrorEntry = {
          id: `${Date.now()}-vault`,
          timestamp: new Date().toISOString(),
          stage: 'vault_decrypt',
          httpStatus: null,
          code: 'VAULT_DECRYPT_FAILED',
          message: 'Stored encrypted Google Business credential failed AES-256-GCM integrity verification.',
          remediation: 'Disconnect and re-authorize Google Business OAuth2 to re-encrypt a fresh token.',
        };
        newErrors.push(vaultErr);
        liveProbes.push({
          id: 'vault',
          label: 'Backend Credential Vault (AES-256-GCM)',
          endpoint: `restaurants/${restaurantId}/credentials/google_business`,
          status: 'fail',
          httpStatus: null,
          detail: vaultErr.message,
          errorCode: vaultErr.code,
          remediation: vaultErr.remediation,
        });
      }
    } else {
      const presetEmail =
        typeof meta.presetConnectedAccount === 'string' ? meta.presetConnectedAccount : null;
      liveProbes.push({
        id: 'vault',
        label: 'Backend Credential Vault (AES-256-GCM)',
        endpoint: `restaurants/${restaurantId}/credentials/google_business`,
        status: integrationStatus === 'connected' ? 'warning' : 'skipped',
        httpStatus: null,
        detail:
          integrationStatus === 'connected'
            ? presetEmail
              ? `Preset Google Business identity linked for ${presetEmail} — awaiting live OAuth2 token exchange.`
              : 'Connected via manual place name only — no encrypted OAuth2 token stored.'
            : 'No encrypted Google OAuth2 credential is currently stored.',
        remediation:
          integrationStatus === 'connected'
            ? presetEmail
              ? `Click "Re-authorize OAuth2" (${presetEmail}) to exchange and encrypt a live Google Business API token.`
              : 'Use "Sign in & Connect Google Business" to upgrade from manual audit to live OAuth2 API sync.'
            : null,
      });
    }

    // 2. Token Expiry Computation & Warnings (warning threshold <= 15 minutes)
    const rawExpiresAt = credRow?.expiresAt || integration?.tokenExpiresAt || null;
    let remainingSeconds: number | null = null;
    let expiryStatus: 'healthy' | 'warning' | 'expired' | 'none' = 'none';
    let expiryWarningMessage: string | null = null;

    if (rawExpiresAt) {
      remainingSeconds = Math.floor((new Date(rawExpiresAt).getTime() - Date.now()) / 1000);
      if (remainingSeconds <= 0) {
        expiryStatus = 'expired';
        const agoMins = Math.max(1, Math.abs(Math.floor(remainingSeconds / 60)));
        expiryWarningMessage = `OAuth2 access token expired ~${agoMins} minute(s) ago. Re-authorize with Google to resume live API syncing.`;
      } else if (remainingSeconds <= 900) {
        expiryStatus = 'warning';
        const leftMins = Math.max(1, Math.ceil(remainingSeconds / 60));
        expiryWarningMessage = `OAuth2 access token expires in ${leftMins} minute(s) (${Math.max(1, remainingSeconds)}s). Re-authorize soon to avoid sync interruption.`;
      } else {
        expiryStatus = 'healthy';
      }
    } else if (integrationStatus === 'expired') {
      expiryStatus = 'expired';
      expiryWarningMessage = 'Your previous Google Business OAuth2 token expired. Re-authorize to restore live sync.';
    }

    // 3. Quota-Safe Diagnostics (NEVER calls live mybusinessaccountmanagement.googleapis.com
    // endpoints directly so diagnostics can never exhaust per-minute Google API quota).
    const cachedSyncState = gbpSyncManager.getCachedStatusForRestaurant({
      restaurantId,
      ownerUid: uid,
      restaurantName: restaurant.name,
      lastSyncAt: integration?.lastSyncAt || null,
      integrationStatus,
      tokenExpiresAt: rawExpiresAt,
    });

    const scopeStr = String(credRow?.tokenScope || '');
    grantedScopes = scopeStr
      ? scopeStr.split(/\s+/).filter(Boolean)
      : Array.isArray(integration?.permissions)
        ? integration.permissions
        : [];
    hasBusinessManage = grantedScopes.includes(requiredScope);

    liveProbes.push(
      {
        id: 'vault_scope',
        label: 'Encrypted OAuth2 Vault & Scope Verification (Cached)',
        endpoint: 'localboost://vault/google_business',
        status:
          vaultIntegrity === 'verified' && expiryStatus !== 'expired' && hasBusinessManage
            ? 'pass'
            : expiryStatus === 'expired'
              ? 'fail'
              : 'warning',
        httpStatus: null,
        detail:
          vaultIntegrity === 'verified' && expiryStatus !== 'expired'
            ? `AES-256-GCM vault verified for ${decryptedEmail || 'Google account'}${oauthClientId ? ` · Client: ${oauthClientId}` : ''}. Scope business.manage: ${hasBusinessManage ? 'granted' : 'missing'}.`
            : expiryStatus === 'expired'
              ? 'Stored OAuth2 token has expired. Existing performance data is preserved; reconnect on your next visit to auto-resume the 1-hour scheduler.'
              : 'No active encrypted OAuth2 credential stored yet.',
        remediation:
          expiryStatus === 'expired' || vaultIntegrity !== 'verified'
            ? 'Click Reconnect Google Business Profile to authorize with business.manage scope.'
            : null,
      },
      {
        id: 'hourly_scheduler',
        label: '1-Hour Server-Side GBP Sync Scheduler (Asia/Kolkata)',
        endpoint: 'localboost://scheduler/gbp-hourly',
        status:
          cachedSyncState.sync_status === 'synced'
            ? 'pass'
            : cachedSyncState.sync_status === 'rate_limited'
              ? 'warning'
              : cachedSyncState.sync_status === 'failed'
                ? 'fail'
                : 'warning',
        httpStatus: cachedSyncState.sync_status === 'rate_limited' ? 429 : null,
        detail:
          cachedSyncState.sync_status === 'rate_limited'
            ? `${GBP_QUOTA_USER_MESSAGE}${cachedSyncState.next_sync_ist ? ` Next permitted window: ${cachedSyncState.next_sync_ist}.` : ''}`
            : `Status: ${cachedSyncState.status_label} · Last Sync: ${cachedSyncState.last_successful_sync_ist || 'Not synced yet'} · Next Sync: ${cachedSyncState.next_sync_ist || 'Scheduled'} · Retries: ${cachedSyncState.retry_count}/${cachedSyncState.max_retries}${cachedSyncState.last_error ? ` · Error: ${cachedSyncState.last_error}` : ''}.`,
        remediation:
          cachedSyncState.sync_status === 'rate_limited'
            ? 'No action required. LocalBoost automatically paused outbound Google API calls for 60 minutes to protect quota.'
            : cachedSyncState.sync_status === 'failed'
              ? /permission|403/i.test(cachedSyncState.last_error || '')
                ? 'Google returned 403 Permission Denied. Confirm the signed-in Google account is an Owner/Manager of this Business Profile, ensure Business Information & Performance APIs are enabled in Google Cloud Console, and reconnect Google Business Profile.'
                : 'Reconnect Google Business Profile or inspect the error above. Cached performance metrics remain preserved until the next scheduled sync succeeds.'
              : null,
      },
      {
        id: 'quota_protection',
        label: 'Google Business Profile API Quota Guard',
        endpoint: 'mybusinessaccountmanagement.googleapis.com (Protected)',
        status: 'pass',
        httpStatus: null,
        detail:
          'Diagnostics read cached server state only (0 Google API requests consumed). Live calls execute exclusively via the centralized 1-hour rate-limited scheduler.',
      }
    );

    // Persist newly discovered live errors (avoiding duplicates with the latest entry's code+stage)
    let mergedErrors = [...storedErrors];
    for (const err of newErrors) {
      const alreadyLatest =
        mergedErrors[0]?.code === err.code && mergedErrors[0]?.stage === err.stage;
      if (!alreadyLatest) {
        mergedErrors = [err, ...mergedErrors];
      }
    }
    mergedErrors = mergedErrors.slice(0, 10);

    if (integration && newErrors.length > 0) {
      await patchDoc(
        `restaurants/${restaurantId}/integrations/${integration.id}`,
        {
          ...(expiryStatus === 'expired' ? { status: 'expired' } : {}),
          metadata: {
            ...meta,
            apiErrors: mergedErrors,
          },
          updatedAt: new Date().toISOString(),
        },
        token
      ).catch(() => {});
    }

    let connectionState:
      | 'connected_oauth'
      | 'manual_audit_only'
      | 'expired'
      | 'error'
      | 'disconnected' = 'disconnected';
    if (expiryStatus === 'expired') {
      connectionState = 'expired';
    } else if (integrationStatus === 'connected' && vaultIntegrity === 'verified') {
      connectionState = 'connected_oauth';
    } else if (integrationStatus === 'connected') {
      connectionState = 'manual_audit_only';
    } else if (integrationStatus === 'error') {
      connectionState = 'error';
    }

    res.json({
      checkedAt: new Date().toISOString(),
      connectionState,
      integrationStatus,
      accountIdentity: integration?.accountIdentity || 'Not connected',
      googleEmail: decryptedEmail,
      oauthClientId,
      vault: {
        present: Boolean(credRow),
        integrity: vaultIntegrity,
        storageMode: credRow ? 'server_encrypted_aes256_gcm' : 'none',
        updatedAt: credRow?.updatedAt || null,
      },
      tokenExpiry: {
        expiresAt: rawExpiresAt,
        remainingSeconds,
        status: expiryStatus,
        warningMessage: expiryWarningMessage,
      },
      scopes: {
        required: [requiredScope],
        granted: grantedScopes.length > 0 ? grantedScopes : Array.isArray(integration?.permissions) ? integration.permissions : [],
        hasBusinessManage:
          hasBusinessManage ||
          (vaultIntegrity === 'verified' &&
            String(credRow?.tokenScope || '').includes('business.manage')),
      },
      liveProbes,
      apiErrors: mergedErrors,
      quotaTelemetry: gbpSyncManager.getQuotaAndCacheTelemetry(),
    });
  } catch (error: any) {
    console.error('Google diagnostics error:', error);
    res.status(500).json({ error: error.message || 'Failed to run Google Business OAuth diagnostics' });
  }
});

// Record client-side OAuth2 connection / permission error in Firestore diagnostic history
app.post('/api/v1/restaurants/:restaurantId/google/diagnostics/report-error', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const { stage = 'oauth_consent', httpStatus = null, code = 'OAUTH_ERROR', message, remediation } = req.body || {};
    if (!message) return res.status(400).json({ error: 'Error message is required.' });

    const entry: GoogleApiErrorEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      stage: String(stage).slice(0, 60),
      httpStatus: typeof httpStatus === 'number' ? httpStatus : null,
      code: String(code).slice(0, 80),
      message: String(message).slice(0, 500),
      remediation: String(
        remediation ||
          'Approve the Google Business Profile permission prompt or use Direct Google OAuth2 in Chrome.'
      ).slice(0, 400),
    };

    await appendGoogleDiagnosticError({
      restaurantId,
      ownerUid: uid,
      idToken: token,
      entry,
    });

    res.json({ recorded: true, entry });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to record diagnostic error' });
  }
});

// Clear recorded Google Business API error log
app.delete('/api/v1/restaurants/:restaurantId/google/diagnostics/errors', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const intRows = await queryCollection<Record<string, any>>(
      `restaurants/${restaurantId}`,
      'integrations',
      [
        { field: 'ownerUid', op: 'EQUAL', value: uid },
        { field: 'provider', op: 'EQUAL', value: 'google_business' },
      ],
      token
    );

    if (intRows[0]) {
      const prevMeta = (intRows[0].metadata || {}) as Record<string, any>;
      await patchDoc(
        `restaurants/${restaurantId}/integrations/${intRows[0].id}`,
        {
          metadata: {
            ...prevMeta,
            apiErrors: [],
            apiNotice: null,
          },
          updatedAt: new Date().toISOString(),
        },
        token
      );
    }

    res.json({ cleared: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to clear diagnostic errors' });
  }
});

// =============================================================================
// POS API Integration (Encrypted Credential Vault + Live REST Sync)
// =============================================================================

const POS_PROVIDER_LABELS: Record<string, string> = {
  paanagam_readonly: 'Paanagam POS (பானகம்) - Read-Only Live Feed',
  custom_rest: 'Custom REST POS API',
  petpooja: 'Petpooja POS',
  posist: 'Posist / Restroworks',
  square: 'Square POS',
  toast: 'Toast POS',
  clover: 'Clover POS',
};

function getDefaultPaanagamPosSecret(): string {
  return getPaanagamHandshakeSecret();
}

function pickPrimaryPosIntegration(rows: Record<string, any>[]): Record<string, any> | undefined {
  if (!Array.isArray(rows) || rows.length === 0) return undefined;
  return (
    rows.find((r) => r.status === 'connected') ||
    rows.find((r) => r.status === 'error') ||
    [...rows].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))[0]
  );
}

function resolvePosEndpointUrl(
  baseUrl: string,
  pathOrUrl?: string,
  options?: { posProvider?: string; restaurantId?: number; defaultPaanagamPath?: string }
): URL {
  const cleanBase = baseUrl.trim();
  const isPaanagamBuiltIn =
    options?.posProvider === 'paanagam_readonly' &&
    (!cleanBase || cleanBase.includes('pos.paanagam.in') || cleanBase.includes('/integration/localboost/v1'));

  if (isPaanagamBuiltIn) {
    const localPort = LOCAL_EXPRESS_PORT;
    const rawPath = (pathOrUrl || '').trim();
    const mappedPath =
      !rawPath || rawPath === '/api/v1/catalog'
        ? options?.defaultPaanagamPath || '/integration/localboost/v1/menu'
        : rawPath === '/api/v1/orders/summary'
          ? '/integration/localboost/v1/sales/transactions'
          : rawPath.startsWith('/integration/localboost/v1')
            ? rawPath
            : `/integration/localboost/v1${rawPath.startsWith('/') ? rawPath : `/${rawPath}`}`;
    const localUrl = new URL(mappedPath, `http://127.0.0.1:${localPort}`);
    if (options?.restaurantId && !localUrl.searchParams.has('restaurant_id')) {
      localUrl.searchParams.set('restaurant_id', String(options.restaurantId));
    }
    return localUrl;
  }

  const baseParsed = parseSafePublicHttpUrl(cleanBase);
  if (!baseParsed) {
    throw new Error('POS API Base URL must be a valid public HTTP/HTTPS URL.');
  }
  const trimmed = (pathOrUrl || '').trim();
  if (!trimmed) return baseParsed;
  const candidate =
    trimmed.startsWith('http://') || trimmed.startsWith('https://')
      ? trimmed
      : new URL(trimmed.startsWith('/') ? trimmed : `/${trimmed}`, baseParsed).toString();
  const finalParsed = parseSafePublicHttpUrl(candidate);
  if (!finalParsed) {
    throw new Error('POS endpoint path resolved to an invalid or private network address.');
  }
  return finalParsed;
}

function buildPosAuthHeaders(
  authType: 'bearer' | 'api_key_header' | 'basic',
  headerName: string | undefined,
  secret: string,
  outletId?: string
): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'LocalBoost-POS-Connector/1.0',
  };
  const cleanHeader = (headerName || '').trim();
  if (authType === 'bearer') {
    headers[cleanHeader || 'Authorization'] = secret.startsWith('Bearer ')
      ? secret
      : `Bearer ${secret}`;
  } else if (authType === 'basic') {
    const encoded = secret.startsWith('Basic ')
      ? secret
      : `Basic ${Buffer.from(secret).toString('base64')}`;
    headers[cleanHeader || 'Authorization'] = encoded;
  } else {
    headers[cleanHeader || 'X-API-Key'] = secret;
  }
  if (outletId && outletId.trim()) {
    headers['X-POS-Outlet-Id'] = outletId.trim();
  }
  return headers;
}

function formatPosPrice(rawPrice: unknown, currency = '₹'): string {
  if (rawPrice === null || rawPrice === undefined || rawPrice === '') return '₹0';
  if (typeof rawPrice === 'object' && rawPrice !== null) {
    const obj = rawPrice as Record<string, any>;
    if (typeof obj.amount === 'number') {
      const curr = typeof obj.currency === 'string' && obj.currency === 'USD' ? '$' : currency;
      const major = obj.amount >= 100 && Number.isInteger(obj.amount) ? (obj.amount / 100).toFixed(2) : String(obj.amount);
      return `${curr}${major}`.slice(0, 40);
    }
  }
  const str = String(rawPrice).trim();
  if (!str) return '₹0';
  if (/^[₹$€£]/.test(str)) return str.slice(0, 40);
  const num = Number(str);
  if (!Number.isNaN(num)) {
    return `${currency}${num}`.slice(0, 40);
  }
  return str.slice(0, 40);
}

function extractPosCatalogItems(payload: unknown): Array<{
  externalId: string;
  name: string;
  category: string;
  price: string;
  description: string;
}> {
  const results: Array<{
    externalId: string;
    name: string;
    category: string;
    price: string;
    description: string;
  }> = [];
  const seenNames = new Set<string>();

  const pushItem = (raw: any, fallbackCategory = 'POS Catalog') => {
    if (!raw || typeof raw !== 'object') return;
    // Square CatalogItem format
    if (raw.type === 'ITEM' && raw.item_data) {
      const data = raw.item_data;
      const name = String(data.name || '').trim();
      if (!name || seenNames.has(name.toLowerCase())) return;
      seenNames.add(name.toLowerCase());
      const firstVariation = Array.isArray(data.variations) ? data.variations[0] : null;
      const priceMoney = firstVariation?.item_variation_data?.price_money;
      results.push({
        externalId: String(raw.id || `pos-${results.length + 1}`),
        name: name.slice(0, 160),
        category: String(data.category_id || fallbackCategory).slice(0, 100),
        price: formatPosPrice(priceMoney),
        description: String(data.description || '').slice(0, 1000),
      });
      return;
    }

    const name = String(
      raw.product_name ||
        raw.itemname ||
        raw.item_name ||
        raw.name ||
        raw.title ||
        raw.dishName ||
        ''
    ).trim();
    if (!name || seenNames.has(name.toLowerCase())) return;
    seenNames.add(name.toLowerCase());

    const category = String(
      raw.category_name ||
        raw.categoryName ||
        raw.category ||
        raw.groupName ||
        fallbackCategory
    ).trim() || 'POS Catalog';

    const rawPrice =
      typeof raw.selling_price_paise === 'number'
        ? Math.round(raw.selling_price_paise / 100)
        : raw.price ??
          raw.basePrice ??
          raw.sellingPrice ??
          raw.item_price ??
          raw.amount ??
          raw.variants?.[0]?.price ??
          0;

    const description = String(
      raw.description || raw.itemdescription || raw.details || ''
    ).trim();

    results.push({
      externalId: String(
        raw.product_id || raw.id || raw.itemid || raw.item_id || raw.sku || `pos-${results.length + 1}`
      ),
      name: name.slice(0, 160),
      category: category.slice(0, 100),
      price: formatPosPrice(rawPrice),
      description: description.slice(0, 1000),
    });
  };

  if (Array.isArray(payload)) {
    for (const entry of payload) pushItem(entry);
    return results.slice(0, 50);
  }

  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, any>;
    const candidates = [
      obj.records,
      obj.items,
      obj.menuItems,
      obj.menu_items,
      obj.menu,
      obj.products,
      obj.objects,
      obj.catalog,
      obj.data,
      obj.results,
    ];
    for (const list of candidates) {
      if (Array.isArray(list)) {
        for (const entry of list) pushItem(entry);
      }
    }
    if (Array.isArray(obj.categories)) {
      for (const cat of obj.categories) {
        const catName = String(cat?.name || cat?.categoryname || 'POS Catalog');
        if (Array.isArray(cat?.items)) {
          for (const entry of cat.items) pushItem(entry, catName);
        }
      }
    }
  }

  return results.slice(0, 50);
}

function extractPosOrdersCount(payload: unknown): number | null {
  if (Array.isArray(payload)) return payload.length;
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, any>;
    for (const key of ['records', 'orders', 'data', 'results', 'tickets', 'checks', 'elements']) {
      if (Array.isArray(obj[key])) return obj[key].length;
    }
    if (typeof obj.total === 'number') return obj.total;
    if (typeof obj.count === 'number') return obj.count;
  }
  return null;
}

async function executeLivePosSync(params: {
  restaurantId: number;
  uid: string;
  token: string;
  posProvider: string;
  baseUrl: string;
  menuEndpoint: string;
  ordersEndpoint: string;
  authType: 'bearer' | 'api_key_header' | 'basic';
  headerName: string;
  outletId: string;
  secretKey: string;
  importMenuToCatalog: boolean;
}) {
  const {
    restaurantId,
    uid,
    token,
    posProvider,
    baseUrl,
    menuEndpoint,
    ordersEndpoint,
    authType,
    headerName,
    outletId,
    secretKey,
    importMenuToCatalog,
  } = params;

  const targetMenuUrl = resolvePosEndpointUrl(baseUrl, menuEndpoint || undefined, {
    posProvider,
    restaurantId,
    defaultPaanagamPath: '/integration/localboost/v1/menu',
  });
  const headers = buildPosAuthHeaders(authType, headerName, secretKey, outletId);
  const safeGetMethod = assertReadOnlyPosMethod('GET');

  const startedAt = Date.now();
  const menuRes = await fetchWithAbortTimeout(targetMenuUrl.toString(), {
    timeoutMs: 8000,
    method: safeGetMethod,
    headers,
  });
  const latencyMs = Date.now() - startedAt;

  const rawText = await menuRes.text();
  let parsedMenuJson: unknown = null;
  try {
    parsedMenuJson = rawText ? JSON.parse(rawText) : {};
  } catch {
    parsedMenuJson = null;
  }

  if (!menuRes.ok) {
    const snippet =
      parsedMenuJson && typeof parsedMenuJson === 'object'
        ? JSON.stringify(parsedMenuJson).slice(0, 220)
        : rawText.slice(0, 220);
    throw new Error(
      `POS API returned HTTP ${menuRes.status}${snippet ? `: ${snippet}` : ''}`
    );
  }

  if (parsedMenuJson === null) {
    throw new Error('POS endpoint responded with non-JSON content. Expected a JSON REST API response.');
  }

  const discoveredItems = extractPosCatalogItems(parsedMenuJson);

  let ordersCount: number | null = null;
  const effectiveOrdersEndpoint =
    ordersEndpoint.trim() ||
    (posProvider === 'paanagam_readonly' ? '/integration/localboost/v1/sales/transactions' : '');
  if (effectiveOrdersEndpoint) {
    try {
      const targetOrdersUrl = resolvePosEndpointUrl(baseUrl, effectiveOrdersEndpoint, {
        posProvider,
        restaurantId,
        defaultPaanagamPath: '/integration/localboost/v1/sales/transactions',
      });
      const ordersRes = await fetchWithAbortTimeout(targetOrdersUrl.toString(), {
        timeoutMs: 6000,
        method: assertReadOnlyPosMethod('GET'),
        headers,
      });
      if (ordersRes.ok) {
        const ordersJson = await ordersRes.json().catch(() => null);
        ordersCount = extractPosOrdersCount(ordersJson);
      }
    } catch {
      ordersCount = null;
    }
  }

  let importedMenuCount = 0;
  if (importMenuToCatalog && discoveredItems.length > 0) {
    const existingMenu = await queryCollection<Record<string, any>>(
      `restaurants/${restaurantId}`,
      'menuItems',
      [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
      token
    );
    const existingNames = new Set(
      existingMenu.map((m) => String(m.name || '').trim().toLowerCase())
    );
    const nowMenuIso = new Date().toISOString();
    for (const item of discoveredItems) {
      if (existingNames.has(item.name.toLowerCase())) continue;
      existingNames.add(item.name.toLowerCase());
      const itemId = nextNumericId();
      await setDoc(
        `restaurants/${restaurantId}/menuItems/${itemId}`,
        {
          id: itemId,
          restaurantId,
          ownerUid: uid,
          name: item.name,
          tamilName: '',
          category: item.category || 'POS Catalog',
          price: item.price || '₹0',
          description: item.description || `Imported from ${POS_PROVIDER_LABELS[posProvider] || posProvider}`,
          isSignature: false,
          createdAt: nowMenuIso,
        },
        token
      );
      importedMenuCount += 1;
    }
  }

  return {
    httpStatus: menuRes.status,
    latencyMs,
    resolvedMenuUrl: targetMenuUrl.toString(),
    discoveredItems,
    discoveredMenuCount: discoveredItems.length,
    importedMenuCount,
    ordersCount,
  };
}

// Separate owner-only diagnostic; never mutates integration or sales records.
app.get('/api/v1/restaurants/:restaurantId/pos/export-health', requireAuth, requireRole(['owner']), async (req: AuthRequest, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const restaurantId = Number(req.params.restaurantId);
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, req.idToken!);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });
    const boundRestaurant = process.env.PAANAGAM_POS_EXPORT_RESTAURANT_ID?.trim();
    if (!Number.isSafeInteger(restaurantId) || restaurantId <= 0 || boundRestaurant !== String(restaurantId)) {
      return res.status(503).json({ status: 'unconfigured', error: 'POS export not configured for this restaurant.' });
    }
    const origin = process.env.PAANAGAM_POS_EXPORT_BASE_URL?.trim();
    const secret = process.env.PAANAGAM_POS_EXPORT_HMAC_SECRET?.trim();
    if (!origin || !secret) return res.status(503).json({ status: 'unconfigured' });
    const result = await probePosExport(origin, secret);
    const reachable = result.handshakeVerified && result.authoritativeExportsVerified && result.salesHttpStatus === 200 && result.inventoryHttpStatus === 200;
    return res.status(reachable ? 200 : 503).json({ status: reachable ? 'endpoints_responding' : 'unavailable', ...result, recordsReconciled: false, recordsImported: false });
  } catch {
    return res.status(503).json({ status: 'unavailable', error: 'POS export probe could not be verified.' });
  }
});

// Connect & test POS REST API with encrypted credential vaulting
app.post('/api/v1/restaurants/:restaurantId/pos/connect', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const {
      posProvider = 'custom_rest',
      baseUrl = '',
      menuEndpoint = '',
      ordersEndpoint = '',
      authType = 'bearer',
      headerName = '',
      outletId = '',
      apiKey = '',
      importMenuToCatalog = true,
    } = req.body || {};

    if (!String(baseUrl).trim()) {
      return res.status(400).json({ error: 'POS API Base URL is required.' });
    }

    const normalizedAuthType: 'bearer' | 'api_key_header' | 'basic' =
      authType === 'api_key_header' || authType === 'basic' ? authType : 'bearer';

    let secretKey = String(apiKey || '').trim();
    if (!secretKey) {
      const existingCred = await getDoc<Record<string, any>>(
        `restaurants/${restaurantId}/credentials/pos`,
        token
      ).catch(() => null);
      if (existingCred) {
        try {
          const decrypted = decryptCredential<{ apiKey?: string }>(
            existingCred.encryptedPayload,
            existingCred.iv,
            existingCred.authTag
          );
          secretKey = String(decrypted.apiKey || '').trim();
        } catch {
          secretKey = '';
        }
      }
    }

    if (!secretKey && String(posProvider) === 'paanagam_readonly') {
      secretKey = getDefaultPaanagamPosSecret();
    }

    if (!secretKey) {
      return res.status(400).json({ error: 'POS API key or bearer token is required.' });
    }

    const syncStats = await executeLivePosSync({
      restaurantId,
      uid,
      token,
      posProvider: String(posProvider),
      baseUrl: String(baseUrl).trim(),
      menuEndpoint: String(menuEndpoint || '').trim(),
      ordersEndpoint: String(ordersEndpoint || '').trim(),
      authType: normalizedAuthType,
      headerName: String(headerName || '').trim(),
      outletId: String(outletId || '').trim(),
      secretKey,
      importMenuToCatalog: Boolean(importMenuToCatalog),
    });

    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
    const encrypted = encryptCredential({
      apiKey: secretKey,
      posProvider: String(posProvider),
      baseUrl: String(baseUrl).trim(),
      authType: normalizedAuthType,
      headerName: String(headerName || '').trim(),
    });

    await setDoc(
      `restaurants/${restaurantId}/credentials/pos`,
      {
        restaurantId,
        ownerUid: uid,
        provider: 'pos',
        encryptedPayload: encrypted.encryptedPayload,
        iv: encrypted.iv,
        authTag: encrypted.authTag,
        tokenScope: `pos:${String(posProvider)}`,
        expiresAt,
        updatedAt: nowIso,
      },
      token
    );

    const providerLabel = POS_PROVIDER_LABELS[String(posProvider)] || 'REST POS API';
    const keyHint = secretKey.length > 4 ? `••••${secretKey.slice(-4)}` : '••••';
    const accountIdentity = outletId
      ? `${providerLabel} (Outlet: ${String(outletId).trim()})`
      : `${providerLabel} (${new URL(String(baseUrl).trim()).hostname})`;

    const intRows = await queryCollection<Record<string, any>>(
      `restaurants/${restaurantId}`,
      'integrations',
      [
        { field: 'ownerUid', op: 'EQUAL', value: uid },
        { field: 'provider', op: 'EQUAL', value: 'pos' },
      ],
      token
    );

    const posMeta = {
      posProvider: String(posProvider),
      posProviderLabel: providerLabel,
      baseUrl: String(baseUrl).trim(),
      menuEndpoint: String(menuEndpoint || '').trim(),
      ordersEndpoint: String(ordersEndpoint || '').trim(),
      salesEndpoint: String(req.body?.salesEndpoint || '').trim(),
      authType: normalizedAuthType,
      headerName: String(headerName || '').trim() || (normalizedAuthType === 'api_key_header' ? 'X-API-Key' : 'Authorization'),
      outletId: String(outletId || '').trim(),
      keyHint,
      storageMode: 'server_encrypted_aes256_gcm',
      readOnlyMode: true,
      autoSyncEnabled: true,
      lastTransmissionAt: nowIso,
      lastHttpStatus: syncStats.httpStatus,
      lastLatencyMs: syncStats.latencyMs,
      discoveredMenuCount: syncStats.discoveredMenuCount,
      importedMenuCount: syncStats.importedMenuCount,
      ordersCount: syncStats.ordersCount,
      duplicatesSkippedTotal: Math.max(0, syncStats.discoveredMenuCount - syncStats.importedMenuCount),
      syncedMenuPreview: syncStats.discoveredItems.slice(0, 25),
      lastErrorAt: null,
      lastErrorMessage: null,
    };

    const primaryPosRow = pickPrimaryPosIntegration(intRows);
    let savedIntegration: Record<string, any>;
    if (primaryPosRow) {
      savedIntegration = await patchDoc(
        `restaurants/${restaurantId}/integrations/${primaryPosRow.id}`,
        {
          accountIdentity: accountIdentity.slice(0, 240),
          status: 'connected',
          permissions: ['pos.catalog.read', 'pos.orders.read', 'pos.sales.read_only'],
          lastSyncAt: nowIso,
          tokenExpiresAt: expiresAt,
          metadata: posMeta,
          updatedAt: nowIso,
        },
        token
      );
      // Clean up any duplicate POS integration documents so Dashboard & POS Console never diverge
      for (const extra of intRows) {
        if (extra.id !== primaryPosRow.id) {
          await deleteDoc(`restaurants/${restaurantId}/integrations/${extra.id}`, token).catch(() => {});
        }
      }
    } else {
      const intId = nextNumericId();
      savedIntegration = await setDoc(
        `restaurants/${restaurantId}/integrations/${intId}`,
        {
          id: intId,
          restaurantId,
          ownerUid: uid,
          provider: 'pos',
          accountIdentity: accountIdentity.slice(0, 240),
          status: 'connected',
          permissions: ['pos.catalog.read', 'pos.orders.read', 'pos.sales.read_only'],
          lastSyncAt: nowIso,
          tokenExpiresAt: expiresAt,
          metadata: posMeta,
          updatedAt: nowIso,
        },
        token
      );
    }

    const syncLogId = nextNumericId();
    await setDoc(
      `restaurants/${restaurantId}/posSyncLogs/${syncLogId}`,
      {
        id: syncLogId,
        restaurantId,
        ownerUid: uid,
        provider: providerLabel,
        mode: 'read_only_api',
        status: 'success',
        httpStatus: syncStats.httpStatus,
        latencyMs: syncStats.latencyMs,
        recordsFetched: syncStats.discoveredMenuCount,
        recordsImported: syncStats.importedMenuCount,
        duplicatesSkipped: Math.max(0, syncStats.discoveredMenuCount - syncStats.importedMenuCount),
        errorMessage: null,
        createdAt: nowIso,
      },
      token
    );

    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: 'integration.connected.pos',
      entityType: 'integration',
      entityId: savedIntegration.id,
      metadata: {
        posProvider: String(posProvider),
        readOnlyMode: true,
        httpStatus: syncStats.httpStatus,
        discoveredMenuCount: syncStats.discoveredMenuCount,
        importedMenuCount: syncStats.importedMenuCount,
      },
      idToken: token,
    });

    res.json({
      connected: true,
      integration: savedIntegration,
      sync: syncStats,
    });
  } catch (error: any) {
    console.error('POS API connect error:', error);
    res.status(400).json({ error: error.message || 'Failed to connect POS API' });
  }
});

// Sync POS Catalog & Orders using vaulted backend credential
app.post('/api/v1/restaurants/:restaurantId/pos/sync', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const [credRow, intRows] = await Promise.all([
      getDoc<Record<string, any>>(`restaurants/${restaurantId}/credentials/pos`, token).catch(() => null),
      queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'integrations',
        [
          { field: 'ownerUid', op: 'EQUAL', value: uid },
          { field: 'provider', op: 'EQUAL', value: 'pos' },
        ],
        token
      ),
    ]);

    const integration = pickPrimaryPosIntegration(intRows);
    if (!integration) {
      return res.status(401).json({ error: 'POS API is not connected yet. Configure your POS API key first.' });
    }

    const meta = (integration.metadata || {}) as Record<string, any>;
    let decrypted: {
      apiKey?: string;
      posProvider?: string;
      baseUrl?: string;
      authType?: 'bearer' | 'api_key_header' | 'basic';
      headerName?: string;
    } | null = null;

    if (credRow) {
      try {
        decrypted = decryptCredential(credRow.encryptedPayload, credRow.iv, credRow.authTag);
      } catch {
        decrypted = null;
      }
    }

    const resolvedProvider = String(
      meta.posProvider ||
        decrypted?.posProvider ||
        (String(integration.accountIdentity || '').toLowerCase().includes('paanagam')
          ? 'paanagam_readonly'
          : 'custom_rest')
    );
    const resolvedSecretKey =
      String(decrypted?.apiKey || '').trim() ||
      (resolvedProvider === 'paanagam_readonly' ? getDefaultPaanagamPosSecret() : '');

    if (!resolvedSecretKey) {
      return res.status(401).json({ error: 'Stored POS API credential could not be decrypted. Reconnect your POS.' });
    }

    const importMenuToCatalog = req.body?.importMenuToCatalog !== false;

    const syncStats = await executeLivePosSync({
      restaurantId,
      uid,
      token,
      posProvider: resolvedProvider,
      baseUrl: String(meta.baseUrl || decrypted?.baseUrl || 'https://pos.paanagam.in'),
      menuEndpoint: String(meta.menuEndpoint || ''),
      ordersEndpoint: String(meta.ordersEndpoint || ''),
      authType: (meta.authType || decrypted?.authType || 'bearer') as 'bearer' | 'api_key_header' | 'basic',
      headerName: String(meta.headerName || decrypted?.headerName || ''),
      outletId: String(meta.outletId || ''),
      secretKey: resolvedSecretKey,
      importMenuToCatalog,
    });

    const nowIso = new Date().toISOString();
    const duplicatesSkippedThisRun = Math.max(
      0,
      syncStats.discoveredMenuCount - syncStats.importedMenuCount
    );
    const updatedIntegration = await patchDoc(
      `restaurants/${restaurantId}/integrations/${integration.id}`,
      {
        status: 'connected',
        lastSyncAt: nowIso,
        metadata: {
          ...meta,
          readOnlyMode: true,
          lastTransmissionAt: nowIso,
          lastHttpStatus: syncStats.httpStatus,
          lastLatencyMs: syncStats.latencyMs,
          discoveredMenuCount: syncStats.discoveredMenuCount,
          importedMenuCount: syncStats.importedMenuCount,
          ordersCount: syncStats.ordersCount,
          duplicatesSkippedTotal:
            Number(meta.duplicatesSkippedTotal || 0) + duplicatesSkippedThisRun,
          syncedMenuPreview: syncStats.discoveredItems.slice(0, 25),
          lastErrorAt: null,
          lastErrorMessage: null,
        },
        updatedAt: nowIso,
      },
      token
    );

    const syncLogId = nextNumericId();
    await setDoc(
      `restaurants/${restaurantId}/posSyncLogs/${syncLogId}`,
      {
        id: syncLogId,
        restaurantId,
        ownerUid: uid,
        provider: String(meta.posProviderLabel || meta.posProvider || 'POS API').slice(0, 80),
        mode: 'read_only_api',
        status: 'success',
        httpStatus: syncStats.httpStatus,
        latencyMs: syncStats.latencyMs,
        recordsFetched: syncStats.discoveredMenuCount,
        recordsImported: syncStats.importedMenuCount,
        duplicatesSkipped: duplicatesSkippedThisRun,
        errorMessage: null,
        createdAt: nowIso,
      },
      token
    );

    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: 'integration.synced.pos',
      entityType: 'integration',
      entityId: integration.id,
      metadata: {
        readOnlyMode: true,
        httpStatus: syncStats.httpStatus,
        discoveredMenuCount: syncStats.discoveredMenuCount,
        importedMenuCount: syncStats.importedMenuCount,
      },
      idToken: token,
    });

    res.json({
      synced: true,
      integration: updatedIntegration,
      sync: syncStats,
    });
  } catch (error: any) {
    console.error('POS API sync error:', error);
    res.status(400).json({ error: error.message || 'POS API sync failed' });
  }
});

// Disconnect POS API and revoke backend credential
app.post('/api/v1/restaurants/:restaurantId/pos/disconnect', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    await deleteDoc(`restaurants/${restaurantId}/credentials/pos`, token).catch(() => {});

    const intRows = await queryCollection<Record<string, any>>(
      `restaurants/${restaurantId}`,
      'integrations',
      [
        { field: 'ownerUid', op: 'EQUAL', value: uid },
        { field: 'provider', op: 'EQUAL', value: 'pos' },
      ],
      token
    );

    for (const row of intRows) {
      await patchDoc(
        `restaurants/${restaurantId}/integrations/${row.id}`,
        {
          status: 'disconnected',
          permissions: [],
          tokenExpiresAt: null,
          metadata: {},
          updatedAt: new Date().toISOString(),
        },
        token
      );
    }

    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: 'integration.disconnected.pos',
      entityType: 'integration',
      entityId: restaurantId,
      idToken: token,
    });

    res.json({ disconnected: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to disconnect POS API' });
  }
});

// Local SEO Keywords
app.post('/api/v1/restaurants/:restaurantId/keywords', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const {
      term,
      tamilTerm = '',
      groupName = 'Cuisine & Dish',
      intent = 'local_discovery',
      language = 'en',
      opportunityScore = 75,
      recommendation = '',
    } = req.body;
    if (!term) return res.status(400).json({ error: 'Keyword term is required.' });

    const kwId = nextNumericId();
    const created = await setDoc(
      `restaurants/${restaurantId}/keywords/${kwId}`,
      {
        id: kwId,
        restaurantId,
        ownerUid: uid,
        term: String(term),
        tamilTerm: String(tamilTerm || ''),
        groupName: String(groupName),
        intent: String(intent),
        language: String(language),
        opportunityScore: Math.round(Number(opportunityScore) || 75),
        competitorRank: 'Research',
        recommendation: String(recommendation || ''),
        createdAt: new Date().toISOString(),
      },
      token
    );
    res.status(201).json(created);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to add keyword' });
  }
});

app.post('/api/v1/ai/seo-keywords', requireAuth, aiRateLimiter, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.body.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const generated = await generateLocalSeoKeywords({
      restaurantId,
      ownerUid: uid,
      idToken: token,
      restaurantName: restaurant.name,
      cuisines: restaurant.cuisineCategories || [],
      serviceArea: restaurant.serviceArea || 'Chennai',
      focusTopic: req.body.focusTopic || 'Weekend dining & signature dishes',
    });

    const now = new Date().toISOString();
    const inserted = await Promise.all(
      generated.map((kw: any) => {
        const kwId = nextNumericId();
        return setDoc(
          `restaurants/${restaurantId}/keywords/${kwId}`,
          {
            id: kwId,
            restaurantId,
            ownerUid: uid,
            term: String(kw.term),
            tamilTerm: String(kw.tamilTerm || ''),
            groupName: String(kw.groupName || 'AI Suggested'),
            intent: String(kw.intent || 'local_discovery'),
            language: kw.language === 'ta' ? 'ta' : 'en',
            opportunityScore: Math.round(Number(kw.opportunityScore) || 75),
            competitorRank: 'Research',
            recommendation: String(kw.recommendation || ''),
            createdAt: now,
          },
          token
        );
      })
    );
    res.json(inserted);
  } catch (error: any) {
    handleAiRouteError(res, error, 'AI SEO keyword generation failed');
  }
});

// Reviews & Approval-Gated Replies
app.post('/api/v1/restaurants/:restaurantId/reviews', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const { authorName, rating, comment, source = 'Google Business' } = req.body;
    if (!authorName || !comment) {
      return res.status(400).json({ error: 'Author and comment are required.' });
    }
    const numRating = Math.min(5, Math.max(1, Math.round(Number(rating) || 5)));

    const revId = nextNumericId();
    const created = await setDoc(
      `restaurants/${restaurantId}/reviews/${revId}`,
      {
        id: revId,
        restaurantId,
        ownerUid: uid,
        authorName: String(authorName),
        rating: numRating,
        source: String(source),
        comment: String(comment),
        reviewDate: new Date().toISOString().slice(0, 10),
        sentiment: numRating >= 4 ? 'positive' : numRating === 3 ? 'neutral' : 'negative',
        topics: [],
        complaintFlag: numRating <= 2,
        replyDraft: '',
        replyStatus: 'none',
        approvedByUid: null,
        approvedAt: null,
        publishedAt: null,
        createdAt: new Date().toISOString(),
      },
      token
    );
    res.status(201).json(created);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to log review' });
  }
});

app.post('/api/v1/ai/review-reply', requireAuth, aiRateLimiter, async (req: AuthRequest, res) => {
  try {
    const { restaurantId, reviewId, language = 'English' } = req.body;
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(Number(restaurantId), req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const rev = await getDoc<Record<string, any>>(
      `restaurants/${restaurant.id}/reviews/${Number(reviewId)}`,
      token
    );
    if (!rev) return res.status(404).json({ error: 'Review not found.' });

    const result = await generateReviewReplyDraft({
      restaurantId: restaurant.id,
      ownerUid: uid,
      idToken: token,
      restaurantName: restaurant.name,
      brandVoice: restaurant.brandVoice || 'Warm & inviting',
      authorName: rev.authorName,
      rating: rev.rating,
      comment: rev.comment,
      language,
    });

    const updated = await patchDoc(
      `restaurants/${restaurant.id}/reviews/${rev.id}`,
      {
        replyDraft: result.replyDraft,
        replyStatus: 'draft',
        sentiment: result.sentiment || rev.sentiment,
        topics: Array.isArray(result.topics) ? result.topics : rev.topics || [],
        complaintFlag: Boolean(result.complaintFlag),
        approvedByUid: null,
        approvedAt: null,
      },
      token
    );

    res.json(updated);
  } catch (error: any) {
    handleAiRouteError(res, error, 'Failed to draft review reply');
  }
});

app.post('/api/v1/reviews/:reviewId/reply', requireAuth, async (req: AuthRequest, res) => {
  try {
    const reviewId = Number(req.params.reviewId);
    const { restaurantId, replyDraft, action } = req.body;
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(Number(restaurantId), req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const rev = await getDoc<Record<string, any>>(
      `restaurants/${restaurant.id}/reviews/${reviewId}`,
      token
    );
    if (!rev) return res.status(404).json({ error: 'Review not found.' });

    if (action === 'approve' || action === 'publish') {
      if (req.memberRole === 'operator') {
        return res.status(403).json({ error: 'Operators cannot approve or publish review replies.' });
      }
    }

    if (action === 'publish') {
      if (rev.replyStatus !== 'approved') {
        return res.status(409).json({ error: 'Review reply must be approved before publishing.' });
      }
      const gbpRows = await queryCollection<Record<string, any>>(
        `restaurants/${restaurant.id}`,
        'integrations',
        [
          { field: 'ownerUid', op: 'EQUAL', value: uid },
          { field: 'provider', op: 'EQUAL', value: 'google_business' },
        ],
        token
      );
      const gbp = gbpRows[0];
      if (!gbp || gbp.status !== 'connected') {
        return res.status(409).json({
          error: 'Google Business Profile is not connected. Connect it before publishing replies.',
        });
      }
      const published = await patchDoc(
        `restaurants/${restaurant.id}/reviews/${rev.id}`,
        { replyStatus: 'published', publishedAt: new Date().toISOString() },
        token
      );
      return res.json(published);
    }

    if (action === 'approve') {
      const textToApprove = String(replyDraft ?? rev.replyDraft).trim();
      if (!textToApprove) return res.status(400).json({ error: 'Reply draft cannot be empty.' });
      const approved = await patchDoc(
        `restaurants/${restaurant.id}/reviews/${rev.id}`,
        {
          replyDraft: textToApprove,
          replyStatus: 'approved',
          approvedByUid: uid,
          approvedAt: new Date().toISOString(),
        },
        token
      );
      return res.json(approved);
    }

    const saved = await patchDoc(
      `restaurants/${restaurant.id}/reviews/${rev.id}`,
      {
        replyDraft: replyDraft ?? rev.replyDraft,
        replyStatus: 'draft',
        approvedByUid: null,
        approvedAt: null,
      },
      token
    );
    res.json(saved);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update review reply' });
  }
});

// Competitor Intelligence
app.post('/api/v1/restaurants/:restaurantId/competitors', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const {
      name,
      location,
      category,
      rating = 'Unavailable',
      reviewCount = null,
      sentimentSummary = '',
      aiInferredNotes = '',
      verifiedFields = {},
    } = req.body;
    if (!name || !location || !category) {
      return res.status(400).json({ error: 'Competitor name, location, and category are required.' });
    }

    const parsedReviewCount =
      reviewCount !== null && reviewCount !== '' && Number.isFinite(Number(reviewCount)) && Number(reviewCount) >= 0
        ? Math.round(Number(reviewCount))
        : null;
    const normalizedVerifiedFields = normalizeCompetitorVerifiedFields(verifiedFields);

    const compId = nextNumericId();
    const created = await setDoc(
      `restaurants/${restaurantId}/competitors/${compId}`,
      {
        id: compId,
        restaurantId,
        ownerUid: uid,
        name: String(name).trim().slice(0, 160),
        location: String(location).trim().slice(0, 240),
        category: String(category).trim().slice(0, 160),
        rating: String(rating || 'Unavailable').trim().slice(0, 40),
        reviewCount: parsedReviewCount,
        sentimentSummary: String(
          sentimentSummary || 'Snapshot recorded — awaiting public sentiment sync'
        )
          .trim()
          .slice(0, 1000),
        verifiedFields: normalizedVerifiedFields,
        aiInferredNotes: String(aiInferredNotes || '').trim().slice(0, 1000),
        lastSnapshotAt: new Date().toISOString(),
      },
      token
    );
    res.status(201).json(created);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to add competitor' });
  }
});

// Campaigns
const VALID_CAMPAIGN_STATUSES = ['planned', 'active', 'completed', 'paused'] as const;
type CampaignStatus = (typeof VALID_CAMPAIGN_STATUSES)[number];

function sanitizeCampaignFields(body: Record<string, any>, fallbackDate?: string) {
  const today = new Date().toISOString().slice(0, 10);
  const campaignDate = String(body.campaignDate || fallbackDate || today).trim().slice(0, 40) || today;
  const rawStatus = body.status !== undefined ? String(body.status).trim().toLowerCase() : undefined;
  const defaultStatus: CampaignStatus = campaignDate > today ? 'planned' : 'active';
  const status: CampaignStatus =
    rawStatus && (VALID_CAMPAIGN_STATUSES as readonly string[]).includes(rawStatus)
      ? (rawStatus as CampaignStatus)
      : defaultStatus;

  return {
    title: String(body.title || '').trim().slice(0, 200),
    objective: String(body.objective || '').trim().slice(0, 500),
    menuItem: String(body.menuItem || '').trim().slice(0, 200),
    offerDetails: String(body.offerDetails || '').trim().slice(0, 500),
    targetAudience: String(body.targetAudience || 'Local families').trim().slice(0, 300),
    language: String(body.language || 'bilingual').trim().slice(0, 40),
    tone: String(body.tone || 'Warm & Heritage').trim().slice(0, 80),
    platform: String(body.platform || 'Instagram').trim().slice(0, 60),
    campaignDate,
    status,
  };
}

app.post('/api/v1/restaurants/:restaurantId/campaigns', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const fields = sanitizeCampaignFields(req.body || {});
    if (!fields.title || !fields.objective) {
      return res.status(400).json({ error: 'Campaign title and objective are required.' });
    }
    if (
      req.body?.status !== undefined &&
      !(VALID_CAMPAIGN_STATUSES as readonly string[]).includes(String(req.body.status).trim().toLowerCase())
    ) {
      return res.status(400).json({ error: 'Invalid campaign status. Must be planned, active, paused, or completed.' });
    }

    const campId = nextNumericId();
    const created = await setDoc(
      `restaurants/${restaurantId}/campaigns/${campId}`,
      {
        id: campId,
        restaurantId,
        ownerUid: uid,
        ...fields,
        createdAt: new Date().toISOString(),
      },
      token
    );

    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: 'campaign.created',
      entityType: 'campaign',
      entityId: campId,
      metadata: { title: fields.title, status: fields.status, platform: fields.platform },
      idToken: token,
    });

    res.status(201).json(created);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to create campaign' });
  }
});

app.put('/api/v1/restaurants/:restaurantId/campaigns/:campaignId', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const campaignId = Number(req.params.campaignId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const existing = await getDoc<Record<string, any>>(
      `restaurants/${restaurantId}/campaigns/${campaignId}`,
      token
    );
    if (!existing || existing.ownerUid !== uid) {
      return res.status(404).json({ error: 'Campaign not found.' });
    }

    const body = req.body || {};
    if (
      body.status !== undefined &&
      !(VALID_CAMPAIGN_STATUSES as readonly string[]).includes(String(body.status).trim().toLowerCase())
    ) {
      return res.status(400).json({ error: 'Invalid campaign status. Must be planned, active, paused, or completed.' });
    }

    const merged = sanitizeCampaignFields(
      {
        title: body.title !== undefined ? body.title : existing.title,
        objective: body.objective !== undefined ? body.objective : existing.objective,
        menuItem: body.menuItem !== undefined ? body.menuItem : existing.menuItem,
        offerDetails: body.offerDetails !== undefined ? body.offerDetails : existing.offerDetails,
        targetAudience: body.targetAudience !== undefined ? body.targetAudience : existing.targetAudience,
        language: body.language !== undefined ? body.language : existing.language,
        tone: body.tone !== undefined ? body.tone : existing.tone,
        platform: body.platform !== undefined ? body.platform : existing.platform,
        campaignDate: body.campaignDate !== undefined ? body.campaignDate : existing.campaignDate,
        status: body.status !== undefined ? body.status : existing.status,
      },
      existing.campaignDate
    );

    if (!merged.title || !merged.objective) {
      return res.status(400).json({ error: 'Campaign title and objective are required.' });
    }

    const updated = await patchDoc(
      `restaurants/${restaurantId}/campaigns/${campaignId}`,
      merged,
      token
    );

    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: body.status !== undefined && body.status !== existing.status ? 'campaign.status_updated' : 'campaign.updated',
      entityType: 'campaign',
      entityId: campaignId,
      metadata: { title: merged.title, status: merged.status },
      idToken: token,
    });

    res.json(updated);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update campaign' });
  }
});

app.delete('/api/v1/restaurants/:restaurantId/campaigns/:campaignId', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const campaignId = Number(req.params.campaignId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const existing = await getDoc<Record<string, any>>(
      `restaurants/${restaurantId}/campaigns/${campaignId}`,
      token
    );
    if (!existing || existing.ownerUid !== uid) {
      return res.status(404).json({ error: 'Campaign not found.' });
    }

    // Safely detach linked contentItems and assets (mirrors SQL ON DELETE SET NULL)
    const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
    const [linkedContent, linkedAssets] = await Promise.all([
      queryCollection<Record<string, any>>(`restaurants/${restaurantId}`, 'contentItems', ownerFilter, token),
      queryCollection<Record<string, any>>(`restaurants/${restaurantId}`, 'assets', ownerFilter, token),
    ]);

    const detachOps: Promise<any>[] = [];
    for (const c of linkedContent) {
      if (Number(c.campaignId) === campaignId) {
        detachOps.push(
          patchDoc(
            `restaurants/${restaurantId}/contentItems/${c.id}`,
            { campaignId: null, updatedAt: new Date().toISOString() },
            token
          )
        );
      }
    }
    for (const a of linkedAssets) {
      if (Number(a.campaignId) === campaignId) {
        detachOps.push(
          patchDoc(`restaurants/${restaurantId}/assets/${a.id}`, { campaignId: null }, token)
        );
      }
    }
    if (detachOps.length > 0) {
      await Promise.all(detachOps);
    }

    await deleteDoc(`restaurants/${restaurantId}/campaigns/${campaignId}`, token);

    await logAudit({
      organisationId: req.organisationId!,
      restaurantId,
      ownerUid: uid,
      actorUid: uid,
      action: 'campaign.deleted',
      entityType: 'campaign',
      entityId: campaignId,
      metadata: { title: existing.title, detachedContentCount: detachOps.length },
      idToken: token,
    });

    res.json({ deleted: true, id: campaignId });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to delete campaign' });
  }
});

// Content Studio — Step 1: Generate Caption & Image Prompt
app.post('/api/v1/ai/caption', requireAuth, aiRateLimiter, async (req: AuthRequest, res) => {
  try {
    const token = req.idToken!;
    const uid = req.user!.uid;
    const {
      restaurantId,
      campaignId,
      objective,
      menuItem,
      offerDetails,
      targetAudience,
      language = 'bilingual',
      tone = 'Warm & Heritage',
      platform = 'Instagram',
      campaignDate,
    } = req.body;

    const restaurant = await verifyRestaurantTenant(Number(restaurantId), req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    if (!objective || !String(objective).trim()) {
      return res.status(400).json({ error: 'Campaign objective is required.' });
    }

    const now = new Date().toISOString();
    let linkedCampaignId = campaignId ? Number(campaignId) : null;
    if (linkedCampaignId) {
      const existingCampaign = await getDoc<Record<string, any>>(
        `restaurants/${restaurant.id}/campaigns/${linkedCampaignId}`,
        token
      );
      if (!existingCampaign || existingCampaign.ownerUid !== uid) {
        return res.status(404).json({ error: 'Linked campaign not found for this restaurant.' });
      }
      if (existingCampaign.status === 'completed') {
        return res.status(400).json({
          error: 'Cannot generate new drafts under a completed campaign. Reactivate the campaign or choose an active/planned campaign.',
        });
      }
    } else {
      linkedCampaignId = nextNumericId();
      const autoFields = sanitizeCampaignFields({
        title: `${menuItem || objective}`.slice(0, 80),
        objective,
        menuItem,
        offerDetails,
        targetAudience: targetAudience || restaurant.targetCustomers || 'Local families',
        language,
        tone,
        platform,
        campaignDate,
      });
      await setDoc(
        `restaurants/${restaurant.id}/campaigns/${linkedCampaignId}`,
        {
          id: linkedCampaignId,
          restaurantId: restaurant.id,
          ownerUid: uid,
          ...autoFields,
          createdAt: now,
        },
        token
      );
      await logAudit({
        organisationId: req.organisationId!,
        restaurantId: restaurant.id,
        ownerUid: uid,
        actorUid: uid,
        action: 'campaign.auto_created',
        entityType: 'campaign',
        entityId: linkedCampaignId,
        metadata: { title: autoFields.title, status: autoFields.status },
        idToken: token,
      });
    }

    const generated = await generateCampaignCaptionAndPrompt({
      restaurantId: restaurant.id,
      ownerUid: uid,
      idToken: token,
      restaurantName: restaurant.name,
      brandVoice: restaurant.brandVoice || 'Warm & inviting',
      cuisineCategories: restaurant.cuisineCategories || [],
      objective,
      menuItem: menuItem || 'Signature Chef Selection',
      offerDetails: offerDetails || '',
      targetAudience: targetAudience || restaurant.targetCustomers || 'Local families',
      language,
      tone,
      platform,
    });

    const contentId = nextNumericId();
    const contentItem = await setDoc(
      `restaurants/${restaurant.id}/contentItems/${contentId}`,
      {
        id: contentId,
        restaurantId: restaurant.id,
        ownerUid: uid,
        campaignId: linkedCampaignId,
        title: generated.title || `${platform} Campaign Draft`,
        platform: String(platform),
        language: String(language),
        caption: generated.caption,
        hashtags: Array.isArray(generated.hashtags) ? generated.hashtags : [],
        cta: generated.cta || '',
        imageConcept: generated.imageConcept || '',
        imagePrompt: generated.imagePrompt || '',
        videoBrief: {},
        selectedAssetId: null,
        version: 1,
        approvalStatus: 'draft',
        approvedVersion: null,
        approvedByUid: null,
        approvedByEmail: null,
        approvedAt: null,
        rejectionReason: null,
        destinationAccount: '',
        publishIdempotencyKey: null,
        publishedPostUrl: null,
        publishResult: null,
        publishedAt: null,
        createdAt: now,
        updatedAt: now,
      },
      token
    );

    res.status(201).json({ contentItem, campaignId: linkedCampaignId });
  } catch (error: any) {
    console.error('Caption generation error:', error);
    handleAiRouteError(res, error, 'Caption generation failed');
  }
});

// Content Studio — Step 2: Explicit Owner-Initiated Image Generation ONLY
app.post('/api/v1/ai/image', requireAuth, aiRateLimiter, async (req: AuthRequest, res) => {
  try {
    const token = req.idToken!;
    const uid = req.user!.uid;
    const {
      restaurantId,
      contentItemId,
      prompt,
      negativePrompt,
      aspectRatio = '1:1',
      imageProvider,
      imageModel,
      quality,
      outputFormat,
      referenceImages,
    } = req.body;
    const restaurant = await verifyRestaurantTenant(Number(restaurantId), req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    if (!prompt || !String(prompt).trim()) {
      return res.status(400).json({ error: 'Image prompt is required.' });
    }

    let linkedCampaignId: number | null = null;
    if (contentItemId) {
      const item = await getDoc<Record<string, any>>(
        `restaurants/${restaurant.id}/contentItems/${Number(contentItemId)}`,
        token
      );
      if (!item || item.ownerUid !== uid) return res.status(404).json({ error: 'Linked content item not found.' });
      if (item.approvalStatus === 'published' || item.approvalStatus === 'publishing') {
        return res.status(409).json({
          error: 'Published content is immutable. Generate or clone a new draft instead.',
        });
      }
      linkedCampaignId = item.campaignId ?? null;
    }

    const generated = await generateImageFromPrompt({
      restaurantId: restaurant.id,
      ownerUid: uid,
      idToken: token,
      prompt: String(prompt).trim(),
      negativePrompt: typeof negativePrompt === 'string' ? negativePrompt : undefined,
      provider: 'gemini',
      model: typeof imageModel === 'string' ? imageModel : undefined,
      quality,
      aspectRatio,
      outputFormat,
      referenceImages: Array.isArray(referenceImages) ? referenceImages : undefined,
    });

    // Persist large base64 payload externally & store compact /api/media/:id URL in Firestore
    const mediaUrl = saveGeneratedMedia(generated.dataUrl);

    const assetId = nextNumericId();
    const savedAsset = await setDoc(
      `restaurants/${restaurant.id}/assets/${assetId}`,
      {
        id: assetId,
        restaurantId: restaurant.id,
        ownerUid: uid,
        campaignId: linkedCampaignId,
        contentItemId: contentItemId ? Number(contentItemId) : null,
        type: 'image',
        promptUsed: String(prompt).trim(),
        provider: `${generated.provider}:${generated.model}`,
        modelId: generated.model,
        modelFamily: generated.model.includes('sunburst') ? 'gpt_image_2_6_sunburst' : null,
        modelDisplayName: generated.model.includes('sunburst') ? 'GPT Image 2.6 Sunburst' : generated.model,
        aspectRatio: generated.aspectRatio,
        quality: generated.quality,
        outputFormat: generated.outputFormat,
        referenceImageCount: generated.referenceImageCount,
        estimatedCostUsd: generated.estimatedCostUsd,
        dataUrl: mediaUrl,
        acceptanceStatus: 'pending',
        createdAt: new Date().toISOString(),
      },
      token
    );

    res.status(201).json(savedAsset);
  } catch (error: any) {
    console.error('Image generation error:', error);
    handleAiRouteError(res, error, 'Image generation failed');
  }
});

const POMELLI_WEB_URL = 'https://labs.google.com/pomelli';
const POMELLI_ALLOWED_RATIOS = new Set(['1:1', '3:4', '4:3', '9:16', '16:9']);

// Pomelli Brand DNA Studio: fetch stored Business DNA profile
app.get('/api/v1/restaurants/:restaurantId/pomelli/brand-dna', requireAuth, async (req: AuthRequest, res) => {
  try {
    const token = req.idToken!;
    const restaurant = await verifyRestaurantTenant(Number(req.params.restaurantId), req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const storedDna =
      restaurant.businessDna && typeof restaurant.businessDna === 'object'
        ? sanitizeBusinessDnaProfile(restaurant.businessDna as Partial<BusinessDnaProfile>, String(restaurant.name || 'Restaurant'))
        : null;

    res.json({
      dna: storedDna,
      externalBrief: storedDna ? buildPomelliExternalBrief(storedDna) : null,
      pomelliWebUrl: POMELLI_WEB_URL,
    });
  } catch (error: any) {
    console.error('Pomelli Brand DNA fetch error:', error);
    res.status(500).json({ error: error?.message || 'Failed to load Business DNA profile.' });
  }
});

// Pomelli Brand DNA Studio: extract Business DNA from website + restaurant profile + menu using Gemini
app.post(
  '/api/v1/restaurants/:restaurantId/pomelli/brand-dna/extract',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res) => {
    try {
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(Number(req.params.restaurantId), req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const websiteUrl = typeof req.body?.websiteUrl === 'string' ? req.body.websiteUrl.trim().slice(0, 240) : '';
      const additionalNotes =
        typeof req.body?.additionalNotes === 'string' ? req.body.additionalNotes.trim().slice(0, 800) : '';

      const rawMenuItems = await queryCollection<Record<string, any>>(
        `restaurants/${restaurant.id}`,
        'menuItems',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      ).catch(() => []);

      const menuItems = rawMenuItems.map((m) => ({
        name: String(m.name || '').trim(),
        category: typeof m.category === 'string' ? m.category : undefined,
        price: m.price !== undefined && m.price !== null ? String(m.price) : undefined,
        description: typeof m.description === 'string' ? m.description : undefined,
      })).filter((m) => m.name);

      const result = await extractBusinessDnaWithGemini({
        restaurantName: String(restaurant.name || 'Restaurant'),
        cuisineType: typeof restaurant.cuisineType === 'string' ? restaurant.cuisineType : undefined,
        city: typeof restaurant.city === 'string' ? restaurant.city : undefined,
        brandDescription:
          typeof restaurant.brandDescription === 'string'
            ? restaurant.brandDescription
            : typeof restaurant.description === 'string'
              ? restaurant.description
              : undefined,
        menuItems,
        websiteUrl: websiteUrl || (typeof restaurant.website === 'string' ? restaurant.website : ''),
        additionalNotes,
      });

      await patchDoc(
        `restaurants/${restaurant.id}`,
        { businessDna: result.dna },
        token
      );

      res.json({
        dna: result.dna,
        websiteScanned: result.websiteScanned,
        scanWarning: result.scanWarning,
        externalBrief: buildPomelliExternalBrief(result.dna),
        pomelliWebUrl: POMELLI_WEB_URL,
      });
    } catch (error: any) {
      const classified = classifyGeminiApiError(error, 'Business DNA extraction failed');
      if (classified.isExpectedClientError) {
        console.warn(`Pomelli Brand DNA extraction blocked [${classified.statusCode} ${classified.code}]: ${classified.message}`);
      } else {
        console.error('Pomelli Brand DNA extraction error:', error);
      }
      handleAiRouteError(res, error, 'Business DNA extraction failed');
    }
  }
);

// Pomelli Brand DNA Studio: save owner edits to Business DNA
app.put('/api/v1/restaurants/:restaurantId/pomelli/brand-dna', requireAuth, async (req: AuthRequest, res) => {
  try {
    const token = req.idToken!;
    const restaurant = await verifyRestaurantTenant(Number(req.params.restaurantId), req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const incoming = req.body?.dna && typeof req.body.dna === 'object' ? req.body.dna : req.body;
    if (!incoming || typeof incoming !== 'object') {
      return res.status(400).json({ error: 'Valid Business DNA payload is required.' });
    }

    const sanitized = sanitizeBusinessDnaProfile(
      incoming as Partial<BusinessDnaProfile>,
      String(restaurant.name || 'Restaurant')
    );

    await patchDoc(
      `restaurants/${restaurant.id}`,
      { businessDna: sanitized },
      token
    );

    res.json({
      dna: sanitized,
      externalBrief: buildPomelliExternalBrief(sanitized),
      pomelliWebUrl: POMELLI_WEB_URL,
    });
  } catch (error: any) {
    console.error('Pomelli Brand DNA save error:', error);
    res.status(500).json({ error: error?.message || 'Failed to save Business DNA profile.' });
  }
});

// Pomelli Brand DNA Studio: generate 3 on-brand bilingual campaign concepts
app.post(
  '/api/v1/restaurants/:restaurantId/pomelli/campaigns',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res) => {
    try {
      const token = req.idToken!;
      const restaurant = await verifyRestaurantTenant(Number(req.params.restaurantId), req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rawDna =
        req.body?.dna && typeof req.body.dna === 'object'
          ? req.body.dna
          : restaurant.businessDna;
      if (!rawDna || typeof rawDna !== 'object') {
        return res.status(400).json({
          error: 'Extract or save a Business DNA profile first before generating on-brand campaigns.',
        });
      }

      const dna = sanitizeBusinessDnaProfile(
        rawDna as Partial<BusinessDnaProfile>,
        String(restaurant.name || 'Restaurant')
      );
      const objective = String(req.body?.objective || 'Dine-In Bookings').trim().slice(0, 80);
      const platform = String(req.body?.platform || 'Instagram').trim().slice(0, 60);
      const requestedRatio = String(req.body?.aspectRatio || '1:1').trim();
      const aspectRatio = (
        POMELLI_ALLOWED_RATIOS.has(requestedRatio) ? requestedRatio : '1:1'
      ) as '1:1' | '3:4' | '4:3' | '9:16' | '16:9';
      const focusDish = typeof req.body?.focusDish === 'string' ? req.body.focusDish.trim().slice(0, 120) : '';
      const customBrief =
        typeof req.body?.customBrief === 'string' ? req.body.customBrief.trim().slice(0, 600) : '';

      const concepts = await generateOnBrandCampaignsWithGemini({
        dna,
        objective,
        platform,
        aspectRatio,
        focusDish: focusDish || undefined,
        customBrief: customBrief || undefined,
      });

      res.json({ concepts });
    } catch (error: any) {
      const classified = classifyGeminiApiError(error, 'On-brand campaign generation failed');
      if (classified.isExpectedClientError) {
        console.warn(`Pomelli campaign generation blocked [${classified.statusCode} ${classified.code}]: ${classified.message}`);
      } else {
        console.error('Pomelli campaign generation error:', error);
      }
      handleAiRouteError(res, error, 'On-brand campaign generation failed');
    }
  }
);

// Pomelli Brand DNA Studio: render studio-lit AI food photoshoot visual & save to Content Studio assets
app.post(
  '/api/v1/restaurants/:restaurantId/pomelli/photoshoot',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res) => {
    try {
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(Number(req.params.restaurantId), req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const prompt = String(req.body?.prompt || '').trim();
      if (!prompt) {
        return res.status(400).json({ error: 'Photoshoot art-direction prompt is required.' });
      }
      if (prompt.length > 2000) {
        return res.status(400).json({ error: 'Prompt must be 2000 characters or fewer.' });
      }

      const requestedRatio = String(req.body?.aspectRatio || '1:1').trim();
      const aspectRatio = (
        POMELLI_ALLOWED_RATIOS.has(requestedRatio) ? requestedRatio : '1:1'
      ) as '1:1' | '3:4' | '4:3' | '9:16' | '16:9';

      let referenceImages: string[] | undefined;
      if (typeof req.body?.referenceImageDataUrl === 'string' && req.body.referenceImageDataUrl.trim()) {
        const refImg = req.body.referenceImageDataUrl.trim();
        if (!/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/.test(refImg)) {
          return res.status(400).json({
            error: 'Reference dish photo must be a valid PNG, JPEG, or WebP image.',
          });
        }
        if (refImg.length > 6_000_000) {
          return res.status(400).json({
            error: 'Reference dish photo is too large (max ~4 MB).',
          });
        }
        referenceImages = [refImg];
      }

      const generated = await generateImageFromPrompt({
        restaurantId: restaurant.id,
        ownerUid: uid,
        idToken: token,
        prompt,
        provider: 'gemini',
        aspectRatio,
        referenceImages,
      });

      const mediaUrl = saveGeneratedMedia(generated.dataUrl);
      const assetId = nextNumericId();
      const savedAsset = await setDoc(
        `restaurants/${restaurant.id}/assets/${assetId}`,
        {
          id: assetId,
          restaurantId: restaurant.id,
          ownerUid: uid,
          campaignId: null,
          contentItemId: null,
          type: 'image',
          source: 'pomelli_brand_studio',
          promptUsed: prompt,
          provider: `${generated.provider}:${generated.model}`,
          modelId: generated.model,
          modelFamily: null,
          modelDisplayName: `Pomelli Studio (${generated.model})`,
          aspectRatio: generated.aspectRatio,
          quality: generated.quality,
          outputFormat: generated.outputFormat,
          referenceImageCount: generated.referenceImageCount,
          estimatedCostUsd: generated.estimatedCostUsd,
          dataUrl: mediaUrl,
          acceptanceStatus: 'pending',
          createdAt: new Date().toISOString(),
        },
        token
      );

      res.status(201).json({ asset: savedAsset });
    } catch (error: any) {
      console.error('Pomelli photoshoot generation error:', error);
      handleAiRouteError(res, error, 'AI photoshoot rendering failed');
    }
  }
);

// Accept or Reject generated asset & link to content item
app.post('/api/v1/assets/:assetId/decision', requireAuth, async (req: AuthRequest, res) => {
  try {
    const assetId = Number(req.params.assetId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const { restaurantId, decision } = req.body;
    const restaurant = await verifyRestaurantTenant(Number(restaurantId), req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const asset = await getDoc<Record<string, any>>(
      `restaurants/${restaurant.id}/assets/${assetId}`,
      token
    );
    if (!asset || asset.ownerUid !== uid) return res.status(404).json({ error: 'Asset not found.' });

    let linkedItem: Record<string, any> | null = null;
    if (decision === 'accepted' && asset.contentItemId) {
      linkedItem = await getDoc<Record<string, any>>(
        `restaurants/${restaurant.id}/contentItems/${asset.contentItemId}`,
        token
      );
      if (!linkedItem || linkedItem.ownerUid !== uid) {
        return res.status(404).json({ error: 'Linked content item not found.' });
      }
      if (linkedItem.approvalStatus === 'published' || linkedItem.approvalStatus === 'publishing') {
        return res.status(409).json({
          error: 'Published content is immutable and cannot accept a replacement image asset.',
        });
      }
    }

    const updatedAsset = await patchDoc(
      `restaurants/${restaurant.id}/assets/${asset.id}`,
      { acceptanceStatus: decision === 'accepted' ? 'accepted' : 'rejected' },
      token
    );

    if (decision === 'accepted' && linkedItem) {
      const wasApproved = linkedItem.approvalStatus === 'approved';
      const nextVersion = Number(linkedItem.version) + 1;
      await patchDoc(
        `restaurants/${restaurant.id}/contentItems/${linkedItem.id}`,
        {
          selectedAssetId: asset.id,
          version: nextVersion,
          approvalStatus: wasApproved ? 'draft' : linkedItem.approvalStatus,
          approvedVersion: wasApproved ? null : linkedItem.approvedVersion,
          approvedByUid: wasApproved ? null : linkedItem.approvedByUid,
          approvedAt: wasApproved ? null : linkedItem.approvedAt,
          updatedAt: new Date().toISOString(),
        },
        token
      );

      if (wasApproved) {
        const evId = nextNumericId();
        await setDoc(
          `restaurants/${restaurant.id}/approvalEvents/${evId}`,
          {
            id: evId,
            restaurantId: restaurant.id,
            ownerUid: uid,
            contentItemId: linkedItem.id,
            contentVersion: nextVersion,
            action: 'invalidated_by_edit',
            actorUid: uid,
            actorEmail: req.user!.email || uid,
            details: 'Accepted image asset changed; prior owner approval invalidated.',
            createdAt: new Date().toISOString(),
          },
          token
        );
      }
    }

    res.json(updatedAsset);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update asset decision' });
  }
});

// Content Studio — Step 3: Video Brief & Script Agent
app.post('/api/v1/ai/video-brief', requireAuth, aiRateLimiter, async (req: AuthRequest, res) => {
  try {
    const token = req.idToken!;
    const uid = req.user!.uid;
    const {
      restaurantId,
      contentItemId,
      topic,
      voiceoverLanguage = 'Tamil + English',
      platform = 'Instagram Reels',
    } = req.body;
    const restaurant = await verifyRestaurantTenant(Number(restaurantId), req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    let linkedItem: Record<string, any> | null = null;
    if (contentItemId) {
      linkedItem = await getDoc<Record<string, any>>(
        `restaurants/${restaurant.id}/contentItems/${Number(contentItemId)}`,
        token
      );
      if (!linkedItem || linkedItem.ownerUid !== uid) {
        return res.status(404).json({ error: 'Linked content item not found.' });
      }
      if (linkedItem.approvalStatus === 'published' || linkedItem.approvalStatus === 'publishing') {
        return res.status(409).json({
          error: 'Published content is immutable and cannot attach a modified video script.',
        });
      }
    }

    const brief = await generateVideoBriefAndScript({
      restaurantId: restaurant.id,
      ownerUid: uid,
      idToken: token,
      restaurantName: restaurant.name,
      topic: topic || 'Chef signature banana leaf preparation',
      voiceoverLanguage,
      platform,
    });

    if (linkedItem) {
      const wasApproved = linkedItem.approvalStatus === 'approved';
      const nextVersion = Number(linkedItem.version) + 1;
      await patchDoc(
        `restaurants/${restaurant.id}/contentItems/${linkedItem.id}`,
        {
          videoBrief: brief,
          version: nextVersion,
          approvalStatus: wasApproved ? 'draft' : linkedItem.approvalStatus,
          approvedVersion: wasApproved ? null : linkedItem.approvedVersion,
          approvedByUid: wasApproved ? null : linkedItem.approvedByUid,
          approvedAt: wasApproved ? null : linkedItem.approvedAt,
          updatedAt: new Date().toISOString(),
        },
        token
      );
      if (wasApproved) {
        const evId = nextNumericId();
        await setDoc(
          `restaurants/${restaurant.id}/approvalEvents/${evId}`,
          {
            id: evId,
            restaurantId: restaurant.id,
            ownerUid: uid,
            contentItemId: linkedItem.id,
            contentVersion: nextVersion,
            action: 'invalidated_by_edit',
            actorUid: uid,
            actorEmail: req.user!.email || uid,
            details: 'Video script brief updated; prior owner approval invalidated.',
            createdAt: new Date().toISOString(),
          },
          token
        );
      }
    }

    res.json(brief);
  } catch (error: any) {
    handleAiRouteError(res, error, 'Video brief generation failed');
  }
});

// Edit Content Item — invalidates prior approval if caption, asset, campaign, or destination changed
app.put('/api/v1/content/:contentItemId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const contentItemId = Number(req.params.contentItemId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const {
      restaurantId,
      campaignId,
      title,
      caption,
      hashtags,
      cta,
      imagePrompt,
      platform,
      destinationAccount,
      selectedAssetId,
    } = req.body;
    const restaurant = await verifyRestaurantTenant(Number(restaurantId), req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const existing = await getDoc<Record<string, any>>(
      `restaurants/${restaurant.id}/contentItems/${contentItemId}`,
      token
    );
    if (!existing || existing.ownerUid !== uid) {
      return res.status(404).json({ error: 'Content item not found.' });
    }
    if (existing.approvalStatus === 'published' || existing.approvalStatus === 'publishing') {
      return res.status(409).json({
        error: 'Published content is immutable for audit integrity. Create or load a new draft instead.',
      });
    }

    let resolvedCampaignId: number | null | undefined = undefined;
    if (campaignId !== undefined) {
      if (campaignId === null || campaignId === '') {
        resolvedCampaignId = null;
      } else {
        const numericCampId = Number(campaignId);
        const targetCamp = await getDoc<Record<string, any>>(
          `restaurants/${restaurant.id}/campaigns/${numericCampId}`,
          token
        );
        if (!targetCamp || targetCamp.ownerUid !== uid) {
          return res.status(404).json({ error: 'Linked campaign not found for this restaurant.' });
        }
        resolvedCampaignId = numericCampId;
      }
    }

    const materialChanged =
      (caption !== undefined && caption !== existing.caption) ||
      (platform !== undefined && platform !== existing.platform) ||
      (destinationAccount !== undefined && destinationAccount !== existing.destinationAccount) ||
      (selectedAssetId !== undefined && selectedAssetId !== existing.selectedAssetId) ||
      (resolvedCampaignId !== undefined && resolvedCampaignId !== existing.campaignId) ||
      (cta !== undefined && cta !== existing.cta);

    const wasApproved = existing.approvalStatus === 'approved';
    const nextVersion = materialChanged ? Number(existing.version) + 1 : Number(existing.version);
    const nextStatus = wasApproved && materialChanged ? 'draft' : existing.approvalStatus;

    const updated = await patchDoc(
      `restaurants/${restaurant.id}/contentItems/${existing.id}`,
      {
        campaignId: resolvedCampaignId !== undefined ? resolvedCampaignId : existing.campaignId,
        title: title ?? existing.title,
        caption: caption ?? existing.caption,
        hashtags: hashtags ?? existing.hashtags,
        cta: cta ?? existing.cta,
        imagePrompt: imagePrompt ?? existing.imagePrompt,
        platform: platform ?? existing.platform,
        destinationAccount: destinationAccount ?? existing.destinationAccount,
        selectedAssetId: selectedAssetId !== undefined ? selectedAssetId : existing.selectedAssetId,
        version: nextVersion,
        approvalStatus: nextStatus,
        approvedVersion: wasApproved && materialChanged ? null : existing.approvedVersion,
        approvedByUid: wasApproved && materialChanged ? null : existing.approvedByUid,
        approvedByEmail: wasApproved && materialChanged ? null : existing.approvedByEmail,
        approvedAt: wasApproved && materialChanged ? null : existing.approvedAt,
        updatedAt: new Date().toISOString(),
      },
      token
    );

    if (wasApproved && materialChanged) {
      const evId = nextNumericId();
      await setDoc(
        `restaurants/${restaurant.id}/approvalEvents/${evId}`,
        {
          id: evId,
          restaurantId: restaurant.id,
          ownerUid: uid,
          contentItemId: existing.id,
          contentVersion: nextVersion,
          action: 'invalidated_by_edit',
          actorUid: uid,
          actorEmail: req.user!.email || uid,
          details: `Approved v${existing.version} was modified; reset to draft (v${nextVersion}) requiring fresh owner approval.`,
          createdAt: new Date().toISOString(),
        },
        token
      );
    }

    res.json({ contentItem: updated, approvalInvalidated: wasApproved && materialChanged });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update content item' });
  }
});

// Compliance Validator Agent — On-demand pre-approval check against Facebook, Instagram, and Google API constraints
app.post('/api/v1/compliance/validate', requireAuth, async (req: AuthRequest, res) => {
  try {
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurantId = Number(req.body?.restaurantId);
    if (!Number.isInteger(restaurantId) || restaurantId <= 0) {
      return res.status(400).json({ error: 'Valid restaurantId is required.' });
    }

    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const allowedPlatforms = new Set<CompliancePlatform>(['facebook', 'instagram', 'google_business']);
    const rawPlatforms = Array.isArray(req.body?.platforms)
      ? req.body.platforms
      : Array.isArray(req.body?.draft?.platforms)
        ? req.body.draft.platforms
        : null;
    const requestedPlatforms = rawPlatforms
      ? (rawPlatforms as unknown[])
          .map((p) => String(p || '').trim().toLowerCase() as CompliancePlatform)
          .filter((p) => allowedPlatforms.has(p))
      : undefined;

    let report: ComplianceValidationReport;
    let entityId: string | number = 'draft';
    let targetLabel = 'Content Draft';

    if (req.body?.contentItemId) {
      const contentItemId = Number(req.body.contentItemId);
      if (!Number.isInteger(contentItemId) || contentItemId <= 0) {
        return res.status(400).json({ error: 'Invalid contentItemId.' });
      }
      const item = await getDoc<Record<string, any>>(
        `restaurants/${restaurant.id}/contentItems/${contentItemId}`,
        token
      );
      if (!item) return res.status(404).json({ error: 'Content item not found.' });

      const linkedAsset = item.selectedAssetId
        ? await getDoc<Record<string, any>>(
            `restaurants/${restaurant.id}/assets/${Number(item.selectedAssetId)}`,
            token
          ).catch(() => null)
        : null;

      report = validateContentCompliance({
        title: item.title,
        platform: item.platform,
        platforms: requestedPlatforms && requestedPlatforms.length > 0 ? requestedPlatforms : undefined,
        caption: item.caption,
        hashtags: Array.isArray(item.hashtags) ? item.hashtags : [],
        cta: item.cta,
        ctaUrl: typeof req.body?.ctaUrl === 'string' ? req.body.ctaUrl.slice(0, 500) : null,
        hasMedia: Boolean(linkedAsset || item.selectedAssetId),
        mediaType: linkedAsset?.type === 'video' ? 'video' : linkedAsset ? 'image' : null,
        mediaFormat: linkedAsset?.outputFormat || null,
        mediaUrl: linkedAsset?.dataUrl || null,
        aspectRatio: linkedAsset?.aspectRatio || null,
      });
      entityId = item.id;
      targetLabel = `${item.title || 'Content Item'} (${item.platform || 'Multi-Channel'})`;
    } else {
      const draft = (req.body?.draft && typeof req.body.draft === 'object' ? req.body.draft : req.body) as Record<
        string,
        any
      >;
      report = validateContentCompliance({
        title: typeof draft.title === 'string' ? draft.title.slice(0, 240) : null,
        platform: typeof draft.platform === 'string' ? draft.platform.slice(0, 80) : null,
        platforms: requestedPlatforms && requestedPlatforms.length > 0 ? requestedPlatforms : undefined,
        postType: typeof draft.postType === 'string' ? draft.postType.slice(0, 40) : null,
        caption: typeof draft.caption === 'string' ? draft.caption.slice(0, 70000) : '',
        hashtags: Array.isArray(draft.hashtags)
          ? draft.hashtags.slice(0, 60).map((h: unknown) => String(h || '').slice(0, 80))
          : [],
        cta: typeof draft.cta === 'string' ? draft.cta.slice(0, 500) : null,
        ctaUrl: typeof draft.ctaUrl === 'string' ? draft.ctaUrl.slice(0, 500) : null,
        hasMedia: Boolean(draft.hasMedia || draft.mediaUrl),
        mediaType: draft.mediaType === 'video' ? 'video' : draft.mediaType === 'image' ? 'image' : null,
        mediaFormat: typeof draft.mediaFormat === 'string' ? draft.mediaFormat.slice(0, 20) : null,
        mediaUrl: typeof draft.mediaUrl === 'string' ? draft.mediaUrl.slice(0, 2000) : null,
        aspectRatio: typeof draft.aspectRatio === 'string' ? draft.aspectRatio.slice(0, 20) : null,
      });
      targetLabel = `${String(draft.title || 'Draft').slice(0, 80)} (${report.evaluatedPlatforms.join(', ')})`;
    }

    void auditLoggingService
      .logPlatformAuditEvent({
        organisationId: req.organisationId ?? null,
        restaurantId: restaurant.id,
        ownerUid: restaurant.ownerUid || uid,
        actorUid: 'agent:ComplianceValidatorAgent',
        actorType: 'agent',
        actorEmail: req.user!.email || null,
        category: 'content_approval',
        action: `compliance.validate.${report.status}`,
        entityType: 'content_item',
        entityId,
        targetLabel,
        outcome: report.status === 'blocked' ? 'blocked' : 'success',
        outcomeReason: report.summary,
        metadata: {
          evaluatedPlatforms: report.evaluatedPlatforms,
          blockersCount: report.blockersCount,
          warningsCount: report.warningsCount,
          issueCodes: report.issues.map((i) => i.code),
        },
        idToken: token,
      })
      .catch(() => {});

    res.json({ report });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Compliance validation failed.' });
  }
});

// Approval Engine Transitions (with Compliance Validator Agent pre-Approval Centre interception)
app.post('/api/v1/approvals/:contentItemId/transition', requireAuth, async (req: AuthRequest, res) => {
  try {
    const contentItemId = Number(req.params.contentItemId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const {
      restaurantId,
      action,
      reason = '',
      destinationAccount,
      overrideComplianceBlock = false,
    } = req.body;

    const restaurant = await verifyRestaurantTenant(Number(restaurantId), req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const item = await getDoc<Record<string, any>>(
      `restaurants/${restaurant.id}/contentItems/${contentItemId}`,
      token
    );
    if (!item) return res.status(404).json({ error: 'Content item not found.' });

    if (action === 'approve' || action === 'reject') {
      if (req.memberRole === 'operator') {
        await auditLoggingService.logContentApproval({
          organisationId: req.organisationId!,
          restaurantId: restaurant.id,
          ownerUid: restaurant.ownerUid || uid,
          actorUid: uid,
          actorEmail: req.user!.email || null,
          decision: action,
          entityType: 'content_item',
          entityId: item.id,
          targetLabel: `${item.platform || 'content'} v${item.version ?? 1}`,
          outcome: 'denied',
          reason: 'Operators cannot approve or reject content; Owner or Manager role required.',
          metadata: { role: req.memberRole, version: item.version },
          idToken: token,
        });
        return res.status(403).json({
          error: 'Role restriction: Operators cannot approve or reject content. Owner or Manager approval is required.',
        });
      }
    }

    // Intercept content with Compliance Validator Agent BEFORE it enters Approval Centre or gets approved
    let complianceReport: ComplianceValidationReport | null = null;
    const ownerOverrideApplied = Boolean(overrideComplianceBlock && req.memberRole === 'owner');
    if (action === 'ready_for_review' || action === 'submit' || action === 'approve') {
      const linkedAsset = item.selectedAssetId
        ? await getDoc<Record<string, any>>(
            `restaurants/${restaurant.id}/assets/${Number(item.selectedAssetId)}`,
            token
          ).catch(() => null)
        : null;

      complianceReport = validateContentCompliance({
        title: item.title,
        platform: item.platform,
        caption: item.caption,
        hashtags: Array.isArray(item.hashtags) ? item.hashtags : [],
        cta: item.cta,
        hasMedia: Boolean(linkedAsset || item.selectedAssetId),
        mediaType: linkedAsset?.type === 'video' ? 'video' : linkedAsset ? 'image' : null,
        mediaFormat: linkedAsset?.outputFormat || null,
        mediaUrl: linkedAsset?.dataUrl || null,
        aspectRatio: linkedAsset?.aspectRatio || null,
      });

      if (complianceReport.status === 'blocked' && !ownerOverrideApplied) {
        const interceptNow = new Date().toISOString();
        const interceptEvId = nextNumericId();
        await setDoc(
          `restaurants/${restaurant.id}/approvalEvents/${interceptEvId}`,
          {
            id: interceptEvId,
            restaurantId: restaurant.id,
            ownerUid: uid,
            contentItemId: item.id,
            contentVersion: item.version,
            action: 'compliance_intercepted',
            actorUid: uid,
            actorEmail: req.user!.email || uid,
            details: `Compliance Validator blocked ${action}: ${complianceReport.issues
              .filter((i) => i.severity === 'blocker')
              .map((i) => i.title)
              .join('; ')}`.slice(0, 950),
            createdAt: interceptNow,
          },
          token
        ).catch(() => {});

        await auditLoggingService.logPlatformAuditEvent({
          organisationId: req.organisationId!,
          restaurantId: restaurant.id,
          ownerUid: restaurant.ownerUid || uid,
          actorUid: 'agent:ComplianceValidatorAgent',
          actorType: 'agent',
          actorEmail: req.user!.email || null,
          category: 'content_approval',
          action: `compliance.intercepted.${action}`,
          entityType: 'content_item',
          entityId: item.id,
          targetLabel: `${item.platform || 'content'} v${item.version ?? 1}`,
          outcome: 'blocked',
          outcomeReason: complianceReport.summary,
          metadata: {
            requestedAction: action,
            blockersCount: complianceReport.blockersCount,
            warningsCount: complianceReport.warningsCount,
            blockerCodes: complianceReport.issues
              .filter((i) => i.severity === 'blocker')
              .map((i) => i.code),
          },
          idToken: token,
        });

        return res.status(422).json({
          error: complianceReport.summary,
          code: 'COMPLIANCE_VALIDATION_FAILED',
          complianceReport,
        });
      }
    }

    const now = new Date().toISOString();
    const updates: Record<string, any> = { updatedAt: now };
    let eventAction = action;
    let details = reason;

    if (action === 'ready_for_review') {
      updates.approvalStatus = 'ready_for_review';
      details =
        complianceReport && complianceReport.warningsCount > 0
          ? `Marked ready for review (${complianceReport.warningsCount} compliance warning(s) flagged for owner).`
          : 'Marked ready for review (compliance validated).';
    } else if (action === 'submit') {
      updates.approvalStatus = 'pending_approval';
      if (destinationAccount) updates.destinationAccount = destinationAccount;
      eventAction = 'submitted';
      details = ownerOverrideApplied
        ? `Submitted v${item.version} for owner approval with owner compliance override (${complianceReport?.blockersCount ?? 0} blocker(s) acknowledged).`
        : complianceReport && complianceReport.warningsCount > 0
          ? `Submitted v${item.version} for owner approval (${complianceReport.warningsCount} compliance warning(s) highlighted).`
          : `Submitted v${item.version} for owner approval (compliance validated).`;
    } else if (action === 'approve') {
      if (!String(item.caption || '').trim()) {
        return res.status(400).json({ error: 'Cannot approve empty caption.' });
      }
      updates.approvalStatus = 'approved';
      updates.approvedVersion = item.version;
      updates.approvedByUid = uid;
      updates.approvedByEmail = req.user!.email || uid;
      updates.approvedAt = now;
      updates.rejectionReason = null;
      if (destinationAccount) updates.destinationAccount = destinationAccount;
      eventAction = 'approved';
      details = ownerOverrideApplied
        ? `Owner approved content v${item.version} with explicit compliance override.`
        : `Owner approved content v${item.version} for ${updates.destinationAccount || item.destinationAccount || item.platform}.`;
    } else if (action === 'reject') {
      updates.approvalStatus = 'rejected';
      updates.approvedVersion = null;
      updates.approvedByUid = null;
      updates.approvedAt = null;
      updates.rejectionReason = reason || 'Rejected by owner';
      eventAction = 'rejected';
      details = reason || 'Rejected by owner.';
    } else if (action === 'cancel') {
      updates.approvalStatus = 'cancelled';
      updates.approvedVersion = null;
      eventAction = 'cancelled';
      details = 'Cancelled by owner.';
    } else {
      return res.status(400).json({ error: 'Unsupported approval transition.' });
    }

    const updated = await patchDoc(
      `restaurants/${restaurant.id}/contentItems/${item.id}`,
      updates,
      token
    );

    const evId = nextNumericId();
    await setDoc(
      `restaurants/${restaurant.id}/approvalEvents/${evId}`,
      {
        id: evId,
        restaurantId: restaurant.id,
        ownerUid: uid,
        contentItemId: item.id,
        contentVersion: item.version,
        action: eventAction,
        actorUid: uid,
        actorEmail: req.user!.email || uid,
        details: String(details),
        createdAt: now,
      },
      token
    );

    await auditLoggingService.logContentApproval({
      organisationId: req.organisationId!,
      restaurantId: restaurant.id,
      ownerUid: restaurant.ownerUid || uid,
      actorUid: uid,
      actorEmail: req.user!.email || null,
      decision: eventAction,
      entityType: 'content_item',
      entityId: item.id,
      targetLabel: `${item.platform || 'content'} v${item.version ?? 1}`,
      reason: String(details),
      metadata: {
        version: item.version,
        platform: item.platform || null,
        destinationAccount: updates.destinationAccount || item.destinationAccount || null,
        complianceStatus: complianceReport?.status ?? null,
        complianceBlockers: complianceReport?.blockersCount ?? 0,
        complianceWarnings: complianceReport?.warningsCount ?? 0,
        ownerOverrideApplied,
      },
      idToken: token,
    });

    res.json({
      ...updated,
      ...(complianceReport ? { complianceReport } : {}),
    });
  } catch (error: any) {
    if (req.user?.uid) {
      void auditLoggingService
        .logContentApproval({
          organisationId: req.organisationId ?? null,
          restaurantId: Number(req.body?.restaurantId) || null,
          ownerUid: req.user.uid,
          actorUid: req.user.uid,
          actorEmail: req.user.email || null,
          decision: String(req.body?.action || 'transition'),
          entityType: 'content_item',
          entityId: String(req.params.contentItemId || 'unknown'),
          outcome: 'failure',
          reason: error?.message || 'Approval transition failed',
          idToken: req.idToken,
        })
        .catch(() => {});
    }
    res.status(500).json({ error: error.message || 'Approval transition failed' });
  }
});

// Publishing Engine — Strictly requires valid Owner Approval + Idempotency + Connected Platform
app.post('/api/v1/publishing/:contentItemId/publish', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const contentItemId = Number(req.params.contentItemId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const { restaurantId, idempotencyKey } = req.body;
    const restaurant = await verifyRestaurantTenant(Number(restaurantId), req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const item = await getDoc<Record<string, any>>(
      `restaurants/${restaurant.id}/contentItems/${contentItemId}`,
      token
    );
    if (!item) return res.status(404).json({ error: 'Content item not found.' });

    if (
      idempotencyKey &&
      item.publishIdempotencyKey === idempotencyKey &&
      item.approvalStatus === 'published'
    ) {
      return res.json({
        contentItem: item,
        idempotentReplay: true,
        message: 'Duplicate publish request handled idempotently; original confirmed publication returned.',
      });
    }

    if (item.approvalStatus === 'rejected') {
      await auditLoggingService.logPublishingAttempt({
        organisationId: req.organisationId!,
        restaurantId: restaurant.id,
        ownerUid: restaurant.ownerUid || uid,
        actorUid: uid,
        actorEmail: req.user!.email || null,
        channel: String(item.platform || 'social'),
        entityType: 'content_item',
        entityId: item.id,
        targetLabel: `${item.platform || 'social'} v${item.version ?? 1}`,
        outcome: 'blocked',
        outcomeReason: 'Rejected content cannot be published.',
        metadata: { version: item.version, approvalStatus: item.approvalStatus },
        idToken: token,
      });
      return res.status(409).json({ error: 'Rejected content cannot be published.' });
    }
    if (item.approvalStatus !== 'approved' || item.approvedVersion !== item.version) {
      await auditLoggingService.logPublishingAttempt({
        organisationId: req.organisationId!,
        restaurantId: restaurant.id,
        ownerUid: restaurant.ownerUid || uid,
        actorUid: uid,
        actorEmail: req.user!.email || null,
        channel: String(item.platform || 'social'),
        entityType: 'content_item',
        entityId: item.id,
        targetLabel: `${item.platform || 'social'} v${item.version ?? 1}`,
        outcome: 'blocked',
        outcomeReason: 'Unapproved or modified content cannot enter publishing.',
        metadata: {
          version: item.version,
          approvedVersion: item.approvedVersion ?? null,
          approvalStatus: item.approvalStatus,
        },
        idToken: token,
      });
      return res.status(409).json({
        error: 'Unapproved or modified content cannot enter publishing. Valid owner approval on current version is required.',
      });
    }

    const platformLower = String(item.platform || '').toLowerCase();
    const providerKey = platformLower.includes('google')
      ? 'google_business'
      : platformLower.includes('facebook')
        ? 'facebook'
        : platformLower.includes('whatsapp')
          ? 'whatsapp'
          : 'instagram';

    const intRows = await queryCollection<Record<string, any>>(
      `restaurants/${restaurant.id}`,
      'integrations',
      [
        { field: 'ownerUid', op: 'EQUAL', value: uid },
        { field: 'provider', op: 'EQUAL', value: providerKey },
      ],
      token
    );
    const integration = intRows[0];

    const now = new Date().toISOString();

    if (!integration || integration.status !== 'connected') {
      const failureReason =
        integration?.status === 'expired'
          ? `${item.platform} authorization token has expired. Reconnect account in Connections before publishing.`
          : `${item.platform} account is disconnected. Connect destination account before publishing.`;

      const failedItem = await patchDoc(
        `restaurants/${restaurant.id}/contentItems/${item.id}`,
        {
          approvalStatus: 'failed',
          publishResult: failureReason,
          updatedAt: now,
        },
        token
      );

      const evId = nextNumericId();
      await setDoc(
        `restaurants/${restaurant.id}/approvalEvents/${evId}`,
        {
          id: evId,
          restaurantId: restaurant.id,
          ownerUid: uid,
          contentItemId: item.id,
          contentVersion: item.version,
          action: 'publish_failed',
          actorUid: uid,
          actorEmail: req.user!.email || uid,
          details: failureReason,
          createdAt: now,
        },
        token
      );

      await auditLoggingService.logPublishingAttempt({
        organisationId: req.organisationId!,
        restaurantId: restaurant.id,
        ownerUid: restaurant.ownerUid || uid,
        actorUid: uid,
        actorEmail: req.user!.email || null,
        channel: providerKey,
        entityType: 'content_item',
        entityId: item.id,
        targetLabel: `${item.platform || providerKey} v${item.version ?? 1}`,
        outcome: 'failure',
        outcomeReason: failureReason,
        metadata: { version: item.version, integrationStatus: integration?.status || 'disconnected' },
        idToken: token,
      });

      return res.status(422).json({ error: failureReason, contentItem: failedItem });
    }

    const confirmedExternalUrl =
      typeof req.body?.confirmedExternalUrl === 'string' && /^https?:\/\//i.test(req.body.confirmedExternalUrl.trim())
        ? req.body.confirmedExternalUrl.trim()
        : null;

    if (!confirmedExternalUrl) {
      const scopeReason = `LIVE_PUBLISH_SCOPE_REQUIRED: Direct ${item.platform} post dispatch requires a verified external Graph/GBP publishing response; LocalBoost never fabricates simulated post URLs.`;
      const failedItem = await patchDoc(
        `restaurants/${restaurant.id}/contentItems/${item.id}`,
        {
          approvalStatus: 'failed',
          publishResult: scopeReason,
          updatedAt: now,
        },
        token
      );

      const evId = nextNumericId();
      await setDoc(
        `restaurants/${restaurant.id}/approvalEvents/${evId}`,
        {
          id: evId,
          restaurantId: restaurant.id,
          ownerUid: uid,
          contentItemId: item.id,
          contentVersion: item.version,
          action: 'publish_failed',
          actorUid: uid,
          actorEmail: req.user!.email || uid,
          details: scopeReason,
          createdAt: now,
        },
        token
      );

      await auditLoggingService.logPublishingAttempt({
        organisationId: req.organisationId!,
        restaurantId: restaurant.id,
        ownerUid: restaurant.ownerUid || uid,
        actorUid: uid,
        actorEmail: req.user!.email || null,
        channel: providerKey,
        entityType: 'content_item',
        entityId: item.id,
        targetLabel: `${item.platform || providerKey} v${item.version ?? 1}`,
        outcome: 'failure',
        outcomeReason: scopeReason,
        metadata: { version: item.version, code: 'LIVE_PUBLISH_SCOPE_REQUIRED' },
        idToken: token,
      });

      return res.status(422).json({
        error: scopeReason,
        code: 'LIVE_PUBLISH_SCOPE_REQUIRED',
        contentItem: failedItem,
      });
    }

    const published = await patchDoc(
      `restaurants/${restaurant.id}/contentItems/${item.id}`,
      {
        approvalStatus: 'published',
        destinationAccount: integration.accountIdentity,
        publishIdempotencyKey: idempotencyKey || `pub-${item.id}-v${item.version}`,
        publishedPostUrl: confirmedExternalUrl,
        publishResult: `Confirmed dispatch to ${integration.accountIdentity} (${providerKey}) at ${now}`,
        publishedAt: now,
        updatedAt: now,
      },
      token
    );

    const evId = nextNumericId();
    await setDoc(
      `restaurants/${restaurant.id}/approvalEvents/${evId}`,
      {
        id: evId,
        restaurantId: restaurant.id,
        ownerUid: uid,
        contentItemId: item.id,
        contentVersion: item.version,
        action: 'published',
        actorUid: uid,
        actorEmail: req.user!.email || uid,
        details: `Published v${item.version} to ${integration.accountIdentity}.`,
        createdAt: now,
      },
      token
    );

    await auditLoggingService.logPublishingAttempt({
      organisationId: req.organisationId!,
      restaurantId: restaurant.id,
      ownerUid: restaurant.ownerUid || uid,
      actorUid: uid,
      actorEmail: req.user!.email || null,
      channel: providerKey,
      entityType: 'content_item',
      entityId: item.id,
      targetLabel: `${integration.accountIdentity || item.platform || providerKey} v${item.version ?? 1}`,
      outcome: 'success',
      outcomeReason: `Confirmed dispatch to ${integration.accountIdentity || providerKey}`,
      metadata: {
        version: item.version,
        destinationAccount: integration.accountIdentity || null,
        publishedPostUrl: confirmedExternalUrl,
      },
      idToken: token,
    });

    res.json({ contentItem: published, idempotentReplay: false });
  } catch (error: any) {
    if (req.user?.uid) {
      void auditLoggingService
        .logPublishingAttempt({
          organisationId: req.organisationId ?? null,
          restaurantId: Number(req.body?.restaurantId) || null,
          ownerUid: req.user.uid,
          actorUid: req.user.uid,
          actorEmail: req.user.email || null,
          channel: 'publishing',
          entityType: 'content_item',
          entityId: String(req.params.contentItemId || 'unknown'),
          outcome: 'failure',
          outcomeReason: error?.message || 'Publishing execution failed',
          idToken: req.idToken,
        })
        .catch(() => {});
    }
    res.status(500).json({ error: error.message || 'Publishing execution failed' });
  }
});

// Growth Intelligence Agent
app.post('/api/v1/ai/growth-recommendations', requireAuth, aiRateLimiter, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.body.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
    const rParent = `restaurants/${restaurantId}`;

    const [gRows, revs, kws, comps, contents] = await Promise.all([
      queryCollection<any>(rParent, 'googleProfiles', ownerFilter, token),
      queryCollection<any>(rParent, 'reviews', ownerFilter, token),
      queryCollection<any>(rParent, 'keywords', ownerFilter, token),
      queryCollection<any>(rParent, 'competitors', ownerFilter, token),
      queryCollection<any>(rParent, 'contentItems', ownerFilter, token),
    ]);

    const contextSummary = `Google Connected: ${gRows[0]?.isVerifiedSource ?? false}, Completeness: ${gRows[0]?.completenessScore ?? 'Unavailable'}
Reviews count: ${revs.length}, Negative complaints: ${revs.filter((r) => r.complaintFlag).length}, Unreplied: ${revs.filter((r) => r.replyStatus === 'none').length}
Keywords tracked: ${kws.length} (${kws.map((k) => k.term).slice(0, 4).join('; ')})
Competitors tracked: ${comps.map((c) => `${c.name} (${c.rating}★)`).join(', ')}
Published content items: ${contents.filter((c) => c.approvalStatus === 'published').length}, Pending approval: ${contents.filter((c) => c.approvalStatus === 'pending_approval').length}`;

    const recs = await generateGrowthRecommendations({
      restaurantId: restaurant.id,
      ownerUid: uid,
      idToken: token,
      restaurantName: restaurant.name,
      contextSummary,
    });

    const now = new Date().toISOString();
    const inserted = await Promise.all(
      recs.map((r: any) => {
        const recId = nextNumericId();
        return setDoc(
          `restaurants/${restaurant.id}/recommendations/${recId}`,
          {
            id: recId,
            restaurantId: restaurant.id,
            ownerUid: uid,
            category: String(r.category || 'Growth'),
            opportunity: String(r.opportunity || ''),
            evidence: String(r.evidence || ''),
            expectedBenefit: String(r.expectedBenefit || ''),
            confidence: ['high', 'medium', 'low'].includes(String(r.confidence).toLowerCase())
              ? String(r.confidence).toLowerCase()
              : 'medium',
            recommendedAction: String(r.recommendedAction || ''),
            requiredOwnerAction: String(r.requiredOwnerAction || ''),
            status: 'open',
            createdAt: now,
          },
          token
        );
      })
    );

    res.json(inserted);
  } catch (error: any) {
    handleAiRouteError(res, error, 'Growth Intelligence run failed');
  }
});

app.post('/api/v1/recommendations/:recId/status', requireAuth, async (req: AuthRequest, res) => {
  try {
    const recId = Number(req.params.recId);
    const token = req.idToken!;
    const { restaurantId, status } = req.body;
    const restaurant = await verifyRestaurantTenant(Number(restaurantId), req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const updated = await patchDoc(
      `restaurants/${restaurant.id}/recommendations/${recId}`,
      { status },
      token
    );

    res.json(updated);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update recommendation' });
  }
});

// Notifications
app.post('/api/v1/notifications/:notifId/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    const notifId = Number(req.params.notifId);
    const token = req.idToken!;
    const { restaurantId } = req.body;
    const restaurant = await verifyRestaurantTenant(Number(restaurantId), req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const updated = await patchDoc(
      `restaurants/${restaurant.id}/notifications/${notifId}`,
      { isRead: true },
      token
    );
    res.json(updated);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to mark notification read' });
  }
});

// Team RBAC Role Management (Owner only — never permits self-escalation or granting 'owner')
app.post('/api/v1/organisation/members/:memberId/role', adminGovernanceRateLimiter, requireAuth, requireRole(['owner']), async (req: AuthRequest, res) => {
  try {
    const memberId = Number(req.params.memberId);
    if (!Number.isInteger(memberId) || memberId <= 0) {
      return res.status(400).json({ error: 'Invalid member ID.' });
    }
    const token = req.idToken!;
    const role = String(req.body?.role || '').trim().toLowerCase();
    const allowedAssignableRoles = [
      'administrator',
      'manager',
      'cashier',
      'kitchen_staff',
      'marketing_staff',
      'customer',
      'operator',
      'viewer',
    ];
    if (!allowedAssignableRoles.includes(role)) {
      return res.status(400).json({
        error: `Invalid role. Allowed assignable roles: ${allowedAssignableRoles.join(', ')}.`,
      });
    }
    const orgId = req.organisationId!;
    const existingMember = await getDoc<Record<string, any>>(
      `organisations/${orgId}/members/${memberId}`,
      token
    );
    if (!existingMember || existingMember.organisationId !== orgId) {
      return res.status(404).json({ error: 'Workspace member not found.' });
    }
    if (existingMember.role === 'owner' || existingMember.userUid === req.user!.uid) {
      return res.status(403).json({
        error: 'Forbidden: Primary owner role cannot be reassigned via this endpoint.',
      });
    }

    const rawOutlets = Array.isArray(req.body?.assignedOutletIds)
      ? req.body.assignedOutletIds
          .map((o: unknown) => String(o || '').trim().toLowerCase())
          .filter((o: string) => /^[a-z0-9_-]{2,64}$/.test(o))
      : undefined;

    const patchPayload: Record<string, any> = { role };
    if (rawOutlets !== undefined) {
      patchPayload.assignedOutletIds = rawOutlets;
      if (rawOutlets[0]) patchPayload.outletId = rawOutlets[0];
    }
    const requestedStatus = typeof req.body?.status === 'string' ? req.body.status.trim().toLowerCase() : '';
    if (requestedStatus === 'active' || requestedStatus === 'suspended') {
      patchPayload.status = requestedStatus;
    }

    const updated = await patchDoc(
      `organisations/${orgId}/members/${memberId}`,
      patchPayload,
      token
    );

    const targetUid = String(existingMember.userUid || '');
    if (targetUid && !targetUid.startsWith('invited_')) {
      await bumpDistributedAuthWatermark(targetUid);
      try {
        if (typeof (adminAuth as any).setCustomUserClaims === 'function') {
          const userRec = await adminAuth.getUser(targetUid).catch(() => null);
          const existingClaims = (userRec?.customClaims || {}) as Record<string, any>;
          await adminAuth.setCustomUserClaims(targetUid, {
            ...existingClaims,
            pbos_role: patchPayload.status === 'suspended' ? 'suspended' : role,
            pbos_org_id: orgId,
          });
        }
        if (patchPayload.status === 'suspended' && typeof (adminAuth as any).revokeRefreshTokens === 'function') {
          await adminAuth.revokeRefreshTokens(targetUid);
        }
      } catch (claimErr: any) {
        console.warn('[RBAC] Non-fatal custom claim / revocation sync warning:', claimErr?.message || claimErr);
      }
    }

    await logAudit({
      organisationId: orgId,
      ownerUid: req.user!.uid,
      actorUid: req.user!.uid,
      action: patchPayload.status === 'suspended' ? 'suspend_member' : 'update_member_role',
      entityType: 'organisation_member',
      entityId: memberId,
      metadata: patchPayload,
      idToken: token,
    });
    res.json(updated);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to update member role' });
  }
});

// Invite / Add Team Member (Owner only — supports all 7 PBOS non-owner roles + outlet assignment)
app.post('/api/v1/organisation/members', adminGovernanceRateLimiter, requireAuth, requireRole(['owner']), async (req: AuthRequest, res) => {
  try {
    const token = req.idToken!;
    const ownerUid = req.user!.uid;
    const orgId = req.organisationId!;
    const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
    const rawDisplayName = String(req.body?.displayName || '').trim();
    const normalizedRole = String(req.body?.role || '').trim().toLowerCase();
    const invitableRoles = [
      'administrator',
      'manager',
      'cashier',
      'kitchen_staff',
      'marketing_staff',
      'customer',
      'operator',
      'viewer',
    ];

    if (
      !normalizedEmail ||
      normalizedEmail.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizedEmail)
    ) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }
    if (!invitableRoles.includes(normalizedRole)) {
      return res.status(400).json({
        error: `Invalid role. Invited members must be assigned one of: ${invitableRoles.join(', ')}.`,
      });
    }

    const assignedOutletIds = Array.isArray(req.body?.assignedOutletIds)
      ? Array.from(
          new Set(
            req.body.assignedOutletIds
              .map((o: unknown) => String(o || '').trim().toLowerCase())
              .filter((o: string) => /^[a-z0-9_-]{2,64}$/.test(o))
          )
        )
      : req.body?.outletId && /^[a-z0-9_-]{2,64}$/.test(String(req.body.outletId).trim().toLowerCase())
        ? [String(req.body.outletId).trim().toLowerCase()]
        : ['valayapatty-main'];

    const existingMembers = await queryCollection<{ id: number; email?: string }>(
      `organisations/${orgId}`,
      'members',
      [{ field: 'ownerUid', op: 'EQUAL', value: ownerUid }],
      token
    );
    if (
      existingMembers.some(
        (m) => String(m.email || '').trim().toLowerCase() === normalizedEmail
      )
    ) {
      return res.status(409).json({
        error: `A workspace member with email ${normalizedEmail} already exists.`,
      });
    }

    const memberId = nextNumericId();
    const displayName = (rawDisplayName || normalizedEmail.split('@')[0] || 'Team Member').slice(0, 160);
    const newMember = {
      id: memberId,
      organisationId: orgId,
      ownerUid,
      userUid: `invited_${memberId}`,
      email: normalizedEmail,
      displayName,
      role: normalizedRole,
      outletId: assignedOutletIds[0] || 'valayapatty-main',
      assignedOutletIds,
      status: 'invited',
      createdAt: new Date().toISOString(),
    };

    await setDoc(`organisations/${orgId}/members/${memberId}`, newMember, token);
    await logAudit({
      organisationId: orgId,
      ownerUid,
      actorUid: ownerUid,
      action: 'invite_member',
      entityType: 'organisation_member',
      entityId: memberId,
      metadata: {
        email: newMember.email,
        role: newMember.role,
        outletId: newMember.outletId,
        assignedOutletIds: newMember.assignedOutletIds,
        status: newMember.status,
      },
      idToken: token,
    });
    res.status(201).json({ ok: true, member: newMember });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to invite team member' });
  }
});

// =============================================================================
// App 1: Namakkal Market — Facebook, Instagram & Ad Account (29188659877407279)
// App 2: Paanagam Messaging — WhatsApp Cloud API (2778182889262054)
// =============================================================================

const dataDeletionRecords = new Map<
  string,
  { confirmationCode: string; app: string; userId: string | null; requestedAt: string; status: string }
>();

function resolveMetaRedirectUri(_clientRedirectUri?: unknown): string {
  return resolveTrustedMetaRedirect(process.env);
}

// Permanent Meta Data Deletion Callback (supports both Namakkal Market & Paanagam Messaging signed_request)
app.post(
  ['/api/meta/data-deletion', '/api/meta/data-deletion/', '/api/v1/meta/data-deletion'],
  express.urlencoded({ extended: false }),
  (req, res) => {
    const signedRequest = String(req.body?.signed_request || req.query?.signed_request || '').trim();
    if (!signedRequest) {
      return res.status(400).json({ error: 'Malformed signed_request: signed_request is required.' });
    }
    const verified = verifyMetaSignedRequest({ signedRequest });
    if (!verified.valid) {
      return res.status(401).json({ error: 'Invalid signed_request signature.', detail: verified.reason });
    }
    const confirmationCode = `pgdel_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const statusRecord = {
      confirmationCode,
      app: verified.app || 'meta',
      userId: verified.payload?.user_id ? String(verified.payload.user_id) : null,
      requestedAt: new Date().toISOString(),
      status: 'completed',
    };
    dataDeletionRecords.set(confirmationCode, statusRecord);
    const statusUrl = `${PERMANENT_META_LEGAL_URLS.dataDeletionInstructions}?code=${encodeURIComponent(confirmationCode)}`;
    return res.json({
      url: statusUrl,
      confirmation_code: confirmationCode,
    });
  }
);

app.get(['/api/meta/data-deletion/status', '/api/v1/meta/data-deletion/status'], (req, res) => {
  const code = String(req.query.code || '').trim();
  const record = code ? dataDeletionRecords.get(code) : null;
  if (!record) {
    return res.status(404).json({ error: 'Data deletion confirmation code not found.' });
  }
  return res.json(record);
});

// Authorization code only; no token fragments, browser storage or wildcard target origins.
app.get(['/auth/meta/callback', '/auth/meta/callback/'], (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Meta authorization</title></head>
<body><p>Return to PBOS to finish authorization.</p><script>
(function () {
  var params = new URLSearchParams(window.location.search);
  var payload = { type: 'META_OAUTH_CALLBACK', code: params.get('code'), state: params.get('state'), error: params.get('error') };
  window.history.replaceState(null, '', window.location.pathname);
  if (window.opener) {
    window.opener.postMessage(payload, window.location.origin);
    window.close();
  }
})();
</script></body></html>`);
});

// Construct Namakkal Market Meta OAuth Provider URL (Facebook Login for Business Config ID 1445505124333564)
app.get('/api/v1/restaurants/:restaurantId/meta/oauth/url', requireAuth, requireRole(['owner', 'manager']), async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const metaAppId = resolveNamakkalMetaAppId();
    const metaConfigId = resolveNamakkalMetaConfigId();
    const metaBusinessId = resolveNamakkalMetaBusinessId();
    const redirectUri = resolveMetaRedirectUri();
    const hasAppSecret = Boolean((process.env.META_APP_SECRET || '').trim());
    if (!hasAppSecret) return res.status(503).json({ error: 'Meta OAuth app secret is not configured.' });
    const responseType = 'code';
    const state = await issuePbosMetaOAuthState(createFirestoreAdminPbosAdapter(), {
      uid, organisationId: req.organisationId!, restaurantId, appId: metaAppId, redirectUri,
    });

    // Strictly Namakkal Market FB/IG/Ads scopes (WhatsApp scopes belong to Paanagam Messaging App 2778182889262054)
    const scopes = [...NAMAKKAL_MARKET_META_CONFIG.scopes];

    const reauth = String(req.query.reauth || '').trim() === '1' || String(req.query.reauth || '').trim() === 'true';

    const params = new URLSearchParams({
      client_id: metaAppId,
      redirect_uri: redirectUri,
      state,
      response_type: responseType,
      scope: scopes.join(','),
    });
    if (metaConfigId) {
      params.set('config_id', metaConfigId);
    }
    if (reauth) {
      params.set('auth_type', 'rerequest');
    }

    const authUrl = `https://www.facebook.com/${NAMAKKAL_MARKET_META_CONFIG.graphApiVersion}/dialog/oauth?${params.toString()}`;
    res.json({
      url: authUrl,
      state,
      metaAppId,
      metaConfigId,
      metaBusinessId,
      redirectUri,
      responseType,
      hasAppSecret,
      legalUrls: PERMANENT_META_LEGAL_URLS,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to construct Meta OAuth URL' });
  }
});

// Configure Namakkal Market Meta App (29188659877407279) & linked Facebook / Instagram identities (never overwrites WhatsApp App)
app.post(
  '/api/v1/restaurants/:restaurantId/meta/configure',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const metaId = String(req.body?.metaId || resolveNamakkalMetaAppId()).trim();
      if (!/^[0-9A-Za-z_-]{5,64}$/.test(metaId)) {
        return res.status(400).json({ error: 'Enter a valid numeric or alphanumeric Meta ID.' });
      }

      const facebookPageId = String(
        req.body?.facebookPageId || process.env.FACEBOOK_PAGE_ID || NAMAKKAL_MARKET_META_CONFIG.facebookPageId
      ).trim();
      const facebookPageName = String(
        req.body?.facebookPageName || NAMAKKAL_MARKET_META_CONFIG.facebookPageName || restaurant.name
      ).trim();
      const instagramBusinessId = String(
        req.body?.instagramBusinessId ||
          process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID ||
          NAMAKKAL_MARKET_META_CONFIG.instagramBusinessAccountId
      ).trim();
      const rawIgHandle = String(
        req.body?.instagramHandle || NAMAKKAL_MARKET_META_CONFIG.instagramUsername
      ).trim();
      const instagramHandle = rawIgHandle.startsWith('@') ? rawIgHandle : `@${rawIgHandle}`;
      const metaConfigId = resolveNamakkalMetaConfigId();
      const metaBusinessId = resolveNamakkalMetaBusinessId();

      const nowIso = new Date().toISOString();
      const allInts = await queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'integrations',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      );

      const upsertMetaChannel = async (
        provider: 'facebook' | 'instagram',
        accountIdentity: string,
        permissions: string[],
        extraMeta: Record<string, any>
      ) => {
        const existing = allInts.find((i) => i.provider === provider);
        const prevMeta = (existing?.metadata || {}) as Record<string, any>;
        const nextMeta = {
          ...prevMeta,
          metaId,
          metaAppId: metaId,
          metaConfigId,
          metaBusinessId,
          metaIdConfigured: true,
          storageMode:
            prevMeta.storageMode === 'server_encrypted_aes256_gcm'
              ? 'server_encrypted_aes256_gcm'
              : 'configured_meta_id',
          ...extraMeta,
        };

        if (existing) {
          return patchDoc(
            `restaurants/${restaurantId}/integrations/${existing.id}`,
            {
              accountIdentity: accountIdentity.slice(0, 240),
              status: 'connected',
              permissions,
              lastSyncAt: nowIso,
              metadata: nextMeta,
              updatedAt: nowIso,
            },
            token
          );
        }

        const intId = nextNumericId();
        return setDoc(
          `restaurants/${restaurantId}/integrations/${intId}`,
          {
            id: intId,
            restaurantId,
            ownerUid: uid,
            provider,
            accountIdentity: accountIdentity.slice(0, 240),
            status: 'connected',
            permissions,
            lastSyncAt: nowIso,
            tokenExpiresAt: null,
            metadata: nextMeta,
            updatedAt: nowIso,
          },
          token
        );
      };

      const [updatedFb, updatedIg] = await Promise.all([
        upsertMetaChannel(
          'facebook',
          `${facebookPageName} (Page ${facebookPageId})`,
          ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'read_insights', 'ads_read'],
          { facebookPageId, facebookPageName }
        ),
        upsertMetaChannel(
          'instagram',
          `${instagramHandle} (IG ${instagramBusinessId})`,
          ['instagram_basic', 'instagram_content_publish', 'instagram_manage_insights', 'pages_show_list'],
          { instagramBusinessId, instagramHandle, instagramUsername: instagramHandle }
        ),
      ]);

      await logAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'integration.configured.meta',
        entityType: 'integration',
        entityId: metaId,
        metadata: {
          metaId,
          metaConfigId,
          metaBusinessId,
          facebookPageId,
          facebookPageName,
          instagramBusinessId,
          instagramHandle,
        },
        idToken: token,
      });

      res.json({
        configured: true,
        metaId,
        metaConfigId,
        metaBusinessId,
        facebook: updatedFb,
        instagram: updatedIg,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to save Meta configuration' });
    }
  }
);

// Exchange Namakkal Market Meta OAuth code/token, discover Pages, IG Business & Ad Accounts, and vault in AES-256-GCM
app.post(
  '/api/v1/restaurants/:restaurantId/meta/oauth/exchange',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const metaId = resolveNamakkalMetaAppId();
      const metaConfigId = resolveNamakkalMetaConfigId();
      const metaBusinessId = resolveNamakkalMetaBusinessId();
      const redirectUri = resolveMetaRedirectUri();
      const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
      if (req.body?.accessToken || (req.body?.metaId && String(req.body.metaId) !== metaId)) {
        return res.status(400).json({ error: 'Use the dedicated server-authorized Meta code flow.' });
      }
      let accessToken = '';
      if (code) {
        const validState = await consumePbosMetaOAuthState(createFirestoreAdminPbosAdapter(), req.body?.state, {
          uid, organisationId: req.organisationId!, restaurantId, appId: metaId, redirectUri,
        });
        if (!validState) return res.status(403).json({ error: 'Meta OAuth state is missing, expired, replayed or mismatched.' });
      } else if (req.body?.useServerSystemToken === true && req.memberRole === 'owner') {
        accessToken = String(process.env.META_ACCESS_TOKEN || '').trim();
      }

      if (code && !accessToken) {
        const appSecret = (process.env.META_APP_SECRET || '').trim();
        if (!appSecret) {
          return res.status(400).json({
            error:
              'META_APP_SECRET is not set on the server. Add META_APP_SECRET in environment secrets or authorize via token flow.',
          });
        }

        const tokenParams = new URLSearchParams({
          client_id: metaId,
          redirect_uri: redirectUri,
          client_secret: appSecret,
          code,
        });
        const tokenRes = await fetch(
          `https://graph.facebook.com/${NAMAKKAL_MARKET_META_CONFIG.graphApiVersion}/oauth/access_token?${tokenParams.toString()}`
        );
        const tokenJson: any = await tokenRes.json().catch(() => ({}));
        if (!tokenRes.ok || !tokenJson.access_token) {
          return res.status(400).json({
            error:
              'Meta Graph API rejected authorization code exchange. Verify app credentials and callback URL.',
          });
        }
        accessToken = String(tokenJson.access_token);
      }

      if (!accessToken) {
        return res.status(400).json({ error: 'Meta OAuth authorization code or owner-approved server token is required.' });
      }

      const exchangeSecret = (process.env.META_APP_SECRET || '').trim();
      if (exchangeSecret && metaId) {
        try {
          const longLivedParams = new URLSearchParams({
            grant_type: 'fb_exchange_token',
            client_id: metaId,
            client_secret: exchangeSecret,
            fb_exchange_token: accessToken,
          });
          const llRes = await fetch(
            `https://graph.facebook.com/${NAMAKKAL_MARKET_META_CONFIG.graphApiVersion}/oauth/access_token?${longLivedParams.toString()}`
          );
          const llJson: any = await llRes.json().catch(() => ({}));
          if (llRes.ok && typeof llJson?.access_token === 'string' && llJson.access_token.trim()) {
            accessToken = llJson.access_token.trim();
          }
        } catch {
          // Continue with valid direct/short-lived token if exchange unavailable
        }
      }

      // Check the token against the configured marketing app before writing any credentials.
      if (!exchangeSecret) return res.status(503).json({ error: 'Meta app verification unavailable.' });
      const debug = new URL(`https://graph.facebook.com/${NAMAKKAL_MARKET_META_CONFIG.graphApiVersion}/debug_token`);
      debug.searchParams.set('input_token', accessToken);
      const debugRes = await fetch(debug, { headers: { Authorization: `Bearer ${metaId}|${exchangeSecret}` } });
      const evidence = (await debugRes.json().catch(() => ({})))?.data;
      if (!debugRes.ok || evidence?.is_valid !== true || String(evidence.app_id) !== metaId) {
        return res.status(401).json({ error: 'Meta token does not belong to the configured marketing application.' });
      }
      const verifiedScopes: string[] = Array.isArray(evidence.scopes) ? evidence.scopes.filter((scope: unknown) => typeof scope === 'string') : [];
      if (!verifiedScopes.includes('pages_show_list') && !verifiedScopes.includes('pages_read_engagement')) {
        return res.status(403).json({ error: 'Meta Page permissions could not be verified.' });
      }
      const meRes = await fetch(
        `https://graph.facebook.com/${NAMAKKAL_MARKET_META_CONFIG.graphApiVersion}/me?fields=id,name,instagram_business_account{id,username}&access_token=${encodeURIComponent(accessToken)}`
      );
      const meJson: any = await meRes.json().catch(() => ({}));
      if (!meRes.ok || meJson?.error) {
        const basicMeRes = await fetch(
          `https://graph.facebook.com/${NAMAKKAL_MARKET_META_CONFIG.graphApiVersion}/me?fields=id,name&access_token=${encodeURIComponent(accessToken)}`
        );
        const basicMeJson: any = await basicMeRes.json().catch(() => ({}));
        if (!basicMeRes.ok || basicMeJson?.error) {
          return res.status(401).json({
            error:
              'Meta Graph API rejected the access token.',
          });
        }
        meJson.id = basicMeJson.id;
        meJson.name = basicMeJson.name;
        delete meJson.error;
      }

      const [pagesRes, adAccountDiscovery] = await Promise.all([
        fetch(
          `https://graph.facebook.com/${NAMAKKAL_MARKET_META_CONFIG.graphApiVersion}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&access_token=${encodeURIComponent(accessToken)}`
        ),
        discoverMetaAdAccounts({
          accessToken,
          businessId: metaBusinessId,
          graphVersion: NAMAKKAL_MARKET_META_CONFIG.graphApiVersion,
        }),
      ]);
      const pagesJson: any = await pagesRes.json().catch(() => ({}));
      const pages: Array<any> = Array.isArray(pagesJson?.data) ? pagesJson.data : [];
      // Never replace a saved Page with the first unrelated authorized account.
      const previousRows = await queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`, 'integrations',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }], token
      );
      const savedPageId = String(previousRows.find(row => row.provider === 'facebook')?.metadata?.facebookPageId || '').trim();
      const configuredPageId = savedPageId || String(process.env.FACEBOOK_PAGE_ID || NAMAKKAL_MARKET_META_CONFIG.facebookPageId).trim();
      const primaryPage = pages.find(p => String(p.id) === configuredPageId);
      if (!pagesRes.ok || !primaryPage || !primaryPage.access_token || String(primaryPage.id) === metaId) {
        return res.status(409).json({ error: 'The existing Facebook Page could not be verified. Existing credentials were preserved.' });
      }
      const igAccount = primaryPage.instagram_business_account || null;
      const savedIgId = String(previousRows.find(row => row.provider === 'instagram')?.metadata?.instagramBusinessId || '').trim();
      if (savedIgId && String(igAccount?.id || '') !== savedIgId) {
        return res.status(409).json({ error: 'The existing Instagram account could not be verified. Existing credentials were preserved.' });
      }
      const nowIso = new Date().toISOString();
      const expiry = Number(evidence.expires_at);
      if (!Number.isFinite(expiry) || expiry < 0 || (expiry > 0 && expiry * 1000 <= Date.now())) {
        return res.status(401).json({ error: 'Meta token expiry could not be verified.' });
      }
      const expiresAtIso = expiry === 0 ? null : new Date(expiry * 1000).toISOString();
      const scopeStr = verifiedScopes.join(',');

      const encrypted = encryptCredential({
        accessToken,
        pageAccessToken: primaryPage?.access_token ? String(primaryPage.access_token) : null,
        metaId,
        metaConfigId,
        metaBusinessId,
        metaUserId: String(meJson.id || ''),
        metaUserName: String(meJson.name || ''),
        pageId: primaryPage?.id ? String(primaryPage.id) : configuredPageId,
        instagramBusinessId: igAccount?.id ? String(igAccount.id) : null,
        adAccountId: adAccountDiscovery.primaryAdAccount?.id || null,
        adAccountName: adAccountDiscovery.primaryAdAccount?.name || null,
      });

      await setDoc(
        `restaurants/${restaurantId}/credentials/meta`,
        {
          restaurantId,
          ownerUid: uid,
          provider: 'meta',
          encryptedPayload: encrypted.encryptedPayload,
          iv: encrypted.iv,
          authTag: encrypted.authTag,
          tokenScope: scopeStr,
          expiresAt: expiresAtIso,
          updatedAt: nowIso,
        },
        token
      );

      const allInts = await queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'integrations',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      );

      const fbExisting = allInts.find((i) => i.provider === 'facebook');
      const igExisting = allInts.find((i) => i.provider === 'instagram');

      const resolvedPageId = primaryPage?.id ? String(primaryPage.id) : configuredPageId;
      const resolvedPageName = primaryPage?.name || NAMAKKAL_MARKET_META_CONFIG.facebookPageName;
      const resolvedIgId = igAccount?.id ? String(igAccount.id) : null;
      const resolvedIgUsername = igAccount?.username
        ? `@${igAccount.username}`
        : NAMAKKAL_MARKET_META_CONFIG.instagramUsername;

      const fbLabel = `${resolvedPageName} (Page ${resolvedPageId})`;
      const igLabel = resolvedIgId ? `${resolvedIgUsername} (IG ${resolvedIgId})` : 'No verified Instagram account';

      if (fbExisting) {
        await patchDoc(
          `restaurants/${restaurantId}/integrations/${fbExisting.id}`,
          {
            accountIdentity: fbLabel.slice(0, 240),
            status: 'connected',
            permissions: verifiedScopes,
            lastSyncAt: nowIso,
            tokenExpiresAt: expiresAtIso,
            metadata: {
              ...(fbExisting.metadata || {}),
              metaId,
              metaAppId: metaId,
              metaConfigId,
              metaBusinessId,
              metaIdConfigured: true,
              facebookPageId: resolvedPageId,
              facebookPageName: resolvedPageName,
              adAccountId: adAccountDiscovery.primaryAdAccount?.id || null,
              adAccountName: adAccountDiscovery.primaryAdAccount?.name || null,
              discoveredAdAccounts: adAccountDiscovery.adAccounts.map((a) => ({
                id: a.id,
                name: a.name,
                currency: a.currency,
              })),
              storageMode: 'server_encrypted_aes256_gcm',
              lastOAuthExchangeAt: nowIso,
              lastVerifiedAt: nowIso,
            },
            updatedAt: nowIso,
          },
          token
        );
      }

      if (igExisting) {
        await patchDoc(
          `restaurants/${restaurantId}/integrations/${igExisting.id}`,
          {
            accountIdentity: igLabel.slice(0, 240),
            status: resolvedIgId ? 'connected' : 'disconnected',
            permissions: resolvedIgId ? verifiedScopes.filter(scope => scope.startsWith('instagram_') || scope === 'pages_show_list') : [],
            lastSyncAt: nowIso,
            tokenExpiresAt: expiresAtIso,
            metadata: {
              ...(igExisting.metadata || {}),
              metaId,
              metaAppId: metaId,
              metaConfigId,
              metaBusinessId,
              metaIdConfigured: true,
              instagramBusinessId: resolvedIgId,
              instagramHandle: resolvedIgUsername,
              instagramUsername: resolvedIgUsername,
              storageMode: 'server_encrypted_aes256_gcm',
              lastOAuthExchangeAt: nowIso,
              lastVerifiedAt: resolvedIgId ? nowIso : null,
            },
            updatedAt: nowIso,
          },
          token
        );
      }

      await logAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'integration.oauth_connected.meta',
        entityType: 'integration',
        entityId: metaId,
        metadata: {
          metaId,
          metaConfigId,
          metaUserName: meJson.name || null,
          discoveredPages: pages.length,
          facebookPageId: resolvedPageId,
          instagramBusinessId: resolvedIgId,
          adAccountId: adAccountDiscovery.primaryAdAccount?.id || null,
          discoveredAdAccountsCount: adAccountDiscovery.adAccounts.length,
        },
        idToken: token,
      });

      res.json({
        connected: true,
        metaId,
        metaConfigId,
        metaBusinessId,
        metaUser: { id: meJson.id, name: meJson.name },
        discoveredPagesCount: pages.length,
        facebookIdentity: fbLabel,
        instagramIdentity: igLabel,
        adAccountId: adAccountDiscovery.primaryAdAccount?.id || null,
        adAccountName: adAccountDiscovery.primaryAdAccount?.name || null,
        adAccounts: adAccountDiscovery.adAccounts,
      });
    } catch (error: any) {
      res.status(500).json({ error: 'Meta OAuth token exchange failed. Existing authorization may require verification.' });
    }
  }
);

// Namakkal Market Meta Business Suite & Graph API Live Diagnostics (strictly separated from WhatsApp App)
app.get('/api/v1/restaurants/:restaurantId/meta/diagnostics', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const [allInts, credDoc] = await Promise.all([
      queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'integrations',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      ),
      getDoc<Record<string, any>>(`restaurants/${restaurantId}/credentials/meta`, token),
    ]);

    const fbInt = allInts.find((i) => i.provider === 'facebook');
    const igInt = allInts.find((i) => i.provider === 'instagram');
    const waInt = allInts.find((i) => i.provider === 'whatsapp');
    const configuredMetaId = String(
      fbInt?.metadata?.metaId || igInt?.metadata?.metaId || resolveNamakkalMetaAppId()
    );
    const metaConfigId = resolveNamakkalMetaConfigId();
    const metaBusinessId = resolveNamakkalMetaBusinessId();
    const redirectUri = resolveMetaRedirectUri(req.query.redirectUri);
    const hasAppSecret = Boolean((process.env.META_APP_SECRET || '').trim());

    let decryptedToken: string | null = null;
    let vaultAdAccountId: string | null = fbInt?.metadata?.adAccountId ? String(fbInt.metadata.adAccountId) : null;
    let vaultAdAccountName: string | null = fbInt?.metadata?.adAccountName ? String(fbInt.metadata.adAccountName) : null;
    let vaultIntegrity: 'verified' | 'missing' | 'corrupted' = 'missing';
    if (credDoc) {
      try {
        const dec = decryptCredential<{
          accessToken?: string;
          adAccountId?: string | null;
          adAccountName?: string | null;
        }>(
          credDoc.encryptedPayload,
          credDoc.iv,
          credDoc.authTag
        );
        if (dec.accessToken) {
          decryptedToken = dec.accessToken;
          vaultIntegrity = 'verified';
          if (dec.adAccountId) vaultAdAccountId = String(dec.adAccountId);
          if (dec.adAccountName) vaultAdAccountName = String(dec.adAccountName);
        } else {
          vaultIntegrity = 'corrupted';
        }
      } catch {
        vaultIntegrity = 'corrupted';
      }
    } else if ((process.env.META_ACCESS_TOKEN || '').trim()) {
      decryptedToken = process.env.META_ACCESS_TOKEN!.trim();
      vaultIntegrity = 'verified';
    }

    const facebookPageId = String(
      fbInt?.metadata?.facebookPageId || process.env.FACEBOOK_PAGE_ID || NAMAKKAL_MARKET_META_CONFIG.facebookPageId
    );
    const instagramBusinessId = String(
      igInt?.metadata?.instagramBusinessId ||
        process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID ||
        NAMAKKAL_MARKET_META_CONFIG.instagramBusinessAccountId
    );

    const liveProbes: Array<{
      id: string;
      label: string;
      endpoint: string;
      status: 'pass' | 'warning' | 'fail' | 'skipped';
      httpStatus: number | null;
      detail: string;
    }> = [
      {
        id: 'meta_id_config',
        label: 'Namakkal Market Meta App Configuration',
        endpoint: `META_APP_ID (${configuredMetaId}) · Config ID ${metaConfigId}`,
        status: configuredMetaId ? 'pass' : 'fail',
        httpStatus: 200,
        detail: `App ${configuredMetaId} (Business ${metaBusinessId}) linked to Facebook Page ${facebookPageId} & Instagram ${instagramBusinessId}. Isolated from Paanagam Messaging WhatsApp App (${resolveWhatsappMetaAppId()}).`,
      },
    ];

    let adAccountResult: Awaited<ReturnType<typeof discoverMetaAdAccounts>> = {
      adAccounts: vaultAdAccountId
        ? [
            {
              id: vaultAdAccountId,
              accountId: vaultAdAccountId.replace(/^act_/i, ''),
              name: vaultAdAccountName || `Ad Account ${vaultAdAccountId}`,
              accountStatus: null,
              currency: null,
              source: 'me_adaccounts',
            },
          ]
        : [],
      primaryAdAccount: vaultAdAccountId
        ? {
            id: vaultAdAccountId,
            accountId: vaultAdAccountId.replace(/^act_/i, ''),
            name: vaultAdAccountName || `Ad Account ${vaultAdAccountId}`,
            accountStatus: null,
            currency: null,
            source: 'me_adaccounts',
          }
        : null,
      error: null,
    };

    if (decryptedToken) {
      const [graphMeRes, discoveredAds] = await Promise.all([
        fetch(
          `https://graph.facebook.com/${NAMAKKAL_MARKET_META_CONFIG.graphApiVersion}/me?fields=id,name&access_token=${encodeURIComponent(decryptedToken)}`
        ),
        discoverMetaAdAccounts({
          accessToken: decryptedToken,
          businessId: metaBusinessId,
          graphVersion: NAMAKKAL_MARKET_META_CONFIG.graphApiVersion,
        }),
      ]);
      const graphMeJson: any = await graphMeRes.json().catch(() => ({}));
      const isSessionInvalid =
        !graphMeRes.ok &&
        (Number(graphMeJson?.error?.code) === 190 ||
          /error validating access token|session is invalid|user logged out|session has expired/i.test(
            String(graphMeJson?.error?.message || '')
          ));
      liveProbes.push({
        id: 'graph_me',
        label: `Meta Graph ${NAMAKKAL_MARKET_META_CONFIG.graphApiVersion} Identity Probe`,
        endpoint: `https://graph.facebook.com/${NAMAKKAL_MARKET_META_CONFIG.graphApiVersion}/me`,
        status: graphMeRes.ok ? 'pass' : isSessionInvalid ? 'warning' : 'fail',
        httpStatus: graphMeRes.status,
        detail: graphMeRes.ok
          ? `Verified Graph user/system user ${graphMeJson.name || graphMeJson.id}`
          : isSessionInvalid
            ? 'Meta OAuth session expired. Click "Re-authenticate OAuth" or refresh META_ACCESS_TOKEN.'
            : graphMeJson?.error?.message || `HTTP ${graphMeRes.status}`,
      });

      if (discoveredAds.adAccounts.length > 0) {
        adAccountResult = discoveredAds;
      }
      liveProbes.push({
        id: 'meta_ad_account',
        label: 'Authorized Ad Account Auto-Discovery',
        endpoint: `https://graph.facebook.com/${NAMAKKAL_MARKET_META_CONFIG.graphApiVersion}/me/adaccounts`,
        status: adAccountResult.primaryAdAccount ? 'pass' : 'warning',
        httpStatus: graphMeRes.ok ? 200 : graphMeRes.status,
        detail: adAccountResult.primaryAdAccount
          ? `Discovered ${adAccountResult.adAccounts.length} authorized Ad Account(s); primary: ${adAccountResult.primaryAdAccount.id} (${adAccountResult.primaryAdAccount.name}).`
          : adAccountResult.error || 'No authorized Ad Accounts returned for current token.',
      });
    } else {
      liveProbes.push({
        id: 'graph_me',
        label: `Meta Graph ${NAMAKKAL_MARKET_META_CONFIG.graphApiVersion} OAuth Token Vault`,
        endpoint: `restaurants/${restaurantId}/credentials/meta`,
        status: 'warning',
        httpStatus: null,
        detail:
          'Configure META_ACCESS_TOKEN on the server or authorize via Meta Business Login (Config ID 1445505124333564) to activate live publishing & Ad Account discovery.',
      });
    }

    res.json({
      checkedAt: new Date().toISOString(),
      configuredMetaId,
      metaConfigId,
      metaBusinessId,
      facebookPageId,
      instagramBusinessId,
      adAccountId: adAccountResult.primaryAdAccount?.id || null,
      adAccountName: adAccountResult.primaryAdAccount?.name || null,
      adAccounts: adAccountResult.adAccounts,
      permissions: Array.isArray(fbInt?.permissions) && fbInt.permissions.length > 0
        ? fbInt.permissions
        : [...NAMAKKAL_MARKET_META_CONFIG.scopes],
      hasAppSecret,
      hasServerSystemToken: Boolean((process.env.META_ACCESS_TOKEN || '').trim()),
      redirectUri,
      facebookStatus: fbInt?.status || 'disconnected',
      facebookIdentity: fbInt?.accountIdentity || `${NAMAKKAL_MARKET_META_CONFIG.facebookPageName} (Page ${facebookPageId})`,
      instagramStatus: igInt?.status || 'disconnected',
      instagramIdentity: igInt?.accountIdentity || `${NAMAKKAL_MARKET_META_CONFIG.instagramUsername} (IG ${instagramBusinessId})`,
      whatsappStatus: waInt?.status || 'disconnected',
      whatsappIdentity: waInt?.accountIdentity || `${PAANAGAM_WHATSAPP_CONFIG.displayNumber} · App ${resolveWhatsappMetaAppId()}`,
      legalUrls: PERMANENT_META_LEGAL_URLS,
      vault: {
        present: Boolean(credDoc || (process.env.META_ACCESS_TOKEN || '').trim()),
        integrity: vaultIntegrity,
        storageMode: String(
          fbInt?.metadata?.storageMode ||
            ((process.env.META_ACCESS_TOKEN || '').trim() ? 'server_env_system_user_token' : 'preset_meta_id_pending_oauth')
        ),
        expiresAt: credDoc?.expiresAt || null,
        updatedAt: credDoc?.updatedAt || null,
      },
      liveProbes,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to run Meta diagnostics' });
  }
});

// List authorized Facebook Pages & linked Instagram Business accounts from vaulted Meta OAuth token or META_ACCESS_TOKEN
app.get('/api/v1/restaurants/:restaurantId/meta/pages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const [allInts, credDoc] = await Promise.all([
      queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'integrations',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      ),
      getDoc<Record<string, any>>(`restaurants/${restaurantId}/credentials/meta`, token),
    ]);

    const fbInt = allInts.find((i) => i.provider === 'facebook');
    const igInt = allInts.find((i) => i.provider === 'instagram');
    const linkedFacebookPageId = String(
      fbInt?.metadata?.facebookPageId || process.env.FACEBOOK_PAGE_ID || NAMAKKAL_MARKET_META_CONFIG.facebookPageId
    );
    const linkedInstagramBusinessId = String(
      igInt?.metadata?.instagramBusinessId ||
        process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID ||
        NAMAKKAL_MARKET_META_CONFIG.instagramBusinessAccountId
    );

    let effectiveMetaToken = (process.env.META_ACCESS_TOKEN || '').trim();
    let vaultedPageAccessToken: string | null = null;
    if (credDoc) {
      try {
        const decrypted = decryptCredential<{
          accessToken?: string;
          pageAccessToken?: string | null;
        }>(
          credDoc.encryptedPayload,
          credDoc.iv,
          credDoc.authTag
        );
        if (decrypted.accessToken) effectiveMetaToken = decrypted.accessToken.trim();
        if (decrypted.pageAccessToken) vaultedPageAccessToken = decrypted.pageAccessToken.trim();
      } catch {
        if (!effectiveMetaToken) {
          return res.json({
            hasVaultToken: false,
            pages: [],
            linkedFacebookPageId,
            linkedInstagramBusinessId,
            notice: 'Stored Meta OAuth credentials could not be decrypted. Please re-authenticate via Meta OAuth.',
          });
        }
      }
    }

    const pagesResult = await fetchAuthorizedMetaPages({
      accessToken: effectiveMetaToken || null,
      pageAccessToken: vaultedPageAccessToken,
      linkedPageId: linkedFacebookPageId,
      graphVersion: NAMAKKAL_MARKET_META_CONFIG.graphApiVersion,
      includePageAccessToken: false,
    });

    if (pagesResult.tokenType === 'none') {
      return res.json({
        hasVaultToken: false,
        pages: [],
        linkedFacebookPageId,
        linkedInstagramBusinessId,
        notice: pagesResult.notice,
      });
    }

    if (!pagesResult.ok) {
      return res.status(pagesResult.httpStatus).json({
        code: pagesResult.code,
        sessionExpired: pagesResult.sessionExpired,
        error: pagesResult.error || 'Meta Graph API could not list Facebook Pages.',
      });
    }

    const pages = pagesResult.pages.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      instagramBusinessAccount: p.instagramBusinessAccount,
    }));

    res.json({
      hasVaultToken: true,
      tokenType: pagesResult.tokenType,
      pages,
      linkedFacebookPageId,
      linkedInstagramBusinessId,
      notice: pagesResult.notice,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to fetch Meta Pages.' });
  }
});

// Select / re-link a specific authorized Facebook Page and its linked Instagram Business Account
app.post(
  '/api/v1/restaurants/:restaurantId/meta/pages/select',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const requestedPageId = String(req.body?.pageId || '').trim();
      if (!/^[0-9]{4,40}$/.test(requestedPageId)) {
        return res.status(400).json({ error: 'A valid numeric Facebook Page ID is required.' });
      }

      const credDoc = await getDoc<Record<string, any>>(
        `restaurants/${restaurantId}/credentials/meta`,
        token
      );

      if (!credDoc || credDoc.ownerUid !== uid || Number(credDoc.restaurantId) !== restaurantId ||
          credDoc.provider !== 'meta' || !credDoc.encryptedPayload || !credDoc.iv || !credDoc.authTag) {
        return res.status(409).json({ error: 'Verified Meta OAuth credential required; reconnect first.' });
      }
      let decrypted: Record<string, any>;
      try {
        decrypted = decryptCredential<Record<string, any>>(credDoc.encryptedPayload, credDoc.iv, credDoc.authTag);
      } catch {
        return res.status(409).json({ error: 'Meta credential unavailable; reconnect first.' });
      }
      if (decrypted.phoneNumberId || decrypted.wabaId || decrypted.whatsappMetaAppId ||
          (decrypted.provider && decrypted.provider !== 'meta')) {
        return res.status(409).json({ error: 'Invalid social credential; reconnect Meta OAuth.' });
      }

      const accessToken = String(decrypted.accessToken || '').trim();
      const vaultedPageToken = String(decrypted.pageAccessToken || '').trim() || null;
      if (!accessToken && !vaultedPageToken) {
        return res.status(400).json({ error: 'Meta user/system access token missing. Please re-authenticate.' });
      }

      const pagesResult = await fetchAuthorizedMetaPages({
        accessToken: accessToken || null,
        pageAccessToken: vaultedPageToken,
        linkedPageId: requestedPageId,
        graphVersion: NAMAKKAL_MARKET_META_CONFIG.graphApiVersion,
        includePageAccessToken: true,
      });

      if (!pagesResult.ok) {
        return res.status(400).json({
          error: pagesResult.error || 'Meta Graph API rejected page listing. Re-authenticate via Meta OAuth.',
        });
      }

      const selectedPage = pagesResult.pages.find((p) => String(p.id) === requestedPageId);
      if (!selectedPage) {
        return res.status(404).json({
          error: 'Selected Facebook Page was not found in your authorized Meta Pages list. Re-authenticate to grant access.',
        });
      }

      const igAccount = selectedPage.instagramBusinessAccount || null;
      const nowIso = new Date().toISOString();
      const metaId = String(decrypted.metaId || resolveNamakkalMetaAppId());

      // Only a token returned for the selected Page, or the tenant's original
      // user/system grant, may be retained. Never carry the old Page token forward.
      const selectedPageToken = String(selectedPage.accessToken || '').trim() || null;
      if (!selectedPageToken && !accessToken) {
        return res.status(409).json({ error: 'No current grant for selected Page; reconnect Meta OAuth.' });
      }
      const updatedEncrypted = encryptCredential({
        ...decrypted,
        accessToken: accessToken || null,
        pageAccessToken: selectedPageToken,
        pageId: String(selectedPage.id),
        facebookPageId: String(selectedPage.id),
        pageName: String(selectedPage.name || ''),
        facebookPageName: String(selectedPage.name || ''),
        instagramBusinessId: igAccount?.id ? String(igAccount.id) : null,
        instagramHandle: igAccount?.username ? `@${igAccount.username}` : null,
      });

      await setDoc(
        `restaurants/${restaurantId}/credentials/meta`,
        {
          ...(credDoc || { restaurantId, ownerUid: uid, provider: 'meta', tokenScope: NAMAKKAL_MARKET_META_CONFIG.scopes.join(',') }),
          encryptedPayload: updatedEncrypted.encryptedPayload,
          iv: updatedEncrypted.iv,
          authTag: updatedEncrypted.authTag,
          updatedAt: nowIso,
        },
        token
      );

      const allInts = await queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'integrations',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      );
      const fbExisting = allInts.find((i) => i.provider === 'facebook');
      const igExisting = allInts.find((i) => i.provider === 'instagram');

      const fbLabel = `${selectedPage.name} (Page ${selectedPage.id})`;
      const igLabel = igAccount?.username
        ? `@${igAccount.username} (IG ${igAccount.id})`
        : igAccount?.id
          ? `IG Business ${igAccount.id}`
          : `No Instagram linked to ${selectedPage.name}`;

      if (fbExisting) {
        await patchDoc(
          `restaurants/${restaurantId}/integrations/${fbExisting.id}`,
          {
            accountIdentity: fbLabel.slice(0, 240),
            status: 'connected',
            permissions: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'read_insights'],
            lastSyncAt: nowIso,
            tokenExpiresAt: credDoc?.expiresAt || null,
            metadata: {
              ...(fbExisting.metadata || {}),
              metaId,
              metaAppId: metaId,
              metaIdConfigured: true,
              facebookPageId: String(selectedPage.id),
              facebookPageName: String(selectedPage.name || restaurant.name),
              storageMode: 'server_encrypted_aes256_gcm',
              lastPageLinkedAt: nowIso,
            },
            updatedAt: nowIso,
          },
          token
        );
      }

      if (igExisting) {
        await patchDoc(
          `restaurants/${restaurantId}/integrations/${igExisting.id}`,
          {
            accountIdentity: igLabel.slice(0, 240),
            status: igAccount?.id ? 'connected' : 'disconnected',
            permissions: igAccount?.id
              ? ['instagram_basic', 'instagram_content_publish', 'instagram_manage_insights', 'pages_show_list']
              : [],
            lastSyncAt: nowIso,
            tokenExpiresAt: igAccount?.id ? credDoc?.expiresAt || null : null,
            metadata: {
              ...(igExisting.metadata || {}),
              metaId,
              metaAppId: metaId,
              metaIdConfigured: true,
              instagramBusinessId: igAccount?.id ? String(igAccount.id) : null,
              instagramHandle: igAccount?.username ? `@${igAccount.username}` : null,
              storageMode: 'server_encrypted_aes256_gcm',
              lastPageLinkedAt: nowIso,
            },
            updatedAt: nowIso,
          },
          token
        );
      }

      await logAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'integration.relinked_page.meta',
        entityType: 'integration',
        entityId: String(selectedPage.id),
        metadata: {
          facebookPageId: String(selectedPage.id),
          facebookPageName: String(selectedPage.name || ''),
          instagramBusinessId: igAccount?.id ? String(igAccount.id) : null,
          instagramHandle: igAccount?.username ? `@${igAccount.username}` : null,
        },
        idToken: token,
      });

      res.json({
        linked: true,
        facebookPageId: String(selectedPage.id),
        facebookIdentity: fbLabel,
        instagramBusinessId: igAccount?.id ? String(igAccount.id) : null,
        instagramIdentity: igLabel,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to link Facebook Page.' });
    }
  }
);

// Fetch live Meta Graph API reach, engagement, and follower growth for Namakkal Market Facebook Page & Instagram Business
app.get('/api/v1/restaurants/:restaurantId/meta/account-metrics', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const windowDays = normalizeMetaMetricsWindowDays(req.query.days);

    const [allInts, credDoc] = await Promise.all([
      queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'integrations',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      ),
      getDoc<Record<string, any>>(`restaurants/${restaurantId}/credentials/meta`, token),
    ]);

    const fbInt = allInts.find((i) => i.provider === 'facebook');
    const igInt = allInts.find((i) => i.provider === 'instagram');

    let decrypted: {
      accessToken?: string;
      pageAccessToken?: string;
      pageId?: string;
      instagramBusinessId?: string;
    } = {};

    if (credDoc) {
      try {
        decrypted = decryptCredential(credDoc.encryptedPayload, credDoc.iv, credDoc.authTag);
      } catch {
        decrypted = {};
      }
    }

    const fallbackSystemToken = (process.env.META_ACCESS_TOKEN || '').trim() || null;
    const facebookPageId =
      (fbInt?.metadata?.facebookPageId ? String(fbInt.metadata.facebookPageId) : null) ||
      (decrypted.pageId ? String(decrypted.pageId) : null) ||
      (process.env.FACEBOOK_PAGE_ID || NAMAKKAL_MARKET_META_CONFIG.facebookPageId);
    const instagramBusinessId =
      (igInt?.metadata?.instagramBusinessId ? String(igInt.metadata.instagramBusinessId) : null) ||
      (decrypted.instagramBusinessId ? String(decrypted.instagramBusinessId) : null) ||
      (process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID || NAMAKKAL_MARKET_META_CONFIG.instagramBusinessAccountId);

    const report = await fetchMetaAccountMetrics({
      userAccessToken: decrypted.accessToken || fallbackSystemToken,
      pageAccessToken: decrypted.pageAccessToken || null,
      facebookPageId,
      facebookPageName: fbInt?.metadata?.facebookPageName
        ? String(fbInt.metadata.facebookPageName)
        : fbInt?.accountIdentity
          ? String(fbInt.accountIdentity)
          : NAMAKKAL_MARKET_META_CONFIG.facebookPageName,
      instagramBusinessId,
      instagramHandle: igInt?.metadata?.instagramHandle
        ? String(igInt.metadata.instagramHandle)
        : igInt?.accountIdentity
          ? String(igInt.accountIdentity)
          : NAMAKKAL_MARKET_META_CONFIG.instagramUsername,
      windowDays,
    });

    res.json(report);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load Meta account metrics.' });
  }
});

// Configure Paanagam Messaging WhatsApp Business Cloud API (App 2778182889262054 — strictly isolated from Namakkal Market Meta App)
app.post(
  '/api/v1/restaurants/:restaurantId/whatsapp/configure',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rawPhoneId = String(req.body?.phoneNumberId || '').trim();
      const rawWabaId = String(req.body?.wabaId || '').trim();
      if (rawPhoneId && isObsoleteWhatsappAssetId(rawPhoneId)) {
        return res.status(400).json({
          error: `WhatsApp Phone Number ID "${rawPhoneId}" is obsolete/unapproved and is blocked. Use ${PAANAGAM_WHATSAPP_CONFIG.phoneNumberId}.`,
        });
      }
      if (rawWabaId && isObsoleteWhatsappAssetId(rawWabaId)) {
        return res.status(400).json({
          error: `WhatsApp Business Account (WABA) ID "${rawWabaId}" is obsolete/unapproved and is blocked. Use ${PAANAGAM_WHATSAPP_CONFIG.wabaId}.`,
        });
      }

      const displayPhoneNumber = String(
        req.body?.displayPhoneNumber || process.env.WHATSAPP_DISPLAY_NUMBER || PAANAGAM_WHATSAPP_CONFIG.displayNumber
      ).trim();
      const phoneNumberId = resolveEffectiveWhatsappPhoneNumberId(rawPhoneId || undefined);
      const wabaId = resolveEffectiveWhatsappWabaId(rawWabaId || undefined);
      const whatsappMetaAppId = resolveWhatsappMetaAppId();
      const businessPortfolioId = resolveWhatsappBusinessPortfolioId();
      const graphApiVersion = resolveWhatsappGraphApiVersion();

      const defaultTestRecipient = String(req.body?.defaultTestRecipient || '').trim();
      const accessTokenInput = typeof req.body?.accessToken === 'string' ? req.body.accessToken.trim() : '';

      if (!displayPhoneNumber && !phoneNumberId) {
        return res.status(400).json({
          error: 'Enter at least the WhatsApp Business display phone number or Cloud API Phone Number ID.',
        });
      }
      if (phoneNumberId && !/^[0-9]{5,40}$/.test(phoneNumberId)) {
        return res.status(400).json({
          error: 'WhatsApp Phone Number ID must be numeric.',
        });
      }
      if (wabaId && !/^[0-9]{5,40}$/.test(wabaId)) {
        return res.status(400).json({
          error: 'WhatsApp Business Account ID (WABA ID) must be numeric.',
        });
      }

      const nowIso = new Date().toISOString();
      const [existingWaRows, existingWaCred] = await Promise.all([
        queryCollection<Record<string, any>>(
          `restaurants/${restaurantId}`,
          'integrations',
          [
            { field: 'ownerUid', op: 'EQUAL', value: uid },
            { field: 'provider', op: 'EQUAL', value: 'whatsapp' },
          ],
          token
        ),
        getDoc<Record<string, any>>(`restaurants/${restaurantId}/credentials/whatsapp`, token),
      ]);

      const existingWa = existingWaRows[0];
      const prevMeta = (existingWa?.metadata || {}) as Record<string, any>;
      const suppliedVerifyToken = typeof req.body?.webhookVerifyToken === 'string' ? req.body.webhookVerifyToken.trim() : '';
      if (suppliedVerifyToken === 'localboost_wa_verify') {
        return res.status(400).json({ error: 'Choose a private webhook verification token.' });
      }
      const customVerifyToken = suppliedVerifyToken && suppliedVerifyToken !== '[REDACTED]' ? suppliedVerifyToken :
        typeof prevMeta.webhookVerifyToken === 'string' && prevMeta.webhookVerifyToken !== 'localboost_wa_verify' &&
          prevMeta.webhookVerifyToken !== '[REDACTED]' ? prevMeta.webhookVerifyToken.trim() : '';
      const webhookCredential = customVerifyToken ? encryptCredential({ verifyToken: customVerifyToken }) :
        prevMeta.webhookVerifyToken && typeof prevMeta.webhookVerifyToken === 'object' ? prevMeta.webhookVerifyToken : null;
      const webhookVerifyToken = readWhatsappWebhookToken(webhookCredential);

      const clearAccessToken = req.body?.clearAccessToken === true;
      let effectiveToken: string | null = clearAccessToken ? null : accessTokenInput || null;
      if (clearAccessToken) {
        await deleteDoc(`restaurants/${restaurantId}/credentials/whatsapp`, token).catch(() => {});
      } else if (accessTokenInput) {
        const encrypted = encryptCredential({
          accessToken: accessTokenInput,
          phoneNumberId: phoneNumberId || null,
          wabaId: wabaId || null,
          whatsappMetaAppId,
        });
        await setDoc(
          `restaurants/${restaurantId}/credentials/whatsapp`,
          {
            restaurantId,
            ownerUid: uid,
            provider: 'whatsapp',
            encryptedPayload: encrypted.encryptedPayload,
            iv: encrypted.iv,
            authTag: encrypted.authTag,
            tokenScope: 'whatsapp_business_messaging,whatsapp_business_management',
            expiresAt: new Date(Date.now() + 365 * 86400 * 1000).toISOString(),
            updatedAt: nowIso,
          },
          token
        );
      } else if (existingWaCred) {
        try {
          const dec = decryptCredential<{ accessToken?: string }>(
            existingWaCred.encryptedPayload,
            existingWaCred.iv,
            existingWaCred.authTag
          );
          effectiveToken = dec.accessToken || null;
        } catch {
          effectiveToken = null;
        }
      } else if ((process.env.WHATSAPP_ACCESS_TOKEN || '').trim()) {
        effectiveToken = process.env.WHATSAPP_ACCESS_TOKEN!.trim();
      }

      let verifiedBusinessName = String(prevMeta.verifiedBusinessName || restaurant.name || '');
      let qualityRating = String(prevMeta.qualityRating || 'UNKNOWN');
      let resolvedDisplayPhone = displayPhoneNumber || String(prevMeta.displayPhoneNumber || PAANAGAM_WHATSAPP_CONFIG.displayNumber);
      const versionCompatibility = await verifyWhatsappGraphApiVersionCompatibility({
        version: graphApiVersion,
        accessToken: effectiveToken || undefined,
      });

      if (effectiveToken && phoneNumberId && versionCompatibility.compatible) {
        try {
          const probeRes = await fetch(
            `https://graph.facebook.com/${graphApiVersion}/${encodeURIComponent(phoneNumberId)}?fields=id,display_phone_number,verified_name,quality_rating&access_token=${encodeURIComponent(effectiveToken)}`
          );
          const probeJson: any = await probeRes.json().catch(() => ({}));
          if (probeRes.ok && probeJson?.id) {
            if (probeJson.display_phone_number && !req.body?.displayPhoneNumber) {
              resolvedDisplayPhone = String(probeJson.display_phone_number);
            }
            if (probeJson.verified_name) {
              verifiedBusinessName = String(probeJson.verified_name);
            }
            if (probeJson.quality_rating) {
              qualityRating = String(probeJson.quality_rating);
            }
          }
        } catch {
          // Live Graph probe failure is surfaced explicitly via diagnostics
        }
      }

      const accountIdentity = resolvedDisplayPhone
        ? `${resolvedDisplayPhone}${phoneNumberId ? ` · ID ${phoneNumberId}` : ''}`
        : `Phone ID ${phoneNumberId}`;

      const hasToken = Boolean(effectiveToken);
      const nextMeta = {
        ...prevMeta,
        metaId: undefined,
        metaAppId: undefined,
        whatsappMetaAppId,
        businessPortfolioId,
        displayPhoneNumber: resolvedDisplayPhone || null,
        phoneNumberId: phoneNumberId || null,
        wabaId: wabaId || null,
        graphApiVersion,
        verifiedBusinessName: verifiedBusinessName || null,
        qualityRating,
        webhookVerifyToken: webhookCredential,
        defaultTestRecipient: defaultTestRecipient || prevMeta.defaultTestRecipient || null,
        hasVaultToken: hasToken,
        storageMode: hasToken
          ? existingWaCred || accessTokenInput
            ? 'server_encrypted_aes256_gcm'
            : 'server_env_system_user_token'
          : 'configured_ids_pending_token',
        configuredAt: nowIso,
      };

      const savedIntegration = existingWa
        ? await patchDoc(
            `restaurants/${restaurantId}/integrations/${existingWa.id}`,
            {
              accountIdentity: accountIdentity.slice(0, 240),
              status: hasToken ? 'connected' : 'disconnected',
              permissions: ['whatsapp_business_messaging', 'whatsapp_business_management'],
              lastSyncAt: hasToken ? nowIso : null,
              metadata: nextMeta,
              updatedAt: nowIso,
            },
            token
          )
        : await (() => {
            const intId = nextNumericId();
            return setDoc(
              `restaurants/${restaurantId}/integrations/${intId}`,
              {
                id: intId,
                restaurantId,
                ownerUid: uid,
                provider: 'whatsapp',
                accountIdentity: accountIdentity.slice(0, 240),
                status: hasToken ? 'connected' : 'disconnected',
                permissions: ['whatsapp_business_messaging', 'whatsapp_business_management'],
                lastSyncAt: hasToken ? nowIso : null,
                tokenExpiresAt: null,
                metadata: nextMeta,
                updatedAt: nowIso,
              },
              token
            );
          })();

      await logAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'integration.configured.whatsapp',
        entityType: 'integration',
        entityId: phoneNumberId || accountIdentity,
        metadata: {
          whatsappMetaAppId,
          businessPortfolioId,
          displayPhoneNumber: resolvedDisplayPhone,
          phoneNumberId: phoneNumberId || null,
          wabaId: wabaId || null,
          graphApiVersion,
          graphVersionCompatible: versionCompatibility.compatible,
          hasVaultToken: hasToken,
        },
        idToken: token,
      });

      registerRuntimeWhatsappOwnerSession({
        restaurantId,
        organisationId: req.organisationId!,
        restaurantName: String(restaurant.name || 'Paanagam'),
        uid,
        token,
        webhookVerifyToken,
        phoneNumberId: phoneNumberId || DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
      });

      res.json({
        configured: true,
        whatsappMetaAppId,
        businessPortfolioId,
        graphApiVersion,
        graphVersionCompatibility: versionCompatibility,
        integration: redactWhatsappSecrets(savedIntegration),
        accountIdentity,
        hasVaultToken: hasToken,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to save WhatsApp configuration' });
    }
  }
);

// Paanagam Messaging WhatsApp Business Cloud API Live Diagnostics (strictly isolated from Namakkal Market Meta App)
app.get('/api/v1/restaurants/:restaurantId/whatsapp/diagnostics', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const [waRows, waCred] = await Promise.all([
      queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'integrations',
        [
          { field: 'ownerUid', op: 'EQUAL', value: uid },
          { field: 'provider', op: 'EQUAL', value: 'whatsapp' },
        ],
        token
      ),
      getDoc<Record<string, any>>(`restaurants/${restaurantId}/credentials/whatsapp`, token),
    ]);

    const waInt = waRows[0];
    const meta = (waInt?.metadata || {}) as Record<string, any>;
    const whatsappMetaAppId = resolveWhatsappMetaAppId();
    const businessPortfolioId = resolveWhatsappBusinessPortfolioId();
    const phoneNumberId = resolveEffectiveWhatsappPhoneNumberId(meta.phoneNumberId);
    const wabaId = resolveEffectiveWhatsappWabaId(meta.wabaId);
    const graphApiVersion = resolveWhatsappGraphApiVersion();
    const webhookVerifyToken = readWhatsappWebhookToken(meta.webhookVerifyToken);
    registerRuntimeWhatsappOwnerSession({
      restaurantId,
      organisationId: req.organisationId!,
      restaurantName: String(restaurant.name || 'Paanagam'),
      uid,
      token,
      webhookVerifyToken,
      phoneNumberId,
    });

    // STRICT ISOLATION: NEVER read credentials/meta for WhatsApp
    let decryptedToken: string | null = null;
    let vaultIntegrity: 'verified' | 'missing' | 'corrupted' = 'missing';
    if (waCred) {
      try {
        const dec = decryptCredential<{ accessToken?: string }>(
          waCred.encryptedPayload,
          waCred.iv,
          waCred.authTag
        );
        if (dec.accessToken) {
          decryptedToken = dec.accessToken;
          vaultIntegrity = 'verified';
        } else {
          vaultIntegrity = 'corrupted';
        }
      } catch {
        vaultIntegrity = 'corrupted';
      }
    } else if ((process.env.WHATSAPP_ACCESS_TOKEN || '').trim()) {
      decryptedToken = process.env.WHATSAPP_ACCESS_TOKEN!.trim();
      vaultIntegrity = 'verified';
    }

    let verifiedBusinessName = String(meta.verifiedBusinessName || restaurant.name || 'Paanagam');
    let qualityRating = String(meta.qualityRating || 'UNVERIFIED');
    let displayPhoneNumber = String(
      meta.displayPhoneNumber || process.env.WHATSAPP_DISPLAY_NUMBER || PAANAGAM_WHATSAPP_CONFIG.displayNumber
    );

    const liveProbes: Array<{
      id: string;
      label: string;
      endpoint: string;
      status: 'pass' | 'warning' | 'fail' | 'skipped';
      httpStatus: number | null;
      detail: string;
    }> = [];

    const templates: Array<{
      name: string;
      status: string;
      language: string;
      category: string;
    }> = [];

    const graphVersionCheck = await verifyWhatsappGraphApiVersionCompatibility({
      version: graphApiVersion,
      accessToken: decryptedToken || undefined,
    });
    liveProbes.push({
      id: 'wa_graph_version',
      label: `Graph API ${graphApiVersion} Compatibility Probe`,
      endpoint: `https://graph.facebook.com/${graphApiVersion}/me`,
      status: graphVersionCheck.compatible ? 'pass' : 'fail',
      httpStatus: graphVersionCheck.httpStatus,
      detail: graphVersionCheck.detail,
    });

    const hasValidNumericPhoneId = /^[0-9]{5,40}$/.test(phoneNumberId);
    let cloudApiConnected = false;

    if (decryptedToken && hasValidNumericPhoneId && graphVersionCheck.compatible) {
      const phoneRes = await fetch(
        `https://graph.facebook.com/${graphApiVersion}/${encodeURIComponent(phoneNumberId)}?fields=id,display_phone_number,verified_name,quality_rating,code_verification_status&access_token=${encodeURIComponent(decryptedToken)}`
      ).catch(() => null);
      const phoneJson: any = phoneRes ? await phoneRes.json().catch(() => ({})) : {};
      if (phoneRes && phoneRes.ok && String(phoneJson?.id || '') === phoneNumberId) {
        cloudApiConnected = true;
        displayPhoneNumber = String(phoneJson.display_phone_number || displayPhoneNumber);
        verifiedBusinessName = String(phoneJson.verified_name || verifiedBusinessName);
        qualityRating = String(phoneJson.quality_rating || qualityRating);
        liveProbes.push({
          id: 'wa_phone_probe',
          label: 'WhatsApp Phone Number Graph Probe',
          endpoint: `https://graph.facebook.com/${graphApiVersion}/${phoneNumberId}`,
          status: 'pass',
          httpStatus: phoneRes.status,
          detail: `Verified ${displayPhoneNumber} (${verifiedBusinessName}), Quality: ${qualityRating}`,
        });
      } else {
        liveProbes.push({
          id: 'wa_phone_probe',
          label: 'WhatsApp Phone Number Graph Probe',
          endpoint: `https://graph.facebook.com/${graphApiVersion}/${phoneNumberId}`,
          status: 'fail',
          httpStatus: phoneRes?.status ?? null,
          detail: String(
            phoneJson?.error?.message ||
              `Meta Graph API rejected Phone ID ${phoneNumberId} check (HTTP ${phoneRes?.status ?? 'network_error'}).`
          ),
        });
      }
    } else if (hasValidNumericPhoneId) {
      liveProbes.push({
        id: 'wa_phone_probe',
        label: 'WhatsApp Phone Number Graph Probe',
        endpoint: `https://graph.facebook.com/${graphApiVersion}/${phoneNumberId}`,
        status: 'warning',
        httpStatus: null,
        detail: `Phone Number ID ${phoneNumberId} (${displayPhoneNumber}) configured, but WHATSAPP_ACCESS_TOKEN is not yet provisioned for live Graph verification.`,
      });
    } else {
      liveProbes.push({
        id: 'wa_phone_probe',
        label: 'WhatsApp Phone Number Graph Probe',
        endpoint: 'Phone Number ID unset',
        status: 'warning',
        httpStatus: null,
        detail: 'Save your WhatsApp Phone Number ID from Paanagam Messaging App (2778182889262054).',
      });
    }

    if (decryptedToken && wabaId && graphVersionCheck.compatible) {
      const tplRes = await fetch(
        `https://graph.facebook.com/${graphApiVersion}/${encodeURIComponent(wabaId)}/message_templates?fields=name,status,language,category&limit=25&access_token=${encodeURIComponent(decryptedToken)}`
      ).catch(() => null);
      const tplJson: any = tplRes ? await tplRes.json().catch(() => ({})) : {};
      if (tplRes && tplRes.ok && Array.isArray(tplJson?.data)) {
        for (const t of tplJson.data) {
          templates.push({
            name: String(t?.name || ''),
            status: String(t?.status || 'UNKNOWN').trim().toUpperCase() || 'UNKNOWN',
            language: String(t?.language || ''),
            category: String(t?.category || ''),
          });
        }
        liveProbes.push({
          id: 'wa_waba_templates',
          label: 'WABA Message Templates Probe',
          endpoint: `https://graph.facebook.com/${graphApiVersion}/${wabaId}/message_templates`,
          status: templates.some((t) => t.status === 'APPROVED') ? 'pass' : 'warning',
          httpStatus: tplRes.status,
          detail: `Loaded ${templates.length} template(s) from WABA ${wabaId} (${templates.filter((t) => t.status === 'APPROVED').length} APPROVED).`,
        });
      } else {
        liveProbes.push({
          id: 'wa_waba_templates',
          label: 'WABA Message Templates Probe',
          endpoint: `https://graph.facebook.com/${graphApiVersion}/${wabaId}/message_templates`,
          status: 'fail',
          httpStatus: tplRes?.status ?? null,
          detail: String(
            tplJson?.error?.message ||
              `Failed to query WABA ${wabaId} templates (HTTP ${tplRes?.status ?? 'network_error'}).`
          ),
        });
      }
    } else {
      liveProbes.push({
        id: 'wa_waba_templates',
        label: 'WABA Message Templates Probe',
        endpoint: `https://graph.facebook.com/${graphApiVersion}/${wabaId}/message_templates`,
        status: 'warning',
        httpStatus: null,
        detail: `Set WHATSAPP_ACCESS_TOKEN with whatsapp_business_management scope to verify live templates for WABA ${wabaId}.`,
      });
    }

    const webhookCheck = verifyWebhookChallenge({
      mode: 'subscribe',
      verifyToken: webhookVerifyToken,
      challenge: 'diag_challenge_ok',
      expectedToken: webhookVerifyToken,
    });
    liveProbes.push({
      id: 'wa_webhook_probe',
      label: 'Local Webhook Challenge Check (not external delivery)',
      endpoint: '/api/webhooks/whatsapp',
      status: webhookCheck.ok ? 'pass' : 'fail',
      httpStatus: webhookCheck.status,
      detail: webhookCheck.ok
        ? `Local challenge check passed for Phone ID ${phoneNumberId}; external callback delivery remains unverified.`
        : 'Webhook challenge verification failed.',
    });

    const prodUrls = resolveProductionUrls(process.env, FALLBACK_DEV_APP_URL);
    const whatsappAppSecretConfigured = Boolean(resolveWhatsappAppSecret(process.env));
    const secretIsolationValid = !isCrossAppSecretReuse(process.env);
    const healthTelemetry = getWhatsappHealthTelemetry(restaurantId);

    res.json(
      redactWhatsappSecrets({
        checkedAt: new Date().toISOString(),
        status: cloudApiConnected ? 'connected' : decryptedToken || vaultIntegrity === 'corrupted' ? 'error' : 'pending_token',
        cloudApiConnected,
        integrationEnabled: isWhatsappIntegrationEnabled(process.env),
        mockModeEnabled: isWhatsappMockModeEnabled(process.env),
        whatsappMetaAppId,
        businessPortfolioId,
        graphApiVersion,
        graphVersionCompatibility: graphVersionCheck,
        accountIdentity: waInt?.accountIdentity || `${displayPhoneNumber} · ID ${phoneNumberId}`,
        displayPhoneNumber,
        phoneNumberId,
        wabaId,
        verifiedBusinessName,
        qualityRating,
        webhookVerifyTokenConfigured: Boolean(webhookVerifyToken),
        devWebhookUrl: prodUrls.whatsappWebhookUrl,
        sharedWebhookUrl: prodUrls.whatsappWebhookUrl,
        preservedWebsiteWebhookUrl: PAANAGAM_WHATSAPP_CONFIG.preservedWebsiteWebhookUrl,
        posWebhookUrl: PAANAGAM_WHATSAPP_CONFIG.posWebhookUrl,
        subscribedFields: [...PAANAGAM_WHATSAPP_CONFIG.subscribedFields],
        legacyDevWebhookUrl: `${prodUrls.appUrl}/whatsapp/webhook`,
        legacySharedWebhookUrl: `${prodUrls.appUrl}/whatsapp/webhook`,
        metaAppSecretConfigured: whatsappAppSecretConfigured,
        whatsappAppSecretConfigured,
        crossAppSecretIsolationValid: secretIsolationValid,
        legalUrls: PERMANENT_META_LEGAL_URLS,
        health: healthTelemetry,
        vault: {
          present: Boolean(waCred || (process.env.WHATSAPP_ACCESS_TOKEN || '').trim()),
          integrity: vaultIntegrity,
          storageMode: String(
            meta.storageMode ||
              ((process.env.WHATSAPP_ACCESS_TOKEN || '').trim()
                ? 'server_env_system_user_token'
                : 'configured_ids_pending_token')
          ),
          updatedAt: waCred?.updatedAt || null,
        },
        templates,
        liveProbes,
      })
    );
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to run WhatsApp diagnostics' });
  }
});

// Owner-Approved WhatsApp Cloud API Live Test Send
app.post(
  '/api/v1/restaurants/:restaurantId/whatsapp/test-send',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      if (req.body?.confirmOwnerSend !== true) {
        return res.status(400).json({
          error: 'Explicit owner approval (confirmOwnerSend: true) is required before sending external WhatsApp messages.',
        });
      }

      const phoneValidation = validateE164Digits(req.body?.recipientPhone);
      const mode = req.body?.mode === 'text' ? 'text' : 'template';
      const templateName = String(req.body?.templateName || 'hello_world').trim();
      const languageCode = String(req.body?.languageCode || 'en_US').trim();
      const messageText = String(req.body?.messageText || '').trim();

      if (!phoneValidation.valid) {
        return res.status(400).json({
          error: phoneValidation.error,
        });
      }
      const recipientPhoneRaw = phoneValidation.digits;

      const [waRows, waCred] = await Promise.all([
        queryCollection<Record<string, any>>(
          `restaurants/${restaurantId}`,
          'integrations',
          [
            { field: 'ownerUid', op: 'EQUAL', value: uid },
            { field: 'provider', op: 'EQUAL', value: 'whatsapp' },
          ],
          token
        ),
        getDoc<Record<string, any>>(`restaurants/${restaurantId}/credentials/whatsapp`, token),
      ]);

      const waInt = waRows[0];
      const phoneNumberId = resolveEffectiveWhatsappPhoneNumberId(waInt?.metadata?.phoneNumberId);
      const graphApiVersion = resolveWhatsappGraphApiVersion();

      if (!phoneNumberId) {
        return res.status(422).json({
          error: 'WhatsApp Phone Number ID is not configured. Save your Phone Number ID first.',
        });
      }

      // STRICT ISOLATION: never fall back to Namakkal Market credentials/meta
      let accessToken: string | null = null;
      if (waCred) {
        try {
          const dec = decryptCredential<{ accessToken?: string }>(
            waCred.encryptedPayload,
            waCred.iv,
            waCred.authTag
          );
          if (dec.accessToken) accessToken = dec.accessToken;
        } catch {
          // ignore
        }
      }
      if (!accessToken && (process.env.WHATSAPP_ACCESS_TOKEN || '').trim()) {
        accessToken = process.env.WHATSAPP_ACCESS_TOKEN!.trim();
      }

      if (!accessToken) {
        return res.status(422).json({
          error: 'WhatsApp Cloud API Access Token is not vaulted yet. Configure WHATSAPP_ACCESS_TOKEN or save your encrypted token first.',
        });
      }

      const payload = buildMetaGraphMessagePayload({
        recipientPhone: recipientPhoneRaw,
        mode,
        templateName,
        languageCode,
        messageText,
      });

      const sendRes = await fetch(
        `https://graph.facebook.com/${graphApiVersion}/${encodeURIComponent(phoneNumberId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        }
      );

      const sendJson: any = await sendRes.json().catch(() => ({}));
      if (!sendRes.ok || sendJson?.error) {
        const rawErr = String(sendJson?.error?.message || '').trim();
        const isMetaAuthErr =
          sendRes.status === 401 ||
          sendRes.status === 403 ||
          sendJson?.error?.code === 190 ||
          /auth|token|oauth|permission/i.test(rawErr);
        if (isMetaAuthErr) {
          return res.status(502).json({
            error: `Meta WhatsApp Cloud API authentication failed (${rawErr || `HTTP ${sendRes.status}`}). Update your System User Access Token in WhatsApp Business settings.`,
            code: 'META_CLOUD_API_AUTH_ERROR',
          });
        }
        return res.status(sendRes.status >= 400 ? sendRes.status : 400).json({
          error:
            rawErr ||
            'Meta WhatsApp Cloud API rejected message dispatch. Verify template approval, recipient test allowlist, and token permissions.',
        });
      }

      const wamid = sendJson?.messages?.[0]?.id ? String(sendJson.messages[0].id) : null;
      const inboxBody =
        mode === 'text' && messageText
          ? messageText
          : `[Template: ${templateName} (${languageCode})]`;
      const testMsgId = nextNumericId();
      const savedMessage = await setDoc(
        `restaurants/${restaurantId}/whatsappMessages/${testMsgId}`,
        buildWhatsappMessageRecord({
          id: testMsgId,
          restaurantId,
          ownerUid: uid,
          customerPhone: recipientPhoneRaw,
          direction: 'outbound',
          messageType: mode === 'template' ? 'template' : 'text',
          body: inboxBody,
          wamid,
          deliveryMode: 'meta_cloud_api',
          status: 'sent',
        }),
        token
      ).catch(() => null);

      await logAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'whatsapp.test_message_sent',
        entityType: 'whatsapp_message',
        entityId: String(wamid || recipientPhoneRaw),
        metadata: {
          recipient: recipientPhoneRaw,
          mode,
          templateName: mode === 'template' ? templateName : null,
          graphApiVersion,
        },
        idToken: token,
      });

      res.json({
        sent: true,
        deliveryMode: 'meta_cloud_api',
        graphApiVersion,
        messageId: wamid,
        recipient: recipientPhoneRaw,
        mode,
        savedMessage,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'WhatsApp test send failed' });
    }
  }
);

// PBOS direct Meta WhatsApp webhook. All compatibility paths use this one handler.
const WHATSAPP_WEBHOOK_PATHS = [
  '/api/webhooks/whatsapp',
  '/api/webhooks/whatsapp/',
  '/whatsapp/webhook',
  '/whatsapp/webhook/',
  '/api/v1/webhooks/whatsapp',
  '/api/v1/webhooks/whatsapp/',
  '/webhook',
  '/webhook/',
];

function getPbosWebhookBinding() {
  const phoneNumberId = String(process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const wabaId = String(process.env.WHATSAPP_WABA_ID || process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '').trim();
  const restaurantId = Number(process.env.PBOS_WHATSAPP_RESTAURANT_ID);
  if (!/^\d+$/.test(phoneNumberId) || !/^\d+$/.test(wabaId) ||
      !Number.isSafeInteger(restaurantId) || restaurantId <= 0 ||
      isObsoleteWhatsappAssetId(phoneNumberId) || isObsoleteWhatsappAssetId(wabaId)) return null;
  return { phoneNumberId, wabaId, restaurantId };
}

const handleWhatsappWebhookVerification: express.RequestHandler = (req, res) => {
  const binding = getPbosWebhookBinding();
  const strict = process.env.NODE_ENV === 'production';
  // Production verification must work without a browser session and must not accept public defaults.
  const configuredToken = String(process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || process.env.WHATSAPP_VERIFY_TOKEN || '').trim();
  const challengeResult = verifyWebhookChallenge({
    mode: req.query['hub.mode'],
    verifyToken: req.query['hub.verify_token'],
    challenge: req.query['hub.challenge'],
    ...(strict ? { expectedToken: binding && configuredToken !== 'localboost_wa_verify' ? configuredToken : '' } : {}),
  });
  if (binding) recordWebhookVerificationTelemetry(binding.restaurantId, challengeResult.ok);
  return res.status(challengeResult.status).type('text/plain').send(challengeResult.body);
};

const handleWhatsappWebhookInbound: express.RequestHandler = async (req, res) => {
  try {
    // No website signing keys, forwarding tokens or caller-supplied tenant selection.
    const rawBody: Buffer | undefined = (req as any).rawBody;
    const appSecret = resolveWhatsappAppSecret(process.env);
    if (isCrossAppSecretReuse(process.env)) {
      return res.status(503).json({ error: 'PBOS WhatsApp app secret isolation is not configured.' });
    }
    const signature = verifyMetaWebhookSignature({
      rawBody,
      signatureHeader: req.headers['x-hub-signature-256'],
      appSecret,
      requireSecret: true,
    });
    if (!signature.valid) return res.status(401).json({ error: 'Unauthorized WhatsApp webhook delivery.' });

    const binding = getPbosWebhookBinding();
    if (!binding) return res.status(503).json({ error: 'PBOS WhatsApp identity binding is not configured.' });

    // Validate every entry and change BEFORE the existing parser can supply a fallback phone ID.
    const entries = req.body?.entry;
    if (req.body?.object !== 'whatsapp_business_account' || !Array.isArray(entries) || entries.length === 0 ||
        entries.some((entry: any) =>
          String(entry?.id || '').trim() !== binding.wabaId ||
          !Array.isArray(entry?.changes) || entry.changes.length === 0 ||
          entry.changes.some((change: any) =>
            change?.field !== 'messages' ||
            String(change?.value?.metadata?.phone_number_id || '').trim() !== binding.phoneNumberId))) {
      return res.status(403).json({ error: 'Webhook does not belong to the configured PBOS messaging identity.' });
    }
    // Ingestion is authenticated by the dedicated Meta signature and the server-side
    // service identity, not an expiring browser token. Verify the configured tenant
    // before accepting any customer event into the private durable inbox.
    const tenantSnapshot = await getMasterFirestore().collection('restaurants').doc(String(binding.restaurantId)).get();
    const tenantOrganisationId = Number(tenantSnapshot.data()?.organisationId);
    if (!tenantSnapshot.exists || !Number.isSafeInteger(tenantOrganisationId) || tenantOrganisationId <= 0) {
      return res.status(503).json({ error: 'PBOS WhatsApp tenant binding is unavailable.' });
    }
    let events;
    try {
      events = extractPbosWhatsappEvents({ ...binding, organisationId: tenantOrganisationId }, req.body);
    } catch {
      return res.status(400).json({ error: 'Invalid PBOS WhatsApp event payload.' });
    }
    const inboxAdapter = createFirestoreAdminPbosAdapter();
    await stagePbosWhatsappEvents(inboxAdapter, events);
    // Explicit opt-in to the service-authenticated, projection-only consumer.
    // In this mode no session-dependent CRM or automatic reply path runs.
    if (process.env.PBOS_WHATSAPP_INBOX_WORKER_ENABLED === '1') {
      recordWebhookSignatureTelemetry(binding.restaurantId, true);
      return res.status(200).send('EVENT_RECEIVED');
    }

    const session = resolveRuntimeWhatsappOwnerSession({ phoneNumberId: binding.phoneNumberId });
    if (!session || session.phoneNumberId !== binding.phoneNumberId || session.restaurantId !== binding.restaurantId ||
        session.organisationId !== tenantOrganisationId) {
      // The event is already staged, but the downstream processor still needs a session.
      // Retry rather than acknowledging an event that has not reached the existing inbox UI.
      return res.status(503).json({ error: 'PBOS WhatsApp tenant session unavailable. Retry delivery.' });
    }
    recordWebhookSignatureTelemetry(binding.restaurantId, true);
    const payload = req.body;
    const [restDoc, rawMenu] = await Promise.all([
      getDoc<Record<string, any>>(`restaurants/${binding.restaurantId}`, session.token),
      queryCollection<Record<string, any>>(
        `restaurants/${binding.restaurantId}`, 'menuItems',
        [{ field: 'ownerUid', op: 'EQUAL', value: session.uid }], session.token
      ).catch(() => []),
    ]);
    if (!restDoc || Number(restDoc.organisationId) !== session.organisationId) {
      return res.status(503).json({ error: 'PBOS WhatsApp tenant could not be verified.' });
    }
    const result = await processMetaWebhookPayload({
      restaurantId: binding.restaurantId,
      restaurantName: String(restDoc.name || session.restaurantName),
      rawPayload: payload,
      ownerUid: session.uid,
      idToken: session.token,
      menuItems: rawMenu.map((m) => ({
        name: String(m.name || ''),
        price: m.price ? String(m.price) : undefined,
        category: m.category ? String(m.category) : undefined,
      })),
      onAutoReplyDispatch: async (msg, suggestion) => {
        if (suggestion.escalateToHuman) return;
        const credentials = await resolveWhatsappCredentialsAndSettings({ restaurantId: binding.restaurantId, uid: session.uid, token: session.token });
        if (credentials.phoneNumberId !== binding.phoneNumberId || !credentials.accessToken) return;
        const event = events.find(e => e.kind === 'message' && e.providerMessageId === msg.wamid);
        if (!event || !(await claimPbosWhatsappAutoReply(inboxAdapter, event))) return;
        await evaluateAndDispatchWhatsappAutoReply({
          organisationId: session.organisationId,
          restaurantId: binding.restaurantId,
          restaurantName: String(restDoc.name || session.restaurantName),
          uid: session.uid,
          token: session.token,
          customerPhone: msg.customerPhone,
          customerName: msg.customerName,
          inboundBody: msg.body,
        });
      },
    });
    const parsed = parseMetaWebhookPayload(payload);
    const handled = new Set([...result.duplicateWamids, ...result.processedMessages.map(m => m.wamid)]);
    if (parsed.messages.some(m => !m.wamid.startsWith('wamid.probe_') && !handled.has(m.wamid))) {
      return res.status(503).json({ error: 'PBOS WhatsApp processing incomplete. Retry delivery.' });
    }
    // Durable staging has succeeded. Legacy inbox processing is still session-bound.
    return res.status(200).send('EVENT_RECEIVED');
  } catch {
    return res.status(503).json({ error: 'PBOS WhatsApp processing unavailable. Retry delivery.' });
  }
};

app.get(WHATSAPP_WEBHOOK_PATHS, webhookRateLimiter, handleWhatsappWebhookVerification);
app.post(WHATSAPP_WEBHOOK_PATHS, webhookRateLimiter, handleWhatsappWebhookInbound);

async function resolveWhatsappCredentialsAndSettings(params: {
  restaurantId: number;
  uid: string;
  token: string;
}): Promise<{
  waInt: Record<string, any> | null;
  phoneNumberId: string;
  accessToken: string | null;
  settings: WhatsappAutoReplySettings;
}> {
  const [waRows, waCred] = await Promise.all([
    queryCollection<Record<string, any>>(
      `restaurants/${params.restaurantId}`,
      'integrations',
      [
        { field: 'ownerUid', op: 'EQUAL', value: params.uid },
        { field: 'provider', op: 'EQUAL', value: 'whatsapp' },
      ],
      params.token
    ).catch(() => []),
    getDoc<Record<string, any>>(`restaurants/${params.restaurantId}/credentials/whatsapp`, params.token).catch(() => null),
  ]);

  const waInt = waRows[0] || null;
  const phoneNumberId = resolveEffectiveWhatsappPhoneNumberId(waInt?.metadata?.phoneNumberId);

  // STRICT ISOLATION: never fall back to Namakkal Market credentials/meta
  let accessToken: string | null = null;
  if (waCred) {
    try {
      const dec = decryptCredential<{ accessToken?: string }>(
        waCred.encryptedPayload,
        waCred.iv,
        waCred.authTag
      );
      if (dec.accessToken) accessToken = dec.accessToken;
    } catch {}
  }
  if (!accessToken && (process.env.WHATSAPP_ACCESS_TOKEN || '').trim()) {
    accessToken = process.env.WHATSAPP_ACCESS_TOKEN!.trim();
  }

  const rawCfg = (waInt?.metadata?.autoReplyConfig || {}) as Record<string, any>;
  const settings: WhatsappAutoReplySettings = {
    enabled: rawCfg.enabled === true,
    cooldownMinutes:
      typeof rawCfg.cooldownMinutes === 'number' && Number.isFinite(rawCfg.cooldownMinutes)
        ? Math.max(0, Math.min(1440, Math.round(rawCfg.cooldownMinutes)))
        : DEFAULT_WHATSAPP_AUTO_REPLY_SETTINGS.cooldownMinutes,
    fallbackEnabled: rawCfg.fallbackEnabled !== false,
  };

  return { waInt, phoneNumberId, accessToken, settings };
}

async function evaluateAndDispatchWhatsappAutoReply(params: {
  organisationId?: number;
  restaurantId: number;
  restaurantName: string;
  uid: string;
  token: string;
  customerPhone: string;
  customerName: string;
  inboundBody: string;
}): Promise<{
  matched: boolean;
  autoSent: boolean;
  ruleTitle: string | null;
  deliveryMode?: 'meta_cloud_api' | 'inbox_sandbox';
  reason?: string;
  autoReplyMessage?: any;
}> {
  const [{ phoneNumberId, accessToken, settings }, rules] = await Promise.all([
    resolveWhatsappCredentialsAndSettings({
      restaurantId: params.restaurantId,
      uid: params.uid,
      token: params.token,
    }),
    queryCollection<WhatsappAutoReplyRecord>(
      `restaurants/${params.restaurantId}`,
      'whatsappAutoReplies',
      [{ field: 'ownerUid', op: 'EQUAL', value: params.uid }],
      params.token
    ).catch(() => []),
  ]);

  if (!settings.enabled || rules.length === 0) {
    return {
      matched: false,
      autoSent: false,
      ruleTitle: null,
      reason: !settings.enabled ? 'Automated responses paused' : 'No rules configured',
    };
  }

  const match = matchWhatsappAutoReply({
    inboundText: params.inboundBody,
    customerName: params.customerName,
    restaurantName: params.restaurantName,
    rules,
    allowFallback: settings.fallbackEnabled,
  });

  if (!match.matched || !match.rule || !match.renderedReply) {
    return { matched: false, autoSent: false, ruleTitle: null, reason: 'No rule matched' };
  }

  if (match.rule.requireManualReview) {
    return {
      matched: true,
      autoSent: false,
      ruleTitle: match.rule.title,
      reason: 'Rule requires manual staff review before sending',
    };
  }

  if (
    isAutoReplyOnCooldown({
      restaurantId: params.restaurantId,
      customerPhone: params.customerPhone,
      ruleId: match.rule.id,
      cooldownMinutes: settings.cooldownMinutes,
    })
  ) {
    return {
      matched: true,
      autoSent: false,
      ruleTitle: match.rule.title,
      reason: `Within ${settings.cooldownMinutes}m anti-repeat cooldown window`,
    };
  }

  if (!phoneNumberId || !accessToken) {
    return {
      matched: true,
      autoSent: false,
      ruleTitle: match.rule.title,
      reason: 'WhatsApp Cloud API credentials are not configured for live automated replies.',
    };
  }

  let wamid = '';
  const deliveryMode: 'meta_cloud_api' = 'meta_cloud_api';
  const status: 'sent' = 'sent';

  const payload = buildMetaGraphMessagePayload({
    recipientPhone: params.customerPhone,
    mode: 'text',
    messageText: match.renderedReply,
  });
  const sendRes = await fetch(
    `https://graph.facebook.com/${resolveWhatsappGraphApiVersion()}/${encodeURIComponent(phoneNumberId)}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }
  ).catch(() => null);
  const sendJson: any = sendRes ? await sendRes.json().catch(() => ({})) : {};
  if (sendRes?.ok && sendJson?.messages?.[0]?.id) {
    wamid = String(sendJson.messages[0].id);
  } else {
    return {
      matched: true,
      autoSent: false,
      ruleTitle: match.rule.title,
      reason: sendJson?.error?.message || 'Meta Cloud API rejected automated reply',
    };
  }

  const autoMsgId = nextNumericId();
  const nowIso = new Date().toISOString();
  const autoReplyMessage = await setDoc(
    `restaurants/${params.restaurantId}/whatsappMessages/${autoMsgId}`,
    buildWhatsappMessageRecord({
      id: autoMsgId,
      restaurantId: params.restaurantId,
      ownerUid: params.uid,
      customerPhone: params.customerPhone,
      customerName: params.customerName,
      direction: 'outbound',
      messageType: 'text',
      body: match.renderedReply,
      wamid,
      deliveryMode,
      status,
      createdAt: nowIso,
    }),
    params.token
  );

  markAutoReplyDispatched({
    restaurantId: params.restaurantId,
    customerPhone: params.customerPhone,
    ruleId: match.rule.id,
  });

  await patchDoc(
    `restaurants/${params.restaurantId}/whatsappAutoReplies/${match.rule.id}`,
    {
      triggerCount: Number(match.rule.triggerCount || 0) + 1,
      lastTriggeredAt: nowIso,
      updatedAt: nowIso,
    },
    params.token
  ).catch(() => {});

  if (params.organisationId && params.organisationId > 0) {
    await logAudit({
      organisationId: params.organisationId,
      restaurantId: params.restaurantId,
      ownerUid: params.uid,
      actorUid: params.uid,
      action: 'whatsapp.auto_reply.dispatched',
      entityType: 'whatsapp_auto_reply',
      entityId: String(match.rule.id),
      metadata: {
        ruleId: match.rule.id,
        ruleTitle: match.rule.title,
        category: match.rule.category,
        customerPhone: params.customerPhone,
        customerName: params.customerName,
        matchedKeywords: match.matchedKeywords,
        deliveryMode,
        wamid,
      },
      idToken: params.token,
    });
  }

  return {
    matched: true,
    autoSent: true,
    ruleTitle: match.rule.title,
    deliveryMode,
    autoReplyMessage,
  };
}

// Simulated test message ingestion is disabled in production; only real webhooks are accepted.
app.post(
  '/api/v1/restaurants/:restaurantId/whatsapp/simulate-inbound',
  requireAuth,
  requireRole(['owner', 'manager']),
  (_req: AuthRequest, res) => {
    res.status(410).json({
      error:
        'Test message simulation is disabled. Connect live Meta WhatsApp webhooks to receive customer messages.',
    });
  }
);

// Explicit owner-triggered purge of any remaining legacy test/sample records
app.post(
  '/api/v1/restaurants/:restaurantId/purge-test-data',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const result = await purgeLegacyTestData({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        force: true,
      });
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to purge test data' });
    }
  }
);

// Automated WhatsApp Inquiry Responses — Configuration & Rule CRUD
app.get('/api/v1/restaurants/:restaurantId/whatsapp/auto-replies', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const [{ settings }, rules] = await Promise.all([
      resolveWhatsappCredentialsAndSettings({ restaurantId, uid, token }),
      queryCollection<WhatsappAutoReplyRecord>(
        `restaurants/${restaurantId}`,
        'whatsappAutoReplies',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      ),
    ]);

    rules.sort((a, b) => a.priority - b.priority || a.id - b.id);
    res.json({ settings, rules });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load automated WhatsApp response rules' });
  }
});

app.get(
  '/api/v1/restaurants/:restaurantId/whatsapp/auto-replies/analytics',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const orgId = req.organisationId!;
      const restaurant = await verifyRestaurantTenant(restaurantId, orgId, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      await purgeLegacyTestData({
        restaurantId,
        ownerUid: uid,
        idToken: token,
      });

      const [{ settings }, rules, rawMessages, auditLogs] = await Promise.all([
        resolveWhatsappCredentialsAndSettings({ restaurantId, uid, token }),
        queryCollection<WhatsappAutoReplyRecord>(
          `restaurants/${restaurantId}`,
          'whatsappAutoReplies',
          [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
          token
        ).catch(() => []),
        queryCollection<WhatsappMessageRecord>(
          `restaurants/${restaurantId}`,
          'whatsappMessages',
          [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
          token
        ).catch(() => []),
        queryCollection<Record<string, any>>(
          `organisations/${orgId}`,
          'auditLogs',
          [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
          token
        ).catch(() => []),
      ]);

      const messages = rawMessages.filter((m) => !isSimulatedWhatsappMessage(m));
      const triggerAuditLogs = auditLogs
        .filter(
          (log) =>
            log.action === 'whatsapp.auto_reply.dispatched' &&
            (log.restaurantId == null || Number(log.restaurantId) === restaurantId) &&
            !isSimulatedWhatsappMessage({
              customerName: log.metadata?.customerName,
              customerPhone: log.metadata?.customerPhone,
              wamid: log.metadata?.wamid,
              deliveryMode: log.metadata?.deliveryMode,
            })
        )
        .map((log) => ({
          id: log.id,
          entityId: log.entityId,
          metadata: log.metadata,
          createdAt: String(log.createdAt || ''),
        }));

      const requestedDays = req.query.days ? Number(req.query.days) : 14;
      const analytics = buildWhatsappAutoReplyAnalytics({
        restaurantId,
        engineEnabled: settings.enabled,
        rules,
        messages,
        triggerAuditLogs,
        days: Number.isFinite(requestedDays) ? requestedDays : 14,
      });

      res.json(analytics);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load WhatsApp auto-reply analytics' });
    }
  }
);

app.put(
  '/api/v1/restaurants/:restaurantId/whatsapp/auto-replies/settings',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const enabled = req.body?.enabled === true;
      const fallbackEnabled = req.body?.fallbackEnabled !== false;
      const rawCooldown = Number(req.body?.cooldownMinutes);
      const cooldownMinutes = Number.isFinite(rawCooldown)
        ? Math.max(0, Math.min(1440, Math.round(rawCooldown)))
        : 15;

      const { waInt } = await resolveWhatsappCredentialsAndSettings({ restaurantId, uid, token });
      const nowIso = new Date().toISOString();
      const nextSettings: WhatsappAutoReplySettings = {
        enabled,
        cooldownMinutes,
        fallbackEnabled,
      };

      if (waInt) {
        const nextMeta = {
          ...(waInt.metadata || {}),
          autoReplyConfig: nextSettings,
        };
        await patchDoc(
          `restaurants/${restaurantId}/integrations/${waInt.id}`,
          { metadata: nextMeta, updatedAt: nowIso },
          token
        );
      } else {
        const intId = nextNumericId();
        await setDoc(
          `restaurants/${restaurantId}/integrations/${intId}`,
          {
            id: intId,
            restaurantId,
            ownerUid: uid,
            provider: 'whatsapp',
            accountIdentity: String(restaurant.name || 'WhatsApp Inbox'),
            status: 'disconnected',
            permissions: ['whatsapp_business_messaging'],
            lastSyncAt: null,
            tokenExpiresAt: null,
            metadata: { autoReplyConfig: nextSettings },
            updatedAt: nowIso,
          },
          token
        );
      }

      await logAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'whatsapp.auto_reply.settings_updated',
        entityType: 'integration',
        entityId: 'whatsapp',
        metadata: nextSettings as unknown as Record<string, unknown>,
        idToken: token,
      });

      res.json({ settings: nextSettings });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to save automated response settings' });
    }
  }
);

app.post(
  '/api/v1/restaurants/:restaurantId/whatsapp/auto-replies/seed-presets',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const existing = await queryCollection<WhatsappAutoReplyRecord>(
        `restaurants/${restaurantId}`,
        'whatsappAutoReplies',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      );
      const existingTitles = new Set(existing.map((r) => r.title.trim().toLowerCase()));
      const created: WhatsappAutoReplyRecord[] = [];

      for (const preset of DEFAULT_WHATSAPP_AUTO_REPLY_PRESETS) {
        if (existingTitles.has(preset.title.trim().toLowerCase())) continue;
        const id = nextNumericId();
        const doc = buildWhatsappAutoReplyRecord({
          id,
          restaurantId,
          ownerUid: uid,
          ...preset,
          active: true,
        });
        const saved = await setDoc(
          `restaurants/${restaurantId}/whatsappAutoReplies/${id}`,
          doc,
          token
        );
        created.push(saved);
      }

      res.status(201).json({ createdCount: created.length, created });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to seed WhatsApp response presets' });
    }
  }
);

app.post(
  '/api/v1/restaurants/:restaurantId/whatsapp/auto-replies/test-match',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const sampleMessage = String(req.body?.sampleMessage || '').trim();
      const customerName = String(req.body?.customerName || 'Guest Customer').trim();
      if (!sampleMessage) {
        return res.status(400).json({ error: 'Enter a sample customer message to test rule matching.' });
      }

      const [{ settings }, rules] = await Promise.all([
        resolveWhatsappCredentialsAndSettings({ restaurantId, uid, token }),
        queryCollection<WhatsappAutoReplyRecord>(
          `restaurants/${restaurantId}`,
          'whatsappAutoReplies',
          [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
          token
        ),
      ]);

      const match = matchWhatsappAutoReply({
        inboundText: sampleMessage,
        customerName,
        restaurantName: String(restaurant.name || 'Paanagam'),
        rules,
        allowFallback: settings.fallbackEnabled,
      });

      const wouldAutoSend = Boolean(
        match.matched && settings.enabled && match.rule && !match.rule.requireManualReview
      );

      res.json({
        matched: match.matched,
        rule: match.rule,
        matchedKeywords: match.matchedKeywords,
        renderedReply: match.renderedReply,
        engineEnabled: settings.enabled,
        wouldAutoSend,
        reason: !match.matched
          ? 'No active automated response rule matched this inquiry.'
          : !settings.enabled
            ? 'Rule matched, but the Auto-Reply Engine is currently paused.'
            : match.rule?.requireManualReview
              ? 'Rule matched, marked as Manual Staff Review Only (will not auto-send).'
              : 'Rule matched and will auto-reply on incoming inquiries.',
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to test automated response matcher' });
    }
  }
);

app.post(
  '/api/v1/restaurants/:restaurantId/whatsapp/auto-replies/suggest-keywords',
  requireAuth,
  requireRole(['owner', 'manager']),
  aiRateLimiter,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const replyBody = String(req.body?.replyBody || '').trim();
      if (!replyBody) {
        return res.status(400).json({
          error: 'Enter an automated response message body first so Gemini can suggest trigger keywords.',
        });
      }

      const existingKeywords = sanitizeAutoReplyKeywords(req.body?.existingKeywords);
      const result = await geminiDataAnalyst.suggestAutoReplyKeywords({
        restaurantName: String(restaurant.name || 'Restaurant'),
        replyBody,
        title: typeof req.body?.title === 'string' ? req.body.title : undefined,
        category: typeof req.body?.category === 'string' ? req.body.category : undefined,
        matchType: typeof req.body?.matchType === 'string' ? req.body.matchType : undefined,
        language:
          req.body?.language === 'en' || req.body?.language === 'ta' || req.body?.language === 'bilingual'
            ? req.body.language
            : 'bilingual',
        existingKeywords,
      });

      res.json({
        englishKeywords: result.englishKeywords,
        tamilKeywords: result.tamilKeywords,
        combinedKeywords: result.combinedKeywords,
        rationale: result.rationale,
        execution: {
          model: result.execution.model,
          fallbackUsed: result.execution.fallbackUsed,
          durationMs: result.execution.durationMs,
        },
      });
    } catch (error: any) {
      const status = Number(error?.status || error?.statusCode || 0);
      if (status >= 400 && status < 600) {
        return res.status(status).json({
          error: error.message || 'Failed to generate Tamil and English trigger keywords.',
        });
      }
      return handleAiRouteError(res, error, 'Failed to generate Tamil and English trigger keywords.');
    }
  }
);

app.post(
  '/api/v1/restaurants/:restaurantId/whatsapp/auto-replies',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const title = String(req.body?.title || '').trim();
      const replyBody = String(req.body?.replyBody || '').trim();
      const matchType = req.body?.matchType || 'keywords';
      const keywords = sanitizeAutoReplyKeywords(req.body?.keywords);

      if (!title) {
        return res.status(400).json({ error: 'Rule title is required.' });
      }
      if (!replyBody) {
        return res.status(400).json({ error: 'Automated response message body is required.' });
      }
      if (matchType !== 'fallback' && keywords.length === 0) {
        return res.status(400).json({ error: 'Add at least one trigger keyword (or choose Fallback rule).' });
      }

      const id = nextNumericId();
      const record = buildWhatsappAutoReplyRecord({
        id,
        restaurantId,
        ownerUid: uid,
        title,
        category: req.body?.category,
        matchType,
        keywords,
        replyBody,
        language: req.body?.language,
        priority: req.body?.priority,
        active: req.body?.active !== false,
        requireManualReview: req.body?.requireManualReview === true,
      });

      const saved = await setDoc(
        `restaurants/${restaurantId}/whatsappAutoReplies/${id}`,
        record,
        token
      );
      res.status(201).json(saved);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to create automated WhatsApp response rule' });
    }
  }
);

app.put(
  '/api/v1/restaurants/:restaurantId/whatsapp/auto-replies/:ruleId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const ruleId = Number(req.params.ruleId);
      const token = req.idToken!;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const existing = await getDoc<WhatsappAutoReplyRecord>(
        `restaurants/${restaurantId}/whatsappAutoReplies/${ruleId}`,
        token
      );
      if (!existing) return res.status(404).json({ error: 'Automated response rule not found.' });

      const nextMatchType = req.body?.matchType ?? existing.matchType;
      const nextKeywords =
        req.body?.keywords !== undefined
          ? sanitizeAutoReplyKeywords(req.body.keywords)
          : existing.keywords;
      if (nextMatchType !== 'fallback' && nextKeywords.length === 0) {
        return res.status(400).json({ error: 'Add at least one trigger keyword (or choose Fallback rule).' });
      }

      const updatedRecord = buildWhatsappAutoReplyRecord({
        id: existing.id,
        restaurantId,
        ownerUid: existing.ownerUid,
        title: req.body?.title ?? existing.title,
        category: req.body?.category ?? existing.category,
        matchType: nextMatchType,
        keywords: nextKeywords,
        replyBody: req.body?.replyBody ?? existing.replyBody,
        language: req.body?.language ?? existing.language,
        priority: req.body?.priority ?? existing.priority,
        active: req.body?.active !== undefined ? Boolean(req.body.active) : existing.active,
        requireManualReview:
          req.body?.requireManualReview !== undefined
            ? Boolean(req.body.requireManualReview)
            : existing.requireManualReview,
        triggerCount: existing.triggerCount,
        lastTriggeredAt: existing.lastTriggeredAt,
        createdAt: existing.createdAt,
        updatedAt: new Date().toISOString(),
      });

      const saved = await setDoc(
        `restaurants/${restaurantId}/whatsappAutoReplies/${ruleId}`,
        updatedRecord,
        token
      );
      res.json(saved);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update automated WhatsApp response rule' });
    }
  }
);

app.delete(
  '/api/v1/restaurants/:restaurantId/whatsapp/auto-replies/:ruleId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const ruleId = Number(req.params.ruleId);
      const token = req.idToken!;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      await deleteDoc(`restaurants/${restaurantId}/whatsappAutoReplies/${ruleId}`, token);
      res.json({ deleted: true, id: ruleId });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to delete automated WhatsApp response rule' });
    }
  }
);

async function drainAndPersistQueuedWhatsAppMessages(params: {
  organisationId: number;
  restaurantId: number;
  restaurantName: string;
  uid: string;
  token: string;
  phoneNumberId: string;
  dispatchAutoReplies?: boolean;
}): Promise<number> {
  const pendingInbound = drainPendingWebhookMessages({
    restaurantId: params.restaurantId,
    phoneNumberId: params.phoneNumberId,
  });

  if (pendingInbound.length === 0) return 0;

  let persistedCount = 0;
  for (const queued of pendingInbound) {
    const msgId = nextNumericId();
    const record = buildWhatsappMessageRecord({
      id: msgId,
      restaurantId: params.restaurantId,
      ownerUid: params.uid,
      customerPhone: queued.customerPhone,
      customerName: queued.customerName,
      waId: queued.waId,
      direction: 'inbound',
      messageType: queued.messageType,
      body: queued.body,
      wamid: queued.wamid,
      deliveryMode: 'meta_webhook',
      status: 'received',
      mediaMetadata: queued.mediaMetadata || null,
      createdAt: queued.receivedAt,
    });

    await setDoc(
      `restaurants/${params.restaurantId}/whatsappMessages/${msgId}`,
      record,
      params.token
    )
      .then(() => {
        persistedCount += 1;
      })
      .catch((err) => {
        console.error('Failed persisting queued webhook message:', err);
      });

    if (params.dispatchAutoReplies) {
      await evaluateAndDispatchWhatsappAutoReply({
        organisationId: params.organisationId,
        restaurantId: params.restaurantId,
        restaurantName: params.restaurantName,
        uid: params.uid,
        token: params.token,
        customerPhone: queued.customerPhone,
        customerName: queued.customerName,
        inboundBody: queued.body,
      }).catch((err) => {
        console.error('Queued webhook auto-reply dispatch failed:', err);
      });
    }
  }

  return persistedCount;
}

// Fetch WhatsApp messages for a restaurant (authenticated)
app.get('/api/v1/restaurants/:restaurantId/whatsapp/messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const { waInt, phoneNumberId } = await resolveWhatsappCredentialsAndSettings({
      restaurantId,
      uid,
      token,
    });
    const configuredPhoneId = phoneNumberId || DEFAULT_WHATSAPP_PHONE_NUMBER_ID;
    const configuredVerifyToken = readWhatsappWebhookToken(waInt?.metadata?.webhookVerifyToken);

    registerRuntimeWhatsappOwnerSession({
      restaurantId,
      organisationId: req.organisationId!,
      restaurantName: String(restaurant.name || 'Paanagam'),
      uid,
      token,
      webhookVerifyToken: configuredVerifyToken,
      phoneNumberId: configuredPhoneId,
    });

    await drainAndPersistQueuedWhatsAppMessages({
      organisationId: req.organisationId!,
      restaurantId,
      restaurantName: String(restaurant.name || 'Paanagam'),
      uid,
      token,
      phoneNumberId: configuredPhoneId,
      dispatchAutoReplies: true,
    });

    const rawMessages = await queryCollection<WhatsappMessageRecord>(
      `restaurants/${restaurantId}`,
      'whatsappMessages',
      [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
      token
    ).catch(() => []);

    const messages = mergeMessagesWithStore(
      restaurantId,
      rawMessages.filter((m) => !isSimulatedWhatsappMessage(m))
    ).filter((m) => !isSimulatedWhatsappMessage(m));
    res.json(redactWhatsappSecrets({ messages }));
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load WhatsApp messages' });
  }
});

// Full WhatsApp Two-Way Inbox API (Conversations, Messages, Unread, 24h Window, AI Suggestions, CRM, Health)
app.get('/api/v1/restaurants/:restaurantId/whatsapp/inbox', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    await purgeLegacyTestData({
      restaurantId,
      ownerUid: uid,
      idToken: token,
    });

    const { waInt, phoneNumberId } = await resolveWhatsappCredentialsAndSettings({
      restaurantId,
      uid,
      token,
    });
    const configuredPhoneId = phoneNumberId || DEFAULT_WHATSAPP_PHONE_NUMBER_ID;
    const configuredVerifyToken = readWhatsappWebhookToken(waInt?.metadata?.webhookVerifyToken);

    registerRuntimeWhatsappOwnerSession({
      restaurantId,
      organisationId: req.organisationId!,
      restaurantName: String(restaurant.name || 'Paanagam'),
      uid,
      token,
      webhookVerifyToken: configuredVerifyToken,
      phoneNumberId: configuredPhoneId,
    });

    await drainAndPersistQueuedWhatsAppMessages({
      organisationId: req.organisationId!,
      restaurantId,
      restaurantName: String(restaurant.name || 'Paanagam'),
      uid,
      token,
      phoneNumberId: configuredPhoneId,
      dispatchAutoReplies: true,
    });

    const rawMessages = await queryCollection<WhatsappMessageRecord>(
      `restaurants/${restaurantId}`,
      'whatsappMessages',
      [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
      token
    ).catch(() => []);

    const cleanFirestoreMessages = rawMessages.filter((m) => !isSimulatedWhatsappMessage(m));
    const inbox = buildWhatsappInboxPayload({
      restaurantId,
      firestoreMessages: cleanFirestoreMessages,
    });

    res.json(redactWhatsappSecrets(inbox));
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load WhatsApp inbox' });
  }
});

// Explicit "Fetch WhatsApp Chats" Sync: drains queued Meta webhooks, syncs Firestore + local store,
// and probes Meta WhatsApp Cloud API live phone health & approved templates.
app.post('/api/v1/restaurants/:restaurantId/whatsapp/fetch-chats', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    await purgeLegacyTestData({
      restaurantId,
      ownerUid: uid,
      idToken: token,
    });

    const { waInt, phoneNumberId, accessToken } = await resolveWhatsappCredentialsAndSettings({
      restaurantId,
      uid,
      token,
    });
    const configuredPhoneId = phoneNumberId || DEFAULT_WHATSAPP_PHONE_NUMBER_ID;
    const configuredWabaId = resolveEffectiveWhatsappWabaId(waInt?.metadata?.wabaId);
    const configuredVerifyToken = readWhatsappWebhookToken(waInt?.metadata?.webhookVerifyToken);

    registerRuntimeWhatsappOwnerSession({
      restaurantId,
      organisationId: req.organisationId!,
      restaurantName: String(restaurant.name || 'Paanagam'),
      uid,
      token,
      webhookVerifyToken: configuredVerifyToken,
      phoneNumberId: configuredPhoneId,
    });

    const drainedQueuedCount = await drainAndPersistQueuedWhatsAppMessages({
      organisationId: req.organisationId!,
      restaurantId,
      restaurantName: String(restaurant.name || 'Paanagam'),
      uid,
      token,
      phoneNumberId: configuredPhoneId,
      dispatchAutoReplies: true,
    });

    const [rawMessages, cloudProbe] = await Promise.all([
      queryCollection<WhatsappMessageRecord>(
        `restaurants/${restaurantId}`,
        'whatsappMessages',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      ).catch(() => []),
      probeWhatsAppCloudAccountAndTemplates({
        phoneNumberId: configuredPhoneId,
        wabaId: configuredWabaId,
        apiVersion: resolveWhatsappGraphApiVersion(),
        accessToken,
      }),
    ]);

    const cleanFirestoreMessages = rawMessages.filter((m) => !isSimulatedWhatsappMessage(m));
    const inbox = buildWhatsappInboxPayload({
      restaurantId,
      firestoreMessages: cleanFirestoreMessages,
    });

    const totalConversations = inbox.conversations.length;
    const totalMessages = inbox.messages.length;

    let note = '';
    if (totalConversations > 0) {
      note = `Fetched ${totalConversations} WhatsApp conversation${totalConversations === 1 ? '' : 's'} (${totalMessages} message${totalMessages === 1 ? '' : 's'})${drainedQueuedCount > 0 ? `, including ${drainedQueuedCount} newly queued webhook message${drainedQueuedCount === 1 ? '' : 's'}` : ''}.`;
    } else if (cloudProbe.cloudApiConnected) {
      note = `Meta Cloud API ${cloudProbe.apiVersion} is connected for Phone ID ${cloudProbe.phoneNumberId}${cloudProbe.verifiedName ? ` (${cloudProbe.verifiedName})` : ''}, with 0 stored chats so far. Customer chats arrive via webhook forwarding from ${PAANAGAM_WHATSAPP_CONFIG.preservedWebsiteWebhookUrl} to ${cloudProbe.displayPhoneNumber || PAANAGAM_WHATSAPP_CONFIG.displayNumber}.`;
    } else {
      note = `Synced Firestore & webhook queue (0 conversations found). ${cloudProbe.error || 'Connect Meta WhatsApp Cloud API access token & webhook subscription in Health & Setup to receive live customer chats.'}`;
    }

    res.json(
      redactWhatsappSecrets({
        ...inbox,
        syncSummary: {
          syncedAt: new Date().toISOString(),
          firestoreMessagesCount: cleanFirestoreMessages.length,
          drainedQueuedCount,
          totalConversations,
          totalMessages,
          phoneNumberId: cloudProbe.phoneNumberId,
          wabaId: cloudProbe.wabaId,
          apiVersion: cloudProbe.apiVersion,
          cloudApiConnected: cloudProbe.cloudApiConnected,
          displayPhoneNumber: cloudProbe.displayPhoneNumber,
          verifiedName: cloudProbe.verifiedName,
          qualityRating: cloudProbe.qualityRating,
          accountStatus: cloudProbe.accountStatus,
          templatesCount: cloudProbe.approvedTemplates.length,
          approvedTemplates: cloudProbe.approvedTemplates,
          cloudError: cloudProbe.error,
          note,
        },
      })
    );
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to fetch WhatsApp chats' });
  }
});

// Real-Time Server-Sent Events (SSE) Push Stream for WhatsApp Inbox
app.get('/api/v1/restaurants/:restaurantId/whatsapp/stream', async (req, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const authHeader = req.headers.authorization;
    const bearer =
      authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : queryToken;

    if (!bearer) {
      return res.status(401).json({ error: 'Missing authentication token for WhatsApp stream.' });
    }

    const decoded = await adminAuth.verifyIdToken(bearer);
    const restDoc = await getDoc<Record<string, any>>(`restaurants/${restaurantId}`, bearer).catch(() => null);
    if (!restDoc || restDoc.ownerUid !== decoded.uid) {
      return res.status(403).json({ error: 'Forbidden: Restaurant access denied.' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (eventName: string, data: Record<string, any>) => {
      res.write(`event: ${eventName}\n`);
      res.write(`data: ${JSON.stringify(redactWhatsappSecrets(data))}\n\n`);
    };

    writeEvent('whatsapp:connected', {
      restaurantId,
      connectedAt: new Date().toISOString(),
    });

    const listener = (evt: WhatsappRealtimeEvent) => {
      if (evt.restaurantId !== restaurantId) return;
      writeEvent(evt.type, {
        ...evt.payload,
        timestamp: evt.timestamp,
      });
    };

    whatsappRealtimeBus.on(`restaurant:${restaurantId}`, listener);

    const heartbeat = setInterval(() => {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      whatsappRealtimeBus.off(`restaurant:${restaurantId}`, listener);
      res.end();
    });
  } catch (err: any) {
    if (!res.headersSent) {
      res.status(401).json({ error: err?.message || 'Unauthorized WhatsApp stream.' });
    }
  }
});

// Mark Conversation Read by Operator
app.post(
  '/api/v1/restaurants/:restaurantId/whatsapp/conversations/:phone/read',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, req.idToken!);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const updatedCount = await markConversationReadByOperator({
        restaurantId,
        customerPhone: String(req.params.phone || ''),
        ownerUid: req.user!.uid,
        idToken: req.idToken!,
      });
      res.json({ ok: true, updatedCount });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to mark conversation read' });
    }
  }
);

// Update or Reset Conversation Intent Metadata Tags
app.put(
  '/api/v1/restaurants/:restaurantId/whatsapp/conversations/:phone/tags',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, req.idToken!);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const addTagRaw = req.body?.addTag;
      const removeTagRaw = req.body?.removeTag;
      const resetAuto = req.body?.resetAuto === true;

      const addTag: WhatsappTagKey | undefined = isValidWhatsappTagKey(addTagRaw)
        ? addTagRaw
        : undefined;
      const removeTag: WhatsappTagKey | undefined = isValidWhatsappTagKey(removeTagRaw)
        ? removeTagRaw
        : undefined;

      if (!resetAuto && !addTag && !removeTag) {
        return res.status(400).json({
          error: 'Provide a valid addTag, removeTag, or resetAuto flag.',
        });
      }

      const result = updateWhatsappConversationTags({
        restaurantId,
        customerPhone: String(req.params.phone || ''),
        addTag,
        removeTag,
        resetAuto,
      });
      res.json({ ok: true, ...result });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update conversation tags' });
    }
  }
);

// Generate / Regenerate Bilingual Tamil + English AI Suggested Reply
app.post(
  '/api/v1/restaurants/:restaurantId/whatsapp/ai-suggest',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const inboundBody = String(req.body?.inboundBody || '').trim();
      const customerName = String(req.body?.customerName || 'Guest').trim();
      const messageId = Number(req.body?.messageId || 0);
      if (!inboundBody) {
        return res.status(400).json({ error: 'Customer message text is required for AI suggestion.' });
      }

      const menuDocs = await queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'menuItems',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      ).catch(() => []);

      const suggestion = await analyzeAndDraftWhatsappReply({
        restaurantId,
        restaurantName: String(restaurant.name || 'Paanagam'),
        ownerUid: uid,
        idToken: token,
        customerName,
        inboundBody,
        menuItems: menuDocs.map((m) => ({
          name: String(m.name || ''),
          price: m.price ? String(m.price) : undefined,
          category: m.category ? String(m.category) : undefined,
        })),
        brandContext: String(restaurant.brandDescription || ''),
      });

      if (messageId > 0) {
        attachAiSuggestionToMessage(restaurantId, messageId, suggestion);
        await patchDoc(
          `restaurants/${restaurantId}/whatsappMessages/${messageId}`,
          {
            aiSuggestion: suggestion,
            intent: suggestion.intent,
            escalated: suggestion.escalateToHuman,
          },
          token
        ).catch(() => {});
      }

      res.json({ suggestion });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to generate AI reply suggestion' });
    }
  }
);

// Dismiss an AI Suggested Reply
app.post(
  '/api/v1/restaurants/:restaurantId/whatsapp/ai-suggest/:messageId/dismiss',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const messageId = Number(req.params.messageId);
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, req.idToken!);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const dismissed = dismissAiSuggestion(restaurantId, messageId);
      res.json({ ok: true, dismissed });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to dismiss AI suggestion' });
    }
  }
);

// Secure Server-Side WhatsApp Media Download Proxy (Never Exposes Access Token)
app.get(
  '/api/v1/restaurants/:restaurantId/whatsapp/media/:mediaId',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const mediaId = String(req.params.mediaId || '').trim();
      if (!mediaId || !/^[a-zA-Z0-9_\-.]+$/.test(mediaId)) {
        return res.status(400).json({ error: 'Invalid media ID.' });
      }
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, req.idToken!);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const { accessToken } = await resolveWhatsappCredentialsAndSettings({
        restaurantId,
        uid: req.user!.uid,
        token: req.idToken!,
      });
      if (!accessToken) {
        return res.status(400).json({
          error: 'WhatsApp Cloud API access token is required to download media attachments.',
        });
      }

      const media = await fetchWhatsappMediaBinary({ mediaId, accessToken });
      res.setHeader('Content-Type', media.contentType);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(media.buffer);
    } catch (error: any) {
      res.status(502).json({ error: error.message || 'Failed to download WhatsApp media' });
    }
  }
);

// WhatsApp Integration Health Panel Telemetry
app.get('/api/v1/restaurants/:restaurantId/whatsapp/health', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

    const { waInt, phoneNumberId, accessToken, settings } = await resolveWhatsappCredentialsAndSettings({
      restaurantId,
      uid,
      token,
    });
    const rawMessages = await queryCollection<WhatsappMessageRecord>(
      `restaurants/${restaurantId}`,
      'whatsappMessages',
      [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
      token
    ).catch(() => []);

    const inbox = buildWhatsappInboxPayload({
      restaurantId,
      firestoreMessages: rawMessages,
    });

    const prodUrls = resolveProductionUrls(process.env, FALLBACK_DEV_APP_URL);
    const whatsappAppSecretConfigured = Boolean(resolveWhatsappAppSecret(process.env));
    const secretIsolationValid = !isCrossAppSecretReuse(process.env);
    const whatsappMetaAppId = resolveWhatsappMetaAppId();
    const businessPortfolioId = resolveWhatsappBusinessPortfolioId();
    const wabaId = resolveEffectiveWhatsappWabaId(waInt?.metadata?.wabaId);
    const graphApiVersion = resolveWhatsappGraphApiVersion();

    res.json(
      redactWhatsappSecrets({
        connectionStatus: waInt?.status || 'pending_token',
        whatsappMetaAppId,
        businessPortfolioId,
        wabaId,
        phoneNumberId: phoneNumberId || DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
        displayPhoneNumber: String(
          waInt?.metadata?.displayPhoneNumber ||
            process.env.WHATSAPP_DISPLAY_NUMBER ||
            PAANAGAM_WHATSAPP_CONFIG.displayNumber
        ),
        graphApiVersion,
        hasAccessTokenVaulted: Boolean(accessToken),
        metaAppSecretConfigured: whatsappAppSecretConfigured,
        whatsappAppSecretConfigured,
        crossAppSecretIsolationValid: secretIsolationValid,
        autoReplyEnabled: settings.enabled,
        webhookUrls: {
          primaryShared: prodUrls.whatsappWebhookUrl,
          primaryDev: prodUrls.whatsappWebhookUrl,
          preservedMetaCallback: PAANAGAM_WHATSAPP_CONFIG.preservedWebsiteWebhookUrl,
          posWebhook: PAANAGAM_WHATSAPP_CONFIG.posWebhookUrl,
          legacyShared: `${prodUrls.appUrl}/whatsapp/webhook`,
          legacyDev: `${prodUrls.appUrl}/whatsapp/webhook`,
        },
        webhookVerifyTokenConfigured: Boolean(readWhatsappWebhookToken(waInt?.metadata?.webhookVerifyToken)),
        health: inbox.health,
        unreadTotal: inbox.unreadTotal,
        escalatedTotal: inbox.escalatedTotal,
        deadLettersCount: inbox.deadLetters.filter((d) => d.status === 'pending').length,
        deadLetters: inbox.deadLetters.slice(0, 10),
      })
    );
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load WhatsApp health status' });
  }
});

// Live Self-Test for /api/webhooks/whatsapp (GET verification + signed POST event with WHATSAPP_META_APP_SECRET)
app.post(
  '/api/v1/restaurants/:restaurantId/whatsapp/test-webhook',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const { waInt, phoneNumberId } = await resolveWhatsappCredentialsAndSettings({
        restaurantId,
        uid,
        token,
      });
      const binding = getPbosWebhookBinding();
      if (!binding || binding.restaurantId !== restaurantId || binding.phoneNumberId !== phoneNumberId ||
          binding.wabaId !== resolveEffectiveWhatsappWabaId(waInt?.metadata?.wabaId)) {
        return res.status(409).json({ error: 'Configure and verify the dedicated PBOS tenant, phone and WABA binding first.' });
      }
      const verifyToken = readWhatsappWebhookToken(waInt?.metadata?.webhookVerifyToken);
      if (!verifyToken || !resolveWhatsappAppSecret(process.env) || isCrossAppSecretReuse(process.env)) {
        return res.status(409).json({ error: 'Configure private, isolated PBOS webhook credentials first.' });
      }
      registerRuntimeWhatsappOwnerSession({
        restaurantId, organisationId: req.organisationId!, restaurantName: String(restaurant.name || 'Paanagam'),
        uid, token, phoneNumberId: binding.phoneNumberId, webhookVerifyToken: verifyToken,
      });
      const challengeVal = `lb_verify_${Date.now()}`;
      const baseUrl = `http://127.0.0.1:${PORT}/api/webhooks/whatsapp`;

      // 1. Real HTTP GET challenge test
      const getRes = await fetch(
        `${baseUrl}?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(verifyToken)}&hub.challenge=${encodeURIComponent(challengeVal)}&restaurant_id=${restaurantId}`
      );
      const getBody = await getRes.text();
      const getPassed = getRes.status === 200 && getBody === challengeVal;

      // 2. Real HTTP POST event test (signed strictly with WHATSAPP_META_APP_SECRET if set)
      const testWamid = `wamid.probe_${Date.now()}`;
      const samplePayload = {
        object: 'whatsapp_business_account',
        entry: [
          {
            id: resolveEffectiveWhatsappWabaId(waInt?.metadata?.wabaId),
            changes: [
              {
                field: 'messages',
                value: {
                  messaging_product: 'whatsapp',
                  metadata: {
                    display_phone_number: PAANAGAM_WHATSAPP_CONFIG.displayDigits,
                    phone_number_id: phoneNumberId || DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
                  },
                  contacts: [{ profile: { name: 'Automated Probe' }, wa_id: PAANAGAM_WHATSAPP_CONFIG.displayDigits }],
                  messages: [
                    {
                      from: PAANAGAM_WHATSAPP_CONFIG.displayDigits,
                      id: testWamid,
                      timestamp: String(Math.floor(Date.now() / 1000)),
                      type: 'text',
                      text: { body: 'Webhook connectivity probe' },
                    },
                  ],
                },
              },
            ],
          },
        ],
      };
      const rawJson = JSON.stringify(samplePayload);
      const waAppSecret = resolveWhatsappAppSecret(process.env);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (waAppSecret) {
        headers['X-Hub-Signature-256'] = computeMetaWebhookSignature(rawJson, waAppSecret);
      }

      const postRes = await fetch(`${baseUrl}?restaurant_id=${restaurantId}`, {
        method: 'POST',
        headers,
        body: rawJson,
      });
      const postBody = await postRes.text();
      const postPassed = postRes.status === 200 && postBody === 'EVENT_RECEIVED';

      res.json({
        ok: getPassed && postPassed,
        checkedAt: new Date().toISOString(),
        endpoint: '/api/webhooks/whatsapp',
        getVerification: {
          passed: getPassed,
          httpStatus: getRes.status,
          detail: getPassed
            ? 'GET /api/webhooks/whatsapp echoed hub.challenge cleanly.'
            : `Expected 200 + challenge echo, got HTTP ${getRes.status}.`,
        },
        postIngestion: {
          passed: postPassed,
          httpStatus: postRes.status,
          signatureChecked: Boolean(waAppSecret),
          detail: postPassed
            ? 'POST /api/webhooks/whatsapp accepted event with HTTP 200 EVENT_RECEIVED.'
            : `POST test failed with HTTP ${postRes.status}: ${postBody}`,
        },
        note: waAppSecret
          ? `Local webhook endpoint verified with WHATSAPP_META_APP_SECRET HMAC-SHA256. Preserved Meta callback remains ${PAANAGAM_WHATSAPP_CONFIG.preservedWebsiteWebhookUrl}.`
          : `Local webhook endpoint verified. Set WHATSAPP_META_APP_SECRET in server environment for fail-closed signature verification.`,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Webhook self-test failed' });
    }
  }
);

// WhatsApp Automation Triggers GET / PUT
app.get('/api/v1/restaurants/:restaurantId/whatsapp/automations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const restaurantId = Number(req.params.restaurantId);
    const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, req.idToken!);
    if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });
    res.json({
      automations: getWhatsappAutomations(restaurantId),
      deadLetters: getWhatsappDeadLetters(restaurantId).slice(0, 20),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load WhatsApp automations' });
  }
});

app.put(
  '/api/v1/restaurants/:restaurantId/whatsapp/automations',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, req.idToken!);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });
      const updates = Array.isArray(req.body?.automations) ? req.body.automations : [];
      const automations = updateWhatsappAutomations(restaurantId, updates);
      res.json({ automations });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update WhatsApp automations' });
    }
  }
);

// Send WhatsApp message (authenticated, explicit owner confirmation — supports text, image, video, document, audio, interactive buttons/list, template)
app.post(
  '/api/v1/restaurants/:restaurantId/whatsapp/send',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      if (req.body?.confirmOwnerSend !== true) {
        return res.status(400).json({
          error: 'Explicit owner approval is required before dispatching outbound WhatsApp replies.',
        });
      }

      if (req.body?.bypass24HourWindowCheck === true) {
        return res.status(400).json({ error: 'The WhatsApp service window cannot be bypassed.' });
      }

      const phoneCheck = validateE164Digits(req.body?.recipientPhone);
      if (!phoneCheck.valid) {
        return res.status(400).json({ error: phoneCheck.error });
      }
      const recipientPhone = phoneCheck.digits;

      const validModes: WhatsappOutboundMode[] = [
        'text',
        'template',
        'image',
        'video',
        'document',
        'audio',
        'interactive_buttons',
        'interactive_list',
      ];
      const mode: WhatsappOutboundMode = validModes.includes(req.body?.mode)
        ? req.body.mode
        : 'text';
      const messageText = String(req.body?.messageText || '').trim();

      if (mode === 'text' && !messageText) {
        return res.status(400).json({ error: 'Message text is required.' });
      }
      if (
        (mode === 'image' || mode === 'video' || mode === 'document' || mode === 'audio') &&
        !req.body?.mediaUrl &&
        !req.body?.mediaId
      ) {
        return res.status(400).json({
          error: `Provide a mediaUrl or mediaId when sending a WhatsApp ${mode} message.`,
        });
      }

      const { phoneNumberId, accessToken } = await resolveWhatsappCredentialsAndSettings({
        restaurantId,
        uid,
        token,
      });

      const result = await dispatchWhatsappOutboundMessage({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        phoneNumberId: phoneNumberId || DEFAULT_WHATSAPP_PHONE_NUMBER_ID,
        accessToken,
        recipientPhone,
        customerName: req.body?.customerName ? String(req.body.customerName) : undefined,
        mode,
        messageText,
        templateName: req.body?.templateName ? String(req.body.templateName) : undefined,
        languageCode: req.body?.languageCode ? String(req.body.languageCode) : undefined,
        templateComponents: Array.isArray(req.body?.templateComponents)
          ? req.body.templateComponents
          : undefined,
        mediaUrl: req.body?.mediaUrl ? String(req.body.mediaUrl) : undefined,
        mediaId: req.body?.mediaId ? String(req.body.mediaId) : undefined,
        caption: req.body?.caption ? String(req.body.caption) : undefined,
        filename: req.body?.filename ? String(req.body.filename) : undefined,
        interactiveHeader: req.body?.interactiveHeader ? String(req.body.interactiveHeader) : undefined,
        interactiveFooter: req.body?.interactiveFooter ? String(req.body.interactiveFooter) : undefined,
        buttons: Array.isArray(req.body?.buttons) ? req.body.buttons : undefined,
        listButtonText: req.body?.listButtonText ? String(req.body.listButtonText) : undefined,
        listSections: Array.isArray(req.body?.listSections) ? req.body.listSections : undefined,
        isPromotional: req.body?.isPromotional === true,
        forceSandbox: false,
        bypass24HourWindowCheck: false,
        idempotencyKey: req.body?.idempotencyKey ? String(req.body.idempotencyKey) : undefined,
        approvedSuggestionMessageId: req.body?.approvedSuggestionMessageId
          ? Number(req.body.approvedSuggestionMessageId)
          : undefined,
      });

      res.json(redactWhatsappSecrets(result));
    } catch (error: any) {
      const status = typeof error?.statusCode === 'number' ? error.statusCode : 500;
      res.status(status).json({
        error: error.message || 'Failed to send WhatsApp message',
        ...(error?.code ? { code: error.code } : {}),
      });
    }
  }
);

// Cloud Firestore Connectivity & Latency Diagnostics (on-demand)
app.get('/api/v1/system/db-diagnostics', requireAuth, async (req: AuthRequest, res) => {
  const startNs = process.hrtime.bigint();
  const target = getFirestoreTargetInfo();
  try {
    await getDoc(`organisations/${req.organisationId!}`, req.idToken!);

    const latencyMs = Number((Number(process.hrtime.bigint() - startNs) / 1_000_000).toFixed(2));
    const status = latencyMs < 500 ? 'healthy' : 'degraded';

    res.json({
      status,
      region: 'asia-south1 / nam5',
      engine: `Cloud Firestore (${target.databaseId})`,
      latencyMs,
      pool: {
        totalCount: 1,
        idleCount: 0,
        waitingCount: 0,
        max: 100,
      },
      checkedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    const latencyMs = Number((Number(process.hrtime.bigint() - startNs) / 1_000_000).toFixed(2));
    console.error('Firestore diagnostic check failed:', error);
    res.status(503).json({
      status: 'error',
      region: 'asia-south1 / nam5',
      engine: `Cloud Firestore (${target.databaseId})`,
      latencyMs,
      pool: {
        totalCount: 0,
        idleCount: 0,
        waitingCount: 0,
        max: 100,
      },
      checkedAt: new Date().toISOString(),
      error: error?.message || 'Unable to reach Cloud Firestore database.',
    });
  }
});

// Vite / Static Frontend Serving
async function startServer() {
  // A tagged zero-traffic revision can still execute startup code. Disable known
  // automatic jobs explicitly during candidate smoke testing; normal production is unchanged.
  const candidateMode = process.env.PBOS_CANDIDATE_MODE === '1';
  validateAiConfigAtStartup();

  // Automatically register this Intelligence instance's live production endpoint if configured
  const configuredProductionUrl = String(
    process.env.PRODUCTION_APP_URL || process.env.PAANAGAM_INTELLIGENCE_URL || ''
  ).trim();
  if (!candidateMode && configuredProductionUrl) {
    try {
      const { registerDynamicAppEndpoint } = await import('./src/services/ecosystem-registry.ts');
      registerDynamicAppEndpoint({
        appKey: 'intelligence',
        deploymentUrl: configuredProductionUrl,
        webhookUrl: `${configuredProductionUrl.replace(/\/+$/, '')}/api/v1/routing/events`,
        firebaseProjectId: getFirestoreTargetInfo().projectId,
        capabilities: [
          'stateless_routing_gateway',
          'whatsapp_cloud_gateway',
          'meta_publishing_gateway',
          'google_business_gateway',
          'gemini_intelligence',
        ],
        eventSchemaVersion: '2.0',
        authIdentity: 'paanagam-intelligence',
        allowLoopback: process.env.NODE_ENV === 'test',
      });
    } catch (err) {
      console.warn('Startup self-registration skipped:', (err as Error)?.message || err);
    }
  }

  // Start centralized server-side 1-hour Google Business Profile sync scheduler (survives restarts)
  if (!candidateMode && !(process.env.NODE_ENV === 'test' && process.env.PBOS_TEST_HARNESS === '1')) {
    gbpSyncManager.start();
    geminiDataAnalyst.startSchedulerHeartbeat();
    startReviewResponderScheduler();
    startMasterUpgradeScheduler();
    startComplianceDeadlineScheduler();

  }

  // Never serve SPA index.html for unmatched backend API routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ ok: false, error: 'API endpoint not found.' });
  });

  if (process.env.NODE_ENV === 'test' && process.env.PBOS_TEST_HARNESS === '1') {
    // HTTP contract tests exercise the real API; UI behavior has its own acceptance runner.
    app.get('*', (_req, res) => res.sendFile(path.resolve(__dirname, 'index.html')));
  } else if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const NO_CACHE_STATIC_FILES = new Set([
      'index.html',
      'sw.js',
      'registerSW.js',
      'manifest.webmanifest',
    ]);
    app.use(
      '/assets',
      express.static(path.join(distPath, 'assets'), {
        immutable: true,
        maxAge: '1y',
        fallthrough: true,
      })
    );
    // Missing hashed JS/CSS chunks must return 404 (never index.html) so stale clients detect chunk mismatch cleanly.
    app.use('/assets', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.status(404).type('text/plain').send('Asset not found');
    });
    app.use(
      express.static(distPath, {
        etag: true,
        setHeaders: (res, filePath) => {
          const baseName = path.basename(filePath);
          if (NO_CACHE_STATIC_FILES.has(baseName)) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=300');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, process.env.NODE_ENV === 'test' ? '127.0.0.1' : '0.0.0.0', () => {
    console.log(
      `Paanagam Intelligence API & Owner Dashboard listening on port ${PORT} (NODE_ENV=${process.env.NODE_ENV || 'development'})`
    );
  });
  // POS owns receipt dispatch. Do not start the retired PBOS receipt recovery worker.

  const stopWhatsappInboxWorker = !candidateMode && process.env.PBOS_WHATSAPP_INBOX_WORKER_ENABLED === '1'
    ? startPbosWhatsappInboxWorker(getMasterFirestore(), getPbosWebhookBinding)
    : async () => {};

  const stopWebsiteMonitoring = candidateMode ? async () => {} : startConfiguredWebsiteMonitoring(process.env);

  // Graceful shutdown for Cloud Run scale-to-zero (SIGTERM) without dropping in-flight requests
  const shutdown = (signal: string) => {

    const whatsappDrain = stopWhatsappInboxWorker();
    console.log(`Received ${signal}; draining in-flight HTTP requests...`);
    const monitoringDrain = stopWebsiteMonitoring();
    server.close(() => {
      void Promise.allSettled([monitoringDrain, whatsappDrain]).finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer();
