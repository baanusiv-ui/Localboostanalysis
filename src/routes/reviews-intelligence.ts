import { Router, type Request, type Response } from 'express';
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
  refreshGoogleAccessToken,
  type GoogleOAuthClientOverride,
} from '../lib/google-oauth.ts';
import type {
  CorrectiveActionItem,
  Integration,
  MenuItem,
  ReviewAnalysisItem,
  ReviewExperienceSettings,
  ReviewItem,
  ReviewLanguageCode,
  ReviewResponseApprovalItem,
  ReviewResponseItem,
  ReviewResponseTemplateItem,
  ReviewSourceItem,
  ReviewSyncLogItem,
} from '../lib/api.ts';
import {
  requireAuth,
  requireRole,
  verifyRestaurantTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  analyseUnifiedGrowthSuiteReviewsWithGemini,
  analyzeReviewWithAiOrRules,
  buildReviewDedupeKey,
  checkResponseEditInvalidation,
  computeReviewCommentHash,
  computeReviewsOverview,
  DEFAULT_REVIEW_EXPERIENCE_SETTINGS,
  detectCustomerLanguage,
  detectLanguageFromText,
  filterReviews,
  generateBilingualResponseDraft,
  generateCustomerExperienceReport,
  generateGrowthSuiteCaptionWithGemini,
  generateGrowthSuiteReplyWithGemini,
  inferEffectiveWorkflowStatus,
  isEligibleForAutoReply,
  validateAndSanitizeReviewTemplateInput,
  validateReplySafetyGuardrails,
  type ReviewFilterParams,
} from '../services/reviews-intelligence.ts';
import {
  buildPlatformConnectionDiagnostics,
  parseMetaFeedbackWebhookEvents,
  publishReplyToOriginPlatform,
  syncFacebookFeedbackFromApi,
  syncGoogleBusinessReviewsFromApi,
  syncInstagramFeedbackFromApi,
  verifyMetaFeedbackSignature,
  type PlatformFeedbackSyncResult,
} from '../services/review-platform-sync.ts';
import { resolveMetaVaultBundle } from './social-intelligence.ts';
import { gbpSyncManager } from '../services/gbp-sync-manager.ts';
import { aiRateLimiter, handleAiRouteError } from '../middleware/ai-error.ts';

export const reviewsIntelligenceRouter = Router();
export const metaFeedbackWebhookRouter = Router();

interface WebhookRuntimeTelemetry {
  lastVerifiedAt: string | null;
  lastEventAt: string | null;
  eventsReceived: number;
  signatureRejectedCount: number;
  lastEventSummary: string | null;
  recentEvents: Array<{
    platform: 'facebook' | 'instagram';
    feedbackKind: string;
    sourceReviewId: string;
    authorName: string;
    commentPreview: string;
    receivedAt: string;
  }>;
}

const metaFeedbackWebhookTelemetry: WebhookRuntimeTelemetry = {
  lastVerifiedAt: null,
  lastEventAt: null,
  eventsReceived: 0,
  signatureRejectedCount: 0,
  lastEventSummary: null,
  recentEvents: [],
};

export function getMetaFeedbackWebhookStatus() {
  return {
    endpointPath: '/api/webhooks/meta-feedback',
    appSecretConfigured: Boolean((process.env.META_APP_SECRET || '').trim()),
    ...metaFeedbackWebhookTelemetry,
  };
}

function safeDecryptRecord(doc: Record<string, any> | null | undefined): Record<string, any> {
  if (!doc?.encryptedPayload || !doc?.iv || !doc?.authTag) return {};
  try {
    return decryptCredential<Record<string, any>>(doc.encryptedPayload, doc.iv, doc.authTag) || {};
  } catch {
    return {};
  }
}

function extractGbpLocationName(params: {
  gbpInt?: Record<string, any> | null;
  googleProfile?: Record<string, any> | null;
  syncState?: ReturnType<typeof gbpSyncManager.store.getByRestaurantId> | null;
}): string | null {
  const meta = (params.gbpInt?.metadata || {}) as Record<string, any>;
  const locations = Array.isArray(meta.locations) ? meta.locations : [];
  const idx = Number(meta.selectedLocationIndex ?? 0);
  const selectedObj = locations[idx] || locations[0] || null;
  const candidates = [
    meta.selectedLocationName,
    selectedObj?.name,
    locations.find((l: any) => typeof l?.name === 'string' && l.name.includes('locations/'))?.name,
    params.googleProfile?.performanceMetrics?.locationResource,
    params.syncState?.cached_performance?.locationResource,
    meta.locationResource,
  ];
  for (const c of candidates) {
    const val = typeof c === 'string' ? c.trim() : '';
    if (val && val.includes('locations/')) return val;
  }
  return null;
}

async function loadRestaurantReviewCredentials(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
}) {
  const rParent = `restaurants/${params.restaurantId}`;
  const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: params.ownerUid }];

  const [
    integrations,
    metaCredDoc,
    fbCredDoc,
    igCredDoc,
    waCredDoc,
    gbpCredDoc,
    gbpOauthClientDoc,
    googleProfiles,
  ] = await Promise.all([
    queryCollection<Integration>(rParent, 'integrations', ownerFilter, params.idToken).catch(() => []),
    getDoc<Record<string, any>>(`${rParent}/credentials/meta`, params.idToken).catch(() => null),
    getDoc<Record<string, any>>(`${rParent}/credentials/facebook`, params.idToken).catch(() => null),
    getDoc<Record<string, any>>(`${rParent}/credentials/instagram`, params.idToken).catch(() => null),
    getDoc<Record<string, any>>(`${rParent}/credentials/whatsapp`, params.idToken).catch(() => null),
    getDoc<Record<string, any>>(`${rParent}/credentials/google_business`, params.idToken).catch(() => null),
    getDoc<Record<string, any>>(`${rParent}/credentials/google_oauth_client`, params.idToken).catch(() => null),
    queryCollection<Record<string, any>>(rParent, 'googleProfiles', ownerFilter, params.idToken).catch(() => []),
  ]);

  const fbInt = integrations.find((i) => i.provider === 'facebook') || null;
  const igInt = integrations.find((i) => i.provider === 'instagram') || null;
  const gbpInt = integrations.find((i) => i.provider === 'google_business') || null;
  const googleProfile = googleProfiles[0] || null;
  const gbpSyncState = gbpSyncManager.store.getByRestaurantId(params.restaurantId) || null;

  const metaVault = resolveMetaVaultBundle({
    metaCredDoc,
    fbCredDoc,
    igCredDoc,
    waCredDoc,
    fbInt,
    igInt,
  });

  let gbpDecrypted = safeDecryptRecord(gbpCredDoc);
  let gbpExpiresAt: string | null = gbpCredDoc?.expiresAt || null;

  if (!gbpDecrypted.accessToken && gbpSyncState?.encrypted_credential) {
    const fromSync = safeDecryptRecord(gbpSyncState.encrypted_credential);
    if (fromSync.accessToken || fromSync.refreshToken) {
      gbpDecrypted = fromSync;
      gbpExpiresAt = gbpSyncState.encrypted_credential.expiresAt || gbpExpiresAt;
    }
  }

  const clientDecrypted = safeDecryptRecord(gbpOauthClientDoc);
  const clientOverride: GoogleOAuthClientOverride | undefined =
    clientDecrypted.clientId || clientDecrypted.clientSecret
      ? {
          clientId: clientDecrypted.clientId ? String(clientDecrypted.clientId) : null,
          clientSecret: clientDecrypted.clientSecret ? String(clientDecrypted.clientSecret) : null,
        }
      : undefined;

  const refreshGoogleTokenFn = async (refreshToken: string) => {
    const refreshed = await refreshGoogleAccessToken(refreshToken, { clientOverride });
    const nextExpiresIso = new Date(
      Date.now() + Math.max(60, refreshed.expiresIn || 3600) * 1000
    ).toISOString();
    const effectiveRefresh = refreshed.refreshToken || refreshToken;
    const nowIso = new Date().toISOString();

    gbpDecrypted = {
      ...gbpDecrypted,
      accessToken: refreshed.accessToken,
      refreshToken: effectiveRefresh,
      scope: refreshed.scope || gbpDecrypted.scope || 'https://www.googleapis.com/auth/business.manage',
    };
    gbpExpiresAt = nextExpiresIso;

    const reEncrypted = encryptCredential({
      accessToken: refreshed.accessToken,
      refreshToken: effectiveRefresh,
      email: gbpDecrypted.email || '',
      scope: gbpDecrypted.scope || '',
      oauthClientId: gbpDecrypted.oauthClientId || clientOverride?.clientId || '',
    });

    await setDoc(
      `${rParent}/credentials/google_business`,
      {
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        provider: 'google_business',
        encryptedPayload: reEncrypted.encryptedPayload,
        iv: reEncrypted.iv,
        authTag: reEncrypted.authTag,
        tokenScope: gbpDecrypted.scope || '',
        expiresAt: nextExpiresIso,
        updatedAt: nowIso,
      },
      params.idToken
    ).catch(() => {});

    gbpSyncManager.hydrateCredentialForKeepAlive({
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      restaurantName: String(googleProfile?.placeName || gbpInt?.accountIdentity || ''),
      encryptedCredential: {
        encryptedPayload: reEncrypted.encryptedPayload,
        iv: reEncrypted.iv,
        authTag: reEncrypted.authTag,
        expiresAt: nextExpiresIso,
        updatedAt: nowIso,
      },
    });

    return { accessToken: refreshed.accessToken, expiresAt: nextExpiresIso };
  };

  return {
    metaVault,
    gbpInt,
    gbpCredDoc,
    gbpAccessToken: gbpDecrypted.accessToken ? String(gbpDecrypted.accessToken) : null,
    gbpRefreshToken: gbpDecrypted.refreshToken ? String(gbpDecrypted.refreshToken) : null,
    gbpExpiresAt,
    googleLocationName: extractGbpLocationName({ gbpInt, googleProfile, syncState: gbpSyncState }),
    refreshGoogleTokenFn,
  };
}

async function logReviewsAudit(params: {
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
        action: params.action.slice(0, 120),
        entityType: params.entityType.slice(0, 80),
        entityId: String(params.entityId).slice(0, 128),
        metadata: params.metadata ?? {},
        createdAt: new Date().toISOString(),
      },
      params.idToken
    );
  } catch (err) {
    console.error('Reviews audit log write error:', err);
  }
}

