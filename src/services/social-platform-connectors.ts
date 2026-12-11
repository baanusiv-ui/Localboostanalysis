import {
  computeEngagementRate,
  detectLanguageHeuristic,
  type SocialAccountRecord,
  type SocialCommentRecord,
  type SocialPlatform,
  type SocialPostMetricSnapshot,
  type SocialPostRecord,
  type SocialPostType,
} from './social-intelligence-types.ts';
import { validateDistinctMetaIdentities } from './meta-identity-guard.ts';

export type FetchFn = typeof fetch;

export interface MetaVaultBundle {
  accessToken: string | null;
  expiresAt: string | null;
  metaId?: string | null;
  pageId?: string | null;
  pageName?: string | null;
  pageAccessToken?: string | null;
  instagramBusinessId?: string | null;
  instagramHandle?: string | null;
}

export interface GbpVaultBundle {
  accessToken: string | null;
  expiresAt: string | null;
  email?: string | null;
  selectedLocationName?: string | null;
  googleAccountName?: string | null;
  placeName?: string | null;
  profilePerformance?: {
    calls: number | null;
    websiteClicks: number | null;
    directionRequests: number | null;
    searchImpressions: number | null;
    mapsImpressions: number | null;
    totalProfileViews: number | null;
  } | null;
}

export interface PlatformSyncResult {
  platform: SocialPlatform;
  status: 'success' | 'partial' | 'token_expired' | 'rate_limited' | 'error';
  account: Omit<SocialAccountRecord, 'id' | 'updatedAt'> | null;
  posts: Array<{
    post: Omit<SocialPostRecord, 'id' | 'updatedAt' | 'socialAccountId'>;
    metrics: Omit<SocialPostMetricSnapshot, 'id' | 'socialPostId'>;
  }>;
  comments: Array<
    Omit<SocialCommentRecord, 'id' | 'contentHash' | 'updatedAt' | 'socialPostId'> & {
      externalPostId: string | null;
    }
  >;
  rateLimited: boolean;
  tokenExpired: boolean;
  errorMessage: string | null;
  durationMs: number;
}

export interface ReplyPublishResult {
  published: boolean;
  verified: boolean;
  externalReplyId: string | null;
  httpStatus: number | null;
  errorMessage: string | null;
  retryCount: number;
}

function isTokenExpiredIso(expiresAt: string | null | undefined): boolean {
  if (!expiresAt) return false;
  const ts = Date.parse(expiresAt);
  if (Number.isNaN(ts)) return false;
  return ts <= Date.now();
}

function safeIntOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function matchMenuTags(text: string, menuNames: string[]): string[] {
  const lower = String(text || '').toLowerCase();
  if (!lower || menuNames.length === 0) return [];
  const matches: string[] = [];
  for (const name of menuNames) {
    const clean = name.trim();
    if (clean.length >= 3 && lower.includes(clean.toLowerCase())) {
      matches.push(clean);
    }
  }
  return Array.from(new Set(matches)).slice(0, 6);
}

async function fetchJsonWithRetry(
  url: string,
  init: RequestInit,
  fetchImpl: FetchFn,
  maxRetries = 2
): Promise<{ ok: boolean; status: number; json: any; rateLimited: boolean; tokenExpired: boolean; retries: number }> {
  let retries = 0;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetchImpl(url, init);
      const json: any = await res.json().catch(() => ({}));
      const code = json?.error?.code;
      const tokenExpired =
        res.status === 401 ||
        code === 190 ||
        /expired|invalid oauth|session has expired/i.test(String(json?.error?.message || ''));
      const rateLimited =
        res.status === 429 ||
        code === 4 ||
        code === 17 ||
        code === 32 ||
        code === 613 ||
        /rate limit|quota/i.test(String(json?.error?.message || ''));

      if (rateLimited && attempt < maxRetries) {
        retries += 1;
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
        continue;
      }
      return { ok: res.ok && !json?.error, status: res.status, json, rateLimited, tokenExpired, retries };
    } catch (err: any) {
      if (attempt < maxRetries) {
        retries += 1;
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        continue;
      }
      return {
        ok: false,
        status: 0,
        json: { error: { message: err?.message || 'Network request failed' } },
        rateLimited: false,
        tokenExpired: false,
        retries,
      };
    }
  }
  return { ok: false, status: 0, json: {}, rateLimited: false, tokenExpired: false, retries };
}

function mapFacebookPostType(rawPost: any): SocialPostType {
  const att = rawPost?.attachments?.data?.[0];
  const mediaType = String(att?.media_type || att?.type || rawPost?.status_type || '').toLowerCase();
  if (mediaType.includes('reel')) return 'Reel';
  if (mediaType.includes('video')) return 'Video';
  if (mediaType.includes('album') || mediaType.includes('carousel')) return 'Carousel';
  return 'Image';
}

function mapInstagramPostType(rawMedia: any): SocialPostType {
  const prod = String(rawMedia?.media_product_type || '').toUpperCase();
  const type = String(rawMedia?.media_type || '').toUpperCase();
  if (prod === 'REELS') return 'Reel';
  if (type === 'VIDEO') return 'Video';
  if (type === 'CAROUSEL_ALBUM') return 'Carousel';
  return 'Image';
}

export function formatMetaTokenExpiredMessage(rawMessage?: string | null): string {
  const text = String(rawMessage || '').trim();
  if (/session is invalid|user logged out|error validating access token/i.test(text)) {
    return 'Meta session expired because the Facebook user logged out. Open Meta Accounts and click Re-authenticate OAuth to issue a 60-day long-lived token.';
  }
  return text || 'Meta OAuth token expired. Re-authenticate in Meta Accounts.';
}

export function formatGbpV4ApiError(
  rawError: string | undefined | null,
  httpStatus: number,
  apiLabel: string
): { message: string; isV4ApiDisabled: boolean } {
  const text = String(rawError || '').trim();
  const isDisabled =
    /mybusiness\.googleapis\.com/i.test(text) &&
    /has not been used in project|is disabled|service_disabled/i.test(text);

  if (isDisabled) {
    const projectMatch = text.match(/project[=\s]+(\d+)/i);
    const projectId = projectMatch?.[1] || null;
    if (projectId === '135557955895') {
      return {
        isV4ApiDisabled: true,
        message:
          'Google My Business v4 API (Local Posts & Reviews) is not enabled on Firebase project 135557955895. Connect with your own approved Google Cloud OAuth Client (Server OAuth) in Google Business settings, or enable mybusiness.googleapis.com on project 135557955895.',
      };
    }
    return {
      isV4ApiDisabled: true,
      message: projectId
        ? `Google My Business v4 API (mybusiness.googleapis.com) is disabled on Google Cloud project ${projectId}. Enable it in Google Cloud Console and retry.`
        : 'Google My Business v4 API (mybusiness.googleapis.com) is disabled on this Google Cloud project. Enable it in Google Cloud Console and retry.',
    };
  }

  return {
    isV4ApiDisabled: false,
    message: text || `${apiLabel} HTTP ${httpStatus}`,
  };
}

/**
 * Resolve Page ID, Page Access Token, and Instagram Business ID from existing Meta OAuth token
 * WITHOUT modifying or resetting existing OAuth credentials.
 */
