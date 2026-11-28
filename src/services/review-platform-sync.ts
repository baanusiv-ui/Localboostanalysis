import crypto from 'node:crypto';
import type {
  PlatformConnectionDiagnostic,
  ReviewFeedbackKind,
  ReviewItem,
  ReviewSourceItem,
} from '../lib/api.ts';
import {
  discoverMetaIdentitiesFromToken,
  formatGbpV4ApiError,
  formatMetaTokenExpiredMessage,
  type FetchFn,
  type MetaVaultBundle,
} from './social-platform-connectors.ts';

export interface SyncedExternalFeedbackItem {
  source: 'Google Business' | 'Facebook Page' | 'Instagram';
  feedbackKind: ReviewFeedbackKind;
  sourceReviewId: string;
  externalPostId: string | null;
  permalink: string | null;
  authorName: string;
  rating: number;
  comment: string;
  reviewDate: string;
  locationName: string | null;
  existingReplyText: string | null;
  existingReplyAt: string | null;
}

export interface PlatformFeedbackSyncResult {
  platform: 'google_business' | 'facebook' | 'instagram';
  status: 'success' | 'partial' | 'token_expired' | 'permission_missing' | 'unavailable' | 'error';
  items: SyncedExternalFeedbackItem[];
  tokenExpired: boolean;
  missingPermissions: string[];
  errorMessage: string | null;
  accountIdentity: string | null;
  refreshedGoogleAccessToken?: string | null;
  refreshedGoogleExpiresAt?: string | null;
}

export interface PlatformReplyPublishResult {
  published: boolean;
  httpStatus: number;
  providerPublishId: string | null;
  providerResponse: string;
  manualCopyAvailable: boolean;
  tokenExpired: boolean;
  missingPermissions: string[];
  errorMessage: string | null;
}

export interface ParsedMetaWebhookFeedbackEvent {
  platform: 'facebook' | 'instagram';
  feedbackKind: ReviewFeedbackKind;
  sourceReviewId: string;
  externalPostId: string | null;
  authorName: string;
  rating: number;
  comment: string;
  reviewDate: string;
  pageOrAccountId: string | null;
}

const META_GRAPH_VERSION = 'v21.0';
const META_GRAPH_BASE = `https://graph.facebook.com/${META_GRAPH_VERSION}`;

function detectMetaPermissionGap(errorObj: any, fallbackScopes: string[]): string[] {
  const code = Number(errorObj?.code || 0);
  const message = String(errorObj?.message || '');
  const lower = message.toLowerCase();
  const missing: string[] = [];

  if (
    code === 10 ||
    code === 200 ||
    code === 283 ||
    /permission|requires|not authorized|missing scope|(#200)|(#10)/i.test(lower)
  ) {
    const scopeMatches = message.match(/\b(pages_[a-z_]+|instagram_[a-z_]+|read_insights)\b/gi);
    if (scopeMatches && scopeMatches.length > 0) {
      for (const s of scopeMatches) missing.push(s.toLowerCase());
    } else {
      missing.push(...fallbackScopes);
    }
  }
  return Array.from(new Set(missing));
}

export async function fetchJsonWithBackoff(
  url: string,
  init: RequestInit,
  fetchImpl: FetchFn = fetch,
  maxRetries = 2
): Promise<{
  ok: boolean;
  status: number;
  json: any;
  rawText: string;
  tokenExpired: boolean;
  rateLimited: boolean;
  retries: number;
}> {
  let retries = 0;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetchImpl(url, init);
      const rawText = await res.text().catch(() => '');
      let json: any = {};
      try {
        json = rawText ? JSON.parse(rawText) : {};
      } catch {
        json = { rawText };
      }

      const errCode = Number(json?.error?.code || 0);
      const errMsg = String(json?.error?.message || rawText || '');
      const tokenExpired =
        res.status === 401 ||
        errCode === 190 ||
        /invalid oauth|access token.*expired|session is invalid|user logged out|unauthenticated/i.test(
          errMsg
        );
      const rateLimited =
        res.status === 429 ||
        res.status === 503 ||
        errCode === 4 ||
        errCode === 17 ||
        errCode === 32 ||
        errCode === 613 ||
        /rate limit|quota exceeded/i.test(errMsg);

      if ((rateLimited || res.status >= 500) && attempt < maxRetries) {
        retries += 1;
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        continue;
      }

      return {
        ok: res.ok && !json?.error,
        status: res.status,
        json,
        rawText,
        tokenExpired,
        rateLimited,
        retries,
      };
    } catch (err: any) {
      if (attempt < maxRetries) {
        retries += 1;
        await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
        continue;
      }
      return {
        ok: false,
        status: 0,
        json: { error: { message: err?.message || 'Network request failed' } },
        rawText: err?.message || 'Network request failed',
        tokenExpired: false,
        rateLimited: false,
        retries,
      };
    }
  }
  return {
    ok: false,
    status: 0,
    json: {},
    rawText: '',
    tokenExpired: false,
    rateLimited: false,
    retries,
  };
}

