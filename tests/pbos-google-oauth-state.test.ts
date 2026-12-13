import test from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryPbosAdapter } from '../src/services/pbos-firestore-store.ts';
import { issuePbosGoogleOAuthState, consumePbosGoogleOAuthState, PBOS_GOOGLE_OAUTH_STATES } from '../src/services/pbos-google-oauth-state.ts';

test('Google state survives adapter recreation, stores no plaintext bearer and is consumed only once', async () => {
  const first = createInMemoryPbosAdapter();
  const second = createInMemoryPbosAdapter(first.backingStore);
  const binding = { restaurantId: 1, organisationId: 2, ownerUid: 'synthetic-owner', idToken: 'synthetic-bearer', clientId: 'synthetic-client', locationIndex: 0, loginHint: null };
  const pending = await issuePbosGoogleOAuthState(first, binding, 1000);
  const rows = await second.queryDocs(PBOS_GOOGLE_OAUTH_STATES);
  assert.equal(rows.length, 1);
  assert.notEqual(rows[0].id, pending.state);
  assert.equal(JSON.stringify(rows).includes(binding.idToken), false);
  assert.deepEqual(await consumePbosGoogleOAuthState(second, pending.state, 2000), pending);
  assert.equal(await consumePbosGoogleOAuthState(first, pending.state, 2001), null);
  assert.equal((await first.queryDocs(PBOS_GOOGLE_OAUTH_STATES)).length, 0);
  const expired = await issuePbosGoogleOAuthState(first, binding, 1000);
  assert.equal(await consumePbosGoogleOAuthState(second, expired.state, 601000), null);
  assert.equal((await first.queryDocs(PBOS_GOOGLE_OAUTH_STATES)).length, 0);
  assert.equal(await consumePbosGoogleOAuthState(second, 'invalid', 2000), null);
});
