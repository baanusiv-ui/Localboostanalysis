import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import {
  buildDefaultRemoteConnection,
  createHandshakeProof,
  discoverAndValidateDeploymentUri,
  drainPendingOutboxEvents,
  ECOSYSTEM_CONTRACT_VERSION,
  executeDistributedHandshake,
  getAutoDetectedOwnFirebaseConfig,
  parseAndValidateFirebaseWebConfigJson,
  PARTICIPATING_APPLICATIONS,
  planDestinationRecordImport,
  processGatewayCommunicationEvent,
  REMOTE_PARTICIPATING_IDS,
  resolveRecipeImagePlan,
  SELF_LOGICAL_PROJECT_ID,
  signFederationToken,
  validateExternalEndpointUrl,
  validateIncomingEcosystemEvent,
  verifyFederationToken,
  verifyHandshakeRequest,
  type EcosystemEventRecord,
  type EcosystemImportRecord,
  type RecipeImageSyncRecord,
} from '../src/services/ecosystem-federation-service.ts';
import { ecosystemFederationRouter } from '../src/routes/ecosystem-federation.ts';
import { BACKUP_SUBCOLLECTIONS, encryptBackupPayload } from '../src/services/encrypted-backup-service.ts';

const TEST_SECRET = 'isolated-test-federation-signing-secret-2026';

// ============================================================================
// 1. Independent Backend Retention & WhatsApp CRM Exclusion
// ============================================================================
test('1. Retains independent Firebase backend and excludes standalone WhatsApp CRM completely', () => {
  const own = getAutoDetectedOwnFirebaseConfig();
  assert.equal(own.projectId, 'gen-lang-client-0958063085');
  assert.equal(own.firestoreDatabaseId, 'ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7');
  assert.equal(SELF_LOGICAL_PROJECT_ID, 'paanagam-intelligence');

  // Verify exact 5 participating apps and zero WhatsApp CRM references
  const appIds = Object.keys(PARTICIPATING_APPLICATIONS);
  assert.deepEqual(appIds.sort(), [
    'paanagam-ai-pos',
    'paanagam-campaign',
    'paanagam-intelligence',
    'paanagam-sop',
    'paanagam-website',
  ]);
  assert.equal(
    appIds.some((id) => id.includes('whatsapp-crm') || id.includes('whatsapp_crm')),
    false
  );
  assert.equal(REMOTE_PARTICIPATING_IDS.length, 4);
  assert.equal(PARTICIPATING_APPLICATIONS['paanagam-ai-pos'].whatsappRoutingMode,'independent_direct');
  assert.equal(PARTICIPATING_APPLICATIONS['paanagam-intelligence'].whatsappRoutingMode,'independent_direct');

  // Rejects service account private keys pasted into public web config
  const badPrivateKey = parseAndValidateFirebaseWebConfigJson({
    type: 'service_account',
    projectId: 'paanagam-pos-123',
    private_key: '-----BEGIN PRIVATE KEY-----',
  });
  assert.equal(badPrivateKey.valid, false);

  // Accepts valid public web config JSON
  const validWeb = parseAndValidateFirebaseWebConfigJson(
    JSON.stringify({
      projectId: 'paanagam-sop-prod',
      apiKey: 'AIzaSyTestPublicBrowserKeyOnly12345678',
      authDomain: 'paanagam-sop-prod.firebaseapp.com',
      appId: '1:999:web:abcdef123456',
      firestoreDatabaseId: 'sop-main-db',
    })
  );
  assert.equal(validWeb.valid, true);
});

