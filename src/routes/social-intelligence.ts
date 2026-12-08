import { Router, type Response } from 'express';
import { fetchMetaOrganicInsights, resolveOrganicInsightsRange } from '../services/meta-organic-insights.ts';
import { getDoc, nextNumericId, patchDoc, queryCollection, setDoc } from '../db/firestore-rest.ts';
import { decryptCredential, encryptCredential } from '../lib/crypto.ts';
import { refreshGoogleAccessToken, type GoogleOAuthClientOverride } from '../lib/google-oauth.ts';
import { gbpSyncManager } from '../services/gbp-sync-manager.ts';
import {
  requireAuth,
  requireRole,
  verifyRestaurantTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import { aiRateLimiter, handleAiRouteError } from '../middleware/ai-error.ts';
import { socialIntelligenceRepo } from '../services/social-intelligence-repository.ts';
import {
  fetchSingleSocialPostMetrics,
  publishPlatformReply,
  syncFacebookPagePostsAndComments,
  syncGoogleBusinessPostsAndReviews,
  syncInstagramPostsAndComments,
  type GbpVaultBundle,
  type MetaVaultBundle,
} from '../services/social-platform-connectors.ts';
import {
  analyzeSocialItemsWithCentralAi,
  computeDeterministicSocialAnalytics,
  evaluateCampaignPerformanceLoop,
  generateCampaignDraftFromInsight,
  generateMultilingualReplyDrafts,
  generateSocialGrowthInsights,
} from '../services/social-ai-engine.ts';
import {
  computeEngagementRateAlerts,
  computePercentChange,
  computePostContentTagHash,
  computePreviousPeriodComparison,
  extractIstDayAndHour,
  formatIstTimestamp,
  normalizeSocialPostContentTag,
  type ReplyTone,
  type SocialPlatform,
  type SocialPostContentTag,
  type SocialPostRecord,
} from '../services/social-intelligence-types.ts';
import {
  geminiDataAnalyst,
  getGeminiAnalystModelConfig,
} from '../services/gemini-data-analyst.ts';
import {
  syncAndLoadUnifiedCustomerFeedback,
  syncPersistentMetaConnectionToFirestore,
} from '../services/unified-feedback-service.ts';

export const socialIntelligenceRouter = Router();

async function classifyPostsWithGemini(params: {
  restaurantId: number;
  restaurantName: string;
  posts: SocialPostRecord[];
  force?: boolean;
  maxPosts?: number;
}) {
  const candidates: Array<{
    post: SocialPostRecord;
    hash: string;
  }> = [];
  let skippedCachedCount = 0;

  for (const post of params.posts) {
    const hash = computePostContentTagHash(post.postType, post.caption);
    const alreadyTagged =
      Boolean(post.contentType) && post.contentTagHash === hash;
    if (!params.force && alreadyTagged) {
      skippedCachedCount += 1;
      continue;
    }
    candidates.push({ post, hash });
  }

  const bounded =
    typeof params.maxPosts === 'number' && params.maxPosts > 0
      ? candidates.slice(0, params.maxPosts)
      : candidates;

  if (bounded.length === 0) {
    return {
      classifiedCount: 0,
      skippedCachedCount,
      tags: [] as Array<{
        postId: number;
        contentType: SocialPostContentTag;
        contentTags: SocialPostContentTag[];
        confidence: number;
        rationale: string;
      }>,
      execution: null as {
        model: string;
        fallbackUsed: boolean;
        durationMs: number;
      } | null,
    };
  }

  const out = await geminiDataAnalyst.classifySocialPostContentTags({
    restaurantName: params.restaurantName,
    posts: bounded.map(({ post }) => ({
      postId: post.id,
      platform: post.platform,
      postType: post.postType,
      caption: post.caption,
    })),
  });

  const hashById = new Map(bounded.map(({ post, hash }) => [post.id, hash]));
  const persistedTags: Array<{
    postId: number;
    contentType: SocialPostContentTag;
    contentTags: SocialPostContentTag[];
    confidence: number;
    rationale: string;
  }> = [];

  for (const c of out.classifications) {
    socialIntelligenceRepo.updatePostContentTags(params.restaurantId, c.postId, {
      contentType: c.primaryTag,
      contentTags: c.tags,
      contentTagSource: 'gemini_ai',
      contentTagConfidence: c.confidence,
      contentTagHash: hashById.get(c.postId) || null,
    });
    persistedTags.push({
      postId: c.postId,
      contentType: c.primaryTag,
      contentTags: c.tags,
      confidence: c.confidence,
      rationale: c.rationale,
    });
  }

  return {
    classifiedCount: persistedTags.length,
    skippedCachedCount,
    tags: persistedTags,
    execution: out.execution
      ? {
          model: out.execution.model,
          fallbackUsed: out.execution.fallbackUsed,
          durationMs: out.execution.durationMs,
        }
      : null,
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

function extractValidGbpLocationResource(params: {
  gbpInt: Record<string, any> | null;
  googleProfile: Record<string, any> | null;
  syncState: ReturnType<typeof gbpSyncManager.store.getByRestaurantId> | null;
}): string | null {
  const { gbpInt, googleProfile, syncState } = params;
  const meta = (gbpInt?.metadata || {}) as Record<string, any>;
  const locations = Array.isArray(meta.locations) ? meta.locations : [];
  const selectedIdx = Number(meta.selectedLocationIndex ?? 0);
  const selectedLocObj = locations[selectedIdx] || locations[0] || null;

  const candidates = [
    selectedLocObj?.name,
    locations.find((l: any) => typeof l?.name === 'string' && l.name.includes('locations/'))?.name,
    googleProfile?.performanceMetrics?.locationResource,
    syncState?.cached_performance?.locationResource,
    meta.locationResource,
    meta.selectedLocationName,
  ];

  for (const cand of candidates) {
    const val = typeof cand === 'string' ? cand.trim() : '';
    if (val && val.includes('locations/')) {
      return val;
    }
  }
  return null;
}

export function resolveMetaVaultBundle(params: {
  metaCredDoc?: Record<string, any> | null;
  fbCredDoc?: Record<string, any> | null;
  igCredDoc?: Record<string, any> | null;
  waCredDoc?: Record<string, any> | null;
  fbInt?: Record<string, any> | null;
  igInt?: Record<string, any> | null;
  env?: Record<string, string | undefined>;
}): MetaVaultBundle {
  const metaDecrypted = safeDecryptRecord(params.metaCredDoc);
  const fbDecrypted = safeDecryptRecord(params.fbCredDoc);
  const igDecrypted = safeDecryptRecord(params.igCredDoc);
  const waDecrypted = safeDecryptRecord(params.waCredDoc);
  const envSource = params.env ?? process.env;

  const envMetaToken =
    envSource.META_SYSTEM_USER_TOKEN ||
    envSource.META_BUSINESS_SYSTEM_USER_TOKEN ||
    envSource.META_PERMANENT_PAGE_TOKEN ||
    envSource.META_PAGE_ACCESS_TOKEN ||
    envSource.META_ACCESS_TOKEN ||
    envSource.FACEBOOK_ACCESS_TOKEN ||
    envSource.INSTAGRAM_ACCESS_TOKEN ||
    envSource.WHATSAPP_ACCESS_TOKEN ||
    null;

  const candidates: Array<{ token: string | null; expiresAt: string | null }> = [
    {
      token: metaDecrypted.accessToken ? String(metaDecrypted.accessToken).trim() : null,
      expiresAt: params.metaCredDoc?.expiresAt || null,
    },
    {
      token: metaDecrypted.pageAccessToken ? String(metaDecrypted.pageAccessToken).trim() : null,
      expiresAt: params.metaCredDoc?.expiresAt || null,
    },
    {
      token: fbDecrypted.accessToken ? String(fbDecrypted.accessToken).trim() : null,
      expiresAt: params.fbCredDoc?.expiresAt || null,
    },
    {
      token: fbDecrypted.pageAccessToken ? String(fbDecrypted.pageAccessToken).trim() : null,
      expiresAt: params.fbCredDoc?.expiresAt || null,
    },
    {
      token: igDecrypted.accessToken ? String(igDecrypted.accessToken).trim() : null,
      expiresAt: params.igCredDoc?.expiresAt || null,
    },
    {
      token: waDecrypted.accessToken ? String(waDecrypted.accessToken).trim() : null,
      expiresAt: params.waCredDoc?.expiresAt || null,
    },
    {
      token: envMetaToken ? String(envMetaToken).trim() : null,
      expiresAt: null,
    },
  ];

  const chosen = candidates.find((c) => Boolean(c.token)) || { token: null, expiresAt: null };

  return {
    accessToken: chosen.token,
    // CRITICAL: Only attach expiresAt from an actual OAuth credential vault (never from stale seeded fbInt.tokenExpiresAt)
    expiresAt: chosen.token ? chosen.expiresAt : null,
    metaId:
      metaDecrypted.metaId ||
      fbDecrypted.metaId ||
      params.fbInt?.metadata?.metaId ||
      params.igInt?.metadata?.metaId ||
      null,
    pageId: metaDecrypted.pageId || fbDecrypted.pageId || params.fbInt?.metadata?.facebookPageId || null,
    pageName: params.fbInt?.metadata?.facebookPageName || params.fbInt?.accountIdentity || null,
    pageAccessToken:
      (metaDecrypted.pageAccessToken ? String(metaDecrypted.pageAccessToken).trim() : null) ||
      (fbDecrypted.pageAccessToken ? String(fbDecrypted.pageAccessToken).trim() : null) ||
      null,
    instagramBusinessId:
      metaDecrypted.instagramBusinessId ||
      igDecrypted.instagramBusinessId ||
      params.igInt?.metadata?.instagramBusinessId ||
      null,
    instagramHandle: params.igInt?.metadata?.instagramHandle || params.igInt?.accountIdentity || null,
  };
}

async function loadExistingCredentialVaults(params: {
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
    reviews,
    menuItems,
    competitors,
    campaigns,
    contentItems,
  ] = await Promise.all([
    queryCollection<Record<string, any>>(rParent, 'integrations', ownerFilter, params.idToken).catch(() => []),
    getDoc<Record<string, any>>(`${rParent}/credentials/meta`, params.idToken).catch(() => null),
    getDoc<Record<string, any>>(`${rParent}/credentials/facebook`, params.idToken).catch(() => null),
    getDoc<Record<string, any>>(`${rParent}/credentials/instagram`, params.idToken).catch(() => null),
    getDoc<Record<string, any>>(`${rParent}/credentials/whatsapp`, params.idToken).catch(() => null),
    getDoc<Record<string, any>>(`${rParent}/credentials/google_business`, params.idToken).catch(() => null),
    getDoc<Record<string, any>>(`${rParent}/credentials/google_oauth_client`, params.idToken).catch(() => null),
    queryCollection<Record<string, any>>(rParent, 'googleProfiles', ownerFilter, params.idToken).catch(() => []),
    queryCollection<Record<string, any>>(rParent, 'reviews', ownerFilter, params.idToken).catch(() => []),
    queryCollection<Record<string, any>>(rParent, 'menuItems', ownerFilter, params.idToken).catch(() => []),
    queryCollection<Record<string, any>>(rParent, 'competitors', ownerFilter, params.idToken).catch(() => []),
    queryCollection<Record<string, any>>(rParent, 'campaigns', ownerFilter, params.idToken).catch(() => []),
    queryCollection<Record<string, any>>(rParent, 'contentItems', ownerFilter, params.idToken).catch(() => []),
  ]);

  const fbInt = integrations.find((i) => i.provider === 'facebook') || null;
  const igInt = integrations.find((i) => i.provider === 'instagram') || null;
  const gbpInt = integrations.find((i) => i.provider === 'google_business') || null;
  const googleProfile = googleProfiles[0] || null;
  const gbpSyncState = gbpSyncManager.store.getByRestaurantId(params.restaurantId) || null;

  // Multi-vault Meta credential lookup (never resets or mutates existing credentials)
  const metaVault = resolveMetaVaultBundle({
    metaCredDoc,
    fbCredDoc,
    igCredDoc,
    waCredDoc,
    fbInt,
    igInt,
  });

  // GBP credential lookup: Firestore vault first, then gbpSyncManager encrypted keep-alive vault
  let gbpDecrypted = safeDecryptRecord(gbpCredDoc);
  let gbpExpiresAt: string | null = gbpCredDoc?.expiresAt || null;

  if (!gbpDecrypted.accessToken && gbpSyncState?.encrypted_credential) {
    const fromSync = safeDecryptRecord(gbpSyncState.encrypted_credential);
    if (fromSync.accessToken || fromSync.refreshToken) {
      gbpDecrypted = fromSync;
      gbpExpiresAt = gbpSyncState.encrypted_credential.expiresAt || gbpExpiresAt;
    }
  }

  // Keep GBP always connected: transparently refresh expiring/expired access token when refreshToken exists
  const gbpExpMs = gbpExpiresAt ? Date.parse(gbpExpiresAt) : NaN;
  const needsGbpRefresh =
    Boolean(gbpDecrypted.refreshToken) &&
    (!gbpDecrypted.accessToken || (Number.isFinite(gbpExpMs) && gbpExpMs <= Date.now() + 2 * 60 * 1000));

  if (needsGbpRefresh && gbpDecrypted.refreshToken) {
    try {
      const clientDecrypted = safeDecryptRecord(gbpOauthClientDoc);
      const clientOverride: GoogleOAuthClientOverride | undefined =
        clientDecrypted.clientId || clientDecrypted.clientSecret
          ? {
              clientId: clientDecrypted.clientId ? String(clientDecrypted.clientId) : null,
              clientSecret: clientDecrypted.clientSecret ? String(clientDecrypted.clientSecret) : null,
            }
          : undefined;
      const refreshed = await refreshGoogleAccessToken(String(gbpDecrypted.refreshToken), {
        clientOverride,
      });
      const nextExpiresIso = new Date(Date.now() + Math.max(60, refreshed.expiresIn || 3600) * 1000).toISOString();
      const effectiveRefresh = refreshed.refreshToken || String(gbpDecrypted.refreshToken);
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
    } catch {
      // Non-fatal: preserve existing token state and let connector report honest status
    }
  }

  const perf = (googleProfile?.performanceMetrics || gbpSyncState?.cached_performance || {}) as Record<string, any>;
  const resolvedLocationResource = extractValidGbpLocationResource({
    gbpInt,
    googleProfile,
    syncState: gbpSyncState,
  });

  const resolvedGoogleAccountName =
    (typeof gbpInt?.metadata?.googleAccountName === 'string' &&
      gbpInt.metadata.googleAccountName.startsWith('accounts/')
      ? gbpInt.metadata.googleAccountName
      : null) ||
    (typeof gbpSyncState?.account_id === 'string' && gbpSyncState.account_id.startsWith('accounts/')
      ? gbpSyncState.account_id
      : null);

  const gbpVault: GbpVaultBundle = {
    accessToken: gbpDecrypted.accessToken ? String(gbpDecrypted.accessToken) : null,
    expiresAt: gbpExpiresAt,
    email: gbpDecrypted.email || gbpInt?.metadata?.googleEmail || null,
    selectedLocationName: resolvedLocationResource,
    googleAccountName: resolvedGoogleAccountName,
    placeName:
      googleProfile?.placeName ||
      gbpSyncState?.cached_place_name ||
      (typeof gbpInt?.metadata?.selectedLocationName === 'string' &&
      !gbpInt.metadata.selectedLocationName.includes('locations/')
        ? gbpInt.metadata.selectedLocationName
        : null) ||
      gbpInt?.accountIdentity ||
      null,
    profilePerformance:
      perf && Object.keys(perf).length > 0
        ? {
            calls: perf.callClicks ?? perf.calls ?? null,
            websiteClicks: perf.websiteClicks ?? null,
            directionRequests: perf.directionRequests ?? null,
            searchImpressions: perf.searchViewsTotal ?? perf.searchViews ?? null,
            mapsImpressions: perf.mapsViewsTotal ?? perf.mapsViews ?? null,
            totalProfileViews: perf.profileViews ?? null,
          }
        : null,
  };

  return {
    integrations,
    fbInt,
    igInt,
    gbpInt,
    googleProfile,
    metaVault,
    gbpVault,
    reviews,
    menuItems,
    competitors,
    campaigns,
    contentItems,
  };
}

const PRE_AUTH_PENDING_ERROR_PATTERN =
  /identity linked|not authorized yet|oauth token is not authorized|graph token is not authorized/i;

export function buildAccountStatusSummary(
  fbInt: Record<string, any> | null,
  igInt: Record<string, any> | null,
  gbpInt: Record<string, any> | null,
  metaVault: MetaVaultBundle,
  gbpVault: GbpVaultBundle,
  storedAccounts: ReturnType<typeof socialIntelligenceRepo.getTenantSnapshot>['accounts']
) {
  const now = Date.now();
  const isExpired = (iso: string | null | undefined) =>
    Boolean(iso && !Number.isNaN(Date.parse(iso)) && Date.parse(iso) <= now);

  const buildOne = (
    platform: SocialPlatform,
    intDoc: Record<string, any> | null,
    hasToken: boolean,
    expiresAt: string | null | undefined,
    fallbackName: string,
    hasConfiguredId: boolean
  ) => {
    const stored = storedAccounts.find((a) => a.platform === platform);
    // Only mark expired when an actual vaulted token expired OR live API reported expired — never from stale preset dates
    const expired = hasToken
      ? isExpired(expiresAt) || stored?.connectionStatus === 'expired'
      : intDoc?.status === 'expired';
    const connected = !expired && (intDoc?.status === 'connected' || hasToken || hasConfiguredId);
    const label =
      platform === 'google_business'
        ? 'Google Business Profile'
        : platform === 'facebook'
          ? 'Facebook'
          : 'Instagram';
    const resolvedExternalId =
      platform === 'facebook'
        ? metaVault.pageId || metaVault.metaId || stored?.externalAccountId || null
        : platform === 'instagram'
          ? metaVault.instagramBusinessId || metaVault.metaId || stored?.externalAccountId || null
          : gbpVault.selectedLocationName ||
            (stored?.externalAccountId?.includes('locations/') ? stored.externalAccountId : null);

    // Only surface a lastSyncedAt timestamp when an actual post sync happened OR an active OAuth token is synced.
    // Avoid showing the old ID-configuration timestamp as if posts were synced when no token is present.
    const effectiveLastSyncedAt = stored?.lastSyncedAt || (hasToken ? intDoc?.lastSyncAt || null : null);

    // Do not treat the normal "ID linked, token pending" state as an error banner, and clear stale pre-auth messages once a token is active.
    const rawStoredError = stored?.lastError || null;
    const cleanedStoredError =
      rawStoredError && (hasToken || connected) && PRE_AUTH_PENDING_ERROR_PATTERN.test(rawStoredError)
        ? null
        : rawStoredError;

    return {
      platform,
      accountName:
        (platform === 'google_business' ? gbpVault.placeName : null) ||
        intDoc?.accountIdentity ||
        stored?.accountName ||
        fallbackName,
      username: stored?.username || (platform === 'instagram' ? metaVault.instagramHandle || null : null),
      externalAccountId: resolvedExternalId,
      connectionStatus: expired
        ? ('expired' as const)
        : connected
          ? ('connected' as const)
          : ('disconnected' as const),
      hasActiveOAuthToken: hasToken && !expired,
      reconnectWarning: expired
        ? `${label} authorization expired. Reconnect in Channel Connections — historical analytics remain preserved.`
        : null,
      tokenExpiresAt: hasToken ? expiresAt || null : null,
      lastSyncedAt: effectiveLastSyncedAt,
      lastSyncedIst: formatIstTimestamp(effectiveLastSyncedAt),
      lastError: !hasToken && connected ? null : cleanedStoredError,
    };
  };

  const hasMetaToken = Boolean(metaVault.accessToken || metaVault.pageAccessToken);

  return [
    buildOne(
      'facebook',
      fbInt,
      hasMetaToken,
      metaVault.expiresAt,
      'Facebook Page',
      Boolean(metaVault.metaId || metaVault.pageId)
    ),
    buildOne(
      'instagram',
      igInt,
      hasMetaToken,
      metaVault.expiresAt,
      'Instagram Professional',
      Boolean(metaVault.metaId || metaVault.instagramBusinessId)
    ),
    buildOne(
      'google_business',
      gbpInt,
      Boolean(gbpVault.accessToken),
      gbpVault.expiresAt,
      'Google Business Profile',
      Boolean(gbpVault.selectedLocationName || gbpVault.placeName)
    ),
  ];
}

// 1. GET Overview — Connected accounts, Posts list with metrics, GBP Profile Performance (separated), Sync Logs
socialIntelligenceRouter.get(
  '/restaurants/:restaurantId/social-intel/overview',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const platformFilter = String(req.query.platform || 'all').toLowerCase();
      const postTypeFilter = String(req.query.postType || 'all');
      const contentTypeFilterRaw = String(req.query.contentType || 'all').trim();
      const contentTypeFilter =
        contentTypeFilterRaw.toLowerCase() === 'all'
          ? 'all'
          : contentTypeFilterRaw.toLowerCase() === 'untagged'
            ? 'untagged'
            : normalizeSocialPostContentTag(contentTypeFilterRaw) || 'all';
      const search = String(req.query.search || '').trim().toLowerCase();
      const sortBy = String(req.query.sortBy || 'publishedAt');
      const parsedThreshold = Number(req.query.alertThresholdPct);
      const alertThresholdPct =
        Number.isFinite(parsedThreshold) && parsedThreshold >= 10 && parsedThreshold <= 100
          ? Math.round(parsedThreshold)
          : 30;

      await syncPersistentMetaConnectionToFirestore({
        restaurantId,
        ownerUid: uid,
        idToken: token,
      }).catch(() => {});

      const [vaults, unifiedFeedback] = await Promise.all([
        loadExistingCredentialVaults({ restaurantId, ownerUid: uid, idToken: token }),
        syncAndLoadUnifiedCustomerFeedback({
          restaurantId,
          ownerUid: uid,
          idToken: token,
          runGeminiOnNew: false,
        }),
      ]);

      // Ensure existing Google reviews and unified multi-channel customer feedback (GBP, Facebook Page, Instagram)
      // are always visible in the Social Growth Intelligence unified comment/review inbox
      for (const r of vaults.reviews) {
        const src = String(r.source || '').trim().toLowerCase();
        if (!src || src.includes('google') || src.includes('gbp')) {
          socialIntelligenceRepo.upsertCommentOrReview({
            restaurantId,
            ownerUid: uid,
            socialPostId: null,
            platform: 'google_business',
            externalCommentId: String(r.sourceReviewId || `local_gbp_review_${r.id}`),
            parentCommentId: null,
            authorName: String(r.authorName || 'Google Guest'),
            message: String(r.comment || `(${r.rating || 5}-star rating)`),
            detectedLanguage: r.language === 'ta' ? 'ta' : r.language === 'bilingual' ? 'mixed' : 'en',
            commentedAt: r.reviewDate ? new Date(r.reviewDate).toISOString() : r.createdAt || new Date().toISOString(),
            replyStatus: r.replyStatus === 'published' ? 'published' : 'unreplied',
            publishedReplyText: r.replyStatus === 'published' ? String(r.replyDraft || '') : null,
            publishedReplyExternalId: r.sourceReviewId ? String(r.sourceReviewId) : null,
            repliedAt: r.publishedAt || null,
            rating: Number(r.rating) || null,
            targetType: 'review',
            sourceReviewId: Number(r.id) || null,
            rawMetadata: { locationName: r.locationName || null },
          });
        }
      }

      for (const uf of unifiedFeedback.unifiedRecords) {
        const mappedPlat: SocialPlatform | null =
          uf.sourceChannel === 'google_business'
            ? 'google_business'
            : uf.sourceChannel === 'facebook_page'
              ? 'facebook'
              : uf.sourceChannel === 'instagram'
                ? 'instagram'
                : null;
        if (!mappedPlat) continue;

        const { item: commentRec } = socialIntelligenceRepo.upsertCommentOrReview({
          restaurantId,
          ownerUid: uid,
          socialPostId: null,
          platform: mappedPlat,
          externalCommentId: uf.externalId || uf.dedupeKey,
          parentCommentId: null,
          authorName: uf.authorName,
          message: uf.comment,
          detectedLanguage:
            uf.detectedLanguage === 'ta'
              ? 'ta'
              : uf.detectedLanguage === 'bilingual'
                ? 'mixed'
                : 'en',
          commentedAt: uf.feedbackDate
            ? new Date(`${uf.feedbackDate}T10:00:00Z`).toISOString()
            : uf.createdAt,
          replyStatus: uf.unreplied ? 'unreplied' : 'published',
          publishedReplyText: uf.unreplied ? null : uf.combinedBilingualReplyDraft,
          publishedReplyExternalId: uf.unreplied ? null : `reply_${uf.externalId}`,
          repliedAt: uf.postedAt,
          rating: uf.rating,
          targetType:
            uf.feedbackKind === 'review' || uf.feedbackKind === 'recommendation'
              ? 'review'
              : 'comment',
          sourceReviewId: uf.id,
          rawMetadata: {
            operationalTopicTags: uf.operationalTopicTags,
            sentiment: uf.sentiment,
            suggestedReplyTamil: uf.suggestedReplyTamil,
            suggestedReplyEnglish: uf.suggestedReplyEnglish,
          },
        });

        socialIntelligenceRepo.upsertSentimentAnalysis({
          restaurantId,
          ownerUid: uid,
          targetType: commentRec.targetType,
          targetId: commentRec.id,
          platform: mappedPlat,
          socialPostId: null,
          contentHash: commentRec.contentHash,
          sentiment:
            uf.sentiment === 'POSITIVE'
              ? 'Positive'
              : uf.sentiment === 'NEUTRAL'
                ? 'Neutral'
                : 'Negative',
          sentimentScore:
            uf.sentiment === 'POSITIVE'
              ? 85
              : uf.sentiment === 'NEUTRAL'
                ? 10
                : uf.sentiment === 'URGENT_COMPLAINT'
                  ? -90
                  : -60,
          detectedLanguage: commentRec.detectedLanguage,
          sarcasmDetected: false,
          intents: uf.complaintFlag ? ['Customer complaints'] : ['Food quality', 'Taste'],
          mentionedProducts: uf.operationalTopicTags.includes(
            'Filter Coffee / Paanagam'
          )
            ? ['Filter Coffee', 'Paanagam']
            : [],
          requestedMenuItems: [],
          complaintCategory: uf.complaintFlag
            ? uf.operationalTopicTags[0] || 'Service Speed'
            : null,
          escalationRequired: uf.sentiment === 'URGENT_COMPLAINT',
          summary: `${uf.sentiment} (${uf.rating}★) — ${uf.operationalTopicTags.join(', ')}`,
          provider: 'gemini',
          model: uf.analyzedByModel,
          analyzedAt: uf.updatedAt,
        });
      }

      // Also surface already-published LocalBoost content items (strictly null/N/A metrics — NEVER fabricated)
      for (const item of vaults.contentItems) {
        if (String(item.approvalStatus || '').toLowerCase() !== 'published') continue;
        const rawPlat = String(item.platform || '').toLowerCase();
        const mappedPlatform: SocialPlatform | null =
          rawPlat.includes('instagram')
            ? 'instagram'
            : rawPlat.includes('facebook')
              ? 'facebook'
              : rawPlat.includes('google') || rawPlat.includes('gbp')
                ? 'google_business'
                : null;
        if (!mappedPlatform) continue;
        const extId = String(item.publishedExternalId || `localboost_content_${item.id}`);
        const { post, created } = socialIntelligenceRepo.upsertPost({
          restaurantId,
          ownerUid: uid,
          socialAccountId: null,
          campaignId: Number(item.campaignId) || null,
          contentItemId: Number(item.id) || null,
          platform: mappedPlatform,
          externalPostId: extId,
          accountName:
            mappedPlatform === 'facebook'
              ? vaults.metaVault.pageName || vaults.fbInt?.accountIdentity || 'Facebook Page'
              : mappedPlatform === 'instagram'
                ? vaults.metaVault.instagramHandle || vaults.igInt?.accountIdentity || 'Instagram'
                : vaults.gbpVault.placeName || 'Google Business Profile',
          postType:
            mappedPlatform === 'google_business'
              ? 'Google Update'
              : String(item.format || '').toLowerCase().includes('reel')
                ? 'Reel'
                : String(item.format || '').toLowerCase().includes('video')
                  ? 'Video'
                  : String(item.format || '').toLowerCase().includes('carousel')
                    ? 'Carousel'
                    : 'Image',
          caption: [item.captionTa, item.captionEn].filter(Boolean).join('\n\n') || String(item.title || ''),
          mediaUrl: item.imageUrl || null,
          thumbnailUrl: item.imageUrl || null,
          permalinkUrl: item.publishedPostUrl || null,
          publishingStatus: 'published',
          publishedAt: item.publishedAt || item.scheduledFor || item.createdAt || new Date().toISOString(),
          lastSyncedAt: new Date().toISOString(),
          menuTags: [],
          rawMetadata: { source: 'localboost_published_content', contentItemId: item.id },
        });
        if (created) {
          socialIntelligenceRepo.appendPostMetricsSnapshot({
            restaurantId,
            socialPostId: post.id,
            platform: mappedPlatform,
            likes: null,
            comments: null,
            shares: null,
            reach: null,
            impressions: null,
            views: null,
            saves: null,
            engagement: null,
            engagementRate: null,
            profileVisits: null,
            linkClicks: null,
            ctaClicks: null,
            organicReach: null,
            paidReach: null,
            organicImpressions: null,
            paidImpressions: null,
            unsupportedMetrics:
              mappedPlatform === 'google_business'
                ? ['likes', 'comments', 'shares', 'reach', 'saves', 'engagementRate', 'profileVisits']
                : [],
            missingPermissions: [],
            gbpProfilePerformance: mappedPlatform === 'google_business' ? vaults.gbpVault.profilePerformance || null : null,
            snapshotAt: new Date().toISOString(),
          });
        }
      }

      // Automatically classify any untagged posts using Gemini AI when configured (bounded & non-fatal)
      if (getGeminiAnalystModelConfig().apiKeyConfigured) {
        const preSnap = socialIntelligenceRepo.getTenantSnapshot(restaurantId, uid);
        const needsTagging = preSnap.posts.some((p) => {
          const hash = computePostContentTagHash(p.postType, p.caption);
          return !p.contentType || p.contentTagHash !== hash;
        });
        if (needsTagging) {
          try {
            await classifyPostsWithGemini({
              restaurantId,
              restaurantName: String(restaurant.name || 'Restaurant'),
              posts: preSnap.posts,
              force: false,
              maxPosts: 15,
            });
          } catch {
            // Non-fatal on passive overview load; user can run on-demand Auto-Tag Posts for explicit error details
          }
        }
      }

      const snap = socialIntelligenceRepo.getTenantSnapshot(restaurantId, uid);
      const latestMetrics = socialIntelligenceRepo.getLatestMetricsMap(restaurantId);
      const snapshots30d = socialIntelligenceRepo.getMetricsWindowForRestaurant(restaurantId, 30);
      const alertEval = computeEngagementRateAlerts({
        posts: snap.posts,
        snapshots30d,
        latestMetricsByPost: latestMetrics,
        windowDays: 30,
        thresholdPct: alertThresholdPct,
      });
      const sentimentByTarget = new Map(snap.sentiments.map((s) => [s.targetId, s]));

      const accountStatuses = buildAccountStatusSummary(
        vaults.fbInt,
        vaults.igInt,
        vaults.gbpInt,
        vaults.metaVault,
        vaults.gbpVault,
        snap.accounts
      );

      let posts = snap.posts.map((post) => {
        const m = latestMetrics.get(post.id);
        const postComments = snap.comments.filter((c) => c.socialPostId === post.id);
        const postSentiments = postComments
          .map((c) => sentimentByTarget.get(c.id))
          .filter(Boolean);
        const positiveComments = postSentiments.filter((s) => s!.sentiment === 'Positive').length;
        const negativeComments = postSentiments.filter((s) => s!.sentiment === 'Negative').length;
        return {
          ...post,
          publishedAtIst: formatIstTimestamp(post.publishedAt),
          lastSyncedAtIst: formatIstTimestamp(post.lastSyncedAt),
          latestMetrics: m?.latest || null,
          previousMetrics: m?.previous || null,
          commentCountStored: postComments.length,
          sentimentSummary: {
            analyzed: postSentiments.length,
            positive: positiveComments,
            negative: negativeComments,
          },
          engagementAlert: alertEval.byPostId.get(post.id) || null,
        };
      });

      if (platformFilter !== 'all') {
        posts = posts.filter((p) => p.platform === platformFilter);
      }
      if (postTypeFilter !== 'all') {
        posts = posts.filter((p) => p.postType === postTypeFilter);
      }
      if (contentTypeFilter === 'untagged') {
        posts = posts.filter((p) => !p.contentType);
      } else if (contentTypeFilter !== 'all') {
        posts = posts.filter(
          (p) =>
            p.contentType === contentTypeFilter ||
            (Array.isArray(p.contentTags) && p.contentTags.includes(contentTypeFilter))
        );
      }
      if (search) {
        posts = posts.filter(
          (p) =>
            p.caption.toLowerCase().includes(search) ||
            p.accountName.toLowerCase().includes(search) ||
            p.externalPostId.toLowerCase().includes(search) ||
            (p.contentType ? p.contentType.toLowerCase().includes(search) : false)
        );
      }

      posts.sort((a, b) => {
        if (sortBy === 'engagement') {
          return (b.latestMetrics?.engagement ?? -1) - (a.latestMetrics?.engagement ?? -1);
        }
        if (sortBy === 'reach') {
          return (b.latestMetrics?.reach ?? -1) - (a.latestMetrics?.reach ?? -1);
        }
        if (sortBy === 'engagementRate') {
          return (b.latestMetrics?.engagementRate ?? -1) - (a.latestMetrics?.engagementRate ?? -1);
        }
        return b.publishedAt.localeCompare(a.publishedAt);
      });

      // Aggregate KPI summary (strictly null when no platform reports that metric)
      let totalReach = 0;
      let hasReach = false;
      let totalEngagement = 0;
      let hasEngagement = false;
      let totalImpressions = 0;
      let hasImpressions = false;
      let totalSaves = 0;
      let hasSaves = false;

      for (const p of posts) {
        if (p.latestMetrics?.reach !== null && p.latestMetrics?.reach !== undefined) {
          totalReach += p.latestMetrics.reach;
          hasReach = true;
        }
        if (p.latestMetrics?.engagement !== null && p.latestMetrics?.engagement !== undefined) {
          totalEngagement += p.latestMetrics.engagement;
          hasEngagement = true;
        }
        if (p.latestMetrics?.impressions !== null && p.latestMetrics?.impressions !== undefined) {
          totalImpressions += p.latestMetrics.impressions;
          hasImpressions = true;
        }
        if (p.latestMetrics?.saves !== null && p.latestMetrics?.saves !== undefined) {
          totalSaves += p.latestMetrics.saves;
          hasSaves = true;
        }
      }

      const platformScopedAlerts =
        platformFilter !== 'all'
          ? alertEval.summary.alerts.filter((a) => a.platform === platformFilter)
          : alertEval.summary.alerts;

      const availableAlertContentTypesSet = new Set<SocialPostContentTag>();
      for (const a of platformScopedAlerts) {
        if (a.contentType) availableAlertContentTypesSet.add(a.contentType);
        for (const tag of a.contentTags || []) {
          availableAlertContentTypesSet.add(tag);
        }
      }

      const scopedAlerts =
        contentTypeFilter === 'untagged'
          ? platformScopedAlerts.filter((a) => !a.contentType)
          : contentTypeFilter !== 'all'
            ? platformScopedAlerts.filter(
                (a) =>
                  a.contentType === contentTypeFilter ||
                  (Array.isArray(a.contentTags) && a.contentTags.includes(contentTypeFilter))
              )
            : platformScopedAlerts;

      res.json({
        timezone: 'Asia/Kolkata',
        accounts: accountStatuses,
        gbpProfilePerformance: vaults.gbpVault.profilePerformance || null,
        summary: {
          totalPosts: posts.length,
          facebookPosts: snap.posts.filter((p) => p.platform === 'facebook').length,
          instagramPosts: snap.posts.filter((p) => p.platform === 'instagram').length,
          googlePosts: snap.posts.filter((p) => p.platform === 'google_business').length,
          totalCommentsAndReviews: snap.comments.length,
          unrepliedCount: snap.comments.filter((c) => c.replyStatus !== 'published').length,
          totalReach: hasReach ? totalReach : null,
          totalImpressions: hasImpressions ? totalImpressions : null,
          totalEngagement: hasEngagement ? totalEngagement : null,
          avgEngagementRatePct:
            hasReach && hasEngagement && totalReach > 0
              ? Math.round((totalEngagement / totalReach) * 10000) / 100
              : null,
          totalSaves: hasSaves ? totalSaves : null,
        },
        engagementAlerts: {
          ...alertEval.summary,
          highCount: scopedAlerts.filter((a) => a.alertType === 'high').length,
          lowCount: scopedAlerts.filter((a) => a.alertType === 'low').length,
          totalAlerts: scopedAlerts.length,
          availableContentTypes: Array.from(availableAlertContentTypesSet),
          alerts: scopedAlerts,
        },
        posts,
        syncLogs: snap.syncLogs.slice(0, 15).map((l) => ({
          ...l,
          createdAtIst: formatIstTimestamp(l.createdAt),
        })),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load Social Intelligence overview.' });
    }
  }
);

// 2. POST Sync — Multi-platform real API sync (Facebook, Instagram, Google Business Profile)
socialIntelligenceRouter.post(
  '/restaurants/:restaurantId/social-intel/sync',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const requestedPlatform = String(req.body?.platform || 'all').toLowerCase();
      const platforms: SocialPlatform[] =
        requestedPlatform === 'facebook'
          ? ['facebook']
          : requestedPlatform === 'instagram'
            ? ['instagram']
            : requestedPlatform === 'google_business'
              ? ['google_business']
              : ['facebook', 'instagram', 'google_business'];

      const vaults = await loadExistingCredentialVaults({ restaurantId, ownerUid: uid, idToken: token });
      const menuNames = vaults.menuItems.map((m) => String(m.name || '')).filter(Boolean);

      const syncResults = [];
      for (const platform of platforms) {
        const result =
          platform === 'facebook'
            ? await syncFacebookPagePostsAndComments({
                restaurantId,
                ownerUid: uid,
                metaVault: vaults.metaVault,
                menuNames,
              })
            : platform === 'instagram'
              ? await syncInstagramPostsAndComments({
                  restaurantId,
                  ownerUid: uid,
                  metaVault: vaults.metaVault,
                  menuNames,
                })
              : await syncGoogleBusinessPostsAndReviews({
                  restaurantId,
                  ownerUid: uid,
                  gbpVault: vaults.gbpVault,
                  existingReviews: vaults.reviews,
                  menuNames,
                });

        let savedAccountId: number | null = null;
        if (result.account) {
          const savedAcc = socialIntelligenceRepo.upsertAccount(result.account);
          savedAccountId = savedAcc.id;
        }

        let postsUpserted = 0;
        let snapshotsSaved = 0;
        const postIdByExternalId = new Map<string, number>();

        for (const entry of result.posts) {
          const { post } = socialIntelligenceRepo.upsertPost({
            ...entry.post,
            socialAccountId: savedAccountId,
          });
          postsUpserted += 1;
          postIdByExternalId.set(entry.post.externalPostId, post.id);

          socialIntelligenceRepo.appendPostMetricsSnapshot({
            ...entry.metrics,
            socialPostId: post.id,
          });
          snapshotsSaved += 1;
        }

        let commentsFetched = 0;
        let reviewsFetched = 0;
        for (const comm of result.comments) {
          const linkedPostId = comm.externalPostId
            ? postIdByExternalId.get(comm.externalPostId) ?? null
            : null;
          socialIntelligenceRepo.upsertCommentOrReview({
            restaurantId: comm.restaurantId,
            ownerUid: comm.ownerUid,
            socialPostId: linkedPostId,
            platform: comm.platform,
            externalCommentId: comm.externalCommentId,
            parentCommentId: comm.parentCommentId,
            authorName: comm.authorName,
            message: comm.message,
            detectedLanguage: comm.detectedLanguage,
            commentedAt: comm.commentedAt,
            replyStatus: comm.replyStatus,
            publishedReplyText: comm.publishedReplyText,
            publishedReplyExternalId: comm.publishedReplyExternalId,
            repliedAt: comm.repliedAt,
            rating: comm.rating,
            targetType: comm.targetType,
            sourceReviewId: comm.sourceReviewId,
            rawMetadata: comm.rawMetadata,
          });
          if (comm.targetType === 'review') reviewsFetched += 1;
          else commentsFetched += 1;
        }

        const log = socialIntelligenceRepo.appendSyncLog({
          restaurantId,
          ownerUid: uid,
          platform,
          status: result.status,
          postsFetched: result.posts.length,
          postsUpserted,
          commentsFetched,
          reviewsFetched,
          metricsSnapshotsSaved: snapshotsSaved,
          rateLimited: result.rateLimited,
          tokenExpired: result.tokenExpired,
          errorMessage: result.errorMessage,
          durationMs: result.durationMs,
        });

        syncResults.push({
          platform,
          status: result.status,
          postsSynced: postsUpserted,
          commentsSynced: commentsFetched,
          reviewsSynced: reviewsFetched,
          tokenExpired: result.tokenExpired,
          rateLimited: result.rateLimited,
          errorMessage: result.errorMessage,
          log,
        });
      }

      // Automatically classify newly synced or updated posts with Gemini AI classifier
      let postsAutoTagged = 0;
      if (getGeminiAnalystModelConfig().apiKeyConfigured) {
        try {
          const postSyncSnap = socialIntelligenceRepo.getTenantSnapshot(restaurantId, uid);
          const tagOut = await classifyPostsWithGemini({
            restaurantId,
            restaurantName: String(restaurant.name || 'Restaurant'),
            posts: postSyncSnap.posts,
            force: false,
            maxPosts: 20,
          });
          postsAutoTagged = tagOut.classifiedCount;
        } catch {
          // Non-fatal: sync results remain valid even if AI classifier is rate-limited
        }
      }

      res.json({
        syncedAt: new Date().toISOString(),
        syncedAtIst: formatIstTimestamp(new Date().toISOString()),
        postsAutoTagged,
        results: syncResults,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Multi-platform social sync failed.' });
    }
  }
);

// 3. GET Post Detail — Full Header, KPI Cards with Current/Previous/% Delta/Not Supported, Trend Chart, Organic vs Paid, Comments
socialIntelligenceRouter.get(
  '/restaurants/:restaurantId/social-intel/posts/:postId',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const postId = Number(req.params.postId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const post = socialIntelligenceRepo.getPostById(restaurantId, uid, postId);
      if (!post) return res.status(404).json({ error: 'Social post not found.' });

      const history = socialIntelligenceRepo.getMetricsHistoryForPost(restaurantId, post.id);
      const history7d = socialIntelligenceRepo.getMetricsHistoryForPostWindow(restaurantId, post.id, 7);
      const history30d = socialIntelligenceRepo.getMetricsHistoryForPostWindow(restaurantId, post.id, 30);
      const latest = history[history.length - 1] || null;
      const previous = history.length >= 2 ? history[history.length - 2] : null;
      const unsupported = new Set(latest?.unsupportedMetrics || []);

      const extractMetricValue = (
        snapRow: (typeof history)[number],
        key: string
      ): number | null => {
        switch (key) {
          case 'likes':
            return snapRow.likes ?? null;
          case 'comments':
            return snapRow.comments ?? null;
          case 'shares':
            return snapRow.shares ?? null;
          case 'reach':
            return snapRow.reach ?? null;
          case 'impressions':
            return snapRow.impressions ?? snapRow.views ?? null;
          case 'saves':
            return snapRow.saves ?? null;
          case 'engagement':
            return snapRow.engagement ?? null;
          case 'engagementRate':
            return snapRow.engagementRate ?? null;
          case 'profileVisits':
            return snapRow.profileVisits ?? null;
          case 'linkClicks':
            return snapRow.linkClicks ?? snapRow.ctaClicks ?? null;
          default:
            return null;
        }
      };

      const makeKpi = (
        key: string,
        label: string,
        description: string,
        currentVal: number | null | undefined,
        prevVal: number | null | undefined,
        unit: 'count' | 'pct' = 'count'
      ) => {
        const supported = !unsupported.has(key);
        const sparkline7d = supported
          ? history7d.map((h) => ({
              snapshotAt: h.snapshotAt,
              labelIst: formatIstTimestamp(h.snapshotAt),
              value: extractMetricValue(h, key),
            }))
          : [];
        const sparkline30d = supported
          ? history30d.map((h) => ({
              snapshotAt: h.snapshotAt,
              labelIst: formatIstTimestamp(h.snapshotAt),
              value: extractMetricValue(h, key),
            }))
          : [];
        const comparison = supported
          ? computePreviousPeriodComparison(currentVal, prevVal)
          : {
              deltaAbs: null,
              deltaPct: null,
              direction: 'none' as const,
              comparisonLabel: null,
            };
        return {
          key,
          label,
          description,
          value: currentVal ?? null,
          previousValue: prevVal ?? null,
          deltaAbs: comparison.deltaAbs,
          deltaPct: comparison.deltaPct,
          comparisonDirection: comparison.direction,
          comparisonLabel: comparison.comparisonLabel,
          previousSnapshotAt: previous?.snapshotAt ?? null,
          previousSnapshotIst: formatIstTimestamp(previous?.snapshotAt),
          supported,
          unit,
          windowDays: 7,
          sparkline7d,
          sparkline30d,
        };
      };

      const kpiCards = [
        makeKpi('likes', 'Likes', 'Total likes or reactions', latest?.likes, previous?.likes),
        makeKpi('comments', 'Comments', 'Total comments on post', latest?.comments, previous?.comments),
        makeKpi('shares', 'Shares', 'Total post shares', latest?.shares, previous?.shares),
        makeKpi('impressions', 'Impressions', 'Total displays or views', latest?.impressions ?? latest?.views, previous?.impressions ?? previous?.views),
        makeKpi('reach', 'Reach', 'Unique accounts reached', latest?.reach, previous?.reach),
        makeKpi('engagement', 'Engagement', 'Total engagements', latest?.engagement, previous?.engagement),
        makeKpi('engagementRate', 'Engagement Rate', 'Engagement ÷ Reach × 100', latest?.engagementRate, previous?.engagementRate, 'pct'),
        makeKpi('saves', 'Saves', 'Saved posts where supported', latest?.saves, previous?.saves),
        makeKpi('profileVisits', 'Profile Visits', 'Profile activity from post', latest?.profileVisits, previous?.profileVisits),
        makeKpi('linkClicks', 'Link / CTA Clicks', 'Outbound link or CTA clicks', latest?.linkClicks ?? latest?.ctaClicks, previous?.linkClicks ?? previous?.ctaClicks),
      ];

      const snap = socialIntelligenceRepo.getTenantSnapshot(restaurantId, uid);
      const sentimentByTarget = new Map(snap.sentiments.map((s) => [s.targetId, s]));
      const draftByTarget = new Map(snap.replyDrafts.map((d) => [d.targetId, d]));

      const postComments = snap.comments
        .filter((c) => c.socialPostId === post.id)
        .sort((a, b) => b.commentedAt.localeCompare(a.commentedAt))
        .map((c) => ({
          ...c,
          commentedAtIst: formatIstTimestamp(c.commentedAt),
          sentiment: sentimentByTarget.get(c.id) || null,
          replyDraft: draftByTarget.get(c.id) || null,
        }));

      const platformApiSource =
        post.platform === 'facebook'
          ? 'Meta Graph API v21.0 · Facebook Page Post Insights'
          : post.platform === 'instagram'
            ? 'Instagram Graph API v21.0 · Media Insights'
            : 'Google Business Profile API v4 · Local Post Insights';

      const breakdownBase = [
        { key: 'likes', label: post.platform === 'facebook' ? 'Likes / Reactions' : 'Likes', value: latest?.likes ?? null, supported: !unsupported.has('likes') },
        { key: 'comments', label: 'Comments', value: latest?.comments ?? null, supported: !unsupported.has('comments') },
        { key: 'shares', label: 'Shares', value: latest?.shares ?? null, supported: !unsupported.has('shares') },
        { key: 'saves', label: 'Saves', value: latest?.saves ?? null, supported: !unsupported.has('saves') },
        { key: 'linkClicks', label: post.platform === 'google_business' ? 'CTA Clicks' : 'Link Clicks', value: (latest?.linkClicks ?? latest?.ctaClicks) ?? null, supported: !unsupported.has('linkClicks') },
      ];
      const breakdownTotal = breakdownBase.reduce((acc, item) => acc + (typeof item.value === 'number' && item.value > 0 ? item.value : 0), 0);
      const engagementBreakdown = breakdownBase.map((item) => ({
        ...item,
        sharePct:
          breakdownTotal > 0 && typeof item.value === 'number'
            ? Math.round((item.value / breakdownTotal) * 1000) / 10
            : null,
      }));

      const parsedDetailThreshold = Number(req.query.alertThresholdPct);
      const detailThresholdPct =
        Number.isFinite(parsedDetailThreshold) && parsedDetailThreshold >= 10 && parsedDetailThreshold <= 100
          ? Math.round(parsedDetailThreshold)
          : 30;
      const allLatestMetrics = socialIntelligenceRepo.getLatestMetricsMap(restaurantId);
      const allSnapshots30d = socialIntelligenceRepo.getMetricsWindowForRestaurant(restaurantId, 30);
      const detailAlertEval = computeEngagementRateAlerts({
        posts: snap.posts,
        snapshots30d: allSnapshots30d,
        latestMetricsByPost: allLatestMetrics,
        windowDays: 30,
        thresholdPct: detailThresholdPct,
      });

      res.json({
        post: {
          ...post,
          publishedAtIst: formatIstTimestamp(post.publishedAt),
          lastSyncedAtIst: formatIstTimestamp(post.lastSyncedAt),
        },
        platformApiSource,
        engagementAlert: detailAlertEval.byPostId.get(post.id) || null,
        comparisonMeta: {
          hasPreviousPeriod: Boolean(previous),
          latestSnapshotAt: latest?.snapshotAt ?? null,
          latestSnapshotIst: formatIstTimestamp(latest?.snapshotAt),
          previousSnapshotAt: previous?.snapshotAt ?? null,
          previousSnapshotIst: formatIstTimestamp(previous?.snapshotAt),
          totalSnapshots: history.length,
          windowSnapshots30d: history30d.length,
        },
        kpiCards,
        engagementBreakdown,
        organicVsPaid:
          latest &&
          (latest.organicReach !== null ||
            latest.paidReach !== null ||
            latest.organicImpressions !== null ||
            latest.paidImpressions !== null)
            ? {
                available: true,
                organicReach: latest.organicReach,
                paidReach: latest.paidReach,
                organicImpressions: latest.organicImpressions,
                paidImpressions: latest.paidImpressions,
              }
            : {
                available: false,
                organicReach: null,
                paidReach: null,
                organicImpressions: null,
                paidImpressions: null,
              },
        gbpProfilePerformance: latest?.gbpProfilePerformance || null,
        missingPermissions: latest?.missingPermissions || [],
        trendSeries: history30d.map((h) => ({
          snapshotAt: h.snapshotAt,
          labelIst: formatIstTimestamp(h.snapshotAt),
          reach: h.reach,
          impressions: h.impressions ?? h.views,
          engagement: h.engagement,
          engagementRate: h.engagementRate,
          likes: h.likes,
          comments: h.comments,
          shares: h.shares,
          saves: h.saves,
          profileVisits: h.profileVisits,
          linkClicks: h.linkClicks ?? h.ctaClicks,
        })),
        comments: postComments,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load post detail.' });
    }
  }
);

// 3b. POST Refresh Single Post Live Metrics via Platform Graph API (appends fresh snapshot for trend comparison)
socialIntelligenceRouter.post(
  '/restaurants/:restaurantId/social-intel/posts/:postId/refresh',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const postId = Number(req.params.postId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const post = socialIntelligenceRepo.getPostById(restaurantId, uid, postId);
      if (!post) return res.status(404).json({ error: 'Social post not found.' });

      const vaults = await loadExistingCredentialVaults({ restaurantId, ownerUid: uid, idToken: token });
      const result = await fetchSingleSocialPostMetrics({
        restaurantId,
        ownerUid: uid,
        post,
        metaVault: vaults.metaVault,
        gbpVault: vaults.gbpVault,
      });

      let snapshotSaved = false;
      if (result.metrics) {
        socialIntelligenceRepo.appendPostMetricsSnapshot({
          ...result.metrics,
          socialPostId: post.id,
        });
        socialIntelligenceRepo.upsertPost({
          restaurantId: post.restaurantId,
          ownerUid: post.ownerUid,
          socialAccountId: post.socialAccountId,
          campaignId: post.campaignId,
          contentItemId: post.contentItemId,
          platform: post.platform,
          externalPostId: post.externalPostId,
          accountName: post.accountName,
          postType: post.postType,
          caption: post.caption,
          mediaUrl: post.mediaUrl,
          thumbnailUrl: post.thumbnailUrl,
          permalinkUrl: post.permalinkUrl,
          publishingStatus: post.publishingStatus,
          publishedAt: post.publishedAt,
          lastSyncedAt: new Date().toISOString(),
          menuTags: post.menuTags,
          rawMetadata: post.rawMetadata,
        });
        snapshotSaved = true;
      }

      let commentsSynced = 0;
      for (const comm of result.comments) {
        socialIntelligenceRepo.upsertCommentOrReview({
          restaurantId: comm.restaurantId,
          ownerUid: comm.ownerUid,
          socialPostId: post.id,
          platform: comm.platform,
          externalCommentId: comm.externalCommentId,
          parentCommentId: comm.parentCommentId,
          authorName: comm.authorName,
          message: comm.message,
          detectedLanguage: comm.detectedLanguage,
          commentedAt: comm.commentedAt,
          replyStatus: comm.replyStatus,
          publishedReplyText: comm.publishedReplyText,
          publishedReplyExternalId: comm.publishedReplyExternalId,
          repliedAt: comm.repliedAt,
          rating: comm.rating,
          targetType: comm.targetType,
          sourceReviewId: comm.sourceReviewId,
          rawMetadata: comm.rawMetadata,
        });
        commentsSynced += 1;
      }

      const nowIso = new Date().toISOString();
      res.json({
        refreshedAt: nowIso,
        refreshedAtIst: formatIstTimestamp(nowIso),
        status: result.status,
        snapshotSaved,
        commentsSynced,
        tokenExpired: result.tokenExpired,
        rateLimited: result.rateLimited,
        errorMessage: result.errorMessage,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to refresh post metrics.' });
    }
  }
);

// 3c. POST Auto-Classify Social Posts by Content Type via Gemini AI Classifier
socialIntelligenceRouter.post(
  '/restaurants/:restaurantId/social-intel/posts/classify-tags',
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

      const force = Boolean(req.body?.force);
      const requestedIds: number[] | null = Array.isArray(req.body?.postIds)
        ? req.body.postIds.map((id: unknown) => Number(id)).filter((n: number) => Number.isFinite(n))
        : null;

      const snap = socialIntelligenceRepo.getTenantSnapshot(restaurantId, uid);
      const targetPosts = requestedIds
        ? snap.posts.filter((p) => requestedIds.includes(p.id))
        : snap.posts;

      const out = await classifyPostsWithGemini({
        restaurantId,
        restaurantName: String(restaurant.name || 'Restaurant'),
        posts: targetPosts,
        force,
      });

      res.json(out);
    } catch (error: any) {
      const status = Number(error?.status || error?.statusCode || 0);
      if (status >= 400 && status < 600) {
        return res.status(status).json({ error: error.message || 'Gemini post tagging failed.' });
      }
      return handleAiRouteError(res, error, 'Failed to auto-tag social posts with Gemini AI.');
    }
  }
);

// 3d. POST Suggest Reply for a Social Post (or Specific Comment) via Gemini AI Analyst
socialIntelligenceRouter.post(
  '/restaurants/:restaurantId/social-intel/posts/:postId/suggest-reply',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const postId = Number(req.params.postId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const post = socialIntelligenceRepo.getPostById(restaurantId, uid, postId);
      if (!post) return res.status(404).json({ error: 'Social post not found.' });

      const rawCommentId = req.body?.commentId;
      const commentId =
        rawCommentId !== null && rawCommentId !== undefined && Number.isFinite(Number(rawCommentId))
          ? Number(rawCommentId)
          : null;

      const snap = socialIntelligenceRepo.getTenantSnapshot(restaurantId, uid);
      const latestMap = socialIntelligenceRepo.getLatestMetricsMap(restaurantId);
      const snapshots30d = socialIntelligenceRepo.getMetricsWindowForRestaurant(restaurantId, 30);
      const alertEval = computeEngagementRateAlerts({
        posts: snap.posts,
        snapshots30d,
        latestMetricsByPost: latestMap,
        windowDays: 30,
        thresholdPct: 30,
      });
      const postAlert = alertEval.byPostId.get(post.id) || null;
      const latestMetrics = latestMap.get(post.id)?.latest || null;

      const sentimentByTarget = new Map(snap.sentiments.map((s) => [s.targetId, s]));
      const postComments = snap.comments.filter((c) => c.socialPostId === post.id);
      const postSentiments = postComments
        .map((c) => sentimentByTarget.get(c.id))
        .filter((s): s is NonNullable<typeof s> => Boolean(s));

      const recentThemesSet = new Set<string>();
      for (const s of postSentiments) {
        for (const intent of s.intents || []) recentThemesSet.add(intent);
        for (const prod of s.mentionedProducts || []) recentThemesSet.add(prod);
      }

      const targetCommentRecord =
        commentId !== null
          ? postComments.find((c) => c.id === commentId) ||
            snap.comments.find((c) => c.id === commentId) ||
            null
          : null;
      const targetSentiment = targetCommentRecord
        ? sentimentByTarget.get(targetCommentRecord.id) || null
        : null;

      const result = await geminiDataAnalyst.suggestSocialPostReplies({
        restaurantName: String(restaurant.name || 'Restaurant'),
        brandVoice: String((restaurant as any).brandVoice || '').trim() || undefined,
        platform: post.platform,
        postType: post.postType,
        contentType: post.contentType || null,
        postCaption: post.caption,
        metricsSummary: latestMetrics
          ? {
              likes: latestMetrics.likes,
              comments: latestMetrics.comments,
              shares: latestMetrics.shares,
              engagementRate: latestMetrics.engagementRate,
              alertHeadline: postAlert?.headline || null,
            }
          : undefined,
        sentimentSummary: {
          totalComments: postComments.length,
          positive: postSentiments.filter((s) => s.sentiment === 'Positive').length,
          negative: postSentiments.filter((s) => s.sentiment === 'Negative').length,
          neutral: postSentiments.filter((s) => s.sentiment === 'Neutral').length,
          mixed: postSentiments.filter((s) => s.sentiment === 'Mixed').length,
          recentThemes: Array.from(recentThemesSet).slice(0, 8),
        },
        targetComment: targetCommentRecord
          ? {
              authorName: targetCommentRecord.authorName,
              message: targetCommentRecord.message,
              detectedLanguage: targetCommentRecord.detectedLanguage,
              sentiment: targetSentiment?.sentiment || null,
              intents: targetSentiment?.intents || [],
            }
          : null,
      });

      res.json({
        postId: post.id,
        commentId: targetCommentRecord?.id ?? null,
        restaurantName: String(restaurant.name || 'Restaurant'),
        detectedLanguage: result.detectedLanguage,
        engagementGoal: result.engagementGoal,
        escalationWarning: result.escalationWarning,
        suggestions: result.suggestions,
        execution: {
          model: result.execution.model,
          fallbackUsed: result.execution.fallbackUsed,
          durationMs: result.execution.durationMs,
        },
      });
    } catch (error: any) {
      const status = Number(error?.status || error?.statusCode || 0);
      if (status >= 400 && status < 600) {
        return res.status(status).json({ error: error.message || 'Gemini reply suggestion failed.' });
      }
      return handleAiRouteError(res, error, 'Failed to generate Gemini reply suggestions.');
    }
  }
);

// 4. GET Sentiment Intelligence Dashboard (with interactive filters by Platform, Date, Campaign, Product, Sentiment)
socialIntelligenceRouter.get(
  '/restaurants/:restaurantId/social-intel/sentiment',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const platformFilter = String(req.query.platform || 'all');
      const sentimentFilter = String(req.query.sentiment || 'all');
      const productFilter = String(req.query.product || 'all').toLowerCase();
      const campaignFilter = req.query.campaignId ? Number(req.query.campaignId) : null;

      const snap = socialIntelligenceRepo.getTenantSnapshot(restaurantId, uid);
      const latestMetrics = socialIntelligenceRepo.getLatestMetricsMap(restaurantId);
      const postById = new Map(snap.posts.map((p) => [p.id, p]));
      const sentimentByTarget = new Map(snap.sentiments.map((s) => [s.targetId, s]));
      const draftByTarget = new Map(snap.replyDrafts.map((d) => [d.targetId, d]));

      const analytics = computeDeterministicSocialAnalytics({
        posts: snap.posts,
        latestMetricsByPostId: latestMetrics,
        comments: snap.comments,
        sentiments: snap.sentiments,
      });

      // Breakdowns by Platform, Date (IST), Product, Sentiment Category
      const byPlatformMap = new Map<string, { platform: string; Positive: number; Negative: number; Neutral: number; Mixed: number }>();
      const byDateMap = new Map<string, { date: string; Positive: number; Negative: number; Neutral: number; Mixed: number }>();

      for (const c of snap.comments) {
        const s = sentimentByTarget.get(c.id);
        if (!s) continue;
        const pb = byPlatformMap.get(c.platform) || { platform: c.platform, Positive: 0, Negative: 0, Neutral: 0, Mixed: 0 };
        pb[s.sentiment] += 1;
        byPlatformMap.set(c.platform, pb);

        const dateIst = extractIstDayAndHour(c.commentedAt).dateIst || c.commentedAt.slice(0, 10);
        const db = byDateMap.get(dateIst) || { date: dateIst, Positive: 0, Negative: 0, Neutral: 0, Mixed: 0 };
        db[s.sentiment] += 1;
        byDateMap.set(dateIst, db);
      }

      let items = snap.comments.map((c) => {
        const linkedPost = c.socialPostId ? postById.get(c.socialPostId) || null : null;
        return {
          ...c,
          commentedAtIst: formatIstTimestamp(c.commentedAt),
          postCaptionExcerpt: linkedPost ? linkedPost.caption.slice(0, 100) : null,
          postCampaignId: linkedPost?.campaignId ?? null,
          sentiment: sentimentByTarget.get(c.id) || null,
          replyDraft: draftByTarget.get(c.id) || null,
        };
      });

      if (platformFilter !== 'all') {
        items = items.filter((i) => i.platform === platformFilter);
      }
      if (sentimentFilter !== 'all') {
        items = items.filter((i) => i.sentiment?.sentiment === sentimentFilter);
      }
      if (productFilter !== 'all') {
        items = items.filter((i) =>
          i.sentiment?.mentionedProducts.some((p) => p.toLowerCase() === productFilter)
        );
      }
      if (campaignFilter) {
        items = items.filter((i) => i.postCampaignId === campaignFilter);
      }

      items.sort((a, b) => b.commentedAt.localeCompare(a.commentedAt));

      res.json({
        summary: {
          ...analytics.sentimentSummary,
          totalCommentsAndReviews: snap.comments.length,
          unanalyzedCount: snap.comments.filter((c) => !sentimentByTarget.has(c.id)).length,
          escalationsCount: snap.sentiments.filter((s) => s.escalationRequired).length,
          sarcasmDetectedCount: snap.sentiments.filter((s) => s.sarcasmDetected).length,
        },
        charts: {
          byPlatform: Array.from(byPlatformMap.values()),
          byDate: Array.from(byDateMap.values()).sort((a, b) => a.date.localeCompare(b.date)).slice(-30),
          bySentiment: [
            { category: 'Positive', count: analytics.sentimentSummary.counts.Positive, pct: analytics.sentimentSummary.percentages.positivePct },
            { category: 'Negative', count: analytics.sentimentSummary.counts.Negative, pct: analytics.sentimentSummary.percentages.negativePct },
            { category: 'Neutral', count: analytics.sentimentSummary.counts.Neutral, pct: analytics.sentimentSummary.percentages.neutralPct },
            { category: 'Mixed', count: analytics.sentimentSummary.counts.Mixed, pct: analytics.sentimentSummary.percentages.mixedPct },
          ],
          byProduct: analytics.sentimentSummary.mostAppreciatedProducts,
        },
        items,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load Sentiment Intelligence dashboard.' });
    }
  }
);

// 5. POST Sentiment Analyze — Contextual EN/TA/Tanglish & 14-Intent analysis via Central AI Provider
socialIntelligenceRouter.post(
  '/restaurants/:restaurantId/social-intel/sentiment/analyze',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const forceReanalyze = Boolean(req.body?.forceReanalyze);
      const targetIds: number[] | null = Array.isArray(req.body?.targetIds)
        ? req.body.targetIds.map((x: any) => Number(x)).filter(Number.isFinite)
        : null;

      const snap = socialIntelligenceRepo.getTenantSnapshot(restaurantId, uid);
      const analyzedSet = new Set(snap.sentiments.map((s) => s.targetId));
      const menuItems = await queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'menuItems',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      ).catch(() => []);
      const menuNames = menuItems.map((m) => String(m.name || '')).filter(Boolean);

      const candidates = snap.comments
        .filter((c) => {
          if (targetIds && targetIds.length > 0) return targetIds.includes(c.id);
          return forceReanalyze || !analyzedSet.has(c.id);
        })
        .slice(0, 40);

      if (candidates.length === 0) {
        return res.json({ analyzedCount: 0, message: 'All stored comments and reviews are already analyzed.' });
      }

      const analyzed = await analyzeSocialItemsWithCentralAi({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        restaurantName: restaurant.name,
        menuNames,
        items: candidates,
        findCachedByHash: (hash) =>
          forceReanalyze ? null : socialIntelligenceRepo.findCachedSentimentByHash(restaurantId, hash),
      });

      const saved = analyzed.map((rec) => {
        const s = socialIntelligenceRepo.upsertSentimentAnalysis(rec);
        socialIntelligenceRepo.updateCommentReplyState(restaurantId, rec.targetId, {
          detectedLanguage: rec.detectedLanguage,
        });
        return s;
      });

      res.json({
        analyzedCount: saved.length,
        results: saved,
      });
    } catch (error: any) {
      return handleAiRouteError(res, error, 'Social sentiment analysis failed.');
    }
  }
);

