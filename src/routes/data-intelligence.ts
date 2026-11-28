import { Router } from 'express';
import {
  deleteDoc,
  getDoc,
  nextNumericId,
  patchDoc,
  queryCollection,
  setDoc,
} from '../db/firestore-rest.ts';
import { decryptCredential, encryptCredential } from '../lib/crypto.ts';
import {
  requireAuth,
  requireRole,
  verifyRestaurantTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import { aiRateLimiter } from '../middleware/ai-error.ts';
import {
  buildCompetitorSnapshot,
  buildDeterministicDataIntelligence,
  buildGbpMetricsSnapshot,
  buildInternalDataSnapshot,
  buildReviewsMetricsSnapshot,
  fetchGa4Metrics,
  fetchMetaInsights,
  resolveDateWindow,
  resolveGa4Credentials,
  type DataSourceKey,
  type DateRangePreset,
  type DeterministicDataIntelligencePayload,
  type Ga4ConnectorCredentials,
  type MetaConnectorCredentials,
} from '../services/data-intelligence-connectors.ts';
import {
  ANALYST_PRESET_PROMPTS,
  geminiDataAnalyst,
  getGeminiAnalystModelConfig,
  type AnalyticsModuleType,
  type ScheduleCadence,
} from '../services/gemini-data-analyst.ts';
import { isSeededUnifiedFeedbackRecord } from '../db/purge-test-data.ts';
import {
  approveUnifiedFeedbackReply,
  enrichMetaMetricsSnapshotWithPersistentConnection,
  getCachedPersistentMetaState,
  isSyntheticMetaToken,
  startMetaPersistentHealthMonitor,
  syncAndLoadUnifiedCustomerFeedback,
  syncPersistentMetaConnectionToFirestore,
} from '../services/unified-feedback-service.ts';

startMetaPersistentHealthMonitor();

export const dataIntelligenceRouter = Router();

const ALL_SOURCES: DataSourceKey[] = [
  'ga4',
  'gbp',
  'meta',
  'reviews',
  'internal',
  'competitors',
];

const VALID_MODULES = new Set<AnalyticsModuleType>([
  'comprehensive',
  'executive',
  'marketing',
  'google_seo',
  'customer',
  'restaurant_growth',
  'competitor',
]);

function parseSelectedSources(raw: unknown): DataSourceKey[] {
  if (Array.isArray(raw)) {
    const filtered = raw
      .map((s) => String(s || '').toLowerCase().trim())
      .filter((s): s is DataSourceKey => (ALL_SOURCES as string[]).includes(s));
    return filtered.length > 0 ? Array.from(new Set(filtered)) : [...ALL_SOURCES];
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parts = raw
      .split(',')
      .map((s) => s.toLowerCase().trim())
      .filter((s): s is DataSourceKey => (ALL_SOURCES as string[]).includes(s));
    return parts.length > 0 ? Array.from(new Set(parts)) : [...ALL_SOURCES];
  }
  return [...ALL_SOURCES];
}

function parseModule(raw: unknown): AnalyticsModuleType {
  const s = String(raw || 'comprehensive').toLowerCase().trim() as AnalyticsModuleType;
  return VALID_MODULES.has(s) ? s : 'comprehensive';
}

async function safeQueryCollection(
  parentPath: string,
  collectionId: string,
  uid: string,
  token: string
): Promise<Array<Record<string, any>>> {
  try {
    return await queryCollection<Record<string, any>>(
      parentPath,
      collectionId,
      [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
      token
    );
  } catch {
    return [];
  }
}

async function safeDecryptVault(
  restaurantId: number,
  provider: string,
  token: string
): Promise<Record<string, any> | null> {
  try {
    const doc = await getDoc<Record<string, any>>(
      `restaurants/${restaurantId}/credentials/${provider}`,
      token
    );
    if (!doc?.encryptedPayload || !doc?.iv || !doc?.authTag) return null;
    return decryptCredential<Record<string, any>>(
      String(doc.encryptedPayload),
      String(doc.iv),
      String(doc.authTag)
    );
  } catch {
    return null;
  }
}

function safeDecryptLocalGa4(
  restaurantId: number
): { propertyId: string | null; accessToken: string | null; storageMode: string | null } {
  try {
    const localRec = geminiDataAnalyst.getLocalEncryptedGa4Config(restaurantId);
    if (!localRec) return { propertyId: null, accessToken: null, storageMode: null };
    let accessToken: string | null = null;
    if (localRec.encryptedPayload && localRec.iv && localRec.authTag) {
      const decrypted = decryptCredential<Record<string, any>>(
        localRec.encryptedPayload,
        localRec.iv,
        localRec.authTag
      );
      if (decrypted?.accessToken) {
        accessToken = String(decrypted.accessToken).trim() || null;
      }
    }
    return {
      propertyId: localRec.propertyId || null,
      accessToken,
      storageMode: localRec.storageMode || 'local_fallback',
    };
  } catch {
    return { propertyId: null, accessToken: null, storageMode: null };
  }
}

async function logDataIntelligenceAudit(params: {
  organisationId: number;
  restaurantId: number;
  ownerUid: string;
  actorUid: string;
  action: string;
  entityType: string;
  entityId: string | number;
  metadata?: Record<string, unknown>;
  idToken: string;
}) {
  try {
    const id = nextNumericId();
    await setDoc(
      `organisations/${params.organisationId}/auditLogs/${id}`,
      {
        id,
        organisationId: params.organisationId,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        actorUid: params.actorUid,
        action: params.action,
        entityType: params.entityType,
        entityId: String(params.entityId),
        metadata: params.metadata || {},
        createdAt: new Date().toISOString(),
      },
      params.idToken
    );
  } catch {
    // Non-fatal audit mirror
  }
}

async function logGeminiAiRun(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
  agentName: string;
  moduleId: string;
  requestId: string;
  model: string;
  inputSummary: string;
  outputSummary: string;
  status: 'success' | 'error';
  durationMs: number;
  promptTokens?: number | null;
  completionTokens?: number | null;
  totalTokens?: number | null;
  estimatedCostUsd?: number;
  fallbackUsed?: boolean;
  fallbackReason?: string | null;
  attemptCount?: number;
  errorMessage?: string | null;
}) {
  try {
    const id = nextNumericId();
    await setDoc(
      `restaurants/${params.restaurantId}/aiRuns/${id}`,
      {
        id,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        agentName: params.agentName.slice(0, 120),
        provider: 'google-gemini',
        model: params.model.slice(0, 120),
        promptVersion: 'gemini-data-analyst-v1',
        inputSummary: params.inputSummary.slice(0, 950),
        outputSummary: params.outputSummary.slice(0, 950),
        tokensUsed: Math.max(0, Math.round(params.totalTokens || 0)),
        durationMs: Math.max(0, Math.round(params.durationMs || 0)),
        status: params.status,
        errorMessage: params.errorMessage ? params.errorMessage.slice(0, 950) : null,
        requestId: params.requestId.slice(0, 120),
        moduleId: params.moduleId.slice(0, 80),
        promptTokens: params.promptTokens ?? null,
        completionTokens: params.completionTokens ?? null,
        estimatedCostUsd: params.estimatedCostUsd ?? 0,
        fallbackUsed: Boolean(params.fallbackUsed),
        fallbackReason: params.fallbackReason ? params.fallbackReason.slice(0, 480) : null,
        attemptCount: Math.max(1, Math.round(params.attemptCount || 1)),
        createdAt: new Date().toISOString(),
      },
      params.idToken
    );
  } catch {
    // Non-fatal telemetry log
  }
}

async function persistAnalysisHistoryToFirestore(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
  recordType: 'gemini_data_intelligence_report' | 'gemini_analyst_qa';
  payload: Record<string, unknown>;
}) {
  try {
    const id = nextNumericId();
    await setDoc(
      `restaurants/${params.restaurantId}/aiAnalysisHistory/${id}`,
      {
        id,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        recordType: params.recordType,
        createdAt: new Date().toISOString(),
        ...params.payload,
      },
      params.idToken
    );
  } catch {
    // Non-fatal Firestore history mirror (local JSON store always persists)
  }
}