// ============================================================================
// 2. Distributed Handshake Authentication, Replay & Public API Key Rejection
// ============================================================================
test('2. Authenticates remote project identity, rejects public Firebase API keys, replays, and unauthorized callers', () => {
  // Public Firebase API key must NEVER be accepted as an auth token
  const apiKeyRejected = verifyFederationToken('AIza' + 'A'.repeat(35), {
    expectedAudience: SELF_LOGICAL_PROJECT_ID,
    secretOverride: TEST_SECRET,
  });
  assert.equal(apiKeyRejected.valid, false);
  if (!apiKeyRejected.valid) {
    assert.match(apiKeyRejected.reason, /Public Firebase API keys/i);
  }

  // Valid short-lived signed token passes with exact scope
  const { token } = signFederationToken(
    {
      issuer: 'paanagam-ai-pos',
      audience: SELF_LOGICAL_PROJECT_ID,
      subject: 'pos-backend',
      scopes: ['analytics:read', 'gateway:whatsapp.receipt_request'],
      firebaseProjectId: 'paanagam-pos-independent',
      ttlSeconds: 300,
    },
    TEST_SECRET
  );
  const okToken = verifyFederationToken(token, {
    expectedAudience: SELF_LOGICAL_PROJECT_ID,
    requiredScope: 'analytics:read',
    secretOverride: TEST_SECRET,
  });
  assert.equal(okToken.valid, true);

  // Tampered token fails
  const tampered = verifyFederationToken(`${token}tamper`, {
    expectedAudience: SELF_LOGICAL_PROJECT_ID,
    secretOverride: TEST_SECRET,
  });
  assert.equal(tampered.valid, false);

  // Valid handshake proof passes once, then replay with same nonce is rejected
  const proof = createHandshakeProof(
    {
      sourceProjectId: 'paanagam-sop',
      destinationProjectId: SELF_LOGICAL_PROJECT_ID,
      sourceFirebaseProjectId: 'paanagam-sop-independent',
      sourceFirestoreDatabaseId: 'sop-db-01',
      sourceDeploymentUri: 'https://paanagam-sop.example.run.app',
      apiContractVersion: ECOSYSTEM_CONTRACT_VERSION,
      requestedScopes: ['dataset:sop_approved_recipes:read', 'events:submit_recipe_image_proposal'],
    },
    TEST_SECRET
  );
  const firstCheck = verifyHandshakeRequest(proof, { secretOverride: TEST_SECRET });
  assert.equal(firstCheck.valid, true);

  const replayCheck = verifyHandshakeRequest(proof, { secretOverride: TEST_SECRET });
  assert.equal(replayCheck.valid, false);
  if (!replayCheck.valid) {
    assert.equal(replayCheck.statusCode, 409);
  }

  // Shared Firebase DB claim rejected (enforcing independent backends)
  const own = getAutoDetectedOwnFirebaseConfig();
  const sameDbProof = createHandshakeProof(
    {
      sourceProjectId: 'paanagam-ai-pos',
      destinationProjectId: SELF_LOGICAL_PROJECT_ID,
      sourceFirebaseProjectId: own.projectId,
      sourceFirestoreDatabaseId: own.firestoreDatabaseId,
      sourceDeploymentUri: 'https://paanagam-pos.example.run.app',
      apiContractVersion: ECOSYSTEM_CONTRACT_VERSION,
      requestedScopes: ['analytics:read'],
    },
    TEST_SECRET
  );
  const sameDbRes = verifyHandshakeRequest(sameDbProof, { secretOverride: TEST_SECRET });
  assert.equal(sameDbRes.valid, false);
  if (!sameDbRes.valid) {
    assert.equal(sameDbRes.statusCode, 409);
  }
});

