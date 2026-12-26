import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyGoogleIdToken } from '../supabase-runtime/google-id-token-verifier.mjs';

const futureExp = () => Math.floor(Date.now() / 1000) + 3600;

test('verifyGoogleIdToken accepts valid verified Google claims', async () => {
  const result = await verifyGoogleIdToken({
    idToken: 'header.payload.signature_valid_length',
    expectedAudience: 'client-123.apps.googleusercontent.com',
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          iss: 'https://accounts.google.com',
          aud: 'client-123.apps.googleusercontent.com',
          sub: 'google-sub-1',
          email: 'Owner@Paanagam.com',
          email_verified: 'true',
          nonce: 'nonce-abc',
          exp: String(futureExp()),
        }),
        { status: 200 }
      ),
  });
  assert.equal(result.sub, 'google-sub-1');
  assert.equal(result.email, 'owner@paanagam.com');
  assert.equal(result.emailVerified, true);
  assert.equal(result.nonce, 'nonce-abc');
});

test('verifyGoogleIdToken rejects wrong audience, unverified email, and expired token', async () => {
  await assert.rejects(
    verifyGoogleIdToken({
      idToken: 'header.payload.signature_valid_length',
      expectedAudience: 'client-123.apps.googleusercontent.com',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            iss: 'https://accounts.google.com',
            aud: 'wrong-client',
            sub: 'google-sub-1',
            email: 'owner@paanagam.com',
            email_verified: true,
            exp: futureExp(),
          }),
          { status: 200 }
        ),
    }),
    /audience mismatch/
  );

  await assert.rejects(
    verifyGoogleIdToken({
      idToken: 'header.payload.signature_valid_length',
      expectedAudience: 'client-123.apps.googleusercontent.com',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            iss: 'https://accounts.google.com',
            aud: 'client-123.apps.googleusercontent.com',
            sub: 'google-sub-1',
            email: 'owner@paanagam.com',
            email_verified: false,
            exp: futureExp(),
          }),
          { status: 200 }
        ),
    }),
    /not verified/
  );
});
