import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PROJECT_1_SYSTEM_INSTRUCTION,
  fetchProject2Data,
  enrichProject2Payload,
  reconcileProject1Enrichment,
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

test('Project 1 enrichment preserves exact IDs, titles, order, and supports missing AI items offline', () => {
  const samplePayload: Project2Payload = {
    generatedAt: '2026-12-09T12:00:00Z',
    items: [
      { id: 'p2-001', title: 'Coffee Bean Batch A', category: 'Inventory' },
      { id: 'p2-002', title: 'POS Receipt Terminal 3', category: 'Hardware' },
      { id: 3, title: 'Numerically identified item' },
    ],
  };
  const output = reconcileProject1Enrichment(samplePayload, {
    executiveBrief: 'Verified synthetic analysis',
    recommendedActions: ['Review supplied figures'],
    enrichedItems: [
      { id: 'p2-002', title: 'Untrusted renamed title', tier: 'Tier 1', rationale: 'Second item enriched' },
      { id: 'p2-001', title: 'Another incorrect title', tier: 'Tier 2', rationale: 'First item enriched' },
    ],
  });
  assert.equal(output.executiveBrief, 'Verified synthetic analysis');
  assert.deepEqual(output.recommendedActions, ['Review supplied figures']);
  assert.deepEqual(output.enrichedItems.map(item => [item.id, item.title]), [
    ['p2-001', 'Coffee Bean Batch A'],
    ['p2-002', 'POS Receipt Terminal 3'],
    [3, 'Numerically identified item'],
  ]);
  assert.deepEqual(output.enrichedItems.map(item => item.tier), ['Tier 2', 'Tier 1', 'Standard']);
  assert.equal(output.enrichedItems[2].rationale, 'Analyzed via Project 1 pipeline.');
});

test('Project 1 enrichment rejects missing credentials without making a network request', async () => {
  const priorKey = process.env.GEMINI_API_KEY;
  const originalFetch = globalThis.fetch;
  try {
    delete process.env.GEMINI_API_KEY;
    await assert.rejects(
      enrichProject2Payload({ items: [{ id: 'one', title: 'Synthetic' }] }),
      /Missing GEMINI_API_KEY/,
    );
    assert.equal(globalThis.fetch, originalFetch);
  } finally {
    if (priorKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = priorKey;
  }
});

test('Project 2 pull fails closed when handshake credential is absent', async () => {
  const previous = process.env.HANDSHAKE_SECRET;
  const originalFetch = globalThis.fetch;
  let requests = 0;
  clearProject1Cache();
  try {
    delete process.env.HANDSHAKE_SECRET;
    globalThis.fetch = (async () => {
      requests++;
      throw new Error('Unexpected network call');
    }) as typeof fetch;
    await assert.rejects(
      fetchProject2Data({}, { forceRefresh: true }),
      /Project 2 handshake credential is not configured/,
    );
    assert.equal(requests, 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (previous === undefined) delete process.env.HANDSHAKE_SECRET;
    else process.env.HANDSHAKE_SECRET = previous;
    clearProject1Cache();
  }
});


test('Project 2 upstream errors never expose provider payloads, request URLs or transport details', async () => {
  const originalFetch = globalThis.fetch;
  const config = {
    supplierLatestDataUrl: 'https://example.invalid/latest?marker=private-url-fixture',
    handshakeSecret: 'test-secret-123',
  };
  clearProject1Cache();
  try {
    globalThis.fetch = (async () => { throw new Error('private-transport-fixture'); }) as typeof fetch;
    await assert.rejects(fetchProject2Data(config, { forceRefresh: true }), { message: 'Failed to pull Project 2 data.' });
    globalThis.fetch = (async () => new Response('private-provider-fixture', { status: 502 })) as typeof fetch;
    await assert.rejects(fetchProject2Data(config, { forceRefresh: true }), { message: 'Project 2 data pull failed with status 502.' });
  } finally {
    globalThis.fetch = originalFetch;
    clearProject1Cache();
  }
});