// 6. POST Generate 3-Tone AI Reply Draft (Draft -> Preview -> Edit -> Owner Approval -> Publish -> Verify)
socialIntelligenceRouter.post(
  '/restaurants/:restaurantId/social-intel/comments/:commentId/reply-draft',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const commentId = Number(req.params.commentId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const comment = socialIntelligenceRepo.getCommentById(restaurantId, uid, commentId);
      if (!comment) return res.status(404).json({ error: 'Comment or review not found.' });

      const snap = socialIntelligenceRepo.getTenantSnapshot(restaurantId, uid);
      const sentimentRec = snap.sentiments.find((s) => s.targetId === comment.id) || null;

      const generated = await generateMultilingualReplyDrafts({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        restaurantName: restaurant.name,
        brandVoice: restaurant.brandVoice || 'Warm South Indian hospitality',
        item: comment,
        sentimentRecord: sentimentRec,
      });

      const savedDraft = socialIntelligenceRepo.upsertReplyDraft(generated);
      socialIntelligenceRepo.updateCommentReplyState(restaurantId, comment.id, {
        replyStatus: 'draft',
      });

      res.json({ draft: savedDraft });
    } catch (error: any) {
      return handleAiRouteError(res, error, 'Failed to generate AI reply drafts.');
    }
  }
);