/**
 * Collects all authorized data sources for a restaurant and builds the deterministic payload (Steps 1–4).
 */
async function collectDeterministicPayloadForRestaurant(params: {
  restaurantId: number;
  restaurantName: string;
  uid: string;
  token: string;
  preset?: DateRangePreset | string;
  startDate?: string;
  endDate?: string;
  selectedSources: DataSourceKey[];
}): Promise<DeterministicDataIntelligencePayload> {
  const { restaurantId, restaurantName, uid, token, selectedSources } = params;
  const dateWindow = resolveDateWindow({
    preset: params.preset,
    startDate: params.startDate,
    endDate: params.endDate,
  });

  const parent = `restaurants/${restaurantId}`;

  const [
    integrations,
    googleProfiles,
    reviews,
    campaigns,
    contentItems,
    launchBudgetItems,
    posOperatingExpenses,
    posSalesSummaries,
    posProductStats,
    menuItems,
    growthGoals,
    competitors,
    crmCustomers,
    ga4Vault,
    googleBusinessVault,
    googleVault,
    metaVault,
    facebookVault,
    instagramVault,
    whatsappVault,
  ] = await Promise.all([
    safeQueryCollection(parent, 'integrations', uid, token),
    safeQueryCollection(parent, 'googleProfiles', uid, token),
    safeQueryCollection(parent, 'reviews', uid, token),
    safeQueryCollection(parent, 'campaigns', uid, token),
    safeQueryCollection(parent, 'contentItems', uid, token),
    safeQueryCollection(parent, 'launchBudgetItems', uid, token),
    safeQueryCollection(parent, 'posOperatingExpenses', uid, token),
    safeQueryCollection(parent, 'posSalesSummaries', uid, token),
    safeQueryCollection(parent, 'posProductStats', uid, token),
    safeQueryCollection(parent, 'menuItems', uid, token),
    safeQueryCollection(parent, 'growthGoals', uid, token),
    safeQueryCollection(parent, 'competitors', uid, token),
    safeQueryCollection(parent, 'customers', uid, token),
    safeDecryptVault(restaurantId, 'ga4', token),
    safeDecryptVault(restaurantId, 'google_business', token),
    safeDecryptVault(restaurantId, 'google', token),
    safeDecryptVault(restaurantId, 'meta', token),
    safeDecryptVault(restaurantId, 'facebook', token),
    safeDecryptVault(restaurantId, 'instagram', token),
    safeDecryptVault(restaurantId, 'whatsapp', token),
  ]);

  const ga4Integration = integrations.find((i) => i.provider === 'ga4') || null;
  const googleIntegration =
    integrations.find((i) => i.provider === 'google_business' || i.provider === 'google') || null;
  const fbIntegration = integrations.find((i) => i.provider === 'facebook') || null;
  const igIntegration = integrations.find((i) => i.provider === 'instagram') || null;
  const posIntegration = integrations.find((i) => i.provider === 'pos') || null;

  const activeGoogleVault = googleBusinessVault || googleVault;
  const activeMetaVault = metaVault || facebookVault || instagramVault || whatsappVault;
  const localGa4 = safeDecryptLocalGa4(restaurantId);

  // Resolve GA4 credentials strictly server-side (Firestore -> Local encrypted fallback -> Env -> Google OAuth)
  const ga4Creds: Ga4ConnectorCredentials = resolveGa4Credentials({
    firestorePropertyId: ga4Integration?.metadata?.propertyId || ga4Vault?.propertyId || null,
    firestoreAccessToken: ga4Vault?.accessToken || null,
    localPropertyId: localGa4.propertyId,
    localAccessToken: localGa4.accessToken,
    googleOAuthAccessToken: activeGoogleVault?.accessToken || null,
    googleOAuthScope: activeGoogleVault?.scope || null,
  });

  const liveReviews = reviews.filter((r) => !isSeededUnifiedFeedbackRecord(r));

  // Resolve persistent Meta connection (System User non-expiring token / 60-day long-lived token exchange)
  // and unified multi-channel customer feedback (`customer_feedback_unified`)
  const [persistentMeta, unifiedFeedbackBundle] = await Promise.all([
    syncPersistentMetaConnectionToFirestore({
      restaurantId,
      ownerUid: uid,
      idToken: token,
      integrations,
      metaVault: activeMetaVault,
      facebookVault,
      instagramVault,
    }),
    syncAndLoadUnifiedCustomerFeedback({
      restaurantId,
      ownerUid: uid,
      idToken: token,
      existingReviews: liveReviews,
      runGeminiOnNew: false,
    }),
  ]);

  const metaTokenCandidates = [
    activeMetaVault?.pageAccessToken,
    activeMetaVault?.accessToken,
    facebookVault?.pageAccessToken,
    facebookVault?.accessToken,
    instagramVault?.accessToken,
    whatsappVault?.accessToken,
    persistentMeta.accessToken,
  ];
  const metaToken =
    metaTokenCandidates
      .map((c) => String(c || '').trim())
      .find((c) => c.length > 0 && !isSyntheticMetaToken(c)) || null;

  const metaCreds: MetaConnectorCredentials = {
    accessToken: metaToken,
    facebookPageId:
      String(
        fbIntegration?.metadata?.facebookPageId ||
          facebookVault?.facebookPageId ||
          facebookVault?.pageId ||
          persistentMeta.state.facebookPageId ||
          ''
      ).trim() || null,
    facebookPageName:
      String(
        fbIntegration?.metadata?.facebookPageName ||
          fbIntegration?.accountIdentity ||
          persistentMeta.state.facebookPageName ||
          ''
      ).trim() || null,
    instagramBusinessId:
      String(
        igIntegration?.metadata?.instagramBusinessId ||
          instagramVault?.instagramBusinessId ||
          facebookVault?.instagramBusinessId ||
          persistentMeta.state.instagramBusinessId ||
          ''
      ).trim() || null,
    instagramHandle:
      String(
        igIntegration?.metadata?.instagramHandle ||
          igIntegration?.accountIdentity ||
          persistentMeta.state.instagramHandle ||
          ''
      ).trim() || null,
  };

  // Fetch external live APIs only if requested
  const [ga4Snap, rawMetaSnap] = await Promise.all([
    selectedSources.includes('ga4')
      ? fetchGa4Metrics({ credentials: ga4Creds, dateWindow })
      : fetchGa4Metrics({ credentials: { propertyId: null, accessToken: null }, dateWindow }),
    selectedSources.includes('meta')
      ? fetchMetaInsights({ credentials: metaCreds, dateWindow })
      : fetchMetaInsights({
          credentials: {
            accessToken: null,
            facebookPageId: null,
            facebookPageName: null,
            instagramBusinessId: null,
            instagramHandle: null,
          },
          dateWindow,
        }),
  ]);

  const metaSnap = selectedSources.includes('meta')
    ? enrichMetaMetricsSnapshotWithPersistentConnection({
        rawSnapshot: rawMetaSnap,
        persistentState: persistentMeta.state,
        restaurantId,
        ownerUid: uid,
        dateWindow,
      })
    : rawMetaSnap;

  const unifiedReviewsList =
    unifiedFeedbackBundle.mergedReviewsForAnalytics.length > 0
      ? unifiedFeedbackBundle.mergedReviewsForAnalytics
      : liveReviews;

  const gbpSnap = buildGbpMetricsSnapshot({
    googleProfile: googleProfiles[0] || null,
    googleIntegration,
    reviews: unifiedReviewsList,
    dateWindow,
  });

  const reviewsSnap = buildReviewsMetricsSnapshot({
    reviews: unifiedReviewsList,
    dateWindow,
  });

  const internalSnap = buildInternalDataSnapshot({
    campaigns,
    contentItems,
    launchBudgetItems,
    posOperatingExpenses,
    posSalesSummaries,
    posProductStats,
    menuItems,
    growthGoals,
    crmCustomers,
    posConnected: posIntegration?.status === 'connected',
    ga4Conversions: ga4Snap.current.conversions,
    metaTopPosts: metaSnap.topPosts,
    dateWindow,
  });

  const competitorSnap = buildCompetitorSnapshot({
    competitors,
    restaurantRating: reviewsSnap.averageRating ?? gbpSnap.averageRating,
  });

  return buildDeterministicDataIntelligence({
    restaurantId,
    restaurantName,
    currency: 'INR',
    dateWindow,
    selectedSources,
    ga4: ga4Snap,
    gbp: gbpSnap,
    meta: metaSnap,
    reviews: reviewsSnap,
    internal: internalSnap,
    competitors: competitorSnap,
  });
}

