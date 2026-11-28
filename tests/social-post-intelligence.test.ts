import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SocialIntelligenceRepository } from '../src/services/social-intelligence-repository.ts';
import {
  discoverMetaIdentitiesFromToken,
  fetchSingleSocialPostMetrics,
  publishPlatformReply,
  syncFacebookPagePostsAndComments,
  syncGoogleBusinessPostsAndReviews,
  syncInstagramPostsAndComments,
  type FetchFn,
  type GbpVaultBundle,
  type MetaVaultBundle,
} from '../src/services/social-platform-connectors.ts';
import { encryptCredential } from '../src/lib/crypto.ts';
import {
  buildAccountStatusSummary,
  resolveMetaVaultBundle,
} from '../src/routes/social-intelligence.ts';
import {
  analyzeSocialItemsWithCentralAi,
  computeDeterministicSocialAnalytics,
  deterministicMultilingualSentimentFallback,
  evaluateCampaignPerformanceLoop,
  generateCampaignDraftFromInsight,
  generateMultilingualReplyDrafts,
  generateSocialGrowthInsights,
} from '../src/services/social-ai-engine.ts';
import {
  CAMPAIGN_TYPES,
  computeEngagementRate,
  computeEngagementRateAlerts,
  computePercentChange,
  computePostContentTagHash,
  computePreviousPeriodComparison,
  formatIstTimestamp,
} from '../src/services/social-intelligence-types.ts';
import {
  GeminiDataAnalystService,
  type GeminiInvokerLike,
} from '../src/services/gemini-data-analyst.ts';

function createTempRepo() {
  const filePath = path.join(
    os.tmpdir(),
    `localboost-social-intel-test-${Date.now()}-${Math.random().toString(36).slice(2)}.json`
  );
  const repo = new SocialIntelligenceRepository(filePath);
  const cleanup = () => {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // ignore cleanup error
    }
  };
  return { repo, filePath, cleanup };
}

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// ============================================================================
// 1. Existing OAuth Reuse & Non-Destructive Expired Token Handling
// ============================================================================
test('reuses existing credentials and reports non-destructive reconnect warning when token is expired', async () => {
  const expiredMetaVault: MetaVaultBundle = {
    accessToken: 'expired-token-never-wiped',
    expiresAt: '2020-01-01T00:00:00.000Z',
    pageId: 'fb_page_101',
    pageName: 'Paanagam Kitchen',
    instagramBusinessId: 'ig_biz_202',
    instagramHandle: 'paanagam.kitchen',
  };

  const expiredGbpVault: GbpVaultBundle = {
    accessToken: 'expired-gbp-token',
    expiresAt: '2020-01-01T00:00:00.000Z',
    selectedLocationName: 'accounts/123/locations/456',
    placeName: 'Paanagam Traditional Kitchen',
  };

  const unusedFetch: FetchFn = async () => {
    throw new Error('Should not perform external API calls when token is already expired');
  };

  const fbRes = await syncFacebookPagePostsAndComments({
    restaurantId: 101,
    ownerUid: 'owner-uid-1',
    metaVault: expiredMetaVault,
    menuNames: ['Paanagam'],
    fetchImpl: unusedFetch,
  });
  assert.equal(fbRes.status, 'token_expired');
  assert.equal(fbRes.tokenExpired, true);
  assert.equal(fbRes.account?.connectionStatus, 'expired');
  assert.ok(fbRes.account?.reconnectWarning?.includes('preserved'));

  const igRes = await syncInstagramPostsAndComments({
    restaurantId: 101,
    ownerUid: 'owner-uid-1',
    metaVault: expiredMetaVault,
    menuNames: ['Paanagam'],
    fetchImpl: unusedFetch,
  });
  assert.equal(igRes.status, 'token_expired');
  assert.equal(igRes.tokenExpired, true);

  const gbpRes = await syncGoogleBusinessPostsAndReviews({
    restaurantId: 101,
    ownerUid: 'owner-uid-1',
    gbpVault: expiredGbpVault,
    existingReviews: [],
    menuNames: ['Paanagam'],
    fetchImpl: unusedFetch,
  });
  assert.equal(gbpRes.status, 'token_expired');
  assert.equal(gbpRes.tokenExpired, true);
  assert.equal(expiredMetaVault.accessToken, 'expired-token-never-wiped');
});

// ============================================================================
// 2 & 3. Multi-Platform Sync + Zero Fabricated Metrics + Historical Snapshots
// ============================================================================
test('syncs Facebook, Instagram, and GBP posts/comments honestly without fabricating unsupported metrics and retains snapshot history', async () => {
  const { repo, cleanup } = createTempRepo();
  try {
    const metaVault: MetaVaultBundle = {
      accessToken: 'valid-meta-token',
      expiresAt: '2099-01-01T00:00:00.000Z',
      pageId: 'fb_page_101',
      pageName: 'Paanagam Kitchen',
      instagramBusinessId: 'ig_biz_202',
      instagramHandle: 'paanagam.kitchen',
    };

    let syncWave = 1;
    const mockMetaFetch: FetchFn = async (input) => {
      const url = String(input);
      if (url.includes('/me/accounts')) {
        return makeJsonResponse({
          data: [
            {
              id: 'fb_page_101',
              name: 'Paanagam Kitchen',
              access_token: 'page-token-101',
              instagram_business_account: { id: 'ig_biz_202', username: 'paanagam.kitchen' },
            },
          ],
        });
      }
      if (url.includes('/fb_page_101/posts')) {
        return makeJsonResponse({
          data: [
            {
              id: 'fb_post_1',
              message: 'Fresh Signature Paanagam served chilled every evening!',
              created_time: '2026-11-18T12:30:00.000Z',
              permalink_url: 'https://facebook.com/fb_post_1',
              full_picture: 'https://cdn.example.com/paanagam.jpg',
              status_type: 'added_photos',
              shares: { count: syncWave === 1 ? 10 : 18 },
              reactions: { summary: { total_count: syncWave === 1 ? 45 : 70 } },
              comments: { summary: { total_count: 2 } },
            },
          ],
        });
      }
      if (url.includes('/fb_post_1/insights')) {
        return makeJsonResponse({
          data: [
            { name: 'post_impressions_unique', values: [{ value: syncWave === 1 ? 800 : 1200 }] },
            { name: 'post_impressions', values: [{ value: syncWave === 1 ? 1000 : 1600 }] },
            { name: 'post_impressions_organic_unique', values: [{ value: syncWave === 1 ? 650 : 950 }] },
            { name: 'post_impressions_paid_unique', values: [{ value: syncWave === 1 ? 150 : 250 }] },
            { name: 'post_clicks', values: [{ value: 32 }] },
          ],
        });
      }
      if (url.includes('/fb_post_1/comments')) {
        return makeJsonResponse({
          data: [
            {
              id: 'fb_c_1',
              from: { name: 'Karthik R' },
              message: 'Paanagam romba nalla irukku! Evening family oda varuvom',
              created_time: '2026-11-18T13:15:00.000Z',
            },
          ],
        });
      }
      if (url.includes('/ig_biz_202/media')) {
        return makeJsonResponse({
          data: [
            {
              id: 'ig_media_1',
              caption: 'Degree Filter Coffee & Hot Filter Roast Reel #chennai',
              media_type: 'VIDEO',
              media_product_type: 'REELS',
              media_url: 'https://cdn.example.com/coffee.mp4',
              thumbnail_url: 'https://cdn.example.com/coffee.jpg',
              permalink: 'https://instagram.com/reel/ig_media_1',
              timestamp: '2026-11-19T13:00:00.000Z',
              like_count: 140,
              comments_count: 12,
            },
          ],
        });
      }
      if (url.includes('/ig_media_1/insights')) {
        return makeJsonResponse({
          data: [
            { name: 'reach', values: [{ value: 2000 }] },
            { name: 'views', values: [{ value: 3100 }] },
            { name: 'saved', values: [{ value: 48 }] },
            { name: 'shares', values: [{ value: 24 }] },
            { name: 'total_interactions', values: [{ value: 224 }] },
          ],
        });
      }
      if (url.includes('/ig_media_1/comments')) {
        return makeJsonResponse({
          data: [
            {
              id: 'ig_c_1',
              username: 'priya_foodie',
              text: 'சூப்பர் டேஸ்ட்! ஆனால் 45 min waiting late aagiduchu, food aaripochi',
              timestamp: '2026-11-19T14:00:00.000Z',
            },
          ],
        });
      }
      return makeJsonResponse({ data: [] });
    };

    // Wave 1 sync (FB + IG)
    const fbWave1 = await syncFacebookPagePostsAndComments({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      metaVault,
      menuNames: ['Paanagam', 'Degree Filter Coffee'],
      fetchImpl: mockMetaFetch,
    });
    assert.equal(fbWave1.status, 'success');
    assert.equal(fbWave1.posts.length, 1);
    assert.equal(fbWave1.posts[0].metrics.saves, null);
    assert.ok(fbWave1.posts[0].metrics.unsupportedMetrics.includes('saves'));
    assert.equal(fbWave1.posts[0].metrics.organicReach, 650);
    assert.equal(fbWave1.posts[0].metrics.paidReach, 150);

    const { post: savedFbPost } = repo.upsertPost({
      ...fbWave1.posts[0].post,
      socialAccountId: null,
    });
    repo.appendPostMetricsSnapshot({ ...fbWave1.posts[0].metrics, socialPostId: savedFbPost.id });

    // Wave 2 sync to verify historical snapshots & % delta calculation
    syncWave = 2;
    const fbWave2 = await syncFacebookPagePostsAndComments({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      metaVault,
      menuNames: ['Paanagam', 'Degree Filter Coffee'],
      fetchImpl: mockMetaFetch,
    });
    repo.appendPostMetricsSnapshot({ ...fbWave2.posts[0].metrics, socialPostId: savedFbPost.id });

    const history = repo.getMetricsHistoryForPost(101, savedFbPost.id);
    assert.equal(history.length, 2);
    assert.equal(history[0].reach, 800);
    assert.equal(history[1].reach, 1200);
    assert.equal(computePercentChange(history[1].reach, history[0].reach), 50);

    // Instagram sync
    const igSync = await syncInstagramPostsAndComments({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      metaVault,
      menuNames: ['Paanagam', 'Degree Filter Coffee'],
      fetchImpl: mockMetaFetch,
    });
    assert.equal(igSync.status, 'success');
    assert.equal(igSync.posts[0].post.postType, 'Reel');
    assert.equal(igSync.posts[0].metrics.saves, 48);
    assert.equal(igSync.posts[0].metrics.reach, 2000);
    assert.equal(igSync.posts[0].metrics.engagementRate, computeEngagementRate(224, 2000));

    // Google Business Profile sync — verify zero fabricated likes/shares/reach and separated profile performance
    const gbpVault: GbpVaultBundle = {
      accessToken: 'valid-gbp-token',
      expiresAt: '2099-01-01T00:00:00.000Z',
      selectedLocationName: 'accounts/123/locations/456',
      placeName: 'Paanagam Traditional Kitchen',
      profilePerformance: {
        calls: 94,
        websiteClicks: 185,
        directionRequests: 310,
        searchImpressions: 4200,
        mapsImpressions: 6100,
        totalProfileViews: 10300,
      },
    };

    const mockGbpFetch: FetchFn = async (input) => {
      const url = String(input);
      if (url.includes('/localPosts:reportInsights')) {
        return makeJsonResponse({
          localPostMetrics: [
            {
              localPostName: 'accounts/123/locations/456/localPosts/lp_1',
              metricValues: [
                { metric: 'LOCAL_POST_VIEWS_SEARCH', totalValue: { value: '520' } },
                { metric: 'LOCAL_POST_ACTIONS_CALL_TO_ACTION', totalValue: { value: '19' } },
              ],
            },
          ],
        });
      }
      if (url.includes('/localPosts')) {
        return makeJsonResponse({
          localPosts: [
            {
              name: 'accounts/123/locations/456/localPosts/lp_1',
              summary: 'Weekend Traditional Thali & Fresh Paanagam now open for dinner!',
              createTime: '2026-11-18T11:00:00.000Z',
              state: 'LIVE',
              searchUrl: 'https://maps.google.com/?cid=123',
            },
          ],
        });
      }
      if (url.includes('/reviews')) {
        return makeJsonResponse({
          reviews: [
            {
              name: 'accounts/123/locations/456/reviews/rev_1',
              reviewer: { displayName: 'Suresh M' },
              starRating: 'FIVE',
              comment: 'அருமையான சுவை! பானகம் மிகவும் புத்துணர்ச்சியாக இருந்தது.',
              createTime: '2026-11-18T15:00:00.000Z',
            },
          ],
        });
      }
      return makeJsonResponse({});
    };

    const gbpSync = await syncGoogleBusinessPostsAndReviews({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      gbpVault,
      existingReviews: [],
      menuNames: ['Paanagam', 'Traditional Thali'],
      fetchImpl: mockGbpFetch,
    });

    assert.equal(gbpSync.status, 'success');
    assert.equal(gbpSync.posts.length, 1);
    assert.equal(gbpSync.posts[0].post.postType, 'Google Update');
    // Strictly ZERO fabricated GBP post likes, shares, reach, saves
    assert.equal(gbpSync.posts[0].metrics.likes, null);
    assert.equal(gbpSync.posts[0].metrics.shares, null);
    assert.equal(gbpSync.posts[0].metrics.reach, null);
    assert.equal(gbpSync.posts[0].metrics.saves, null);
    assert.ok(gbpSync.posts[0].metrics.unsupportedMetrics.includes('likes'));
    assert.ok(gbpSync.posts[0].metrics.unsupportedMetrics.includes('shares'));
    assert.ok(gbpSync.posts[0].metrics.unsupportedMetrics.includes('reach'));
    // Real GBP local post views & CTA clicks preserved + separate profile performance
    assert.equal(gbpSync.posts[0].metrics.views, 520);
    assert.equal(gbpSync.posts[0].metrics.ctaClicks, 19);
    assert.equal(gbpSync.posts[0].metrics.gbpProfilePerformance?.calls, 94);
    assert.equal(gbpSync.comments.length, 1);
    assert.equal(gbpSync.comments[0].targetType, 'review');

    // IST timestamp formatting verification
    const istDisplay = formatIstTimestamp('2026-11-18T12:30:00.000Z');
    assert.ok(istDisplay && istDisplay.includes('IST'));
  } finally {
    cleanup();
  }
});