export async function syncGoogleBusinessReviewsFromApi(params: {
  accessToken: string | null;
  expiresAt?: string | null;
  refreshToken?: string | null;
  selectedLocationName: string | null;
  accountIdentity?: string | null;
  onRefreshToken?: (refreshToken: string) => Promise<{ accessToken: string; expiresAt: string } | null>;
  fetchImpl?: FetchFn;
}): Promise<PlatformFeedbackSyncResult> {
  const fetchImpl = params.fetchImpl || fetch;
  let activeToken = params.accessToken ? String(params.accessToken).trim() : null;
  let refreshedAccessToken: string | null = null;
  let refreshedExpiresAt: string | null = null;

  if (!activeToken && !params.refreshToken) {
    return {
      platform: 'google_business',
      status: 'unavailable',
      items: [],
      tokenExpired: false,
      missingPermissions: ['https://www.googleapis.com/auth/business.manage'],
      errorMessage:
        'Google Business Profile is not connected. Connect Google OAuth2 in Google Business or Channel Connections before syncing reviews.',
      accountIdentity: params.accountIdentity || null,
    };
  }

  const isExpired =
    !activeToken ||
    (params.expiresAt ? Number.isFinite(Date.parse(params.expiresAt)) && Date.parse(params.expiresAt) <= Date.now() : false);

  if (isExpired && params.refreshToken && params.onRefreshToken) {
    try {
      const refreshed = await params.onRefreshToken(params.refreshToken);
      if (refreshed?.accessToken) {
        activeToken = refreshed.accessToken;
        refreshedAccessToken = refreshed.accessToken;
        refreshedExpiresAt = refreshed.expiresAt;
      }
    } catch (refreshErr: any) {
      return {
        platform: 'google_business',
        status: 'token_expired',
        items: [],
        tokenExpired: true,
        missingPermissions: [],
        errorMessage: `Google Business OAuth2 token expired and automatic refresh failed: ${refreshErr?.message || 'Reconnect with Google.'}`,
        accountIdentity: params.accountIdentity || null,
      };
    }
  } else if (isExpired) {
    return {
      platform: 'google_business',
      status: 'token_expired',
      items: [],
      tokenExpired: true,
      missingPermissions: [],
      errorMessage:
        'Google Business OAuth2 session has expired and no refresh token is vaulted. Reconnect with Google to resume review sync.',
      accountIdentity: params.accountIdentity || null,
    };
  }

  if (!params.selectedLocationName || !params.selectedLocationName.includes('locations/')) {
    return {
      platform: 'google_business',
      status: 'unavailable',
      items: [],
      tokenExpired: false,
      missingPermissions: [],
      errorMessage:
        'No Google Business location resource ID selected. Run Google Business Profile Sync first to bind your Paanagam Café location.',
      accountIdentity: params.accountIdentity || null,
      refreshedGoogleAccessToken: refreshedAccessToken,
      refreshedGoogleExpiresAt: refreshedExpiresAt,
    };
  }

  const starMap: Record<string, number> = {
    FIVE: 5,
    FOUR: 4,
    THREE: 3,
    TWO: 2,
    ONE: 1,
  };

  let pageToken: string | null = null;
  let pageCount = 0;
  const items: SyncedExternalFeedbackItem[] = [];
  let apiError: string | null = null;
  let tokenExpired = false;
  const missingPermissions: string[] = [];

  while (pageCount < 5) {
    pageCount += 1;
    const url = new URL(`https://mybusiness.googleapis.com/v4/${params.selectedLocationName}/reviews`);
    url.searchParams.set('pageSize', '50');
    if (pageToken) url.searchParams.set('pageToken', pageToken);

    const res = await fetchJsonWithBackoff(
      url.toString(),
      { headers: { Authorization: `Bearer ${activeToken}` } },
      fetchImpl
    );

    if (!res.ok) {
      tokenExpired = res.tokenExpired;
      const rawErrMsg = String(res.json?.error?.message || res.rawText || '');
      const formatted = formatGbpV4ApiError(rawErrMsg, res.status, 'Google Business Reviews API');
      apiError = formatted.message;
      if (formatted.isV4ApiDisabled) {
        missingPermissions.push('mybusiness.googleapis.com (API enablement)');
      } else if (res.status === 403) {
        missingPermissions.push('https://www.googleapis.com/auth/business.manage');
      }
      break;
    }

    const batch = Array.isArray(res.json?.reviews) ? res.json.reviews : [];
    for (const ext of batch) {
      const sourceReviewId = String(ext.name || ext.reviewId || '').trim();
      const authorName = String(ext.reviewer?.displayName || 'Google Guest').slice(0, 160);
      const comment = String(ext.comment || '(Star rating submitted without comment)').slice(0, 4000);
      const rating = starMap[String(ext.starRating || '').toUpperCase()] || Number(ext.starRating) || 5;
      const reviewDate = String(ext.updateTime || ext.createTime || new Date().toISOString()).slice(0, 10);

      items.push({
        source: 'Google Business',
        feedbackKind: 'review',
        sourceReviewId,
        externalPostId: null,
        permalink: null,
        authorName,
        rating: Math.max(1, Math.min(5, Math.round(rating))),
        comment,
        reviewDate,
        locationName: params.selectedLocationName,
        existingReplyText: ext.reviewReply?.comment ? String(ext.reviewReply.comment) : null,
        existingReplyAt: ext.reviewReply?.updateTime ? String(ext.reviewReply.updateTime) : null,
      });
    }

    pageToken = res.json?.nextPageToken || null;
    if (!pageToken) break;
  }

  if (apiError && items.length === 0) {
    return {
      platform: 'google_business',
      status: tokenExpired ? 'token_expired' : missingPermissions.length > 0 ? 'permission_missing' : 'error',
      items: [],
      tokenExpired,
      missingPermissions: Array.from(new Set(missingPermissions)),
      errorMessage: apiError,
      accountIdentity: params.accountIdentity || params.selectedLocationName,
      refreshedGoogleAccessToken: refreshedAccessToken,
      refreshedGoogleExpiresAt: refreshedExpiresAt,
    };
  }

  return {
    platform: 'google_business',
    status: apiError ? 'partial' : 'success',
    items,
    tokenExpired: false,
    missingPermissions: Array.from(new Set(missingPermissions)),
    errorMessage: apiError,
    accountIdentity: params.accountIdentity || params.selectedLocationName,
    refreshedGoogleAccessToken: refreshedAccessToken,
    refreshedGoogleExpiresAt: refreshedExpiresAt,
  };
}

