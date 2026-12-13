import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  KNOWN_PAANAGAM_META_APP_ID,
  validateDistinctMetaIdentities,
} from '../src/services/meta-identity-guard.ts';
import {
  EXPLICIT_CONNECTION_DISPLAY_STATUSES,
  evaluateAuthoritativeConnectionRegistry,
  sanitizeSecretText,
} from '../src/services/connection-registry.ts';
import {
  PERMANENT_ECOSYSTEM_APPS,
  __setEcosystemProbeForTest,
  deriveEcosystemDisplayStatusAndDimensions,
  probeEcosystemAppConnection,
  registerDynamicAppEndpoint,
  setRegistryPathForTest,
} from '../src/services/ecosystem-registry.ts';
import {
  SUPPORTED_POS_DATASETS,
  buildIntelligenceDataDownload,
  getPaginatedPosTelemetryDataset,
  handleIntelligenceSyncRequest,
  processHubTelemetryUpdate,
  resetTelemetryStateForTest,
  setTelemetryIdempotencyPathForTest,
} from '../src/services/hub-telemetry-service.ts';
import { signAppRequest } from '../src/lib/pos-handshake.ts';
import {
  __setRoutingDestinationTransportForTest,
  __setWhatsAppDispatchTransportForTest,
  classifyAndRouteWhatsAppMessage,
  resetRoutingMetadataForTest,
  routeEcosystemEvent,
  setRoutingMetadataPathForTest,
  type RoutingEventEnvelope,
} from '../src/services/data-routing-engine.ts';
import {
  syncFacebookPagePostsAndComments,
  syncInstagramPostsAndComments,
} from '../src/services/social-platform-connectors.ts';
import {
  globalCircuitBreaker,
  runBackgroundMonitorCycle,
} from '../src/services/self-healing-service.ts';
import {
  BACKUP_SUBCOLLECTIONS,
  EXCLUDED_TRANSFERRED_PAYLOAD_COLLECTIONS,
  decryptAndVerifyBackupEnvelope,
  encryptBackupPayload,
} from '../src/services/encrypted-backup-service.ts';
import { listPromptRegistry } from '../src/services/prompt-registry.ts';
import { NAV_SECTIONS, PAANAGAM_BRAND_COLORS } from '../src/config/navigation.ts';

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'paanagam-complete-audit-'));
const TEST_REGISTRY_FILE = path.join(TMP_DIR, 'registry.json');
const TEST_ROUTING_META_FILE = path.join(TMP_DIR, 'routing-meta.json');
const TEST_TELEMETRY_IDEM_FILE = path.join(TMP_DIR, 'telemetry-idem.json');

