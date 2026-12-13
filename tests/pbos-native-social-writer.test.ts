import test from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryPbosAdapter, PBOS_FIRESTORE_COLLECTIONS as C } from '../src/services/pbos-firestore-store.ts';
import { normalizeNativeGrowthContentRecord } from '../src/services/digital-growth-engine.ts';
import { generateNativeSocialPostWriterPackage, buildNativeContentPerformanceInsights } from '../src/services/native-social-content-writer.ts';

test('native social draft ignores retired provider analytics and stores only an approval-gated draft', async () => {
  const adapter = createInMemoryPbosAdapter();
  await adapter.setDoc('pbosMakeAnalytics', 'isolated-test-record', { outletId: 'valayapatty-main', reach: 9000 });
  let calls = 0;
  const result = await generateNativeSocialPostWriterPackage({
    outletId: 'valayapatty-main', restaurantId: 1, kind: 'social_post', channel: 'instagram',
    language: 'en', topic: 'Coffee', actorUid: 'test-owner', adapter,
    aiClientOverride: { models: { generateContent: async () => {
      calls++;
      return { text: JSON.stringify({ title: 'Coffee', captionOrBody: 'Freshly brewed coffee.', hashtags: [] }) };
    } } },
  });
  assert.equal(calls, 1);
  assert.equal(result.insightsUsed.hasObservedData, false);
  assert.equal(result.insightsUsed.totalObservedReach, null);
  assert.equal(result.insightsUsed.totalObservedEngagements, null);
  assert.equal(result.item.approvalStatus, 'pending_human_approval');
  assert.equal(result.item.requiresHumanApproval, true);
  assert.deepEqual(result.item.targetPlatforms, ['instagram']);
  const stored = await adapter.getDoc(C.growthContentQueue, result.item.id);
  assert.ok(stored);
  assert.ok(!('makeJobId' in stored));
  assert.ok(!('lastDryRunJobId' in stored));
  assert.equal((await adapter.queryDocs('pbosMakeJobs', {field: 'outletId', value: 'valayapatty-main'})).length, 0);
  assert.equal(await adapter.getDoc('pbosMakeConfig', 'valayapatty-main'), null);
});

test('native writer rejects retired channels before generating content', async () => {
  const adapter = createInMemoryPbosAdapter();
  await assert.rejects(generateNativeSocialPostWriterPackage({
    kind: 'social_post', channel: 'make_router', language: 'en', topic: 'Coffee', actorUid: 'test-owner',
    adapter, aiClientOverride: { models: { generateContent: async () => { throw new Error('must not call provider'); } } },
  }), /Unsupported native content kind or channel/);
  const insights = await buildNativeContentPerformanceInsights({});
  assert.equal(insights.hasObservedData, false);
  assert.equal(insights.topPlatform, null);
  assert.deepEqual(insights.bestIstWindows, []);
});

test('historical transport-only drafts are excluded, but native draft data survives normalization', () => {
  assert.equal(normalizeNativeGrowthContentRecord({ kind: 'make_scheduled_post', channel: 'instagram' }), null);
  assert.equal(normalizeNativeGrowthContentRecord({ kind: 'social_post', channel: 'make_router' }), null);
  const raw = { kind: 'social_post', channel: 'instagram', title: 'Native post', captionOrBody: 'Coffee',
    outletId: 'valayapatty-main', makeJobId: 'legacy', lastDryRunJobId: 'legacy', lastDryRunAt: 'old',
    dailyBatchIstDate: 'old', publishedPostIds: { instagram: 'confirmed-native-id' } };
  const cleaned = normalizeNativeGrowthContentRecord(raw);
  assert.ok(cleaned);
  assert.equal(cleaned.title, raw.title);
  assert.deepEqual(cleaned.publishedPostIds, raw.publishedPostIds);
  for (const key of ['makeJobId', 'lastDryRunJobId', 'lastDryRunAt', 'dailyBatchIstDate']) assert.equal(key in cleaned, false);
  assert.equal(raw.makeJobId, 'legacy');
});
