import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { selectTenantMetaGrant } from '../src/services/tenant-meta-analytics.ts';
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