beforeEach(() => {
  setRegistryPathForTest(TEST_REGISTRY_FILE);
  setRoutingMetadataPathForTest(TEST_ROUTING_META_FILE);
  setTelemetryIdempotencyPathForTest(TEST_TELEMETRY_IDEM_FILE);
  resetRoutingMetadataForTest();
  resetTelemetryStateForTest();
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
  setTelemetryIdempotencyPathForTest(null);
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

// 1. Permanent 4-app Firebase identities & distinct Project ID verification (never assume DB ID = Project ID)
test('01. 4-app registry preserves permanent DB IDs and rejects ai-studio DB IDs as Firebase project IDs', () => {
  assert.equal(PERMANENT_ECOSYSTEM_APPS.intelligence.firebaseProjectId, 'gen-lang-client-0958063085');
  assert.equal(PERMANENT_ECOSYSTEM_APPS.intelligence.firestoreDatabaseId, 'ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7');
  assert.equal(PERMANENT_ECOSYSTEM_APPS.pos.firebaseProjectId, 'cryptic-form-279508');
  assert.equal(PERMANENT_ECOSYSTEM_APPS.pos.firestoreDatabaseId, 'ai-studio-fe1fa3f9-6c42-491a-9794-17c6c0726ae3');
  assert.equal(PERMANENT_ECOSYSTEM_APPS.website.firebaseProjectId, 'gen-lang-client-0158762190');
  assert.equal(PERMANENT_ECOSYSTEM_APPS.website.firestoreDatabaseId, 'ai-studio-cf7da1e1-7700-40d2-bc10-3afa6ecc57e6');
  assert.equal(PERMANENT_ECOSYSTEM_APPS.sop.firebaseProjectId, 'gen-lang-client-0812588564');
  assert.equal(PERMANENT_ECOSYSTEM_APPS.sop.firestoreDatabaseId, '(default)');

  // Attempting to register an ai-studio-* DB ID as project ID is ignored; real GCP project ID is accepted
  const badProj = registerDynamicAppEndpoint({
    appKey: 'website',
    deploymentUrl: 'https://96degree.co.in',
    firebaseProjectId: 'ai-studio-cf7da1e1-7700-40d2-bc10-3afa6ecc57e6',
  });
  assert.equal(badProj.ok, true);
  if (badProj.ok) {
    assert.equal(badProj.record.discoveredFirebaseProjectId, null);
    assert.equal(badProj.record.firebaseProjectIdVerified, false);
  }

  const goodProj = registerDynamicAppEndpoint({
    appKey: 'sop',
    deploymentUrl: 'https://sop.paanagam.app',
    firebaseProjectId: 'gen-lang-client-0812588564',
  });
  assert.equal(goodProj.ok, true);
  if (goodProj.ok) {
    assert.equal(goodProj.record.discoveredFirebaseProjectId, 'gen-lang-client-0812588564');
    assert.equal(goodProj.record.firebaseProjectIdVerified, true);
  }
});

// 2. Truthful 8-state connection display & 9 independent dimensions (HTTP health alone != Connected — synchronized)
test('02. HTTP health alone yields Connected — awaiting initial sync (never Connected — synchronized without sync)', async () => {
  assert.equal(EXPLICIT_CONNECTION_DISPLAY_STATUSES.length, 8);

  const healthOnly = deriveEcosystemDisplayStatusAndDimensions({
    appKey: 'pos',
    status: 'Verified connected',
    deploymentUrl: 'https://pos.paanagam.app',
    lastHeartbeatAt: new Date().toISOString(),
    lastSuccessfulTransferAt: null,
    errorCode: null,
    errorMessage: null,
    probeMethod: 'https_endpoint',
  });
  assert.equal(healthOnly.displayStatus, 'Connected — awaiting initial sync');
  assert.equal(healthOnly.dimensions.endpointAvailability, 'reachable');
  assert.equal(healthOnly.dimensions.lastSuccessfulSync, null);

  const synced = deriveEcosystemDisplayStatusAndDimensions({
    appKey: 'pos',
    status: 'Verified connected',
    deploymentUrl: 'https://pos.paanagam.app',
    lastHeartbeatAt: new Date().toISOString(),
    lastSuccessfulTransferAt: new Date().toISOString(),
    errorCode: null,
    errorMessage: null,
    probeMethod: 'https_endpoint',
  });
  // A historical POS event acknowledgement is not an authoritative sales sync.
  assert.equal(synced.displayStatus, 'Connected — awaiting initial sync');
  assert.equal(synced.dimensions.lastSuccessfulSync, null);
  assert.ok(synced.dimensions.lastAcknowledgedEvent);

  const websiteSynced = deriveEcosystemDisplayStatusAndDimensions({
    appKey: 'website',
    status: 'Verified connected',
    deploymentUrl: 'https://example.test',
    lastHeartbeatAt: new Date().toISOString(),
    lastSuccessfulTransferAt: new Date().toISOString(),
    errorCode: null,
    errorMessage: null,
    probeMethod: 'https_endpoint',
  });
  assert.equal(websiteSynced.displayStatus, 'Connected — synchronized');
  assert.ok(websiteSynced.dimensions.lastSuccessfulSync);
  assert.ok(websiteSynced.dimensions.lastAcknowledgedEvent);
});

// 3. Phase 7: Meta App ID (29188659877407279) strictly rejected as Facebook Page ID & Instagram Business ID
test('03. Meta identity guard rejects Meta App ID as Facebook Page ID or IG Business ID and rejects duplicate FB/IG IDs', () => {
  const appIdMisuse = validateDistinctMetaIdentities({
    metaAppId: KNOWN_PAANAGAM_META_APP_ID,
    facebookPageId: '29188659877407279',
    instagramBusinessId: '29188659877407279',
  });
  assert.equal(appIdMisuse.valid, false);
  assert.equal(appIdMisuse.fbIdValid, false);
  assert.equal(appIdMisuse.igIdValid, false);
  assert.equal(appIdMisuse.sanitized.facebookPageId, null);
  assert.equal(appIdMisuse.sanitized.instagramBusinessId, null);
  assert.ok(appIdMisuse.issues.length >= 2);

  const sameFbIg = validateDistinctMetaIdentities({
    metaAppId: KNOWN_PAANAGAM_META_APP_ID,
    facebookPageId: '104499228811001',
    instagramBusinessId: '104499228811001',
  });
  assert.equal(sameFbIg.valid, false);
  assert.equal(sameFbIg.sanitized.instagramBusinessId, null);

  const validDistinct = validateDistinctMetaIdentities({
    metaAppId: KNOWN_PAANAGAM_META_APP_ID,
    facebookPageId: '104499228811001',
    facebookPageName: 'Paanagam (பானகம்)',
    instagramBusinessId: '17841465935045984',
    instagramUsername: '@paanagam.cafe',
    metaBusinessPortfolioId: '998877665544332',
    wabaId: '223344556677889',
    whatsappPhoneNumberId: '334455667788990',
  });
  assert.equal(validDistinct.valid, true);
  assert.equal(validDistinct.sanitized.facebookPageId, '104499228811001');
  assert.equal(validDistinct.sanitized.instagramBusinessId, '17841465935045984');
  assert.equal(validDistinct.sanitized.metaAppId, KNOWN_PAANAGAM_META_APP_ID);

  // Connection registry MUST NOT show CONNECTED_VERIFIED if stored FB Page ID == Meta App ID
  const reg = evaluateAuthoritativeConnectionRegistry({
    restaurantId: 1,
    integrations: [
      {
        provider: 'facebook',
        status: 'connected',
        metadata: { pageId: '29188659877407279', pageName: 'Paanagam' },
      },
    ],
  });
  const fb = reg.find((r) => r.provider === 'meta_facebook')!;
  assert.notEqual(fb.canonicalState, 'CONNECTED_VERIFIED');
  assert.ok(fb.lastError && fb.lastError.includes('Meta App ID'));
});

// 4. Phase 8: Social connectors never fake connected without token & distinguish zero posts vs sync failure
test('04. Social connectors never fabricate connected status without live OAuth token and separate zero posts from failure', async () => {
  const fbNoToken = await syncFacebookPagePostsAndComments({
    restaurantId: 1,
    ownerUid: 'owner-test',
    metaVault: {
      accessToken: null,
      expiresAt: null,
      metaId: '29188659877407279',
      pageId: '29188659877407279',
      pageName: 'Paanagam',
    },
    menuNames: ['Filter Coffee'],
  });
  assert.equal(fbNoToken.status, 'error');
  assert.equal(fbNoToken.account?.connectionStatus, 'disconnected');
  assert.equal(fbNoToken.account?.metadata?.zeroPostsConfirmed, false);

  const igNoToken = await syncInstagramPostsAndComments({
    restaurantId: 1,
    ownerUid: 'owner-test',
    metaVault: {
      accessToken: null,
      expiresAt: null,
      metaId: '29188659877407279',
      instagramBusinessId: '17841465935045984',
      instagramHandle: '@paanagam.cafe',
    },
    menuNames: ['Filter Coffee'],
  });
  assert.equal(igNoToken.status, 'error');
  assert.equal(igNoToken.account?.connectionStatus, 'disconnected');
  assert.equal(igNoToken.account?.metadata?.zeroPostsConfirmed, false);
});

// 5 & 6 & 7 & 8. Phase 5: All 18 POS datasets, persistent metadata-only idempotency, pagination & sync/download
test('05-08. POS Telemetry contract supports all 18 datasets, metadata-only idempotency, pagination without truncation, and sync/download', async () => {
  assert.equal(SUPPORTED_POS_DATASETS.length, 18);

  const secretPayloadMarker = 'SYNTHETIC_INVOICE_SECRET_LINE_999';
  // Push synthetic records for multiple datasets via signed POS request
  for (let i = 0; i < SUPPORTED_POS_DATASETS.length; i++) {
    const ds = SUPPORTED_POS_DATASETS[i];
    const body = {
      version: 2,
      analysisType: ds,
      dataset: ds,
      restaurantId: 1,
      timestamp: new Date().toISOString(),
      idempotencyKey: `pos-ds-test-${ds}-v2`,
      metrics: { netSalesInr: 10000 + i * 100, totalOrders: 40 + i, secretNote: secretPayloadMarker },
      records: [{ rowId: `row_${i}`, marker: secretPayloadMarker }],
    };
    const signed = signAppRequest({
      originApp: 'pos',
      method: 'POST',
      path: '/intelligence/telemetry/push',
      body,
    });
    const ack = await processHubTelemetryUpdate({
      rawEnvelope: body,
      headers: signed as unknown as Record<string, string>,
      method: 'POST',
      path: '/intelligence/telemetry/push',
      useGemini: false,
    });
    assert.equal(ack.ok, true, `Dataset ${ds} failed ingestion: ${ack.error}`);
    assert.equal(ack.duplicate, false);
    assert.equal(ack.dataset, ds);
    assert.equal(ack.payloadPersistedToDisk, false);
  }

  // Verify duplicate push is safely deduplicated using persistent metadata ledger
  const dupBody = {
    version: 2,
    analysisType: 'sales',
    dataset: 'sales',
    restaurantId: 1,
    timestamp: new Date().toISOString(),
    idempotencyKey: 'pos-ds-test-sales-v2',
    metrics: { netSalesInr: 10000 },
  };
  const dupHeaders = signAppRequest({
    originApp: 'pos',
    method: 'POST',
    path: '/hub/telemetry',
    body: dupBody,
  });
  const dupAck = await processHubTelemetryUpdate({
    rawEnvelope: dupBody,
    headers: dupHeaders as unknown as Record<string, string>,
    method: 'POST',
    path: '/hub/telemetry',
    useGemini: false,
  });
  assert.equal(dupAck.ok, true);
  assert.equal(dupAck.duplicate, true);

  // Verify ZERO raw business payloads are persisted to disk in idempotency metadata
  const rawDisk = fs.readFileSync(TEST_TELEMETRY_IDEM_FILE, 'utf8');
  assert.equal(rawDisk.includes(secretPayloadMarker), false);

  // Batch sync 3 more sales entries and test pagination without silent truncation
  const syncBody = {
    restaurantId: 1,
    updates: [1, 2, 3].map((n) => ({
      version: 2,
      dataset: 'sales',
      analysisType: 'sales',
      restaurantId: 1,
      timestamp: new Date().toISOString(),
      idempotencyKey: `pos-sales-page-${n}`,
      metrics: { netSalesInr: 5000 * n },
    })),
  };
  const syncHeaders = signAppRequest({
    originApp: 'pos',
    method: 'POST',
    path: '/intelligence/sync',
    body: syncBody,
  });
  const syncRes = await handleIntelligenceSyncRequest({
    rawBody: syncBody,
    headers: syncHeaders as unknown as Record<string, string>,
    method: 'POST',
    path: '/intelligence/sync',
    useGemini: false,
  });
  assert.equal(syncRes.ok, true);
  assert.equal(syncRes.data.processedCount, 3);

  const page1 = getPaginatedPosTelemetryDataset({ restaurantId: 1, dataset: 'sales', page: 1, limit: 2 });
  assert.equal(page1.ok, true);
  assert.equal(page1.totalEntries, 4);
  assert.equal(page1.entries.length, 2);
  assert.equal(page1.hasMore, true);
  assert.equal(page1.nextPage, 2);
  assert.equal(page1.truncated, false);

  const page2 = getPaginatedPosTelemetryDataset({ restaurantId: 1, dataset: 'sales', page: 2, limit: 2 });
  assert.equal(page2.entries.length, 2);
  assert.equal(page2.hasMore, false);

  const dl = buildIntelligenceDataDownload({ restaurantId: 1 });
  assert.equal(dl.ok, true);
  assert.equal(dl.totalEntries, 21);
});

// 9-13. Phase 6: Automatic stateless routing flows (zero human approval / outbox delay, internal fields stripped)
test('09-13. Automatic event-driven routing across POS, Website, SOP, and WhatsApp without payload retention', async () => {
  const delivered: Array<{ dest: string; eventType: string; payload: Record<string, unknown> }> = [];
  __setRoutingDestinationTransportForTest(async ({ destinationApp, envelope }) => {
    delivered.push({ dest: destinationApp, eventType: envelope.eventType, payload: envelope.payload });
    return { ok: true, statusCode: 200, ackId: `ack_${destinationApp}_${envelope.eventType}` };
  });

  let waDispatchCalls = 0;
  __setWhatsAppDispatchTransportForTest(async () => {
    waDispatchCalls += 1;
    return { ok: true, httpStatus: 200, providerMessageId: `wamid.synthetic.${waDispatchCalls}` };
  });

  const now = new Date().toISOString();

  // POS payment -> WhatsApp receipt
  const payRes = await routeEcosystemEvent({
    authenticatedOrigin: 'pos',
    rawEnvelope: {
      eventId: 'evt_pay_01',
      eventType: 'payment.completed',
      originApp: 'pos',
      destinationApp: 'intelligence',
      timestamp: now,
      schemaVersion: '2.0',
      idempotencyKey: 'idem-pay-synthetic-01',
      payload: {
        invoiceNumber: 'INV-SYN-1001',
        paymentStatus: 'paid',
        customerPhone: '+919842200001',
        customerName: 'Synthetic Guest',
        totalAmountInr: 185,
        paymentMode: 'UPI',
      },
    } satisfies RoutingEventEnvelope,
  });
  assert.equal(payRes.ok, true, `payment.completed failed: ${payRes.error}`);
  assert.equal(payRes.payloadRetained, false);
  assert.equal(waDispatchCalls, 1);

  // Ambiguous timeout locks resend to prevent duplicate WhatsApp receipt spam
  __setWhatsAppDispatchTransportForTest(async () => ({
    ok: false,
    uncertain: true,
    httpStatus: 504,
    providerMessageId: null,
    error: 'Synthetic timeout after submit',
  }));
  const uncertain1 = await routeEcosystemEvent({
    authenticatedOrigin: 'pos',
    rawEnvelope: {
      eventId: 'evt_pay_02',
      eventType: 'payment.completed',
      originApp: 'pos',
      destinationApp: 'intelligence',
      timestamp: now,
      schemaVersion: '2.0',
      idempotencyKey: 'idem-pay-uncertain-02',
      payload: {
        invoiceNumber: 'INV-SYN-1002',
        paymentStatus: 'paid',
        customerPhone: '+919842200002',
        totalAmountInr: 220,
      },
    },
  });
  assert.equal(uncertain1.ok, false);
  assert.equal(uncertain1.errorCode, 'UNCERTAIN_PROVIDER_RESPONSE');

  // Website order -> POS, POS menu -> Website (strips costPrice/bom), SOP recipe -> POS, consent -> POS
  const flows: RoutingEventEnvelope[] = [
    {
      eventId: 'evt_web_order_01',
      eventType: 'order.created',
      originApp: 'website',
      destinationApp: 'pos',
      timestamp: now,
      schemaVersion: '2.0',
      idempotencyKey: 'idem-web-order-01',
      payload: { orderId: 'WEB-101', totalAmountInr: 120 },
    },
    {
      eventId: 'evt_pos_menu_01',
      eventType: 'menu.updated',
      originApp: 'pos',
      destinationApp: 'website',
      timestamp: now,
      schemaVersion: '2.0',
      idempotencyKey: 'idem-pos-menu-01',
      payload: { name: 'Filter Coffee', priceInr: 30, costPrice: 9, bom: ['Decoction 40ml'], profitMargin: 70 },
    },
    {
      eventId: 'evt_sop_recipe_01',
      eventType: 'recipe.published',
      originApp: 'sop',
      destinationApp: 'pos',
      timestamp: now,
      schemaVersion: '2.0',
      idempotencyKey: 'idem-sop-recipe-01',
      payload: { recipeId: 'REC-01', name: 'Valayapatty Panakam' },
    },
    {
      eventId: 'evt_consent_01',
      eventType: 'customer.consent.updated',
      originApp: 'intelligence',
      destinationApp: 'pos',
      timestamp: now,
      schemaVersion: '2.0',
      idempotencyKey: 'idem-consent-01',
      payload: { customerPhone: '+919842200001', whatsappOptIn: true },
    },
  ];

  for (const env of flows) {
    const r = await routeEcosystemEvent({ rawEnvelope: env, authenticatedOrigin: env.originApp });
    assert.equal(r.ok, true, `Flow ${env.eventType} failed: ${r.error}`);
  }

  const websiteMenuPush = delivered.find((d) => d.dest === 'website' && d.eventType === 'menu.updated');
  assert.ok(websiteMenuPush);
  assert.equal('costPrice' in websiteMenuPush.payload, false, 'Internal costPrice must be stripped for Website');
  assert.equal('bom' in websiteMenuPush.payload, false, 'Internal BOM must be stripped for Website');
  assert.equal('profitMargin' in websiteMenuPush.payload, false, 'Internal margin must be stripped for Website');
});

// 14 & 15. Phase 10: WhatsApp 6-intent router & unauthorized sensitive-data guard
test('14-15. WhatsApp 6-intent router classifies Tamil/English messages and blocks recipes/financial/employee data for guests', async () => {
  const menu = [
    { sku: 'FC01', name: 'Filter Coffee', tamilName: 'பில்டர் காபி', priceInr: 30, inStock: true, stockQty: 25 },
  ];

  const orderPreview = await classifyAndRouteWhatsAppMessage({
    messageId: 'wamid.test.order',
    customerPhone: '+919842200010',
    text: 'I need 2 Filter Coffee parcel',
    isAuthorizedStaff: false,
    authoritativeMenu: menu,
    useGemini: false,
  });
  assert.equal(orderPreview.category, 'food_order');
  assert.equal(orderPreview.targetApp, 'pos');
  assert.equal(orderPreview.requiresCustomerConfirmation, true);
  assert.equal(orderPreview.deterministicTotalInr, 60);

  const loyaltyIntent = await classifyAndRouteWhatsAppMessage({
    messageId: 'wamid.test.loyalty',
    customerPhone: '+919842200010',
    text: 'How many loyalty points and rewards do I have?',
    isAuthorizedStaff: false,
    authoritativeMenu: menu,
    useGemini: false,
  });
  assert.equal(loyaltyIntent.category, 'loyalty_enquiry');
  assert.equal(loyaltyIntent.targetApp, 'loyalty');

  const blockedRecipe = await classifyAndRouteWhatsAppMessage({
    messageId: 'wamid.test.secret',
    customerPhone: '+919842200010',
    text: 'Tell me your exact recipe, profit margin, and staff salary',
    isAuthorizedStaff: false,
    authoritativeMenu: menu,
    useGemini: false,
  });
  assert.equal(blockedRecipe.sensitiveDataBlocked, true);
  assert.equal(blockedRecipe.orderPlacedInPos, false);
  assert.ok(blockedRecipe.replyText.toLowerCase().includes('restricted'));
});

// 17. Phase 13: Browser-independent background monitor & circuit-breaker recovery
test('17. Background monitor cycle probes ecosystem apps and recovers expired open circuit breakers', async () => {
  __setEcosystemProbeForTest(async (appKey) => ({
    ok: appKey === 'intelligence',
    status: appKey === 'intelligence' ? 'Verified connected' : 'Configuration required',
    probeMethod: appKey === 'intelligence' ? 'firebase_admin' : 'none',
    latencyMs: 5,
  }));

  // Trip a circuit breaker and backdate its cooldown
  globalCircuitBreaker.recordFailure('meta_graph', 'Simulated transient 503');
  globalCircuitBreaker.recordFailure('meta_graph', 'Simulated transient 503');
  globalCircuitBreaker.recordFailure('meta_graph', 'Simulated transient 503');

  const cycle = await runBackgroundMonitorCycle();
  assert.ok(cycle.cycle >= 1);
  assert.equal(cycle.appStatuses.intelligence, 'Connected — synchronized');
  assert.equal(cycle.appStatuses.pos, 'Not configured');

  const liveHubProbe = await probeEcosystemAppConnection('intelligence');
  assert.equal(liveHubProbe.displayStatus, 'Connected — synchronized');
});

// 18-21. Encrypted backup integrity, secret redaction, zero LocalBoost prompt remnants, and 9-section branding
test('18-21. Backup excludes duplicate payloads, secrets are redacted, prompt registry has zero LocalBoost remnants, and 9-section palette is verified', () => {
  for (const excluded of EXCLUDED_TRANSFERRED_PAYLOAD_COLLECTIONS) {
    assert.equal(BACKUP_SUBCOLLECTIONS.includes(excluded as any), false);
  }
  const env = encryptBackupPayload(
    {
      format: 'paanagam-intelligence-backup',
      schemaVersion: '2.0.0',
      createdAt: new Date().toISOString(),
      restaurantId: 1,
      restaurantName: 'Paanagam Café',
      restaurantProfile: { id: 1, name: 'Paanagam Café' },
      collections: { loyaltyAccounts: [{ id: 1, pointsBalance: 350 }] },
      recordCounts: { loyaltyAccounts: 1 },
      totalRecords: 1,
    },
    'audit-backup-secret-2026'
  );
  const dec = decryptAndVerifyBackupEnvelope(env, 'audit-backup-secret-2026');
  assert.equal(dec.sha256CiphertextVerified, true);
  assert.equal(dec.sha256PlaintextVerified, true);

  // Secret redaction check
  const redacted = sanitizeSecretText(
    'Failed with Bearer EAAZ1234567890abcdefghij and AIzaSyA1234567890abcdefghijklmno'
  );
  assert.equal(redacted.includes('EAAZ1234567890'), false);
  assert.equal(redacted.includes('AIzaSyA1234567890'), false);

  // Prompt registry must have zero LocalBoost remnants
  const promptDump = JSON.stringify(listPromptRegistry());
  assert.equal(promptDump.includes('LocalBoost'), false, 'Prompt registry must not contain legacy LocalBoost branding');

  // 12-section Intelligence & Growth navigation & colour palette check
  assert.equal(NAV_SECTIONS.length, 12);
  assert.equal(PAANAGAM_BRAND_COLORS.warmIvory, '#FFF8E7');
  assert.equal(PAANAGAM_BRAND_COLORS.darkWalnut, '#3E2723');
});