export async function syncFacebookFeedbackFromApi(params: {
  metaVault: MetaVaultBundle;
  fetchImpl?: FetchFn;
}): Promise<PlatformFeedbackSyncResult> {
  const fetchImpl = params.fetchImpl || fetch;
  const effectiveToken = params.metaVault.pageAccessToken || params.metaVault.accessToken;

  if (!effectiveToken) {
    return {
      platform: 'facebook',
      status: 'unavailable',
      items: [],
      tokenExpired: false,
      missingPermissions: ['pages_read_user_content', 'pages_read_engagement'],
      errorMessage:
        'Facebook Page is not connected. Save a permanent Meta System User token or complete Meta OAuth in Channel Connections.',
      accountIdentity: params.metaVault.pageName || params.metaVault.pageId || null,
    };
  }

  let pageId = params.metaVault.pageId || null;
  let pageName = params.metaVault.pageName || null;
  let pageToken = params.metaVault.pageAccessToken || params.metaVault.accessToken || null;

  if (!pageId || !params.metaVault.pageAccessToken) {
    const discovered = await discoverMetaIdentitiesFromToken(params.metaVault, fetchImpl);
    if (discovered.tokenExpired) {
      return {
        platform: 'facebook',
        status: 'token_expired',
        items: [],
        tokenExpired: true,
        missingPermissions: [],
        errorMessage: formatMetaTokenExpiredMessage(discovered.errorMessage),
        accountIdentity: pageName || pageId || null,
      };
    }
    pageId = discovered.pageId || pageId;
    pageName = discovered.pageName || pageName;
    pageToken = discovered.pageAccessToken || pageToken;
  }

  if (!pageId || !pageToken) {
    return {
      platform: 'facebook',
      status: 'unavailable',
      items: [],
      tokenExpired: false,
      missingPermissions: ['pages_show_list', 'pages_read_user_content', 'pages_read_engagement'],
      errorMessage:
        'No Facebook Page ID or Page Access Token could be resolved from your Meta connection. Re-select your Facebook Page in Meta Accounts.',
      accountIdentity: pageName || null,
    };
  }

  const items: SyncedExternalFeedbackItem[] = [];
  const errors: string[] = [];
  const missingPermissions: string[] = [];
  let tokenExpired = false;

  // 1. Facebook Page Reviews & Recommendations (/{pageId}/ratings)
  const ratingsUrl = new URL(`${META_GRAPH_BASE}/${encodeURIComponent(pageId)}/ratings`);
  ratingsUrl.searchParams.set(
    'fields',
    'created_time,rating,recommendation_type,review_text,reviewer{id,name},open_graph_story{id}'
  );
  ratingsUrl.searchParams.set('limit', '50');
  ratingsUrl.searchParams.set('access_token', pageToken);

  const ratingsRes = await fetchJsonWithBackoff(ratingsUrl.toString(), { method: 'GET' }, fetchImpl);
  if (ratingsRes.ok) {
    const rows = Array.isArray(ratingsRes.json?.data) ? ratingsRes.json.data : [];
    for (const r of rows) {
      const recType = String(r.recommendation_type || '').toLowerCase();
      const numericRating =
        typeof r.rating === 'number' && r.rating >= 1 && r.rating <= 5
          ? Math.round(r.rating)
          : recType === 'positive'
            ? 5
            : recType === 'negative'
              ? 1
              : 3;
      const reviewText = String(r.review_text || '').trim();
      const fallbackText =
        recType === 'positive'
          ? 'Recommended this Facebook Page.'
          : recType === 'negative'
            ? 'Did not recommend this Facebook Page.'
            : '(Facebook Page rating without text)';
      const createdTime = String(r.created_time || new Date().toISOString());
      const storyId = String(r.open_graph_story?.id || `${pageId}_rating_${createdTime}_${r.reviewer?.id || 'guest'}`);
      items.push({
        source: 'Facebook Page',
        feedbackKind: 'recommendation',
        sourceReviewId: `fb_rating:${storyId}`,
        externalPostId: r.open_graph_story?.id ? String(r.open_graph_story.id) : null,
        permalink: `https://www.facebook.com/${pageId}/reviews`,
        authorName: String(r.reviewer?.name || 'Facebook Guest').slice(0, 160),
        rating: numericRating,
        comment: (reviewText || fallbackText).slice(0, 4000),
        reviewDate: createdTime.slice(0, 10),
        locationName: pageName || pageId,
        existingReplyText: null,
        existingReplyAt: null,
      });
    }
  } else if (ratingsRes.tokenExpired) {
    tokenExpired = true;
    errors.push(formatMetaTokenExpiredMessage(ratingsRes.json?.error?.message));
  } else {
    const gaps = detectMetaPermissionGap(ratingsRes.json?.error, ['pages_read_user_content']);
    missingPermissions.push(...gaps);
    errors.push(
      `Facebook ratings: ${String(ratingsRes.json?.error?.message || `HTTP ${ratingsRes.status}`).slice(0, 200)}`
    );
  }

  // 2. Facebook Page Post Comments (/{pageId}/feed?fields=...,comments)
  if (!tokenExpired) {
    const feedUrl = new URL(`${META_GRAPH_BASE}/${encodeURIComponent(pageId)}/feed`);
    feedUrl.searchParams.set(
      'fields',
      'id,message,permalink_url,created_time,comments.limit(25){id,from{id,name},message,created_time,comments.limit(5){id,from{id,name},message,created_time}}'
    );
    feedUrl.searchParams.set('limit', '15');
    feedUrl.searchParams.set('access_token', pageToken);

    const feedRes = await fetchJsonWithBackoff(feedUrl.toString(), { method: 'GET' }, fetchImpl);
    if (feedRes.ok) {
      const posts = Array.isArray(feedRes.json?.data) ? feedRes.json.data : [];
      for (const post of posts) {
        const postId = String(post.id || '');
        const permalink = post.permalink_url ? String(post.permalink_url) : null;
        const comments = Array.isArray(post.comments?.data) ? post.comments.data : [];
        for (const c of comments) {
          const message = String(c.message || '').trim();
          if (!message) continue;
          // Skip Page's own comments
          if (c.from?.id && String(c.from.id) === String(pageId)) continue;
          const replies = Array.isArray(c.comments?.data) ? c.comments.data : [];
          const ownReply = replies.find((rep: any) => rep.from?.id && String(rep.from.id) === String(pageId));

          items.push({
            source: 'Facebook Page',
            feedbackKind: 'comment',
            sourceReviewId: `fb_comment:${String(c.id)}`,
            externalPostId: postId || null,
            permalink,
            authorName: String(c.from?.name || 'Facebook User').slice(0, 160),
            rating: 3, // Neutral default for comments; Gemini AI classifies actual sentiment
            comment: message.slice(0, 4000),
            reviewDate: String(c.created_time || post.created_time || new Date().toISOString()).slice(0, 10),
            locationName: pageName || pageId,
            existingReplyText: ownReply?.message ? String(ownReply.message) : null,
            existingReplyAt: ownReply?.created_time ? String(ownReply.created_time) : null,
          });
        }
      }
    } else if (feedRes.tokenExpired) {
      tokenExpired = true;
      errors.push(formatMetaTokenExpiredMessage(feedRes.json?.error?.message));
    } else {
      const gaps = detectMetaPermissionGap(feedRes.json?.error, ['pages_read_engagement']);
      missingPermissions.push(...gaps);
      errors.push(
        `Facebook comments: ${String(feedRes.json?.error?.message || `HTTP ${feedRes.status}`).slice(0, 200)}`
      );
    }
  }

  const dedupedGaps = Array.from(new Set(missingPermissions));
  if (tokenExpired) {
    return {
      platform: 'facebook',
      status: 'token_expired',
      items,
      tokenExpired: true,
      missingPermissions: dedupedGaps,
      errorMessage: errors.join(' | ') || 'Facebook access token expired.',
      accountIdentity: pageName || pageId,
    };
  }

  if (errors.length > 0 && items.length === 0) {
    return {
      platform: 'facebook',
      status: dedupedGaps.length > 0 ? 'permission_missing' : 'error',
      items: [],
      tokenExpired: false,
      missingPermissions: dedupedGaps,
      errorMessage: errors.join(' | '),
      accountIdentity: pageName || pageId,
    };
  }

  return {
    platform: 'facebook',
    status: errors.length > 0 ? 'partial' : 'success',
    items,
    tokenExpired: false,
    missingPermissions: dedupedGaps,
    errorMessage: errors.length > 0 ? errors.join(' | ') : null,
    accountIdentity: pageName || pageId,
  };
}