// 7. PUT Edit / Preview AI Reply Draft (Editing ALWAYS invalidates prior owner approval!)
socialIntelligenceRouter.put(
  '/restaurants/:restaurantId/social-intel/comments/:commentId/reply-draft',
  requireAuth,
  requireRole(['owner', 'manager', 'operator']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const commentId = Number(req.params.commentId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const comment = socialIntelligenceRepo.getCommentById(restaurantId, uid, commentId);
      if (!comment) return res.status(404).json({ error: 'Comment or review not found.' });

      const existingDraft = socialIntelligenceRepo.getReplyDraftForTarget(restaurantId, comment.id);
      if (!existingDraft) {
        return res.status(404).json({ error: 'Generate an AI reply draft before editing.' });
      }

      const nextText = typeof req.body?.activeDraftText === 'string' ? req.body.activeDraftText.trim() : existingDraft.activeDraftText;
      const nextTone: ReplyTone =
        req.body?.selectedTone === 'Friendly' ||
        req.body?.selectedTone === 'Professional' ||
        req.body?.selectedTone === 'Warm and personal'
          ? req.body.selectedTone
          : existingDraft.selectedTone;
      const markPreviewed = Boolean(req.body?.previewed);
      const textChanged = nextText !== existingDraft.activeDraftText;

      const updated = socialIntelligenceRepo.updateReplyDraft(
        restaurantId,
        existingDraft.id,
        {
          selectedTone: nextTone,
          activeDraftText: nextText,
          status: textChanged ? 'draft' : markPreviewed ? 'previewed' : existingDraft.status,
        },
        textChanged
      );

      if (textChanged) {
        socialIntelligenceRepo.updateCommentReplyState(restaurantId, comment.id, {
          replyStatus: 'draft',
        });
        socialIntelligenceRepo.appendReplyPublicationLog({
          restaurantId,
          ownerUid: uid,
          draftId: existingDraft.id,
          targetType: comment.targetType,
          targetId: comment.id,
          platform: comment.platform,
          action: 'edited',
          publishedText: nextText,
          externalReplyId: null,
          httpStatus: null,
          verified: false,
          retryCount: 0,
          errorMessage: null,
          actorUid: uid,
          actorEmail: req.user!.email || null,
        });
      }

      res.json({ draft: updated });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to save reply draft edits.' });
    }
  }
);