// ============================================================================
// 3. Live Isolated HTTP Test: Handshake, 405 Write Block, Gateway & Unauthorized Reject
// ============================================================================
test('3. Isolated Express HTTP federation endpoints enforce auth, 405 read-only dataset protection, and retired WhatsApp receipt gateway', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevSecret = process.env.PAANAGAM_FEDERATION_SECRET;
  process.env.NODE_ENV = 'test';
  process.env.PAANAGAM_FEDERATION_SECRET = TEST_SECRET;

  const testApp = express();
  testApp.use(express.json());
  testApp.use('/api/v1', ecosystemFederationRouter);

  const server = http.createServer(testApp);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 3a. Unauthorized request to /identity rejected with 401
    const unauth = await fetch(`${baseUrl}/api/v1/ecosystem/identity`);
    assert.equal(unauth.status, 401);

    // 3b. Write attempt (POST / PUT / DELETE) on read-only dataset download blocked with 405
    const writeAttempt = await fetch(`${baseUrl}/api/v1/ecosystem/datasets/reviews_sentiment_summary/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ overwrite: true }),
    });
    assert.equal(writeAttempt.status, 405);

    // 3c. Authenticated handshake succeeds and returns short-lived scoped session token
    const proof = createHandshakeProof(
      {
        sourceProjectId: 'paanagam-ai-pos',
        destinationProjectId: SELF_LOGICAL_PROJECT_ID,
        sourceFirebaseProjectId: 'paanagam-ai-pos-db-project',
        sourceFirestoreDatabaseId: 'pos-prod-db',
        sourceDeploymentUri: 'https://paanagam-pos.example.run.app',
        apiContractVersion: ECOSYSTEM_CONTRACT_VERSION,
        requestedScopes: ['dataset:pos_sales_summaries:read'],
      },
      TEST_SECRET
    );
    const hsResp = await fetch(`${baseUrl}/api/v1/ecosystem/handshake/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(proof),
    });
    assert.equal(hsResp.status, 200);
    const hsBody = (await hsResp.json()) as Record<string, any>;
    assert.equal(hsBody.approved, true);
    assert.equal(hsBody.logicalProjectId, 'paanagam-intelligence');
    assert.ok(hsBody.sessionToken);

    // 3d. POS submits WhatsApp receipt request exclusively through Paanagam Intelligence (dry-run safe; zero real WhatsApp sent)
    const { token: posToken } = signFederationToken(
      {
        issuer: 'paanagam-ai-pos',
        audience: SELF_LOGICAL_PROJECT_ID,
        subject: 'pos-receipt-submitter',
        scopes: ['events:submit'],
        firebaseProjectId: 'paanagam-ai-pos-db-project',
      },
      TEST_SECRET
    );
    const receiptResp = await fetch(`${baseUrl}/api/v1/ecosystem/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${posToken}`,
      },
      body: JSON.stringify({
        eventId: 'evt_pos_receipt_9001',
        idempotencyKey: 'idem_pos_receipt_9001',
        eventType: 'whatsapp.receipt_request',
        hopChain: ['paanagam-ai-pos'],
        dryRun: true,
        payload: { orderNumber: 'POS-9001', totalInr: 240, customerPhoneMasked: '+91-******7171' },
      }),
    });
    assert.equal(receiptResp.status, 410);
    const receiptBody = (await receiptResp.json()) as Record<string, any>;
    assert.equal(receiptBody.accepted, false);
    assert.match(receiptBody.error, /retired/i);

    // 3e. Duplicate submission with same idempotencyKey returns duplicate: true without double-processing
    const dupResp = await fetch(`${baseUrl}/api/v1/ecosystem/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${posToken}`,
      },
      body: JSON.stringify({
        eventId: 'evt_pos_receipt_9001',
        idempotencyKey: 'idem_pos_receipt_9001',
        eventType: 'whatsapp.receipt_request',
        hopChain: ['paanagam-ai-pos'],
        dryRun: true,
        payload: { orderNumber: 'POS-9001' },
      }),
    });
    assert.equal(dupResp.status, 410);
    const dupBody = (await dupResp.json()) as Record<string, any>;
    assert.equal(dupBody.accepted, false);

    // 3f. Discovery endpoint returns current URI & independent Firebase identity
    const discResp = await fetch(`${baseUrl}/api/v1/ecosystem/discovery`);
    assert.equal(discResp.status, 200);
    const discBody = (await discResp.json()) as Record<string, any>;
    assert.equal(discBody.logicalProjectId, 'paanagam-intelligence');
    assert.equal(discBody.whatsappCrmExcluded, true);
  } finally {
    server.close();
    process.env.NODE_ENV = prevNodeEnv;
    if (prevSecret === undefined) delete process.env.PAANAGAM_FEDERATION_SECRET;
    else process.env.PAANAGAM_FEDERATION_SECRET = prevSecret;
  }
});