export async function syncInstagramFeedbackFromApi(params: {
  metaVault: MetaVaultBundle;
  fetchImpl?: FetchFn;
}): Promise<PlatformFeedbackSyncResult> {
  const fetchImpl = params.fetchImpl || fetch;
  const effectiveToken = params.metaVault.pageAccessToken || params.metaVault.accessToken;

  if (!effectiveToken) {
    return {
      platform: 'instagram',
      status: 'unavailable',
      items: [],
      tokenExpired: false,
      missingPermissions: ['instagram_basic', 'instagram_manage_comments'],
      errorMessage:
        'Instagram Business is not connected. Connect Meta OAuth or save a permanent System User token in Channel Connections.',
      accountIdentity: params.metaVault.instagramHandle || params.metaVault.instagramBusinessId || null,
    };
  }

  let igId = params.metaVault.instagramBusinessId || null;
  let igHandle = params.metaVault.instagramHandle || null;
  let tokenToUse = params.metaVault.pageAccessToken || params.metaVault.accessToken || null;

  if (!igId) {
    const discovered = await discoverMetaIdentitiesFromToken(params.metaVault, fetchImpl);
    if (discovered.tokenExpired) {
      return {
        platform: 'instagram',
        status: 'token_expired',
        items: [],
        tokenExpired: true,
        missingPermissions: [],
        errorMessage: formatMetaTokenExpiredMessage(discovered.errorMessage),
        accountIdentity: igHandle || null,
      };
    }
    igId = discovered.instagramBusinessId || igId;
    igHandle = discovered.instagramHandle || igHandle;
    tokenToUse = discovered.pageAccessToken || tokenToUse;
  }

  if (!igId || !tokenToUse) {
    return {
      platform: 'instagram',
      status: 'unavailable',
      items: [],
      tokenExpired: false,
      missingPermissions: ['instagram_basic', 'instagram_manage_comments'],
      errorMessage:
        'No Instagram Business Account ID linked to your Meta Page. Link Instagram to your Facebook Page and re-sync in Meta Accounts.',
      accountIdentity: igHandle || null,
    };
  }

  const items: SyncedExternalFeedbackItem[] = [];
  const errors: string[] = [];
  const missingPermissions: string[] = [];
  let tokenExpired = false;
  const normalizedOwnHandle = String(igHandle || '').replace(/^@/, '').toLowerCase();

  // 1. Instagram Media Comments
  const mediaUrl = new URL(`${META_GRAPH_BASE}/${encodeURIComponent(igId)}/media`);
  mediaUrl.searchParams.set(
    'fields',
    'id,caption,timestamp,permalink,comments.limit(25){id,username,text,timestamp,replies.limit(5){id,text,timestamp,username}}'
  );
  mediaUrl.searchParams.set('limit', '15');
  mediaUrl.searchParams.set('access_token', tokenToUse);

  const mediaRes = await fetchJsonWithBackoff(mediaUrl.toString(), { method: 'GET' }, fetchImpl);
  if (mediaRes.ok) {
    const posts = Array.isArray(mediaRes.json?.data) ? mediaRes.json.data : [];
    for (const post of posts) {
      const postId = String(post.id || '');
      const permalink = post.permalink ? String(post.permalink) : null;
      const comments = Array.isArray(post.comments?.data) ? post.comments.data : [];
      for (const c of comments) {
        const text = String(c.text || '').trim();
        if (!text) continue;
        const username = String(c.username || 'Instagram Guest').trim();
        if (normalizedOwnHandle && username.toLowerCase() === normalizedOwnHandle) continue;

        const replies = Array.isArray(c.replies?.data) ? c.replies.data : [];
        const ownReply = replies.find(
          (rep: any) =>
            normalizedOwnHandle &&
            String(rep.username || '').replace(/^@/, '').toLowerCase() === normalizedOwnHandle
        );

        items.push({
          source: 'Instagram',
          feedbackKind: 'comment',
          sourceReviewId: `ig_comment:${String(c.id)}`,
          externalPostId: postId || null,
          permalink,
          authorName: username.startsWith('@') ? username : `@${username}`,
          rating: 3,
          comment: text.slice(0, 4000),
          reviewDate: String(c.timestamp || post.timestamp || new Date().toISOString()).slice(0, 10),
          locationName: igHandle || igId,
          existingReplyText: ownReply?.text ? String(ownReply.text) : null,
          existingReplyAt: ownReply?.timestamp ? String(ownReply.timestamp) : null,
        });
      }
    }
  } else if (mediaRes.tokenExpired) {
    tokenExpired = true;
    errors.push(formatMetaTokenExpiredMessage(mediaRes.json?.error?.message));
  } else {
    const gaps = detectMetaPermissionGap(mediaRes.json?.error, ['instagram_basic', 'instagram_manage_comments']);
    missingPermissions.push(...gaps);
    errors.push(
      `Instagram comments: ${String(mediaRes.json?.error?.message || `HTTP ${mediaRes.status}`).slice(0, 200)}`
    );
  }

  // 2. Instagram Tagged Posts / Mentions (/{igId}/tags)
  if (!tokenExpired) {
    const tagsUrl = new URL(`${META_GRAPH_BASE}/${encodeURIComponent(igId)}/tags`);
    tagsUrl.searchParams.set('fields', 'id,caption,username,timestamp,permalink');
    tagsUrl.searchParams.set('limit', '15');
    tagsUrl.searchParams.set('access_token', tokenToUse);

    const tagsRes = await fetchJsonWithBackoff(tagsUrl.toString(), { method: 'GET' }, fetchImpl);
    if (tagsRes.ok) {
      const tags = Array.isArray(tagsRes.json?.data) ? tagsRes.json.data : [];
      for (const t of tags) {
        const caption = String(t.caption || '').trim();
        if (!caption) continue;
        const username = String(t.username || 'Instagram Guest').trim();
        items.push({
          source: 'Instagram',
          feedbackKind: 'mention',
          sourceReviewId: `ig_mention:${String(t.id)}`,
          externalPostId: String(t.id),
          permalink: t.permalink ? String(t.permalink) : null,
          authorName: username.startsWith('@') ? username : `@${username}`,
          rating: 4,
          comment: caption.slice(0, 4000),
          reviewDate: String(t.timestamp || new Date().toISOString()).slice(0, 10),
          locationName: igHandle || igId,
          existingReplyText: null,
          existingReplyAt: null,
        });
      }
    } else if (tagsRes.tokenExpired) {
      tokenExpired = true;
      errors.push(formatMetaTokenExpiredMessage(tagsRes.json?.error?.message));
    } else {
      // Tags endpoint is optional in some app review configurations; log partial notice without wiping comments
      const gaps = detectMetaPermissionGap(tagsRes.json?.error, ['instagram_basic']);
      missingPermissions.push(...gaps);
      errors.push(
        `Instagram mentions: ${String(tagsRes.json?.error?.message || `HTTP ${tagsRes.status}`).slice(0, 180)}`
      );
    }
  }

  const dedupedGaps = Array.from(new Set(missingPermissions));
  if (tokenExpired) {
    return {
      platform: 'instagram',
      status: 'token_expired',
      items,
      tokenExpired: true,
      missingPermissions: dedupedGaps,
      errorMessage: errors.join(' | ') || 'Instagram access token expired.',
      accountIdentity: igHandle || igId,
    };
  }

  if (errors.length > 0 && items.length === 0) {
    return {
      platform: 'instagram',
      status: dedupedGaps.length > 0 ? 'permission_missing' : 'error',
      items: [],
      tokenExpired: false,
      missingPermissions: dedupedGaps,
      errorMessage: errors.join(' | '),
      accountIdentity: igHandle || igId,
    };
  }

  return {
    platform: 'instagram',
    status: errors.length > 0 ? 'partial' : 'success',
    items,
    tokenExpired: false,
    missingPermissions: dedupedGaps,
    errorMessage: errors.length > 0 ? errors.join(' | ') : null,
    accountIdentity: igHandle || igId,
  };
}