export async function discoverMetaIdentitiesFromToken(
  metaVault: MetaVaultBundle,
  fetchImpl: FetchFn = fetch
): Promise<{
  pageId: string | null;
  pageName: string | null;
  pageAccessToken: string | null;
  instagramBusinessId: string | null;
  instagramHandle: string | null;
  tokenExpired: boolean;
  errorMessage: string | null;
}> {
  const effectiveToken = metaVault.accessToken || metaVault.pageAccessToken || null;
  if (!effectiveToken) {
    return {
      pageId: metaVault.pageId || null,
      pageName: metaVault.pageName || null,
      pageAccessToken: null,
      instagramBusinessId: metaVault.instagramBusinessId || null,
      instagramHandle: metaVault.instagramHandle || null,
      tokenExpired: false,
      errorMessage: null,
    };
  }
  if (isTokenExpiredIso(metaVault.expiresAt) && !metaVault.pageAccessToken) {
    return {
      pageId: metaVault.pageId || null,
      pageName: metaVault.pageName || null,
      pageAccessToken: null,
      instagramBusinessId: metaVault.instagramBusinessId || null,
      instagramHandle: metaVault.instagramHandle || null,
      tokenExpired: true,
      errorMessage: 'Meta OAuth authorization expired. Reconnect in Meta Accounts without losing historical data.',
    };
  }

  const res = await fetchJsonWithRetry(
    `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&access_token=${encodeURIComponent(effectiveToken)}`,
    { method: 'GET' },
    fetchImpl
  );
  if (res.tokenExpired) {
    // Fallback: if a distinct non-expiring Page Access Token is vaulted, validate it before failing
    const fallbackPageToken =
      metaVault.pageAccessToken && metaVault.pageAccessToken !== effectiveToken
        ? metaVault.pageAccessToken
        : null;
    if (fallbackPageToken) {
      const targetNode = metaVault.pageId ? encodeURIComponent(metaVault.pageId) : 'me';
      const pageProbe = await fetchJsonWithRetry(
        `https://graph.facebook.com/v21.0/${targetNode}?fields=id,name,instagram_business_account{id,username}&access_token=${encodeURIComponent(fallbackPageToken)}`,
        { method: 'GET' },
        fetchImpl,
        1
      );
      if (pageProbe.ok && pageProbe.json?.id) {
        return {
          pageId: String(pageProbe.json.id),
          pageName: pageProbe.json.name ? String(pageProbe.json.name) : metaVault.pageName || null,
          pageAccessToken: fallbackPageToken,
          instagramBusinessId: pageProbe.json.instagram_business_account?.id
            ? String(pageProbe.json.instagram_business_account.id)
            : metaVault.instagramBusinessId || null,
          instagramHandle: pageProbe.json.instagram_business_account?.username
            ? `@${String(pageProbe.json.instagram_business_account.username).replace(/^@/, '')}`
            : metaVault.instagramHandle || null,
          tokenExpired: false,
          errorMessage: null,
        };
      }
    }

    return {
      pageId: metaVault.pageId || null,
      pageName: metaVault.pageName || null,
      pageAccessToken: null,
      instagramBusinessId: metaVault.instagramBusinessId || null,
      instagramHandle: metaVault.instagramHandle || null,
      tokenExpired: true,
      errorMessage: formatMetaTokenExpiredMessage(res.json?.error?.message),
    };
  }

  const pages: any[] = res.ok && Array.isArray(res.json?.data) ? res.json.data : [];
  let chosen =
    (metaVault.pageId ? pages.find((p) => String(p.id) === String(metaVault.pageId)) : null) ||
    pages[0] ||
    null;

  // Fallback for direct Page Access Tokens where /me IS the Page node itself
  if (!chosen) {
    const mePageRes = await fetchJsonWithRetry(
      `https://graph.facebook.com/v21.0/me?fields=id,name,instagram_business_account{id,username}&access_token=${encodeURIComponent(effectiveToken)}`,
      { method: 'GET' },
      fetchImpl,
      1
    );
    if (mePageRes.tokenExpired) {
      return {
        pageId: metaVault.pageId || null,
        pageName: metaVault.pageName || null,
        pageAccessToken: null,
        instagramBusinessId: metaVault.instagramBusinessId || null,
        instagramHandle: metaVault.instagramHandle || null,
        tokenExpired: true,
        errorMessage: formatMetaTokenExpiredMessage(mePageRes.json?.error?.message),
      };
    }
    if (mePageRes.ok && mePageRes.json?.id && (mePageRes.json?.instagram_business_account || !res.ok)) {
      chosen = {
        id: mePageRes.json.id,
        name: mePageRes.json.name,
        access_token: effectiveToken,
        instagram_business_account: mePageRes.json.instagram_business_account || null,
      };
    }
  }

  if (!res.ok && !chosen) {
    return {
      pageId: metaVault.pageId || null,
      pageName: metaVault.pageName || null,
      pageAccessToken: metaVault.pageAccessToken || effectiveToken,
      instagramBusinessId: metaVault.instagramBusinessId || null,
      instagramHandle: metaVault.instagramHandle || null,
      tokenExpired: false,
      errorMessage: res.json?.error?.message || null,
    };
  }

  return {
    pageId: chosen?.id ? String(chosen.id) : metaVault.pageId || null,
    pageName: chosen?.name ? String(chosen.name) : metaVault.pageName || null,
    pageAccessToken: chosen?.access_token
      ? String(chosen.access_token)
      : metaVault.pageAccessToken || effectiveToken,
    instagramBusinessId: chosen?.instagram_business_account?.id
      ? String(chosen.instagram_business_account.id)
      : metaVault.instagramBusinessId || null,
    instagramHandle: chosen?.instagram_business_account?.username
      ? `@${String(chosen.instagram_business_account.username).replace(/^@/, '')}`
      : metaVault.instagramHandle || null,
    tokenExpired: false,
    errorMessage: null,
  };
}

/**
 * Sync Facebook Page Posts, Post Insights, and Post Comments via Meta Graph API v21.0.
 * Never fabricates unsupported metrics (saves, profile_visits are marked unsupported on Facebook).
 */
