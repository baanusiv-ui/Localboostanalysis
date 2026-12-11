import test from 'node:test';
import assert from 'node:assert/strict';

import {
  discoverAIRouterModelsDetailed,
  executeAIRouterCompletion,
  executeAIRouterJson,
  probeAIRouterConnection,
  resetAIRouterRuntimeCacheForTest,
  resolveEffectiveAIRouterModel,
  setConfiguredAIRouterModel,
  setPreferredTextAiProvider,
  shouldUseAIRouterForText,
} from '../src/services/airouter-provider.ts';
import {
  createInMemoryPbosAdapter,
  PBOS_FIRESTORE_COLLECTIONS as C,
} from '../src/services/pbos-firestore-store.ts';
import {
  getOrCreateMakeConfig,
  retryMakeJob,
  sanitizeMakeConfigForClient,
  sendSocialContentToMake,
} from '../src/services/make-automation-engine.ts';
import {
  acknowledgeProcurementAlert,
  adjustInventoryAndSyncWebsite,
  calculateSafetyThreshold,
  getPbosOperationalState,
  recordBillAndRunWorkflows,
  recordPurchaseAndAddFifoLot,
  type PbosProcurementAlertRecord,
} from '../src/services/pbos-internal-workflows.ts';

function withMockedEnvAndFetch(
  envOverrides: Record<string, string | undefined>,
  fetchHandler: typeof fetch,
  fn: () => Promise<void>
): Promise<void> {
  const prevFetch = globalThis.fetch;
  const prevEnv: Record<string, string | undefined> = {};
  for (const key of Object.keys(envOverrides)) {
    prevEnv[key] = process.env[key];
    const val = envOverrides[key];
    if (val === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = val;
    }
  }
  globalThis.fetch = fetchHandler;
  return fn().finally(() => {
    globalThis.fetch = prevFetch;
    for (const key of Object.keys(envOverrides)) {
      if (prevEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prevEnv[key];
      }
    }
  });
}

test('1. AIRouter missing API key reports missing status without guessing models', async () => {
  resetAIRouterRuntimeCacheForTest();
  await withMockedEnvAndFetch(
    { AIROUTER_API_KEY: undefined, AIROUTER_DEFAULT_MODEL: undefined, AIROUTER_BASE_URL: undefined },
    async () => {
      throw new Error('fetch should not be called when API key is missing');
    },
    async () => {
      assert.equal(shouldUseAIRouterForText(), false);
      const discovery = await discoverAIRouterModelsDetailed(undefined, true);
      assert.equal(discovery.ok, false);
      assert.equal(discovery.keyStatus, 'missing');
      assert.deepEqual(discovery.models, []);

      const probe = await probeAIRouterConnection();
      assert.equal(probe.ok, false);
      assert.equal(probe.keyStatus, 'missing');
      assert.equal(probe.status, 'unconfigured');
    }
  );
});

test('2. AIRouter invalid API key (HTTP 401) reports invalid status clearly', async () => {
  resetAIRouterRuntimeCacheForTest();
  await withMockedEnvAndFetch(
    { AIROUTER_API_KEY: 'invalid_test_key', AIROUTER_BASE_URL: 'https://api.airouter.in/v1' },
    async (input) => {
      assert.equal(String(input), 'https://api.airouter.in/v1/models');
      return new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    },
    async () => {
      const probe = await probeAIRouterConnection();
      assert.equal(probe.ok, false);
      assert.equal(probe.keyStatus, 'invalid');
      assert.equal(probe.statusCode, 401);
      assert.match(probe.error || '', /Invalid AIRouter API key/i);
    }
  );
});

