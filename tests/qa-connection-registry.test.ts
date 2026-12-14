import test from 'node:test';
import { probeWhatsAppCloudAccountAndTemplates } from '../src/services/whatsapp-cloud-webhook.ts';
import crypto from 'node:crypto';
import { probePosExportHandshake } from '../src/services/pos-export-handshake.ts';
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
        accountIdentity: '+91 94887 13616',
        lastSyncAt: recentIso,
        metadata: { wabaId: '1153607770460877', phoneNumberId: '1538899789298059', hasVaultToken: true },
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
      phoneNumberId: '1538899789298059',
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

test('AI registry never promotes a configured key or another provider run to verified Gemini', () => {
  const services = evaluateAuthoritativeConnectionRegistry({
    restaurantId: 1, geminiApiKeyPresent: true, airouterApiKeyPresent: true,
    aiRuns: [{ provider: 'airouter', status: 'success', createdAt: new Date().toISOString() }],
  });
  for (const provider of ['gemini_ai', 'airouter']) {
    const row = services.find(s => s.provider === provider);
    assert.equal(row?.canonicalState, 'CONFIGURED_UNVERIFIED');
    assert.equal(row?.lastVerifiedAt, null);
    assert.equal(row?.lastSyncedAt, null);
  }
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
        metadata: { phoneNumberId: '1538899789298059', wabaId: '1153607770460877' },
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
  const googleStart = appTsx.indexOf("case 'settings:google_services':");
  const whatsappStart = appTsx.indexOf("case 'settings:whatsapp_setup':");
  assert.ok(googleStart >= 0, 'Google configuration must have a dedicated settings route');
  assert.ok(whatsappStart >= 0, 'PBOS WhatsApp must have a dedicated settings route');
  const googleRoute = appTsx.slice(googleStart, appTsx.indexOf("case '", googleStart + 6));
  const whatsappRoute = appTsx.slice(whatsappStart, appTsx.indexOf("case '", whatsappStart + 6));
  assert.ok(googleRoute.includes('<GrowthPropertySettings'), 'Google route must render property settings');
  assert.ok(googleRoute.includes('<SmartGmbConnectionPanel'), 'Google route must render GBP connection');
  assert.ok(!/<(?:ConnectionsHubView|MetaConnectionsView|MasterConnectedServicesModule)\b/.test(googleRoute), 'Google route must not render unrelated provider configuration');
  assert.ok(whatsappRoute.includes('<ConnectionsHubView') && whatsappRoute.includes('providerScope="whatsapp"'), 'PBOS WhatsApp route must scope the connection hub to WhatsApp only');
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
    metaMod.includes('callback.origin !== window.location.origin') &&
    metaMod.includes('origin: callback.origin') &&
    metaMod.includes('event.origin !== pending.origin') &&
    metaMod.includes('event.source !== pending.popup') &&
    metaMod.includes('data.state !== pending.state'),
    'Meta OAuth must bind callback to same origin, exact popup and pending state'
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

test('8. Connection registry aligns with server.ts Meta OAuth field names (facebookPageId, instagramBusinessId, instagramHandle, storageMode) and prefers connected rows', () => {
  const recentIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const futureIso = new Date(Date.now() + 45 * 24 * 60 * 60 * 1000).toISOString();

  const services = evaluateAuthoritativeConnectionRegistry({
    restaurantId: 1,
    integrations: [
      { id: 1, provider: 'facebook', status: 'disconnected', metadata: {} },
      { id: 2, provider: 'instagram', status: 'disconnected', metadata: {} },
      {
        id: 10,
        provider: 'facebook',
        status: 'connected',
        accountIdentity: 'Paanagam (Page 1461618607026081)',
        lastSyncAt: recentIso,
        metadata: {
          metaId: '29188659877407279',
          metaAppId: '29188659877407279',
          facebookPageId: '1461618607026081',
          facebookPageName: 'Paanagam',
          storageMode: 'server_encrypted_aes256_gcm',
        },
      },
      {
        id: 11,
        provider: 'instagram',
        status: 'connected',
        accountIdentity: '@paanagam.cafe (IG 17841447844527005)',
        lastSyncAt: recentIso,
        metadata: {
          metaId: '29188659877407279',
          metaAppId: '29188659877407279',
          instagramBusinessId: '17841447844527005',
          instagramHandle: '@paanagam.cafe',
          storageMode: 'server_encrypted_aes256_gcm',
        },
      },
    ],
    metaCred: {
      encryptedPayload: 'enc_payload',
      iv: 'iv',
      authTag: 'tag',
      expiresAt: futureIso,
      updatedAt: recentIso,
    },
    whatsappEnvTokenPresent: false,
    metaEnvTokenPresent: false,
  });

  const fb = services.find((s) => s.provider === 'meta_facebook')!;
  const ig = services.find((s) => s.provider === 'meta_instagram')!;

  assert.equal(fb.canonicalState, 'CONNECTED_VERIFIED');
  assert.equal(fb.operationalHealth, 'Healthy');
  assert.equal(fb.accountId, '1461618607026081');
  assert.equal(fb.accountName, 'Paanagam');

  assert.equal(ig.canonicalState, 'CONNECTED_VERIFIED');
  assert.equal(ig.operationalHealth, 'Healthy');
  assert.equal(ig.accountId, '17841447844527005');
  assert.equal(ig.accountName, '@paanagam.cafe');
});



test('Connection diagnostics redact webhook verification query values', () => {
  const value = 'synthetic-verification-value';
  for (const key of ['hub.verify_token', 'webhookVerifyToken', 'verify_token']) {
    const cleaned = sanitizeSecretText(`${key}=${value}&status=ok`);
    assert.ok(!cleaned.includes(value));
    assert.ok(cleaned.includes('status=ok'));
  }
});


test('POS handshake requires approved HTTPS origin, signed tenant identity, and truthful response', async () => {
  const origin = 'https://pos.example.test';
  const secret = 'synthetic-handshake-secret-for-test';
  const identity = {status:'ok',service:'paanagam-ai-pos',orgId:'paanagam-cafe',outletId:'valayapatty-namakkal',currency:'INR',timezone:'Asia/Kolkata',monetaryUnit:'integer_paise'};
  let calls = 0;
  const fetchImpl: typeof fetch = async (url, init) => {
    calls++;
    assert.equal(String(url), origin + '/api/v1/intelligence-export/handshake');
    assert.equal(init?.method, 'GET');
    assert.equal(init?.redirect, 'error');
    const headers = new Headers(init?.headers);
    const bodyHash = crypto.createHash('sha256').update('').digest('hex');
    const canonical = [headers.get('x-timestamp'), headers.get('x-nonce'), headers.get('x-key-id'), headers.get('x-tenant-scope'), 'GET', '/api/v1/intelligence-export/handshake', bodyHash].join('.');
    assert.equal(headers.get('x-signature'), crypto.createHmac('sha256', secret).update(canonical).digest('hex'));
    assert.equal(headers.get('x-tenant-scope'), 'paanagam-cafe:valayapatty-namakkal');
    return Response.json(identity);
  };
  const params = {registeredUrl:origin,trustedUrl:origin,secret,fetchImpl};
  assert.equal((await probePosExportHandshake({...params,registeredUrl:'https://other.example.test'})).status,'Configuration required');
  assert.equal((await probePosExportHandshake({...params,secret:''})).status,'Configuration required');
  assert.equal(calls,0);
  assert.equal((await probePosExportHandshake(params)).status,'Verified connected');
  assert.equal(calls,1);
  assert.equal((await probePosExportHandshake({...params,fetchImpl:async()=>Response.json({status:'ok'})})).errorCode,'POS_IDENTITY_MISMATCH');
  assert.equal((await probePosExportHandshake({...params,fetchImpl:async()=>new Response('',{status:401})})).status,'Permission required');
  assert.equal((await probePosExportHandshake({...params,fetchImpl:async()=>new Response('',{status:503})})).status,'Error');
});

test('Scheduled Google renewal preserves current tenant, vault, client and snapshot guards', () => {
  const source = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
  const start = source.indexOf('gbpSyncManager.setTokenRefresher(async (ctx) => {');
  const end = source.indexOf('gbpSyncManager.setOnStateChanged', start);
  assert.ok(start >= 0 && end > start);
  const renewal = source.slice(start, end);
  for (const required of [
    "collection('credentials').doc('google_business')",
    "collection('credentials').doc('google_oauth_client_config')",
    'row.ownerUid !== ownerUid', 'Number(row.restaurantId) !== restaurantId',
    'stored.oauthClientId !== cfg.clientId', 'stored.refreshToken !== ctx.refreshToken',
    'refreshed.refreshToken || stored.refreshToken',
    'https://www.googleapis.com/auth/business.manage',
    'db.runTransaction', 'current.updateTime?.isEqual(snapshot.updateTime!)',
    'currentConfig.updateTime?.isEqual(configSnapshot.updateTime!)',
    'currentTenant.data()?.ownerUid !== ownerUid',
    'tx.update(credentialRef', 'encryptCredential(',
  ]) assert.ok(renewal.includes(required), required);
  assert.ok(!renewal.includes('.catch(() => {})'));
});

test('WhatsApp diagnostic route cannot claim approval, connectivity or external webhook delivery without evidence', () => {
  const source = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
  const start = source.indexOf('// Paanagam Messaging WhatsApp Business Cloud API Live Diagnostics');
  const end = source.indexOf('// Owner-Approved WhatsApp Cloud API Live Test Send', start);
  assert.ok(start >= 0 && end > start);
  const diagnostics = source.slice(start, end);
  assert.ok(diagnostics.includes('/credentials/whatsapp'));
  assert.ok(!diagnostics.replace(/^\s*\/\/.*$/gm, '').includes('/credentials/meta'));
  assert.ok(diagnostics.includes("String(phoneJson?.id || '') === phoneNumberId"));
  assert.ok(diagnostics.includes("status: String(t?.status || 'UNKNOWN')"));
  assert.ok(!diagnostics.includes("status: String(t.status || 'APPROVED')"));
  assert.ok(!diagnostics.includes("waInt?.status || 'pending_token'"));
  assert.ok(diagnostics.includes('external callback delivery remains unverified'));
  assert.ok(diagnostics.includes('httpStatus: phoneRes?.status ?? null'));
  assert.ok(diagnostics.includes('httpStatus: tplRes?.status ?? null'));
});

test('WhatsApp account probe requires exact phone identity and explicit template approval', async () => {
  const phoneNumberId = '12345678901';
  const wabaId = '12345678902';
  const params = { phoneNumberId, wabaId, apiVersion: 'v21.0', accessToken: 'synthetic-fixture', env: {} };
  let calls = 0;
  const wrong = await probeWhatsAppCloudAccountAndTemplates({
    ...params, fetchImpl: async () => { calls++; return Response.json({ id: '12345678903' }); },
  });
  assert.equal(wrong.cloudApiConnected, false);
  assert.deepEqual(wrong.approvedTemplates, []);
  assert.equal(calls, 1);
  const valid = await probeWhatsAppCloudAccountAndTemplates({
    ...params, fetchImpl: async url => String(url).includes('/message_templates')
      ? Response.json({ data: [{ name: 'approved_fixture', status: 'APPROVED' }, { name: 'unknown_fixture' }, { name: 'pending_fixture', status: 'PENDING' }] })
      : Response.json({ id: phoneNumberId }),
  });
  assert.equal(valid.cloudApiConnected, true);
  assert.deepEqual(valid.approvedTemplates.map(t => t.name), ['approved_fixture']);
});