export async function syncFacebookPagePostsAndComments(params: {
  restaurantId: number;
  ownerUid: string;
  metaVault: MetaVaultBundle;
  menuNames: string[];
  maxPosts?: number;
  fetchImpl?: FetchFn;
}): Promise<PlatformSyncResult> {
  const start = Date.now();
  const fetchImpl = params.fetchImpl || fetch;
  const { restaurantId, ownerUid, metaVault, menuNames } = params;
  const maxPosts = Math.min(Math.max(params.maxPosts || 25, 1), 50);

  const effectiveMetaToken = metaVault.accessToken || metaVault.pageAccessToken || null;
  const idValidation = validateDistinctMetaIdentities({
    metaAppId: metaVault.metaId,
    facebookPageId: metaVault.pageId,
    facebookPageName: metaVault.pageName,
    instagramBusinessId: metaVault.instagramBusinessId,
    instagramUsername: metaVault.instagramHandle,
  });

  if (!effectiveMetaToken) {
    const msg =
      idValidation.issues[0] ||
      'Facebook Page is not authorized with a live Meta Graph token. Connect Meta OAuth in Marketing → Meta to sync live posts and metrics.';
    return {
      platform: 'facebook',
      status: 'error',
      account: {
        restaurantId,
        ownerUid,
        platform: 'facebook',
        externalAccountId: idValidation.sanitized.facebookPageId || 'facebook_unlinked',
        accountName: metaVault.pageName || 'Facebook Page',
        username: null,
        connectionStatus: 'disconnected',
        reconnectWarning: null,
        tokenExpiresAt: null,
        permissions: [],
        lastSyncedAt: null,
        lastError: msg,
        metadata: {
          metaAppId: idValidation.sanitized.metaAppId,
          oauthTokenPending: true,
          zeroPostsConfirmed: false,
          identityValidationIssues: idValidation.issues,
        },
      },
      posts: [],
      comments: [],
      rateLimited: false,
      tokenExpired: false,
      errorMessage: msg,
      durationMs: Date.now() - start,
    };
  }

  const identity = await discoverMetaIdentitiesFromToken(
    {
      ...metaVault,
      pageId: idValidation.sanitized.facebookPageId || undefined,
      instagramBusinessId: idValidation.sanitized.instagramBusinessId || undefined,
    },
    fetchImpl
  );
  const resolvedIdCheck = validateDistinctMetaIdentities({
    metaAppId: metaVault.metaId,
    facebookPageId: identity.pageId,
    facebookPageName: identity.pageName,
    instagramBusinessId: identity.instagramBusinessId,
    instagramUsername: identity.instagramHandle,
  });
  if (identity.pageId && !resolvedIdCheck.fbIdValid) {
    const mismatchMsg =
      resolvedIdCheck.issues[0] ||
      'Resolved Facebook Page ID is invalid or matches Meta App ID. Re-authorize via Meta OAuth (/me/accounts).';
    return {
      platform: 'facebook',
      status: 'error',
      account: {
        restaurantId,
        ownerUid,
        platform: 'facebook',
        externalAccountId: 'facebook_id_mismatch',
        accountName: identity.pageName || 'Facebook Page',
        username: null,
        connectionStatus: 'error',
        reconnectWarning: mismatchMsg,
        tokenExpiresAt: metaVault.expiresAt || null,
        permissions: [],
        lastSyncedAt: null,
        lastError: mismatchMsg,
        metadata: {
          metaAppId: resolvedIdCheck.sanitized.metaAppId,
          zeroPostsConfirmed: false,
          identityValidationIssues: resolvedIdCheck.issues,
        },
      },
      posts: [],
      comments: [],
      rateLimited: false,
      tokenExpired: false,
      errorMessage: mismatchMsg,
      durationMs: Date.now() - start,
    };
  }
  if (identity.tokenExpired) {
    return {
      platform: 'facebook',
      status: 'token_expired',
      account: {
        restaurantId,
        ownerUid,
        platform: 'facebook',
        externalAccountId: identity.pageId || 'facebook_expired',
        accountName: identity.pageName || 'Facebook Page',
        username: null,
        connectionStatus: 'expired',
        reconnectWarning:
          'Facebook authorization expired. Re-authenticate in Meta Accounts — all historical posts and metrics remain preserved.',
        tokenExpiresAt: metaVault.expiresAt || null,
        permissions: [],
        lastSyncedAt: null,
        lastError: identity.errorMessage || 'OAuth token expired',
        metadata: { zeroPostsConfirmed: false },
      },
      posts: [],
      comments: [],
      rateLimited: false,
      tokenExpired: true,
      errorMessage: identity.errorMessage || 'Facebook OAuth token expired.',
      durationMs: Date.now() - start,
    };
  }

  const pageId = identity.pageId;
  const pageToken = identity.pageAccessToken || effectiveMetaToken;
  if (!pageId) {
    return {
      platform: 'facebook',
      status: 'error',
      account: null,
      posts: [],
      comments: [],
      rateLimited: false,
      tokenExpired: false,
      errorMessage: 'No Facebook Page ID discovered from connected Meta account.',
      durationMs: Date.now() - start,
    };
  }

  const nowIso = new Date().toISOString();
  const postsOut: PlatformSyncResult['posts'] = [];
  const commentsOut: PlatformSyncResult['comments'] = [];
  let rateLimited = false;
  let partialError: string | null = null;

  let nextUrl: string | null = `https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}/posts?fields=id,message,created_time,permalink_url,full_picture,status_type,shares,reactions.summary(true).limit(0),comments.summary(true).limit(0),attachments{media_type,type,media}&limit=${Math.min(25, maxPosts)}&access_token=${encodeURIComponent(pageToken)}`;

  const rawPosts: any[] = [];
  let pageLoops = 0;
  while (nextUrl && rawPosts.length < maxPosts && pageLoops < 3) {
    pageLoops += 1;
    const res = await fetchJsonWithRetry(nextUrl, { method: 'GET' }, fetchImpl);
    if (res.tokenExpired) {
      return {
        platform: 'facebook',
        status: 'token_expired',
        account: {
          restaurantId,
          ownerUid,
          platform: 'facebook',
          externalAccountId: pageId,
          accountName: identity.pageName || `Page ${pageId}`,
          username: null,
          connectionStatus: 'expired',
          reconnectWarning:
            'Facebook Page token expired during sync. Reconnect Meta OAuth2 without deleting stored data.',
          tokenExpiresAt: metaVault.expiresAt || null,
          permissions: [],
          lastSyncedAt: null,
          lastError: res.json?.error?.message || 'Token expired',
          metadata: {},
        },
        posts: [],
        comments: [],
        rateLimited: false,
        tokenExpired: true,
        errorMessage: res.json?.error?.message || 'Facebook OAuth token expired',
        durationMs: Date.now() - start,
      };
    }
    if (res.rateLimited) {
      rateLimited = true;
      partialError = res.json?.error?.message || 'Facebook Graph API rate limit reached.';
      break;
    }
    if (!res.ok) {
      partialError = res.json?.error?.message || `Facebook Posts API HTTP ${res.status}`;
      break;
    }
    const batch = Array.isArray(res.json?.data) ? res.json.data : [];
    rawPosts.push(...batch);
    nextUrl = res.json?.paging?.next || null;
  }

  for (const p of rawPosts.slice(0, maxPosts)) {
    const extPostId = String(p.id || '').trim();
    if (!extPostId) continue;
    const caption = String(p.message || '').trim();
    const reactions = safeIntOrNull(p?.reactions?.summary?.total_count);
    const commentCount = safeIntOrNull(p?.comments?.summary?.total_count);
    const shares = safeIntOrNull(p?.shares?.count);

    // Fetch per-post insights resiliently via Meta Graph API v21.0 (falls back if any single metric is deprecated for this post type)
    const unsupportedMetrics = ['saves', 'profileVisits'];
    const fbInsights = await fetchFacebookPostInsightsResilient(extPostId, pageToken, fetchImpl);
    const {
      reach,
      impressions,
      organicReach,
      paidReach,
      organicImpressions,
      paidImpressions,
      engagedUsers,
      linkClicks,
      missingPermissions,
    } = fbInsights;

    const computedEngagement =
      engagedUsers !== null
        ? engagedUsers
        : reactions !== null || commentCount !== null || shares !== null
          ? (reactions || 0) + (commentCount || 0) + (shares || 0)
          : null;

    const thumb =
      p.full_picture ||
      p?.attachments?.data?.[0]?.media?.image?.src ||
      null;

    postsOut.push({
      post: {
        restaurantId,
        ownerUid,
        campaignId: null,
        contentItemId: null,
        platform: 'facebook',
        externalPostId: extPostId,
        accountName: identity.pageName || `Page ${pageId}`,
        postType: mapFacebookPostType(p),
        caption,
        mediaUrl: thumb,
        thumbnailUrl: thumb,
        permalinkUrl: p.permalink_url || null,
        publishingStatus: 'published',
        publishedAt: p.created_time ? new Date(p.created_time).toISOString() : nowIso,
        lastSyncedAt: nowIso,
        menuTags: matchMenuTags(caption, menuNames),
        rawMetadata: { pageId, statusType: p.status_type || null },
      },
      metrics: {
        restaurantId,
        platform: 'facebook',
        likes: reactions,
        comments: commentCount,
        shares,
        reach,
        impressions,
        views: null,
        saves: null, // Not supported on Facebook Page posts
        engagement: computedEngagement,
        engagementRate: computeEngagementRate(computedEngagement, reach),
        profileVisits: null, // Not supported per-post on Facebook Graph
        linkClicks,
        ctaClicks: null,
        organicReach,
        paidReach,
        organicImpressions,
        paidImpressions,
        unsupportedMetrics,
        missingPermissions,
        gbpProfilePerformance: null,
        snapshotAt: nowIso,
      },
    });

    // Fetch comments for this post (bounded to 30 per post per sync)
    const commRes = await fetchJsonWithRetry(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(extPostId)}/comments?fields=id,from,message,created_time,parent{id}&limit=30&access_token=${encodeURIComponent(pageToken)}`,
      { method: 'GET' },
      fetchImpl,
      1
    );
    if (commRes.ok && Array.isArray(commRes.json?.data)) {
      for (const c of commRes.json.data) {
        const msg = String(c.message || '').trim();
        if (!c.id || !msg) continue;
        commentsOut.push({
          restaurantId,
          ownerUid,
          platform: 'facebook',
          externalCommentId: String(c.id),
          externalPostId: extPostId,
          parentCommentId: c.parent?.id ? String(c.parent.id) : null,
          authorName: String(c.from?.name || 'Facebook User').slice(0, 140),
          message: msg.slice(0, 4000),
          detectedLanguage: detectLanguageHeuristic(msg),
          commentedAt: c.created_time ? new Date(c.created_time).toISOString() : nowIso,
          replyStatus: 'unreplied',
          publishedReplyText: null,
          publishedReplyExternalId: null,
          repliedAt: null,
          rating: null,
          targetType: 'comment',
          rawMetadata: { postId: extPostId, pageId },
        });
      }
    }
  }

  return {
    platform: 'facebook',
    status: rateLimited ? 'rate_limited' : partialError && postsOut.length === 0 ? 'error' : partialError ? 'partial' : 'success',
    account: {
      restaurantId,
      ownerUid,
      platform: 'facebook',
      externalAccountId: pageId,
      accountName: identity.pageName || `Page ${pageId}`,
      username: null,
      connectionStatus: 'connected',
      reconnectWarning: null,
      tokenExpiresAt: metaVault.expiresAt || null,
      permissions: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'],
      lastSyncedAt: nowIso,
      lastError: partialError,
      metadata: {
        pageId,
        zeroPostsConfirmed: postsOut.length === 0 && !partialError,
      },
    },
    posts: postsOut,
    comments: commentsOut,
    rateLimited,
    tokenExpired: false,
    errorMessage: partialError,
    durationMs: Date.now() - start,
  };
}

/**
 * Sync Instagram Professional Media, Media Insights, and Comments via Instagram Graph API v21.0.
 * Never fabricates unsupported metrics (organic vs paid breakdown / link clicks on standard IG feed posts).
 */
export async function syncInstagramPostsAndComments(params: {
  restaurantId: number;
  ownerUid: string;
  metaVault: MetaVaultBundle;
  menuNames: string[];
  maxPosts?: number;
  fetchImpl?: FetchFn;
}): Promise<PlatformSyncResult> {
  const start = Date.now();
  const fetchImpl = params.fetchImpl || fetch;
  const { restaurantId, ownerUid, metaVault, menuNames } = params;
  const maxPosts = Math.min(Math.max(params.maxPosts || 25, 1), 50);

  const effectiveMetaToken = metaVault.accessToken || metaVault.pageAccessToken || null;
  const idValidation = validateDistinctMetaIdentities({
    metaAppId: metaVault.metaId,
    facebookPageId: metaVault.pageId,
    facebookPageName: metaVault.pageName,
    instagramBusinessId: metaVault.instagramBusinessId,
    instagramUsername: metaVault.instagramHandle,
  });

  if (!effectiveMetaToken) {
    const msg =
      idValidation.issues[0] ||
      'Instagram Business is not authorized with a live Meta Graph token. Connect Meta OAuth in Marketing → Meta to sync live media metrics.';
    return {
      platform: 'instagram',
      status: 'error',
      account: {
        restaurantId,
        ownerUid,
        platform: 'instagram',
        externalAccountId: idValidation.sanitized.instagramBusinessId || 'instagram_unlinked',
        accountName: metaVault.instagramHandle || 'Instagram Business',
        username: metaVault.instagramHandle || null,
        connectionStatus: 'disconnected',
        reconnectWarning: null,
        tokenExpiresAt: null,
        permissions: [],
        lastSyncedAt: null,
        lastError: msg,
        metadata: {
          metaAppId: idValidation.sanitized.metaAppId,
          oauthTokenPending: true,
          zeroPostsConfirmed: false,
          identityValidationIssues: idValidation.issues,
        },
      },
      posts: [],
      comments: [],
      rateLimited: false,
      tokenExpired: false,
      errorMessage: msg,
      durationMs: Date.now() - start,
    };
  }

  const identity = await discoverMetaIdentitiesFromToken(metaVault, fetchImpl);
  if (identity.tokenExpired) {
    return {
      platform: 'instagram',
      status: 'token_expired',
      account: {
        restaurantId,
        ownerUid,
        platform: 'instagram',
        externalAccountId: identity.instagramBusinessId || 'instagram_expired',
        accountName: identity.instagramHandle || 'Instagram Business',
        username: identity.instagramHandle || null,
        connectionStatus: 'expired',
        reconnectWarning:
          'Instagram authorization expired. Re-authenticate in Meta Accounts — historical posts and sentiment remain intact.',
        tokenExpiresAt: metaVault.expiresAt || null,
        permissions: [],
        lastSyncedAt: null,
        lastError: identity.errorMessage || 'OAuth token expired',
        metadata: {},
      },
      posts: [],
      comments: [],
      rateLimited: false,
      tokenExpired: true,
      errorMessage: identity.errorMessage || 'Instagram OAuth token expired.',
      durationMs: Date.now() - start,
    };
  }

  const igId = identity.instagramBusinessId;
  const token = identity.pageAccessToken || effectiveMetaToken;
  if (!igId) {
    return {
      platform: 'instagram',
      status: 'error',
      account: null,
      posts: [],
      comments: [],
      rateLimited: false,
      tokenExpired: false,
      errorMessage: 'No linked Instagram Professional Account found for this Meta connection.',
      durationMs: Date.now() - start,
    };
  }

  const nowIso = new Date().toISOString();
  const postsOut: PlatformSyncResult['posts'] = [];
  const commentsOut: PlatformSyncResult['comments'] = [];
  let rateLimited = false;
  let partialError: string | null = null;

  let nextUrl: string | null = `https://graph.facebook.com/v21.0/${encodeURIComponent(igId)}/media?fields=id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count&limit=${Math.min(25, maxPosts)}&access_token=${encodeURIComponent(token)}`;
  const rawMedia: any[] = [];
  let pageLoops = 0;

  while (nextUrl && rawMedia.length < maxPosts && pageLoops < 3) {
    pageLoops += 1;
    const res = await fetchJsonWithRetry(nextUrl, { method: 'GET' }, fetchImpl);
    if (res.tokenExpired) {
      return {
        platform: 'instagram',
        status: 'token_expired',
        account: null,
        posts: [],
        comments: [],
        rateLimited: false,
        tokenExpired: true,
        errorMessage: res.json?.error?.message || 'Instagram token expired.',
        durationMs: Date.now() - start,
      };
    }
    if (res.rateLimited) {
      rateLimited = true;
      partialError = res.json?.error?.message || 'Instagram Graph API rate limit reached.';
      break;
    }
    if (!res.ok) {
      partialError = res.json?.error?.message || `Instagram Media API HTTP ${res.status}`;
      break;
    }
    const batch = Array.isArray(res.json?.data) ? res.json.data : [];
    rawMedia.push(...batch);
    nextUrl = res.json?.paging?.next || null;
  }

  for (const m of rawMedia.slice(0, maxPosts)) {
    const extId = String(m.id || '').trim();
    if (!extId) continue;
    const caption = String(m.caption || '').trim();
    const postType = mapInstagramPostType(m);
    const likes = safeIntOrNull(m.like_count);
    const commentCount = safeIntOrNull(m.comments_count);

    const unsupportedMetrics: string[] =
      postType === 'Reel' || postType === 'Video'
        ? ['linkClicks', 'organicReach', 'paidReach', 'organicImpressions', 'paidImpressions', 'profileVisits']
        : ['linkClicks', 'organicReach', 'paidReach', 'organicImpressions', 'paidImpressions'];
    const igInsights = await fetchInstagramMediaInsightsResilient(extId, postType, token, fetchImpl);
    const {
      reach,
      impressions,
      views,
      saves,
      shares,
      totalInteractions,
      profileVisits,
      missingPermissions,
    } = igInsights;

    const computedEngagement =
      totalInteractions !== null
        ? totalInteractions
        : likes !== null || commentCount !== null || saves !== null || shares !== null
          ? (likes || 0) + (commentCount || 0) + (saves || 0) + (shares || 0)
          : null;

    postsOut.push({
      post: {
        restaurantId,
        ownerUid,
        campaignId: null,
        contentItemId: null,
        platform: 'instagram',
        externalPostId: extId,
        accountName: identity.instagramHandle || `IG ${igId}`,
        postType,
        caption,
        mediaUrl: m.media_url || m.thumbnail_url || null,
        thumbnailUrl: m.thumbnail_url || m.media_url || null,
        permalinkUrl: m.permalink || null,
        publishingStatus: 'published',
        publishedAt: m.timestamp ? new Date(m.timestamp).toISOString() : nowIso,
        lastSyncedAt: nowIso,
        menuTags: matchMenuTags(caption, menuNames),
        rawMetadata: { igId, mediaType: m.media_type, mediaProductType: m.media_product_type },
      },
      metrics: {
        restaurantId,
        platform: 'instagram',
        likes,
        comments: commentCount,
        shares,
        reach,
        impressions,
        views,
        saves,
        engagement: computedEngagement,
        engagementRate: computeEngagementRate(computedEngagement, reach),
        profileVisits,
        linkClicks: null,
        ctaClicks: null,
        organicReach: null,
        paidReach: null,
        organicImpressions: null,
        paidImpressions: null,
        unsupportedMetrics,
        missingPermissions,
        gbpProfilePerformance: null,
        snapshotAt: nowIso,
      },
    });

    // Fetch media comments
    const commRes = await fetchJsonWithRetry(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(extId)}/comments?fields=id,username,text,timestamp,replies{id,username,text,timestamp}&limit=30&access_token=${encodeURIComponent(token)}`,
      { method: 'GET' },
      fetchImpl,
      1
    );
    if (commRes.ok && Array.isArray(commRes.json?.data)) {
      for (const c of commRes.json.data) {
        const msg = String(c.text || '').trim();
        if (!c.id || !msg) continue;
        const firstReply = Array.isArray(c.replies?.data) ? c.replies.data[0] : null;
        commentsOut.push({
          restaurantId,
          ownerUid,
          platform: 'instagram',
          externalCommentId: String(c.id),
          externalPostId: extId,
          parentCommentId: null,
          authorName: String(c.username ? `@${c.username}` : 'Instagram User').slice(0, 140),
          message: msg.slice(0, 4000),
          detectedLanguage: detectLanguageHeuristic(msg),
          commentedAt: c.timestamp ? new Date(c.timestamp).toISOString() : nowIso,
          replyStatus: firstReply ? 'published' : 'unreplied',
          publishedReplyText: firstReply?.text ? String(firstReply.text) : null,
          publishedReplyExternalId: firstReply?.id ? String(firstReply.id) : null,
          repliedAt: firstReply?.timestamp ? new Date(firstReply.timestamp).toISOString() : null,
          rating: null,
          targetType: 'comment',
          rawMetadata: { mediaId: extId, igId },
        });
      }
    }
  }

  return {
    platform: 'instagram',
    status: rateLimited ? 'rate_limited' : partialError && postsOut.length === 0 ? 'error' : partialError ? 'partial' : 'success',
    account: {
      restaurantId,
      ownerUid,
      platform: 'instagram',
      externalAccountId: igId,
      accountName: identity.instagramHandle || `IG ${igId}`,
      username: identity.instagramHandle || null,
      connectionStatus: 'connected',
      reconnectWarning: null,
      tokenExpiresAt: metaVault.expiresAt || null,
      permissions: ['instagram_basic', 'instagram_content_publish', 'instagram_manage_insights'],
      lastSyncedAt: nowIso,
      lastError: partialError,
      metadata: { igId },
    },
    posts: postsOut,
    comments: commentsOut,
    rateLimited,
    tokenExpired: false,
    errorMessage: partialError,
    durationMs: Date.now() - start,
  };
}

/**
 * Sync Google Business Profile Local Posts & Reviews via Official GBP APIs.
 * STRICT RULE: Never treats GBP as Meta Graph; never invents likes, shares, or reach for Google Updates.
 * Keeps profile-level Performance API metrics strictly separated from local post views & CTA clicks.
 */
export async function syncGoogleBusinessPostsAndReviews(params: {
  restaurantId: number;
  ownerUid: string;
  gbpVault: GbpVaultBundle;
  existingReviews?: Array<Record<string, any>>;
  menuNames: string[];
  fetchImpl?: FetchFn;
}): Promise<PlatformSyncResult> {
  const start = Date.now();
  const fetchImpl = params.fetchImpl || fetch;
  const { restaurantId, ownerUid, gbpVault, menuNames } = params;
  const nowIso = new Date().toISOString();

  const existingReviewComments: PlatformSyncResult['comments'] = (params.existingReviews || [])
    .filter((r) => {
      const src = String(r.source || '').trim().toLowerCase();
      return !src || src.includes('google') || src.includes('gbp');
    })
    .map((r) => {
      const msg = String(r.comment || '').trim() || `(${r.rating || 5}-star Google rating)`;
      return {
        restaurantId,
        ownerUid,
        platform: 'google_business' as const,
        externalCommentId: String(r.sourceReviewId || `local_gbp_review_${r.id}`),
        externalPostId: null,
        parentCommentId: null,
        authorName: String(r.authorName || 'Google Guest').slice(0, 140),
        message: msg.slice(0, 4000),
        detectedLanguage: detectLanguageHeuristic(msg),
        commentedAt: r.reviewDate ? new Date(r.reviewDate).toISOString() : r.createdAt || nowIso,
        replyStatus: r.replyStatus === 'published' ? ('published' as const) : ('unreplied' as const),
        publishedReplyText: r.replyStatus === 'published' && r.replyDraft ? String(r.replyDraft) : null,
        publishedReplyExternalId: r.sourceReviewId ? String(r.sourceReviewId) : null,
        repliedAt: r.publishedAt || null,
        rating: safeIntOrNull(r.rating),
        targetType: 'review' as const,
        sourceReviewId: safeIntOrNull(r.id),
        rawMetadata: { sourceReviewId: r.sourceReviewId || null, locationName: r.locationName || null },
      };
    });

  if (!gbpVault.accessToken) {
    return {
      platform: 'google_business',
      status: existingReviewComments.length > 0 ? 'partial' : 'error',
      account: {
        restaurantId,
        ownerUid,
        platform: 'google_business',
        externalAccountId: gbpVault.selectedLocationName || 'gbp_unlinked',
        accountName: gbpVault.placeName || 'Google Business Profile',
        username: gbpVault.email || null,
        connectionStatus: 'disconnected',
        reconnectWarning:
          'Google Business Profile OAuth token is not active. Connect Google Business Profile to pull live Local Posts and Reviews.',
        tokenExpiresAt: gbpVault.expiresAt || null,
        permissions: [],
        lastSyncedAt: null,
        lastError: 'GBP OAuth access token missing.',
        metadata: { profilePerformance: gbpVault.profilePerformance || null },
      },
      posts: [],
      comments: existingReviewComments,
      rateLimited: false,
      tokenExpired: false,
      errorMessage: 'GBP OAuth token not present; loaded existing stored Google reviews only.',
      durationMs: Date.now() - start,
    };
  }

  if (isTokenExpiredIso(gbpVault.expiresAt)) {
    return {
      platform: 'google_business',
      status: 'token_expired',
      account: {
        restaurantId,
        ownerUid,
        platform: 'google_business',
        externalAccountId: gbpVault.selectedLocationName || 'gbp_expired',
        accountName: gbpVault.placeName || 'Google Business Profile',
        username: gbpVault.email || null,
        connectionStatus: 'expired',
        reconnectWarning:
          'Google Business Profile authorization expired. Reconnect Google OAuth2 in Connections — stored posts & reviews are preserved.',
        tokenExpiresAt: gbpVault.expiresAt || null,
        permissions: [],
        lastSyncedAt: null,
        lastError: 'Google OAuth2 session expired.',
        metadata: { profilePerformance: gbpVault.profilePerformance || null },
      },
      posts: [],
      comments: existingReviewComments,
      rateLimited: false,
      tokenExpired: true,
      errorMessage: 'Google Business Profile OAuth2 session expired.',
      durationMs: Date.now() - start,
    };
  }

  let accountResource = String(gbpVault.googleAccountName || '').trim();
  if (accountResource && !accountResource.startsWith('accounts/')) {
    accountResource = /^\d+$/.test(accountResource) ? `accounts/${accountResource}` : '';
  }

  let locationResource = String(gbpVault.selectedLocationName || '').trim();
  // Guard: display titles like "பானகம்" are NOT valid GBP resource paths
  if (locationResource && !locationResource.includes('locations/')) {
    locationResource = '';
  }

  let v4LocationPath = '';
  if (locationResource.startsWith('accounts/') && locationResource.includes('/locations/')) {
    v4LocationPath = locationResource;
  } else if (accountResource && locationResource.startsWith('locations/')) {
    v4LocationPath = `${accountResource.replace(/\/$/, '')}/${locationResource.replace(/^\//, '')}`;
  }

  const postsOut: PlatformSyncResult['posts'] = [];
  const commentsOut: PlatformSyncResult['comments'] = [...existingReviewComments];
  let rateLimited = false;
  let tokenExpired = false;
  let partialError: string | null = null;
  let discoveredTitle: string | null = null;

  // Auto-discover official accounts/{accountId}/locations/{locationId} when missing or when metadata held a display title
  if (!v4LocationPath || !v4LocationPath.includes('locations/')) {
    if (!accountResource) {
      const accRes = await fetchJsonWithRetry(
        'https://mybusinessaccountmanagement.googleapis.com/v1/accounts',
        { headers: { Authorization: `Bearer ${gbpVault.accessToken}` } },
        fetchImpl,
        1
      );
      if (accRes.tokenExpired) {
        tokenExpired = true;
        partialError = 'Google OAuth2 token expired while discovering Google Business account.';
      } else if (accRes.rateLimited) {
        rateLimited = true;
        partialError = 'Google Business Account Management API rate limit reached.';
      } else if (accRes.ok && Array.isArray(accRes.json?.accounts) && accRes.json.accounts.length > 0) {
        accountResource = String(accRes.json.accounts[0]?.name || '').trim();
      } else if (!accRes.ok) {
        partialError =
          accRes.json?.error?.message || `GBP Account Discovery API HTTP ${accRes.status}`;
      }
    }

    if (accountResource && !tokenExpired && !rateLimited) {
      const locRes = await fetchJsonWithRetry(
        `https://mybusinessbusinessinformation.googleapis.com/v1/${accountResource}/locations?readMask=name,title&pageSize=20`,
        { headers: { Authorization: `Bearer ${gbpVault.accessToken}` } },
        fetchImpl,
        1
      );
      if (locRes.tokenExpired) {
        tokenExpired = true;
        partialError = 'Google OAuth2 token expired while discovering Business Profile locations.';
      } else if (locRes.rateLimited) {
        rateLimited = true;
        partialError = 'Google Business Information API rate limit reached.';
      } else if (locRes.ok && Array.isArray(locRes.json?.locations) && locRes.json.locations.length > 0) {
        const locs: any[] = locRes.json.locations;
        const desiredName = String(gbpVault.placeName || '').trim().toLowerCase();
        const matched =
          (desiredName
            ? locs.find((l) => String(l?.title || '').trim().toLowerCase() === desiredName)
            : null) || locs[0];
        const rawLocName = String(matched?.name || '').trim();
        if (matched?.title) discoveredTitle = String(matched.title);
        if (rawLocName.startsWith('accounts/') && rawLocName.includes('/locations/')) {
          v4LocationPath = rawLocName;
        } else if (rawLocName.startsWith('locations/')) {
          v4LocationPath = `${accountResource.replace(/\/$/, '')}/${rawLocName}`;
        }
      } else if (!locRes.ok) {
        partialError =
          locRes.json?.error?.message || `GBP Locations Discovery API HTTP ${locRes.status}`;
      }
    }
  }

  if (!v4LocationPath || !v4LocationPath.includes('locations/')) {
    if (!partialError) {
      partialError =
        'Google Business location resource ID (locations/...) could not be resolved. Open Google Business Profile and run Profile Sync once to bind your location.';
    }
  }

  if (!tokenExpired && !rateLimited && v4LocationPath && v4LocationPath.includes('locations/')) {
    const lpRes = await fetchJsonWithRetry(
      `https://mybusiness.googleapis.com/v4/${v4LocationPath}/localPosts?pageSize=30`,
      { headers: { Authorization: `Bearer ${gbpVault.accessToken}` } },
      fetchImpl
    );
    if (lpRes.tokenExpired) {
      tokenExpired = true;
      partialError = 'Google OAuth2 token expired while fetching Local Posts.';
    } else if (lpRes.rateLimited) {
      rateLimited = true;
      partialError = 'Google Business Profile Local Posts API rate limit reached.';
    } else if (lpRes.ok && Array.isArray(lpRes.json?.localPosts)) {
      const localPosts: any[] = lpRes.json.localPosts;
      const postNames = localPosts.map((lp) => String(lp.name || '')).filter(Boolean);

      // Optional Local Post Insights API (views & CTA clicks ONLY — never likes/shares/reach)
      const insightByPostName = new Map<string, { views: number | null; ctaClicks: number | null }>();
      if (postNames.length > 0) {
        const insightRes = await fetchJsonWithRetry(
          `https://mybusiness.googleapis.com/v4/${v4LocationPath}/localPosts:reportInsights`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${gbpVault.accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              localPostNames: postNames.slice(0, 30),
              basicRequest: {
                metricRequests: [
                  { metric: 'LOCAL_POST_VIEWS_SEARCH' },
                  { metric: 'LOCAL_POST_ACTIONS_CALL_TO_ACTION' },
                ],
                timeRange: {
                  startTime: new Date(Date.now() - 90 * 86400000).toISOString(),
                  endTime: nowIso,
                },
              },
            }),
          },
          fetchImpl,
          1
        );
        if (insightRes.ok && Array.isArray(insightRes.json?.localPostMetrics)) {
          for (const entry of insightRes.json.localPostMetrics) {
            const name = String(entry.localPostName || '');
            let views: number | null = null;
            let ctaClicks: number | null = null;
            for (const mv of entry.metricValues || []) {
              const total = safeIntOrNull(mv?.totalValue?.value);
              if (mv.metric === 'LOCAL_POST_VIEWS_SEARCH') views = total;
              if (mv.metric === 'LOCAL_POST_ACTIONS_CALL_TO_ACTION') ctaClicks = total;
            }
            if (name) insightByPostName.set(name, { views, ctaClicks });
          }
        }
      }

      for (const lp of localPosts) {
        const extName = String(lp.name || '').trim();
        if (!extName) continue;
        const caption = String(lp.summary || '').trim();
        const mediaItem = Array.isArray(lp.media) ? lp.media[0] : null;
        const ins = insightByPostName.get(extName);
        postsOut.push({
          post: {
            restaurantId,
            ownerUid,
            campaignId: null,
            contentItemId: null,
            platform: 'google_business',
            externalPostId: extName,
            accountName: gbpVault.placeName || 'Google Business Profile',
            postType: 'Google Update',
            caption,
            mediaUrl: mediaItem?.googleUrl || mediaItem?.sourceUrl || null,
            thumbnailUrl: mediaItem?.thumbnailUrl || mediaItem?.googleUrl || null,
            permalinkUrl: lp.searchUrl || null,
            publishingStatus: String(lp.state || 'LIVE').toLowerCase(),
            publishedAt: lp.createTime ? new Date(lp.createTime).toISOString() : nowIso,
            lastSyncedAt: nowIso,
            menuTags: matchMenuTags(caption, menuNames),
            rawMetadata: {
              topicType: lp.topicType || 'STANDARD',
              callToAction: lp.callToAction || null,
            },
          },
          metrics: {
            restaurantId,
            platform: 'google_business',
            // STRICTLY null for unsupported GBP post metrics — NEVER fabricated!
            likes: null,
            comments: null,
            shares: null,
            reach: null,
            impressions: ins?.views ?? null,
            views: ins?.views ?? null,
            saves: null,
            engagement: ins?.ctaClicks ?? null,
            engagementRate: null,
            profileVisits: null,
            linkClicks: ins?.ctaClicks ?? null,
            ctaClicks: ins?.ctaClicks ?? null,
            organicReach: null,
            paidReach: null,
            organicImpressions: null,
            paidImpressions: null,
            unsupportedMetrics: [
              'likes',
              'comments',
              'shares',
              'reach',
              'saves',
              'engagementRate',
              'profileVisits',
              'organicReach',
              'paidReach',
            ],
            missingPermissions: [],
            gbpProfilePerformance: gbpVault.profilePerformance || null,
            snapshotAt: nowIso,
          },
        });
      }
    } else if (!lpRes.ok) {
      const formattedLp = formatGbpV4ApiError(
        lpRes.json?.error?.message,
        lpRes.status,
        'GBP Local Posts API'
      );
      partialError = formattedLp.message;
      // Short-circuit: if legacy mybusiness.googleapis.com v4 is disabled on this GCP project,
      // skip hitting the v4 reviews endpoint so we don't duplicate the exact same 403 error.
      if (formattedLp.isV4ApiDisabled) {
        return {
          platform: 'google_business',
          status: commentsOut.length > 0 ? 'partial' : 'error',
          account: {
            restaurantId,
            ownerUid,
            platform: 'google_business',
            externalAccountId: v4LocationPath || 'gbp_connected',
            accountName: discoveredTitle || gbpVault.placeName || 'Google Business Profile',
            username: gbpVault.email || null,
            connectionStatus: 'connected',
            reconnectWarning: null,
            tokenExpiresAt: gbpVault.expiresAt || null,
            permissions: ['business.manage'],
            lastSyncedAt: nowIso,
            lastError: partialError,
            metadata: {
              locationResource: v4LocationPath,
              profilePerformance: gbpVault.profilePerformance || null,
              gbpV4ApiDisabled: true,
            },
          },
          posts: postsOut,
          comments: commentsOut,
          rateLimited: false,
          tokenExpired: false,
          errorMessage: partialError,
          durationMs: Date.now() - start,
        };
      }
    }

    // Live GBP Reviews API sync (merges cleanly without duplicates)
    if (!tokenExpired && !rateLimited) {
      const revRes = await fetchJsonWithRetry(
        `https://mybusiness.googleapis.com/v4/${v4LocationPath}/reviews?pageSize=50`,
        { headers: { Authorization: `Bearer ${gbpVault.accessToken}` } },
        fetchImpl,
        1
      );
      if (revRes.tokenExpired) {
        tokenExpired = true;
        partialError = 'Google OAuth2 token expired while fetching GBP Reviews.';
      } else if (revRes.rateLimited) {
        rateLimited = true;
        partialError = partialError || 'Google Business Profile Reviews API rate limit reached.';
      } else if (revRes.ok && Array.isArray(revRes.json?.reviews)) {
        const starMap: Record<string, number> = { FIVE: 5, FOUR: 4, THREE: 3, TWO: 2, ONE: 1 };
        const seenIds = new Set(commentsOut.map((c) => c.externalCommentId));
        for (const rev of revRes.json.reviews) {
          const extRevId = String(rev.name || rev.reviewId || '').trim();
          if (!extRevId || seenIds.has(extRevId)) continue;
          seenIds.add(extRevId);
          const rating = starMap[String(rev.starRating || '').toUpperCase()] || safeIntOrNull(rev.starRating) || 5;
          const msg = String(rev.comment || '').trim() || `(${rating}-star Google rating)`;
          commentsOut.push({
            restaurantId,
            ownerUid,
            platform: 'google_business',
            externalCommentId: extRevId,
            externalPostId: null,
            parentCommentId: null,
            authorName: String(rev.reviewer?.displayName || 'Google Guest').slice(0, 140),
            message: msg.slice(0, 4000),
            detectedLanguage: detectLanguageHeuristic(msg),
            commentedAt: rev.updateTime || rev.createTime ? new Date(rev.updateTime || rev.createTime).toISOString() : nowIso,
            replyStatus: rev.reviewReply?.comment ? 'published' : 'unreplied',
            publishedReplyText: rev.reviewReply?.comment ? String(rev.reviewReply.comment) : null,
            publishedReplyExternalId: rev.reviewReply?.comment ? extRevId : null,
            repliedAt: rev.reviewReply?.updateTime || null,
            rating,
            targetType: 'review',
            rawMetadata: { locationResource: v4LocationPath },
          });
        }
      } else if (!revRes.ok) {
        const formattedRev = formatGbpV4ApiError(
          revRes.json?.error?.message,
          revRes.status,
          'GBP Reviews API'
        );
        if (formattedRev.message && formattedRev.message !== partialError) {
          partialError = partialError ? `${partialError} | ${formattedRev.message}` : formattedRev.message;
        }
      }
    }
  }

  return {
    platform: 'google_business',
    status: tokenExpired
      ? 'token_expired'
      : rateLimited
        ? 'rate_limited'
        : partialError && postsOut.length === 0 && commentsOut.length === 0
          ? 'error'
          : partialError
            ? 'partial'
            : 'success',
    account: {
      restaurantId,
      ownerUid,
      platform: 'google_business',
      externalAccountId: v4LocationPath || 'gbp_connected',
      accountName: discoveredTitle || gbpVault.placeName || 'Google Business Profile',
      username: gbpVault.email || null,
      connectionStatus: tokenExpired ? 'expired' : 'connected',
      reconnectWarning: tokenExpired
        ? 'Google Business Profile token expired. Reconnect without losing stored posts or reviews.'
        : null,
      tokenExpiresAt: gbpVault.expiresAt || null,
      permissions: ['business.manage', 'local_posts.read', 'reviews.reply'],
      lastSyncedAt: nowIso,
      lastError: partialError,
      metadata: {
        locationResource: v4LocationPath,
        profilePerformance: gbpVault.profilePerformance || null,
      },
    },
    posts: postsOut,
    comments: commentsOut,
    rateLimited,
    tokenExpired,
    errorMessage: partialError,
    durationMs: Date.now() - start,
  };
}

/**
 * Publish an Owner-Approved Reply to Facebook, Instagram, or Google Business Profile
 * and verify publication via platform response / readback.
 */
export async function publishPlatformReply(params: {
  platform: SocialPlatform;
  externalTargetId: string;
  replyText: string;
  metaVault?: MetaVaultBundle;
  gbpVault?: GbpVaultBundle;
  fetchImpl?: FetchFn;
}): Promise<ReplyPublishResult> {
  const fetchImpl = params.fetchImpl || fetch;
  const cleanReply = String(params.replyText || '').trim();
  if (!cleanReply) {
    return {
      published: false,
      verified: false,
      externalReplyId: null,
      httpStatus: 400,
      errorMessage: 'Reply text cannot be empty.',
      retryCount: 0,
    };
  }

  if (params.platform === 'facebook') {
    if (!params.metaVault?.accessToken) {
      return {
        published: false,
        verified: false,
        externalReplyId: null,
        httpStatus: 409,
        errorMessage: 'Facebook OAuth token is not connected.',
        retryCount: 0,
      };
    }
    const idRes = await discoverMetaIdentitiesFromToken(params.metaVault, fetchImpl);
    const token = idRes.pageAccessToken || params.metaVault.accessToken;
    const res = await fetchJsonWithRetry(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(params.externalTargetId)}/comments`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: cleanReply, access_token: token }),
      },
      fetchImpl
    );
    if (!res.ok) {
      return {
        published: false,
        verified: false,
        externalReplyId: null,
        httpStatus: res.status,
        errorMessage: res.json?.error?.message || `Facebook Comment Reply API HTTP ${res.status}`,
        retryCount: res.retries,
      };
    }
    const replyId = res.json?.id ? String(res.json.id) : null;
    return {
      published: true,
      verified: Boolean(replyId),
      externalReplyId: replyId,
      httpStatus: res.status,
      errorMessage: null,
      retryCount: res.retries,
    };
  }

  if (params.platform === 'instagram') {
    if (!params.metaVault?.accessToken) {
      return {
        published: false,
        verified: false,
        externalReplyId: null,
        httpStatus: 409,
        errorMessage: 'Instagram OAuth token is not connected.',
        retryCount: 0,
      };
    }
    const res = await fetchJsonWithRetry(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(params.externalTargetId)}/replies`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: cleanReply,
          access_token: params.metaVault.accessToken,
        }),
      },
      fetchImpl
    );
    if (!res.ok) {
      return {
        published: false,
        verified: false,
        externalReplyId: null,
        httpStatus: res.status,
        errorMessage: res.json?.error?.message || `Instagram Comment Reply API HTTP ${res.status}`,
        retryCount: res.retries,
      };
    }
    const replyId = res.json?.id ? String(res.json.id) : null;
    return {
      published: true,
      verified: Boolean(replyId),
      externalReplyId: replyId,
      httpStatus: res.status,
      errorMessage: null,
      retryCount: res.retries,
    };
  }

  // Google Business Profile Reviews Reply API
  if (!params.gbpVault?.accessToken) {
    return {
      published: false,
      verified: false,
      externalReplyId: null,
      httpStatus: 409,
      errorMessage: 'Google Business Profile OAuth token is not connected.',
      retryCount: 0,
    };
  }
  if (!params.externalTargetId.includes('reviews/')) {
    return {
      published: false,
      verified: false,
      externalReplyId: null,
      httpStatus: 409,
      errorMessage:
        'This review does not have an official Google Business Profile review resource ID.',
      retryCount: 0,
    };
  }

  const gbpRes = await fetchJsonWithRetry(
    `https://mybusiness.googleapis.com/v4/${params.externalTargetId}/reply`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${params.gbpVault.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ comment: cleanReply }),
    },
    fetchImpl
  );
  if (!gbpRes.ok) {
    return {
      published: false,
      verified: false,
      externalReplyId: null,
      httpStatus: gbpRes.status,
      errorMessage: gbpRes.json?.error?.message || `GBP Review Reply API HTTP ${gbpRes.status}`,
      retryCount: gbpRes.retries,
    };
  }

  return {
    published: true,
    verified: Boolean(gbpRes.json?.comment || gbpRes.ok),
    externalReplyId: params.externalTargetId,
    httpStatus: gbpRes.status,
    errorMessage: null,
    retryCount: gbpRes.retries,
  };
}