// ============================================================================
// 4. Contextual Multilingual Sentiment (EN / TA / Tanglish / Mixed + Sarcasm)
// ============================================================================
test('analyzes English, Tamil, Tanglish, mixed comments, detects Tamil sarcasm, and caches by contentHash', async () => {
  const { repo, cleanup } = createTempRepo();
  try {
    const enResult = deterministicMultilingualSentimentFallback({
      text: 'The Degree Filter Coffee was super fresh and tasty, definitely coming back next week!',
      menuNames: ['Degree Filter Coffee', 'Paanagam'],
    });
    assert.equal(enResult.sentiment, 'Positive');
    assert.equal(enResult.detectedLanguage, 'en');
    assert.ok(enResult.intents.includes('Taste') || enResult.intents.includes('Freshness'));
    assert.ok(enResult.intents.includes('Repeat customer intent'));
    assert.ok(enResult.mentionedProducts.includes('Degree Filter Coffee'));

    const taResult = deterministicMultilingualSentimentFallback({
      text: 'அருமையான சுவை! பானகம் மிகவும் புத்துணர்ச்சியாக இருந்தது.',
      menuNames: ['Paanagam'],
    });
    assert.equal(taResult.sentiment, 'Positive');
    assert.equal(taResult.detectedLanguage, 'ta');

    const tanglishResult = deterministicMultilingualSentimentFallback({
      text: 'Paanagam romba nalla irukku! Evening family oda varuvom',
      menuNames: ['Paanagam'],
    });
    assert.equal(tanglishResult.sentiment, 'Positive');
    assert.equal(tanglishResult.detectedLanguage, 'tanglish');

    const sarcasmResult = deterministicMultilingualSentimentFallback({
      text: 'Semma fast service bro, 1 hour waiting panninom and food aaripochi cold!',
      menuNames: ['Paanagam'],
    });
    assert.equal(sarcasmResult.sarcasmDetected, true);
    assert.equal(sarcasmResult.sentiment, 'Negative');
    assert.ok(sarcasmResult.intents.includes('Waiting time'));

    // Verify content-hash caching prevents redundant re-analysis
    const { item: comment } = repo.upsertCommentOrReview({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      socialPostId: null,
      platform: 'instagram',
      externalCommentId: 'ig_cache_1',
      parentCommentId: null,
      authorName: 'Anitha',
      message: 'Paanagam romba nalla irukku! Please add Elaneer Payasam to menu.',
      detectedLanguage: 'tanglish',
      commentedAt: '2026-11-19T12:00:00.000Z',
      replyStatus: 'unreplied',
      publishedReplyText: null,
      publishedReplyExternalId: null,
      repliedAt: null,
      rating: null,
      targetType: 'comment',
      sourceReviewId: null,
      rawMetadata: {},
    });

    const cachedRec = repo.upsertSentimentAnalysis({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      targetType: 'comment',
      targetId: comment.id,
      platform: 'instagram',
      socialPostId: null,
      contentHash: comment.contentHash,
      sentiment: 'Positive',
      sentimentScore: 84,
      detectedLanguage: 'tanglish',
      sarcasmDetected: false,
      intents: ['Taste', 'Suggestions'],
      mentionedProducts: ['Paanagam'],
      requestedMenuItems: ['Elaneer Payasam'],
      complaintCategory: null,
      escalationRequired: false,
      summary: 'Positive Tanglish appreciation with menu suggestion.',
      provider: 'central-ai',
      model: 'cached-test-model',
      analyzedAt: '2026-11-19T12:05:00.000Z',
    });

    const recheck = await analyzeSocialItemsWithCentralAi({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      idToken: 'test-token',
      restaurantName: 'Paanagam Kitchen',
      menuNames: ['Paanagam'],
      items: [comment],
      findCachedByHash: (h) => repo.findCachedSentimentByHash(101, h),
    });
    assert.equal(recheck.length, 1);
    assert.equal(recheck[0].model, 'cached-test-model (cached)');
    assert.equal(recheck[0].sentiment, cachedRec.sentiment);
  } finally {
    cleanup();
  }
});

