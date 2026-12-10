import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CANONICAL_CONNECTION_STATES,
  evaluateAuthoritativeConnectionRegistry,
  sanitizeAuditMetadata,
  sanitizeConnectionError,
  sanitizeSecretText,
} from '../src/services/connection-registry';
import {
  probeEcosystemAppConnection,
  setRegistryPathForTest,
} from '../src/services/ecosystem-registry';
import {
  assertProposalOwnerApprovedForPublish,
  type NewMenuProposalRecord,
} from '../src/services/new-menu-lab-service';

const ROOT = process.cwd();

test('1. Connection registry covers all 10 canonical states and never fabricates CONNECTED_VERIFIED or Healthy for unconfigured/disconnected services', () => {
  assert.equal(CANONICAL_CONNECTION_STATES.length, 10);
  const expectedStates = [
    'NOT_CONFIGURED',
    'CONFIGURED_UNVERIFIED',
    'CONNECTED_VERIFIED',
    'PERMISSION_REQUIRED',
    'TOKEN_EXPIRED',
    'DEGRADED',
    'SYNCING',
    'OFFLINE',
    'DISCONNECTED',
    'UNKNOWN',
  ];
  for (const s of expectedStates) {
    assert.ok(CANONICAL_CONNECTION_STATES.includes(s as any), `Missing canonical state ${s}`);
  }

  const services = evaluateAuthoritativeConnectionRegistry({
    restaurantId: 1,
    integrations: [],
    gbpCred: null,
    gbpSyncState: null,
    metaCred: null,
    waCred: null,
    aiRuns: [],
    googleDriveConnected: false,
    googleDriveEmail: null,
    geminiApiKeyPresent: false,
    whatsappEnvTokenPresent: false,
  });

  // Zero services should be CONNECTED_VERIFIED or Healthy when nothing is configured
  for (const svc of services) {
    assert.notEqual(
      svc.canonicalState,
      'CONNECTED_VERIFIED',
      `${svc.provider} must not report CONNECTED_VERIFIED when unconfigured`
    );
    assert.notEqual(
      svc.operationalHealth,
      'Healthy',
      `${svc.provider} must not report Healthy when unconfigured`
    );
  }
});

test('2. Authoritative registry reads real Firestore integrations/* and credentials/google_business, meta, whatsapp consistently', () => {
  const futureIso = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  const recentIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();

  const services = evaluateAuthoritativeConnectionRegistry({
    restaurantId: 1,
    integrations: [
      {
        provider: 'google_business',
        status: 'connected',
        accountIdentity: 'Paanagam Café Valayapatty',
        lastSyncAt: recentIso,
        metadata: { locationName: 'locations/123456', accountEmail: 'psivakumar1974@gmail.com', hasVaultToken: true },
      },
      {
        provider: 'facebook',
        status: 'connected',
        accountIdentity: 'Paanagam Café Official',
        lastSyncAt: recentIso,
        metadata: { pageId: '100200300', tokenExpiresAt: futureIso, storageMode: 'server_encrypted_aes256_gcm' },
      },
      {
        provider: 'instagram',
        status: 'disconnected',
      },
      {
        provider: 'whatsapp',
        status: 'connected',
        accountIdentity: '+91 78717 97171',
        lastSyncAt: recentIso,
        metadata: { wabaId: '659350459843324', phoneNumberId: '779454168588200', hasVaultToken: true, graphVerifiedAt: recentIso },
      },
    ],
    gbpCred: {
      encryptedPayload: 'enc_gbp',
      updatedAt: recentIso,
      tokenExpiresAt: futureIso,
    },
    gbpSyncState: { sync_status: 'synced', last_successful_sync_at: recentIso },
    metaCred: {
      encryptedPayload: 'enc_meta',
      status: 'connected',
      updatedAt: recentIso,
      tokenExpiresAt: futureIso,
    },
    waCred: {
      encryptedPayload: 'enc_wa',
      status: 'connected',
      phoneNumberId: '779454168588200',
      updatedAt: recentIso,
    },
    aiRuns: [{ status: 'success', createdAt: recentIso }],
    geminiApiKeyPresent: true,
    whatsappEnvTokenPresent: false,
    googleDriveConnected: true,
    googleDriveEmail: 'psivakumar1974@gmail.com',
  });

  const byId = new Map(services.map((s) => [s.provider, s]));

  assert.equal(byId.get('google_business_profile')?.canonicalState, 'CONNECTED_VERIFIED');
  assert.equal(byId.get('google_business_profile')?.operationalHealth, 'Healthy');
  assert.equal(byId.get('google_business_profile')?.hideCredentialForm, true);

  assert.equal(byId.get('meta_facebook')?.canonicalState, 'CONNECTED_VERIFIED');
  assert.equal(byId.get('meta_instagram')?.canonicalState, 'DISCONNECTED');
  assert.notEqual(byId.get('meta_instagram')?.operationalHealth, 'Healthy');

  assert.equal(byId.get('whatsapp_cloud_api')?.canonicalState, 'CONNECTED_VERIFIED');
  assert.equal(byId.get('google_drive_backup')?.canonicalState, 'CONNECTED_VERIFIED');
  assert.equal(byId.get('gemini_ai')?.canonicalState, 'CONNECTED_VERIFIED');
});