// 8. POST Owner Approval for Reply Draft (Mandatory Gate Before Publish)
socialIntelligenceRouter.post(
  '/restaurants/:restaurantId/social-intel/comments/:commentId/reply-approve',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const commentId = Number(req.params.commentId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const email = req.user!.email || null;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const comment = socialIntelligenceRepo.getCommentById(restaurantId, uid, commentId);
      if (!comment) return res.status(404).json({ error: 'Comment or review not found.' });

      const draft = socialIntelligenceRepo.getReplyDraftForTarget(restaurantId, comment.id);
      if (!draft || !draft.activeDraftText.trim()) {
        return res.status(409).json({ error: 'A non-empty reply draft is required before owner approval.' });
      }

      const nowIso = new Date().toISOString();
      const updated = socialIntelligenceRepo.updateReplyDraft(restaurantId, draft.id, {
        status: 'approved',
        approvedVersion: draft.version,
        approvedByUid: uid,
        approvedByEmail: email,
        approvedAt: nowIso,
      });

      socialIntelligenceRepo.updateCommentReplyState(restaurantId, comment.id, {
        replyStatus: 'approved',
      });

      const log = socialIntelligenceRepo.appendReplyPublicationLog({
        restaurantId,
        ownerUid: uid,
        draftId: draft.id,
        targetType: comment.targetType,
        targetId: comment.id,
        platform: comment.platform,
        action: 'approved',
        publishedText: draft.activeDraftText,
        externalReplyId: null,
        httpStatus: null,
        verified: false,
        retryCount: 0,
        errorMessage: null,
        actorUid: uid,
        actorEmail: email,
      });

      res.json({ draft: updated, log });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to approve reply draft.' });
    }
  }
);