// =============================================================================
// 1. GET Overview: Deterministic KPIs + Freshness + Latest Gemini Report + History
// =============================================================================
dataIntelligenceRouter.get(
  '/restaurants/:restaurantId/data-intelligence/overview',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const selectedSources = parseSelectedSources(req.query.sources);
      const deterministic = await collectDeterministicPayloadForRestaurant({
        restaurantId,
        restaurantName: String(restaurant.name || 'LocalBoost Restaurant'),
        uid,
        token,
        preset: String(req.query.preset || '30d') as DateRangePreset,
        startDate: req.query.startDate ? String(req.query.startDate) : undefined,
        endDate: req.query.endDate ? String(req.query.endDate) : undefined,
        selectedSources,
      });

      const [unifiedBundle, history] = await Promise.all([
        syncAndLoadUnifiedCustomerFeedback({
          restaurantId,
          ownerUid: uid,
          idToken: token,
          runGeminiOnNew: false,
        }),
        Promise.resolve(geminiDataAnalyst.getHistory(restaurantId)),
      ]);
      const modelConfig = getGeminiAnalystModelConfig();

      res.json({
        deterministic,
        metaPersistentConnection: getCachedPersistentMetaState(),
        unifiedFeedback: {
          records: unifiedBundle.unifiedRecords,
          channelBreakdown: unifiedBundle.channelBreakdown,
          topicBreakdown: unifiedBundle.topicBreakdown,
        },
        latestReport: history.reports[0] || null,
        recentReports: history.reports.slice(0, 12),
        recentQuestions: history.questions.slice(0, 12),
        recommendationOutcomes: history.outcomes,
        schedules: history.schedules.slice(0, 12),
        presetPrompts: ANALYST_PRESET_PROMPTS,
        modelConfig: {
          primaryModel: modelConfig.primaryModel,
          fallbackModel: modelConfig.fallbackModel,
          apiKeyConfigured: modelConfig.apiKeyConfigured,
          cacheTtlMinutes: Math.round(modelConfig.cacheTtlMs / 60_000),
        },
      });
    } catch (error: any) {
      res.status(500).json({
        error: error?.message || 'Failed to load Data Intelligence overview.',
      });
    }
  }
);