/**
 * Resilient Facebook Page Post Insights fetcher (Meta Graph API v21.0).
 * Meta returns HTTP 400 (#100) for the entire batch if even one metric is deprecated for a post format;
 * this automatically falls back to modern core metrics so reach, impressions, organic/paid splits, and clicks are preserved.
 */
async function fetchFacebookPostInsightsResilient(
  extPostId: string,
  pageToken: string,
  fetchImpl: FetchFn
): Promise<{
  reach: number | null;
  impressions: number | null;
  organicReach: number | null;
  paidReach: number | null;
  organicImpressions: number | null;
  paidImpressions: number | null;
  engagedUsers: number | null;
  linkClicks: number | null;
  missingPermissions: string[];
}> {
  const missingPermissions: string[] = [];
  const metricMap = new Map<string, number | null>();

  const parseInsights = (data: any[]) => {
    for (const m of data) {
      const name = String(m?.name || '');
      if (!name) continue;
      const val = m?.values?.[0]?.value ?? m?.total_value?.value;
      const parsed = safeIntOrNull(val);
      if (parsed !== null) metricMap.set(name, parsed);
    }
  };

  const primaryBatch =
    'post_impressions_unique,post_impressions,post_impressions_organic_unique,post_impressions_paid_unique,post_impressions_organic,post_impressions_paid,post_clicks';
  const primaryRes = await fetchJsonWithRetry(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(extPostId)}/insights?metric=${primaryBatch}&access_token=${encodeURIComponent(pageToken)}`,
    { method: 'GET' },
    fetchImpl,
    1
  );

  if (primaryRes.ok && Array.isArray(primaryRes.json?.data)) {
    parseInsights(primaryRes.json.data);
  } else if (
    primaryRes.status === 403 ||
    primaryRes.json?.error?.code === 200 ||
    primaryRes.json?.error?.code === 10
  ) {
    missingPermissions.push('read_insights');
  } else if (primaryRes.status === 400 || primaryRes.json?.error?.code === 100) {
    // Fallback across legacy v21 and modern Meta Graph (post_media_view) metrics
    const fallbackBatches = [
      'post_impressions_unique,post_impressions,post_impressions_organic_unique,post_impressions_paid_unique,post_clicks',
      'post_impressions_unique,post_impressions',
      'post_media_view_unique,post_media_view,post_clicks',
      'post_media_view,post_clicks',
      'post_media_view',
      'post_impressions_unique',
      'post_impressions',
    ];
    for (const batch of fallbackBatches) {
      const fbRes = await fetchJsonWithRetry(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(extPostId)}/insights?metric=${batch}&access_token=${encodeURIComponent(pageToken)}`,
        { method: 'GET' },
        fetchImpl,
        0
      );
      if (fbRes.ok && Array.isArray(fbRes.json?.data)) {
        parseInsights(fbRes.json.data);
        break;
      }
    }
  }

  return {
    reach:
      metricMap.get('post_impressions_unique') ??
      metricMap.get('post_media_view_unique') ??
      null,
    impressions:
      metricMap.get('post_impressions') ??
      metricMap.get('post_media_view') ??
      null,
    organicReach: metricMap.get('post_impressions_organic_unique') ?? null,
    paidReach: metricMap.get('post_impressions_paid_unique') ?? null,
    organicImpressions: metricMap.get('post_impressions_organic') ?? null,
    paidImpressions: metricMap.get('post_impressions_paid') ?? null,
    engagedUsers: metricMap.get('post_engaged_users') ?? null,
    linkClicks: metricMap.get('post_clicks') ?? null,
    missingPermissions,
  };
}