export async function publishReplyToOriginPlatform(params: {
  review: Pick<ReviewItem, 'source' | 'sourceReviewId' | 'feedbackKind'>;
  destinationPlatform: string;
  replyText: string;
  googleAccessToken?: string | null;
  googleTokenExpired?: boolean;
  metaVault?: MetaVaultBundle | null;
  fetchImpl?: FetchFn;
}): Promise<PlatformReplyPublishResult> {
  const fetchImpl = params.fetchImpl || fetch;
  const dest = String(params.destinationPlatform || params.review.source || '').toLowerCase();
  const sourceReviewId = String(params.review.sourceReviewId || '').trim();

  // 1. Google Business Profile
  if (dest.includes('google')) {
    if (!params.googleAccessToken || params.googleTokenExpired) {
      return {
        published: false,
        httpStatus: 401,
        providerPublishId: null,
        providerResponse: '',
        manualCopyAvailable: true,
        tokenExpired: Boolean(params.googleTokenExpired),
        missingPermissions: params.googleAccessToken ? [] : ['https://www.googleapis.com/auth/business.manage'],
        errorMessage: params.googleTokenExpired
          ? 'Google Business Profile OAuth2 token has expired. Reconnect with Google or use Copy & Mark Replied.'
          : 'Google Business Profile OAuth2 is not connected.',
      };
    }
    if (!sourceReviewId || !sourceReviewId.includes('reviews/')) {
      return {
        published: false,
        httpStatus: 409,
        providerPublishId: null,
        providerResponse: '',
        manualCopyAvailable: true,
        tokenExpired: false,
        missingPermissions: [],
        errorMessage:
          'This review does not have an official Google Business review resource ID (manual/local record). Use Copy & Mark Manual Reply.',
      };
    }

    const res = await fetchJsonWithBackoff(
      `https://mybusiness.googleapis.com/v4/${sourceReviewId}/reply`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${params.googleAccessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ comment: params.replyText }),
      },
      fetchImpl
    );

    if (!res.ok) {
      const formatted = formatGbpV4ApiError(res.json?.error?.message || res.rawText, res.status, 'GBP Reply API');
      return {
        published: false,
        httpStatus: res.status || 502,
        providerPublishId: null,
        providerResponse: formatted.message,
        manualCopyAvailable: true,
        tokenExpired: res.tokenExpired,
        missingPermissions: formatted.isV4ApiDisabled
          ? ['mybusiness.googleapis.com']
          : res.status === 403
            ? ['https://www.googleapis.com/auth/business.manage']
            : [],
        errorMessage: formatted.message,
      };
    }

    return {
      published: true,
      httpStatus: res.status || 200,
      providerPublishId: sourceReviewId,
      providerResponse: res.rawText.slice(0, 900) || 'GBP HTTP 200 OK',
      manualCopyAvailable: false,
      tokenExpired: false,
      missingPermissions: [],
      errorMessage: null,
    };
  }

  // 2. Facebook Page Comments (Note: Meta Graph API does not allow API replies to Page Recommendations)
  if (dest.includes('facebook')) {
    if (params.review.feedbackKind === 'recommendation' || sourceReviewId.startsWith('fb_rating:')) {
      return {
        published: false,
        httpStatus: 409,
        providerPublishId: null,
        providerResponse: '',
        manualCopyAvailable: true,
        tokenExpired: false,
        missingPermissions: [],
        errorMessage:
          'Meta Graph API does not support direct API replies to Facebook Page Recommendations. Copy the approved response and reply directly on your Facebook Page.',
      };
    }

    const commentId = sourceReviewId.replace(/^fb_comment:/, '');
    if (!commentId) {
      return {
        published: false,
        httpStatus: 409,
        providerPublishId: null,
        providerResponse: '',
        manualCopyAvailable: true,
        tokenExpired: false,
        missingPermissions: [],
        errorMessage: 'Missing Facebook comment ID for direct API reply. Use Copy & Mark Manual Reply.',
      };
    }

    const pageToken = params.metaVault?.pageAccessToken || params.metaVault?.accessToken || null;
    if (!pageToken) {
      return {
        published: false,
        httpStatus: 401,
        providerPublishId: null,
        providerResponse: '',
        manualCopyAvailable: true,
        tokenExpired: false,
        missingPermissions: ['pages_manage_engagement'],
        errorMessage: 'Facebook Page Access Token is not configured. Reconnect Meta in Channel Connections.',
      };
    }

    const url = new URL(`${META_GRAPH_BASE}/${encodeURIComponent(commentId)}/comments`);
    url.searchParams.set('access_token', pageToken);
    const res = await fetchJsonWithBackoff(
      url.toString(),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: params.replyText }),
      },
      fetchImpl
    );

    if (!res.ok) {
      const gaps = detectMetaPermissionGap(res.json?.error, ['pages_manage_engagement']);
      const msg = res.tokenExpired
        ? formatMetaTokenExpiredMessage(res.json?.error?.message)
        : `Facebook Reply API HTTP ${res.status}: ${String(res.json?.error?.message || res.rawText).slice(0, 260)}`;
      return {
        published: false,
        httpStatus: res.status || 502,
        providerPublishId: null,
        providerResponse: msg,
        manualCopyAvailable: true,
        tokenExpired: res.tokenExpired,
        missingPermissions: gaps,
        errorMessage: msg,
      };
    }

    return {
      published: true,
      httpStatus: res.status || 200,
      providerPublishId: String(res.json?.id || commentId),
      providerResponse: res.rawText.slice(0, 900) || 'Facebook Graph API 200 OK',
      manualCopyAvailable: false,
      tokenExpired: false,
      missingPermissions: [],
      errorMessage: null,
    };
  }

  // 3. Instagram Business Comments
  if (dest.includes('instagram')) {
    if (params.review.feedbackKind === 'mention' || sourceReviewId.startsWith('ig_mention:')) {
      return {
        published: false,
        httpStatus: 409,
        providerPublishId: null,
        providerResponse: '',
        manualCopyAvailable: true,
        tokenExpired: false,
        missingPermissions: [],
        errorMessage:
          'Instagram tagged post mentions cannot be replied to via comment reply endpoint without a comment ID. Copy the approved response and reply on Instagram.',
      };
    }

    const commentId = sourceReviewId.replace(/^ig_comment:/, '');
    if (!commentId) {
      return {
        published: false,
        httpStatus: 409,
        providerPublishId: null,
        providerResponse: '',
        manualCopyAvailable: true,
        tokenExpired: false,
        missingPermissions: [],
        errorMessage: 'Missing Instagram comment ID for direct API reply. Use Copy & Mark Manual Reply.',
      };
    }

    const igToken = params.metaVault?.pageAccessToken || params.metaVault?.accessToken || null;
    if (!igToken) {
      return {
        published: false,
        httpStatus: 401,
        providerPublishId: null,
        providerResponse: '',
        manualCopyAvailable: true,
        tokenExpired: false,
        missingPermissions: ['instagram_manage_comments'],
        errorMessage: 'Instagram Meta token is not configured. Reconnect Meta in Channel Connections.',
      };
    }

    const url = new URL(`${META_GRAPH_BASE}/${encodeURIComponent(commentId)}/replies`);
    url.searchParams.set('access_token', igToken);
    const res = await fetchJsonWithBackoff(
      url.toString(),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: params.replyText }),
      },
      fetchImpl
    );

    if (!res.ok) {
      const gaps = detectMetaPermissionGap(res.json?.error, ['instagram_manage_comments']);
      const msg = res.tokenExpired
        ? formatMetaTokenExpiredMessage(res.json?.error?.message)
        : `Instagram Reply API HTTP ${res.status}: ${String(res.json?.error?.message || res.rawText).slice(0, 260)}`;
      return {
        published: false,
        httpStatus: res.status || 502,
        providerPublishId: null,
        providerResponse: msg,
        manualCopyAvailable: true,
        tokenExpired: res.tokenExpired,
        missingPermissions: gaps,
        errorMessage: msg,
      };
    }

    return {
      published: true,
      httpStatus: res.status || 200,
      providerPublishId: String(res.json?.id || commentId),
      providerResponse: res.rawText.slice(0, 900) || 'Instagram Graph API 200 OK',
      manualCopyAvailable: false,
      tokenExpired: false,
      missingPermissions: [],
      errorMessage: null,
    };
  }

  return {
    published: false,
    httpStatus: 409,
    providerPublishId: null,
    providerResponse: '',
    manualCopyAvailable: true,
    tokenExpired: false,
    missingPermissions: [],
    errorMessage: `Direct API reply publishing is not supported for '${params.destinationPlatform}'. Use Copy & Mark Manual Reply after posting on the portal.`,
  };
}