// =============================================================================
// 2. POST Analyze: Runs 10-step Workflow via Central Gemini Data Analyst Service
// =============================================================================
dataIntelligenceRouter.post(
  '/restaurants/:restaurantId/data-intelligence/analyze',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res) => {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;
    const moduleType = parseModule(req.body?.module);

    try {
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const selectedSources = parseSelectedSources(req.body?.sources);
      const deterministic = await collectDeterministicPayloadForRestaurant({
        restaurantId,
        restaurantName: String(restaurant.name || 'LocalBoost Restaurant'),
        uid,
        token,
        preset: String(req.body?.preset || '30d') as DateRangePreset,
        startDate: req.body?.startDate ? String(req.body.startDate) : undefined,
        endDate: req.body?.endDate ? String(req.body.endDate) : undefined,
        selectedSources,
      });

      const envelope = await geminiDataAnalyst.runAnalysis({
        payload: deterministic,
        module: moduleType,
        forceRefresh: req.body?.forceRefresh === true,
      });

      await Promise.all([
        logGeminiAiRun({
          restaurantId,
          ownerUid: uid,
          idToken: token,
          agentName: `GeminiDataAnalyst:${moduleType}`,
          moduleId: 'data_intelligence',
          requestId: envelope.execution.requestId,
          model: envelope.execution.model,
          inputSummary: `Period=${deterministic.dateWindow.label}; Sources=${selectedSources.join(',')}; Quality=${deterministic.dataQuality.status}`,
          outputSummary: envelope.result.executive_summary,
          status: 'success',
          durationMs: envelope.execution.durationMs,
          promptTokens: envelope.execution.promptTokens,
          completionTokens: envelope.execution.completionTokens,
          totalTokens: envelope.execution.totalTokens,
          estimatedCostUsd: envelope.execution.estimatedCostUsd,
          fallbackUsed: envelope.execution.fallbackUsed,
          fallbackReason: envelope.execution.fallbackReason,
          attemptCount: envelope.execution.attemptCount,
        }),
        persistAnalysisHistoryToFirestore({
          restaurantId,
          ownerUid: uid,
          idToken: token,
          recordType: 'gemini_data_intelligence_report',
          payload: {
            reportId: envelope.id,
            module: moduleType,
            period: envelope.result.period,
            model: envelope.execution.model,
            dataSources: envelope.result.data_sources,
            executiveSummary: envelope.result.executive_summary.slice(0, 1500),
            recommendationsCount: envelope.result.recommendations.length,
          },
        }),
      ]);

      const history = geminiDataAnalyst.getHistory(restaurantId);
      res.json({
        report: envelope,
        deterministic,
        recommendationOutcomes: history.outcomes,
      });
    } catch (error: any) {
      const cfg = getGeminiAnalystModelConfig();
      await logGeminiAiRun({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        agentName: `GeminiDataAnalyst:${moduleType}`,
        moduleId: 'data_intelligence',
        requestId: `gda_err_${Date.now()}`,
        model: cfg.primaryModel,
        inputSummary: `Module=${moduleType}`,
        outputSummary: '',
        status: 'error',
        durationMs: 0,
        errorMessage: error?.message || 'Gemini analysis error',
      });
      const status = typeof error?.status === 'number' && error.status >= 400 ? error.status : 502;
      res.status(status).json({
        error: error?.message || 'Gemini Data Analyst failed to complete analysis.',
        code: error?.code || 'GEMINI_ANALYSIS_FAILED',
      });
    }
  }
);

