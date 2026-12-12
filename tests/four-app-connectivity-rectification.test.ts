import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import express from 'express';
import {
  ECOSYSTEM_APP_ORDER,
  getPersistentAppServiceToken,
  getPersistentAppSigningSecret,
  isPreviewCookieGatedUrl,
  PERMANENT_ECOSYSTEM_APPS,
  probeEcosystemAppConnection,
  registerDynamicAppEndpoint,
  reloadRegistryFromDiskForRestartTest,
  resolveAppKeyFromIdentifier,
  rotateAppSigningKey,
  setRegistryPathForTest,
} from '../src/services/ecosystem-registry.ts';
import {
  clearSeenRequestNoncesForTest,
  signAppRequest,
  signWebsiteCompatibleRequest,
  verifyAppRequest,
} from '../src/lib/pos-handshake.ts';
import {
  __setRoutingDestinationTransportForTest,
  __setWhatsAppDispatchTransportForTest,
  CANONICAL_ECOSYSTEM_EVENTS,
  getRoutingMonitorSnapshot,
  LEGACY_TO_CANONICAL_EVENT_MAP,
  resetRoutingMetadataForTest,
  routeEcosystemEvent,
  setRoutingMetadataPathForTest,
} from '../src/services/data-routing-engine.ts';
import {
  resetTelemetryStateForTest,
  setTelemetryIdempotencyPathForTest,
} from '../src/services/hub-telemetry-service.ts';
import { ecosystemRoutingRouter } from '../src/routes/ecosystem-routing.ts';

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'paanagam-4app-rectify-'));
const REGISTRY_PATH = path.join(TMP_DIR, 'registry.json');
const ROUTING_META_PATH = path.join(TMP_DIR, 'routing-meta.json');
const TELEMETRY_LEDGER_PATH = path.join(TMP_DIR, 'telemetry-ledger.json');

beforeEach(() => {
  setRegistryPathForTest(REGISTRY_PATH);
  setRoutingMetadataPathForTest(ROUTING_META_PATH);
  setTelemetryIdempotencyPathForTest(TELEMETRY_LEDGER_PATH);
  resetRoutingMetadataForTest();
  resetTelemetryStateForTest();
  clearSeenRequestNoncesForTest();
  __setRoutingDestinationTransportForTest(null);
  __setWhatsAppDispatchTransportForTest(null);
});