async function emitSeriousComplaintNotification(params: {
  restaurantId: number;
  ownerUid: string;
  review: ReviewItem;
  analysis: ReviewAnalysisItem;
  idToken: string;
  settings: ReviewExperienceSettings;
}) {
  if (!params.analysis.seriousAlertFlag || !params.analysis.seriousAlertType) return false;
  const alertType = params.analysis.seriousAlertType;
  if (
    (alertType === 'hygiene' || alertType === 'food_safety') &&
    !params.settings.alertOnHygieneFoodSafety
  ) {
    return false;
  }
  if (alertType === 'staff_misconduct' && !params.settings.alertOnStaffMisconduct) {
    return false;
  }

  const notifId = nextNumericId();
  const label =
    alertType === 'food_safety'
      ? 'Food Safety Alert'
      : alertType === 'hygiene'
        ? 'Hygiene Alert'
        : 'Staff Misconduct Alert';
  try {
    await setDoc(
      `restaurants/${params.restaurantId}/notifications/${notifId}`,
      {
        id: notifId,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        type: `serious_review_${alertType}`,
        title: `${label}: ${params.review.authorName} (${params.review.source})`.slice(0, 240),
        message: `${params.analysis.seriousAlertReason || 'Serious complaint detected.'} Guest quote: "${params.review.comment.slice(0, 220)}"`.slice(
          0,
          1000
        ),
        isRead: false,
        targetModule: 'local_visibility',
        createdAt: new Date().toISOString(),
      },
      params.idToken
    );
    return true;
  } catch (err) {
    console.warn('Serious complaint notification write skipped:', err);
    return false;
  }
}

async function ensureReviewExperienceSettings(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
}): Promise<ReviewExperienceSettings> {
  const rParent = `restaurants/${params.restaurantId}`;
  const existing = await queryCollection<ReviewExperienceSettings>(
    rParent,
    'reviewExperienceSettings',
    [{ field: 'ownerUid', op: 'EQUAL', value: params.ownerUid }],
    params.idToken
  ).catch(() => []);

  if (existing.length > 0) {
    return existing[0];
  }

  const id = nextNumericId();
  const nowIso = new Date().toISOString();
  const doc: ReviewExperienceSettings & { ownerUid: string } = {
    id,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    ...DEFAULT_REVIEW_EXPERIENCE_SETTINGS,
    updatedAt: nowIso,
  };
  await setDoc(`${rParent}/reviewExperienceSettings/${id}`, doc, params.idToken).catch(() => {});
  return doc;
}

async function ensureAndRefreshReviewSources(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
}): Promise<ReviewSourceItem[]> {
  const rParent = `restaurants/${params.restaurantId}`;
  const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: params.ownerUid }];

  const [existingSources, integrations] = await Promise.all([
    queryCollection<ReviewSourceItem>(rParent, 'reviewSources', ownerFilter, params.idToken).catch(() => []),
    queryCollection<Integration>(rParent, 'integrations', ownerFilter, params.idToken).catch(() => []),
  ]);

  const gbpInt = integrations.find((i) => i.provider === 'google_business');
  const fbInt = integrations.find((i) => i.provider === 'facebook');
  const igInt = integrations.find((i) => i.provider === 'instagram');

  const mapIntStatus = (int?: Integration): ReviewSourceItem['connectionStatus'] => {
    if (!int) return 'Not Connected';
    if (int.status === 'connected') return 'Connected';
    if (int.status === 'expired') return 'Expired';
    if (int.status === 'error') return 'Error';
    return 'Not Connected';
  };

  const desiredDefaults: Array<{
    platform: ReviewSourceItem['platform'];
    displayName: string;
    connectionStatus: ReviewSourceItem['connectionStatus'];
    accountIdentity: string | null;
  }> = [
    {
      platform: 'google_business',
      displayName: 'Google Business Profile',
      connectionStatus: mapIntStatus(gbpInt),
      accountIdentity: gbpInt?.accountIdentity || null,
    },
    {
      platform: 'facebook',
      displayName: 'Facebook Page Reviews & Comments',
      connectionStatus: mapIntStatus(fbInt),
      accountIdentity: fbInt?.accountIdentity || null,
    },
    {
      platform: 'instagram',
      displayName: 'Instagram Comments & Mentions',
      connectionStatus: mapIntStatus(igInt),
      accountIdentity: igInt?.accountIdentity || null,
    },
    {
      platform: 'localboost_qr',
      displayName: 'Dining Table QR Feedback Portal',
      connectionStatus: 'Connected',
      accountIdentity: 'Native Dining Table QR Portal',
    },
  ];

  const nowIso = new Date().toISOString();
  const byPlatform = new Map<string, ReviewSourceItem>();
  for (const s of existingSources) {
    byPlatform.set(s.platform, s);
  }

  for (const def of desiredDefaults) {
    const existing = byPlatform.get(def.platform);
    if (!existing) {
      const id = nextNumericId();
      const doc: ReviewSourceItem & { ownerUid: string } = {
        id,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        platform: def.platform,
        displayName: def.displayName,
        connectionStatus: def.connectionStatus,
        accountIdentity: def.accountIdentity,
        syncCursor: null,
        lastSyncAt: null,
        lastError: null,
        totalSynced: 0,
        autoAnalyse: true,
        defaultReplyLanguage: 'match_customer',
        updatedAt: nowIso,
      };
      await setDoc(`${rParent}/reviewSources/${id}`, doc, params.idToken);
      byPlatform.set(def.platform, doc);
    } else if (
      existing.connectionStatus !== def.connectionStatus ||
      (def.accountIdentity && existing.accountIdentity !== def.accountIdentity)
    ) {
      const updated = await patchDoc<ReviewSourceItem>(
        `${rParent}/reviewSources/${existing.id}`,
        {
          connectionStatus: def.connectionStatus,
          accountIdentity: def.accountIdentity ?? existing.accountIdentity ?? null,
          updatedAt: nowIso,
        },
        params.idToken
      );
      byPlatform.set(def.platform, updated);
    }
  }

  return Array.from(byPlatform.values()).sort((a, b) => a.id - b.id);
}

// 1. Complete Customer Experience & Reviews Intelligence Workspace Payload
reviewsIntelligenceRouter.get(
  '/restaurants/:restaurantId/reviews-intel',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];

      const [
        reviews,
        analyses,
        responses,
        approvals,
        syncLogs,
        sources,
        templates,
        menuItems,
        correctiveActions,
        settings,
        creds,
      ] = await Promise.all([
        queryCollection<ReviewItem>(rParent, 'reviews', ownerFilter, token),
        queryCollection<ReviewAnalysisItem>(rParent, 'reviewAnalyses', ownerFilter, token).catch(() => []),
        queryCollection<ReviewResponseItem>(rParent, 'reviewResponses', ownerFilter, token).catch(() => []),
        queryCollection<ReviewResponseApprovalItem>(rParent, 'reviewResponseApprovals', ownerFilter, token).catch(
          () => []
        ),
        queryCollection<ReviewSyncLogItem>(rParent, 'reviewSyncLogs', ownerFilter, token).catch(() => []),
        ensureAndRefreshReviewSources({ restaurantId, ownerUid: uid, idToken: token }),
        queryCollection<ReviewResponseTemplateItem>(rParent, 'reviewResponseTemplates', ownerFilter, token).catch(
          () => []
        ),
        queryCollection<MenuItem>(rParent, 'menuItems', ownerFilter, token).catch(() => []),
        queryCollection<CorrectiveActionItem>(rParent, 'reviewCorrectiveActions', ownerFilter, token).catch(
          () => []
        ),
        ensureReviewExperienceSettings({ restaurantId, ownerUid: uid, idToken: token }),
        loadRestaurantReviewCredentials({ restaurantId, ownerUid: uid, idToken: token }),
      ]);

      const analysesMap = new Map<number, ReviewAnalysisItem>();
      for (const a of analyses) analysesMap.set(a.reviewId, a);
      const responsesMap = new Map<number, ReviewResponseItem>();
      for (const r of responses) responsesMap.set(r.reviewId, r);

      const filters: ReviewFilterParams = {
        range: (req.query.range as any) || 'all',
        startDate: req.query.startDate ? String(req.query.startDate) : undefined,
        endDate: req.query.endDate ? String(req.query.endDate) : undefined,
        source: req.query.source ? String(req.query.source) : 'all',
        rating: req.query.rating ? Number(req.query.rating) : null,
        sentiment: req.query.sentiment ? String(req.query.sentiment) : 'all',
        status: req.query.status ? String(req.query.status) : 'all',
        topic: req.query.topic ? String(req.query.topic) : 'all',
        category: req.query.category ? String(req.query.category) : 'all',
        product: req.query.product ? String(req.query.product) : 'all',
        language: req.query.language ? String(req.query.language) : 'all',
        search: req.query.search ? String(req.query.search) : '',
      };

      const filteredReviews = filterReviews(reviews, analysesMap, responsesMap, filters)
        .map((rev) => ({
          ...rev,
          workflowStatus: inferEffectiveWorkflowStatus(
            rev,
            analysesMap.get(rev.id),
            responsesMap.get(rev.id)
          ),
        }))
        .sort((a, b) => Number(b.id) - Number(a.id));

      const overview = computeReviewsOverview(reviews, analyses, responses, filters, {
        correctiveActions,
        menuItems,
        recurringThreshold: settings.recurringComplaintThreshold,
      });

      const hostBase =
        req.headers.host && req.protocol
          ? `${req.headers['x-forwarded-proto'] || req.protocol}://${req.headers.host}`
          : '';
      const webhookEndpoint = `${hostBase}/api/webhooks/meta-feedback`;

      const platformDiagnostics = buildPlatformConnectionDiagnostics({
        sources,
        googleCredDoc: creds.gbpCredDoc,
        googleLocationName: creds.googleLocationName,
        metaVault: creds.metaVault,
        webhookEndpoint,
      });

      approvals.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      syncLogs.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      templates.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
      correctiveActions.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

      res.json({
        reviews: filteredReviews,
        allReviewsCount: reviews.length,
        analyses,
        responses,
        approvals: approvals.slice(0, 80),
        sources,
        syncLogs: syncLogs.slice(0, 40),
        templates,
        correctiveActions,
        settings,
        platformDiagnostics,
        webhookStatus: getMetaFeedbackWebhookStatus(),
        overview,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load Reviews Intelligence workspace.' });
    }
  }
);