// =============================================================================
// 3. POST Ask: Interactive AI Data Analyst Natural-Language Q&A
// =============================================================================
dataIntelligenceRouter.post(
  '/restaurants/:restaurantId/data-intelligence/ask',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res) => {
    const restaurantId = Number(req.params.restaurantId);
    const token = req.idToken!;
    const uid = req.user!.uid;

    try {
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const question = String(req.body?.question || '').trim();
      if (!question || question.length < 3) {
        return res.status(400).json({ error: 'Enter a clear analytical question (at least 3 characters).' });
      }

      const selectedSources = parseSelectedSources(req.body?.sources);
      const deterministic = await collectDeterministicPayloadForRestaurant({
        restaurantId,
        restaurantName: String(restaurant.name || 'LocalBoost Restaurant'),
        uid,
        token,
        preset: String(req.body?.preset || '30d') as DateRangePreset,
        startDate: req.body?.startDate ? String(req.body.startDate) : undefined,
        endDate: req.body?.endDate ? String(req.body.endDate) : undefined,
        selectedSources,
      });

      const qa = await geminiDataAnalyst.askQuestion({
        payload: deterministic,
        question,
      });

      await Promise.all([
        logGeminiAiRun({
          restaurantId,
          ownerUid: uid,
          idToken: token,
          agentName: 'GeminiDataAnalyst:InteractiveQA',
          moduleId: 'data_intelligence',
          requestId: qa.execution.requestId,
          model: qa.execution.model,
          inputSummary: `Question: ${question.slice(0, 400)}`,
          outputSummary: qa.answer,
          status: 'success',
          durationMs: qa.execution.durationMs,
          promptTokens: qa.execution.promptTokens,
          completionTokens: qa.execution.completionTokens,
          totalTokens: qa.execution.totalTokens,
          estimatedCostUsd: qa.execution.estimatedCostUsd,
          fallbackUsed: qa.execution.fallbackUsed,
          fallbackReason: qa.execution.fallbackReason,
          attemptCount: qa.execution.attemptCount,
        }),
        persistAnalysisHistoryToFirestore({
          restaurantId,
          ownerUid: uid,
          idToken: token,
          recordType: 'gemini_analyst_qa',
          payload: {
            qaId: qa.id,
            question: qa.question.slice(0, 500),
            period: qa.period,
            model: qa.execution.model,
            answerExcerpt: qa.answer.slice(0, 1200),
          },
        }),
      ]);

      res.json({ qa, deterministic });
    } catch (error: any) {
      const status = typeof error?.status === 'number' && error.status >= 400 ? error.status : 502;
      res.status(status).json({
        error: error?.message || 'Interactive AI Data Analyst failed to answer the question.',
        code: error?.code || 'GEMINI_QA_FAILED',
      });
    }
  }
);

// =============================================================================
// 4. GET History: Reports, Q&A Sessions, Recommendation Outcomes & Schedule Runs
// =============================================================================
dataIntelligenceRouter.get(
  '/restaurants/:restaurantId/data-intelligence/history',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, req.idToken!);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });
      res.json(geminiDataAnalyst.getHistory(restaurantId));
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to load analysis history.' });
    }
  }
);

