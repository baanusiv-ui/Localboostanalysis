import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  ECOSYSTEM_APP_ORDER,
  PERMANENT_ECOSYSTEM_APPS,
  __setEcosystemProbeForTest,
  getNamedFirebaseAdminApp,
  getNamedFirestoreInstance,
  getPersistentAppSigningSecret,
  probeAllEcosystemApps,
  probeEcosystemAppConnection,
  registerDynamicAppEndpoint,
  reloadRegistryFromDiskForRestartTest,
  setRegistryPathForTest,
} from '../src/services/ecosystem-registry';
import {
  clearSeenRequestNoncesForTest,
  signAppRequest,
  verifyAppRequest,
} from '../src/lib/pos-handshake';
import {
  SUPPORTED_ROUTING_EVENT_TYPES,
  __setRoutingDestinationTransportForTest,
  __setWhatsAppDispatchTransportForTest,
  applyWhatsAppReceiptWebhookStatus,
  classifyAndRouteWhatsAppMessage,
  getRoutingMonitorSnapshot,
  resetRoutingMetadataForTest,
  routeEcosystemEvent,
  sanitizePublicCatalogPayloadForWebsite,
  setRoutingMetadataPathForTest,
  type AuthoritativeMenuItemSnapshot,
  type RoutingEventEnvelope,
} from '../src/services/data-routing-engine';
import {
  DUPLICATE_POS_COLLECTIONS,
  executePosDuplicateReconciliationAndPurge,
  type DuplicatePosCollectionName,
  type ReconciliationStorageAdapter,
} from '../src/services/pos-reconciliation-service';
import {
  buildPersonalizedLoyaltyUpgrade,
  syncEligibleRewardAcrossEcosystem,
} from '../src/services/personalized-loyalty-service';
import {
  BACKUP_SUBCOLLECTIONS,
  EXCLUDED_TRANSFERRED_PAYLOAD_COLLECTIONS,
  decryptAndVerifyBackupEnvelope,
  encryptBackupPayload,
} from '../src/services/encrypted-backup-service';
import {
  getActiveAiProviderSummary,
  getEnvDefaultAiConfig,
} from '../src/services/ai-provider';
import { NAV_SECTIONS } from '../src/config/navigation';

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'paanagam-arch-rectification-'));
const TEST_REGISTRY_FILE = path.join(TMP_DIR, 'ecosystem-registry.json');
const TEST_ROUTING_META_FILE = path.join(TMP_DIR, 'routing-metadata.json');
const TEST_BACKUP_DIR = path.join(TMP_DIR, 'backups');

beforeEach(() => {
  setRegistryPathForTest(TEST_REGISTRY_FILE);
  setRoutingMetadataPathForTest(TEST_ROUTING_META_FILE);
  if (fs.existsSync(TEST_REGISTRY_FILE)) fs.unlinkSync(TEST_REGISTRY_FILE);
  if (fs.existsSync(TEST_ROUTING_META_FILE)) fs.unlinkSync(TEST_ROUTING_META_FILE);
  resetRoutingMetadataForTest();
  clearSeenRequestNoncesForTest();
  __setEcosystemProbeForTest(null);
  __setRoutingDestinationTransportForTest(null);
  __setWhatsAppDispatchTransportForTest(null);
});