// 2. Update Review Source Settings (auto-analyse, default reply language)
reviewsIntelligenceRouter.post(
  '/restaurants/:restaurantId/reviews-intel/sources/:platform/settings',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const platform = String(req.params.platform);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const sources = await ensureAndRefreshReviewSources({ restaurantId, ownerUid: uid, idToken: token });
      const target = sources.find((s) => s.platform === platform);
      if (!target) return res.status(404).json({ error: `Review source '${platform}' not found.` });

      const autoAnalyse =
        req.body.autoAnalyse !== undefined ? Boolean(req.body.autoAnalyse) : target.autoAnalyse;
      const defaultReplyLanguage = ['en', 'ta', 'bilingual', 'tanglish', 'match_customer'].includes(
        req.body.defaultReplyLanguage
      )
        ? req.body.defaultReplyLanguage
        : target.defaultReplyLanguage;

      const updated = await patchDoc<ReviewSourceItem>(
        `restaurants/${restaurantId}/reviewSources/${target.id}`,
        {
          autoAnalyse,
          defaultReplyLanguage,
          updatedAt: new Date().toISOString(),
        },
        token
      );
      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update review source settings.' });
    }
  }
);

// 3. Multi-Platform Official Feedback Sync (Google Business Profile + Facebook + Instagram)
reviewsIntelligenceRouter.post(
  '/restaurants/:restaurantId/reviews-intel/sync',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const requestedPlatform = String(req.body?.platform || 'google_business');
      const token = req.idToken!;
      const uid = req.user!.uid;
      const email = req.user!.email || null;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const nowIso = new Date().toISOString();

      const [sources, existingReviews, menuItems, settings, creds] = await Promise.all([
        ensureAndRefreshReviewSources({ restaurantId, ownerUid: uid, idToken: token }),
        queryCollection<ReviewItem>(rParent, 'reviews', ownerFilter, token),
        queryCollection<MenuItem>(rParent, 'menuItems', ownerFilter, token).catch(() => []),
        ensureReviewExperienceSettings({ restaurantId, ownerUid: uid, idToken: token }),
        loadRestaurantReviewCredentials({ restaurantId, ownerUid: uid, idToken: token }),
      ]);

      const writeSyncLog = async (
        platform: string,
        payload: {
          status: 'success' | 'error' | 'unavailable';
          fetchedCount: number;
          importedCount: number;
          updatedCount: number;
          duplicatesSkipped: number;
          errorMessage?: string | null;
        }
      ) => {
        const logId = nextNumericId();
        return setDoc<ReviewSyncLogItem & { ownerUid: string }>(
          `${rParent}/reviewSyncLogs/${logId}`,
          {
            id: logId,
            restaurantId,
            ownerUid: uid,
            platform,
            status: payload.status,
            fetchedCount: payload.fetchedCount,
            importedCount: payload.importedCount,
            updatedCount: payload.updatedCount,
            duplicatesSkipped: payload.duplicatesSkipped,
            errorMessage: payload.errorMessage ? String(payload.errorMessage).slice(0, 1000) : null,
            createdAt: nowIso,
          },
          token
        );
      };

      if (requestedPlatform === 'localboost_qr') {
        const log = await writeSyncLog('localboost_qr', {
          status: 'success',
          fetchedCount: 0,
          importedCount: 0,
          updatedCount: 0,
          duplicatesSkipped: 0,
          errorMessage: 'Dining Table QR feedback syncs automatically on guest form submission.',
        });
        return res.json({
          synced: true,
          fetchedCount: 0,
          importedCount: 0,
          updatedCount: 0,
          duplicatesSkipped: 0,
          message: 'Dining Table QR feedback syncs automatically on form submission.',
          syncLog: log,
        });
      }

      const targetPlatforms: Array<'google_business' | 'facebook' | 'instagram'> =
        requestedPlatform === 'all'
          ? ['google_business', 'facebook', 'instagram']
          : ['google_business', 'facebook', 'instagram'].includes(requestedPlatform)
            ? [requestedPlatform as 'google_business' | 'facebook' | 'instagram']
            : ['google_business'];

      const existingByDedupe = new Map<string, ReviewItem>();
      const existingBySourceId = new Map<string, ReviewItem>();
      for (const r of existingReviews) {
        existingByDedupe.set(
          buildReviewDedupeKey({
            source: r.source,
            sourceReviewId: r.sourceReviewId,
            authorName: r.authorName,
            reviewDate: r.reviewDate,
            comment: r.comment,
          }),
          r
        );
        if (r.sourceReviewId) {
          existingBySourceId.set(`${r.source.toLowerCase()}::${r.sourceReviewId}`, r);
        }
      }

      let totalFetched = 0;
      let totalImported = 0;
      let totalUpdated = 0;
      let totalDuplicates = 0;
      let autoRepliedCount = 0;
      let seriousAlertsCreated = 0;
      const createdLogs: ReviewSyncLogItem[] = [];
      const platformSummaries: Array<{
        platform: string;
        status: PlatformFeedbackSyncResult['status'];
        fetchedCount: number;
        importedCount: number;
        updatedCount: number;
        duplicatesSkipped: number;
        missingPermissions: string[];
        errorMessage: string | null;
      }> = [];

      for (const plat of targetPlatforms) {
        let syncResult: PlatformFeedbackSyncResult;
        if (plat === 'google_business') {
          syncResult = await syncGoogleBusinessReviewsFromApi({
            accessToken: creds.gbpAccessToken,
            expiresAt: creds.gbpExpiresAt,
            refreshToken: creds.gbpRefreshToken,
            selectedLocationName: creds.googleLocationName,
            accountIdentity: creds.gbpInt?.accountIdentity || creds.googleLocationName || null,
            onRefreshToken: creds.refreshGoogleTokenFn,
          });
        } else if (plat === 'facebook') {
          syncResult = await syncFacebookFeedbackFromApi({ metaVault: creds.metaVault });
        } else {
          syncResult = await syncInstagramFeedbackFromApi({ metaVault: creds.metaVault });
        }

        const sourceDoc = sources.find((s) => s.platform === plat);
        let importedCount = 0;
        let updatedCount = 0;
        let duplicatesSkipped = 0;

        for (const ext of syncResult.items) {
          const dedupeKey = buildReviewDedupeKey({
            source: ext.source,
            sourceReviewId: ext.sourceReviewId,
            authorName: ext.authorName,
            reviewDate: ext.reviewDate,
            comment: ext.comment,
          });
          const existing =
            existingBySourceId.get(`${ext.source.toLowerCase()}::${ext.sourceReviewId}`) ||
            existingByDedupe.get(dedupeKey);

          if (existing) {
            const nextHash = computeReviewCommentHash(ext.comment);
            if (existing.originalCommentHash !== nextHash || existing.rating !== ext.rating) {
              await patchDoc(
                `${rParent}/reviews/${existing.id}`,
                {
                  workflowStatus: existing.workflowStatus || 'new',
                  updatedAt: nowIso,
                },
                token
              );
              updatedCount += 1;
            } else {
              duplicatesSkipped += 1;
            }
            continue;
          }

          const revId = nextNumericId();
          const detectedLang = detectCustomerLanguage(ext.comment);
          const hasExistingReply = Boolean(ext.existingReplyText);

          const created = await setDoc<ReviewItem & { ownerUid: string }>(
            `${rParent}/reviews/${revId}`,
            {
              id: revId,
              restaurantId,
              ownerUid: uid,
              authorName: ext.authorName,
              rating: ext.rating,
              source: ext.source,
              sourceReviewId: ext.sourceReviewId,
              externalPostId: ext.externalPostId,
              permalink: ext.permalink,
              feedbackKind: ext.feedbackKind,
              locationName: ext.locationName,
              comment: ext.comment,
              originalCommentHash: computeReviewCommentHash(ext.comment),
              reviewDate: ext.reviewDate,
              sentiment: ext.rating >= 4 ? 'positive' : ext.rating === 3 ? 'neutral' : 'negative',
              topics: [],
              complaintFlag: ext.rating <= 2,
              replyDraft: ext.existingReplyText || '',
              replyStatus: hasExistingReply ? 'published' : 'none',
              workflowStatus: hasExistingReply ? 'replied' : ext.rating <= 2 ? 'needs_attention' : 'new',
              language: detectedLang,
              approvedByUid: null,
              approvedAt: null,
              publishedAt: ext.existingReplyAt || null,
              updatedAt: nowIso,
              createdAt: nowIso,
            } as any,
            token
          );

          existingByDedupe.set(dedupeKey, created);
          existingBySourceId.set(`${ext.source.toLowerCase()}::${ext.sourceReviewId}`, created);
          importedCount += 1;

          let savedAnalysis: ReviewAnalysisItem | null = null;
          if (settings.autoAnalyseOnSync !== false && sourceDoc?.autoAnalyse !== false) {
            try {
              const analysed = await analyzeReviewWithAiOrRules({
                review: created,
                restaurantName: restaurant.name,
                restaurantId,
                ownerUid: uid,
                idToken: token,
                menuItems,
              });
              const analysisId = nextNumericId();
              savedAnalysis = await setDoc<ReviewAnalysisItem & { ownerUid: string }>(
                `${rParent}/reviewAnalyses/${analysisId}`,
                {
                  id: analysisId,
                  restaurantId,
                  ownerUid: uid,
                  ...analysed,
                  analysedAt: nowIso,
                },
                token
              );

              await patchDoc(
                `${rParent}/reviews/${revId}`,
                {
                  sentiment: analysed.sentiment.toLowerCase(),
                  topics: [analysed.mainTopic, ...(analysed.secondaryTopics || [])].slice(0, 10),
                  complaintFlag: analysed.sentiment === 'Negative' || Boolean(analysed.seriousAlertFlag),
                  language: analysed.detectedLanguage,
                  workflowStatus: hasExistingReply
                    ? 'replied'
                    : analysed.seriousAlertFlag || analysed.sentiment === 'Negative'
                      ? 'needs_attention'
                      : 'analysed',
                  updatedAt: nowIso,
                },
                token
              );

              if (savedAnalysis.seriousAlertFlag) {
                const emitted = await emitSeriousComplaintNotification({
                  restaurantId,
                  ownerUid: uid,
                  review: created,
                  analysis: savedAnalysis,
                  idToken: token,
                  settings,
                });
                if (emitted) seriousAlertsCreated += 1;
              }
            } catch (autoErr: any) {
              console.warn(
                `[Reviews Sync] Preserved imported review #${created.id}; Gemini auto-analysis deferred (${autoErr?.message || 'error'}).`
              );
            }
          }

          // Optional Auto-Reply for low-risk positive feedback ONLY (STRICTLY DISABLED BY DEFAULT)
          if (!hasExistingReply && settings.autoReplyLowRiskPositive === true && savedAnalysis) {
            const gate = isEligibleForAutoReply({
              review: created,
              analysis: savedAnalysis,
              settings,
            });
            if (gate.eligible) {
              try {
                const draft = await generateBilingualResponseDraft({
                  review: created,
                  analysis: savedAnalysis,
                  restaurantName: restaurant.name,
                  brandVoice: restaurant.brandVoice || 'Warm South Indian hospitality',
                  requestedLanguage: settings.defaultReplyLanguage,
                  restaurantId,
                  ownerUid: uid,
                  idToken: token,
                });
                const publishOut = await publishReplyToOriginPlatform({
                  review: created,
                  destinationPlatform: created.source,
                  replyText: draft.draftText,
                  googleAccessToken: creds.gbpAccessToken,
                  metaVault: creds.metaVault,
                });
                if (publishOut.published) {
                  const respId = nextNumericId();
                  await setDoc(
                    `${rParent}/reviewResponses/${respId}`,
                    {
                      id: respId,
                      restaurantId,
                      ownerUid: uid,
                      reviewId: created.id,
                      version: 1,
                      language: draft.language,
                      draftText: draft.draftText,
                      destinationPlatform: created.source,
                      status: 'published',
                      approvedVersion: 1,
                      approvedDestination: created.source,
                      approvedByUid: uid,
                      approvedByEmail: email,
                      approvedAt: nowIso,
                      rejectionReason: null,
                      providerPublishId: publishOut.providerPublishId,
                      providerResponse: publishOut.providerResponse,
                      publishedAt: nowIso,
                      updatedAt: nowIso,
                    },
                    token
                  );
                  const appId = nextNumericId();
                  await setDoc(
                    `${rParent}/reviewResponseApprovals/${appId}`,
                    {
                      id: appId,
                      restaurantId,
                      ownerUid: uid,
                      reviewId: created.id,
                      responseId: respId,
                      responseVersion: 1,
                      destinationPlatform: created.source,
                      action: 'auto_published',
                      actorUid: uid,
                      actorEmail: email,
                      notes: 'Auto-published low-risk positive reply (owner setting explicitly enabled).',
                      createdAt: nowIso,
                    },
                    token
                  );
                  await patchDoc(
                    `${rParent}/reviews/${created.id}`,
                    {
                      replyDraft: draft.draftText,
                      replyStatus: 'published',
                      workflowStatus: 'replied',
                      publishedAt: nowIso,
                      updatedAt: nowIso,
                    },
                    token
                  );
                  autoRepliedCount += 1;
                }
              } catch (autoReplyErr: any) {
                console.warn(
                  `[Reviews Sync] Low-risk auto-reply skipped for #${created.id}:`,
                  autoReplyErr?.message || autoReplyErr
                );
              }
            }
          }
        }

        const nextSourceStatus: ReviewSourceItem['connectionStatus'] =
          syncResult.status === 'token_expired'
            ? 'Expired'
            : syncResult.status === 'unavailable' && syncResult.errorMessage?.includes('not connected')
              ? 'Not Connected'
              : syncResult.status === 'success' || syncResult.status === 'partial'
                ? 'Connected'
                : 'Error';

        if (sourceDoc) {
          await patchDoc(
            `${rParent}/reviewSources/${sourceDoc.id}`,
            {
              connectionStatus: nextSourceStatus,
              accountIdentity: syncResult.accountIdentity ?? sourceDoc.accountIdentity ?? null,
              lastSyncAt:
                syncResult.status === 'success' || syncResult.status === 'partial'
                  ? nowIso
                  : sourceDoc.lastSyncAt || null,
              lastError: syncResult.errorMessage ? syncResult.errorMessage.slice(0, 500) : null,
              totalSynced: Number(sourceDoc.totalSynced || 0) + importedCount,
              updatedAt: nowIso,
            },
            token
          ).catch(() => {});
        }

        const logStatus: ReviewSyncLogItem['status'] =
          syncResult.status === 'success' || syncResult.status === 'partial'
            ? 'success'
            : syncResult.status === 'unavailable'
              ? 'unavailable'
              : 'error';
        const log = await writeSyncLog(plat, {
          status: logStatus,
          fetchedCount: syncResult.items.length,
          importedCount,
          updatedCount,
          duplicatesSkipped,
          errorMessage: syncResult.errorMessage,
        });
        createdLogs.push(log);

        totalFetched += syncResult.items.length;
        totalImported += importedCount;
        totalUpdated += updatedCount;
        totalDuplicates += duplicatesSkipped;

        platformSummaries.push({
          platform: plat,
          status: syncResult.status,
          fetchedCount: syncResult.items.length,
          importedCount,
          updatedCount,
          duplicatesSkipped,
          missingPermissions: syncResult.missingPermissions,
          errorMessage: syncResult.errorMessage,
        });
      }

      await logReviewsAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'reviews.multi_platform_synced',
        entityType: 'review_source',
        entityId: requestedPlatform,
        metadata: {
          fetched: totalFetched,
          importedCount: totalImported,
          updatedCount: totalUpdated,
          duplicatesSkipped: totalDuplicates,
          autoRepliedCount,
          seriousAlertsCreated,
        },
        idToken: token,
      });

      // Preserve legacy HTTP status codes when syncing a single platform that failed
      if (targetPlatforms.length === 1) {
        const only = platformSummaries[0];
        if (only.status === 'token_expired') {
          return res.status(401).json({
            error: only.errorMessage,
            code: 'TOKEN_EXPIRED',
            missingPermissions: only.missingPermissions,
            syncLog: createdLogs[0],
          });
        }
        if (only.status === 'unavailable' || only.status === 'permission_missing') {
          return res.status(409).json({
            error: only.errorMessage,
            code: only.status === 'permission_missing' ? 'MISSING_PERMISSIONS' : 'CONNECTION_REQUIRED',
            missingPermissions: only.missingPermissions,
            syncLog: createdLogs[0],
          });
        }
        if (only.status === 'error') {
          return res.status(502).json({
            error: only.errorMessage,
            syncLog: createdLogs[0],
          });
        }
      }

      res.json({
        synced: platformSummaries.some((s) => s.status === 'success' || s.status === 'partial'),
        fetchedCount: totalFetched,
        importedCount: totalImported,
        updatedCount: totalUpdated,
        duplicatesSkipped: totalDuplicates,
        autoRepliedCount,
        seriousAlertsCreated,
        resultsByPlatform: platformSummaries,
        syncLog: createdLogs[0] || null,
        syncLogs: createdLogs,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Review sync failed.' });
    }
  }
);