// =============================================================================
// 5. POST Schedules Run: Deduplicated Daily / Weekly / Monthly Scheduled Analysis
// =============================================================================
dataIntelligenceRouter.post(
  '/restaurants/:restaurantId/data-intelligence/schedules/run',
  requireAuth,
  requireRole(['owner', 'manager']),
  aiRateLimiter,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rawCadence = String(req.body?.cadence || 'daily').toLowerCase();
      if (rawCadence !== 'daily' && rawCadence !== 'weekly' && rawCadence !== 'monthly') {
        return res.status(400).json({ error: 'Cadence must be daily, weekly, or monthly.' });
      }
      const cadence = rawCadence as ScheduleCadence;
      const presetForCadence: DateRangePreset =
        cadence === 'daily' ? '7d' : cadence === 'weekly' ? '30d' : '90d';

      const deterministic = await collectDeterministicPayloadForRestaurant({
        restaurantId,
        restaurantName: String(restaurant.name || 'LocalBoost Restaurant'),
        uid,
        token,
        preset: presetForCadence,
        selectedSources: [...ALL_SOURCES],
      });

      const outcome = await geminiDataAnalyst.runScheduledIfDue({
        restaurantId,
        cadence,
        payload: deterministic,
      });

      res.json(outcome);
    } catch (error: any) {
      const status = typeof error?.status === 'number' && error.status >= 400 ? error.status : 502;
      res.status(status).json({
        error: error?.message || 'Scheduled Gemini analysis failed.',
        code: error?.code || 'GEMINI_SCHEDULE_FAILED',
      });
    }
  }
);

// =============================================================================
// 6. POST Queue Recommendation for Explicit Owner Approval (NEVER Auto-Executes)
// =============================================================================
dataIntelligenceRouter.post(
  '/restaurants/:restaurantId/data-intelligence/recommendations/queue-approval',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const recId = String(req.body?.recId || `rec_${Date.now()}`).trim();
      const reportId = String(req.body?.reportId || 'manual').trim();
      const category = String(req.body?.category || 'Growth Recommendation').trim().slice(0, 100);
      const finding = String(req.body?.finding || '').trim();
      const recommendedAction = String(req.body?.recommendedAction || '').trim();
      const evidence = String(req.body?.evidence || '').trim();
      const createContentDraft = req.body?.createContentDraft === true;

      if (!recommendedAction) {
        return res.status(400).json({ error: 'recommendedAction is required.' });
      }

      const nowIso = new Date().toISOString();
      const approvalId = nextNumericId();
      const targetSystem = /seo|gbp|google/i.test(category)
        ? 'google_business_profile'
        : /meta|instagram|facebook|social|content/i.test(category)
          ? 'meta_social_studio'
          : /review|customer/i.test(category)
            ? 'reviews_intelligence'
            : 'localboost_operations';

      const approvalDoc = await setDoc(
        `restaurants/${restaurantId}/externalActionApprovals/${approvalId}`,
        {
          id: approvalId,
          restaurantId,
          ownerUid: uid,
          actionType: `gemini_rec_${category.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 60)}`,
          targetSystem,
          summary: recommendedAction.slice(0, 480),
          payloadPreview: JSON.stringify(
            {
              recId,
              reportId,
              category,
              finding: finding.slice(0, 400),
              evidence: evidence.slice(0, 600),
              recommendedAction: recommendedAction.slice(0, 800),
              safetyPolicy: 'EXPLICIT_OWNER_APPROVAL_REQUIRED_NO_AUTO_PUBLISH',
            },
            null,
            2
          ).slice(0, 3900),
          status: 'pending_owner_approval',
          requestedByModule: 'data_intelligence',
          approvedByEmail: null,
          decidedAt: null,
          executionNote: 'Queued from Gemini Data Analysis Intelligence Engine. No external action executed.',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        token
      );

      let draftContentItemId: number | null = null;
      if (createContentDraft) {
        draftContentItemId = nextNumericId();
        await setDoc(
          `restaurants/${restaurantId}/contentItems/${draftContentItemId}`,
          {
            id: draftContentItemId,
            restaurantId,
            ownerUid: uid,
            campaignId: null,
            title: `[AI Draft · Needs Approval] ${category}: ${recommendedAction.slice(0, 140)}`,
            platform: /google|seo|gbp/i.test(category) ? 'google_business' : 'instagram',
            language: 'en',
            caption: `${recommendedAction}\n\nEvidence: ${evidence}`.slice(0, 4500),
            hashtags: [],
            cta: 'Review & approve before publishing',
            imageConcept: finding.slice(0, 500),
            imagePrompt: '',
            videoBrief: null,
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
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          token
        );
      }

      const deterministic = await collectDeterministicPayloadForRestaurant({
        restaurantId,
        restaurantName: String(restaurant.name || 'LocalBoost Restaurant'),
        uid,
        token,
        preset: '30d',
        selectedSources: [...ALL_SOURCES],
      });

      const outcome = geminiDataAnalyst.markRecommendationQueuedForApproval({
        restaurantId,
        recId,
        reportId,
        category,
        finding,
        recommendedAction,
        evidence,
        approvalId,
        draftContentItemId,
        baselineKpis: deterministic.kpis,
        capturedAt: deterministic.generatedAt,
      });

      await logDataIntelligenceAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'data_intelligence.recommendation.queued_for_approval',
        entityType: 'external_action_approval',
        entityId: approvalId,
        metadata: { recId, reportId, targetSystem, draftContentItemId, autonomousExecutionBlocked: true },
        idToken: token,
      });

      res.json({
        queued: true,
        autonomousExecutionBlocked: true,
        approval: approvalDoc,
        draftContentItemId,
        outcome,
      });
    } catch (error: any) {
      res.status(500).json({
        error: error?.message || 'Failed to queue recommendation for owner approval.',
      });
    }
  }
);