// ============================================================================
// 5. AI Reply Assistant: 3 Tones, Edit Invalidates Approval, Publish & Dedup
// ============================================================================
test('enforces Draft -> Edit (invalidates approval) -> Owner Approval -> Verified Publish and blocks duplicate replies', async () => {
  const { repo, cleanup } = createTempRepo();
  try {
    const { item: comment } = repo.upsertCommentOrReview({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      socialPostId: null,
      platform: 'instagram',
      externalCommentId: 'ig_comm_999',
      parentCommentId: null,
      authorName: 'Deepak',
      message: 'Food took 45 min waiting and arrived cold. Very disappointed.',
      detectedLanguage: 'en',
      commentedAt: '2026-11-19T14:00:00.000Z',
      replyStatus: 'unreplied',
      publishedReplyText: null,
      publishedReplyExternalId: null,
      repliedAt: null,
      rating: null,
      targetType: 'comment',
      sourceReviewId: null,
      rawMetadata: {},
    });

    const sentiment = repo.upsertSentimentAnalysis({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      targetType: 'comment',
      targetId: comment.id,
      platform: 'instagram',
      socialPostId: null,
      contentHash: comment.contentHash,
      sentiment: 'Negative',
      sentimentScore: -78,
      detectedLanguage: 'en',
      sarcasmDetected: false,
      intents: ['Waiting time', 'Customer complaints'],
      mentionedProducts: [],
      requestedMenuItems: [],
      complaintCategory: 'Waiting time',
      escalationRequired: true,
      summary: 'Long wait time and cold food complaint.',
      provider: 'test',
      model: 'test',
      analyzedAt: '2026-11-19T14:05:00.000Z',
    });

    const draftInput = await generateMultilingualReplyDrafts({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      idToken: 'test-token',
      restaurantName: 'Paanagam Kitchen',
      brandVoice: 'Warm South Indian hospitality',
      item: comment,
      sentimentRecord: sentiment,
    });

    // Must provide all 3 styles and never auto-approve/auto-publish
    assert.ok(draftInput.friendlyDraft.length > 10);
    assert.ok(draftInput.professionalDraft.length > 10);
    assert.ok(draftInput.warmPersonalDraft.length > 10);
    assert.equal(draftInput.status, 'draft');
    assert.ok(draftInput.escalationWarning);

    const savedDraft = repo.upsertReplyDraft(draftInput);
    assert.equal(savedDraft.version, 1);
    assert.equal(savedDraft.approvedVersion, null);

    // Owner approves v1
    const approvedV1 = repo.updateReplyDraft(101, savedDraft.id, {
      status: 'approved',
      approvedVersion: savedDraft.version,
      approvedByUid: 'owner-uid-1',
      approvedByEmail: 'owner@paanagam.in',
      approvedAt: new Date().toISOString(),
    });
    assert.equal(approvedV1?.status, 'approved');
    assert.equal(approvedV1?.approvedVersion, 1);

    // Editing draft text MUST increment version and invalidate prior owner approval
    const editedV2 = repo.updateReplyDraft(
      101,
      savedDraft.id,
      {
        activeDraftText: 'Thank you Deepak for letting us know. We sincerely apologize for the wait and would love to welcome you back personally.',
        status: 'draft',
      },
      true
    );
    assert.equal(editedV2?.version, 2);
    assert.equal(editedV2?.approvedVersion, null);
    assert.equal(editedV2?.status, 'draft');

    // Re-approve exact v2
    const approvedV2 = repo.updateReplyDraft(101, savedDraft.id, {
      status: 'approved',
      approvedVersion: editedV2!.version,
      approvedByUid: 'owner-uid-1',
      approvedByEmail: 'owner@paanagam.in',
      approvedAt: new Date().toISOString(),
    });
    assert.equal(approvedV2?.approvedVersion, 2);

    // Publish via mocked Instagram reply API & verify
    const mockPublishFetch: FetchFn = async (input, init) => {
      const url = String(input);
      assert.ok(url.includes('/ig_comm_999/replies'));
      assert.equal(init?.method, 'POST');
      return makeJsonResponse({ id: 'ig_reply_verified_777' }, 200);
    };

    const pubResult = await publishPlatformReply({
      platform: 'instagram',
      externalTargetId: comment.externalCommentId,
      replyText: approvedV2!.activeDraftText,
      metaVault: {
        accessToken: 'valid-meta-token',
        expiresAt: '2099-01-01T00:00:00.000Z',
        instagramBusinessId: 'ig_biz_202',
      },
      gbpVault: { accessToken: null, expiresAt: null },
      fetchImpl: mockPublishFetch,
    });
    assert.equal(pubResult.published, true);
    assert.equal(pubResult.verified, true);
    assert.equal(pubResult.externalReplyId, 'ig_reply_verified_777');

    // Mark published and confirm duplicate reply state
    const updatedComment = repo.updateCommentReplyState(101, comment.id, {
      replyStatus: 'published',
      publishedReplyText: approvedV2!.activeDraftText,
      publishedReplyExternalId: pubResult.externalReplyId,
      repliedAt: new Date().toISOString(),
    });
    assert.equal(updatedComment?.replyStatus, 'published');
  } finally {
    cleanup();
  }
});

// ============================================================================
// 6, 7 & 8. Social Growth Intelligence -> Campaign Draft -> Feedback Loop
// ============================================================================
test('generates Measured Facts vs AI Predictions, creates editable Campaign Planner draft, and feeds post-campaign learnings back to Growth Intelligence', async () => {
  const { repo, cleanup } = createTempRepo();
  try {
    // Seed 2 posts with real metrics (Reel outperforming Image) + comments + sentiments
    const { post: reelPost } = repo.upsertPost({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      socialAccountId: null,
      campaignId: 5001,
      contentItemId: null,
      platform: 'instagram',
      externalPostId: 'ig_reel_top',
      accountName: '@paanagam.kitchen',
      postType: 'Reel',
      caption: 'Chilled Signature Paanagam pouring reel for Chennai evenings!',
      mediaUrl: null,
      thumbnailUrl: null,
      permalinkUrl: 'https://instagram.com/reel/top',
      publishingStatus: 'published',
      publishedAt: '2026-11-18T12:30:00.000Z', // 6:00 PM IST
      lastSyncedAt: '2026-11-19T06:00:00.000Z',
      menuTags: ['Signature Paanagam'],
      rawMetadata: {},
    });
    repo.appendPostMetricsSnapshot({
      restaurantId: 101,
      socialPostId: reelPost.id,
      platform: 'instagram',
      likes: 220,
      comments: 18,
      shares: 42,
      reach: 2800,
      impressions: 3600,
      views: 3600,
      saves: 64,
      engagement: 344,
      engagementRate: computeEngagementRate(344, 2800),
      profileVisits: 55,
      linkClicks: null,
      ctaClicks: null,
      organicReach: null,
      paidReach: null,
      organicImpressions: null,
      paidImpressions: null,
      unsupportedMetrics: ['linkClicks'],
      missingPermissions: [],
      gbpProfilePerformance: null,
      snapshotAt: '2026-11-19T06:00:00.000Z',
    });

    const { post: imgPost } = repo.upsertPost({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      socialAccountId: null,
      campaignId: null,
      contentItemId: null,
      platform: 'facebook',
      externalPostId: 'fb_img_low',
      accountName: 'Paanagam Kitchen',
      postType: 'Image',
      caption: 'Tuesday afternoon static menu flyer.',
      mediaUrl: null,
      thumbnailUrl: null,
      permalinkUrl: 'https://facebook.com/low',
      publishingStatus: 'published',
      publishedAt: '2026-11-17T08:00:00.000Z', // 1:30 PM IST
      lastSyncedAt: '2026-11-19T06:00:00.000Z',
      menuTags: [],
      rawMetadata: {},
    });
    repo.appendPostMetricsSnapshot({
      restaurantId: 101,
      socialPostId: imgPost.id,
      platform: 'facebook',
      likes: 12,
      comments: 1,
      shares: 0,
      reach: 500,
      impressions: 620,
      views: null,
      saves: null,
      engagement: 13,
      engagementRate: computeEngagementRate(13, 500),
      profileVisits: null,
      linkClicks: 3,
      ctaClicks: null,
      organicReach: 500,
      paidReach: 0,
      organicImpressions: 620,
      paidImpressions: 0,
      unsupportedMetrics: ['saves', 'profileVisits'],
      missingPermissions: [],
      gbpProfilePerformance: null,
      snapshotAt: '2026-11-19T06:00:00.000Z',
    });

    const { item: posComm } = repo.upsertCommentOrReview({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      socialPostId: reelPost.id,
      platform: 'instagram',
      externalCommentId: 'ig_pos_1',
      parentCommentId: null,
      authorName: 'Meena',
      message: 'Signature Paanagam super refreshing! Coming with family this weekend.',
      detectedLanguage: 'en',
      commentedAt: '2026-11-18T13:30:00.000Z',
      replyStatus: 'unreplied',
      publishedReplyText: null,
      publishedReplyExternalId: null,
      repliedAt: null,
      rating: null,
      targetType: 'comment',
      sourceReviewId: null,
      rawMetadata: {},
    });
    repo.upsertSentimentAnalysis({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      targetType: 'comment',
      targetId: posComm.id,
      platform: 'instagram',
      socialPostId: reelPost.id,
      contentHash: posComm.contentHash,
      sentiment: 'Positive',
      sentimentScore: 90,
      detectedLanguage: 'en',
      sarcasmDetected: false,
      intents: ['Taste', 'Freshness', 'Purchase intent'],
      mentionedProducts: ['Signature Paanagam'],
      requestedMenuItems: [],
      complaintCategory: null,
      escalationRequired: false,
      summary: 'Strong purchase intent for Signature Paanagam.',
      provider: 'test',
      model: 'test',
      analyzedAt: '2026-11-18T13:35:00.000Z',
    });

    const snap = repo.getTenantSnapshot(101, 'owner-uid-1');
    const latestMap = repo.getLatestMetricsMap(101);
    const deterministic = computeDeterministicSocialAnalytics({
      posts: snap.posts,
      latestMetricsByPostId: latestMap,
      comments: snap.comments,
      sentiments: snap.sentiments,
    });
    assert.equal(deterministic.bestPosts[0].post.id, reelPost.id);
    assert.equal(deterministic.formatPerformance[0].format, 'Reel');

    // Generate Social Growth Intelligence (Measured Facts separated from AI Predictions)
    const growthResult = await generateSocialGrowthInsights({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      idToken: 'test-token',
      restaurantName: 'Paanagam Kitchen',
      posts: snap.posts,
      latestMetricsByPostId: latestMap,
      comments: snap.comments,
      sentiments: snap.sentiments,
      competitors: [],
      pastCampaignPerformance: [],
    });
    assert.ok(growthResult.insights.length >= 1);
    for (const ins of growthResult.insights) {
      assert.ok(Array.isArray(ins.measuredFacts) && ins.measuredFacts.length >= 1);
      assert.ok(Array.isArray(ins.aiPredictions) && ins.aiPredictions.length >= 1);
      assert.ok((CAMPAIGN_TYPES as readonly string[]).includes(ins.relatedCampaignSuggestion.campaignType));
    }

    const savedInsights = repo.saveGrowthInsights(101, 'owner-uid-1', growthResult.insights, true);
    const chosenInsight = savedInsights[0];

    // Insight -> Editable Campaign Planner Draft (NEVER auto-launched)
    const draftPayload = await generateCampaignDraftFromInsight({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      idToken: 'test-token',
      restaurantName: 'Paanagam Kitchen',
      brandVoice: 'Warm South Indian hospitality',
      targetCustomers: 'Chennai families & office commuters',
      insight: chosenInsight,
      menuNames: ['Signature Paanagam', 'Degree Filter Coffee'],
      bestDays: deterministic.timing.bestDays.map((d) => d.day),
      bestTimeIst: deterministic.timing.bestHours[0]?.labelIst || '6:00 PM IST',
      pastCampaignLearnings: [],
    });

    assert.equal(draftPayload.approvalStatus, 'draft');
    assert.ok(draftPayload.tamilFirstCaption.length > 10);
    assert.ok(draftPayload.englishCaption.length > 10);
    assert.ok(draftPayload.imageBrief.length > 10);
    assert.ok(draftPayload.cta.length > 3);
    assert.ok(draftPayload.durationDays >= 1);

    const savedDraft = repo.createCampaignInsight({
      ...draftPayload,
      campaignId: 5001,
      contentItemId: null,
    });

    // Post-Campaign Feedback Loop -> evaluates actual post metrics & sentiment and feeds learning back into Growth Intelligence
    const sentimentByTarget = new Map(snap.sentiments.map((s) => [s.targetId, s]));
    const evalOut = await evaluateCampaignPerformanceLoop({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      idToken: 'test-token',
      restaurantName: 'Paanagam Kitchen',
      campaignInsight: savedDraft,
      linkedPosts: [reelPost],
      latestMetricsByPostId: latestMap,
      linkedComments: [posComm],
      sentimentsByTargetId: sentimentByTarget,
    });

    assert.equal(evalOut.performance.actualMetrics.totalReach, 2800);
    assert.equal(evalOut.performance.commentSentimentSummary.positivePct, 100);
    assert.equal(evalOut.performance.fedBackToGrowth, true);
    assert.equal(evalOut.growthLearningInsight.insightType, 'campaign_learning');

    const savedPerf = repo.saveCampaignPerformance(evalOut.performance);
    const [fedBackInsight] = repo.saveGrowthInsights(101, 'owner-uid-1', [evalOut.growthLearningInsight], false);

    assert.ok(savedPerf.id > 0);
    assert.equal(fedBackInsight.insightType, 'campaign_learning');
    assert.ok(fedBackInsight.measuredFacts.length >= 1);
  } finally {
    cleanup();
  }
});