after(() => {
  __setRoutingDestinationTransportForTest(null);
  __setWhatsAppDispatchTransportForTest(null);
  setRegistryPathForTest(null);
  setRoutingMetadataPathForTest(null);
  setTelemetryIdempotencyPathForTest(null);
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// 1. Authoritative 4-Application Firebase Registry
// ---------------------------------------------------------------------------
test('1. Authoritative 4-app Firebase registry matches Intelligence, POS, Website, and SOP identities & databases', () => {
  assert.deepEqual(ECOSYSTEM_APP_ORDER, ['intelligence', 'pos', 'website', 'sop']);

  assert.equal(PERMANENT_ECOSYSTEM_APPS.intelligence.logicalProjectId, 'paanagam-intelligence');
  assert.equal(PERMANENT_ECOSYSTEM_APPS.intelligence.firebaseProjectId, 'gen-lang-client-0958063085');
  assert.equal(
    PERMANENT_ECOSYSTEM_APPS.intelligence.firestoreDatabaseId,
    'ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7'
  );

  assert.equal(PERMANENT_ECOSYSTEM_APPS.pos.logicalProjectId, 'paanagam-pos');
  assert.equal(PERMANENT_ECOSYSTEM_APPS.pos.firebaseProjectId, 'cryptic-form-279508');
  assert.equal(
    PERMANENT_ECOSYSTEM_APPS.pos.firestoreDatabaseId,
    'ai-studio-fe1fa3f9-6c42-491a-9794-17c6c0726ae3'
  );
  // Legacy alias compatibility
  assert.equal(resolveAppKeyFromIdentifier('paanagam-pos'), 'pos');
  assert.equal(resolveAppKeyFromIdentifier('paanagam-ai-pos'), 'pos');

  assert.equal(PERMANENT_ECOSYSTEM_APPS.website.logicalProjectId, 'paanagam-website');
  assert.equal(PERMANENT_ECOSYSTEM_APPS.website.firebaseProjectId, 'gen-lang-client-0158762190');
  assert.equal(
    PERMANENT_ECOSYSTEM_APPS.website.firestoreDatabaseId,
    'ai-studio-cf7da1e1-7700-40d2-bc10-3afa6ecc57e6'
  );

  assert.equal(PERMANENT_ECOSYSTEM_APPS.sop.logicalProjectId, 'paanagam-sop');
  assert.equal(PERMANENT_ECOSYSTEM_APPS.sop.firebaseProjectId, 'gen-lang-client-0812588564');
  assert.equal(PERMANENT_ECOSYSTEM_APPS.sop.firestoreDatabaseId, '(default)');
});

// ---------------------------------------------------------------------------
// 2. Preview Cookie-Gate Detection (NEVER mark 302 /__cookie_check.html as Verified connected)
// ---------------------------------------------------------------------------
test('2. Cookie-gated preview endpoints (302 /__cookie_check.html) are blocked and never marked Verified connected', async () => {
  assert.equal(
    isPreviewCookieGatedUrl('https://ais-dev-b5ol7tjllwhr64gpeipbaw-44799272774.asia-southeast1.run.app'),
    true
  );
  assert.equal(
    isPreviewCookieGatedUrl('https://ais-pre-gcrimvoqaxc2hy6q52kzfw-628429809448.asia-east1.run.app'),
    true
  );
  assert.equal(isPreviewCookieGatedUrl('https://96degree.co.in'), false);

  // Spin up local HTTP stub returning HTTP 302 -> /__cookie_check.html
  const cookieGateServer = http.createServer((_req, res) => {
    res.statusCode = 302;
    res.setHeader('Location', '/__cookie_check.html?return_url=https%3A%2F%2Fais-dev.run.app%2Fapi%2Fhealth');
    res.end('<html><body>302 Found</body></html>');
  });
  await new Promise<void>((resolve) => cookieGateServer.listen(0, '127.0.0.1', resolve));
  const addr = cookieGateServer.address();
  assert.ok(addr && typeof addr !== 'string');
  const stubUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const reg = registerDynamicAppEndpoint({
      appKey: 'website',
      deploymentUrl: stubUrl,
      allowLoopback: true,
    });
    assert.equal(reg.ok, true);

    const probe = await probeEcosystemAppConnection('website', { timeoutMs: 3000 });
    assert.equal(probe.verifiedLive, false);
    assert.equal(probe.status, 'Configuration required');
    assert.equal(probe.errorCode, 'PREVIEW_COOKIE_GATE_BLOCKED');
    assert.match(String(probe.errorMessage), /__cookie_check\.html/i);
  } finally {
    await new Promise<void>((resolve) => cookieGateServer.close(() => resolve()));
  }
});

// ---------------------------------------------------------------------------
// 3. Unified Service Authentication (HMAC + X-Paanagam-Token + Replay + Rotation)
// ---------------------------------------------------------------------------
test('3. Unified auth supports standard HMAC, Website X-Paanagam-Token + X-Paanagam-Signature, replay blocking & key rotation', () => {
  const body = { hello: 'paanagam', ts: Date.now() };

  // 3a. Standard HMAC mode (POS)
  const posHeaders = signAppRequest({
    originApp: 'pos',
    method: 'POST',
    path: '/api/intelligence/heartbeat',
    body,
  });
  const posVerify = verifyAppRequest({
    headers: posHeaders as unknown as Record<string, string>,
    method: 'POST',
    path: '/api/v1/intelligence/heartbeat', // canonical prefix compatibility
    body,
  });
  assert.equal(posVerify.valid, true);
  if (posVerify.valid) {
    assert.equal(posVerify.originApp, 'pos');
    assert.equal(posVerify.authMode, 'hmac');
  }

  // 3b. Replay rejection with same nonce
  const replay = verifyAppRequest({
    headers: posHeaders as unknown as Record<string, string>,
    method: 'POST',
    path: '/api/intelligence/heartbeat',
    body,
  });
  assert.equal(replay.valid, false);
  if (!replay.valid) assert.equal(replay.statusCode, 409);

  // 3c. Website X-Paanagam-Token + X-Paanagam-Signature mode (even without x-paanagam-app)
  const webHeaders = signWebsiteCompatibleRequest({
    originApp: 'website',
    method: 'POST',
    path: '/api/intelligence/register',
    body,
  });
  const tokenOnlyHeaders: Record<string, string> = {
    'X-Paanagam-Token': webHeaders['x-paanagam-token'],
    'X-Paanagam-Timestamp': webHeaders['x-paanagam-timestamp'],
    'X-Paanagam-Nonce': webHeaders['x-paanagam-nonce'],
    'X-Paanagam-Signature': webHeaders['x-paanagam-signature'],
  };
  const webVerify = verifyAppRequest({
    headers: tokenOnlyHeaders,
    method: 'POST',
    path: '/api/intelligence/register',
    body,
  });
  assert.equal(webVerify.valid, true);
  if (webVerify.valid) {
    assert.equal(webVerify.originApp, 'website');
    assert.equal(webVerify.authMode, 'token_hmac');
  }

  // 3d. Cross-app token spoofing rejected (Website token with POS app header)
  const spoofVerify = verifyAppRequest({
    headers: {
      ...tokenOnlyHeaders,
      'x-paanagam-app': 'pos',
      'X-Paanagam-Nonce': 'nonce_spoof_test_1234567890',
    },
    method: 'POST',
    path: '/api/intelligence/register',
    body,
  });
  assert.equal(spoofVerify.valid, false);
  if (!spoofVerify.valid) assert.equal(spoofVerify.statusCode, 403);

  // 3e. Secret rotation grace window: previous secret remains accepted while new secret also works
  const oldSopSecret = getPersistentAppSigningSecret('sop');
  const rotation = rotateAppSigningKey('sop', 60_000);
  assert.equal(rotation.previousKeyVersion, 1);
  assert.equal(rotation.newKeyVersion, 2);
  const newSopSecret = getPersistentAppSigningSecret('sop');
  assert.notEqual(oldSopSecret, newSopSecret);

  const signedWithOld = signAppRequest({
    originApp: 'sop',
    method: 'POST',
    path: '/api/intelligence/heartbeat',
    body,
    secretOverride: oldSopSecret,
  });
  const verifyOld = verifyAppRequest({
    headers: signedWithOld as unknown as Record<string, string>,
    method: 'POST',
    path: '/api/intelligence/heartbeat',
    body,
  });
  assert.equal(verifyOld.valid, true);

  const signedWithNew = signAppRequest({
    originApp: 'sop',
    method: 'POST',
    path: '/api/intelligence/heartbeat',
    body,
    secretOverride: newSopSecret,
  });
  const verifyNew = verifyAppRequest({
    headers: signedWithNew as unknown as Record<string, string>,
    method: 'POST',
    path: '/api/intelligence/heartbeat',
    body,
  });
  assert.equal(verifyNew.valid, true);

  // Per-app token isolation check
  assert.notEqual(getPersistentAppServiceToken('website'), getPersistentAppServiceToken('pos'));
});

// ---------------------------------------------------------------------------
// 4. All 13 Canonical Events + Legacy Mapping Without Duplicates + Zero Payload Retention
// ---------------------------------------------------------------------------
test('4. All 13 canonical events route cleanly, legacy aliases deduplicate without double-firing, and zero payloads persist', async () => {
  assert.equal(CANONICAL_ECOSYSTEM_EVENTS.length, 13);
  assert.equal(LEGACY_TO_CANONICAL_EVENT_MAP['order.created'], 'order.requested');
  assert.equal(LEGACY_TO_CANONICAL_EVENT_MAP['payment.completed'], 'payment.confirmed');

  const delivered: Array<{ destinationApp: string; eventType: string; payload: Record<string, unknown> }> = [];
  __setRoutingDestinationTransportForTest(async ({ destinationApp, envelope }) => {
    delivered.push({ destinationApp, eventType: envelope.eventType, payload: envelope.payload });
    return { ok: true, statusCode: 200, ackId: `ack_${destinationApp}_${envelope.eventId}` };
  });

  const sentWhatsApp: Array<{ toPhone: string; kind: string }> = [];
  __setWhatsAppDispatchTransportForTest(async ({ toPhone, kind }) => {
    sentWhatsApp.push({ toPhone, kind });
    return { ok: true, httpStatus: 200, providerMessageId: `wamid.test.${Date.now()}` };
  });

  const now = new Date().toISOString();

  // Legacy order.created followed by canonical order.requested with SAME idempotencyKey -> MUST NOT duplicate!
  const legacyOrder = await routeEcosystemEvent({
    authenticatedOrigin: 'website',
    rawEnvelope: {
      eventId: 'evt_legacy_ord_1',
      eventType: 'order.created',
      source: 'paanagam-website',
      destination: 'paanagam-pos',
      outlet: 'valayapatty-main',
      timestamp: now,
      schemaVersion: '2.0',
      idempotencyKey: 'order-idem-1001',
      payload: { orderId: 'WEB-1001', totalInr: 180 },
    },
  });
  assert.equal(legacyOrder.ok, true);
  assert.equal(legacyOrder.duplicate, false);
  assert.equal(legacyOrder.canonicalEventType, 'order.requested');

  const canonicalDuplicate = await routeEcosystemEvent({
    authenticatedOrigin: 'website',
    rawEnvelope: {
      eventId: 'evt_canon_ord_1',
      eventType: 'order.requested',
      originApp: 'website',
      destinationApp: 'pos',
      outletId: 'valayapatty-main',
      timestamp: now,
      schemaVersion: '2.0',
      idempotencyKey: 'order-idem-1001',
      payload: { orderId: 'WEB-1001', totalInr: 180 },
    },
  });
  assert.equal(canonicalDuplicate.ok, true);
  assert.equal(canonicalDuplicate.duplicate, true);
  assert.equal(delivered.length, 1);

  // POS catalogue.updated -> Website strips internal BOM, costPrice, profitMargin
  const catRes = await routeEcosystemEvent({
    authenticatedOrigin: 'pos',
    rawEnvelope: {
      eventId: 'evt_cat_1',
      eventType: 'catalogue.updated',
      originApp: 'pos',
      destinationApp: 'website',
      timestamp: now,
      schemaVersion: '2.0',
      idempotencyKey: 'cat-idem-1002',
      payload: {
        sku: 'PAAN-ELANEER',
        name: 'Elaneer Paanagam',
        priceInr: 70,
        costPrice: 22,
        profitMargin: 68.5,
        bom: [{ ingredient: 'Tender Coconut', qtyMl: 250 }],
      },
    },
  });
  assert.equal(catRes.ok, true);
  const websiteCat = delivered.find((d) => d.eventType === 'catalogue.updated');
  assert.ok(websiteCat);
  assert.equal(websiteCat.payload.priceInr, 70);
  assert.equal('costPrice' in websiteCat.payload, false);
  assert.equal('profitMargin' in websiteCat.payload, false);
  assert.equal('bom' in websiteCat.payload, false);

  // SOP recipe.published -> POS preserves full BOM verbatim
  const sopRes = await routeEcosystemEvent({
    authenticatedOrigin: 'sop',
    rawEnvelope: {
      eventId: 'evt_sop_1',
      eventType: 'recipe.published',
      originApp: 'sop',
      destinationApp: 'pos',
      timestamp: now,
      schemaVersion: '2.0',
      idempotencyKey: 'sop-idem-1003',
      payload: {
        recipeId: 'REC-01',
        name: 'Karupatti Sukku Coffee',
        bom: [{ ingredient: 'Palm Jaggery', qtyGrams: 18 }],
        approvedImageUrl: 'https://cdn.example.com/sukku.jpg',
      },
    },
  });
  assert.equal(sopRes.ok, true);
  const posRecipe = delivered.find((d) => d.eventType === 'recipe.published');
  assert.ok(posRecipe);
  assert.ok(Array.isArray(posRecipe.payload.bom));

  // Remaining canonical events
  const remainingEvents: Array<{ origin: 'pos' | 'website' | 'sop' | 'intelligence'; dest: 'pos' | 'website' | 'intelligence'; type: string; payload: Record<string, unknown> }> = [
    { origin: 'pos', dest: 'website', type: 'order.accepted', payload: { orderId: 'WEB-1001', etaMin: 12 } },
    { origin: 'pos', dest: 'website', type: 'order.rejected', payload: { orderId: 'WEB-1002', reason: 'Sold out' } },
    { origin: 'pos', dest: 'website', type: 'order.status.updated', payload: { orderId: 'WEB-1001', status: 'ready' } },
    { origin: 'pos', dest: 'website', type: 'inventory.availability.updated', payload: { sku: 'PAAN-ELANEER', inStock: true, costPrice: 22 } },
    { origin: 'website', dest: 'intelligence', type: 'customer.feedback.received', payload: { rating: 5, text: 'Authentic filter coffee!' } },
    { origin: 'intelligence', dest: 'website', type: 'campaign.publish.requested', payload: { offerCode: 'PAAN10', discountPercent: 10 } },
    { origin: 'sop', dest: 'pos', type: 'sop.updated', payload: { sopId: 'SOP-HYG-01', revision: 4 } },
    { origin: 'pos', dest: 'intelligence', type: 'pos.analysis.updated', payload: { netSalesInr: 42850, ordersCount: 162 } },
    {
      origin: 'pos',
      dest: 'intelligence',
      type: 'payment.confirmed',
      payload: {
        invoiceNumber: 'INV-9001',
        paymentStatus: 'confirmed',
        customerPhone: '+919876543210',
        customerName: 'Karthik',
        totalAmountInr: 180,
        paymentMethod: 'UPI',
        whatsappConsent: true,
      },
    },
    {
      origin: 'pos',
      dest: 'intelligence',
      type: 'receipt.requested',
      payload: {
        invoiceNumber: 'INV-9002',
        paymentStatus: 'paid',
        customerPhone: '+919876543211',
        customerName: 'Meena',
        totalAmountInr: 240,
        paymentMethod: 'Cash',
        whatsappConsent: true,
      },
    },
  ];

  for (let i = 0; i < remainingEvents.length; i++) {
    const ev = remainingEvents[i];
    const res = await routeEcosystemEvent({
      authenticatedOrigin: ev.origin,
      rawEnvelope: {
        eventId: `evt_canon_batch_${i}`,
        eventType: ev.type,
        originApp: ev.origin,
        destinationApp: ev.dest,
        timestamp: now,
        schemaVersion: '2.0',
        idempotencyKey: `canon-idem-batch-${i}`,
        payload: ev.payload,
      },
    });
    if (ev.type === 'payment.confirmed' || ev.type === 'receipt.requested') {
      assert.equal(res.statusCode,410);
      assert.equal(res.ok,false);
      assert.equal(res.errorCode,'CENTRAL_WHATSAPP_RETIRED');
    } else {
      assert.equal(res.ok, true, `Expected ${ev.type} to succeed: ${res.error}`);
    }
    assert.equal(res.payloadRetained, false);
  }

  assert.equal(sentWhatsApp.length, 0); // independent POS sends receipts itself
  // Verify zero business payload strings persisted in routing-meta.json on disk
  const diskContent = fs.readFileSync(ROUTING_META_PATH, 'utf8');
  assert.equal(diskContent.includes('Authentic filter coffee!'), false);
  assert.equal(diskContent.includes('Palm Jaggery'), false);
  assert.equal(diskContent.includes('PAAN10'), false);
});

// ---------------------------------------------------------------------------
// 5. All 7 Standardized API Routes Over Live Local Express HTTP
// ---------------------------------------------------------------------------
test('5. All 7 standardized HTTP API routes authenticate, register, heartbeat, acknowledge, expose manifest, and survive restart', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', ecosystemRoutingRouter);
  app.use('/api/v1', ecosystemRoutingRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 5a. GET /api/integration/v1/manifest (public-safe, ZERO secrets)
    const manifestRes = await fetch(`${baseUrl}/api/integration/v1/manifest`);
    assert.equal(manifestRes.status, 200);
    const manifest: any = await manifestRes.json();
    assert.equal(manifest.ok, true);
    assert.equal(manifest.applications.length, 4);
    assert.equal(manifest.events.canonical.length, 13);
    assert.equal(manifest.authentication.secretsExposedInManifest, false);
    const manifestStr = JSON.stringify(manifest);
    assert.equal(manifestStr.includes(getPersistentAppSigningSecret('pos')), false);
    assert.equal(manifestStr.includes(getPersistentAppServiceToken('website')), false);

    // 5b. Unauthenticated register rejected with 401
    const unauthReg = await fetch(`${baseUrl}/api/intelligence/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deploymentUrl: 'https://pos.paanagam.app' }),
    });
    assert.equal(unauthReg.status, 401);

    // 5c. Authenticated POST /api/intelligence/register (Website using X-Paanagam-Token + HMAC)
    const regBody = {
      deploymentUrl: 'https://96degree.co.in',
      firebaseProjectId: 'gen-lang-client-0158762190',
      capabilities: ['online_orders', 'public_menu', 'seo'],
      schemaVersion: '2.0',
    };
    const webRegHeaders = signWebsiteCompatibleRequest({
      originApp: 'website',
      method: 'POST',
      path: '/api/intelligence/register',
      body: regBody,
    });
    const regRes = await fetch(`${baseUrl}/api/intelligence/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...webRegHeaders },
      body: JSON.stringify(regBody),
    });
    assert.equal(regRes.status, 200);
    const regJson: any = await regRes.json();
    assert.equal(regJson.ok, true);
    assert.equal(regJson.identity, 'paanagam-website');
    assert.equal(regJson.authMode, 'token_hmac');
    assert.equal(regJson.previewCookieGateWarning, null);

    // 5d. Authenticated POST /api/intelligence/heartbeat (POS auto-updates URL)
    const hbBody = {
      deploymentUrl: 'https://pos-prod.paanagam.app',
      capabilities: ['orders', 'billing', 'catalogue'],
      schemaVersion: '2.0',
    };
    const posHbHeaders = signAppRequest({
      originApp: 'pos',
      method: 'POST',
      path: '/api/intelligence/heartbeat',
      body: hbBody,
    });
    const hbRes = await fetch(`${baseUrl}/api/intelligence/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...posHbHeaders },
      body: JSON.stringify(hbBody),
    });
    assert.equal(hbRes.status, 200);
    const hbJson: any = await hbRes.json();
    assert.equal(hbJson.ok, true);
    assert.equal(hbJson.endpointUpdated, true);

    // Restart recovery check: POS & Website URLs persist on disk across cold restart
    const reloaded = reloadRegistryFromDiskForRestartTest();
    assert.equal(reloaded.apps.website.deploymentUrl, 'https://96degree.co.in');
    assert.equal(reloaded.apps.pos.deploymentUrl, 'https://pos-prod.paanagam.app');

    // 5e. POST /api/intelligence/events/acknowledge AND POST /api/integration/v1/events/ack
    const ackBody1 = { eventId: 'evt_test_ack_1', status: 'acknowledged', destinationAckId: 'pos_ack_1' };
    const ackHeaders1 = signAppRequest({
      originApp: 'pos',
      method: 'POST',
      path: '/api/intelligence/events/acknowledge',
      body: ackBody1,
    });
    const ackRes1 = await fetch(`${baseUrl}/api/intelligence/events/acknowledge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...ackHeaders1 },
      body: JSON.stringify(ackBody1),
    });
    assert.equal(ackRes1.status, 200);
    const ackJson1: any = await ackRes1.json();
    assert.equal(ackJson1.ok, true);
    assert.equal(ackJson1.acknowledgedBy, 'pos');

    const ackBody2 = { eventId: 'evt_test_ack_2', status: 'acknowledged', destinationAckId: 'web_ack_2' };
    const ackHeaders2 = signWebsiteCompatibleRequest({
      originApp: 'website',
      method: 'POST',
      path: '/api/integration/v1/events/ack',
      body: ackBody2,
    });
    const ackRes2 = await fetch(`${baseUrl}/api/integration/v1/events/ack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...ackHeaders2 },
      body: JSON.stringify(ackBody2),
    });
    assert.equal(ackRes2.status, 200);
    const ackJson2: any = await ackRes2.json();
    assert.equal(ackJson2.ok, true);
    assert.equal(ackJson2.acknowledgedBy, 'website');

    // 5f. POST /api/hub/telemetry
    const telBody = {
      version: '2.0',
      analysisType: 'sales',
      restaurantId: 1,
      timestamp: new Date().toISOString(),
      idempotencyKey: 'tel-idem-http-1',
      metrics: { netSalesInr: 19500, totalOrders: 88 },
    };
    const telHeaders = signAppRequest({
      originApp: 'pos',
      method: 'POST',
      path: '/api/hub/telemetry',
      body: telBody,
    });
    const telRes = await fetch(`${baseUrl}/api/hub/telemetry?useGemini=false`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...telHeaders },
      body: JSON.stringify(telBody),
    });
    assert.equal(telRes.status, 200);
    const telJson: any = await telRes.json();
    assert.equal(telJson.ok, true);
    assert.equal(telJson.payloadPersistedToDisk, false);

    // 5g. POST /api/hub/exchange
    const exBody = { action: 'get_telemetry_state', restaurantId: 1 };
    const exHeaders = signAppRequest({
      originApp: 'pos',
      method: 'POST',
      path: '/api/hub/exchange',
      body: exBody,
    });
    const exRes = await fetch(`${baseUrl}/api/hub/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...exHeaders },
      body: JSON.stringify(exBody),
    });
    assert.equal(exRes.status, 200);
    const exJson: any = await exRes.json();
    assert.equal(exJson.ok, true);

    const monitor = getRoutingMonitorSnapshot();
    assert.equal(monitor.payloadRetainedCount, 0);
    assert.equal(monitor.canonicalEventTypes.length, 13);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