/**
 * Resilient Instagram Professional Media Insights fetcher (Instagram Graph API v21.0).
 * Handles differences between Reels, Videos, Images, and Carousels without dropping all metrics on HTTP 400 (#100).
 */
async function fetchInstagramMediaInsightsResilient(
  extMediaId: string,
  postType: SocialPostType,
  token: string,
  fetchImpl: FetchFn
): Promise<{
  reach: number | null;
  impressions: number | null;
  views: number | null;
  saves: number | null;
  shares: number | null;
  totalInteractions: number | null;
  profileVisits: number | null;
  missingPermissions: string[];
}> {
  const missingPermissions: string[] = [];
  const metricMap = new Map<string, number | null>();

  const parseInsights = (data: any[]) => {
    for (const x of data) {
      const name = String(x?.name || '');
      if (!name) continue;
      const val = x?.values?.[0]?.value ?? x?.total_value?.value;
      const parsed = safeIntOrNull(val);
      if (parsed !== null) metricMap.set(name, parsed);
    }
  };

  const primaryList =
    postType === 'Reel' || postType === 'Video'
      ? 'reach,views,saved,shares,total_interactions'
      : 'reach,impressions,views,saved,shares,total_interactions,profile_visits';

  const insRes = await fetchJsonWithRetry(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(extMediaId)}/insights?metric=${primaryList}&access_token=${encodeURIComponent(token)}`,
    { method: 'GET' },
    fetchImpl,
    1
  );

  if (insRes.ok && Array.isArray(insRes.json?.data)) {
    parseInsights(insRes.json.data);
  } else if (
    insRes.status === 403 ||
    insRes.json?.error?.code === 10 ||
    insRes.json?.error?.code === 200
  ) {
    missingPermissions.push('instagram_manage_insights');
  } else if (insRes.status === 400 || insRes.json?.error?.code === 100) {
    // Fallback progressively down to universal `reach` when newer or legacy metrics fail on a media type
    const fallbackSets = [
      'reach,views,saved,shares,total_interactions',
      'reach,saved,shares,total_interactions',
      'reach,views,saved',
      'reach,saved',
      'reach',
    ];
    for (const set of fallbackSets) {
      const fbRes = await fetchJsonWithRetry(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(extMediaId)}/insights?metric=${set}&access_token=${encodeURIComponent(token)}`,
        { method: 'GET' },
        fetchImpl,
        0
      );
      if (fbRes.ok && Array.isArray(fbRes.json?.data)) {
        parseInsights(fbRes.json.data);
        break;
      }
    }
  }

  const views = metricMap.get('views') ?? null;
  const impressions = metricMap.get('impressions') ?? views;

  return {
    reach: metricMap.get('reach') ?? null,
    impressions,
    views,
    saves: metricMap.get('saved') ?? null,
    shares: metricMap.get('shares') ?? null,
    totalInteractions: metricMap.get('total_interactions') ?? null,
    profileVisits: metricMap.get('profile_visits') ?? null,
    missingPermissions,
  };
}