// 4. Built-in Gemini AI Review Analysis (Preserves Original Review Permanently)
reviewsIntelligenceRouter.post(
  '/restaurants/:restaurantId/reviews-intel/:reviewId/analyse',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const reviewId = Number(req.params.reviewId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const [review, existingAnalyses, menuItems, settings] = await Promise.all([
        getDoc<ReviewItem>(`${rParent}/reviews/${reviewId}`, token),
        queryCollection<ReviewAnalysisItem>(rParent, 'reviewAnalyses', ownerFilter, token).catch(() => []),
        queryCollection<MenuItem>(rParent, 'menuItems', ownerFilter, token).catch(() => []),
        ensureReviewExperienceSettings({ restaurantId, ownerUid: uid, idToken: token }),
      ]);
      if (!review) return res.status(404).json({ error: 'Review not found.' });

      const analysed = await analyzeReviewWithAiOrRules({
        review,
        restaurantName: restaurant.name,
        restaurantId,
        ownerUid: uid,
        idToken: token,
        menuItems,
      });
      const nowIso = new Date().toISOString();
      const existing = existingAnalyses.find((a) => Number(a.reviewId) === reviewId);

      let savedAnalysis: ReviewAnalysisItem;
      if (existing) {
        savedAnalysis = await patchDoc<ReviewAnalysisItem>(
          `${rParent}/reviewAnalyses/${existing.id}`,
          { ...analysed, analysedAt: nowIso },
          token
        );
      } else {
        const analysisId = nextNumericId();
        savedAnalysis = await setDoc<ReviewAnalysisItem & { ownerUid: string }>(
          `${rParent}/reviewAnalyses/${analysisId}`,
          {
            id: analysisId,
            restaurantId,
            ownerUid: uid,
            ...analysed,
            analysedAt: nowIso,
          },
          token
        );
      }

      if (savedAnalysis.seriousAlertFlag) {
        await emitSeriousComplaintNotification({
          restaurantId,
          ownerUid: uid,
          review,
          analysis: savedAnalysis,
          idToken: token,
          settings,
        });
      }

      const nextWorkflow =
        review.workflowStatus === 'replied' || review.replyStatus === 'published'
          ? 'replied'
          : analysed.seriousAlertFlag ||
              analysed.urgency === 'high' ||
              analysed.urgency === 'critical' ||
              analysed.sentiment === 'Negative'
            ? 'needs_attention'
            : review.workflowStatus === 'approved' || review.workflowStatus === 'awaiting_approval'
              ? review.workflowStatus
              : 'analysed';

      await patchDoc(
        `${rParent}/reviews/${reviewId}`,
        {
          sentiment: analysed.sentiment.toLowerCase(),
          topics: [analysed.mainTopic, ...analysed.secondaryTopics].slice(0, 10),
          complaintFlag: analysed.sentiment === 'Negative' || Boolean(analysed.seriousAlertFlag),
          language: analysed.detectedLanguage,
          workflowStatus: nextWorkflow,
          updatedAt: nowIso,
        },
        token
      );

      res.json({ analysis: savedAnalysis, workflowStatus: nextWorkflow });
    } catch (error: any) {
      handleAiRouteError(res, error, 'Review AI analysis failed.');
    }
  }
);

