import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  processHubTelemetryUpdate,
  validatePosTelemetryEnvelope,
  getInMemoryHubTelemetryState,
  handleHubExchangeRequest,
  resetTelemetryStateForTest,
  setTelemetryIdempotencyPathForTest,
} from '../src/services/hub-telemetry-service.ts';
import { signAppRequest } from '../src/lib/pos-handshake.ts';

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'paanagam-hub-telemetry-'));
const IDEM_PATH = path.join(TMP_DIR, 'idem.json');

beforeEach(() => {
  setTelemetryIdempotencyPathForTest(IDEM_PATH);
  resetTelemetryStateForTest();
});

after(() => {
  setTelemetryIdempotencyPathForTest(null);
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

test('1. Validates POS telemetry schema correctly', () => {
  const valid = validatePosTelemetryEnvelope({
    version: '2.0.1',
    analysisType: 'sales_summary',
    restaurantId: 1,
    timestamp: new Date().toISOString(),
    idempotencyKey: 'pos-telemetry-test-001',
    metrics: { netSalesInr: 15400, totalOrders: 120 },
  });
  assert.equal(valid.valid, true);

  const invalid = validatePosTelemetryEnvelope({
    version: '2.0.1',
    // missing analysisType
    restaurantId: 1,
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.error);
});

test('2. Authenticates POS signed telemetry request, processes in memory, prevents duplicates and acknowledges', async () => {
  const payload = {
    version: '2.0.1',
    analysisType: 'profitability',
    restaurantId: 1,
    timestamp: new Date().toISOString(),
    idempotencyKey: 'pos-telemetry-auth-001',
    metrics: {
      netSalesInr: 28500,
      totalOrders: 210,
      foodCostPercent: 27.5,
      grossMarginPercent: 72.5,
    },
  };

  const headers = signAppRequest({
    originApp: 'pos',
    method: 'POST',
    path: '/api/hub/telemetry',
    body: payload,
  });

  // First ingestion
  const res1 = await processHubTelemetryUpdate({
    rawEnvelope: payload,
    headers: headers as unknown as Record<string, string>,
    method: 'POST',
    path: '/api/hub/telemetry',
    useGemini: false,
  });

  assert.equal(res1.ok, true);
  assert.equal(res1.statusCode, 200);
  assert.equal(res1.duplicate, false);
  assert.equal(res1.analysisType, 'profitability');
  assert.equal(res1.version, '2.0.1');
  assert.ok(res1.ackId);

  // Verify in-memory cache update (zero duplicate payload storage in Intelligence DB)
  const cachedState = getInMemoryHubTelemetryState(1);
  assert.ok(cachedState);
  assert.equal(cachedState?.latestUpdate?.metrics.netSalesInr, 28500);

  // Second ingestion with same idempotencyKey should be detected as duplicate
  const headers2 = signAppRequest({
    originApp: 'pos',
    method: 'POST',
    path: '/api/hub/telemetry',
    body: payload,
  });

  const res2 = await processHubTelemetryUpdate({
    rawEnvelope: payload,
    headers: headers2 as unknown as Record<string, string>,
    method: 'POST',
    path: '/api/hub/telemetry',
    useGemini: false,
  });

  assert.equal(res2.ok, true);
  assert.equal(res2.duplicate, true);
});

test('3. Rejects telemetry update with invalid POS signature or missing auth', async () => {
  const payload = {
    version: '2.0.1',
    analysisType: 'sales_summary',
    restaurantId: 1,
    timestamp: new Date().toISOString(),
    idempotencyKey: 'pos-telemetry-bad-sig',
    metrics: { netSalesInr: 1000 },
  };

  const res = await processHubTelemetryUpdate({
    rawEnvelope: payload,
    headers: { 'x-paanagam-signature': 'invalid_signature_hex' },
    method: 'POST',
    path: '/api/hub/telemetry',
    useGemini: false,
  });

  assert.equal(res.ok, false);
  assert.equal(res.statusCode, 401);
});

test('4. Handles hub exchange requests for state inspection and authoritative queries', async () => {
  const body = {
    action: 'query_state',
    restaurantId: 1,
  };

  const headers = signAppRequest({
    originApp: 'pos',
    method: 'POST',
    path: '/api/hub/exchange',
    body,
  });

  const exchangeRes = await handleHubExchangeRequest({
    rawBody: body,
    headers: headers as unknown as Record<string, string>,
    method: 'POST',
    path: '/api/hub/exchange',
  });

  assert.equal(exchangeRes.ok, true);
  assert.equal(exchangeRes.statusCode, 200);
  assert.equal(exchangeRes.responseData.ok, true);
  assert.equal(exchangeRes.responseData.action, 'query_state');
});
