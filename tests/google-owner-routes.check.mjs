import test from 'node:test';
import assert from 'node:assert/strict';
import { createGoogleOwnerAuthHandlers, parseCookieHeader } from '../supabase-runtime/google-owner-routes.mjs';

test('parseCookieHeader extracts challenge cookie safely', () => {
  const parsed = parseCookieHeader('foo=bar; pbos_google_challenge=abc%3D123');
  assert.equal(parsed.pbos_google_challenge, 'abc=123');
});

test('handleChallenge sets HttpOnly cookie and omits raw cookie from JSON body', async () => {
  let setCookie = '';
  let statusCode = 0;
  let body = null;
  const handlers = createGoogleOwnerAuthHandlers({
    expectedAudience: 'client-123',
    issueChallenge: async () => ({
      challengeId: 'chg-1',
      nonceHash: 'hash-1',
      expiresAt: '2026-12-22T12:00:00Z',
      challengeCookie: 'secret-cookie-val',
    }),
    verifyAndBindOwner: async () => ({ ownerUid: 'owner-1', aal: 'aal1', dormantMfaMode: true }),
    isProduction: true,
  });

  await handlers.handleChallenge(
    { headers: { 'user-agent': 'test' } },
    {
      setHeader(k, v) {
        if (k === 'Set-Cookie') setCookie = v;
      },
      status(code) {
        statusCode = code;
        return this;
      },
      json(payload) {
        body = payload;
      },
    }
  );

  assert.equal(statusCode, 200);
  assert.ok(setCookie.includes('HttpOnly'));
  assert.ok(setCookie.includes('Secure'));
  assert.equal(body.challengeId, 'chg-1');
  assert.equal(body.challengeCookie, undefined);
});

test('handleVerify rejects missing challenge cookie with 401', async () => {
  let statusCode = 0;
  let body = null;
  const handlers = createGoogleOwnerAuthHandlers({
    expectedAudience: 'client-123',
    issueChallenge: async () => ({}),
    verifyAndBindOwner: async () => ({}),
  });

  await handlers.handleVerify(
    { headers: {}, body: { idToken: 'tok' } },
    {
      status(code) {
        statusCode = code;
        return this;
      },
      json(payload) {
        body = payload;
      },
    }
  );

  assert.equal(statusCode, 401);
  assert.match(body.error, /Missing challenge cookie/);
});