// 5. Batch Analyse All Unanalysed Reviews
reviewsIntelligenceRouter.post(
  '/restaurants/:restaurantId/reviews-intel/analyse-all',
  requireAuth,
  requireRole(['owner', 'manager']),
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const [reviews, existingAnalyses, menuItems, settings] = await Promise.all([
        queryCollection<ReviewItem>(rParent, 'reviews', ownerFilter, token),
        queryCollection<ReviewAnalysisItem>(rParent, 'reviewAnalyses', ownerFilter, token).catch(() => []),
        queryCollection<MenuItem>(rParent, 'menuItems', ownerFilter, token).catch(() => []),
        ensureReviewExperienceSettings({ restaurantId, ownerUid: uid, idToken: token }),
      ]);

      const analysedIds = new Set(existingAnalyses.map((a) => Number(a.reviewId)));
      const pending = reviews.filter((r) => !analysedIds.has(Number(r.id)));
      const nowIso = new Date().toISOString();
      let analysedCount = 0;
      let seriousAlertsCount = 0;

      for (const review of pending.slice(0, 25)) {
        const analysed = await analyzeReviewWithAiOrRules({
          review,
          restaurantName: restaurant.name,
          restaurantId,
          ownerUid: uid,
          idToken: token,
          menuItems,
        });
        const analysisId = nextNumericId();
        const savedAnalysis = await setDoc<ReviewAnalysisItem & { ownerUid: string }>(
          `${rParent}/reviewAnalyses/${analysisId}`,
          {
            id: analysisId,
            restaurantId,
            ownerUid: uid,
            ...analysed,
            analysedAt: nowIso,
          },
          token
        );

        if (savedAnalysis.seriousAlertFlag) {
          const emitted = await emitSeriousComplaintNotification({
            restaurantId,
            ownerUid: uid,
            review,
            analysis: savedAnalysis,
            idToken: token,
            settings,
          });
          if (emitted) seriousAlertsCount += 1;
        }

        await patchDoc(
          `${rParent}/reviews/${review.id}`,
          {
            sentiment: analysed.sentiment.toLowerCase(),
            topics: [analysed.mainTopic, ...analysed.secondaryTopics].slice(0, 10),
            complaintFlag: analysed.sentiment === 'Negative' || Boolean(analysed.seriousAlertFlag),
            language: analysed.detectedLanguage,
            workflowStatus:
              review.replyStatus === 'published'
                ? 'replied'
                : analysed.seriousAlertFlag || analysed.sentiment === 'Negative'
                  ? 'needs_attention'
                  : 'analysed',
            updatedAt: nowIso,
          },
          token
        );
        analysedCount += 1;
      }

      res.json({
        analysedCount,
        remainingCount: Math.max(0, pending.length - analysedCount),
        seriousAlertsCount,
      });
    } catch (error: any) {
      handleAiRouteError(res, error, 'Batch review analysis failed.');
    }
  }
);

// 6. Generate / Regenerate Personalized Multi-Language Gemini Reply Draft
reviewsIntelligenceRouter.post(
  '/restaurants/:restaurantId/reviews-intel/:reviewId/response-draft',
  requireAuth,
  requireRole(['owner', 'manager']),
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const reviewId = Number(req.params.reviewId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const email = req.user!.email || null;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const review = await getDoc<ReviewItem>(`${rParent}/reviews/${reviewId}`, token);
      if (!review) return res.status(404).json({ error: 'Review not found.' });

      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const [analyses, responses] = await Promise.all([
        queryCollection<ReviewAnalysisItem>(rParent, 'reviewAnalyses', ownerFilter, token).catch(() => []),
        queryCollection<ReviewResponseItem>(rParent, 'reviewResponses', ownerFilter, token).catch(() => []),
      ]);

      const analysis = analyses.find((a) => Number(a.reviewId) === reviewId) || null;
      const existingResp = responses.find((rp) => Number(rp.reviewId) === reviewId) || null;

      const requestedLanguage = req.body?.language as
        | ReviewLanguageCode
        | 'match_customer'
        | undefined;
      const destinationPlatform = String(
        req.body?.destinationPlatform || review.source || 'Google Business'
      ).slice(0, 80);

      const recentReplies = responses
        .filter((rp) => Number(rp.reviewId) !== reviewId && rp.draftText)
        .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
        .slice(0, 5)
        .map((rp) => rp.draftText);

      const generated = await generateBilingualResponseDraft({
        review,
        analysis,
        restaurantName: restaurant.name,
        brandVoice: restaurant.brandVoice || 'Warm South Indian hospitality',
        requestedLanguage,
        recentReplies,
        restaurantId,
        ownerUid: uid,
        idToken: token,
      });

      const nowIso = new Date().toISOString();
      let savedResp: ReviewResponseItem;

      if (existingResp) {
        const editCheck = checkResponseEditInvalidation(
          existingResp,
          generated.draftText,
          destinationPlatform
        );
        savedResp = await patchDoc<ReviewResponseItem>(
          `${rParent}/reviewResponses/${existingResp.id}`,
          {
            version: editCheck.nextVersion,
            language: generated.language,
            draftText: generated.draftText,
            destinationPlatform,
            status: 'awaiting_approval',
            approvedVersion: null,
            approvedDestination: null,
            approvedByUid: null,
            approvedByEmail: null,
            approvedAt: null,
            rejectionReason: null,
            updatedAt: nowIso,
          },
          token
        );

        if (editCheck.wasPreviouslyApproved) {
          const appId = nextNumericId();
          await setDoc(
            `${rParent}/reviewResponseApprovals/${appId}`,
            {
              id: appId,
              restaurantId,
              ownerUid: uid,
              reviewId,
              responseId: existingResp.id,
              responseVersion: editCheck.nextVersion,
              destinationPlatform,
              action: 'invalidated_by_edit',
              actorUid: uid,
              actorEmail: email,
              notes: 'Regenerated AI response invalidated prior owner approval.',
              createdAt: nowIso,
            },
            token
          );
        }
      } else {
        const respId = nextNumericId();
        savedResp = await setDoc<ReviewResponseItem & { ownerUid: string }>(
          `${rParent}/reviewResponses/${respId}`,
          {
            id: respId,
            restaurantId,
            ownerUid: uid,
            reviewId,
            version: 1,
            language: generated.language,
            draftText: generated.draftText,
            destinationPlatform,
            status: 'awaiting_approval',
            approvedVersion: null,
            approvedDestination: null,
            approvedByUid: null,
            approvedByEmail: null,
            approvedAt: null,
            rejectionReason: null,
            providerPublishId: null,
            providerResponse: null,
            publishedAt: null,
            updatedAt: nowIso,
          },
          token
        );
      }

      await patchDoc(
        `${rParent}/reviews/${reviewId}`,
        {
          replyDraft: generated.draftText,
          replyStatus: 'draft',
          workflowStatus: 'awaiting_approval',
          approvedByUid: null,
          approvedAt: null,
          updatedAt: nowIso,
        },
        token
      );

      res.json({ response: savedResp, modelName: generated.modelName });
    } catch (error: any) {
      handleAiRouteError(res, error, 'Failed to generate review response draft.');
    }
  }
);

// 7. Edit Response Draft (Enforces Safety Guardrails + Invalidates Prior Approval)
reviewsIntelligenceRouter.put(
  '/restaurants/:restaurantId/reviews-intel/:reviewId/response',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const reviewId = Number(req.params.reviewId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const email = req.user!.email || null;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const draftText = String(req.body?.draftText || '').trim();
      if (!draftText) return res.status(400).json({ error: 'Reply draft text cannot be empty.' });

      const safetyCheck = validateReplySafetyGuardrails(draftText);
      if (!safetyCheck.safe) {
        return res.status(422).json({
          error: safetyCheck.violations.join(' '),
          guardrailViolation: true,
        });
      }

      const rParent = `restaurants/${restaurantId}`;
      const review = await getDoc<ReviewItem>(`${rParent}/reviews/${reviewId}`, token);
      if (!review) return res.status(404).json({ error: 'Review not found.' });

      const destinationPlatform = String(
        req.body?.destinationPlatform || review.source || 'Google Business'
      ).slice(0, 80);
      const language: ReviewLanguageCode = ['en', 'ta', 'bilingual', 'tanglish'].includes(
        req.body?.language
      )
        ? req.body.language
        : detectCustomerLanguage(draftText);

      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const responses = await queryCollection<ReviewResponseItem>(
        rParent,
        'reviewResponses',
        ownerFilter,
        token
      ).catch(() => []);
      const existingResp = responses.find((rp) => Number(rp.reviewId) === reviewId) || null;
      const nowIso = new Date().toISOString();

      let savedResp: ReviewResponseItem;
      let approvalInvalidated = false;

      if (existingResp) {
        const editCheck = checkResponseEditInvalidation(existingResp, draftText, destinationPlatform);
        approvalInvalidated = editCheck.changed && editCheck.wasPreviouslyApproved;

        savedResp = await patchDoc<ReviewResponseItem>(
          `${rParent}/reviewResponses/${existingResp.id}`,
          {
            version: editCheck.nextVersion,
            language,
            draftText,
            destinationPlatform,
            status: editCheck.changed ? 'awaiting_approval' : existingResp.status,
            ...(editCheck.changed
              ? {
                  approvedVersion: null,
                  approvedDestination: null,
                  approvedByUid: null,
                  approvedByEmail: null,
                  approvedAt: null,
                }
              : {}),
            updatedAt: nowIso,
          },
          token
        );

        if (approvalInvalidated) {
          const appId = nextNumericId();
          await setDoc(
            `${rParent}/reviewResponseApprovals/${appId}`,
            {
              id: appId,
              restaurantId,
              ownerUid: uid,
              reviewId,
              responseId: existingResp.id,
              responseVersion: editCheck.nextVersion,
              destinationPlatform,
              action: 'invalidated_by_edit',
              actorUid: uid,
              actorEmail: email,
              notes: 'Owner/manager edited response text or destination; prior approval invalidated.',
              createdAt: nowIso,
            },
            token
          );
        }
      } else {
        const respId = nextNumericId();
        savedResp = await setDoc<ReviewResponseItem & { ownerUid: string }>(
          `${rParent}/reviewResponses/${respId}`,
          {
            id: respId,
            restaurantId,
            ownerUid: uid,
            reviewId,
            version: 1,
            language,
            draftText,
            destinationPlatform,
            status: 'awaiting_approval',
            approvedVersion: null,
            approvedDestination: null,
            approvedByUid: null,
            approvedByEmail: null,
            approvedAt: null,
            rejectionReason: null,
            providerPublishId: null,
            providerResponse: null,
            publishedAt: null,
            updatedAt: nowIso,
          },
          token
        );
      }

      await patchDoc(
        `${rParent}/reviews/${reviewId}`,
        {
          replyDraft: draftText,
          replyStatus: 'draft',
          workflowStatus: 'awaiting_approval',
          approvedByUid: null,
          approvedAt: null,
          updatedAt: nowIso,
        },
        token
      );

      const appliedTemplateId = Number(req.body?.appliedTemplateId || 0);
      if (Number.isInteger(appliedTemplateId) && appliedTemplateId > 0) {
        const tpl = await getDoc<ReviewResponseTemplateItem & { ownerUid?: string }>(
          `${rParent}/reviewResponseTemplates/${appliedTemplateId}`,
          token
        ).catch(() => null);
        if (tpl && tpl.ownerUid === uid) {
          await patchDoc(
            `${rParent}/reviewResponseTemplates/${appliedTemplateId}`,
            {
              usageCount: Number(tpl.usageCount || 0) + 1,
              updatedAt: nowIso,
            },
            token
          ).catch(() => {});
          await logReviewsAudit({
            organisationId: req.organisationId!,
            restaurantId,
            ownerUid: uid,
            actorUid: uid,
            action: 'review.response_template_applied',
            entityType: 'review_response_template',
            entityId: appliedTemplateId,
            metadata: { reviewId, responseVersion: savedResp.version, requiresOwnerApproval: true },
            idToken: token,
          });
        }
      }

      res.json({ response: savedResp, approvalInvalidated });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to save response draft.' });
    }
  }
);