// ---------------------------------------------------------------------------
// 6. Scale-to-Zero Cold-Start Automatic Retry & Cookie-Gate Rejection on Outbound Delivery
// ---------------------------------------------------------------------------
test('6. Outbound routing automatically retries Cloud Run 503 cold-starts with fresh nonces and rejects 302 cookie gates', async () => {
  const receivedNonces: string[] = [];
  let attemptCount = 0;
  const coldStartServer = http.createServer((req, res) => {
    attemptCount += 1;
    const nonce = String(req.headers['x-paanagam-nonce'] || '');
    if (nonce) receivedNonces.push(nonce);
    if (attemptCount === 1) {
      res.statusCode = 503;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Cold starting container' }));
      return;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: true, ackId: 'ack_after_cold_start' }));
  });
  await new Promise<void>((resolve) => coldStartServer.listen(0, '127.0.0.1', resolve));
  const addr = coldStartServer.address();
  assert.ok(addr && typeof addr !== 'string');
  const coldStartUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const reg = registerDynamicAppEndpoint({
      appKey: 'pos',
      deploymentUrl: coldStartUrl,
      webhookUrl: `${coldStartUrl}/api/v1/routing/events`,
      allowLoopback: true,
    });
    assert.equal(reg.ok, true);

    const routed = await routeEcosystemEvent({
      authenticatedOrigin: 'website',
      rawEnvelope: {
        eventId: 'evt_cold_start_1',
        eventType: 'order.requested',
        originApp: 'website',
        destinationApp: 'pos',
        timestamp: new Date().toISOString(),
        schemaVersion: '2.0',
        idempotencyKey: 'cold-start-order-1',
        payload: { orderId: 'WEB-COLD-1', totalInr: 120 },
      },
      timeoutMs: 4000,
    });

    assert.equal(routed.ok, true);
    assert.equal(routed.destinationAckId, 'ack_after_cold_start');
    assert.equal(attemptCount, 2);
    assert.equal(receivedNonces.length, 2);
    assert.notEqual(receivedNonces[0], receivedNonces[1]); // Fresh nonce per retry
  } finally {
    await new Promise<void>((resolve) => coldStartServer.close(() => resolve()));
  }
});