// 9. POST Publish Owner-Approved Reply (Prevents Duplicate Replies, Publishes via Platform API, Verifies & Logs)
socialIntelligenceRouter.post(
  '/restaurants/:restaurantId/social-intel/comments/:commentId/reply-publish',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const commentId = Number(req.params.commentId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const email = req.user!.email || null;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const comment = socialIntelligenceRepo.getCommentById(restaurantId, uid, commentId);
      if (!comment) return res.status(404).json({ error: 'Comment or review not found.' });

      // Duplicate reply prevention
      if (comment.replyStatus === 'published' && comment.publishedReplyText) {
        const dupLog = socialIntelligenceRepo.appendReplyPublicationLog({
          restaurantId,
          ownerUid: uid,
          draftId: null,
          targetType: comment.targetType,
          targetId: comment.id,
          platform: comment.platform,
          action: 'duplicate_blocked',
          publishedText: comment.publishedReplyText,
          externalReplyId: comment.publishedReplyExternalId,
          httpStatus: 409,
          verified: true,
          retryCount: 0,
          errorMessage: 'Duplicate reply blocked — a verified reply has already been published for this item.',
          actorUid: uid,
          actorEmail: email,
        });
        return res.status(409).json({
          error: 'A verified reply has already been published for this comment/review. Duplicate publishing is blocked.',
          duplicateBlocked: true,
          log: dupLog,
        });
      }

      const draft = socialIntelligenceRepo.getReplyDraftForTarget(restaurantId, comment.id);
      if (
        !draft ||
        draft.status !== 'approved' ||
        Number(draft.approvedVersion) !== Number(draft.version)
      ) {
        return res.status(409).json({
          error: 'Explicit owner approval on the exact current draft version is required before publishing.',
        });
      }

      const vaults = await loadExistingCredentialVaults({ restaurantId, ownerUid: uid, idToken: token });
      const pubRes = await publishPlatformReply({
        platform: comment.platform,
        externalTargetId: comment.externalCommentId,
        replyText: draft.activeDraftText,
        metaVault: vaults.metaVault,
        gbpVault: vaults.gbpVault,
      });

      const nowIso = new Date().toISOString();
      if (!pubRes.published) {
        socialIntelligenceRepo.updateReplyDraft(restaurantId, draft.id, {
          status: 'publish_failed',
        });
        socialIntelligenceRepo.updateCommentReplyState(restaurantId, comment.id, {
          replyStatus: 'publish_failed',
        });
        const failLog = socialIntelligenceRepo.appendReplyPublicationLog({
          restaurantId,
          ownerUid: uid,
          draftId: draft.id,
          targetType: comment.targetType,
          targetId: comment.id,
          platform: comment.platform,
          action: 'publish_failed',
          publishedText: draft.activeDraftText,
          externalReplyId: null,
          httpStatus: pubRes.httpStatus,
          verified: false,
          retryCount: pubRes.retryCount,
          errorMessage: pubRes.errorMessage,
          actorUid: uid,
          actorEmail: email,
        });
        return res.status(pubRes.httpStatus === 409 ? 409 : 502).json({
          error: pubRes.errorMessage || 'Platform API rejected reply publication.',
          log: failLog,
        });
      }

      const updatedDraft = socialIntelligenceRepo.updateReplyDraft(restaurantId, draft.id, {
        status: 'published',
      });
      const updatedComment = socialIntelligenceRepo.updateCommentReplyState(restaurantId, comment.id, {
        replyStatus: 'published',
        publishedReplyText: draft.activeDraftText,
        publishedReplyExternalId: pubRes.externalReplyId,
        repliedAt: nowIso,
      });

      // Mirror reply status back to Firestore review if linked
      if (comment.sourceReviewId) {
        await patchDoc(
          `restaurants/${restaurantId}/reviews/${comment.sourceReviewId}`,
          {
            replyDraft: draft.activeDraftText,
            replyStatus: 'published',
            workflowStatus: 'replied',
            publishedAt: nowIso,
            updatedAt: nowIso,
          },
          token
        ).catch(() => {});
      }

      const pubLog = socialIntelligenceRepo.appendReplyPublicationLog({
        restaurantId,
        ownerUid: uid,
        draftId: draft.id,
        targetType: comment.targetType,
        targetId: comment.id,
        platform: comment.platform,
        action: pubRes.verified ? 'verified' : 'published',
        publishedText: draft.activeDraftText,
        externalReplyId: pubRes.externalReplyId,
        httpStatus: pubRes.httpStatus,
        verified: pubRes.verified,
        retryCount: pubRes.retryCount,
        errorMessage: null,
        actorUid: uid,
        actorEmail: email,
      });

      res.json({
        published: true,
        verified: pubRes.verified,
        draft: updatedDraft,
        comment: updatedComment,
        log: pubLog,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Reply publication failed.' });
    }
  }
);

// 10. GET & POST Social Growth Intelligence (Measured Facts vs AI Predictions)
socialIntelligenceRouter.get(
  '/restaurants/:restaurantId/social-intel/growth',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const snap = socialIntelligenceRepo.getTenantSnapshot(restaurantId, uid);
      const latestMetrics = socialIntelligenceRepo.getLatestMetricsMap(restaurantId);
      const analytics = computeDeterministicSocialAnalytics({
        posts: snap.posts,
        latestMetricsByPostId: latestMetrics,
        comments: snap.comments,
        sentiments: snap.sentiments,
      });

      res.json({
        analytics: {
          postsCount: analytics.postsCount,
          commentsCount: analytics.commentsCount,
          analyzedCount: analytics.analyzedCount,
          bestPosts: analytics.bestPosts.map((b) => ({
            id: b.post.id,
            platform: b.post.platform,
            postType: b.post.postType,
            caption: b.post.caption.slice(0, 140),
            publishedAtIst: formatIstTimestamp(b.post.publishedAt),
            reach: b.latest?.reach ?? null,
            engagement: b.latest?.engagement ?? null,
            engagementRate: b.engagementRate,
          })),
          lowestPosts: analytics.lowestPosts.map((b) => ({
            id: b.post.id,
            platform: b.post.platform,
            postType: b.post.postType,
            caption: b.post.caption.slice(0, 140),
            publishedAtIst: formatIstTimestamp(b.post.publishedAt),
            reach: b.latest?.reach ?? null,
            engagement: b.latest?.engagement ?? null,
            engagementRate: b.engagementRate,
          })),
          timing: analytics.timing,
          formatPerformance: analytics.formatPerformance,
          sentimentSummary: analytics.sentimentSummary,
        },
        insights: snap.growthInsights.map((g) => ({
          ...g,
          createdAtIst: formatIstTimestamp(g.createdAt),
        })),
        campaignPerformanceLearnings: snap.campaignPerformance.slice(0, 10),
        publicationLogs: snap.replyPublicationLogs.slice(0, 20),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load Social Growth Intelligence.' });
    }
  }
);

socialIntelligenceRouter.post(
  '/restaurants/:restaurantId/social-intel/growth/analyze',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const snap = socialIntelligenceRepo.getTenantSnapshot(restaurantId, uid);
      const latestMetrics = socialIntelligenceRepo.getLatestMetricsMap(restaurantId);
      const competitors = await queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'competitors',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      ).catch(() => []);

      const result = await generateSocialGrowthInsights({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        restaurantName: restaurant.name,
        posts: snap.posts,
        latestMetricsByPostId: latestMetrics,
        comments: snap.comments,
        sentiments: snap.sentiments,
        competitors,
        pastCampaignPerformance: snap.campaignPerformance,
      });

      const saved = socialIntelligenceRepo.saveGrowthInsights(restaurantId, uid, result.insights, true);
      res.json({
        executiveSummary: result.executiveSummary,
        provider: result.provider,
        model: result.model,
        insights: saved,
      });
    } catch (error: any) {
      return handleAiRouteError(res, error, 'Social Growth Intelligence analysis failed.');
    }
  }
);