after(() => {
  __setEcosystemProbeForTest(null);
  __setRoutingDestinationTransportForTest(null);
  __setWhatsAppDispatchTransportForTest(null);
  setRegistryPathForTest(null);
  setRoutingMetadataPathForTest(null);
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// 1. Firebase Admin authentication & app initialization per app
// ---------------------------------------------------------------------------
test('1. Firebase Admin initializes dedicated named apps for Intelligence, POS, Website, and SOP', () => {
  const expectedProjects = {
    intelligence: 'gen-lang-client-0958063085',
    pos: 'cryptic-form-279508',
    website: 'gen-lang-client-0158762190',
    sop: 'gen-lang-client-0812588564',
  } as const;

  const seenAppNames = new Set<string>();
  for (const appKey of ECOSYSTEM_APP_ORDER) {
    const adminApp = getNamedFirebaseAdminApp(appKey);
    assert.ok(adminApp, `Admin app should initialize for ${appKey}`);
    assert.equal(adminApp.options.projectId, expectedProjects[appKey]);
    assert.ok(!seenAppNames.has(adminApp.name), `Named app ${adminApp.name} must be unique`);
    seenAppNames.add(adminApp.name);
  }
  assert.equal(seenAppNames.size, 4);
});

// ---------------------------------------------------------------------------
// 2. Named Firestore database selection for all 4 apps
// ---------------------------------------------------------------------------
test('2. Named Firestore database selection binds exact database IDs for all 4 apps', () => {
  const expectedDbIds = {
    intelligence: 'ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7',
    pos: 'ai-studio-fe1fa3f9-6c42-491a-9794-17c6c0726ae3',
    website: 'ai-studio-cf7da1e1-7700-40d2-bc10-3afa6ecc57e6',
    sop: '(default)',
  } as const;

  for (const appKey of ECOSYSTEM_APP_ORDER) {
    const handle = getNamedFirestoreInstance(appKey);
    assert.equal(handle.databaseId, expectedDbIds[appKey]);
    assert.equal(handle.projectId, PERMANENT_ECOSYSTEM_APPS[appKey].firebaseProjectId);
    assert.ok(handle.db, `Firestore instance must exist for ${appKey}`);
  }
});

// ---------------------------------------------------------------------------
// 3. Restart persistence (signing keys & dynamic endpoints survive restarts)
// ---------------------------------------------------------------------------
test('3. Persistent signing secrets and registered URLs survive container restarts', () => {
  const beforePosSecret = getPersistentAppSigningSecret('pos');
  const beforeSopSecret = getPersistentAppSigningSecret('sop');
  assert.ok(beforePosSecret.length >= 32);
  assert.notEqual(beforePosSecret, beforeSopSecret);

  const reg = registerDynamicAppEndpoint({
    appKey: 'pos',
    deploymentUrl: 'https://paanagam-pos-rev1.asia-east1.run.app',
    webhookUrl: 'https://paanagam-pos-rev1.asia-east1.run.app/api/routing/receive',
  });
  assert.equal(reg.ok, true);

  // Simulate full cold container restart from disk
  const reloaded = reloadRegistryFromDiskForRestartTest();
  assert.equal(reloaded.apps.pos.deploymentUrl, 'https://paanagam-pos-rev1.asia-east1.run.app');
  assert.equal(
    reloaded.apps.pos.webhookUrl,
    'https://paanagam-pos-rev1.asia-east1.run.app/api/routing/receive'
  );
  assert.equal(getPersistentAppSigningSecret('pos'), beforePosSecret);
  assert.equal(getPersistentAppSigningSecret('sop'), beforeSopSecret);
});

// ---------------------------------------------------------------------------
// 4. Dynamic hosting URL registration & SSRF/editor URL rejection
// ---------------------------------------------------------------------------
test('4. Dynamic hosting URL registration accepts valid HTTPS Run URLs and blocks SSRF/editor URLs', () => {
  const updated = registerDynamicAppEndpoint({
    appKey: 'website',
    deploymentUrl: 'https://96degree.co.in',
    webhookUrl: 'https://96degree.co.in/api/ecosystem/ingest',
  });
  assert.equal(updated.ok, true);
  if (updated.ok) {
    assert.equal(updated.record.deploymentUrl, 'https://96degree.co.in');
    assert.equal(updated.record.webhookUrl, 'https://96degree.co.in/api/ecosystem/ingest');
  }

  // Block SSRF private/metadata targets
  const ssrfAttempt = registerDynamicAppEndpoint({
    appKey: 'pos',
    deploymentUrl: 'https://169.254.169.254/latest/meta-data',
  });
  assert.equal(ssrfAttempt.ok, false);

  // Block non-HTTPS endpoints
  const httpAttempt = registerDynamicAppEndpoint({
    appKey: 'pos',
    deploymentUrl: 'http://insecure.example.com',
  });
  assert.equal(httpAttempt.ok, false);

  // Block AI Studio editor URLs
  const editorAttempt = registerDynamicAppEndpoint({
    appKey: 'sop',
    deploymentUrl: 'https://aistudio.google.com/apps/drive/12345',
  });
  assert.equal(editorAttempt.ok, false);
});

// ---------------------------------------------------------------------------
// 5. POS payment completed -> automatic immediate WhatsApp receipt
// ---------------------------------------------------------------------------
test('5. POS payment.completed automatically dispatches WhatsApp receipt, tracks API vs Delivery separately, and notifies POS', async () => {
  const sentReceipts: Array<{ phone: string; text: string }> = [];
  const posCallbacks: Array<{ eventType: string; payload: Record<string, unknown> }> = [];

  __setWhatsAppDispatchTransportForTest(async ({ toPhone, textBody }) => {
    sentReceipts.push({ phone: toPhone, text: textBody || '' });
    return { ok: true, httpStatus: 200, providerMessageId: 'wamid.test.receipt.001' };
  });

  __setRoutingDestinationTransportForTest(async ({ destinationApp, envelope }) => {
    if (destinationApp === 'pos') {
      posCallbacks.push({ eventType: envelope.eventType, payload: envelope.payload });
    }
    return { ok: true, statusCode: 200, ackId: 'pos_ack_rcpt_001' };
  });

  // 5a. Unpaid / pending payment must NEVER trigger a receipt
  const unpaidEnvelope: RoutingEventEnvelope = {
    eventId: 'evt_pay_unpaid_001',
    eventType: 'payment.completed',
    originApp: 'pos',
    destinationApp: 'intelligence',
    timestamp: new Date().toISOString(),
    schemaVersion: '2.0',
    idempotencyKey: 'pay-unpaid-001',
    payload: {
      invoiceNumber: 'INV-UNPAID-1',
      paymentStatus: 'pending',
      customerPhone: '+919876543210',
      receiptOptIn: true,
      totalAmountInr: 120,
    },
  };
  const unpaidRes = await routeEcosystemEvent({
    rawEnvelope: unpaidEnvelope,
    authenticatedOrigin: 'pos',
  });
  assert.equal(unpaidRes.ok, false);
  assert.equal(sentReceipts.length, 0);

  // 5b. Verified succeeded payment with opt-in dispatches receipt immediately
  const paidEnvelope: RoutingEventEnvelope = {
    eventId: 'evt_pay_ok_001',
    eventType: 'payment.completed',
    originApp: 'pos',
    destinationApp: 'intelligence',
    timestamp: new Date().toISOString(),
    schemaVersion: '2.0',
    idempotencyKey: 'pay-ok-001',
    payload: {
      invoiceNumber: 'INV-2026-0001',
      paymentStatus: 'succeeded',
      paymentMethod: 'UPI',
      customerPhone: '+919876543210',
      customerName: 'Synthetic Guest',
      receiptOptIn: true,
      totalAmountInr: 185,
      items: [{ name: 'Filter Coffee', quantity: 2, lineTotalInr: 100 }],
    },
  };

  const paidRes = await routeEcosystemEvent({
    rawEnvelope: paidEnvelope,
    authenticatedOrigin: 'pos',
  });
  assert.equal(paidRes.ok, true);
  assert.equal(paidRes.providerMessageId, 'wamid.test.receipt.001');
  assert.equal(paidRes.payloadRetained, false);
  assert.equal(paidRes.receiptTracking?.apiSubmitted, true);
  assert.equal(paidRes.receiptTracking?.deliveryStatus, 'pending');
  assert.equal(sentReceipts.length, 1);

  // 5c. Meta delivery webhook updates Delivery Status separately and notifies POS
  const deliveryUpdate = await applyWhatsAppReceiptWebhookStatus({
    providerMessageId: 'wamid.test.receipt.001',
    deliveryStatus: 'delivered',
  });
  assert.equal(deliveryUpdate.updated, true);
  assert.equal(deliveryUpdate.tracking?.apiSubmitted, true);
  assert.equal(deliveryUpdate.tracking?.deliveryStatus, 'delivered');
  assert.equal(deliveryUpdate.posNotified, true);
  assert.ok(posCallbacks.length >= 1);
});

// ---------------------------------------------------------------------------
// 6. Website order.created -> POS immediate routing & destination ack
// ---------------------------------------------------------------------------
test('6. Website order.created routes immediately to POS and returns destination acknowledgment', async () => {
  let receivedByPos: RoutingEventEnvelope | null = null;

  __setRoutingDestinationTransportForTest(async ({ destinationApp, envelope }) => {
    assert.equal(destinationApp, 'pos');
    receivedByPos = envelope;
    return { ok: true, statusCode: 200, ackId: 'pos_order_ack_901' };
  });

  const res = await routeEcosystemEvent({
    authenticatedOrigin: 'website',
    rawEnvelope: {
      eventId: 'evt_web_ord_001',
      eventType: 'order.created',
      originApp: 'website',
      destinationApp: 'pos',
      timestamp: new Date().toISOString(),
      schemaVersion: '2.0',
      idempotencyKey: 'web-ord-001',
      payload: {
        orderId: 'WEB-9001',
        customerPhone: '+919842200001',
        items: [{ sku: 'COF-01', name: 'Filter Coffee', quantity: 2, unitPriceInr: 45 }],
        totalInr: 90,
      },
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.destinationAckId, 'pos_order_ack_901');
  assert.equal(res.payloadRetained, false);
  assert.ok(receivedByPos);
  assert.equal((receivedByPos as RoutingEventEnvelope).payload.orderId, 'WEB-9001');
});

// ---------------------------------------------------------------------------
// 7. WhatsApp Tamil & English order -> deterministic validation + POS routing
// ---------------------------------------------------------------------------
test('7. WhatsApp Tamil and English orders validate menu/prices/stock deterministically, require confirmation, and verify Meta signature', async () => {
  const catalog: AuthoritativeMenuItemSnapshot[] = [
    {
      sku: 'COF-01',
      name: 'Filter Coffee',
      tamilName: 'பில்டர் காபி',
      priceInr: 45,
      inStock: true,
      stockQty: 25,
    },
    {
      sku: 'SNK-02',
      name: 'Medu Vada',
      tamilName: 'மெது வடை',
      priceInr: 35,
      inStock: false,
      stockQty: 0,
    },
  ];

  const posOrders: RoutingEventEnvelope[] = [];
  __setRoutingDestinationTransportForTest(async ({ destinationApp, envelope }) => {
    if (destinationApp === 'pos') posOrders.push(envelope);
    return { ok: true, statusCode: 200, ackId: 'pos_wa_ord_101' };
  });
  __setWhatsAppDispatchTransportForTest(async () => ({
    ok: true,
    httpStatus: 200,
    providerMessageId: 'wamid.wa.confirm.101',
  }));

  // 7a. Tamil order before customer confirmation -> asks confirmation, does NOT place order yet
  const tamilDraft = await classifyAndRouteWhatsAppMessage({
    messageId: 'wamid.ta.001',
    customerPhone: '+919842200002',
    text: 'எனக்கு 2 பில்டர் காபி ஆர்டர் வேண்டும்',
    customerConfirmed: false,
    authoritativeMenu: catalog,
    useGemini: false,
  });
  assert.equal(tamilDraft.category, 'food_order');
  assert.equal(tamilDraft.detectedLanguage, 'ta');
  assert.equal(tamilDraft.requiresCustomerConfirmation, true);
  assert.equal(tamilDraft.orderPlacedInPos, false);
  assert.equal(tamilDraft.deterministicTotalInr, 90);
  assert.equal(posOrders.length, 0);

  // 7b. English confirmed order with Meta X-Hub-Signature-256 -> routes to POS immediately
  const rawBody = JSON.stringify({ entry: [{ id: 'test' }] });
  const secret = 'test_meta_app_secret_123';
  const validSig = `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`;

  const confirmedOrder = await classifyAndRouteWhatsAppMessage({
    messageId: 'wamid.en.002',
    customerPhone: '+919842200002',
    text: 'Confirm order 2 Filter Coffee and 1 Medu Vada',
    customerConfirmed: true,
    authoritativeMenu: catalog,
    rawWebhookBody: rawBody,
    metaSignatureHeader: validSig,
    appSecret: secret,
    useGemini: false,
  });
  assert.equal(confirmedOrder.orderPlacedInPos, true);
  assert.equal(confirmedOrder.posAckId, 'pos_wa_ord_101');
  assert.equal(confirmedOrder.deterministicTotalInr, 90); // Out-of-stock Medu Vada excluded
  assert.deepEqual(confirmedOrder.unavailableItems, ['Medu Vada']);
  assert.equal(confirmedOrder.webhookSafeToAcknowledge, true);
  assert.equal(posOrders.length, 1);

  // 7c. Invalid Meta signature must be rejected
  await assert.rejects(
    () =>
      classifyAndRouteWhatsAppMessage({
        messageId: 'wamid.bad.sig',
        customerPhone: '+919842200002',
        text: 'Order 1 Filter Coffee',
        customerConfirmed: true,
        authoritativeMenu: catalog,
        rawWebhookBody: rawBody,
        metaSignatureHeader: 'sha256=deadbeef',
        appSecret: secret,
        useGemini: false,
      }),
    /X-Hub-Signature-256/i
  );
});

// ---------------------------------------------------------------------------
// 8. SOP recipe.published -> POS verbatim (full ingredients[]) & zero stored copy
// ---------------------------------------------------------------------------
test('8. SOP recipe.published routes complete payload with nested ingredients[] verbatim to POS without retention', async () => {
  let forwardedPayload: Record<string, unknown> | null = null;
  __setRoutingDestinationTransportForTest(async ({ destinationApp, envelope }) => {
    assert.equal(destinationApp, 'pos');
    forwardedPayload = envelope.payload;
    return { ok: true, statusCode: 200, ackId: 'pos_sop_ack_55' };
  });

  const sopRecipePayload = {
    sku: 'COF-FILTER-101',
    dishName: 'Kumbakonam Degree Filter Coffee',
    tamilName: 'கும்பகோணம் டிகிரி பில்டர் காபி',
    category: 'Beverages',
    sellingPrice: 45,
    wastagePercent: 3.5,
    packagingCost: 4,
    targetFoodCostPercent: 28,
    standardBatchYield: 10,
    status: 'active',
    ingredients: [
      { code: 'ING-01', name: 'Chicory Blend Coffee Powder', qtyGrams: 120, unitCostInr: 0.8 },
      { code: 'ING-02', name: 'Full Cream Milk', qtyMl: 1000, unitCostInr: 0.068 },
    ],
  };

  const res = await routeEcosystemEvent({
    authenticatedOrigin: 'sop',
    rawEnvelope: {
      eventId: 'evt_sop_rec_001',
      eventType: 'recipe.published',
      originApp: 'sop',
      destinationApp: 'pos',
      timestamp: new Date().toISOString(),
      schemaVersion: '2.0',
      idempotencyKey: 'sop-rec-001',
      payload: sopRecipePayload,
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.payloadRetained, false);
  assert.deepEqual(forwardedPayload, sopRecipePayload);
});

// ---------------------------------------------------------------------------
// 9. POS menu/price/stock updates -> Website sanitized public catalog
// ---------------------------------------------------------------------------
test('9. POS menu.updated strips internal BOM, wastage, cost, and margin fields before routing to Website', async () => {
  let websiteReceived: Record<string, unknown> | null = null;
  __setRoutingDestinationTransportForTest(async ({ destinationApp, envelope }) => {
    assert.equal(destinationApp, 'website');
    websiteReceived = envelope.payload;
    return { ok: true, statusCode: 200, ackId: 'web_menu_ack_77' };
  });

  const rawPosPayload = {
    items: [
      {
        sku: 'COF-01',
        name: 'Filter Coffee',
        tamilName: 'பில்டர் காபி',
        sellingPrice: 45,
        inStock: true,
        ingredients: [{ name: 'Secret Chicory Ratio', qty: 15 }],
        bom: [{ rawMaterial: 'Milk' }],
        wastagePercent: 4,
        packagingCost: 3,
        targetFoodCostPercent: 26,
        marginPercent: 70,
        purchaseCost: 11,
        prepStepsEn: ['Internal step'],
        ccpNotesEn: ['Internal CCP'],
      },
    ],
  };

  const sanitized = sanitizePublicCatalogPayloadForWebsite(rawPosPayload);
  const firstSanitized = (sanitized.items as any[])[0];
  assert.equal(firstSanitized.name, 'Filter Coffee');
  assert.equal(firstSanitized.sellingPrice, 45);
  assert.equal(firstSanitized.ingredients, undefined);
  assert.equal(firstSanitized.bom, undefined);
  assert.equal(firstSanitized.wastagePercent, undefined);
  assert.equal(firstSanitized.packagingCost, undefined);
  assert.equal(firstSanitized.marginPercent, undefined);
  assert.equal(firstSanitized.purchaseCost, undefined);
  assert.equal(firstSanitized.prepStepsEn, undefined);
  assert.equal(firstSanitized.ccpNotesEn, undefined);

  const routeRes = await routeEcosystemEvent({
    authenticatedOrigin: 'pos',
    rawEnvelope: {
      eventId: 'evt_pos_menu_001',
      eventType: 'menu.updated',
      originApp: 'pos',
      destinationApp: 'website',
      timestamp: new Date().toISOString(),
      schemaVersion: '2.0',
      idempotencyKey: 'pos-menu-001',
      payload: rawPosPayload,
    },
  });

  assert.equal(routeRes.ok, true);
  assert.ok(websiteReceived);
  const firstRouted = ((websiteReceived as any).items as any[])[0];
  assert.equal(firstRouted.bom, undefined);
  assert.equal(firstRouted.marginPercent, undefined);
  assert.equal(firstRouted.wastagePercent, undefined);
  assert.equal(firstRouted.sellingPrice, 45);
});

// ---------------------------------------------------------------------------
// 10. Duplicate event prevention & uncertain timeout duplicate lock
// ---------------------------------------------------------------------------
test('10. Duplicate events are blocked via idempotencyKey and uncertain WhatsApp timeout locks duplicate resend', async () => {
  let posCalls = 0;
  __setRoutingDestinationTransportForTest(async () => {
    posCalls += 1;
    return { ok: true, statusCode: 200, ackId: `pos_ack_${posCalls}` };
  });

  const envelope: RoutingEventEnvelope = {
    eventId: 'evt_dup_001',
    eventType: 'order.created',
    originApp: 'website',
    destinationApp: 'pos',
    timestamp: new Date().toISOString(),
    schemaVersion: '2.0',
    idempotencyKey: 'idemp-dup-001',
    payload: { orderId: 'WEB-DUP-1' },
  };

  const first = await routeEcosystemEvent({ rawEnvelope: envelope, authenticatedOrigin: 'website' });
  const second = await routeEcosystemEvent({
    rawEnvelope: { ...envelope, eventId: 'evt_dup_002' },
    authenticatedOrigin: 'website',
  });
  assert.equal(first.ok, true);
  assert.equal(second.duplicate, true);
  assert.equal(posCalls, 1);

  // Uncertain WhatsApp timeout locks against accidental duplicate receipt resend
  let waAttempts = 0;
  __setWhatsAppDispatchTransportForTest(async () => {
    waAttempts += 1;
    return {
      ok: false,
      uncertain: true,
      httpStatus: 504,
      providerMessageId: null,
      error: 'Upstream timeout after request sent',
    };
  });

  const payEnv: RoutingEventEnvelope = {
    eventId: 'evt_pay_timeout_1',
    eventType: 'payment.completed',
    originApp: 'pos',
    destinationApp: 'intelligence',
    timestamp: new Date().toISOString(),
    schemaVersion: '2.0',
    idempotencyKey: 'pay-timeout-lock-1',
    payload: {
      invoiceNumber: 'INV-TO-1',
      paymentStatus: 'succeeded',
      customerPhone: '+919876543211',
      receiptOptIn: true,
      totalAmountInr: 75,
    },
  };

  const t1 = await routeEcosystemEvent({ rawEnvelope: payEnv, authenticatedOrigin: 'pos' });
  assert.equal(t1.ok, false);
  assert.equal(t1.errorCode, 'UNCERTAIN_PROVIDER_RESPONSE');

  const t2 = await routeEcosystemEvent({
    rawEnvelope: { ...payEnv, eventId: 'evt_pay_timeout_2' },
    authenticatedOrigin: 'pos',
  });
  assert.equal(t2.ok, false);
  assert.equal(t2.errorCode, 'UNCERTAIN_RECEIPT_LOCKED');
  assert.equal(waAttempts, 1);
});

// ---------------------------------------------------------------------------
// 11. Destination outage & origin retry (never fake ack / never drop webhook)
// ---------------------------------------------------------------------------
test('11. Destination outage returns 502/503 with retryAtOriginRequired and prevents premature webhook acknowledgment', async () => {
  __setRoutingDestinationTransportForTest(async () => ({
    ok: false,
    statusCode: 503,
    ackId: null,
    error: 'POS service unavailable',
  }));

  const res = await routeEcosystemEvent({
    authenticatedOrigin: 'website',
    rawEnvelope: {
      eventId: 'evt_outage_001',
      eventType: 'order.created',
      originApp: 'website',
      destinationApp: 'pos',
      timestamp: new Date().toISOString(),
      schemaVersion: '2.0',
      idempotencyKey: 'outage-001',
      payload: { orderId: 'WEB-OUTAGE-1' },
    },
  });

  assert.equal(res.ok, false);
  assert.equal(res.statusCode, 503);
  assert.equal(res.retryAtOriginRequired, true);
  assert.equal(res.payloadRetained, false);

  // WhatsApp confirmed order during POS outage must NOT mark webhookSafeToAcknowledge=true
  const waOutcome = await classifyAndRouteWhatsAppMessage({
    messageId: 'wamid.outage.001',
    customerPhone: '+919842200009',
    text: 'Confirm order 1 Filter Coffee',
    customerConfirmed: true,
    authoritativeMenu: [
      { sku: 'COF-01', name: 'Filter Coffee', priceInr: 45, inStock: true, stockQty: 10 },
    ],
    useGemini: false,
  });
  assert.equal(waOutcome.orderPlacedInPos, false);
  assert.equal(waOutcome.webhookSafeToAcknowledge, false);
});

// ---------------------------------------------------------------------------
// 12. Unauthorized request rejection (HMAC, replay, timestamp, origin spoofing)
// ---------------------------------------------------------------------------
test('12. Unauthorized requests, replayed nonces, expired timestamps, and spoofed origins are rejected', async () => {
  const body = { test: true };
  const validHeaders = signAppRequest({
    originApp: 'pos',
    method: 'POST',
    path: '/api/v1/routing/events',
    body,
  });

  // Valid request passes first time
  const ok1 = verifyAppRequest({
    headers: validHeaders as unknown as Record<string, string>,
    method: 'POST',
    path: '/api/v1/routing/events',
    body,
  });
  assert.equal(ok1.valid, true);
  assert.equal(ok1.originApp, 'pos');

  // Replaying exact same nonce fails
  const replay = verifyAppRequest({
    headers: validHeaders as unknown as Record<string, string>,
    method: 'POST',
    path: '/api/v1/routing/events',
    body,
  });
  assert.equal(replay.valid, false);
  assert.match(replay.reason || '', /replay|nonce/i);

  // Tampered signature fails
  const badSig = verifyAppRequest({
    headers: {
      ...validHeaders,
      'x-paanagam-nonce': 'fresh-nonce-1',
      'x-paanagam-signature': '0'.repeat(64),
    },
    method: 'POST',
    path: '/api/v1/routing/events',
    body,
  });
  assert.equal(badSig.valid, false);

  // Spoofed originApp (authenticated as website, claims originApp=pos) fails
  const spoofRes = await routeEcosystemEvent({
    authenticatedOrigin: 'website',
    rawEnvelope: {
      eventId: 'evt_spoof_001',
      eventType: 'payment.completed',
      originApp: 'pos',
      destinationApp: 'intelligence',
      timestamp: new Date().toISOString(),
      schemaVersion: '2.0',
      idempotencyKey: 'spoof-001',
      payload: { paymentStatus: 'succeeded' },
    },
  });
  assert.equal(spoofRes.ok, false);
  assert.equal(spoofRes.statusCode, 403);
  assert.equal(spoofRes.errorCode, 'ORIGIN_SPOOF_BLOCKED');

  // Unauthorized route (website attempting to publish SOP recipe) fails
  const wrongRoute = await routeEcosystemEvent({
    authenticatedOrigin: 'website',
    rawEnvelope: {
      eventId: 'evt_unauth_route_001',
      eventType: 'recipe.published',
      originApp: 'website',
      destinationApp: 'pos',
      timestamp: new Date().toISOString(),
      schemaVersion: '2.0',
      idempotencyKey: 'unauth-route-001',
      payload: { sku: 'HACK-1' },
    },
  });
  assert.equal(wrongRoute.ok, false);
  assert.equal(wrongRoute.statusCode, 403);
});

// ---------------------------------------------------------------------------
// 13. Zero business payload retention verified on disk
// ---------------------------------------------------------------------------
test('13. Stateless gateway stores zero business payloads on disk across routed events', async () => {
  __setRoutingDestinationTransportForTest(async () => ({
    ok: true,
    statusCode: 200,
    ackId: 'ack_zero_payload',
  }));

  const secretMarker = 'UNIQUE_CONFIDENTIAL_RECIPE_AND_INVOICE_PAYLOAD_999';
  await routeEcosystemEvent({
    authenticatedOrigin: 'sop',
    rawEnvelope: {
      eventId: 'evt_zero_ret_1',
      eventType: 'recipe.updated',
      originApp: 'sop',
      destinationApp: 'pos',
      timestamp: new Date().toISOString(),
      schemaVersion: '2.0',
      idempotencyKey: 'zero-ret-1',
      payload: {
        sku: 'SECRET-SKU',
        secretNotes: secretMarker,
        ingredients: [{ name: secretMarker, qty: 100 }],
      },
    },
  });

  const monitor = getRoutingMonitorSnapshot();
  assert.equal(monitor.payloadRetainedCount, 0);
  assert.equal(monitor.canonicalEventTypes.length, 13);
  assert.ok(monitor.supportedEventTypes.length >= 17);
  assert.equal(SUPPORTED_ROUTING_EVENT_TYPES.length, monitor.supportedEventTypes.length);

  if (fs.existsSync(TEST_ROUTING_META_FILE)) {
    const rawDisk = fs.readFileSync(TEST_ROUTING_META_FILE, 'utf8');
    assert.equal(rawDisk.includes(secretMarker), false, 'Business payload must NEVER be written to disk');
  }
});

// ---------------------------------------------------------------------------
// 14. Loyalty balance preservation + personalized rewards + consent/budget guardrails
// ---------------------------------------------------------------------------
test('14. Existing loyalty balances & ledger are preserved untouched while generating deterministic personalized rewards', async () => {
  const originalAccounts = [
    {
      id: 1,
      restaurantId: 1,
      customerId: 101,
      pointsBalance: 640,
      lifetimePointsEarned: 1200,
      lifetimePointsRedeemed: 560,
      tier: 'gold' as const,
      updatedAt: '2026-11-20T10:00:00Z',
    },
    {
      id: 2,
      restaurantId: 1,
      customerId: 102,
      pointsBalance: 90,
      lifetimePointsEarned: 90,
      lifetimePointsRedeemed: 0,
      tier: 'bronze' as const,
      updatedAt: '2026-10-01T10:00:00Z',
    },
  ];
  const snapshotBefore = JSON.stringify(originalAccounts);

  const analytics = await buildPersonalizedLoyaltyUpgrade({
    customers: [
      {
        id: 101,
        restaurantId: 1,
        fullName: 'Synthetic VIP Guest',
        phone: '+919842211111',
        normalizedPhone: '919842211111',
        visitCount: 12,
        totalSpent: 4800,
        lastVisitAt: new Date(Date.now() - 2 * 86400000).toISOString(),
      } as any,
      {
        id: 102,
        restaurantId: 1,
        fullName: 'Synthetic Opted-Out Guest',
        phone: '+919842222222',
        normalizedPhone: '919842222222',
        visitCount: 2,
        totalSpent: 240,
        lastVisitAt: new Date(Date.now() - 40 * 86400000).toISOString(),
      } as any,
    ],
    loyaltyAccounts: originalAccounts as any,
    loyaltyTransactions: [
      { id: 1, customerId: 101, txType: 'redeem', pointsDelta: -100, createdAt: '2026-11-10T10:00:00Z' },
    ] as any,
    loyaltyRewards: [
      { id: 1, status: 'redeemed', pointsCost: 100 },
      { id: 2, status: 'available', pointsCost: 150 },
    ] as any,
    preferences: [
      { customerId: 101, whatsappOptIn: true, doNotContact: false },
      { customerId: 102, whatsappOptIn: false, doNotContact: true },
    ] as any,
    posOrdersOnDemand: [
      {
        orderId: 'POS-1',
        customerPhone: '+919842211111',
        orderDate: new Date(Date.now() - 1 * 86400000).toISOString(),
        totalInr: 180,
        items: [{ name: 'Filter Coffee', quantity: 3, lineTotalInr: 135 }],
      },
      {
        orderId: 'POS-2',
        customerPhone: '+919842211111',
        orderDate: new Date(Date.now() - 8 * 86400000).toISOString(),
        totalInr: 160,
        items: [{ name: 'Filter Coffee', quantity: 2, lineTotalInr: 90 }],
      },
      {
        orderId: 'POS-3',
        customerPhone: '+919842211111',
        orderDate: new Date(Date.now() - 15 * 86400000).toISOString(),
        totalInr: 150,
        items: [{ name: 'Filter Coffee', quantity: 2, lineTotalInr: 90 }],
      },
    ],
    useGeminiCopy: false,
  });

  // Existing loyalty accounts untouched
  assert.equal(JSON.stringify(originalAccounts), snapshotBefore);
  assert.equal(analytics.preservedAccountsCount, 2);
  assert.equal(analytics.preservedTotalPointsBalance, 730);
  assert.equal(analytics.preservedTransactionsCount, 1);

  // Opted-in VIP receives eligible recommendation
  const vipRec = analytics.recommendations.find((r) => r.customerId === 101);
  assert.ok(vipRec, 'VIP should get a personalized reward recommendation');
  assert.equal(vipRec.eligible, true);
  assert.equal(vipRec.consentCleared, true);
  assert.equal(vipRec.withinBudgetCap, true);

  // Opted-out / Do-Not-Contact customer is deterministically blocked
  const blockedRec = analytics.recommendations.find((r) => r.customerId === 102);
  if (blockedRec) {
    assert.equal(blockedRec.eligible, false);
    assert.equal(blockedRec.consentCleared, false);
  }

  // Eligible reward syncs automatically to POS and Website
  const syncedTargets: string[] = [];
  __setRoutingDestinationTransportForTest(async ({ destinationApp }) => {
    syncedTargets.push(destinationApp);
    return { ok: true, statusCode: 200, ackId: `ack_${destinationApp}` };
  });

  const syncRes = await syncEligibleRewardAcrossEcosystem({
    rewardCode: 'PAANAGAM-VIP-TEST',
    customerId: 101,
    recommendation: vipRec,
  });
  assert.equal(syncRes.posSynced, true);
  assert.equal(syncRes.websiteSynced, true);
  assert.deepEqual(syncedTargets.sort(), ['pos', 'website']);
});

// ---------------------------------------------------------------------------
// 15. Truthful live connection diagnostics (no fake green status)
// ---------------------------------------------------------------------------
test('15. Live connection probes report honest status (never fake Verified connected on error/permission denied)', async () => {
  __setEcosystemProbeForTest(async (appKey) => ({
    ok: appKey !== 'pos',
    status: appKey === 'pos' ? 'Permission required' : 'Verified connected',
    probeMethod: 'firebase_admin',
    latencyMs: 12,
    errorCode: appKey === 'pos' ? 'PERMISSION_DENIED' : null,
    errorMessage: appKey === 'pos' ? '7 PERMISSION_DENIED' : null,
  }));

  const posProbe = await probeEcosystemAppConnection('pos');
  assert.equal(posProbe.status, 'Permission required');
  assert.equal(posProbe.verifiedLive, false);

  // Real live probe against actual Firebase runtime (no mock)
  __setEcosystemProbeForTest(null);
  const liveProbes = await probeAllEcosystemApps();
  assert.equal(liveProbes.length, 4);
  const allowedStatuses = new Set([
    'Verified connected',
    'Configured but untested',
    'Offline',
    'Permission required',
    'Configuration required',
    'Error',
  ]);
  for (const probe of liveProbes) {
    assert.ok(allowedStatuses.has(probe.status), `Unexpected status ${probe.status}`);
    if (probe.status !== 'Verified connected') {
      assert.equal(probe.verifiedLive, false);
    }
  }
});

// ---------------------------------------------------------------------------
// 16. Clean 9-section navigation & built-in Gemini only (zero OpenRouter)
// ---------------------------------------------------------------------------
test('16. Navigation has exact 12 Intelligence & Growth sections and AI config is locked to built-in Gemini without OpenRouter', () => {
  assert.deepEqual(
    NAV_SECTIONS.map((s) => s.label),
    [
      'Executive Dashboard',
      'Business Intelligence',
      'Sales Intelligence',
      'Website Management',
      'Customers & Loyalty',
      'Marketing Intelligence',
      'Competitor Intelligence',
      'AI Business Advisor',
      'Digital Growth Intelligence',
      'Automation Centre',
      'Reports & Alerts',
      'Settings & Connections',
    ]
  );

  const aiDefault = getEnvDefaultAiConfig();
  assert.equal(aiDefault.primaryProvider, 'gemini');
  assert.equal(aiDefault.defaultImageProvider, 'gemini');

  const summary = getActiveAiProviderSummary();
  assert.equal(summary.provider, 'gemini');
  assert.equal(summary.architecture, 'builtin-gemini-gateway');
  assert.equal(summary.openrouterConfigured, false);
  assert.equal(summary.openaiConfigured, false);
});

// ---------------------------------------------------------------------------
// 17. Backup/restore integrity & backup-first duplicate POS reconciliation/purge
// ---------------------------------------------------------------------------
test('17. Encrypted backup excludes transferred payloads, includes loyalty, and POS reconciliation backs up before purging confirmed duplicates only', async () => {
  for (const loyaltyCol of ['loyaltyAccounts', 'loyaltyTransactions', 'loyaltyRewards']) {
    assert.ok(BACKUP_SUBCOLLECTIONS.includes(loyaltyCol as any), `Backup must include ${loyaltyCol}`);
  }
  for (const excludedCol of EXCLUDED_TRANSFERRED_PAYLOAD_COLLECTIONS) {
    assert.ok(
      !BACKUP_SUBCOLLECTIONS.includes(excludedCol as any),
      `Backup must NOT include transferred payload collection ${excludedCol}`
    );
  }

  // AES-256-GCM round-trip encryption/decryption check
  const sampleBackup = {
    format: 'paanagam-intelligence-backup' as const,
    schemaVersion: '2.0.0' as const,
    createdAt: new Date().toISOString(),
    restaurantId: 1,
    restaurantName: 'Paanagam Café',
    exportedByEmail: 'psivakumar1974@gmail.com',
    firebaseProjectId: 'gen-lang-client-0958063085',
    restaurantProfile: { id: 1, name: 'Paanagam Café' },
    collections: {
      loyaltyAccounts: [{ id: 1, pointsBalance: 500 }],
    },
    recordCounts: { loyaltyAccounts: 1 },
    totalRecords: 1,
  };
  const encrypted = encryptBackupPayload(sampleBackup, 'test-passphrase-2026');
  const decrypted = decryptAndVerifyBackupEnvelope(encrypted, 'test-passphrase-2026');
  assert.equal(decrypted.sha256CiphertextVerified, true);
  assert.equal(decrypted.sha256PlaintextVerified, true);
  assert.deepEqual(decrypted.payload.collections, sampleBackup.collections);

  // Backup-first duplicate POS reconciliation:
  // - Confirms duplicate doc is purged AFTER backup
  // - Unique Intelligence-only historical doc is PRESERVED (never deleted)
  const intelStore: Record<string, Array<Record<string, any> & { _docId: string }>> = {};
  for (const col of DUPLICATE_POS_COLLECTIONS) intelStore[col] = [];
  intelStore.posDailySummaries = [
    { _docId: 'dup_2026_11_01', businessDate: '2026-11-01', netSales: 12500 },
    { _docId: 'unique_legacy_2025', businessDate: '2025-12-27', netSales: 8400 },
  ];

  const posAuthoritativeStore: Record<string, Array<Record<string, any> & { _docId: string }>> = {};
  for (const col of DUPLICATE_POS_COLLECTIONS) posAuthoritativeStore[col] = [];
  posAuthoritativeStore.posDailySummaries = [
    { _docId: 'dup_2026_11_01', businessDate: '2026-11-01', netSales: 12500 },
  ];

  const deletedDocs: string[] = [];
  const adapter: ReconciliationStorageAdapter = {
    async listIntelligenceCollection(col: DuplicatePosCollectionName) {
      return [...(intelStore[col] || [])];
    },
    async deleteIntelligenceDoc(col: DuplicatePosCollectionName, docId: string) {
      deletedDocs.push(`${col}/${docId}`);
      intelStore[col] = (intelStore[col] || []).filter((d) => d._docId !== docId);
    },
    async listAuthoritativePosCollection(col: DuplicatePosCollectionName) {
      return {
        ok: true,
        status: 'Verified connected',
        records: [...(posAuthoritativeStore[col] || [])],
      };
    },
  };

  const report = await executePosDuplicateReconciliationAndPurge({
    restaurantId: 1,
    restaurantName: 'Paanagam Café',
    adapter,
    passphrase: 'recon-passphrase-2026',
    dryRun: false,
    backupDir: TEST_BACKUP_DIR,
  });

  assert.ok(report.backupArchivePath && fs.existsSync(report.backupArchivePath));
  assert.ok(report.backupSha256 && report.backupSha256.length === 64);
  assert.equal(report.totalIntelligenceRecordsBefore, 2);
  assert.equal(report.totalConfirmedDuplicatesPurged, 1);
  assert.equal(report.totalUniqueHistoricalPreserved, 1);
  assert.deepEqual(deletedDocs, ['posDailySummaries/dup_2026_11_01']);
  assert.equal(intelStore.posDailySummaries.length, 1);
  assert.equal(intelStore.posDailySummaries[0]._docId, 'unique_legacy_2025');
});
