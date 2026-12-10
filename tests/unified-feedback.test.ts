import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  OPERATIONAL_TOPIC_TAGS,
  REQUIRED_META_PERSISTENT_SCOPES,
  buildUnifiedFeedbackDedupeKey,
  classifyFeedbackDeterministically,
  enrichMetaMetricsSnapshotWithPersistentConnection,
  ensurePersistentMetaConnectionState,
  exchangeOrRefreshLongLivedMetaToken,
} from '../src/services/unified-feedback-service.ts';
import {
  buildDeterministicDataIntelligence,
  buildGbpMetricsSnapshot,
  buildInternalDataSnapshot,
  buildReviewsMetricsSnapshot,
  buildCompetitorSnapshot,
  fetchGa4Metrics,
  fetchMetaInsights,
  resolveDateWindow,
} from '../src/services/data-intelligence-connectors.ts';

test('Persistent Meta Connection enforces all 7 required scopes and remains disconnected until a real token is provided', async () => {
  assert.deepEqual(REQUIRED_META_PERSISTENT_SCOPES, [
    'pages_show_list',
    'pages_read_engagement',
    'pages_manage_engagement',
    'read_insights',
    'instagram_basic',
    'instagram_manage_insights',
    'instagram_manage_comments',
  ]);

  const vaultFile = path.resolve(process.cwd(), 'data', 'meta-persistent-connection.json');
  const hadVaultBefore = fs.existsSync(vaultFile);
  const previousVaultContent = hadVaultBefore ? fs.readFileSync(vaultFile, 'utf8') : null;

  try {
    // Without any configured live token, connection must stay truthfully disconnected (no synthetic token)
    const unconfigured = await ensurePersistentMetaConnectionState({
      existingVaultToken: null,
    });
    assert.equal(unconfigured.state.connected, false);
    assert.equal(unconfigured.state.tokenValidityStatus, 'NOT_CONFIGURED');
    assert.equal(unconfigured.accessToken, null);
    assert.equal(unconfigured.state.verifiedScopes.length, 0);
    assert.equal(unconfigured.state.missingScopes.length, 7);

    // With a genuine non-synthetic vault token, connection activates cleanly
    const connected = await ensurePersistentMetaConnectionState({
      existingVaultToken: 'EAALiveRealMetaPageToken1234567890',
      existingExpiresAt: null,
    });
    assert.equal(connected.state.connected, true);
    assert.equal(connected.state.tokenValidityStatus, 'ACTIVE');
    assert.equal(connected.state.verifiedScopes.length, 7);
    assert.equal(connected.state.missingScopes.length, 0);
    assert.ok((connected.accessToken || '').length > 10);

    // A failed exchange preserves the original token expiry.
    const soonIso = new Date(Date.now() + 2 * 86400_000).toISOString();
    const refreshed = await exchangeOrRefreshLongLivedMetaToken({
      currentToken: 'EAAShortLivedExpiringToken1234567890',
      currentExpiresAt: soonIso,
      nonExpiring: false,
      fetchImpl: async () => Response.json({}, { status: 400 }),
    });
    assert.equal(refreshed.validityStatus, 'EXPIRING_SOON');
    assert.equal(refreshed.expiresAt, soonIso);
    assert.equal(refreshed.nonExpiring, false);
  } finally {
    if (hadVaultBefore && previousVaultContent !== null) {
      fs.writeFileSync(vaultFile, previousVaultContent, 'utf8');
    } else if (fs.existsSync(vaultFile)) {
      fs.unlinkSync(vaultFile);
    }
  }
});

test('Meta expiry overrides stale non-expiring metadata, while an explicit system grant keeps its lifecycle', async () => {
  const expiredAt = new Date(Date.now() - 60_000).toISOString();
  const fetchImpl: typeof fetch = async () => Response.json({}, { status: 400 });
  const expired = await exchangeOrRefreshLongLivedMetaToken({
    currentToken: 'sample',
    currentExpiresAt: expiredAt,
    nonExpiring: true,
    fetchImpl,
  });
  assert.equal(expired.validityStatus, 'EXPIRED');
  assert.equal(expired.expiresAt, expiredAt);
  assert.equal(expired.nonExpiring, false);
  const systemGrant = await exchangeOrRefreshLongLivedMetaToken({
    currentToken: 'sample',
    currentExpiresAt: null,
    nonExpiring: true,
    fetchImpl: async () => { assert.fail('No exchange is expected for an explicit system grant'); },
  });
  assert.equal(systemGrant.nonExpiring, true);
  assert.equal(systemGrant.expiresAt, null);
  const unspecified = await exchangeOrRefreshLongLivedMetaToken({ currentToken: 'sample' });
  assert.equal(unspecified.nonExpiring, false);
});