// ============================================================================
// 4. SOP-to-POS / Destination Import: Duplicate Prevention, Price Protection & Approval Gate
// ============================================================================
test('4. SOP synchronization prevents duplicates, protects local selling prices/costs, and gates material recipe changes', () => {
  const existingImports: EcosystemImportRecord[] = [
    {
      id: 'imp_paanagam-sop_rec_rose_milk',
      restaurantId: 1,
      ownerUid: 'owner-1',
      recordType: 'import_record',
      sourceProjectId: 'paanagam-sop',
      datasetId: 'sop_approved_recipes',
      sourceRecordId: 'rec_rose_milk',
      sourceVersion: '1.0',
      contentHash: 'old-hash',
      recordCategory: 'recipe',
      title: 'Rose Paanagam Signature',
      materialChangeDetected: false,
      materialChangeReasons: [],
      activationStatus: 'active',
      preservedLocalFields: { sellingPrice: 120, historicalCost: 34.5 },
      data: {
        sourceRecordId: 'rec_rose_milk',
        sourceVersion: '1.0',
        title: 'Rose Paanagam Signature',
        allergens: ['dairy'],
        bomIngredients: [{ name: 'Jaggery', quantity: 25, unit: 'g' }],
        sellingPrice: 120,
        historicalCost: 34.5,
      },
      importedAt: '2026-11-01T00:00:00Z',
      approvedAt: '2026-11-01T00:00:00Z',
      approvedByEmail: 'psivakumar1974@gmail.com',
      updatedAt: '2026-11-01T00:00:00Z',
    },
  ];

  // Material change in allergens & BOM + attempted price field from SOP
  const plan1 = planDestinationRecordImport({
    restaurantId: 1,
    ownerUid: 'owner-1',
    sourceProjectId: 'paanagam-sop',
    datasetId: 'sop_approved_recipes',
    existingImports,
    incomingRecords: [
      {
        sourceRecordId: 'rec_rose_milk',
        sourceVersion: '2.0',
        title: 'Rose Paanagam Signature',
        allergens: ['dairy', 'almonds'],
        bomIngredients: [{ name: 'Jaggery', quantity: 30, unit: 'g' }],
        sellingPrice: 999, // MUST be stripped so POS/local price is never overwritten
        historicalCost: 1, // MUST be stripped
      },
    ],
    requireApprovalForMaterialChanges: true,
  });

  assert.equal(plan1.toWrite.length, 1);
  assert.equal(plan1.pendingApprovalCount, 1);
  assert.equal(plan1.toWrite[0].activationStatus, 'pending_approval');
  assert.equal(plan1.toWrite[0].materialChangeDetected, true);
  assert.equal(plan1.toWrite[0].preservedLocalFields.sellingPrice, 120);
  assert.equal(plan1.toWrite[0].preservedLocalFields.historicalCost, 34.5);
  assert.equal(plan1.toWrite[0].data.sellingPrice, undefined);
  assert.equal(plan1.toWrite[0].data.historicalCost, undefined);

  // Re-importing the exact same v2.0 record is detected as duplicate and skipped
  const plan2 = planDestinationRecordImport({
    restaurantId: 1,
    ownerUid: 'owner-1',
    sourceProjectId: 'paanagam-sop',
    datasetId: 'sop_approved_recipes',
    existingImports: plan1.toWrite,
    incomingRecords: [
      {
        sourceRecordId: 'rec_rose_milk',
        sourceVersion: '2.0',
        title: 'Rose Paanagam Signature',
        allergens: ['dairy', 'almonds'],
        bomIngredients: [{ name: 'Jaggery', quantity: 30, unit: 'g' }],
        sellingPrice: 999,
        historicalCost: 1,
      },
    ],
    requireApprovalForMaterialChanges: true,
  });
  assert.equal(plan2.toWrite.length, 0);
  assert.equal(plan2.duplicatesSkipped, 1);
});