// 11. POST Create Editable Campaign Draft from Insight (NEVER auto-launches / NEVER auto-publishes)
socialIntelligenceRouter.post(
  '/restaurants/:restaurantId/social-intel/campaigns/from-insight',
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

      const insightId = Number(req.body?.insightId);
      const insight = socialIntelligenceRepo.getGrowthInsightById(restaurantId, uid, insightId);
      if (!insight) return res.status(404).json({ error: 'Growth insight not found.' });

      const snap = socialIntelligenceRepo.getTenantSnapshot(restaurantId, uid);
      const latestMetrics = socialIntelligenceRepo.getLatestMetricsMap(restaurantId);
      const analytics = computeDeterministicSocialAnalytics({
        posts: snap.posts,
        latestMetricsByPostId: latestMetrics,
        comments: snap.comments,
        sentiments: snap.sentiments,
      });

      const menuItems = await queryCollection<Record<string, any>>(
        `restaurants/${restaurantId}`,
        'menuItems',
        [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
        token
      ).catch(() => []);
      const menuNames = menuItems.map((m) => String(m.name || '')).filter(Boolean);

      const generated = await generateCampaignDraftFromInsight({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        restaurantName: restaurant.name,
        brandVoice: restaurant.brandVoice || 'Warm South Indian hospitality',
        targetCustomers: restaurant.targetCustomers || 'Local families & food lovers',
        insight,
        menuNames,
        bestDays: analytics.timing.bestDays.map((d) => d.day),
        bestTimeIst: analytics.timing.bestHours[0]?.labelIst || '6:00 PM IST',
        pastCampaignLearnings: snap.campaignPerformance,
      });

      // Also create a linked PLANNED campaign record in Firestore `campaigns` (never auto-active/published!)
      const todayIso = new Date().toISOString().slice(0, 10);
      const campId = nextNumericId();
      let createdCampaignId: number | null = null;
      try {
        await setDoc(
          `restaurants/${restaurantId}/campaigns/${campId}`,
          {
            id: campId,
            restaurantId,
            ownerUid: uid,
            title: generated.title.slice(0, 200),
            objective: generated.objective.slice(0, 500),
            menuItem: generated.productOrService.slice(0, 200),
            offerDetails: `${generated.campaignType} · ${generated.durationDays}d · ${generated.contentFormat}`.slice(0, 500),
            targetAudience: generated.targetAudience.slice(0, 300),
            language: 'bilingual',
            tone: restaurant.brandVoice?.slice(0, 80) || 'Warm & Authentic',
            platform: generated.platform.slice(0, 60),
            campaignDate: todayIso,
            status: 'planned',
            createdAt: new Date().toISOString(),
          },
          token
        );
        createdCampaignId = campId;
      } catch {
        createdCampaignId = null;
      }

      const savedCampaignInsight = socialIntelligenceRepo.createCampaignInsight({
        ...generated,
        campaignId: createdCampaignId,
        contentItemId: null,
      });

      socialIntelligenceRepo.updateGrowthInsightStatus(restaurantId, insight.id, 'converted_to_campaign');

      res.status(201).json({
        campaignInsight: savedCampaignInsight,
        linkedCampaignId: createdCampaignId,
        autoLaunched: false,
      });
    } catch (error: any) {
      return handleAiRouteError(res, error, 'Failed to create campaign draft from insight.');
    }
  }
);