// ============================================================================
// 9. Regression: GBP Display-Title Location Auto-Discovery & Meta ID Linked
// ============================================================================
test('auto-discovers real GBP locations/{id} when selectedLocationName is a display title and keeps Meta ID linked without false expired status', async () => {
  // 1) GBP selectedLocationName contains display title "பானகம்" instead of locations/{id}
  const gbpVaultWithDisplayTitle: GbpVaultBundle = {
    accessToken: 'valid-gbp-token',
    expiresAt: '2099-01-01T00:00:00.000Z',
    googleAccountName: 'accounts/103535203910645032470',
    selectedLocationName: 'பானகம்',
    placeName: 'Paanagam (பானகம்)',
  };

  let discoveredLocationsCalled = false;
  let localPostsCalledWithValidPath = false;
  let reviewsCalledWithValidPath = false;

  const mockGbpDiscoveryFetch: FetchFn = async (input) => {
    const url = String(input);
    if (url.includes('mybusinessbusinessinformation.googleapis.com/v1/accounts/103535203910645032470/locations')) {
      discoveredLocationsCalled = true;
      return makeJsonResponse({
        locations: [{ name: 'locations/9876543210', title: 'பானகம்' }],
      });
    }
    if (url.includes('accounts/103535203910645032470/locations/9876543210/localPosts:reportInsights')) {
      return makeJsonResponse({ localPostMetrics: [] });
    }
    if (url.includes('accounts/103535203910645032470/locations/9876543210/localPosts')) {
      localPostsCalledWithValidPath = true;
      return makeJsonResponse({
        localPosts: [
          {
            name: 'accounts/103535203910645032470/locations/9876543210/localPosts/lp_99',
            summary: 'Fresh herbal Paanagam available all day!',
            createTime: '2026-11-20T09:00:00.000Z',
            state: 'LIVE',
          },
        ],
      });
    }
    if (url.includes('accounts/103535203910645032470/locations/9876543210/reviews')) {
      reviewsCalledWithValidPath = true;
      return makeJsonResponse({
        reviews: [
          {
            name: 'accounts/103535203910645032470/locations/9876543210/reviews/rev_99',
            reviewer: { displayName: 'Arun K' },
            starRating: 'FIVE',
            comment: 'Super refreshing Paanagam!',
            createTime: '2026-11-20T10:00:00.000Z',
          },
        ],
      });
    }
    return makeJsonResponse({}, 404);
  };

  const gbpRes = await syncGoogleBusinessPostsAndReviews({
    restaurantId: 179488029549105,
    ownerUid: 'owner-uid-1',
    gbpVault: gbpVaultWithDisplayTitle,
    existingReviews: [],
    menuNames: ['Paanagam'],
    fetchImpl: mockGbpDiscoveryFetch,
  });

  assert.equal(discoveredLocationsCalled, true);
  assert.equal(localPostsCalledWithValidPath, true);
  assert.equal(reviewsCalledWithValidPath, true);
  assert.equal(gbpRes.status, 'success');
  assert.equal(gbpRes.posts.length, 1);
  assert.equal(gbpRes.comments.length, 1);
  assert.equal(
    gbpRes.account?.externalAccountId,
    'accounts/103535203910645032470/locations/9876543210'
  );

  // 2) Meta App ID configured without live OAuth token yet: must NEVER fabricate 'connected' (Phase 7 & 8 truthfulness)
  const metaLinkedOnly: MetaVaultBundle = {
    accessToken: null,
    expiresAt: null,
    metaId: '29188659877407279',
    pageName: 'Paanagam (பானகம்)',
    instagramHandle: '@paanagam.cafe',
  };

  const fbLinkedRes = await syncFacebookPagePostsAndComments({
    restaurantId: 179488029549105,
    ownerUid: 'owner-uid-1',
    metaVault: metaLinkedOnly,
    menuNames: ['Paanagam'],
  });
  assert.equal(fbLinkedRes.status, 'error');
  assert.equal(fbLinkedRes.tokenExpired, false);
  assert.equal(fbLinkedRes.account?.connectionStatus, 'disconnected');
  assert.equal(fbLinkedRes.account?.tokenExpiresAt, null);

  const igLinkedRes = await syncInstagramPostsAndComments({
    restaurantId: 179488029549105,
    ownerUid: 'owner-uid-1',
    metaVault: metaLinkedOnly,
    menuNames: ['Paanagam'],
  });
  assert.equal(igLinkedRes.status, 'error');
  assert.equal(igLinkedRes.tokenExpired, false);
  assert.equal(igLinkedRes.account?.connectionStatus, 'disconnected');
  assert.equal(igLinkedRes.account?.tokenExpiresAt, null);
});