// 8. Owner-Only Response Approval / Rejection
reviewsIntelligenceRouter.post(
  '/restaurants/:restaurantId/reviews-intel/:reviewId/response-approval',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const reviewId = Number(req.params.reviewId);
      const decision = req.body?.decision === 'reject' ? 'reject' : 'approve';
      const rejectionReason = String(req.body?.rejectionReason || '').trim().slice(0, 500);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const email = req.user!.email || null;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const [review, responses] = await Promise.all([
        getDoc<ReviewItem>(`${rParent}/reviews/${reviewId}`, token),
        queryCollection<ReviewResponseItem>(rParent, 'reviewResponses', ownerFilter, token).catch(() => []),
      ]);
      if (!review) return res.status(404).json({ error: 'Review not found.' });

      const existingResp = responses.find((rp) => Number(rp.reviewId) === reviewId);
      if (!existingResp || !existingResp.draftText.trim()) {
        return res.status(400).json({ error: 'Create or generate a response draft before approving.' });
      }

      if (decision === 'approve') {
        const safetyCheck = validateReplySafetyGuardrails(existingResp.draftText);
        if (!safetyCheck.safe) {
          return res.status(422).json({
            error: `Cannot approve response: ${safetyCheck.violations.join(' ')}`,
            guardrailViolation: true,
          });
        }
      }

      if (
        req.body?.expectedVersion !== undefined &&
        Number(req.body.expectedVersion) !== Number(existingResp.version)
      ) {
        return res.status(409).json({
          error: 'Draft version changed before approval. Review the latest draft text and re-approve.',
        });
      }

      const nowIso = new Date().toISOString();
      const updatedResp = await patchDoc<ReviewResponseItem>(
        `${rParent}/reviewResponses/${existingResp.id}`,
        decision === 'approve'
          ? {
              status: 'approved',
              approvedVersion: existingResp.version,
              approvedDestination: existingResp.destinationPlatform,
              approvedByUid: uid,
              approvedByEmail: email,
              approvedAt: nowIso,
              rejectionReason: null,
              updatedAt: nowIso,
            }
          : {
              status: 'rejected',
              approvedVersion: null,
              approvedDestination: null,
              approvedByUid: null,
              approvedByEmail: null,
              approvedAt: null,
              rejectionReason: rejectionReason || 'Rejected by owner during review.',
              updatedAt: nowIso,
            },
        token
      );

      const appId = nextNumericId();
      await setDoc(
        `${rParent}/reviewResponseApprovals/${appId}`,
        {
          id: appId,
          restaurantId,
          ownerUid: uid,
          reviewId,
          responseId: existingResp.id,
          responseVersion: existingResp.version,
          destinationPlatform: existingResp.destinationPlatform,
          action: decision === 'approve' ? 'approved' : 'rejected',
          actorUid: uid,
          actorEmail: email,
          notes:
            decision === 'approve'
              ? `Owner approved exact draft v${existingResp.version} for ${existingResp.destinationPlatform}.`
              : rejectionReason || 'Rejected by owner.',
          createdAt: nowIso,
        },
        token
      );

      await patchDoc(
        `${rParent}/reviews/${reviewId}`,
        {
          replyDraft: existingResp.draftText,
          replyStatus: decision === 'approve' ? 'approved' : 'draft',
          workflowStatus: decision === 'approve' ? 'approved' : 'draft_ready',
          approvedByUid: decision === 'approve' ? uid : null,
          approvedAt: decision === 'approve' ? nowIso : null,
          updatedAt: nowIso,
        },
        token
      );

      await logReviewsAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: decision === 'approve' ? 'review.response_approved' : 'review.response_rejected',
        entityType: 'review_response',
        entityId: existingResp.id,
        metadata: { reviewId, version: existingResp.version, destination: existingResp.destinationPlatform },
        idToken: token,
      });

      res.json({ response: updatedResp });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to record response approval.' });
    }
  }
);

// 9. Owner-Only Publish Approved Review Response (GBP, Facebook Comments, Instagram Comments, or Manual Copy)
reviewsIntelligenceRouter.post(
  '/restaurants/:restaurantId/reviews-intel/:reviewId/publish',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const reviewId = Number(req.params.reviewId);
      const mode = req.body?.mode === 'manual_copy' ? 'manual_copy' : 'api_publish';
      const token = req.idToken!;
      const uid = req.user!.uid;
      const email = req.user!.email || null;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const [review, responses] = await Promise.all([
        getDoc<ReviewItem>(`${rParent}/reviews/${reviewId}`, token),
        queryCollection<ReviewResponseItem>(rParent, 'reviewResponses', ownerFilter, token).catch(() => []),
      ]);
      if (!review) return res.status(404).json({ error: 'Review not found.' });

      const resp = responses.find((rp) => Number(rp.reviewId) === reviewId);
      if (
        !resp ||
        resp.status !== 'approved' ||
        Number(resp.approvedVersion) !== Number(resp.version) ||
        resp.approvedDestination !== resp.destinationPlatform
      ) {
        return res.status(409).json({
          error:
            'Only an owner-approved response matching the exact current version and destination can be published.',
        });
      }

      const nowIso = new Date().toISOString();

      if (mode === 'manual_copy') {
        const updatedResp = await patchDoc<ReviewResponseItem>(
          `${rParent}/reviewResponses/${resp.id}`,
          {
            status: 'published',
            providerResponse: 'Published manually by owner via copy-and-paste to destination portal.',
            publishedAt: nowIso,
            updatedAt: nowIso,
          },
          token
        );
        const appId = nextNumericId();
        await setDoc(
          `${rParent}/reviewResponseApprovals/${appId}`,
          {
            id: appId,
            restaurantId,
            ownerUid: uid,
            reviewId,
            responseId: resp.id,
            responseVersion: resp.version,
            destinationPlatform: resp.destinationPlatform,
            action: 'manual_copy_marked',
            actorUid: uid,
            actorEmail: email,
            notes: 'Owner confirmed manual reply post.',
            createdAt: nowIso,
          },
          token
        );
        await patchDoc(
          `${rParent}/reviews/${reviewId}`,
          {
            replyStatus: 'published',
            workflowStatus: 'replied',
            publishedAt: nowIso,
            updatedAt: nowIso,
          },
          token
        );
        return res.json({ published: true, mode: 'manual_copy', response: updatedResp });
      }

      const creds = await loadRestaurantReviewCredentials({
        restaurantId,
        ownerUid: uid,
        idToken: token,
      });

      let gbpAccessToken = creds.gbpAccessToken;
      let gbpTokenExpired = Boolean(
        creds.gbpExpiresAt &&
          Number.isFinite(Date.parse(creds.gbpExpiresAt)) &&
          Date.parse(creds.gbpExpiresAt) <= Date.now()
      );

      if (
        resp.destinationPlatform.toLowerCase().includes('google') &&
        gbpTokenExpired &&
        creds.gbpRefreshToken
      ) {
        try {
          const refreshed = await creds.refreshGoogleTokenFn(creds.gbpRefreshToken);
          gbpAccessToken = refreshed.accessToken;
          gbpTokenExpired = false;
        } catch {
          // Handled cleanly below
        }
      }

      const publishRes = await publishReplyToOriginPlatform({
        review,
        destinationPlatform: resp.destinationPlatform,
        replyText: resp.draftText,
        googleAccessToken: gbpAccessToken,
        googleTokenExpired: gbpTokenExpired,
        metaVault: creds.metaVault,
      });

      if (!publishRes.published) {
        await patchDoc(
          `${rParent}/reviewResponses/${resp.id}`,
          {
            status: 'publish_failed',
            providerResponse: publishRes.errorMessage || 'Publish failed',
            updatedAt: nowIso,
          },
          token
        );
        const appId = nextNumericId();
        await setDoc(
          `${rParent}/reviewResponseApprovals/${appId}`,
          {
            id: appId,
            restaurantId,
            ownerUid: uid,
            reviewId,
            responseId: resp.id,
            responseVersion: resp.version,
            destinationPlatform: resp.destinationPlatform,
            action: 'publish_failed',
            actorUid: uid,
            actorEmail: email,
            notes: String(publishRes.errorMessage || 'Publish failed').slice(0, 1000),
            createdAt: nowIso,
          },
          token
        );
        await patchDoc(
          `${rParent}/reviews/${reviewId}`,
          { workflowStatus: 'reply_failed', updatedAt: nowIso },
          token
        );
        const statusCode =
          publishRes.httpStatus === 401
            ? 401
            : publishRes.httpStatus === 409
              ? 409
              : 502;
        return res.status(statusCode).json({
          error: publishRes.errorMessage,
          manualCopyAvailable: publishRes.manualCopyAvailable,
          missingPermissions: publishRes.missingPermissions,
        });
      }

      const updatedResp = await patchDoc<ReviewResponseItem>(
        `${rParent}/reviewResponses/${resp.id}`,
        {
          status: 'published',
          providerPublishId: publishRes.providerPublishId,
          providerResponse: publishRes.providerResponse.slice(0, 900),
          publishedAt: nowIso,
          updatedAt: nowIso,
        },
        token
      );
      const appId = nextNumericId();
      await setDoc(
        `${rParent}/reviewResponseApprovals/${appId}`,
        {
          id: appId,
          restaurantId,
          ownerUid: uid,
          reviewId,
          responseId: resp.id,
          responseVersion: resp.version,
          destinationPlatform: resp.destinationPlatform,
          action: 'published',
          actorUid: uid,
          actorEmail: email,
          notes: `Published v${resp.version} via ${resp.destinationPlatform} API`,
          createdAt: nowIso,
        },
        token
      );
      await patchDoc(
        `${rParent}/reviews/${reviewId}`,
        {
          replyStatus: 'published',
          workflowStatus: 'replied',
          publishedAt: nowIso,
          updatedAt: nowIso,
        },
        token
      );

      await logReviewsAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'review.response_published',
        entityType: 'review_response',
        entityId: resp.id,
        metadata: { reviewId, version: resp.version, destination: resp.destinationPlatform },
        idToken: token,
      });

      res.json({ published: true, mode: 'api_publish', response: updatedResp });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to publish review response.' });
    }
  }
);