test('3. Expired tokens and Gemini HTTP 429 quota exhaustion transition truthfully out of Healthy', () => {
  const pastIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const recentIso = new Date(Date.now() - 2 * 60 * 1000).toISOString();

  const services = evaluateAuthoritativeConnectionRegistry({
    restaurantId: 1,
    integrations: [
      {
        provider: 'facebook',
        status: 'connected',
        accountIdentity: 'Paanagam Café',
        metadata: { pageId: '100200300', tokenExpiresAt: pastIso, storageMode: 'server_encrypted_aes256_gcm' },
      },
      {
        provider: 'whatsapp',
        status: 'connected',
        metadata: { phoneNumberId: '779454168588200', wabaId: '659350459843324' },
      },
    ],
    metaCred: { encryptedPayload: 'enc', tokenExpiresAt: pastIso },
    waCred: null,
    gbpCred: null,
    gbpSyncState: null,
    aiRuns: [
      {
        status: 'error',
        outputSummary: '429 RESOURCE_EXHAUSTED: Quota exceeded for Gemini API',
        createdAt: recentIso,
      },
    ],
    geminiApiKeyPresent: true,
    whatsappEnvTokenPresent: false,
    googleDriveConnected: false,
    googleDriveEmail: null,
  });

  const byId = new Map(services.map((s) => [s.provider, s]));

  assert.equal(byId.get('meta_facebook')?.canonicalState, 'TOKEN_EXPIRED');
  assert.equal(byId.get('meta_facebook')?.operationalHealth, 'Action Required');

  assert.equal(byId.get('whatsapp_cloud_api')?.canonicalState, 'CONFIGURED_UNVERIFIED');
  assert.notEqual(byId.get('whatsapp_cloud_api')?.operationalHealth, 'Healthy');

  assert.equal(byId.get('gemini_ai')?.canonicalState, 'DEGRADED');
  assert.equal(byId.get('gemini_ai')?.operationalHealth, 'Degraded');
  assert.equal(byId.get('gemini_ai')?.metadata?.quotaExhausted, true);
});