export interface SinglePostRefreshResult {
  status: 'success' | 'partial' | 'token_expired' | 'rate_limited' | 'error';
  metrics: Omit<SocialPostMetricSnapshot, 'id' | 'socialPostId'> | null;
  comments: Array<
    Omit<SocialCommentRecord, 'id' | 'contentHash' | 'updatedAt' | 'socialPostId'> & {
      externalPostId: string | null;
    }
  >;
  tokenExpired: boolean;
  rateLimited: boolean;
  errorMessage: string | null;
}

/**
 * On-demand single-post live engagement refresh via the platform-specific official API:
 * - Facebook: Meta Graph API v21.0 (/{postId} reactions/comments/shares + /{postId}/insights + /{postId}/comments)
 * - Instagram: Instagram Graph API v21.0 (/{mediaId} like_count/comments_count + /{mediaId}/insights + /{mediaId}/comments)
 * - Google Business Profile: Local Posts Insights API v4 (views & CTA clicks ONLY — never fabricates likes/shares/reach)
 */
export async function fetchSingleSocialPostMetrics(params: {
  restaurantId: number;
  ownerUid: string;
  post: SocialPostRecord;
  metaVault: MetaVaultBundle;
  gbpVault: GbpVaultBundle;
  fetchImpl?: FetchFn;
}): Promise<SinglePostRefreshResult> {
  const fetchImpl = params.fetchImpl || fetch;
  const { restaurantId, ownerUid, post, metaVault, gbpVault } = params;
  const nowIso = new Date().toISOString();

  if (post.externalPostId.startsWith('localboost_content_')) {
    return {
      status: 'partial',
      metrics: null,
      comments: [],
      tokenExpired: false,
      rateLimited: false,
      errorMessage:
        'This post was imported from Paanagam Content Studio without an external platform post ID. Sync your connected channel after publishing to pull live Graph metrics.',
    };
  }

  if (post.platform === 'facebook') {
    if (!metaVault.accessToken) {
      return {
        status: 'error',
        metrics: null,
        comments: [],
        tokenExpired: false,
        rateLimited: false,
        errorMessage: 'Meta Graph OAuth token is not authorized yet in Channel Connections.',
      };
    }
    const identity = await discoverMetaIdentitiesFromToken(metaVault, fetchImpl);
    if (identity.tokenExpired) {
      return {
        status: 'token_expired',
        metrics: null,
        comments: [],
        tokenExpired: true,
        rateLimited: false,
        errorMessage: identity.errorMessage || 'Facebook OAuth token expired.',
      };
    }
    const pageToken = identity.pageAccessToken || metaVault.accessToken;
    const nodeRes = await fetchJsonWithRetry(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(post.externalPostId)}?fields=id,shares,reactions.summary(true).limit(0),comments.summary(true).limit(0)&access_token=${encodeURIComponent(pageToken)}`,
      { method: 'GET' },
      fetchImpl,
      1
    );
    if (nodeRes.tokenExpired) {
      return {
        status: 'token_expired',
        metrics: null,
        comments: [],
        tokenExpired: true,
        rateLimited: false,
        errorMessage: nodeRes.json?.error?.message || 'Facebook OAuth token expired.',
      };
    }
    if (nodeRes.rateLimited) {
      return {
        status: 'rate_limited',
        metrics: null,
        comments: [],
        tokenExpired: false,
        rateLimited: true,
        errorMessage: nodeRes.json?.error?.message || 'Facebook Graph API rate limit reached.',
      };
    }
    if (!nodeRes.ok) {
      return {
        status: 'error',
        metrics: null,
        comments: [],
        tokenExpired: false,
        rateLimited: false,
        errorMessage: nodeRes.json?.error?.message || `Facebook Post API HTTP ${nodeRes.status}`,
      };
    }

    const reactions = safeIntOrNull(nodeRes.json?.reactions?.summary?.total_count);
    const commentCount = safeIntOrNull(nodeRes.json?.comments?.summary?.total_count);
    const shares = safeIntOrNull(nodeRes.json?.shares?.count);
    const fbInsights = await fetchFacebookPostInsightsResilient(post.externalPostId, pageToken, fetchImpl);
    const computedEngagement =
      fbInsights.engagedUsers !== null
        ? fbInsights.engagedUsers
        : reactions !== null || commentCount !== null || shares !== null
          ? (reactions || 0) + (commentCount || 0) + (shares || 0)
          : null;

    const commentsOut: SinglePostRefreshResult['comments'] = [];
    const commRes = await fetchJsonWithRetry(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(post.externalPostId)}/comments?fields=id,from,message,created_time,parent{id}&limit=30&access_token=${encodeURIComponent(pageToken)}`,
      { method: 'GET' },
      fetchImpl,
      1
    );
    if (commRes.ok && Array.isArray(commRes.json?.data)) {
      for (const c of commRes.json.data) {
        const msg = String(c.message || '').trim();
        if (!c.id || !msg) continue;
        commentsOut.push({
          restaurantId,
          ownerUid,
          platform: 'facebook',
          externalCommentId: String(c.id),
          externalPostId: post.externalPostId,
          parentCommentId: c.parent?.id ? String(c.parent.id) : null,
          authorName: String(c.from?.name || 'Facebook User').slice(0, 140),
          message: msg.slice(0, 4000),
          detectedLanguage: detectLanguageHeuristic(msg),
          commentedAt: c.created_time ? new Date(c.created_time).toISOString() : nowIso,
          replyStatus: 'unreplied',
          publishedReplyText: null,
          publishedReplyExternalId: null,
          repliedAt: null,
          rating: null,
          targetType: 'comment',
          rawMetadata: { postId: post.externalPostId },
        });
      }
    }

    return {
      status: fbInsights.missingPermissions.length > 0 ? 'partial' : 'success',
      metrics: {
        restaurantId,
        platform: 'facebook',
        likes: reactions,
        comments: commentCount,
        shares,
        reach: fbInsights.reach,
        impressions: fbInsights.impressions,
        views: null,
        saves: null,
        engagement: computedEngagement,
        engagementRate: computeEngagementRate(computedEngagement, fbInsights.reach),
        profileVisits: null,
        linkClicks: fbInsights.linkClicks,
        ctaClicks: null,
        organicReach: fbInsights.organicReach,
        paidReach: fbInsights.paidReach,
        organicImpressions: fbInsights.organicImpressions,
        paidImpressions: fbInsights.paidImpressions,
        unsupportedMetrics: ['saves', 'profileVisits'],
        missingPermissions: fbInsights.missingPermissions,
        gbpProfilePerformance: null,
        snapshotAt: nowIso,
      },
      comments: commentsOut,
      tokenExpired: false,
      rateLimited: false,
      errorMessage: null,
    };
  }

  if (post.platform === 'instagram') {
    if (!metaVault.accessToken) {
      return {
        status: 'error',
        metrics: null,
        comments: [],
        tokenExpired: false,
        rateLimited: false,
        errorMessage: 'Instagram Graph OAuth token is not authorized yet in Channel Connections.',
      };
    }
    const token = metaVault.accessToken;
    const nodeRes = await fetchJsonWithRetry(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(post.externalPostId)}?fields=id,media_type,media_product_type,like_count,comments_count&access_token=${encodeURIComponent(token)}`,
      { method: 'GET' },
      fetchImpl,
      1
    );
    if (nodeRes.tokenExpired) {
      return {
        status: 'token_expired',
        metrics: null,
        comments: [],
        tokenExpired: true,
        rateLimited: false,
        errorMessage: nodeRes.json?.error?.message || 'Instagram OAuth token expired.',
      };
    }
    if (nodeRes.rateLimited) {
      return {
        status: 'rate_limited',
        metrics: null,
        comments: [],
        tokenExpired: false,
        rateLimited: true,
        errorMessage: nodeRes.json?.error?.message || 'Instagram Graph API rate limit reached.',
      };
    }
    if (!nodeRes.ok) {
      return {
        status: 'error',
        metrics: null,
        comments: [],
        tokenExpired: false,
        rateLimited: false,
        errorMessage: nodeRes.json?.error?.message || `Instagram Media API HTTP ${nodeRes.status}`,
      };
    }

    const postType = mapInstagramPostType(nodeRes.json || { media_type: post.postType });
    const likes = safeIntOrNull(nodeRes.json?.like_count);
    const commentCount = safeIntOrNull(nodeRes.json?.comments_count);
    const igInsights = await fetchInstagramMediaInsightsResilient(post.externalPostId, postType, token, fetchImpl);
    const computedEngagement =
      igInsights.totalInteractions !== null
        ? igInsights.totalInteractions
        : likes !== null || commentCount !== null || igInsights.saves !== null || igInsights.shares !== null
          ? (likes || 0) + (commentCount || 0) + (igInsights.saves || 0) + (igInsights.shares || 0)
          : null;

    const commentsOut: SinglePostRefreshResult['comments'] = [];
    const commRes = await fetchJsonWithRetry(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(post.externalPostId)}/comments?fields=id,username,text,timestamp,replies{id,username,text,timestamp}&limit=30&access_token=${encodeURIComponent(token)}`,
      { method: 'GET' },
      fetchImpl,
      1
    );
    if (commRes.ok && Array.isArray(commRes.json?.data)) {
      for (const c of commRes.json.data) {
        const msg = String(c.text || '').trim();
        if (!c.id || !msg) continue;
        const firstReply = Array.isArray(c.replies?.data) ? c.replies.data[0] : null;
        commentsOut.push({
          restaurantId,
          ownerUid,
          platform: 'instagram',
          externalCommentId: String(c.id),
          externalPostId: post.externalPostId,
          parentCommentId: null,
          authorName: String(c.username ? `@${c.username}` : 'Instagram User').slice(0, 140),
          message: msg.slice(0, 4000),
          detectedLanguage: detectLanguageHeuristic(msg),
          commentedAt: c.timestamp ? new Date(c.timestamp).toISOString() : nowIso,
          replyStatus: firstReply ? 'published' : 'unreplied',
          publishedReplyText: firstReply?.text ? String(firstReply.text) : null,
          publishedReplyExternalId: firstReply?.id ? String(firstReply.id) : null,
          repliedAt: firstReply?.timestamp ? new Date(firstReply.timestamp).toISOString() : null,
          rating: null,
          targetType: 'comment',
          rawMetadata: { mediaId: post.externalPostId },
        });
      }
    }

    const unsupportedMetrics =
      postType === 'Reel' || postType === 'Video'
        ? ['linkClicks', 'organicReach', 'paidReach', 'organicImpressions', 'paidImpressions', 'profileVisits']
        : ['linkClicks', 'organicReach', 'paidReach', 'organicImpressions', 'paidImpressions'];

    return {
      status: igInsights.missingPermissions.length > 0 ? 'partial' : 'success',
      metrics: {
        restaurantId,
        platform: 'instagram',
        likes,
        comments: commentCount,
        shares: igInsights.shares,
        reach: igInsights.reach,
        impressions: igInsights.impressions,
        views: igInsights.views,
        saves: igInsights.saves,
        engagement: computedEngagement,
        engagementRate: computeEngagementRate(computedEngagement, igInsights.reach),
        profileVisits: igInsights.profileVisits,
        linkClicks: null,
        ctaClicks: null,
        organicReach: null,
        paidReach: null,
        organicImpressions: null,
        paidImpressions: null,
        unsupportedMetrics,
        missingPermissions: igInsights.missingPermissions,
        gbpProfilePerformance: null,
        snapshotAt: nowIso,
      },
      comments: commentsOut,
      tokenExpired: false,
      rateLimited: false,
      errorMessage: null,
    };
  }

  // Google Business Profile Local Post Insights API v4
  if (!gbpVault.accessToken) {
    return {
      status: 'error',
      metrics: null,
      comments: [],
      tokenExpired: false,
      rateLimited: false,
      errorMessage: 'Google Business Profile OAuth token is not connected.',
    };
  }

  const locationPrefixMatch = post.externalPostId.match(/^(accounts\/[^/]+\/locations\/[^/]+)\/localPosts\//);
  const v4LocationPath =
    locationPrefixMatch?.[1] ||
    (gbpVault.selectedLocationName?.startsWith('accounts/')
      ? gbpVault.selectedLocationName
      : gbpVault.googleAccountName && gbpVault.selectedLocationName?.startsWith('locations/')
        ? `${gbpVault.googleAccountName}/${gbpVault.selectedLocationName}`
        : '');

  if (!v4LocationPath || !v4LocationPath.includes('locations/')) {
    return {
      status: 'error',
      metrics: null,
      comments: [],
      tokenExpired: false,
      rateLimited: false,
      errorMessage: 'Google Business Profile location resource ID could not be resolved for this local post.',
    };
  }

  const insightRes = await fetchJsonWithRetry(
    `https://mybusiness.googleapis.com/v4/${v4LocationPath}/localPosts:reportInsights`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${gbpVault.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        localPostNames: [post.externalPostId],
        basicRequest: {
          metricRequests: [
            { metric: 'LOCAL_POST_VIEWS_SEARCH' },
            { metric: 'LOCAL_POST_ACTIONS_CALL_TO_ACTION' },
          ],
          timeRange: {
            startTime: new Date(Date.now() - 90 * 86400000).toISOString(),
            endTime: nowIso,
          },
        },
      }),
    },
    fetchImpl,
    1
  );

  if (insightRes.tokenExpired) {
    return {
      status: 'token_expired',
      metrics: null,
      comments: [],
      tokenExpired: true,
      rateLimited: false,
      errorMessage: 'Google OAuth2 token expired while refreshing Local Post insights.',
    };
  }
  if (insightRes.rateLimited) {
    return {
      status: 'rate_limited',
      metrics: null,
      comments: [],
      tokenExpired: false,
      rateLimited: true,
      errorMessage: 'Google Business Profile Local Posts API rate limit reached.',
    };
  }

  let views: number | null = null;
  let ctaClicks: number | null = null;
  if (insightRes.ok && Array.isArray(insightRes.json?.localPostMetrics)) {
    const entry = insightRes.json.localPostMetrics.find(
      (x: any) => String(x.localPostName || '') === post.externalPostId
    );
    for (const mv of entry?.metricValues || []) {
      const total = safeIntOrNull(mv?.totalValue?.value);
      if (mv.metric === 'LOCAL_POST_VIEWS_SEARCH') views = total;
      if (mv.metric === 'LOCAL_POST_ACTIONS_CALL_TO_ACTION') ctaClicks = total;
    }
  }

  return {
    status: insightRes.ok ? 'success' : 'partial',
    metrics: {
      restaurantId,
      platform: 'google_business',
      likes: null,
      comments: null,
      shares: null,
      reach: null,
      impressions: views,
      views,
      saves: null,
      engagement: ctaClicks,
      engagementRate: null,
      profileVisits: null,
      linkClicks: ctaClicks,
      ctaClicks,
      organicReach: null,
      paidReach: null,
      organicImpressions: null,
      paidImpressions: null,
      unsupportedMetrics: [
        'likes',
        'comments',
        'shares',
        'reach',
        'saves',
        'engagementRate',
        'profileVisits',
        'organicReach',
        'paidReach',
      ],
      missingPermissions: [],
      gbpProfilePerformance: gbpVault.profilePerformance || null,
      snapshotAt: nowIso,
    },
    comments: [],
    tokenExpired: false,
    rateLimited: false,
    errorMessage: insightRes.ok
      ? null
      : insightRes.json?.error?.message || `GBP Local Post Insights HTTP ${insightRes.status}`,
  };
}