// 12. GET & PUT Campaign Insights (Campaign Planner integration)
socialIntelligenceRouter.get(
  '/restaurants/:restaurantId/social-intel/campaigns',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const snap = socialIntelligenceRepo.getTenantSnapshot(restaurantId, uid);
      res.json({
        campaignSuggestions: snap.growthInsights.filter((g) => g.status === 'open'),
        campaignDrafts: snap.campaignInsights,
        campaignPerformance: snap.campaignPerformance,
        availablePosts: snap.posts.map((p) => ({
          id: p.id,
          platform: p.platform,
          postType: p.postType,
          caption: p.caption.slice(0, 120),
          publishedAtIst: formatIstTimestamp(p.publishedAt),
          campaignId: p.campaignId,
        })),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load Campaign Planner intelligence.' });
    }
  }
);

socialIntelligenceRouter.put(
  '/restaurants/:restaurantId/social-intel/campaigns/:campaignInsightId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const campaignInsightId = Number(req.params.campaignInsightId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const existing = socialIntelligenceRepo.getCampaignInsightById(restaurantId, uid, campaignInsightId);
      if (!existing) return res.status(404).json({ error: 'Campaign draft not found.' });

      const body = req.body || {};
      const updated = socialIntelligenceRepo.updateCampaignInsight(restaurantId, campaignInsightId, {
        title: typeof body.title === 'string' ? body.title.trim().slice(0, 200) : existing.title,
        objective: typeof body.objective === 'string' ? body.objective.trim().slice(0, 500) : existing.objective,
        targetAudience: typeof body.targetAudience === 'string' ? body.targetAudience.trim().slice(0, 300) : existing.targetAudience,
        productOrService: typeof body.productOrService === 'string' ? body.productOrService.trim().slice(0, 200) : existing.productOrService,
        platform: typeof body.platform === 'string' ? body.platform.trim().slice(0, 60) : existing.platform,
        campaignType: body.campaignType || existing.campaignType,
        durationDays: body.durationDays !== undefined ? Math.max(1, Number(body.durationDays) || existing.durationDays) : existing.durationDays,
        contentFormat: typeof body.contentFormat === 'string' ? body.contentFormat.trim().slice(0, 60) : existing.contentFormat,
        tamilFirstCaption: typeof body.tamilFirstCaption === 'string' ? body.tamilFirstCaption : existing.tamilFirstCaption,
        englishCaption: typeof body.englishCaption === 'string' ? body.englishCaption : existing.englishCaption,
        imageBrief: typeof body.imageBrief === 'string' ? body.imageBrief : existing.imageBrief,
        cta: typeof body.cta === 'string' ? body.cta : existing.cta,
        budgetSuggestion: typeof body.budgetSuggestion === 'string' ? body.budgetSuggestion : existing.budgetSuggestion,
        recommendedSchedule: body.recommendedSchedule || existing.recommendedSchedule,
        kpiTargets: body.kpiTargets || existing.kpiTargets,
        approvalStatus: ['draft', 'scheduled', 'approved', 'published', 'completed'].includes(body.approvalStatus)
          ? body.approvalStatus
          : existing.approvalStatus,
      });

      if (existing.campaignId && updated) {
        await patchDoc(
          `restaurants/${restaurantId}/campaigns/${existing.campaignId}`,
          {
            title: updated.title,
            objective: updated.objective,
            menuItem: updated.productOrService,
            targetAudience: updated.targetAudience,
            platform: updated.platform,
            status:
              updated.approvalStatus === 'published'
                ? 'active'
                : updated.approvalStatus === 'completed'
                  ? 'completed'
                  : 'planned',
          },
          token
        ).catch(() => {});
      }

      res.json({ campaignInsight: updated });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update campaign draft.' });
    }
  }
);