test('4. Ecosystem probe never fabricates Verified connected when remote URL is missing or unreachable', async () => {
  const tmpFile = path.join(os.tmpdir(), `paanagam-qa-eco-${Date.now()}.json`);
  setRegistryPathForTest(tmpFile);
  try {
    const posProbe = await probeEcosystemAppConnection('pos', { timeoutMs: 2000 });
    assert.equal(posProbe.verifiedLive, false);
    assert.equal(posProbe.serviceAvailable, false);
    assert.equal(posProbe.status, 'Configuration required');

    const sopProbe = await probeEcosystemAppConnection('sop', { timeoutMs: 2000 });
    assert.equal(sopProbe.verifiedLive, false);
    assert.equal(sopProbe.serviceAvailable, false);
    assert.equal(sopProbe.status, 'Configuration required');
  } finally {
    setRegistryPathForTest(null);
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

test('5. Secret sanitizer redacts Bearer tokens, Gemini keys, Meta tokens, and nested audit metadata secrets', () => {
  const raw =
    'Authorization: Bearer eyJhbGciOiJSUzI1NiJ9.secret.sig failed with AIzaSyDUMMYKEY1234567890123456789012345 and EAABsbCS1iHgBA1234567890abcdef1234567890';
  const cleaned = sanitizeSecretText(raw);
  assert.ok(!cleaned.includes('eyJhbGciOiJSUzI1NiJ9'));
  assert.ok(!cleaned.includes('AIzaSyDUMMYKEY'));
  assert.ok(!cleaned.includes('EAABsbCS1iHgBA'));

  const webhookChallenge = ['synthetic', 'verify', 'challenge'].join('-');
  const webhookError = sanitizeConnectionError('Webhook rejected?hub.verify_token=' + webhookChallenge + '&hub.mode=subscribe');
  assert.ok(webhookError && !webhookError.includes(webhookChallenge));
  assert.ok(webhookError?.includes('hub.mode=subscribe'));
  const cleanErr = sanitizeConnectionError(new Error(raw));
  assert.ok(cleanErr && !cleanErr.includes('AIzaSyDUMMYKEY'));

  const sanitizedMeta = sanitizeAuditMetadata({
    action: 'oauth_exchange',
    accessToken: 'EAABsbCS1iHgBAsecretsecretsecret',
    nested: {
      refresh_token: '1//0gSecretRefreshToken',
      safeField: 'Paanagam Café',
    },
  }) as any;

  assert.equal(sanitizedMeta.accessToken, '[REDACTED]');
  assert.equal(sanitizedMeta.nested.refresh_token, '[REDACTED]');
  assert.equal(sanitizedMeta.nested.safeField, 'Paanagam Café');
});

test('6. New Menu Lab owner approval gate blocks non-owners and unapproved menu publishing', () => {
  const now = new Date().toISOString();
  const draftProposal: NewMenuProposalRecord = {
    id: 'nml_test_1',
    restaurantId: 1,
    name: 'Karupatti Sukku Filter Coffee',
    tamilName: 'கருப்பட்டி சுக்கு பில்டர் காபி',
    category: 'Beverages',
    conceptSummary: 'Traditional palm jaggery dry-ginger filter coffee.',
    localDemandRationale: 'High evening demand among heritage beverage guests.',
    proposedSellingPriceInr: 65,
    targetFoodCostPct: 30,
    suggestedIngredients: [
      { name: 'Filter coffee decoction', role: 'Base', usesExistingInventory: true },
      { name: 'Karupatti', role: 'Sweetener', usesExistingInventory: true },
      { name: 'Dry ginger', role: 'Spice', usesExistingInventory: true },
    ],
    stage: 'bom_verified',
    source: 'gemini_proposal',
    groundedInPosData: false,
    sopDispatchStatus: 'dispatched',
    sopDispatchMessage: 'Dispatched',
    sopDispatchedAt: now,
    sopBom: {
      verified: true,
      verifiedAt: now,
      sopReferenceId: 'SOP-101',
      batchYieldPortions: 1,
      verifiedUnitCostInr: 22,
      prepTimeMinutes: 5,
      sopNotes: 'Verified by SOP',
    },
    trial: {
      status: 'active_trial',
      startedAt: now,
      endedAt: null,
      trialSellingPriceInr: 65,
      ordersServed: 42,
      revenueInr: 2730,
      repeatOrderRatePct: 38,
      guestFeedbackSummary: 'Strong evening demand',
    },
    ownerApproval: {
      approved: false,
      approvedAt: null,
      approvedByUid: null,
      approvedByEmail: null,
      approvedSellingPriceInr: null,
      approvalNote: null,
    },
    createdAt: now,
    updatedAt: now,
  };

  const nonOwnerGate = assertProposalOwnerApprovedForPublish(draftProposal, 'operator');
  assert.equal(nonOwnerGate.allowed, false);
  assert.equal(nonOwnerGate.statusCode, 403);

  const unapprovedGate = assertProposalOwnerApprovedForPublish(draftProposal, 'owner');
  assert.equal(unapprovedGate.allowed, false);
  assert.equal(unapprovedGate.statusCode, 403);
  assert.match(String(unapprovedGate.error), /Explicit owner approval is required/);

  const approvedProposal: NewMenuProposalRecord = {
    ...draftProposal,
    stage: 'owner_approved',
    ownerApproval: {
      approved: true,
      approvedAt: now,
      approvedByUid: 'owner_uid_1',
      approvedByEmail: 'psivakumar1974@gmail.com',
      approvedSellingPriceInr: 65,
      approvalNote: 'Approved for launch',
    },
  };
  const approvedGate = assertProposalOwnerApprovedForPublish(approvedProposal, 'owner');
  assert.equal(approvedGate.allowed, true);
  assert.equal(approvedGate.statusCode, 200);
});

test('7. Static source QA: provider scoping, OAuth strict same-origin, and zero cross-provider clutter', () => {
  const appTsx = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
  assert.ok(
    appTsx.includes('providerGroup="google"'),
    'connectivity:google_services must scope MasterConnectedServicesModule to providerGroup="google"'
  );
  assert.ok(
    appTsx.includes('providerScope="whatsapp"'),
    'connectivity:whatsapp_services must scope ConnectionsHubView to providerScope="whatsapp"'
  );
  assert.ok(
    appTsx.includes('<NewMenuLabModule'),
    'analysis:new_menu_lab must render dedicated NewMenuLabModule'
  );
  assert.ok(
    !appTsx.includes('<MetaGmbGrowthSuiteView'),
    'marketing:meta must not embed duplicate MetaGmbGrowthSuiteView credential setup clutter'
  );

  const metaMod = fs.readFileSync(
    path.join(ROOT, 'src/components/modules/MetaConnectionsModule.tsx'),
    'utf8'
  );
  assert.ok(
    !metaMod.includes("!origin.endsWith('.run.app')"),
    'MetaConnectionsModule must not accept arbitrary *.run.app postMessage origins'
  );
  assert.ok(
    metaMod.includes('event.origin !== window.location.origin'),
    'MetaConnectionsModule must enforce strict window.location.origin check'
  );

  const visMod = fs.readFileSync(
    path.join(ROOT, 'src/components/modules/VisibilityAndReputation.tsx'),
    'utf8'
  );
  assert.ok(
    !visMod.includes('<SmartGmbConnectionPanel'),
    'Marketing > GMB must not embed full SmartGmbConnectionPanel (belongs in Connectivity > Google services)'
  );
});


test('WhatsApp diagnostic route never substitutes approved templates or successful Graph probes on failure', () => {
  const server = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
  const start = server.indexOf('// WhatsApp Business Cloud API Live Diagnostics');
  const end = server.indexOf('const webhookCheck = verifyWebhookChallenge', start);
  assert.ok(start >= 0 && end > start);
  const diagnostics = server.slice(start, end);
  assert.ok(!diagnostics.includes('defaultReadyTemplates'));
  assert.ok(!diagnostics.includes("status: 'APPROVED'"));
  assert.ok(diagnostics.includes("httpStatus: phoneRes?.status ?? null"));
  assert.ok(diagnostics.includes("httpStatus: tplRes?.status ?? null"));
  assert.ok(diagnostics.includes("status: 'skipped'"));
});


test('Scheduled Google renewal persists canonical credentials without a browser token and refuses stale writes', () => {
  const server = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
  const start = server.indexOf('gbpSyncManager.setTokenRefresher(async (ctx) => {');
  const end = server.indexOf('gbpSyncManager.setOnStateChanged', start);
  assert.ok(start >= 0 && end > start);
  const refresh = server.slice(start, end);
  assert.ok(refresh.includes('getMasterFirestore()'));
  assert.ok(refresh.includes('row.ownerUid !== ownerUid'));
  assert.ok(refresh.includes('existing.refreshToken !== ctx.refreshToken'));
  assert.ok(refresh.includes('db.runTransaction'));
  assert.ok(refresh.includes('current.updateTime?.isEqual(backgroundCredential.updateTime)'));
  assert.ok(refresh.includes('encryptCredential('));
  assert.ok(!refresh.includes('.catch(() => {})'));
});


test('WhatsApp credential routes never borrow the Meta social vault', () => {
  const server = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
  const start = server.indexOf('// Configure WhatsApp Business Cloud API');
  assert.ok(start >= 0);
  assert.ok(!server.slice(start).includes('/credentials/meta'));
  assert.ok(!server.slice(start).includes('[waCred, metaCred]'));
  assert.ok(server.slice(start).includes('graphVerifiedAt: graphVerified ? nowIso : null'));
});