export function verifyMetaFeedbackSignature(
  rawBody: Buffer | string | undefined,
  signatureHeader: string | undefined,
  appSecret: string | undefined
): boolean {
  if (!appSecret) return true; // If META_APP_SECRET is not configured, cannot verify HMAC
  if (!rawBody || !signatureHeader) return false;
  const expected =
    'sha256=' +
    crypto
      .createHmac('sha256', appSecret)
      .update(typeof rawBody === 'string' ? Buffer.from(rawBody) : rawBody)
      .digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signatureHeader));
  } catch {
    return false;
  }
}

export function parseMetaFeedbackWebhookEvents(payload: any): ParsedMetaWebhookFeedbackEvent[] {
  const events: ParsedMetaWebhookFeedbackEvent[] = [];
  if (!payload || !Array.isArray(payload.entry)) return events;
  const objectType = String(payload.object || '').toLowerCase();

  for (const entry of payload.entry) {
    const pageOrAccountId = entry?.id ? String(entry.id) : null;
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const field = String(change?.field || '').toLowerCase();
      const val = change?.value || {};
      const nowDate = new Date().toISOString().slice(0, 10);

      const verb = String(val.verb || 'add').toLowerCase();
      if (objectType === 'page' && field === 'feed' && val.item === 'comment' && (verb === 'add' || verb === 'edited')) {
        const message = String(val.message || '').trim();
        if (!message) continue;
        events.push({
          platform: 'facebook',
          feedbackKind: 'comment',
          sourceReviewId: `fb_comment:${String(val.comment_id || `${entry.id}_${val.created_time || Date.now()}`)}`,
          externalPostId: val.post_id ? String(val.post_id) : null,
          authorName: String(val.from?.name || 'Facebook User').slice(0, 160),
          rating: 3,
          comment: message.slice(0, 4000),
          reviewDate: val.created_time
            ? new Date(Number(val.created_time) * 1000).toISOString().slice(0, 10)
            : nowDate,
          pageOrAccountId,
        });
      } else if (objectType === 'page' && field === 'ratings') {
        const text = String(val.review_text || '').trim();
        const rec = String(val.recommendation_type || '').toLowerCase();
        const rating =
          typeof val.rating === 'number'
            ? Math.max(1, Math.min(5, Math.round(val.rating)))
            : rec === 'positive'
              ? 5
              : rec === 'negative'
                ? 1
                : 3;
        events.push({
          platform: 'facebook',
          feedbackKind: 'recommendation',
          sourceReviewId: `fb_rating:${String(val.open_graph_story_id || val.reviewer_id || Date.now())}`,
          externalPostId: val.open_graph_story_id ? String(val.open_graph_story_id) : null,
          authorName: String(val.reviewer_name || 'Facebook Guest').slice(0, 160),
          rating,
          comment: (text || (rec === 'positive' ? 'Recommended this Page.' : 'Page rating submitted.')).slice(0, 4000),
          reviewDate: nowDate,
          pageOrAccountId,
        });
      } else if (objectType === 'instagram' && (field === 'comments' || field === 'mentions')) {
        const text = String(val.text || '').trim();
        if (!text) continue;
        const username = String(val.from?.username || val.username || 'Instagram Guest');
        events.push({
          platform: 'instagram',
          feedbackKind: field === 'mentions' ? 'mention' : 'comment',
          sourceReviewId: `${field === 'mentions' ? 'ig_mention' : 'ig_comment'}:${String(val.id || val.comment_id || Date.now())}`,
          externalPostId: val.media?.id ? String(val.media.id) : val.media_id ? String(val.media_id) : null,
          authorName: username.startsWith('@') ? username : `@${username}`,
          rating: field === 'mentions' ? 4 : 3,
          comment: text.slice(0, 4000),
          reviewDate: nowDate,
          pageOrAccountId,
        });
      }
    }
  }
  return events;
}