// 13. POST Evaluate Post-Campaign Performance & Feed Learnings Back Into Growth Intelligence
socialIntelligenceRouter.post(
  '/restaurants/:restaurantId/social-intel/campaigns/:campaignInsightId/evaluate',
  requireAuth,
  requireRole(['owner', 'manager']),
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const campaignInsightId = Number(req.params.campaignInsightId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const campInsight = socialIntelligenceRepo.getCampaignInsightById(restaurantId, uid, campaignInsightId);
      if (!campInsight) return res.status(404).json({ error: 'Campaign insight draft not found.' });

      const linkedPostIds: number[] = Array.isArray(req.body?.socialPostIds)
        ? req.body.socialPostIds.map((x: any) => Number(x)).filter(Number.isFinite)
        : [];

      const snap = socialIntelligenceRepo.getTenantSnapshot(restaurantId, uid);
      const latestMetrics = socialIntelligenceRepo.getLatestMetricsMap(restaurantId);
      const sentimentByTarget = new Map(snap.sentiments.map((s) => [s.targetId, s]));

      const linkedPosts = snap.posts.filter((p) =>
        linkedPostIds.length > 0
          ? linkedPostIds.includes(p.id)
          : campInsight.campaignId !== null && p.campaignId === campInsight.campaignId
      );
      const postIdSet = new Set(linkedPosts.map((p) => p.id));
      const linkedComments = snap.comments.filter((c) => c.socialPostId !== null && postIdSet.has(c.socialPostId));

      const evaluated = await evaluateCampaignPerformanceLoop({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        restaurantName: restaurant.name,
        campaignInsight: campInsight,
        linkedPosts,
        latestMetricsByPostId: latestMetrics,
        linkedComments,
        sentimentsByTargetId: sentimentByTarget,
      });

      const savedPerf = socialIntelligenceRepo.saveCampaignPerformance(evaluated.performance);
      const [savedLearning] = socialIntelligenceRepo.saveGrowthInsights(
        restaurantId,
        uid,
        [evaluated.growthLearningInsight],
        false
      );

      res.json({
        performance: savedPerf,
        growthLearningInsight: savedLearning,
      });
    } catch (error: any) {
      return handleAiRouteError(res, error, 'Post-campaign performance evaluation failed.');
    }
  }
);


/** Owner-only organic account metrics; does not synchronize posts or mutate provider credentials. */
socialIntelligenceRouter.get(
  '/restaurants/:restaurantId/social-intel/account-insights',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const { from, to } = req.query;
    if (typeof from !== 'string' || typeof to !== 'string') {
      return res.status(400).json({ error: 'Specify from and to as YYYY-MM-DD.' });
    }
    try { resolveOrganicInsightsRange(from, to); }
    catch { return res.status(400).json({ error: 'Invalid reporting period; select at most 90 days ending no later than today.' }); }
    try {
      const restaurantId = Number(req.params.restaurantId);
      const uid = req.user?.uid;
      const token = req.idToken;
      if (!uid || !token || !req.organisationId) return res.status(403).json({ error: 'Owner context required.' });
      if (!await verifyRestaurantTenant(restaurantId, req.organisationId, token)) return res.status(404).json({ error: 'Restaurant not found.' });
      const parent = 'restaurants/' + restaurantId;
      const [metaDoc, fbDoc, igDoc, integrations] = await Promise.all([
        getDoc<Record<string, any>>(parent + '/credentials/meta', token),
        getDoc<Record<string, any>>(parent + '/credentials/facebook', token),
        getDoc<Record<string, any>>(parent + '/credentials/instagram', token),
        queryCollection<Record<string, any>>(parent, 'integrations', [{ field:'ownerUid', op:'EQUAL', value:uid }], token),
      ]);
      const owned = (doc: Record<string, any> | null | undefined) =>
        doc?.ownerUid === uid ? safeDecryptRecord(doc) : {};
      const meta = owned(metaDoc), fb = owned(fbDoc), ig = owned(igDoc);
      const fbInt = integrations.find(row => row.provider === 'facebook' && row.ownerUid === uid);
      const igInt = integrations.find(row => row.provider === 'instagram' && row.ownerUid === uid);
      const choose = (...values: unknown[]): string | null => {
        for (const value of values) if (typeof value === 'string' && value.trim()) return value.trim();
        return null;
      };
      const fbId = choose(meta.pageId, fb.pageId, fbInt?.metadata?.facebookPageId);
      const igId = choose(meta.instagramBusinessId, ig.instagramBusinessId, igInt?.metadata?.instagramBusinessId);
      const social = await fetchMetaOrganicInsights({
        facebook: { id:fbId, token:choose(fb.pageAccessToken, meta.pageAccessToken, fb.accessToken, meta.accessToken) },
        instagram: { id:igId, token:choose(ig.accessToken, meta.accessToken) },
        from, to,
        version: process.env.META_GRAPH_API_VERSION,
        appSecret: process.env.META_APP_SECRET,
      });
      return res.json({ range:{fromDate:from,toDate:to}, social });
    } catch {
      return res.status(503).json({ error: 'Organic account insights unavailable. Verify tenant credentials and provider configuration.' });
    }
  }
);
