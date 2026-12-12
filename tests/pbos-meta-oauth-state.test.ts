import test from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryPbosAdapter, InMemoryPbosBackingStore } from '../src/services/pbos-firestore-store.ts';
import { issuePbosMetaOAuthState, consumePbosMetaOAuthState, resolveTrustedMetaRedirect } from '../src/services/pbos-meta-oauth-state.ts';
const binding = { uid: 'owner-test', organisationId: 5, restaurantId: 8, appId: '123456789', redirectUri: 'https://pbos.example.test/auth/meta/callback' };
test('OAuth state is random, tenant-bound, expiring and single-use across adapter instances', async () => {
  const backing = new InMemoryPbosBackingStore();
  const a = createInMemoryPbosAdapter(backing);
  const b = createInMemoryPbosAdapter(backing);
  const state = await issuePbosMetaOAuthState(a, binding, 1000);
  assert.match(state, /^[a-f0-9]{64}$/);
  assert.notEqual(state, await issuePbosMetaOAuthState(a, binding, 1000));
  for (const mismatch of [{uid:'other'},{organisationId:6},{restaurantId:9},{appId:'987654321'},{redirectUri:'https://other.example.test/auth/meta/callback'}]) {
    assert.equal(await consumePbosMetaOAuthState(b, state, {...binding,...mismatch}, 2000), false);
  }
  assert.equal(await consumePbosMetaOAuthState(b, undefined, binding, 2000), false);
  const results = await Promise.all([consumePbosMetaOAuthState(a,state,binding,2000),consumePbosMetaOAuthState(b,state,binding,2000)]);
  assert.equal(results.filter(Boolean).length,1);
  assert.equal(await consumePbosMetaOAuthState(b,state,binding,3000),false);
  const expired = await issuePbosMetaOAuthState(a,binding,1000);
  assert.equal(await consumePbosMetaOAuthState(b,expired,binding,601000),false);
});
test('Meta callback accepts configured stable HTTPS only in production', () => {
  assert.equal(resolveTrustedMetaRedirect({ NODE_ENV:'production', PRODUCTION_APP_URL:'https://pbos.example.test' }),binding.redirectUri);
  for (const url of ['http://pbos.example.test/auth/meta/callback','https://ais-dev-test.example.test/auth/meta/callback','https://pbos.example.test/other','https://pbos.example.test/auth/meta/callback?redirect=other','https://user@pbos.example.test/auth/meta/callback']) {
    assert.throws(() => resolveTrustedMetaRedirect({NODE_ENV:'production', META_REDIRECT_URI:url}));
  }
  assert.throws(() => resolveTrustedMetaRedirect({NODE_ENV:'production'}));
});