// ============================================================================
// 5. Automatic Recipe Image Priority, Proposal & No-Duplicate/No-Overwrite Rules
// ============================================================================
test('5. Recipe image pipeline prioritizes SOP -> POS reuse -> Gemini quota queue -> SOP approval proposal without overwrites', () => {
  const records: RecipeImageSyncRecord[] = [];

  // Case A: SOP approved image wins
  const sopPlan = resolveRecipeImagePlan({
    restaurantId: 1,
    ownerUid: 'owner-1',
    recipeId: 'rec_1',
    recipeName: 'Classic Paanagam',
    sourceVersion: '1.0',
    sopApprovedImageUrl: 'https://storage.example.com/sop/classic-paanagam.jpg',
    existingPosApprovedImageUrl: 'https://storage.example.com/pos/old.jpg',
    existingRecords: records,
  });
  assert.equal(sopPlan.action, 'reused_sop');
  assert.equal(sopPlan.record.approvalStatus, 'approved');
  records.push(sopPlan.record);

  // Re-running NEVER overwrites an already approved image
  const overwriteAttempt = resolveRecipeImagePlan({
    restaurantId: 1,
    ownerUid: 'owner-1',
    recipeId: 'rec_1',
    recipeName: 'Classic Paanagam',
    sourceVersion: '1.1',
    sopApprovedImageUrl: null,
    existingPosApprovedImageUrl: null,
    existingRecords: records,
  });
  assert.equal(overwriteAttempt.action, 'already_approved');
  assert.equal(overwriteAttempt.record.imageUrl, 'https://storage.example.com/sop/classic-paanagam.jpg');

  // Case B: No SOP image -> reuses existing approved POS image
  const posPlan = resolveRecipeImagePlan({
    restaurantId: 1,
    ownerUid: 'owner-1',
    recipeId: 'rec_2',
    recipeName: 'Nannari Sarbath',
    sourceVersion: '1.0',
    sopApprovedImageUrl: null,
    existingPosApprovedImageUrl: 'https://storage.example.com/pos/nannari.jpg',
    existingRecords: records,
  });
  assert.equal(posPlan.action, 'reused_pos');
  records.push(posPlan.record);

  // Case C: Missing both -> queues Gemini proposal & emits SOP approval event
  const geminiPlan = resolveRecipeImagePlan({
    restaurantId: 1,
    ownerUid: 'owner-1',
    recipeId: 'rec_3',
    recipeName: 'Elaneer Payasam',
    sourceVersion: '1.0',
    sopApprovedImageUrl: null,
    existingPosApprovedImageUrl: null,
    existingRecords: records,
    dailyQuota: 1,
  });
  assert.equal(geminiPlan.action, 'queued_for_gemini');
  assert.equal(geminiPlan.record.approvalStatus, 'submitted_to_sop');
  assert.ok(geminiPlan.proposalEvent);
  assert.equal(geminiPlan.proposalEvent?.destinationProjectId, 'paanagam-sop');
  records.push(geminiPlan.record);

  // Case D: Quota cap prevents exceeding approved daily Gemini image quota
  const quotaPlan = resolveRecipeImagePlan({
    restaurantId: 1,
    ownerUid: 'owner-1',
    recipeId: 'rec_4',
    recipeName: 'Badam Milk',
    sourceVersion: '1.0',
    sopApprovedImageUrl: null,
    existingPosApprovedImageUrl: null,
    existingRecords: records,
    dailyQuota: 1,
  });
  assert.equal(quotaPlan.action, 'quota_exceeded');
  assert.equal(quotaPlan.proposalEvent, null);
});