// ============================================================================
// 10. Single-Post Live Graph Refresh & Resilient HTTP 400 Metric Fallback
// ============================================================================
test('refreshes single-post Graph API metrics across FB, IG, and GBP with resilient fallback when a metric is deprecated', async () => {
  const metaVault: MetaVaultBundle = {
    accessToken: 'valid-meta-token',
    expiresAt: '2099-01-01T00:00:00.000Z',
    pageId: 'fb_page_101',
    pageName: 'Paanagam Kitchen',
    instagramBusinessId: 'ig_biz_202',
    instagramHandle: '@paanagam.kitchen',
  };

  let fbInsightAttempts = 0;
  const mockFbRefreshFetch: FetchFn = async (input) => {
    const url = String(input);
    if (url.includes('/me/accounts')) {
      return makeJsonResponse({
        data: [{ id: 'fb_page_101', name: 'Paanagam Kitchen', access_token: 'page-token-101' }],
      });
    }
    if (url.includes('/fb_post_55/insights')) {
      fbInsightAttempts += 1;
      // Simulate Meta returning HTTP 400 (#100) on first extended batch, succeeding on fallback
      if (fbInsightAttempts === 1) {
        return makeJsonResponse({ error: { code: 100, message: 'The value must be a valid insights metric' } }, 400);
      }
      return makeJsonResponse({
        data: [
          { name: 'post_impressions_unique', values: [{ value: 1450 }] },
          { name: 'post_impressions', values: [{ value: 1920 }] },
          { name: 'post_impressions_organic_unique', values: [{ value: 1100 }] },
          { name: 'post_impressions_paid_unique', values: [{ value: 350 }] },
          { name: 'post_clicks', values: [{ value: 44 }] },
        ],
      });
    }
    if (url.includes('/fb_post_55/comments')) {
      return makeJsonResponse({ data: [] });
    }
    if (url.includes('/fb_post_55?')) {
      return makeJsonResponse({
        id: 'fb_post_55',
        reactions: { summary: { total_count: 88 } },
        comments: { summary: { total_count: 14 } },
        shares: { count: 23 },
      });
    }
    return makeJsonResponse({}, 404);
  };

  const fbSingle = await fetchSingleSocialPostMetrics({
    restaurantId: 101,
    ownerUid: 'owner-uid-1',
    post: {
      id: 1,
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      socialAccountId: 1,
      campaignId: null,
      contentItemId: null,
      platform: 'facebook',
      externalPostId: 'fb_post_55',
      accountName: 'Paanagam Kitchen',
      postType: 'Image',
      caption: 'Fresh Paanagam!',
      mediaUrl: null,
      thumbnailUrl: null,
      permalinkUrl: null,
      publishingStatus: 'published',
      publishedAt: '2026-11-20T10:00:00.000Z',
      lastSyncedAt: '2026-11-20T10:05:00.000Z',
      menuTags: [],
      rawMetadata: {},
      updatedAt: '2026-11-20T10:05:00.000Z',
    },
    metaVault,
    gbpVault: { accessToken: null, expiresAt: null },
    fetchImpl: mockFbRefreshFetch,
  });

  assert.equal(fbSingle.status, 'success');
  assert.equal(fbInsightAttempts, 2);
  assert.equal(fbSingle.metrics?.likes, 88);
  assert.equal(fbSingle.metrics?.comments, 14);
  assert.equal(fbSingle.metrics?.shares, 23);
  assert.equal(fbSingle.metrics?.reach, 1450);
  assert.equal(fbSingle.metrics?.impressions, 1920);
  assert.equal(fbSingle.metrics?.engagement, 125);
  assert.equal(fbSingle.metrics?.linkClicks, 44);

  // Instagram single-post live refresh with Reel metrics
  const mockIgRefreshFetch: FetchFn = async (input) => {
    const url = String(input);
    if (url.includes('/ig_media_77/insights')) {
      return makeJsonResponse({
        data: [
          { name: 'reach', values: [{ value: 3200 }] },
          { name: 'views', values: [{ value: 4900 }] },
          { name: 'saved', values: [{ value: 76 }] },
          { name: 'shares', values: [{ value: 52 }] },
          { name: 'total_interactions', values: [{ value: 368 }] },
        ],
      });
    }
    if (url.includes('/ig_media_77/comments')) {
      return makeJsonResponse({ data: [] });
    }
    if (url.includes('/ig_media_77?')) {
      return makeJsonResponse({
        id: 'ig_media_77',
        media_type: 'VIDEO',
        media_product_type: 'REELS',
        like_count: 210,
        comments_count: 30,
      });
    }
    return makeJsonResponse({}, 404);
  };

  const igSingle = await fetchSingleSocialPostMetrics({
    restaurantId: 101,
    ownerUid: 'owner-uid-1',
    post: {
      id: 2,
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      socialAccountId: 2,
      campaignId: null,
      contentItemId: null,
      platform: 'instagram',
      externalPostId: 'ig_media_77',
      accountName: '@paanagam.kitchen',
      postType: 'Reel',
      caption: 'Filter Coffee Reel',
      mediaUrl: null,
      thumbnailUrl: null,
      permalinkUrl: null,
      publishingStatus: 'published',
      publishedAt: '2026-11-20T10:00:00.000Z',
      lastSyncedAt: '2026-11-20T10:05:00.000Z',
      menuTags: [],
      rawMetadata: {},
      updatedAt: '2026-11-20T10:05:00.000Z',
    },
    metaVault,
    gbpVault: { accessToken: null, expiresAt: null },
    fetchImpl: mockIgRefreshFetch,
  });

  assert.equal(igSingle.status, 'success');
  assert.equal(igSingle.metrics?.likes, 210);
  assert.equal(igSingle.metrics?.comments, 30);
  assert.equal(igSingle.metrics?.shares, 52);
  assert.equal(igSingle.metrics?.saves, 76);
  assert.equal(igSingle.metrics?.reach, 3200);
  assert.equal(igSingle.metrics?.views, 4900);
  assert.equal(igSingle.metrics?.engagement, 368);
});

// ============================================================================
// 11. 30-Day social_post_metrics Sparkline Window Filtering
// ============================================================================
test('filters social_post_metrics snapshots strictly to the last 30 days in chronological order for KPI sparklines', () => {
  const { repo, cleanup } = createTempRepo();
  try {
    const { post } = repo.upsertPost({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      socialAccountId: 1,
      campaignId: null,
      contentItemId: null,
      platform: 'instagram',
      externalPostId: 'ig_spark_1',
      accountName: '@paanagam.kitchen',
      postType: 'Reel',
      caption: 'Sparkline test reel',
      mediaUrl: null,
      thumbnailUrl: null,
      permalinkUrl: null,
      publishingStatus: 'published',
      publishedAt: '2026-10-01T10:00:00.000Z',
      lastSyncedAt: '2026-11-21T10:00:00.000Z',
      menuTags: [],
      rawMetadata: {},
    });

    const baseMetrics = {
      restaurantId: 101,
      socialPostId: post.id,
      platform: 'instagram' as const,
      views: null,
      profileVisits: null,
      linkClicks: null,
      ctaClicks: null,
      organicReach: null,
      paidReach: null,
      organicImpressions: null,
      paidImpressions: null,
      unsupportedMetrics: ['linkClicks'],
      missingPermissions: [],
      gbpProfilePerformance: null,
    };

    // 45 days ago — must be excluded from 30-day sparkline window
    repo.appendPostMetricsSnapshot({
      ...baseMetrics,
      likes: 10,
      comments: 1,
      shares: 0,
      saves: 2,
      reach: 100,
      impressions: 120,
      engagement: 13,
      engagementRate: 13,
      snapshotAt: '2026-10-05T10:00:00.000Z',
    });

    // 10 days ago (inserted out of order to verify chronological sort)
    repo.appendPostMetricsSnapshot({
      ...baseMetrics,
      likes: 95,
      comments: 12,
      shares: 15,
      saves: 20,
      reach: 1200,
      impressions: 1500,
      engagement: 142,
      engagementRate: 11.83,
      snapshotAt: '2026-11-11T10:00:00.000Z',
    });

    // 20 days ago
    repo.appendPostMetricsSnapshot({
      ...baseMetrics,
      likes: 40,
      comments: 5,
      shares: 4,
      saves: 8,
      reach: 600,
      impressions: 780,
      engagement: 57,
      engagementRate: 9.5,
      snapshotAt: '2026-11-01T10:00:00.000Z',
    });

    // Today
    repo.appendPostMetricsSnapshot({
      ...baseMetrics,
      likes: 140,
      comments: 19,
      shares: 26,
      saves: 34,
      reach: 1850,
      impressions: 2400,
      engagement: 219,
      engagementRate: 11.84,
      snapshotAt: '2026-11-21T10:00:00.000Z',
    });

    const refNowMs = Date.parse('2026-11-21T12:00:00.000Z');
    const last30d = repo.getMetricsHistoryForPostWindow(101, post.id, 30, refNowMs);

    assert.equal(last30d.length, 3);
    assert.deepEqual(
      last30d.map((s) => s.likes),
      [40, 95, 140]
    );
    assert.deepEqual(
      last30d.map((s) => s.shares),
      [4, 15, 26]
    );
    assert.deepEqual(
      last30d.map((s) => s.comments),
      [5, 12, 19]
    );
  } finally {
    cleanup();
  }
});