test('3. AIRouter live model discovery, chat completions, and response_format fallback', async () => {
  resetAIRouterRuntimeCacheForTest();
  const seenCalls: Array<{ url: string; method: string; auth?: string; body?: any }> = [];
  let chatAttempt = 0;

  await withMockedEnvAndFetch(
    {
      AIROUTER_API_KEY: 'ar_live_secret_test',
      AIROUTER_BASE_URL: 'https://api.airouter.in/v1',
      AIROUTER_DEFAULT_MODEL: undefined,
      AI_PRIMARY_PROVIDER: undefined,
    },
    async (input, init) => {
      const url = String(input);
      const method = String(init?.method || 'GET').toUpperCase();
      const headers = (init?.headers || {}) as Record<string, string>;
      const parsedBody = init?.body ? JSON.parse(String(init.body)) : undefined;
      seenCalls.push({ url, method, auth: headers.Authorization, body: parsedBody });

      if (url.endsWith('/models') && method === 'GET') {
        return new Response(
          JSON.stringify({
            data: [
              { id: 'whisper-1', owned_by: 'openai' },
              { id: 'text-embedding-3-small', owned_by: 'openai' },
              { id: 'airouter/live-text-alpha', name: 'Live Text Alpha', owned_by: 'airouter' },
              { id: 'airouter/live-text-beta', name: 'Live Text Beta', owned_by: 'airouter' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/chat/completions') && method === 'POST') {
        chatAttempt += 1;
        if (chatAttempt === 1 && parsedBody?.response_format) {
          return new Response(
            JSON.stringify({ error: { message: 'response_format json_object is unsupported for this model' } }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            id: 'chatcmpl_123',
            model: parsedBody?.model,
            choices: [
              {
                message: {
                  content: parsedBody?.messages?.[1]?.content === 'Ping'
                    ? 'ok'
                    : '```json\n{"headline":"Filter Coffee Morning","status":"ready"}\n```',
                },
              },
            ],
            usage: { prompt_tokens: 24, completion_tokens: 18, total_tokens: 42 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      throw new Error(`Unexpected fetch URL: ${method} ${url}`);
    },
    async () => {
      assert.equal(shouldUseAIRouterForText(), true);
      setPreferredTextAiProvider('gemini');
      assert.equal(shouldUseAIRouterForText(), false);
      setPreferredTextAiProvider('airouter');
      assert.equal(shouldUseAIRouterForText(), true);

      const discovery = await discoverAIRouterModelsDetailed(undefined, true);
      assert.equal(discovery.ok, true);
      assert.equal(discovery.keyStatus, 'connected');
      assert.deepEqual(
        discovery.models.map((m) => m.id),
        ['airouter/live-text-alpha', 'airouter/live-text-beta']
      );

      // Resolves dynamically discovered model without guessing any hardcoded slug
      const resolvedModel = await resolveEffectiveAIRouterModel();
      assert.equal(resolvedModel, 'airouter/live-text-alpha');

      setConfiguredAIRouterModel('airouter/live-text-beta');
      const jsonOut = await executeAIRouterJson<{ headline: string; status: string }>({
        systemPrompt: 'Generate bilingual cafe copy.',
        userPrompt: 'Create filter coffee headline.',
      });
      assert.equal(jsonOut.model, 'airouter/live-text-beta');
      assert.equal(jsonOut.parsed.headline, 'Filter Coffee Morning');
      assert.equal(jsonOut.tokensUsed, 42);
      assert.equal(chatAttempt, 2);
      assert.equal(seenCalls[1].auth, 'Bearer ar_live_secret_test');
      assert.deepEqual(seenCalls[1].body.response_format, { type: 'json_object' });
      assert.equal(seenCalls[2].body.response_format, undefined);

      const probe = await probeAIRouterConnection('airouter/live-text-beta');
      assert.equal(probe.ok, true);
      assert.equal(probe.status, 'healthy');
      assert.equal(probe.modelsCount, 2);

      const plainCompletion = await executeAIRouterCompletion({
        systemPrompt: 'Reply shortly.',
        userPrompt: 'Ping',
      });
      assert.equal(plainCompletion.text, 'ok');
    }
  );
});

test('4. PBOS Social Automation Send to Make posts structured payload, prevents duplicates, and logs failures for retry', async () => {
  const adapter = createInMemoryPbosAdapter();
  const dispatchedRequests: Array<{ url: string; method: string; headers: Record<string, string>; body: any }> = [];
  let failFirstAttempt = false;

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = (init?.headers || {}) as Record<string, string>;
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    dispatchedRequests.push({ url, method: String(init?.method || 'POST'), headers, body });

    if (failFirstAttempt) {
      return new Response(JSON.stringify({ error: 'Upstream Make timeout' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ accepted: true, executionId: 'mk_exec_9001' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  const prevWebhookEnv = process.env.MAKE_WEBHOOK_URL;
  process.env.MAKE_WEBHOOK_URL = 'https://hook.eu2.make.com/test_social_webhook_token';

  try {
    // 4a. Sanitized config never leaks raw webhookUrl to frontend
    const cfg = await getOrCreateMakeConfig({ outletId: 'paanagam-valayapatty', adapter });
    const clientSafe = sanitizeMakeConfigForClient(cfg);
    assert.equal(clientSafe.webhookUrl, '');

    // 4b. Send to Make sends exact JSON payload with Content-Type: application/json
    const first = await sendSocialContentToMake({
      outletId: 'paanagam-valayapatty',
      campaignId: 404,
      platform: 'Instagram',
      pageName: 'Paanagam Café Valayapatty',
      postType: 'Reel',
      caption: 'காலை 5 மணி பில்டர் காபி @ Paanagam Café',
      mediaUrl: 'https://cdn.example.com/coffee.jpg',
      scheduledAt: '2026-12-01T06:00:00+05:30',
      actorUid: 'owner_test_1',
      adapter,
      fetchImpl: mockFetch,
    });

    assert.equal(first.ok, true);
    assert.equal(first.duplicatePrevented, false);
    assert.equal(first.httpStatus, 200);
    assert.deepEqual(first.makeResponse, { accepted: true, executionId: 'mk_exec_9001' });
    assert.equal(first.job.status, 'webhook_accepted');
    assert.equal(dispatchedRequests.length, 1);
    assert.equal(dispatchedRequests[0].url, 'https://hook.eu2.make.com/test_social_webhook_token');
    assert.equal(dispatchedRequests[0].headers['Content-Type'], 'application/json');
    assert.equal(dispatchedRequests[0].body.event, 'social_content_ready');
    assert.equal(dispatchedRequests[0].body.source, 'PBOS AI Studio');
    assert.equal(dispatchedRequests[0].body.platform, 'Instagram');
    assert.equal(dispatchedRequests[0].body.page_name, 'Paanagam Café Valayapatty');
    assert.equal(dispatchedRequests[0].body.post_type, 'Reel');
    assert.equal(dispatchedRequests[0].body.caption, 'காலை 5 மணி பில்டர் காபி @ Paanagam Café');
    assert.equal(dispatchedRequests[0].body.media_url, 'https://cdn.example.com/coffee.jpg');
    assert.equal(dispatchedRequests[0].body.scheduled_at, '2026-12-01T06:00:00+05:30');
    assert.equal(dispatchedRequests[0].body.approval_status, 'pending');
    assert.ok(!Number.isNaN(Date.parse(dispatchedRequests[0].body.created_at)));

    // 4c. Duplicate submission is prevented without calling webhook again
    const duplicate = await sendSocialContentToMake({
      outletId: 'paanagam-valayapatty',
      campaignId: 404,
      platform: 'Instagram',
      pageName: 'Paanagam Café Valayapatty',
      postType: 'Reel',
      caption: 'காலை 5 மணி பில்டர் காபி @ Paanagam Café',
      mediaUrl: 'https://cdn.example.com/coffee.jpg',
      scheduledAt: '2026-12-01T06:00:00+05:30',
      actorUid: 'owner_test_1',
      adapter,
      fetchImpl: mockFetch,
    });

    assert.equal(duplicate.ok, true);
    assert.equal(duplicate.duplicatePrevented, true);
    assert.equal(dispatchedRequests.length, 1);

    // 4d. Failed request logs a failed job that can be retried cleanly
    failFirstAttempt = true;
    const failed = await sendSocialContentToMake({
      outletId: 'paanagam-valayapatty',
      campaignId: 405,
      platform: 'Google Business Profile',
      pageName: 'Paanagam Café',
      postType: 'Offer',
      caption: 'Evening Karupatti Coffee Special',
      actorUid: 'owner_test_1',
      adapter,
      fetchImpl: mockFetch,
    });

    assert.equal(failed.ok, false);
    assert.equal(failed.httpStatus, 502);
    assert.equal(failed.job.status, 'failed');
    const savedFailedJob = await adapter.getDoc<any>(C.makeJobs, failed.job.jobId);
    assert.equal(savedFailedJob?.status, 'failed');

    failFirstAttempt = false;
    const retried = await retryMakeJob({
      outletId: 'paanagam-valayapatty',
      jobId: failed.job.jobId,
      actorUid: 'owner_test_1',
      adapter,
      fetchImpl: mockFetch,
    });

    assert.equal(retried.ok, true);
    assert.equal(retried.job.status, 'webhook_accepted');
    assert.equal(retried.job.retryCount, 1);
    assert.equal(dispatchedRequests.length, 3);
    assert.equal(dispatchedRequests[2].body.event, 'social_content_ready');
    assert.equal(dispatchedRequests[2].body.platform, 'Google Business Profile');
  } finally {
    if (prevWebhookEnv === undefined) {
      delete process.env.MAKE_WEBHOOK_URL;
    } else {
      process.env.MAKE_WEBHOOK_URL = prevWebhookEnv;
    }
  }
});

test('5. Inventory FIFO automated reorder trigger notifies procurement manager on threshold breach and auto-resolves on replenishment', async () => {
  const adapter = createInMemoryPbosAdapter();
  const outletId = 'valayapatty-main';

  // Seed default outlet state & inspect coffee decoction batch threshold
  const initialState = await getPbosOperationalState(outletId, { adapter });
  const coffeeBatch = initialState.inventory.find((b) => b.ingredientCode === 'ING-COFFEE-DECOCTION');
  assert.ok(coffeeBatch, 'ING-COFFEE-DECOCTION batch should exist in seeded FIFO inventory');
  const coffeeSku = coffeeBatch.affectedSkus[0] || initialState.catalog[0].sku;

  const safetyThreshold = calculateSafetyThreshold(coffeeBatch);
  assert.ok(safetyThreshold >= coffeeBatch.reorderThreshold);

  // Deduct stock manually until it falls below safetyThreshold
  const targetRemaining = Math.max(0.5, Number((safetyThreshold - 0.5).toFixed(2)));
  const manualDelta = -Math.max(0.5, Number((coffeeBatch.totalQuantity - targetRemaining).toFixed(2)));
  const manualResult = await adjustInventoryAndSyncWebsite({
    outletId,
    ingredientCode: 'ING-COFFEE-DECOCTION',
    quantityDelta: manualDelta,
    adapter,
  });

  assert.ok(manualResult.procurementAlert, 'Manual FIFO deduction below safety threshold should create procurement alert');
  assert.equal(manualResult.procurementAlert!.status, 'active');
  assert.equal(manualResult.procurementAlert!.notifyRole, 'procurement_manager');
  assert.equal(manualResult.procurementAlert!.triggerSource, 'manual_adjustment');
  assert.ok(manualResult.procurementAlert!.suggestedReorderQty > 0);

  // Acknowledge reorder alert as procurement manager
  const acked = await acknowledgeProcurementAlert({
    outletId,
    alertId: manualResult.procurementAlert!.alertId,
    actorUid: 'procurement_mgr_01',
    adapter,
  });
  assert.equal(acked.status, 'acknowledged');
  assert.equal(acked.acknowledgedByUid, 'procurement_mgr_01');

  // POS sale BOM deduction drops stock even lower -> re-opens active alert with triggerSource = pos_sale
  const billRes = await recordBillAndRunWorkflows({
    outletId,
    sourceChannel: 'pos_counter',
    paymentMode: 'upi',
    items: [{ sku: coffeeSku, qty: 5 }],
    deductInventory: true,
    idempotencyKey: 'test_fifo_reorder_pos_sale_1',
    adapter,
    whatsappDispatcher: async () => ({
      accepted: true,
      deliveryMode: 'inbox_sandbox',
      providerMessageId: 'wa_test_1',
      status: 'sent',
    }),
  });
  assert.equal(billRes.bill.paymentStatus, 'confirmed');

  const afterPosState = await getPbosOperationalState(outletId, { adapter });
  const activeAlertAfterPos = afterPosState.procurementAlerts.find(
    (a: PbosProcurementAlertRecord) => a.ingredientCode === 'ING-COFFEE-DECOCTION'
  );
  assert.ok(activeAlertAfterPos);
  assert.equal(activeAlertAfterPos!.status, 'active');
  assert.equal(activeAlertAfterPos!.triggerSource, 'pos_sale');
  assert.ok(
    afterPosState.workflowLogs.some((w) => w.workflow === 'inventory_reorder_trigger'),
    'inventory_reorder_trigger workflow execution log must be recorded'
  );

  // Replenish stock via purchase FIFO lot well above safety threshold -> auto-resolves alert
  const purchaseRes = await recordPurchaseAndAddFifoLot({
    outletId,
    ingredientCode: 'ING-COFFEE-DECOCTION',
    quantityPurchased: safetyThreshold * 3,
    unitCostInr: 480,
    supplierName: 'Namakkal Roast Supply',
    invoiceRef: 'INV-2026-991',
    expiryDate: '2027-06-30',
    recordedByRole: 'procurement_manager',
    adapter,
  });
  assert.ok(purchaseRes.inventoryBatch.totalQuantity > safetyThreshold);

  const afterPurchaseState = await getPbosOperationalState(outletId, { adapter });
  const resolvedAlert = afterPurchaseState.procurementAlerts.find(
    (a: PbosProcurementAlertRecord) => a.ingredientCode === 'ING-COFFEE-DECOCTION'
  );
  assert.ok(resolvedAlert);
  assert.equal(resolvedAlert!.status, 'resolved');
  assert.ok(resolvedAlert!.resolvedAt);
});