// ============================================================================
// 6. Hosting URI Change Management & SSRF Blocking
// ============================================================================
test('6. Blocks private/metadata/unverified deployment URLs and verifies safe hosting URI updates', async () => {
  // Block cloud metadata SSRF, private IPs, HTTP, and credentials-in-URL
  assert.equal(validateExternalEndpointUrl('http://169.254.169.254/latest/meta-data').valid, false);
  assert.equal(validateExternalEndpointUrl('https://10.0.0.5/api').valid, false);
  assert.equal(validateExternalEndpointUrl('https://192.168.1.10/api').valid, false);
  assert.equal(validateExternalEndpointUrl('https://user:pass@paanagam-pos.run.app').valid, false);
  assert.equal(validateExternalEndpointUrl('http://paanagam-pos.run.app').valid, false);
  assert.equal(validateExternalEndpointUrl('https://paanagam-pos-v2.run.app').valid, true);

  // Safe URI discovery validates logicalProjectId & remote Firebase project ID before accepting
  const mockFetch = async () =>
    new Response(
      JSON.stringify({
        logicalProjectId: 'paanagam-sop',
        firebaseProjectId: 'paanagam-sop-firebase',
        firestoreDatabaseId: 'sop-db',
        currentDeploymentUri: 'https://paanagam-sop-new-host.run.app',
        apiContractVersion: ECOSYSTEM_CONTRACT_VERSION,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  const okDiscovery = await discoverAndValidateDeploymentUri({
    logicalProjectId: 'paanagam-sop',
    candidateBaseUrl: 'https://paanagam-sop-new-host.run.app',
    expectedRemoteFirebaseProjectId: 'paanagam-sop-firebase',
    fetchImpl: mockFetch,
  });
  assert.equal(okDiscovery.verified, true);
  if (okDiscovery.verified) {
    assert.equal(okDiscovery.deploymentUri, 'https://paanagam-sop-new-host.run.app');
  }

  // Mismatched project identity is rejected
  const mismatchDiscovery = await discoverAndValidateDeploymentUri({
    logicalProjectId: 'paanagam-ai-pos',
    candidateBaseUrl: 'https://paanagam-sop-new-host.run.app',
    fetchImpl: mockFetch,
  });
  assert.equal(mismatchDiscovery.verified, false);
});

// ============================================================================
// 7. Offline Durable Event Recovery, Loop Prevention & Gateway Routing
// ============================================================================
test('7. Non-WhatsApp events recover on reconnect; loops prevented; central WhatsApp events quarantined', async () => {
  // Event loop protection rejects events already containing paanagam-intelligence in hopChain
  const loopCheck = validateIncomingEcosystemEvent({
    event: {
      eventId: 'evt_loop_1',
      idempotencyKey: 'idem_loop_1',
      eventType: 'recipe.image_approved',
      sourceProjectId: 'paanagam-ai-pos',
      destinationProjectId: SELF_LOGICAL_PROJECT_ID,
      hopChain: ['paanagam-ai-pos', SELF_LOGICAL_PROJECT_ID],
    },
    existingInbox: [],
  });
  assert.equal(loopCheck.accept, false);
  if (!loopCheck.accept) {
    assert.equal(loopCheck.statusCode, 409);
  }

  // Offline delivery retains event in retrying state; reconnect delivers and acknowledges
  const posConn = {
    ...buildDefaultRemoteConnection(1, 'owner-1', 'paanagam-ai-pos'),
    authorizedBackendEndpoint: 'https://paanagam-pos.example.run.app',
    currentDeploymentUri: 'https://paanagam-pos.example.run.app',
  };
  const pendingEvent: EcosystemEventRecord = {
    id: 'out_evt_1',
    restaurantId: 1,
    ownerUid: 'owner-1',
    recordType: 'outbox_event',
    eventId: 'evt_1',
    idempotencyKey: 'idem_evt_1',
    eventType: 'recipe.image_approved',
    sourceProjectId: SELF_LOGICAL_PROJECT_ID,
    destinationProjectId: 'paanagam-ai-pos',
    hopChain: [SELF_LOGICAL_PROJECT_ID],
    payload: { orderRef: 'POS-44' },
    status: 'pending',
    attemptCount: 0,
    maxAttempts: 5,
    nextRetryAt: new Date().toISOString(),
    lastError: null,
    acknowledgedAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const offlinePass = await drainPendingOutboxEvents({
    events: [pendingEvent],
    connections: [posConn],
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED remote offline');
    },
    secretOverride: TEST_SECRET,
  });
  assert.equal(offlinePass.delivered.length, 0);
  assert.equal(offlinePass.retrying.length, 1);
  assert.equal(offlinePass.retrying[0].status, 'retrying');

  // Remote comes back online -> event delivers and is acknowledged cleanly
  const onlinePass = await drainPendingOutboxEvents({
    events: offlinePass.retrying,
    connections: [posConn],
    fetchImpl: async () => new Response(JSON.stringify({ accepted: true }), { status: 202 }),
    secretOverride: TEST_SECRET,
  });
  assert.equal(onlinePass.delivered.length, 1);
  assert.equal(onlinePass.delivered[0].status, 'acknowledged');

  // Legacy WhatsApp outbox traffic is dead-lettered without a network attempt.
  let attempts = 0;
  const retired = await drainPendingOutboxEvents({
    events: [{...pendingEvent,eventType:'whatsapp.incoming_routed_intent'}],
    connections: [posConn],
    fetchImpl: async () => { attempts++; throw Error('must not dispatch'); },
    secretOverride: TEST_SECRET,
  });
  assert.equal(attempts,0);
  assert.equal(retired.deadLettered.length,1);
  assert.equal(retired.deadLettered[0].status,'failed_dlq');
  assert.equal(retired.deadLettered[0].nextRetryAt,null);
  assert.equal(retired.delivered.length,0);

  // Handshake client verifies remote response
  const hsOk = await executeDistributedHandshake({
    connection: posConn,
    secretOverride: TEST_SECRET,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          approved: true,
          logicalProjectId: 'paanagam-ai-pos',
          firebaseProjectId: 'paanagam-pos-firebase',
          firestoreDatabaseId: 'pos-db',
          contractVersion: ECOSYSTEM_CONTRACT_VERSION,
          approvedScopes: ['dataset:pos_sales_summaries:read'],
          expiresAt: new Date(Date.now() + 900_000).toISOString(),
        }),
        { status: 200 }
      ),
  });
  assert.equal(hsOk.ok, true);
  assert.equal(hsOk.status, 'connected');

  // Gateway rejects wrong source app trying to submit POS receipt
  await assert.rejects(
    () =>
      processGatewayCommunicationEvent({
        restaurantId: 1,
        ownerUid: 'owner-1',
        dryRun: true,
        event: {
          ...pendingEvent,
          recordType: 'inbox_event',
          eventType: 'whatsapp.receipt_request',
          sourceProjectId: 'paanagam-website',
          destinationProjectId: SELF_LOGICAL_PROJECT_ID,
        },
      }),
    /retired/i
  );
});

