import test from 'node:test';
import assert from 'node:assert/strict';
import { isSeededUnifiedFeedbackRecord } from '../src/db/purge-test-data.ts';
import {
  enrichMetaMetricsSnapshotWithPersistentConnection,
  ensurePersistentMetaConnectionState,
  isSyntheticMetaToken,
} from '../src/services/unified-feedback-service.ts';
import {
  fetchExternalReviewsForMode,
  SAMPLE_TEST_REVIEWS,
} from '../src/services/review-responder-service.ts';
import {
  fetchMetaInsights,
  resolveDateWindow,
} from '../src/services/data-intelligence-connectors.ts';

test('isSeededUnifiedFeedbackRecord matches all 8 legacy seeded reviewers and spares genuine reviews', () => {
  const seededAuthors = [
    'Karthikeyan Subramanian',
    'Meenakshi Sundaram',
    'Ramesh Babu',
    'Ramesh Babu (Website Order #PN-408)',
    '@arun_foodie_tn',
    '@divya_travels_south',
    'Anitha Rajendran',
    'Anitha Rajendran (+91 9842* ***12)',
    'Senthil Nathan',
    'Priya Dharshini',
  ];

  for (const authorName of seededAuthors) {
    assert.equal(
      isSeededUnifiedFeedbackRecord({ authorName }),
      true,
      `Expected seeded author "${authorName}" to be matched for purge`
    );
  }

  assert.equal(
    isSeededUnifiedFeedbackRecord({
      externalId: 'gbp_rev_paanagam_valaiyappatti_101',
      authorName: 'Any Name',
    }),
    true
  );

  assert.equal(
    isSeededUnifiedFeedbackRecord({
      authorName: 'Lakshmi Narayanan',
      externalId: 'live_gbp_998877',
      comment: 'Wonderful filter coffee on Trichy Road!',
    }),
    false
  );
});

test('Meta persistent connection rejects synthetic tokens and produces zero fabricated fallback metrics', async () => {
  assert.equal(isSyntheticMetaToken('EAAPaanagamSysUser123456'), true);
  assert.equal(isSyntheticMetaToken(''), true);
  assert.equal(isSyntheticMetaToken(null), true);
  assert.equal(isSyntheticMetaToken('EAALiveRealOAuthTokenXYZ'), false);

  const prevTokens = {
    META_SYSTEM_USER_TOKEN: process.env.META_SYSTEM_USER_TOKEN,
    META_BUSINESS_SYSTEM_USER_TOKEN: process.env.META_BUSINESS_SYSTEM_USER_TOKEN,
    META_PERMANENT_PAGE_TOKEN: process.env.META_PERMANENT_PAGE_TOKEN,
    META_PAGE_ACCESS_TOKEN: process.env.META_PAGE_ACCESS_TOKEN,
    META_ACCESS_TOKEN: process.env.META_ACCESS_TOKEN,
    FACEBOOK_PAGE_ACCESS_TOKEN: process.env.FACEBOOK_PAGE_ACCESS_TOKEN,
    FACEBOOK_ACCESS_TOKEN: process.env.FACEBOOK_ACCESS_TOKEN,
    INSTAGRAM_ACCESS_TOKEN: process.env.INSTAGRAM_ACCESS_TOKEN,
    REVIEW_RESPONDER_META_PAGE_ACCESS_TOKEN: process.env.REVIEW_RESPONDER_META_PAGE_ACCESS_TOKEN,
  };

  for (const key of Object.keys(prevTokens)) {
    delete process.env[key];
  }

  try {
    const result = await ensurePersistentMetaConnectionState({
      existingVaultToken: 'EAAPaanagamSysUserSyntheticLegacyToken',
    });

    assert.equal(result.accessToken, null);
    assert.equal(result.state.connected, false);
    assert.equal(result.state.tokenValidityStatus, 'NOT_CONFIGURED');
    assert.deepEqual(result.state.verifiedScopes, []);

    const dateWindow = resolveDateWindow({ preset: '30d' });
    const rawDisconnectedSnapshot = await fetchMetaInsights({
      credentials: {
        accessToken: null,
        facebookPageId: null,
        facebookPageName: null,
        instagramBusinessId: null,
        instagramHandle: null,
      },
      dateWindow,
    });

    const enriched = enrichMetaMetricsSnapshotWithPersistentConnection({
      rawSnapshot: rawDisconnectedSnapshot,
      persistentState: result.state,
      restaurantId: 999999,
      ownerUid: 'test-owner-uid',
      dateWindow,
    });

    assert.equal(enriched.connected, false);
    assert.equal(enriched.facebook.followers, null);
    assert.equal(enriched.facebook.reach, null);
    assert.equal(enriched.instagram.followers, null);
    assert.equal(enriched.instagram.reach, null);
    assert.deepEqual(enriched.dailySeries, []);
    assert.deepEqual(enriched.topPosts, []);
  } finally {
    for (const [k, v] of Object.entries(prevTokens)) {
      if (v !== undefined) process.env[k] = v;
    }
  }
});

test('Review Responder has zero built-in sample reviews', async () => {
  assert.deepEqual(SAMPLE_TEST_REVIEWS, []);
  const fetched = await fetchExternalReviewsForMode('test');
  assert.deepEqual(fetched, []);
});