// 10. Archive Review Workflow (Original Review Permanently Preserved)
reviewsIntelligenceRouter.post(
  '/restaurants/:restaurantId/reviews-intel/:reviewId/archive',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const reviewId = Number(req.params.reviewId);
      const token = req.idToken!;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const nowIso = new Date().toISOString();
      const updated = await patchDoc<ReviewItem>(
        `restaurants/${restaurantId}/reviews/${reviewId}`,
        {
          workflowStatus: 'archived',
          archivedAt: nowIso,
          updatedAt: nowIso,
        },
        token
      );
      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to archive review.' });
    }
  }
);

// 11–14. Saved Review Response Templates CRUD
reviewsIntelligenceRouter.get(
  '/restaurants/:restaurantId/reviews-intel/templates',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const templates = await queryCollection<ReviewResponseTemplateItem>(
        `restaurants/${restaurantId}`,
        'reviewResponseTemplates',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      ).catch(() => []);

      templates.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
      res.json({ templates });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load review response templates.' });
    }
  }
);

reviewsIntelligenceRouter.post(
  '/restaurants/:restaurantId/reviews-intel/templates',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      let sanitized: ReturnType<typeof validateAndSanitizeReviewTemplateInput>;
      try {
        sanitized = validateAndSanitizeReviewTemplateInput({
          title: req.body?.title,
          category: req.body?.category,
          language: req.body?.language,
          body: req.body?.body,
        });
      } catch (validationErr: any) {
        return res.status(400).json({ error: validationErr?.message || 'Invalid template input.' });
      }

      const templateId = nextNumericId();
      const nowIso = new Date().toISOString();
      const created = await setDoc<ReviewResponseTemplateItem & { ownerUid: string }>(
        `restaurants/${restaurantId}/reviewResponseTemplates/${templateId}`,
        {
          id: templateId,
          restaurantId,
          ownerUid: uid,
          title: sanitized.title,
          category: sanitized.category,
          language: sanitized.language,
          body: sanitized.body,
          usageCount: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        token
      );

      await logReviewsAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'review.response_template_created',
        entityType: 'review_response_template',
        entityId: templateId,
        metadata: { title: sanitized.title, category: sanitized.category, language: sanitized.language },
        idToken: token,
      });

      res.status(201).json({ template: created });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to create review response template.' });
    }
  }
);

reviewsIntelligenceRouter.put(
  '/restaurants/:restaurantId/reviews-intel/templates/:templateId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const templateId = Number(req.params.templateId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      if (!Number.isInteger(templateId) || templateId <= 0) {
        return res.status(400).json({ error: 'Invalid template ID.' });
      }

      const existing = await getDoc<ReviewResponseTemplateItem & { ownerUid?: string }>(
        `restaurants/${restaurantId}/reviewResponseTemplates/${templateId}`,
        token
      );
      if (!existing || existing.ownerUid !== uid) {
        return res.status(404).json({ error: 'Response template not found.' });
      }

      let sanitized: ReturnType<typeof validateAndSanitizeReviewTemplateInput>;
      try {
        sanitized = validateAndSanitizeReviewTemplateInput({
          title: req.body?.title ?? existing.title,
          category: req.body?.category ?? existing.category,
          language: req.body?.language ?? existing.language,
          body: req.body?.body ?? existing.body,
        });
      } catch (validationErr: any) {
        return res.status(400).json({ error: validationErr?.message || 'Invalid template input.' });
      }

      const nowIso = new Date().toISOString();
      const updated = await patchDoc<ReviewResponseTemplateItem>(
        `restaurants/${restaurantId}/reviewResponseTemplates/${templateId}`,
        {
          title: sanitized.title,
          category: sanitized.category,
          language: sanitized.language,
          body: sanitized.body,
          updatedAt: nowIso,
        },
        token
      );

      res.json({ template: updated });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update review response template.' });
    }
  }
);

reviewsIntelligenceRouter.delete(
  '/restaurants/:restaurantId/reviews-intel/templates/:templateId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const templateId = Number(req.params.templateId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      if (!Number.isInteger(templateId) || templateId <= 0) {
        return res.status(400).json({ error: 'Invalid template ID.' });
      }

      const existing = await getDoc<ReviewResponseTemplateItem & { ownerUid?: string }>(
        `restaurants/${restaurantId}/reviewResponseTemplates/${templateId}`,
        token
      );
      if (!existing || existing.ownerUid !== uid) {
        return res.status(404).json({ error: 'Response template not found.' });
      }

      await deleteDoc(`restaurants/${restaurantId}/reviewResponseTemplates/${templateId}`, token);
      res.json({ deleted: true, templateId });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to delete review response template.' });
    }
  }
);

// 15–18. Corrective Action Tasks CRUD (With Responsibility & Deadline)
reviewsIntelligenceRouter.get(
  '/restaurants/:restaurantId/reviews-intel/corrective-actions',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const actions = await queryCollection<CorrectiveActionItem>(
        `restaurants/${restaurantId}`,
        'reviewCorrectiveActions',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      ).catch(() => []);
      actions.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      res.json({ correctiveActions: actions });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load corrective actions.' });
    }
  }
);

reviewsIntelligenceRouter.post(
  '/restaurants/:restaurantId/reviews-intel/corrective-actions',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const title = String(req.body?.title || '').trim().slice(0, 200);
      const description = String(req.body?.description || '').trim().slice(0, 2000);
      const category = String(req.body?.category || 'general').trim().slice(0, 60);
      const assignee = String(req.body?.assignee || '').trim().slice(0, 160);
      const dueDate = String(req.body?.dueDate || '').trim().slice(0, 40);
      const severity = ['critical', 'high', 'medium', 'low'].includes(req.body?.severity)
        ? req.body.severity
        : 'high';
      const alertType = ['hygiene', 'food_safety', 'staff_misconduct'].includes(req.body?.alertType)
        ? req.body.alertType
        : null;
      const linkedReviewIds = Array.isArray(req.body?.linkedReviewIds)
        ? req.body.linkedReviewIds
            .map((n: any) => Number(n))
            .filter((n: number) => Number.isInteger(n) && n > 0)
            .slice(0, 25)
        : [];

      if (!title) return res.status(400).json({ error: 'Corrective action title is required.' });
      if (!assignee) return res.status(400).json({ error: 'Responsible person (assignee) is required.' });
      if (!dueDate) return res.status(400).json({ error: 'Target deadline (dueDate) is required.' });

      const id = nextNumericId();
      const nowIso = new Date().toISOString();
      const created = await setDoc<CorrectiveActionItem & { ownerUid: string }>(
        `restaurants/${restaurantId}/reviewCorrectiveActions/${id}`,
        {
          id,
          restaurantId,
          ownerUid: uid,
          title,
          description,
          category: category as any,
          alertType,
          severity,
          assignee,
          dueDate,
          status: 'open',
          linkedReviewIds,
          resolutionNotes: null,
          resolvedAt: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        token
      );

      await logReviewsAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'review.corrective_action_created',
        entityType: 'review_corrective_action',
        entityId: id,
        metadata: { title, assignee, dueDate, severity, category },
        idToken: token,
      });

      res.status(201).json({ correctiveAction: created });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to create corrective action.' });
    }
  }
);

reviewsIntelligenceRouter.patch(
  '/restaurants/:restaurantId/reviews-intel/corrective-actions/:actionId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const actionId = Number(req.params.actionId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const existing = await getDoc<CorrectiveActionItem & { ownerUid?: string }>(
        `restaurants/${restaurantId}/reviewCorrectiveActions/${actionId}`,
        token
      );
      if (!existing || existing.ownerUid !== uid) {
        return res.status(404).json({ error: 'Corrective action not found.' });
      }

      const nextStatus = ['open', 'in_progress', 'resolved'].includes(req.body?.status)
        ? req.body.status
        : existing.status;
      const nowIso = new Date().toISOString();

      const updated = await patchDoc<CorrectiveActionItem>(
        `restaurants/${restaurantId}/reviewCorrectiveActions/${actionId}`,
        {
          title: req.body?.title ? String(req.body.title).trim().slice(0, 200) : existing.title,
          description:
            req.body?.description !== undefined
              ? String(req.body.description).trim().slice(0, 2000)
              : existing.description,
          assignee: req.body?.assignee
            ? String(req.body.assignee).trim().slice(0, 160)
            : existing.assignee,
          dueDate: req.body?.dueDate ? String(req.body.dueDate).trim().slice(0, 40) : existing.dueDate,
          severity: ['critical', 'high', 'medium', 'low'].includes(req.body?.severity)
            ? req.body.severity
            : existing.severity,
          status: nextStatus,
          resolutionNotes:
            req.body?.resolutionNotes !== undefined
              ? req.body.resolutionNotes === null
                ? null
                : String(req.body.resolutionNotes).trim().slice(0, 2000)
              : existing.resolutionNotes ?? null,
          resolvedAt:
            nextStatus === 'resolved' ? existing.resolvedAt || nowIso : null,
          updatedAt: nowIso,
        },
        token
      );

      await logReviewsAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'review.corrective_action_updated',
        entityType: 'review_corrective_action',
        entityId: actionId,
        metadata: { status: nextStatus },
        idToken: token,
      });

      res.json({ correctiveAction: updated });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update corrective action.' });
    }
  }
);