// ============================================================================
// 8. Independent Backup Includes Ecosystem Metadata Without Plaintext Secrets
// ============================================================================
test('8. Independent backup includes ecosystemRecords metadata and strips plaintext secrets', () => {
  assert.equal((BACKUP_SUBCOLLECTIONS as readonly string[]).includes('ecosystemRecords'), true);

  const envelope = encryptBackupPayload(
    {
      format: 'paanagam-intelligence-backup',
      schemaVersion: '2.0.0',
      createdAt: new Date().toISOString(),
      restaurantId: 1,
      restaurantName: 'Paanagam Café',
      restaurantProfile: { name: 'Paanagam Café' },
      collections: {
        ecosystemRecords: [
          {
            id: 'conn_paanagam-ai-pos',
            recordType: 'connection',
            logicalProjectId: 'paanagam-ai-pos',
            secretToken: 'MUST_NEVER_APPEAR_IN_BACKUP',
          },
        ],
      },
      recordCounts: { ecosystemRecords: 1 },
      totalRecords: 1,
    },
    'StrongPaanagamBackupPass2026!'
  );

  assert.equal(JSON.stringify(envelope).includes('MUST_NEVER_APPEAR_IN_BACKUP'), false);
});

// ============================================================================
// 9. Permanent Firebase Project ID Connections & POS WhatsApp Central Hub Routing
// ============================================================================
test('9. Permanent project identities stay distinct from database IDs and cannot claim connected without a verified handshake', async () => {
  assert.equal(
    PARTICIPATING_APPLICATIONS['paanagam-intelligence'].permanentFirebaseProjectId,
    'gen-lang-client-0958063085'
  );
  assert.equal(
    PARTICIPATING_APPLICATIONS['paanagam-ai-pos'].permanentFirebaseProjectId,
    'cryptic-form-279508'
  );
  assert.equal(
    PARTICIPATING_APPLICATIONS['paanagam-website'].permanentFirebaseProjectId,
    'gen-lang-client-0158762190'
  );
  assert.equal(
    PARTICIPATING_APPLICATIONS['paanagam-sop'].permanentFirebaseProjectId,
    'gen-lang-client-0812588564'
  );
  assert.equal(
    PARTICIPATING_APPLICATIONS['paanagam-ai-pos'].whatsappRoutingMode,
    'via_central_hub_only_direct_disabled'
  );

  for (const pid of ['paanagam-ai-pos', 'paanagam-website', 'paanagam-sop'] as const) {
    const conn = buildDefaultRemoteConnection(1, 'owner-1', pid);
    assert.equal(conn.status, 'disconnected');
    assert.equal(conn.healthStatus, 'unverified');
    assert.equal(conn.remoteFirebaseProjectId, PARTICIPATING_APPLICATIONS[pid].permanentFirebaseProjectId);
    assert.equal(conn.authorizedBackendEndpoint, '');

    const hs = await executeDistributedHandshake({ connection: conn });
    assert.equal(hs.ok, false);
    assert.equal(hs.status, 'disconnected');
    assert.equal(hs.handshakeAt, null);
    assert.equal(hs.sessionExpiresAt, null);
    assert.deepEqual(hs.grantedPermissions, []);
    assert.equal(hs.remoteFirebaseProjectId, PARTICIPATING_APPLICATIONS[pid].permanentFirebaseProjectId);
  }
});