export function buildPlatformConnectionDiagnostics(params: {
  sources: ReviewSourceItem[];
  googleCredDoc: Record<string, any> | null;
  googleLocationName: string | null;
  metaVault: MetaVaultBundle;
  webhookEndpoint: string;
}): PlatformConnectionDiagnostic[] {
  const byPlatform = new Map(params.sources.map((s) => [s.platform, s]));
  const gbpSource = byPlatform.get('google_business');
  const fbSource = byPlatform.get('facebook');
  const igSource = byPlatform.get('instagram');

  const googleExpired = Boolean(
    params.googleCredDoc?.expiresAt &&
      Number.isFinite(Date.parse(params.googleCredDoc.expiresAt)) &&
      Date.parse(params.googleCredDoc.expiresAt) <= Date.now()
  );
  const metaExpired = Boolean(
    params.metaVault.expiresAt &&
      !params.metaVault.pageAccessToken &&
      Number.isFinite(Date.parse(params.metaVault.expiresAt)) &&
      Date.parse(params.metaVault.expiresAt) <= Date.now()
  );

  const mapStatus = (
    raw?: ReviewSourceItem['connectionStatus'],
    hasCred?: boolean,
    isExp?: boolean
  ): PlatformConnectionDiagnostic['status'] => {
    if (!hasCred) return 'not_connected';
    if (isExp || raw === 'Expired') return 'expired';
    if (raw === 'Error') return 'error';
    if (raw === 'Not Connected') return 'not_connected';
    return 'connected';
  };

  const inferMissingFromError = (err?: string | null, defaults: string[] = []): string[] => {
    if (!err) return [];
    const found: string[] = [];
    if (/mybusiness\.googleapis\.com/i.test(err)) found.push('mybusiness.googleapis.com (Google Cloud API)');
    const scopes = err.match(/\b(pages_[a-z_]+|instagram_[a-z_]+|business\.manage)\b/gi);
    if (scopes) found.push(...scopes);
    if (/permission|missing scope|not authorized/i.test(err) && found.length === 0) {
      found.push(...defaults);
    }
    return Array.from(new Set(found));
  };

  const hasGoogleCred = Boolean(params.googleCredDoc);
  const gbpStatus = mapStatus(gbpSource?.connectionStatus, hasGoogleCred, googleExpired);
  const hasMetaCred = Boolean(params.metaVault.accessToken || params.metaVault.pageAccessToken);
  const fbStatus = mapStatus(fbSource?.connectionStatus, hasMetaCred, metaExpired);
  const igStatus = mapStatus(igSource?.connectionStatus, hasMetaCred, metaExpired);

  return [
    {
      platform: 'google_business',
      label: 'Google Business Profile',
      status: gbpStatus,
      accountIdentity: gbpSource?.accountIdentity || params.googleLocationName || null,
      tokenType: hasGoogleCred ? 'Google OAuth2 (+ Refresh)' : null,
      tokenExpiresAt: params.googleCredDoc?.expiresAt || null,
      canSyncReviews: hasGoogleCred && Boolean(params.googleLocationName),
      canPublishReplies: hasGoogleCred && !googleExpired,
      replyCapabilityNote:
        'Direct API reply supported for synced GBP reviews via mybusiness.googleapis.com v4.',
      missingPermissions: !hasGoogleCred
        ? ['https://www.googleapis.com/auth/business.manage']
        : inferMissingFromError(gbpSource?.lastError, ['https://www.googleapis.com/auth/business.manage']),
      lastSyncAt: gbpSource?.lastSyncAt || null,
      lastError: gbpSource?.lastError || null,
      webhookSupported: false,
      webhookEndpoint: null,
    },
    {
      platform: 'facebook',
      label: 'Facebook Page (Reviews & Comments)',
      status: fbStatus,
      accountIdentity: params.metaVault.pageName || params.metaVault.pageId || fbSource?.accountIdentity || null,
      tokenType: params.metaVault.pageAccessToken
        ? 'Permanent Page / System User Token'
        : hasMetaCred
          ? 'Meta User OAuth Token'
          : null,
      tokenExpiresAt: params.metaVault.pageAccessToken ? null : params.metaVault.expiresAt || null,
      canSyncReviews: hasMetaCred && !metaExpired,
      canPublishReplies: hasMetaCred && !metaExpired,
      replyCapabilityNote:
        'Direct API reply supported for Facebook Post Comments (pages_manage_engagement). Facebook Page Recommendations require Copy & Reply on Page (Meta Graph API limitation).',
      missingPermissions: !hasMetaCred
        ? ['pages_read_user_content', 'pages_read_engagement', 'pages_manage_engagement']
        : inferMissingFromError(fbSource?.lastError, ['pages_read_user_content', 'pages_read_engagement']),
      lastSyncAt: fbSource?.lastSyncAt || null,
      lastError: fbSource?.lastError || null,
      webhookSupported: true,
      webhookEndpoint: params.webhookEndpoint,
    },
    {
      platform: 'instagram',
      label: 'Instagram Business (Comments & Mentions)',
      status: igStatus,
      accountIdentity:
        params.metaVault.instagramHandle || params.metaVault.instagramBusinessId || igSource?.accountIdentity || null,
      tokenType: params.metaVault.pageAccessToken
        ? 'Permanent Page / System User Token'
        : hasMetaCred
          ? 'Meta User OAuth Token'
          : null,
      tokenExpiresAt: params.metaVault.pageAccessToken ? null : params.metaVault.expiresAt || null,
      canSyncReviews: hasMetaCred && !metaExpired,
      canPublishReplies: hasMetaCred && !metaExpired,
      replyCapabilityNote:
        'Direct API reply supported for Instagram post comments (instagram_manage_comments). Tagged mentions require Copy & Reply on Instagram.',
      missingPermissions: !hasMetaCred
        ? ['instagram_basic', 'instagram_manage_comments']
        : inferMissingFromError(igSource?.lastError, ['instagram_basic', 'instagram_manage_comments']),
      lastSyncAt: igSource?.lastSyncAt || null,
      lastError: igSource?.lastError || null,
      webhookSupported: true,
      webhookEndpoint: params.webhookEndpoint,
    },
  ];
}