reviewsIntelligenceRouter.delete(
  '/restaurants/:restaurantId/reviews-intel/corrective-actions/:actionId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const actionId = Number(req.params.actionId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const existing = await getDoc<CorrectiveActionItem & { ownerUid?: string }>(
        `restaurants/${restaurantId}/reviewCorrectiveActions/${actionId}`,
        token
      );
      if (!existing || existing.ownerUid !== uid) {
        return res.status(404).json({ error: 'Corrective action not found.' });
      }

      await deleteDoc(`restaurants/${restaurantId}/reviewCorrectiveActions/${actionId}`, token);
      res.json({ deleted: true, actionId });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to delete corrective action.' });
    }
  }
);

// 19. Daily & Weekly Customer Experience Reports
reviewsIntelligenceRouter.get(
  '/restaurants/:restaurantId/reviews-intel/reports',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const period = req.query.period === 'daily' ? 'daily' : 'weekly';
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const [reviews, analyses, responses, correctiveActions, menuItems] = await Promise.all([
        queryCollection<ReviewItem>(rParent, 'reviews', ownerFilter, token),
        queryCollection<ReviewAnalysisItem>(rParent, 'reviewAnalyses', ownerFilter, token).catch(() => []),
        queryCollection<ReviewResponseItem>(rParent, 'reviewResponses', ownerFilter, token).catch(() => []),
        queryCollection<CorrectiveActionItem>(rParent, 'reviewCorrectiveActions', ownerFilter, token).catch(
          () => []
        ),
        queryCollection<MenuItem>(rParent, 'menuItems', ownerFilter, token).catch(() => []),
      ]);

      const report = generateCustomerExperienceReport({
        period,
        restaurantName: restaurant.name,
        reviews,
        analyses,
        responses,
        correctiveActions,
        menuItems,
      });

      res.json({ report });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to generate customer experience report.' });
    }
  }
);

// 20–21. Customer Experience Settings (Auto-Reply Disabled by Default + Alert Controls)
reviewsIntelligenceRouter.get(
  '/restaurants/:restaurantId/reviews-intel/settings',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const settings = await ensureReviewExperienceSettings({
        restaurantId,
        ownerUid: uid,
        idToken: token,
      });
      res.json({ settings });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load experience settings.' });
    }
  }
);

reviewsIntelligenceRouter.put(
  '/restaurants/:restaurantId/reviews-intel/settings',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const current = await ensureReviewExperienceSettings({
        restaurantId,
        ownerUid: uid,
        idToken: token,
      });

      const autoReplyMinRating = Math.max(
        4,
        Math.min(5, Math.round(Number(req.body?.autoReplyMinRating ?? current.autoReplyMinRating)))
      );
      const syncIntervalMinutes = Math.max(
        15,
        Math.min(1440, Math.round(Number(req.body?.syncIntervalMinutes ?? current.syncIntervalMinutes)))
      );
      const recurringComplaintThreshold = Math.max(
        2,
        Math.min(
          20,
          Math.round(
            Number(req.body?.recurringComplaintThreshold ?? current.recurringComplaintThreshold)
          )
        )
      );
      const defaultReplyLanguage = ['en', 'ta', 'bilingual', 'tanglish', 'match_customer'].includes(
        req.body?.defaultReplyLanguage
      )
        ? req.body.defaultReplyLanguage
        : current.defaultReplyLanguage;

      const updated = await patchDoc<ReviewExperienceSettings>(
        `restaurants/${restaurantId}/reviewExperienceSettings/${current.id}`,
        {
          autoReplyLowRiskPositive:
            req.body?.autoReplyLowRiskPositive !== undefined
              ? Boolean(req.body.autoReplyLowRiskPositive)
              : current.autoReplyLowRiskPositive,
          autoReplyMinRating,
          autoAnalyseOnSync:
            req.body?.autoAnalyseOnSync !== undefined
              ? Boolean(req.body.autoAnalyseOnSync)
              : current.autoAnalyseOnSync,
          scheduledSyncEnabled:
            req.body?.scheduledSyncEnabled !== undefined
              ? Boolean(req.body.scheduledSyncEnabled)
              : current.scheduledSyncEnabled,
          syncIntervalMinutes,
          defaultReplyLanguage,
          alertOnHygieneFoodSafety:
            req.body?.alertOnHygieneFoodSafety !== undefined
              ? Boolean(req.body.alertOnHygieneFoodSafety)
              : current.alertOnHygieneFoodSafety,
          alertOnStaffMisconduct:
            req.body?.alertOnStaffMisconduct !== undefined
              ? Boolean(req.body.alertOnStaffMisconduct)
              : current.alertOnStaffMisconduct,
          recurringComplaintThreshold,
          updatedAt: new Date().toISOString(),
        },
        token
      );

      await logReviewsAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'review.experience_settings_updated',
        entityType: 'review_experience_setting',
        entityId: current.id,
        metadata: {
          autoReplyLowRiskPositive: updated.autoReplyLowRiskPositive,
          scheduledSyncEnabled: updated.scheduledSyncEnabled,
          syncIntervalMinutes: updated.syncIntervalMinutes,
        },
        idToken: token,
      });

      res.json({ settings: updated });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update experience settings.' });
    }
  }
);

// 22. Meta Feedback Webhook Endpoint (Page Ratings / Comments & Instagram Comments / Mentions)
metaFeedbackWebhookRouter.get('/webhooks/meta-feedback', (req: Request, res: Response) => {
  const mode = String(req.query['hub.mode'] || '');
  const token = String(req.query['hub.verify_token'] || '');
  const challenge = String(req.query['hub.challenge'] || '');
  const expectedVerifyToken =
    (process.env.META_WEBHOOK_VERIFY_TOKEN || process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '').trim() ||
    'paanagam-meta-feedback';

  if (mode === 'subscribe' && token && token === expectedVerifyToken) {
    metaFeedbackWebhookTelemetry.lastVerifiedAt = new Date().toISOString();
    return res.status(200).send(challenge);
  }
  return res.status(403).json({ error: 'Webhook verification token mismatch.' });
});

metaFeedbackWebhookRouter.post('/webhooks/meta-feedback', (req: Request, res: Response) => {
  const appSecret = (process.env.META_APP_SECRET || '').trim();
  const sigHeader = req.header('X-Hub-Signature-256') || undefined;
  const rawBody = (req as any).rawBody as Buffer | undefined;

  if (appSecret && !verifyMetaFeedbackSignature(rawBody || JSON.stringify(req.body), sigHeader, appSecret)) {
    metaFeedbackWebhookTelemetry.signatureRejectedCount += 1;
    return res.status(401).json({ error: 'Invalid X-Hub-Signature-256.' });
  }

  const events = parseMetaFeedbackWebhookEvents(req.body);
  const nowIso = new Date().toISOString();
  metaFeedbackWebhookTelemetry.lastEventAt = nowIso;
  metaFeedbackWebhookTelemetry.eventsReceived += events.length;
  metaFeedbackWebhookTelemetry.lastEventSummary =
    events.length > 0
      ? `${events.length} Meta feedback event(s) received (${events.map((e) => e.platform).join(', ')})`
      : 'Meta webhook heartbeat received';

  for (const ev of events.slice(0, 10)) {
    metaFeedbackWebhookTelemetry.recentEvents.unshift({
      platform: ev.platform,
      feedbackKind: ev.feedbackKind,
      sourceReviewId: ev.sourceReviewId,
      authorName: ev.authorName,
      commentPreview: ev.comment.slice(0, 120),
      receivedAt: nowIso,
    });
  }
  metaFeedbackWebhookTelemetry.recentEvents = metaFeedbackWebhookTelemetry.recentEvents.slice(0, 20);

  return res.status(200).json({ received: true, eventsParsed: events.length });
});

// 23. Server-side Gemini Proxy for Meta & GMB Growth Suite (keeps GEMINI_API_KEY strictly on server)
reviewsIntelligenceRouter.post(
  '/growth-suite/gemini',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const action = String(req.body?.action || '').trim();
      const restaurantName = String(req.body?.restaurantName || 'Paanagam Café').slice(0, 120);

      if (action === 'write_caption') {
        const result = await generateGrowthSuiteCaptionWithGemini({
          topicOrOffer: String(req.body?.topicOrOffer || ''),
          restaurantName,
          tone: req.body?.tone ? String(req.body.tone) : undefined,
          channels: Array.isArray(req.body?.channels) ? req.body.channels.map(String) : undefined,
        });
        return res.json(result);
      }

      if (action === 'analyse_reviews') {
        const items = Array.isArray(req.body?.items) ? req.body.items : [];
        const result = await analyseUnifiedGrowthSuiteReviewsWithGemini({
          restaurantName,
          items,
        });
        return res.json(result);
      }

      if (action === 'draft_reply') {
        const result = await generateGrowthSuiteReplyWithGemini({
          restaurantName,
          platform: String(req.body?.platform || 'Google Business'),
          author: String(req.body?.author || 'Guest'),
          rating: typeof req.body?.rating === 'number' ? req.body.rating : null,
          text: String(req.body?.text || ''),
        });
        return res.json(result);
      }

      return res.status(400).json({ error: `Unsupported Growth Suite Gemini action: '${action}'.` });
    } catch (error: any) {
      handleAiRouteError(res, error, 'Growth Suite Gemini AI request failed.');
    }
  }
);