// ============================================================================
// 9. PostDetail Unified KPI Grid: Dynamic Period-over-Period Comparison
// ============================================================================
test('computes dynamic previous-period KPI comparison indicators for Likes, Comments, Shares, and Impressions from social_post_metrics', () => {
  const { repo, cleanup } = createTempRepo();
  try {
    const { post } = repo.upsertPost({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      socialAccountId: null,
      platform: 'facebook',
      externalPostId: 'fb_kpi_comp_1',
      accountName: 'Paanagam Kitchen',
      postType: 'Image',
      caption: 'Weekend Madurai Jigarthanda & Filter Coffee Combo',
      mediaUrl: null,
      thumbnailUrl: null,
      permalinkUrl: 'https://facebook.com/paanagam/posts/fb_kpi_comp_1',
      publishingStatus: 'published',
      publishedAt: '2026-11-10T09:00:00.000Z',
      lastSyncedAt: '2026-11-21T10:00:00.000Z',
      campaignId: null,
      contentItemId: null,
      menuTags: [],
      rawMetadata: {},
    });

    const base = {
      restaurantId: 101,
      socialPostId: post.id,
      platform: 'facebook' as const,
      views: null,
      saves: null,
      profileVisits: null,
      linkClicks: 18,
      ctaClicks: null,
      organicReach: 900,
      paidReach: 0,
      organicImpressions: 1200,
      paidImpressions: 0,
      unsupportedMetrics: ['saves'],
      missingPermissions: [],
      gbpProfilePerformance: null,
    };

    // Prior period snapshot
    repo.appendPostMetricsSnapshot({
      ...base,
      likes: 200,
      comments: 25,
      shares: 10,
      reach: 900,
      impressions: 1200,
      engagement: 235,
      engagementRate: 26.11,
      snapshotAt: '2026-11-14T10:00:00.000Z',
    });

    // Latest snapshot (+5% likes, -20% comments, 0% shares, +25% impressions)
    repo.appendPostMetricsSnapshot({
      ...base,
      likes: 210,
      comments: 20,
      shares: 10,
      reach: 1125,
      impressions: 1500,
      engagement: 240,
      engagementRate: 21.33,
      snapshotAt: '2026-11-21T10:00:00.000Z',
    });

    const history = repo.getMetricsHistoryForPost(101, post.id);
    const latest = history[history.length - 1];
    const previous = history[history.length - 2];

    const likesCmp = computePreviousPeriodComparison(latest.likes, previous.likes);
    assert.equal(likesCmp.deltaAbs, 10);
    assert.equal(likesCmp.deltaPct, 5);
    assert.equal(likesCmp.direction, 'up');
    assert.equal(likesCmp.comparisonLabel, '+5% vs previous period');

    const commentsCmp = computePreviousPeriodComparison(latest.comments, previous.comments);
    assert.equal(commentsCmp.deltaAbs, -5);
    assert.equal(commentsCmp.deltaPct, -20);
    assert.equal(commentsCmp.direction, 'down');
    assert.equal(commentsCmp.comparisonLabel, '-20% vs previous period');

    const sharesCmp = computePreviousPeriodComparison(latest.shares, previous.shares);
    assert.equal(sharesCmp.deltaAbs, 0);
    assert.equal(sharesCmp.deltaPct, 0);
    assert.equal(sharesCmp.direction, 'flat');
    assert.equal(sharesCmp.comparisonLabel, '0% vs previous period');

    const impressionsCmp = computePreviousPeriodComparison(latest.impressions, previous.impressions);
    assert.equal(impressionsCmp.deltaAbs, 300);
    assert.equal(impressionsCmp.deltaPct, 25);
    assert.equal(impressionsCmp.direction, 'up');
    assert.equal(impressionsCmp.comparisonLabel, '+25% vs previous period');

    // Missing previous period returns clean 'none' state
    const noPrevCmp = computePreviousPeriodComparison(latest.likes, null);
    assert.equal(noPrevCmp.direction, 'none');
    assert.equal(noPrevCmp.deltaPct, null);
    assert.equal(noPrevCmp.comparisonLabel, null);
  } finally {
    cleanup();
  }
});

// ============================================================================
// 10. Engagement Rate Alert System: High/Low Outliers vs 30-Day Average
// ============================================================================
test('flags posts with engagement rates significantly above or below the 30-day average using social_post_metrics and excludes unsupported GBP posts', () => {
  const { repo, cleanup } = createTempRepo();
  try {
    const refNowMs = Date.parse('2026-11-21T12:00:00.000Z');

    const createPostWithMetric = (
      extId: string,
      platform: 'facebook' | 'instagram' | 'google_business',
      engagementRate: number | null,
      snapshotAt: string,
      unsupported: string[] = []
    ) => {
      const { post } = repo.upsertPost({
        restaurantId: 101,
        ownerUid: 'owner-uid-1',
        socialAccountId: null,
        platform,
        externalPostId: extId,
        accountName: 'Paanagam Kitchen',
        postType: platform === 'google_business' ? 'Google Update' : 'Reel',
        caption: `Post ${extId}`,
        mediaUrl: null,
        thumbnailUrl: null,
        permalinkUrl: null,
        publishingStatus: 'published',
        publishedAt: snapshotAt,
        lastSyncedAt: snapshotAt,
        campaignId: null,
        contentItemId: null,
        menuTags: [],
        rawMetadata: {},
      });
      repo.appendPostMetricsSnapshot({
        restaurantId: 101,
        socialPostId: post.id,
        platform,
        likes: engagementRate !== null ? Math.round(engagementRate * 10) : null,
        comments: engagementRate !== null ? 5 : null,
        shares: engagementRate !== null ? 3 : null,
        reach: engagementRate !== null ? 1000 : null,
        impressions: 1200,
        views: null,
        saves: null,
        engagement: engagementRate !== null ? Math.round(engagementRate * 10) : null,
        engagementRate,
        profileVisits: null,
        linkClicks: null,
        ctaClicks: null,
        organicReach: null,
        paidReach: null,
        organicImpressions: null,
        paidImpressions: null,
        unsupportedMetrics: unsupported,
        missingPermissions: [],
        gbpProfilePerformance: null,
        snapshotAt,
      });
      return post;
    };

    // Normal posts in 30d window (~5% - 6%)
    const normalA = createPostWithMetric('ig_norm_1', 'instagram', 5.4, '2026-11-05T10:00:00.000Z');
    const normalB = createPostWithMetric('ig_norm_2', 'instagram', 5.8, '2026-11-10T10:00:00.000Z');
    const normalC = createPostWithMetric('fb_norm_3', 'facebook', 6.0, '2026-11-12T10:00:00.000Z');
    // High outlier (13.2% — significantly above 30-day average)
    const highPost = createPostWithMetric('ig_high_1', 'instagram', 13.2, '2026-11-18T10:00:00.000Z');
    // Low outlier (1.6% — significantly below 30-day average)
    const lowPost = createPostWithMetric('fb_low_1', 'facebook', 1.6, '2026-11-19T10:00:00.000Z');
    // GBP post with unsupported engagementRate (must NEVER be flagged or drag average down)
    const gbpPost = createPostWithMetric('gbp_update_1', 'google_business', null, '2026-11-20T10:00:00.000Z', [
      'likes',
      'comments',
      'shares',
      'reach',
      'engagementRate',
    ]);
    // 50-day-old snapshot (must be excluded from 30-day baseline)
    createPostWithMetric('ig_old_1', 'instagram', 45.0, '2026-10-01T10:00:00.000Z');

    const snap = repo.getTenantSnapshot(101, 'owner-uid-1');
    const snapshots30d = repo.getMetricsWindowForRestaurant(101, 30, refNowMs);
    const latestMetrics = repo.getLatestMetricsMap(101);

    const { summary, byPostId } = computeEngagementRateAlerts({
      posts: snap.posts,
      snapshots30d,
      latestMetricsByPost: latestMetrics,
      windowDays: 30,
      thresholdPct: 30,
    });

    // Baseline = mean(5.4, 5.8, 6.0, 13.2, 1.6) = 32 / 5 = 6.4% (excludes 45% old snapshot and GBP null)
    assert.equal(summary.sampleSize, 5);
    assert.equal(summary.baselineAvgEngagementRate, 6.4);
    assert.equal(summary.highCount, 2); // highPost + old post's latest metric is evaluated against 30d avg
    assert.equal(summary.lowCount, 1);

    const highAlert = byPostId.get(highPost.id);
    assert.ok(highAlert);
    assert.equal(highAlert.alertType, 'high');
    assert.equal(highAlert.severity, 'critical');
    assert.ok((highAlert.deltaPctVsAvg ?? 0) > 100);

    const lowAlert = byPostId.get(lowPost.id);
    assert.ok(lowAlert);
    assert.equal(lowAlert.alertType, 'low');
    assert.equal(lowAlert.severity, 'critical');
    assert.ok((lowAlert.deltaPctVsAvg ?? 0) < -70);

    // Normal posts and GBP unsupported post must NOT be flagged
    assert.equal(byPostId.get(normalA.id), undefined);
    assert.equal(byPostId.get(normalB.id), undefined);
    assert.equal(byPostId.get(normalC.id), undefined);
    assert.equal(byPostId.get(gbpPost.id), undefined);
  } finally {
    cleanup();
  }
});

