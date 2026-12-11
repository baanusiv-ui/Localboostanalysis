import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PROJECT_1_SYSTEM_INSTRUCTION,
  fetchProject2Data,
  enrichProject2Payload,
  clearProject1Cache,
  type Project2Payload,
} from '../src/services/project1Consumer.ts';

test('PROJECT_1_SYSTEM_INSTRUCTION enforces required governance constraints', () => {
  assert.ok(PROJECT_1_SYSTEM_INSTRUCTION.includes('PULL & AUTO-FETCH ONLY'));
  assert.ok(PROJECT_1_SYSTEM_INSTRUCTION.includes('<project2_supplied_data>'));
  assert.ok(PROJECT_1_SYSTEM_INSTRUCTION.includes('PRESERVATION OF IDENTITY'));
  assert.ok(PROJECT_1_SYSTEM_INSTRUCTION.includes('executiveBrief'));
  assert.ok(PROJECT_1_SYSTEM_INSTRUCTION.includes('recommendedActions'));
  assert.ok(PROJECT_1_SYSTEM_INSTRUCTION.includes('enrichedItems'));
});

test('fetchProject2Data caches and respects TTL', async () => {
  clearProject1Cache();
  let fetchCount = 0;

  // Mock global fetch
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    fetchCount++;
    const headers = init?.headers as Record<string, string>;
    assert.equal(headers['X-Handshake-Secret'], 'test-secret-123');
    return new Response(
      JSON.stringify({
        generatedAt: new Date().toISOString(),
        items: [
          { id: 'item-1', title: 'Test Item Alpha', score: 95 },
          { id: 'item-2', title: 'Test Item Beta', score: 80 },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as any;

  try {
    const config = {
      supplierLatestDataUrl: 'https://example.com/latest',
      handshakeSecret: 'test-secret-123',
      cacheTtlMs: 5000,
    };

    const res1 = await fetchProject2Data(config);
    assert.equal(fetchCount, 1);
    assert.equal(res1.items.length, 2);

    // Second call should hit cache without incrementing fetchCount
    const res2 = await fetchProject2Data(config);
    assert.equal(fetchCount, 1);
    assert.equal(res2.items[0].id, 'item-1');

    // Force refresh should increment fetchCount
    const res3 = await fetchProject2Data(config, { forceRefresh: true });
    assert.equal(fetchCount, 2);
    assert.equal(res3.items[1].title, 'Test Item Beta');
  } finally {
    globalThis.fetch = originalFetch;
    clearProject1Cache();
  }
});

test('enrichProject2Payload preserves exact ids and titles and adheres to schema contract', async () => {
  const samplePayload: Project2Payload = {
    generatedAt: '2026-12-09T12:00:00Z',
    items: [
      { id: 'p2-001', title: 'Coffee Bean Batch A', category: 'Inventory' },
      { id: 'p2-002', title: 'POS Receipt Terminal 3', category: 'Hardware' },
    ],
  };

  const enriched = await enrichProject2Payload(samplePayload, { apiKey: 'unit-test-only' }, async request => {
    assert.equal(request.config?.responseMimeType, 'application/json');
    assert.ok(String(request.contents).includes('<project2_supplied_data>'));
    return { text: JSON.stringify({
      executiveBrief: 'Fixture executive brief',
      recommendedActions: ['Review the supplied data'],
      enrichedItems: [
        { id: 'p2-002', title: 'Incorrect title from model', tier: 'High', rationale: 'Fixture rationale' },
        { id: 'p2-001', title: 'Changed title', tier: 'Standard', rationale: 'Fixture rationale' },
      ],
    }) };
  });
  assert.equal(enriched.executiveBrief, 'Fixture executive brief');
  assert.deepEqual(enriched.recommendedActions, ['Review the supplied data']);
  assert.deepEqual(enriched.enrichedItems.map(({id,title}) => ({id,title})), samplePayload.items.map(({id,title}) => ({id,title})));
  assert.equal(enriched.enrichedItems[1].tier, 'High');
});

test('enrichment rejects malformed model output without a network request', async () => {
  await assert.rejects(
    enrichProject2Payload({items: []}, {apiKey: 'unit-test-only'}, async () => ({text: 'not JSON'})),
    /Failed to parse Project 1 AI enrichment JSON response/
  );
});