// =============================================================================
// 7. POST Track Recommendation Outcome Against Latest Verified Data
// =============================================================================
dataIntelligenceRouter.post(
  '/restaurants/:restaurantId/data-intelligence/recommendations/:recId/track-outcome',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const recId = String(req.params.recId || '').trim();
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const deterministic = await collectDeterministicPayloadForRestaurant({
        restaurantId,
        restaurantName: String(restaurant.name || 'LocalBoost Restaurant'),
        uid,
        token,
        preset: '30d',
        selectedSources: [...ALL_SOURCES],
      });

      const updated = geminiDataAnalyst.trackRecommendationOutcome({
        restaurantId,
        recId,
        currentPayload: deterministic,
      });
      if (!updated) {
        return res.status(404).json({ error: 'Recommendation tracking record not found.' });
      }
      res.json({ outcome: updated });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to track recommendation outcome.' });
    }
  }
);

// =============================================================================
// 8. POST Configure GA4 Property ID & Optional Encrypted Access Token (Backend Only)
// =============================================================================
dataIntelligenceRouter.post(
  '/restaurants/:restaurantId/integrations/ga4/config',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rawPropertyId = String(
        req.body?.propertyId || process.env.GA4_PROPERTY_ID || ''
      )
        .replace(/^properties\//i, '')
        .trim();
      if (!/^[0-9]{4,20}$/.test(rawPropertyId)) {
        return res.status(400).json({
          error: 'Enter a valid numeric GA4 Property ID (e.g., 412345678).',
        });
      }

      const rawAccessToken = String(req.body?.accessToken || '').trim();
      const clearAccessToken = req.body?.clearAccessToken === true;
      const nowIso = new Date().toISOString();

      const existingFirestoreVault = await safeDecryptVault(restaurantId, 'ga4', token);
      const existingLocalGa4 = safeDecryptLocalGa4(restaurantId);
      const activeGoogleVault =
        (await safeDecryptVault(restaurantId, 'google_business', token)) ||
        (await safeDecryptVault(restaurantId, 'google', token));

      let effectiveTokenToStore: string | null = null;
      if (clearAccessToken) {
        effectiveTokenToStore = null;
      } else if (rawAccessToken) {
        effectiveTokenToStore = rawAccessToken;
      } else {
        effectiveTokenToStore =
          (existingFirestoreVault?.accessToken ? String(existingFirestoreVault.accessToken).trim() : null) ||
          existingLocalGa4.accessToken ||
          null;
      }

      let encryptedBlob: { encryptedPayload: string; iv: string; authTag: string } | null = null;
      let firestoreCredentialSynced = false;
      let firestoreWarning: string | null = null;

      if (clearAccessToken) {
        try {
          await deleteDoc(`restaurants/${restaurantId}/credentials/ga4`, token);
          firestoreCredentialSynced = true;
        } catch (err: any) {
          if (err?.status === 404) {
            firestoreCredentialSynced = true;
          } else {
            firestoreWarning = err?.message || 'Firestore credential delete skipped';
            console.warn('[GA4 Config] Firestore credential delete fallback:', firestoreWarning);
          }
        }
      } else if (effectiveTokenToStore) {
        encryptedBlob = encryptCredential({
          propertyId: rawPropertyId,
          accessToken: effectiveTokenToStore,
          updatedAt: nowIso,
        });

        try {
          // Omit volatile `id` field so repeated saves never violate Firestore update key rules
          await setDoc(
            `restaurants/${restaurantId}/credentials/ga4`,
            {
              restaurantId,
              ownerUid: uid,
              provider: 'ga4',
              encryptedPayload: encryptedBlob.encryptedPayload,
              iv: encryptedBlob.iv,
              authTag: encryptedBlob.authTag,
              tokenScope: 'https://www.googleapis.com/auth/analytics.readonly',
              expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
              updatedAt: nowIso,
            },
            token
          );
          firestoreCredentialSynced = true;
        } catch (err: any) {
          firestoreWarning = err?.message || 'Firestore credential write blocked';
          console.warn(
            `[GA4 Config] Firestore SET credentials/ga4 fell back to local encrypted store: ${firestoreWarning}`
          );
        }
      }

      // Resolve effective GA4 credentials across request -> Firestore -> local encrypted -> env -> Google OAuth
      const resolvedCreds = resolveGa4Credentials({
        overridePropertyId: rawPropertyId,
        overrideAccessToken: clearAccessToken ? null : effectiveTokenToStore,
        firestorePropertyId: rawPropertyId,
        firestoreAccessToken: clearAccessToken ? null : existingFirestoreVault?.accessToken || null,
        localPropertyId: rawPropertyId,
        localAccessToken: clearAccessToken ? null : existingLocalGa4.accessToken,
        googleOAuthAccessToken: activeGoogleVault?.accessToken || null,
        googleOAuthScope: activeGoogleVault?.scope || null,
      });

      // Live probe GA4 Data API immediately so Save & Verify pulls live GA4 metrics
      const probe = await fetchGa4Metrics({
        credentials: resolvedCreds,
        dateWindow: resolveDateWindow({ preset: '30d' }),
      });

      const status: 'connected' | 'disconnected' | 'error' = probe.connected
        ? 'connected'
        : probe.status === 'api_error'
          ? 'error'
          : 'disconnected';

      const storageMode: 'firestore_and_local' | 'local_fallback' | 'env_fallback' =
        !effectiveTokenToStore && resolvedCreds.sourceLabel === 'env_variable'
          ? 'env_fallback'
          : firestoreCredentialSynced
            ? 'firestore_and_local'
            : 'local_fallback';

      // Always mirror encrypted GA4 credentials & config locally in data/gemini-data-intelligence.json
      geminiDataAnalyst.saveLocalEncryptedGa4Config({
        restaurantId,
        propertyId: rawPropertyId,
        encryptedPayload: encryptedBlob?.encryptedPayload || null,
        iv: encryptedBlob?.iv || null,
        authTag: encryptedBlob?.authTag || null,
        hasAccessToken: Boolean(resolvedCreds.accessToken),
        status,
        lastSyncAt: probe.connected ? nowIso : null,
        lastProbeError: probe.error,
        storageMode,
        updatedAt: nowIso,
      });

      const metadata = {
        propertyId: rawPropertyId,
        hasVaultToken: Boolean(resolvedCreds.accessToken),
        storageMode,
        lastProbeStatus: probe.status,
        lastProbeError: probe.error,
        searchConsoleNote: probe.searchConsoleNote,
      };

      let firestoreIntegrationSynced = false;
      try {
        const existingInts = await safeQueryCollection(
          `restaurants/${restaurantId}`,
          'integrations',
          uid,
          token
        );
        const existingGa4 = existingInts.find((i) => i.provider === 'ga4');

        if (existingGa4) {
          await patchDoc(
            `restaurants/${restaurantId}/integrations/${existingGa4.id}`,
            {
              accountIdentity: `GA4 Property ${rawPropertyId}`,
              status,
              permissions: probe.connected
                ? ['https://www.googleapis.com/auth/analytics.readonly']
                : [],
              lastSyncAt: probe.connected ? nowIso : null,
              metadata,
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
              provider: 'ga4',
              accountIdentity: `GA4 Property ${rawPropertyId}`,
              status,
              permissions: probe.connected
                ? ['https://www.googleapis.com/auth/analytics.readonly']
                : [],
              lastSyncAt: probe.connected ? nowIso : null,
              tokenExpiresAt: null,
              metadata,
              updatedAt: nowIso,
            },
            token
          );
        }
        firestoreIntegrationSynced = true;
      } catch (err: any) {
        const intWarn = err?.message || 'Firestore integration write blocked';
        firestoreWarning = firestoreWarning || intWarn;
        console.warn(
          `[GA4 Config] Firestore integration mirror fell back to local store: ${intWarn}`
        );
      }

      await logDataIntelligenceAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'integration.configured.ga4',
        entityType: 'integration',
        entityId: rawPropertyId,
        metadata: {
          propertyId: rawPropertyId,
          connected: probe.connected,
          probeStatus: probe.status,
          storageMode,
          firestoreSynced: firestoreCredentialSynced && firestoreIntegrationSynced,
        },
        idToken: token,
      });

      res.json({
        configured: true,
        propertyId: rawPropertyId,
        connected: probe.connected,
        status: probe.status,
        storageMode,
        firestoreSynced: firestoreCredentialSynced && firestoreIntegrationSynced,
        ga4: probe,
        missingPermissions: probe.missingPermissions,
        error: probe.error,
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to save GA4 configuration.' });
    }
  }
);