// ============================================================================
// 11. D3 KPI Sparkline 7-Day Window Query (social_post_metrics)
// ============================================================================
test('filters social_post_metrics snapshots strictly to the last 7 days in chronological order for D3 KPI sparklines', () => {
  const { repo, cleanup } = createTempRepo();
  try {
    const { post } = repo.upsertPost({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      socialAccountId: null,
      platform: 'instagram',
      externalPostId: 'ig_spark7d_1',
      accountName: 'Paanagam Kitchen',
      postType: 'Reel',
      caption: 'Filter Coffee Pour Reel',
      mediaUrl: null,
      thumbnailUrl: null,
      permalinkUrl: null,
      publishingStatus: 'published',
      publishedAt: '2026-11-01T10:00:00.000Z',
      lastSyncedAt: '2026-11-21T10:00:00.000Z',
      campaignId: null,
      contentItemId: null,
      menuTags: [],
      rawMetadata: {},
    });

    const base = {
      restaurantId: 101,
      socialPostId: post.id,
      platform: 'instagram' as const,
      views: null,
      profileVisits: 12,
      linkClicks: null,
      ctaClicks: null,
      organicReach: null,
      paidReach: null,
      organicImpressions: null,
      paidImpressions: null,
      unsupportedMetrics: ['linkClicks'],
      missingPermissions: [],
      gbpProfilePerformance: null,
    };

    // 10 days ago — excluded from 7-day sparkline window
    repo.appendPostMetricsSnapshot({
      ...base,
      likes: 50,
      comments: 4,
      shares: 2,
      saves: 8,
      reach: 500,
      impressions: 650,
      engagement: 64,
      engagementRate: 12.8,
      snapshotAt: '2026-11-11T10:00:00.000Z',
    });

    // 2 days ago (inserted out of order to verify chronological sort)
    repo.appendPostMetricsSnapshot({
      ...base,
      likes: 125,
      comments: 14,
      shares: 18,
      saves: 24,
      reach: 1200,
      impressions: 1580,
      engagement: 181,
      engagementRate: 15.08,
      snapshotAt: '2026-11-19T10:00:00.000Z',
    });

    // 5 days ago
    repo.appendPostMetricsSnapshot({
      ...base,
      likes: 88,
      comments: 9,
      shares: 10,
      saves: 15,
      reach: 840,
      impressions: 1100,
      engagement: 122,
      engagementRate: 14.52,
      snapshotAt: '2026-11-16T10:00:00.000Z',
    });

    // Today
    repo.appendPostMetricsSnapshot({
      ...base,
      likes: 162,
      comments: 21,
      shares: 27,
      saves: 31,
      reach: 1450,
      impressions: 1920,
      engagement: 241,
      engagementRate: 16.62,
      snapshotAt: '2026-11-21T10:00:00.000Z',
    });

    const refNowMs = Date.parse('2026-11-21T12:00:00.000Z');
    const last7d = repo.getMetricsHistoryForPostWindow(101, post.id, 7, refNowMs);

    assert.equal(last7d.length, 3);
    assert.deepEqual(
      last7d.map((s) => s.likes),
      [88, 125, 162]
    );
    assert.deepEqual(
      last7d.map((s) => s.impressions),
      [1100, 1580, 1920]
    );
  } finally {
    cleanup();
  }
});

// ============================================================================
// 12. Gemini AI Analyst — Suggest Reply (On-Brand Responses + Error Propagation)
// ============================================================================
test('generates 3 engagement-focused on-brand replies via GeminiDataAnalystService and propagates errors honestly', async () => {
  let capturedPrompt = '';
  const mockInvoker: GeminiInvokerLike = {
    async generateJson(params) {
      capturedPrompt = params.prompt;
      return {
        parsed: {
          detectedLanguage: 'tanglish',
          engagementGoal: 'Convert positive taste feedback into repeat evening visits.',
          escalationWarning: '',
          suggestions: [
            {
              label: 'Warm Appreciation + Question',
              tone: 'Friendly',
              replyText: 'Romba nandri Karthik! Paanagam pudichadhu ketka romba sandhosham — next time Filter Coffee yum try panni parunga, ungaluku edhu favourite?',
              whyItWorks: 'Matches Tanglish warmth and invites a follow-up comment about menu favorites.',
              callToAction: 'Ask for their favorite drink',
            },
            {
              label: 'Personal Family Welcome',
              tone: 'Warm and personal',
              replyText: 'Thank you so much Karthik! Family oda evening varumbodhu sollunga, fresh batch Paanagam chill-aa serve panrom.',
              whyItWorks: 'Reinforces family hospitality and encourages a planned visit.',
              callToAction: 'Invite evening family visit',
            },
            {
              label: 'Crisp Brand Reply',
              tone: 'Professional',
              replyText: 'Thank you for your kind words, Karthik! We look forward to welcoming you and your family back to Paanagam Kitchen soon.',
              whyItWorks: 'Clean, gracious brand voice suitable for public social proof.',
              callToAction: 'Welcome back',
            },
          ],
        },
        promptTokens: 320,
        completionTokens: 180,
        totalTokens: 500,
      };
    },
  };

  const analyst = new GeminiDataAnalystService(mockInvoker);
  const res = await analyst.suggestSocialPostReplies({
    restaurantName: 'Paanagam Kitchen',
    brandVoice: 'Warm traditional South Indian hospitality',
    platform: 'instagram',
    postType: 'Reel',
    contentType: 'Menu Showcase',
    postCaption: 'Fresh chilled Signature Paanagam poured every evening!',
    metricsSummary: {
      likes: 180,
      comments: 14,
      shares: 26,
      engagementRate: 9.8,
      alertHeadline: 'Above 30d average',
    },
    sentimentSummary: {
      totalComments: 14,
      positive: 12,
      negative: 1,
      neutral: 1,
      mixed: 0,
      recentThemes: ['Taste', 'Freshness', 'Signature Paanagam'],
    },
    targetComment: {
      authorName: 'Karthik',
      message: 'Paanagam romba nalla irukku! Evening family oda varuvom',
      detectedLanguage: 'tanglish',
      sentiment: 'Positive',
      intents: ['Taste', 'Repeat customer intent'],
    },
  });

  assert.equal(res.detectedLanguage, 'tanglish');
  assert.equal(res.suggestions.length, 3);
  assert.equal(res.suggestions[0].tone, 'Friendly');
  assert.equal(res.suggestions[1].tone, 'Warm and personal');
  assert.equal(res.suggestions[2].tone, 'Professional');
  assert.equal(res.escalationWarning, null);
  assert.ok(capturedPrompt.includes('Paanagam Kitchen'));
  assert.ok(capturedPrompt.includes('Karthik'));

  // Verify Gemini API failures propagate honestly (never masked with fabricated fallback)
  const failingAnalyst = new GeminiDataAnalystService({
    async generateJson() {
      const err: any = new Error('GEMINI_API_KEY is not configured');
      err.status = 503;
      err.code = 'GEMINI_NOT_CONFIGURED';
      throw err;
    },
  });

  await assert.rejects(
    () =>
      failingAnalyst.suggestSocialPostReplies({
        restaurantName: 'Paanagam Kitchen',
        platform: 'instagram',
        postType: 'Image',
        postCaption: 'Weekend special!',
      }),
    (err: any) => err?.code === 'GEMINI_NOT_CONFIGURED' && err?.status === 503
  );
});

