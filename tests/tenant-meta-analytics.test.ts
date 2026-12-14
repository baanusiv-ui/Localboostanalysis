import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { selectTenantMetaGrant, resolveTenantMetaAnalyticsGrants, type TenantMetaGrant } from '../src/services/tenant-meta-analytics.ts';
import { fetchMetaInsights, resolveDateWindow } from '../src/services/data-intelligence-connectors.ts';

test('Meta analytics rejects foreign, expired and WhatsApp vault rows before decryption', () => {
  let calls = 0;
  const row = { provider: 'meta', restaurantId: 123, ownerUid: 'fixture-owner', encryptedPayload: 'fixture', iv: 'fixture', authTag: 'fixture', expiresAt: '2027-01-01T00:00:00Z' };
  const params = { provider: 'meta' as const, restaurantId: 123, ownerUid: 'fixture-owner', now: Date.parse('2026-12-14T00:00:00Z'),
    decrypt: () => { calls++; return { accessToken: 'fixture-social-credential', pageId: '12345' }; } };
  for (const invalid of [{ ...row, provider: 'whatsapp' }, { ...row, restaurantId: 124 }, { ...row, ownerUid: 'other' }, { ...row, expiresAt: '2020-01-01' }, { ...row, expiresAt: 'invalid' }]) {
    assert.equal(selectTenantMetaGrant({ ...params, row: invalid }), null);
  }
  assert.equal(calls, 0);
  assert.equal(selectTenantMetaGrant({ ...params, row, decrypt: () => ({ accessToken: 'fixture-wa-credential', phoneNumberId: '12345' }) }), null);
  assert.equal(selectTenantMetaGrant({ ...params, row })?.pageId, '12345');
  assert.equal(calls, 1);
});

test('Meta analytics route no longer mirrors credentials or reads process-global connection state', () => {
  const route = fs.readFileSync('src/routes/data-intelligence.ts', 'utf8');
  for (const forbidden of ["safeDecryptVault(restaurantId, 'whatsapp'", 'whatsappVault', 'syncPersistentMetaConnectionToFirestore(', 'getCachedPersistentMetaState(', 'startMetaPersistentHealthMonitor(']) {
    assert.ok(!route.includes(forbidden), forbidden);
  }
});

test('Explicit missing platform grant does not borrow the other platform token', async () => {
  const urls: string[] = [];
  const result = await fetchMetaInsights({
    credentials: { accessToken: null, facebookAccessToken: null, instagramAccessToken: 'fixture-ig', facebookPageId: '12345', facebookPageName: 'FB', instagramBusinessId: '67890', instagramHandle: 'IG' },
    dateWindow: resolveDateWindow({ preset: '7d' }),
    fetchImpl: async url => { urls.push(String(url)); return Response.json({ error: { message: 'fixture denial' } }, { status: 403 }); },
  });
  assert.ok(urls.length > 0);
  assert.ok(urls.every(url => url.includes('/67890') && url.includes('fixture-ig')));
  assert.equal(result.facebook.connected, false);
  assert.equal(result.connected, false);
});

const grant = (provider: TenantMetaGrant['provider'], pageId: string | null, instagramId: string | null): TenantMetaGrant => ({
  provider, token: 'fixture-' + provider, pageId, instagramId, pageName: pageId ? 'Page ' + pageId : null,
  instagramHandle: instagramId ? 'IG ' + instagramId : null,
});

test('Meta relink ignores previous platform-specific Page and Instagram grants', () => {
  const current = grant('meta', '22222', '44444');
  const result = resolveTenantMetaAnalyticsGrants(current, grant('facebook','11111',null), grant('instagram','11111','33333'));
  assert.equal(result.facebookPageId, '22222');
  assert.equal(result.instagramBusinessId, '44444');
  assert.equal(result.facebookAccessToken, current.token);
  assert.equal(result.instagramAccessToken, current.token);
  assert.equal(result.facebookPageName, current.pageName);
});

test('Meta analytics allows matching platform grant but never an old linked account', () => {
  const current = grant('meta','22222','44444');
  const fb = grant('facebook','22222',null);
  const ig = grant('instagram','22222','44444');
  assert.equal(resolveTenantMetaAnalyticsGrants(current,fb,ig).facebookAccessToken, fb.token);
  assert.equal(resolveTenantMetaAnalyticsGrants(current,fb,ig).instagramAccessToken, ig.token);
  assert.equal(resolveTenantMetaAnalyticsGrants(current,fb,{...ig,pageId:'11111'}).instagramAccessToken,current.token);
  const removed = resolveTenantMetaAnalyticsGrants({...current,instagramId:null},fb,ig);
  assert.equal(removed.instagramBusinessId,null);
  assert.equal(removed.instagramAccessToken,null);
  const disconnected = resolveTenantMetaAnalyticsGrants(null,fb,ig);
  assert.equal(disconnected.facebookPageId,null);
  assert.equal(disconnected.facebookAccessToken,null);
  assert.equal(disconnected.instagramBusinessId,null);
  assert.equal(disconnected.instagramAccessToken,null);
});

test('Canonical pageId and explicit null override older aliases', () => {
  const row = { provider:'meta',restaurantId:123,ownerUid:'fixture-owner',encryptedPayload:'fixture',iv:'fixture',authTag:'fixture' };
  const params = {row,provider:'meta' as const,restaurantId:123,ownerUid:'fixture-owner'};
  const dec = {accessToken:'fixture-meta',facebookPageId:'11111',facebookPageName:'Old page',pageId:'22222',pageName:'New page'};
  assert.equal(selectTenantMetaGrant({...params,decrypt:()=>dec})?.pageId,'22222');
  assert.equal(selectTenantMetaGrant({...params,decrypt:()=>dec})?.pageName,'New page');
  assert.equal(selectTenantMetaGrant({...params,decrypt:()=>({...dec,pageId:null})})?.pageId,null);
});

test('Meta relink writer discards old Page token and organic insights use same resolver', () => {
  const server = fs.readFileSync('server.ts','utf8');
  const start = server.indexOf("'/api/v1/restaurants/:restaurantId/meta/pages/select'");
  const end = server.indexOf('// Fetch live Meta Graph API reach',start);
  assert.ok(start >= 0 && end > start);
  const relink = server.slice(start,end);
  assert.ok(relink.includes('pageAccessToken: selectedPageToken'));
  assert.ok(relink.includes('facebookPageId: String(selectedPage.id)'));
  assert.ok(!relink.includes('process.env.META_ACCESS_TOKEN'));
  assert.ok(!relink.includes('accessToken: accessToken || vaultedPageToken'));
  const organic = fs.readFileSync('src/routes/social-intelligence.ts','utf8').split("'/restaurants/:restaurantId/social-intel/account-insights'")[1];
  assert.ok(organic.includes('loadTenantMetaAnalyticsCredentials'));
  assert.ok(!organic.includes('choose(fb.pageAccessToken'));
});