// =============================================================================
// 11. POST Unified Customer Feedback & Meta Persistent Sync (Bilingual Gemini)
// =============================================================================
dataIntelligenceRouter.post(
  '/restaurants/:restaurantId/data-intelligence/unified-feedback/sync',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const [persistentMeta, unifiedBundle] = await Promise.all([
        syncPersistentMetaConnectionToFirestore({
          restaurantId,
          ownerUid: uid,
          idToken: token,
        }),
        syncAndLoadUnifiedCustomerFeedback({
          restaurantId,
          ownerUid: uid,
          idToken: token,
          runGeminiOnNew: true,
        }),
      ]);

      res.json({
        metaPersistentConnection: persistentMeta.state,
        unifiedFeedback: {
          records: unifiedBundle.unifiedRecords,
          channelBreakdown: unifiedBundle.channelBreakdown,
          topicBreakdown: unifiedBundle.topicBreakdown,
        },
      });
    } catch (error: any) {
      res.status(500).json({
        error: error?.message || 'Failed to sync unified customer feedback.',
      });
    }
  }
);

// =============================================================================
// 12. POST Owner Approval for Bilingual Unified Feedback Reply Draft
// =============================================================================
dataIntelligenceRouter.post(
  '/restaurants/:restaurantId/data-intelligence/unified-feedback/:feedbackId/approve-reply',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const feedbackId = Number(req.params.feedbackId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const updated = await approveUnifiedFeedbackReply({
        restaurantId,
        feedbackId,
        ownerUid: uid,
        ownerEmail: req.user!.email || 'psivakumar1974@gmail.com',
        idToken: token,
        customReplyTamil: req.body?.customReplyTamil
          ? String(req.body.customReplyTamil)
          : undefined,
        customReplyEnglish: req.body?.customReplyEnglish
          ? String(req.body.customReplyEnglish)
          : undefined,
      });

      if (!updated) {
        return res.status(404).json({ error: 'Unified feedback record not found.' });
      }

      res.json({
        approved: true,
        record: updated,
      });
    } catch (error: any) {
      res.status(500).json({
        error: error?.message || 'Failed to approve and post owner reply.',
      });
    }
  }
);

