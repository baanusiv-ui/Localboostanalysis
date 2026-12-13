import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const server = readFileSync('server.ts', 'utf8');
function section(start: string, end: string) {
  const a = server.indexOf(start);
  const b = server.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'Expected server section is missing');
  return server.slice(a, b);
}

test('scheduled GBP renewal checks canonical encrypted grant and prevents stale writes', () => {
  const renewal = section('gbpSyncManager.setTokenRefresher(async (ctx) => {', 'gbpSyncManager.setOnStateChanged');
  for (const evidence of [
    "getMasterFirestore()",
    "doc('google_business')",
    "row.ownerUid !== ownerUid",
    "stored.refreshToken !== ctx.refreshToken",
    "stored.oauthClientId !== cfg.clientId",
    "db.runTransaction",
    "current.updateTime?.isEqual(snapshot.updateTime!)",
    "currentConfig.updateTime?.isEqual(configSnapshot.updateTime!)",
    "currentTenant.data()?.ownerUid !== ownerUid",
    "encryptCredential(",
    "tx.update(credentialRef",
  ]) assert.ok(renewal.includes(evidence), evidence);
  assert.ok(!renewal.includes('.catch(() => {})'));
});

test('PBOS WhatsApp diagnostics retain actual Graph outcomes and never substitute approved templates', () => {
  const diagnostics = section("app.get('/api/v1/restaurants/:restaurantId/whatsapp/diagnostics'", 'const webhookCheck = verifyWebhookChallenge');
  for (const evidence of ['httpStatus: phoneRes?.status ?? null', 'httpStatus: tplRes?.status ?? null', '/credentials/whatsapp'])
    assert.ok(diagnostics.includes(evidence), evidence);
  for (const forbidden of ['defaultReadyTemplates', "status: 'APPROVED'", '/credentials/meta', '[waCred, metaCred]'])
    assert.ok(!diagnostics.includes(forbidden), forbidden);
});

test('PBOS WhatsApp configuration does not borrow Meta social credentials', () => {
  const configure = section("'/api/v1/restaurants/:restaurantId/whatsapp/configure'", '// Paanagam Messaging WhatsApp Business Cloud API Live Diagnostics');
  assert.ok(configure.includes('/credentials/whatsapp'));
  assert.ok(!configure.includes('/credentials/meta'));
  assert.ok(!configure.includes('[waCred, metaCred]'));
});