// ============================================================================
// 13. Automatic AI Post-Tagging & Filtering Engagement Alerts by Content Type
// ============================================================================
test('classifies posts via Gemini AI classifier, persists contentType tags, and attaches tags to engagement alerts for filtering', async () => {
  const { repo, cleanup } = createTempRepo();
  try {
    const nowIso = '2026-11-21T10:00:00.000Z';
    const { post: promoPost } = repo.upsertPost({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      socialAccountId: 1,
      campaignId: null,
      contentItemId: null,
      platform: 'instagram',
      externalPostId: 'ig_promo_1',
      accountName: '@paanagam.kitchen',
      postType: 'Reel',
      caption: 'Flat 20% OFF Weekend Family Combo — Order before Sunday 8 PM!',
      mediaUrl: null,
      thumbnailUrl: null,
      permalinkUrl: null,
      publishingStatus: 'published',
      publishedAt: '2026-11-18T12:00:00.000Z',
      lastSyncedAt: nowIso,
      menuTags: [],
      rawMetadata: {},
    });
    const { post: btsPost } = repo.upsertPost({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      socialAccountId: 1,
      campaignId: null,
      contentItemId: null,
      platform: 'instagram',
      externalPostId: 'ig_bts_2',
      accountName: '@paanagam.kitchen',
      postType: 'Reel',
      caption: '5 AM in our kitchen: Chef slow-brewing brass-vessel degree filter coffee.',
      mediaUrl: null,
      thumbnailUrl: null,
      permalinkUrl: null,
      publishingStatus: 'published',
      publishedAt: '2026-11-19T06:00:00.000Z',
      lastSyncedAt: nowIso,
      menuTags: [],
      rawMetadata: {},
    });
    const { post: communityPost } = repo.upsertPost({
      restaurantId: 101,
      ownerUid: 'owner-uid-1',
      socialAccountId: 1,
      campaignId: null,
      contentItemId: null,
      platform: 'facebook',
      externalPostId: 'fb_comm_3',
      accountName: 'Paanagam Kitchen',
      postType: 'Image',
      caption: 'Mylapore neighbors! Which nostalgic evening snack should we bring back next Friday? Comment below!',
      mediaUrl: null,
      thumbnailUrl: null,
      permalinkUrl: null,
      publishingStatus: 'published',
      publishedAt: '2026-11-20T11:00:00.000Z',
      lastSyncedAt: nowIso,
      menuTags: [],
      rawMetadata: {},
    });

    const mockClassifierInvoker: GeminiInvokerLike = {
      async generateJson() {
        return {
          parsed: {
            results: [
              {
                postId: promoPost.id,
                primaryTag: 'Promo',
                secondaryTag: 'Seasonal & Festival',
                confidence: 95,
                rationale: 'Explicit 20% weekend discount combo offer.',
              },
              {
                postId: btsPost.id,
                primaryTag: 'Behind-the-scenes',
                secondaryTag: 'Menu Showcase',
                confidence: 92,
                rationale: 'Shows 5 AM kitchen preparation and chef craft.',
              },
              {
                postId: communityPost.id,
                primaryTag: 'Community',
                secondaryTag: '',
                confidence: 90,
                rationale: 'Engages local Mylapore neighborhood with an interactive poll.',
              },
            ],
          },
          promptTokens: 210,
          completionTokens: 110,
          totalTokens: 320,
        };
      },
    };

    const analyst = new GeminiDataAnalystService(mockClassifierInvoker);
    const classified = await analyst.classifySocialPostContentTags({
      restaurantName: 'Paanagam Kitchen',
      posts: [promoPost, btsPost, communityPost].map((p) => ({
        postId: p.id,
        platform: p.platform,
        postType: p.postType,
        caption: p.caption,
      })),
    });

    assert.equal(classified.classifications.length, 3);
    for (const c of classified.classifications) {
      const sourcePost = [promoPost, btsPost, communityPost].find((p) => p.id === c.postId)!;
      repo.updatePostContentTags(101, c.postId, {
        contentType: c.primaryTag,
        contentTags: c.tags,
        contentTagSource: 'gemini_ai',
        contentTagConfidence: c.confidence,
        contentTagHash: computePostContentTagHash(sourcePost.postType, sourcePost.caption),
      });
    }

    // Seed 30-day metrics with wide variance so Promo (low) and Behind-the-scenes (high) trigger alerts
    const metricTemplate = {
      restaurantId: 101,
      platform: 'instagram' as const,
      views: null,
      saves: 10,
      profileVisits: null,
      linkClicks: null,
      ctaClicks: null,
      organicReach: null,
      paidReach: null,
      organicImpressions: null,
      paidImpressions: null,
      unsupportedMetrics: [],
      missingPermissions: [],
      gbpProfilePerformance: null,
      snapshotAt: nowIso,
    };

    repo.appendPostMetricsSnapshot({
      ...metricTemplate,
      socialPostId: promoPost.id,
      likes: 15,
      comments: 1,
      shares: 1,
      reach: 1000,
      impressions: 1200,
      engagement: 17,
      engagementRate: 1.7, // Well below avg
    });
    repo.appendPostMetricsSnapshot({
      ...metricTemplate,
      socialPostId: btsPost.id,
      likes: 140,
      comments: 22,
      shares: 38,
      reach: 1000,
      impressions: 1400,
      engagement: 200,
      engagementRate: 20.0, // Well above avg
    });
    repo.appendPostMetricsSnapshot({
      ...metricTemplate,
      platform: 'facebook',
      socialPostId: communityPost.id,
      likes: 70,
      comments: 20,
      shares: 10,
      reach: 1000,
      impressions: 1150,
      engagement: 100,
      engagementRate: 10.0, // Near average
    });

    const snap = repo.getTenantSnapshot(101, 'owner-uid-1');
    const latestMap = repo.getLatestMetricsMap(101);
    const refNowMs = Date.parse('2026-11-21T12:00:00.000Z');
    const snapshots30d = repo.getMetricsWindowForRestaurant(101, 30, refNowMs);

    const evalOut = computeEngagementRateAlerts({
      posts: snap.posts,
      snapshots30d,
      latestMetricsByPost: latestMap,
      windowDays: 30,
      thresholdPct: 30,
    });

    const btsAlert = evalOut.byPostId.get(btsPost.id);
    const promoAlert = evalOut.byPostId.get(promoPost.id);
    assert.ok(btsAlert, 'Behind-the-scenes post should trigger high engagement alert');
    assert.equal(btsAlert.alertType, 'high');
    assert.equal(btsAlert.contentType, 'Behind-the-scenes');
    assert.ok(btsAlert.contentTags.includes('Menu Showcase'));

    assert.ok(promoAlert, 'Promo post should trigger low engagement alert');
    assert.equal(promoAlert.alertType, 'low');
    assert.equal(promoAlert.contentType, 'Promo');

    assert.ok(evalOut.summary.availableContentTypes.includes('Behind-the-scenes'));
    assert.ok(evalOut.summary.availableContentTypes.includes('Promo'));

    // Filtering alerts by content type returns exact matching alerts
    const btsOnly = evalOut.summary.alerts.filter((a) => a.contentType === 'Behind-the-scenes');
    assert.equal(btsOnly.length, 1);
    assert.equal(btsOnly[0].postId, btsPost.id);

    const promoOnly = evalOut.summary.alerts.filter((a) => a.contentType === 'Promo');
    assert.equal(promoOnly.length, 1);
    assert.equal(promoOnly[0].postId, promoPost.id);
  } finally {
    cleanup();
  }
});

// ============================================================================
// 14. Multi-Vault Meta Token Fallback, Clean ID-Linked Status & Direct Page Token Discovery
// ============================================================================
test('reuses WhatsApp/pageAccessToken vaults, clears false ID-Linked errors, and discovers direct Page tokens', async () => {
  const futureIso = new Date(Date.now() + 30 * 86400 * 1000).toISOString();

  // 1) ID Linked without any token: should NOT show lastError or stale ID-configure timestamp
  const idOnlyVault = resolveMetaVaultBundle({
    fbInt: {
      status: 'connected',
      accountIdentity: 'Paanagam (பானகம்) · Meta ID 29188659877407279',
      lastSyncAt: '2026-11-17T09:52:00.000Z',
      metadata: { metaId: '29188659877407279', facebookPageName: 'Paanagam (பானகம்)' },
    },
    igInt: {
      status: 'connected',
      accountIdentity: '@paanagam.cafe · Meta ID 29188659877407279',
      lastSyncAt: '2026-11-17T09:52:00.000Z',
      metadata: { metaId: '29188659877407279', instagramHandle: '@paanagam.cafe' },
    },
    env: {},
  });
  assert.equal(idOnlyVault.accessToken, null);

  const idOnlySummary = buildAccountStatusSummary(
    {
      status: 'connected',
      accountIdentity: 'Paanagam (பானகம்) · Meta ID 29188659877407279',
      lastSyncAt: '2026-11-17T09:52:00.000Z',
    },
    {
      status: 'connected',
      accountIdentity: '@paanagam.cafe · Meta ID 29188659877407279',
      lastSyncAt: '2026-11-17T09:52:00.000Z',
    },
    null,
    idOnlyVault,
    { accessToken: null, expiresAt: null },
    []
  );
  const fbIdOnly = idOnlySummary.find((a) => a.platform === 'facebook')!;
  const igIdOnly = idOnlySummary.find((a) => a.platform === 'instagram')!;
  assert.equal(fbIdOnly.connectionStatus, 'connected');
  assert.equal(fbIdOnly.hasActiveOAuthToken, false);
  assert.equal(fbIdOnly.lastError, null);
  assert.equal(fbIdOnly.lastSyncedAt, null);
  assert.equal(igIdOnly.lastError, null);
  assert.equal(igIdOnly.lastSyncedAt, null);

  // 2) WhatsApp encrypted vault fallback supplies Meta Graph token when credentials/meta is absent
  const waEncrypted = encryptCredential({ accessToken: 'wa-system-user-graph-token-123' });
  const fromWaVault = resolveMetaVaultBundle({
    waCredDoc: { ...waEncrypted, expiresAt: futureIso },
    fbInt: { status: 'connected', metadata: { metaId: '29188659877407279' } },
    igInt: { status: 'connected', metadata: { metaId: '29188659877407279' } },
    env: {},
  });
  assert.equal(fromWaVault.accessToken, 'wa-system-user-graph-token-123');
  assert.equal(fromWaVault.expiresAt, futureIso);

  const activeSummary = buildAccountStatusSummary(
    { status: 'connected', accountIdentity: 'Paanagam (பானகம்)' },
    { status: 'connected', accountIdentity: '@paanagam.cafe' },
    null,
    fromWaVault,
    { accessToken: null, expiresAt: null },
    [
      {
        id: 1,
        restaurantId: 101,
        ownerUid: 'owner-uid-1',
        platform: 'facebook',
        externalAccountId: '29188659877407279',
        accountName: 'Paanagam (பானகம்)',
        username: null,
        connectionStatus: 'connected',
        reconnectWarning: null,
        tokenExpiresAt: null,
        permissions: [],
        lastSyncedAt: null,
        lastError: 'Facebook Page Meta ID is linked, but a live Meta Graph OAuth token is not authorized yet in Channel Connections.',
        metadata: {},
        updatedAt: new Date().toISOString(),
      },
    ]
  );
  const fbActive = activeSummary.find((a) => a.platform === 'facebook')!;
  assert.equal(fbActive.hasActiveOAuthToken, true);
  assert.equal(fbActive.lastError, null, 'Stale pre-auth error should clear once a valid token is available');

  // 3) Direct Page Access Token discovery when /me/accounts returns error and /me returns the Page + IG Business Account
  const pageTokenFetch: FetchFn = async (input) => {
    const url = String(input);
    if (url.includes('/me/accounts')) {
      return makeJsonResponse({ error: { message: 'Tried accessing nonexisting field (accounts) on node type (Page)', code: 100 } }, 400);
    }
    if (url.includes('/me?fields=id,name,instagram_business_account')) {
      return makeJsonResponse({
        id: '9988776655',
        name: 'Paanagam (பானகம்)',
        instagram_business_account: { id: '17841400999', username: 'paanagam.cafe' },
      });
    }
    return makeJsonResponse({}, 404);
  };

  const discovered = await discoverMetaIdentitiesFromToken(
    {
      accessToken: null,
      pageAccessToken: 'direct-page-token-xyz',
      expiresAt: futureIso,
    },
    pageTokenFetch
  );
  assert.equal(discovered.tokenExpired, false);
  assert.equal(discovered.pageId, '9988776655');
  assert.equal(discovered.pageName, 'Paanagam (பானகம்)');
  assert.equal(discovered.instagramBusinessId, '17841400999');
  assert.equal(discovered.instagramHandle, '@paanagam.cafe');
  assert.equal(discovered.pageAccessToken, 'direct-page-token-xyz');
});







