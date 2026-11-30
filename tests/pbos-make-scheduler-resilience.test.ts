import test from 'node:test';
import assert from 'node:assert/strict';
import { runDaily6AmIstContentCheck, getOrCreateMakeConfig } from '../src/services/make-automation-engine.ts';
import { createInMemoryPbosAdapter, PBOS_FIRESTORE_COLLECTIONS as C } from '../src/services/pbos-firestore-store.ts';

const now = new Date('2026-11-30T01:00:00Z');
const response = { text: JSON.stringify({ title: 'Coffee', hook: 'Morning', captionOrBody: 'Coffee', cta: 'Visit', hashtags: ['#Coffee'], alternativeHooks: [], imagePrompt: 'Coffee', videoScript: 'Coffee' }) };
const ai = { models: { generateContent: async () => response } };
const outletId = 'scheduler-test';
const key = 'make_daily_6am:scheduler-test:2026-11-30';

test('concurrent workers commit only one draft', async () => {
  const adapter = createInMemoryPbosAdapter();
  const args = { outletId, now, adapter, aiClientOverride: ai };
  const results = await Promise.all([runDaily6AmIstContentCheck(args), runDaily6AmIstContentCheck(args)]);
  assert.equal(results.filter(r => r.executed).length, 1);
  assert.equal((await adapter.queryDocs(C.growthContentQueue)).length, 1);
});

test('expired lease recovers after restart and completed day stays closed', async () => {
  const adapter = createInMemoryPbosAdapter();
  await adapter.setDoc(C.idempotency, key, { status: 'running', leaseToken: 'old', leaseUntil: 1 });
  const restarted = createInMemoryPbosAdapter(adapter.backingStore);
  const args = { outletId, now, adapter: restarted, aiClientOverride: ai };
  assert.equal((await runDaily6AmIstContentCheck(args)).executed, true);
  assert.equal((await runDaily6AmIstContentCheck(args)).executed, false);
  assert.equal((await restarted.queryDocs(C.growthContentQueue)).length, 1);
});

test('failed Gemini generation can retry without duplicate draft', async () => {
  const adapter = createInMemoryPbosAdapter();
  const args = { outletId, now, adapter };
  await assert.rejects(runDaily6AmIstContentCheck({ ...args, aiClientOverride: { models: { generateContent: async () => { throw new Error('mock failure'); } } } }));
  assert.equal((await adapter.getDoc(C.idempotency, key))?.status, 'failed');
  assert.equal((await runDaily6AmIstContentCheck({ ...args, aiClientOverride: ai })).executed, true);
  assert.equal((await adapter.queryDocs(C.growthContentQueue)).length, 1);
});

test('owner stop during generation prevents draft commit', async () => {
  const adapter = createInMemoryPbosAdapter();
  const result = await runDaily6AmIstContentCheck({ outletId, now, adapter, aiClientOverride: { models: { generateContent: async () => {
    const cfg = await getOrCreateMakeConfig({ outletId, adapter });
    await adapter.setDoc(C.makeConfig, outletId, { ...cfg, autoDaily6AmIstEnabled: false });
    return response;
  } } } });
  assert.equal(result.executed, false);
  assert.equal((await adapter.queryDocs(C.growthContentQueue)).length, 0);
});

test('different outlets have independent daily locks', async () => {
  const adapter = createInMemoryPbosAdapter();
  const results = await Promise.all(['outlet-a', 'outlet-b'].map(outletId => runDaily6AmIstContentCheck({ outletId, now, adapter, aiClientOverride: ai })));
  assert.equal(results.filter(r => r.executed).length, 2);
  assert.equal((await adapter.queryDocs(C.growthContentQueue)).length, 2);
});


test('first manual batch persists default configuration and completion date', async () => {
  const adapter = createInMemoryPbosAdapter();
  const result = await runDaily6AmIstContentCheck({ outletId, now, adapter, forceManual: true, aiClientOverride: ai });
  assert.equal(result.executed, true);
  const config = await adapter.getDoc(C.makeConfig, outletId);
  assert.equal(config?.lastDailyBatchIstDate, '2026-11-30');
  assert.equal(config?.autoDaily6AmIstEnabled, true);
});

test('manual batch preserves existing disabled scheduler setting', async () => {
  const adapter = createInMemoryPbosAdapter();
  const cfg = await getOrCreateMakeConfig({ outletId, adapter });
  await adapter.setDoc(C.makeConfig, outletId, { ...cfg, autoDaily6AmIstEnabled: false });
  const result = await runDaily6AmIstContentCheck({ outletId, now, adapter, forceManual: true, aiClientOverride: ai });
  assert.equal(result.executed, true);
  const config = await adapter.getDoc(C.makeConfig, outletId);
  assert.equal(config?.autoDaily6AmIstEnabled, false);
  assert.equal(config?.lastDailyBatchIstDate, '2026-11-30');
});