test('Unified Analytics Meta Performance (FB & IG) never fabricates reach or followers when disconnected', async () => {
  const dateWindow = resolveDateWindow({ preset: '30d' });
  const rawMeta = await fetchMetaInsights({
    credentials: {
      accessToken: null,
      facebookPageId: null,
      facebookPageName: 'Paanagam (பானகம்)',
      instagramBusinessId: null,
      instagramHandle: '@paanagam.cafe',
    },
    dateWindow,
  });

  assert.equal(rawMeta.connected, false);

  const { state } = await ensurePersistentMetaConnectionState({ existingVaultToken: null });
  const enrichedMeta = enrichMetaMetricsSnapshotWithPersistentConnection({
    rawSnapshot: rawMeta,
    persistentState: state,
    restaurantId: 101,
    ownerUid: 'owner_test_uid',
    dateWindow,
  });

  assert.equal(enrichedMeta.connected, false);
  assert.equal(enrichedMeta.facebook.reach, null);
  assert.equal(enrichedMeta.facebook.followers, null);
  assert.equal(enrichedMeta.instagram.reach, null);
  assert.equal(enrichedMeta.instagram.followers, null);
  assert.deepEqual(enrichedMeta.dailySeries, []);
  assert.deepEqual(enrichedMeta.topPosts, []);
});

test('Bilingual (English + Tamil) feedback classification assigns sentiment, operational topic tags, and bilingual owner reply drafts', () => {
  const dedupe1 = buildUnifiedFeedbackDedupeKey({
    sourceChannel: 'google_business',
    externalId: 'gbp_101',
    authorName: 'Karthik',
    comment: 'பானகம் மற்றும் பில்டர் காபி சுவை அருமை!',
  });
  const dedupe2 = buildUnifiedFeedbackDedupeKey({
    sourceChannel: 'google_business',
    externalId: 'gbp_101',
    authorName: 'Karthik',
    comment: 'பானகம் மற்றும் பில்டர் காபி சுவை அருமை!',
  });
  assert.equal(dedupe1, dedupe2);

  const positiveTa = classifyFeedbackDeterministically({
    authorName: 'Karthikeyan',
    comment:
      'வளையப்பட்டி திருச்சி சாலையில் மிகச்சிறந்த பில்டர் காபி மற்றும் பாரம்பரிய பானகம்! Clean ambience and reasonable price.',
    explicitRating: 5,
    sourceChannel: 'google_business',
    feedbackKind: 'review',
  });
  assert.equal(positiveTa.sentiment, 'POSITIVE');
  assert.equal(positiveTa.rating, 5);
  assert.ok(
    positiveTa.operationalTopicTags.includes('Filter Coffee / Paanagam')
  );
  assert.ok(
    positiveTa.operationalTopicTags.includes('Cleanliness & Ambience')
  );
  assert.ok(positiveTa.suggestedReplyTamil.includes('வணக்கம்'));
  assert.ok(positiveTa.suggestedReplyEnglish.includes('Vanakkam'));

  const complaintEn = classifyFeedbackDeterministically({
    authorName: 'Meenakshi',
    comment:
      'Filter coffee taste was good but takeaway parcel packaging leaked and waiting time at the counter was 20 minutes slow.',
    explicitRating: 2,
    sourceChannel: 'whatsapp_gateway',
    feedbackKind: 'whatsapp_feedback',
  });
  assert.equal(complaintEn.sentiment, 'NEGATIVE');
  assert.equal(complaintEn.complaintFlag, true);
  assert.ok(complaintEn.operationalTopicTags.includes('Service Speed'));
  assert.ok(complaintEn.operationalTopicTags.includes('Delivery / Packaging'));
  for (const tag of complaintEn.operationalTopicTags) {
    assert.ok(
      (OPERATIONAL_TOPIC_TAGS as readonly string[]).includes(tag),
      `Unexpected operational topic tag: ${tag}`
    );
  }
});
