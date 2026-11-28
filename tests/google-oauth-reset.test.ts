import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGoogleAuthorizationUrl,
  consumeGoogleOAuthState,
  createGoogleOAuthState,
  exchangeGoogleAuthorizationCode,
  FIREBASE_APPLET_OAUTH_CLIENT_ID,
  getConfiguredGoogleOAuthOrigins,
  getGoogleOAuthBackendConfig,
  getPublicGoogleOAuthConfigStatus,
  isCredentialMismatchedWithActiveClient,
  normalizeStrictOrigin,
  refreshGoogleAccessToken,
  resolveActiveOAuthOrigin,
  VERIFIED_DEV_ORIGIN,
  VERIFIED_SHARED_ORIGIN,
} from '../src/lib/google-oauth.ts';

function withEnv(vars: Record<string, string | undefined>, fn: () => Promise<void> | void) {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(vars)) {
    prev[key] = process.env[key];
    if (vars[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = vars[key];
    }
  }
  const restore = () => {
    for (const key of Object.keys(prev)) {
      if (prev[key] === undefined) delete process.env[key];
      else process.env[key] = prev[key];
    }
  };
  try {
    const res = fn();
    if (res && typeof (res as Promise<void>).then === 'function') {
      return (res as Promise<void>).finally(restore);
    }
    restore();
  } catch (err) {
    restore();
    throw err;
  }
}

test('rejects unreplaced template placeholders and empty backend credentials', () => {
  withEnv(
    {
      GOOGLE_CLIENT_ID: '[ENTER_NEW_GOOGLE_CLIENT_ID]',
      GOOGLE_CLIENT_SECRET: '[ENTER_NEW_GOOGLE_CLIENT_SECRET]',
      APP_URL: 'https://example.run.app',
    },
    () => {
      const cfg = getGoogleOAuthBackendConfig();
      assert.equal(cfg.configured, false);
      assert.equal(cfg.hasClientId, false);
      assert.equal(cfg.hasClientSecret, false);
      assert.equal(cfg.redirectUri, 'https://example.run.app/api/auth/google/callback');
    }
  );
});

test('public OAuth status masks Client ID and never exposes Client Secret', () => {
  withEnv(
    {
      GOOGLE_CLIENT_ID: '999999999999-newclienthash.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: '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k',
      APP_URL: 'https://example.run.app/',
    },
    () => {
      const pub = getPublicGoogleOAuthConfigStatus();
      assert.equal(pub.configured, true);
      assert.equal(pub.hasClientId, true);
      assert.equal(pub.hasClientSecret, true);
      assert.equal(pub.redirectUri, 'https://example.run.app/api/auth/google/callback');
      const serialized = JSON.stringify(pub);
      assert.equal(serialized.includes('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k'), false);
    }
  );
});

test('builds Google authorization URL with new Client ID, offline access, business.manage scope, and login_hint', () => {
  withEnv(
    {
      GOOGLE_CLIENT_ID: '999999999999-newclienthash.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'GOCSPX-test-secret',
      APP_URL: 'https://example.run.app',
    },
    () => {
      const st = createGoogleOAuthState({
        restaurantId: 101,
        ownerUid: 'uid-1',
        organisationId: 1,
        idToken: 'tok-1',
        locationIndex: 0,
        loginHint: 'psivakumar1974@gmail.com',
      });
      const built = buildGoogleAuthorizationUrl({
        state: st.state,
        loginHint: 'psivakumar1974@gmail.com',
      });
      const parsed = new URL(built.url);
      assert.equal(parsed.origin, 'https://accounts.google.com');
      assert.equal(parsed.searchParams.get('client_id'), '999999999999-newclienthash.apps.googleusercontent.com');
      assert.equal(parsed.searchParams.get('redirect_uri'), 'https://example.run.app/api/auth/google/callback');
      assert.equal(parsed.searchParams.get('response_type'), 'code');
      assert.equal(parsed.searchParams.get('access_type'), 'offline');
      assert.equal(parsed.searchParams.get('prompt'), 'consent');
      assert.equal(parsed.searchParams.get('login_hint'), 'psivakumar1974@gmail.com');
      assert.ok(parsed.searchParams.get('scope')?.includes('https://www.googleapis.com/auth/business.manage'));

      // Single-use CSRF state validation
      const consumed = consumeGoogleOAuthState(st.state);
      assert.ok(consumed);
      assert.equal(consumed.restaurantId, 101);
      assert.equal(consumeGoogleOAuthState(st.state), null);
    }
  );
});

test('exchanges authorization code and refreshes token using new GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET', async () => {
  await withEnv(
    {
      GOOGLE_CLIENT_ID: '999999999999-newclienthash.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'GOCSPX-test-secret-only-server',
      APP_URL: 'https://example.run.app',
    },
    async () => {
      const capturedCalls: Array<{ url: string; body: URLSearchParams }> = [];
      const mockFetch = (async (input: any, init?: any) => {
        capturedCalls.push({
          url: String(input),
          body: new URLSearchParams(String(init?.body || '')),
        });
        const grantType = new URLSearchParams(String(init?.body || '')).get('grant_type');
        if (grantType === 'authorization_code') {
          return new Response(
            JSON.stringify({
              access_token: 'ya29.new-access-token',
              refresh_token: '1//new-refresh-token',
              expires_in: 3600,
              scope: 'https://www.googleapis.com/auth/business.manage openid email profile',
              token_type: 'Bearer',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            access_token: 'ya29.refreshed-access-token',
            expires_in: 3600,
            scope: 'https://www.googleapis.com/auth/business.manage',
            token_type: 'Bearer',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const exchanged = await exchangeGoogleAuthorizationCode('auth-code-123', {
        fetchImpl: mockFetch,
      });
      assert.equal(exchanged.accessToken, 'ya29.new-access-token');
      assert.equal(exchanged.refreshToken, '1//new-refresh-token');
      assert.equal(capturedCalls[0].body.get('client_id'), '999999999999-newclienthash.apps.googleusercontent.com');
      assert.equal(capturedCalls[0].body.get('client_secret'), 'GOCSPX-test-secret-only-server');
      assert.equal(capturedCalls[0].body.get('grant_type'), 'authorization_code');

      const refreshed = await refreshGoogleAccessToken(exchanged.refreshToken!, {
        fetchImpl: mockFetch,
      });
      assert.equal(refreshed.accessToken, 'ya29.refreshed-access-token');
      assert.equal(refreshed.refreshToken, '1//new-refresh-token');
      assert.equal(capturedCalls[1].body.get('client_id'), '999999999999-newclienthash.apps.googleusercontent.com');
      assert.equal(capturedCalls[1].body.get('client_secret'), 'GOCSPX-test-secret-only-server');
      assert.equal(capturedCalls[1].body.get('grant_type'), 'refresh_token');
    }
  );
});

test('flags stale credentials minted by old OAuth Client IDs as mismatched', () => {
  withEnv(
    {
      GOOGLE_CLIENT_ID: '999999999999-newclienthash.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'GOCSPX-test-secret',
    },
    () => {
      assert.equal(isCredentialMismatchedWithActiveClient('old-client-id.apps.googleusercontent.com'), true);
      assert.equal(isCredentialMismatchedWithActiveClient(''), true);
      assert.equal(
        isCredentialMismatchedWithActiveClient('999999999999-newclienthash.apps.googleusercontent.com'),
        false
      );
    }
  );
});

test('enforces strict Authorised JavaScript origins and redirect URI parity without wildcards or localhost', () => {
  assert.equal(normalizeStrictOrigin('https://*.example.com'), null);
  assert.equal(normalizeStrictOrigin('http://localhost:3000'), null);
  assert.equal(normalizeStrictOrigin('https://app.example.com/api/auth/google/callback'), 'https://app.example.com');

  withEnv(
    {
      GOOGLE_CLIENT_ID: '999999999999-newclienthash.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'GOCSPX-test-secret',
      APP_URL: VERIFIED_DEV_ORIGIN,
      PRODUCTION_APP_URL: 'https://portal.paanagam.com/ignored-path',
      ALLOWED_OAUTH_ORIGINS: 'https://*.wildcard.invalid,http://localhost:3000',
    },
    () => {
      const origins = getConfiguredGoogleOAuthOrigins();
      assert.deepEqual(origins, [
        'https://portal.paanagam.com',
        VERIFIED_SHARED_ORIGIN,
        VERIFIED_DEV_ORIGIN,
      ]);

      // Untrusted origin falls back safely to APP_URL
      assert.equal(resolveActiveOAuthOrigin('https://evil.attacker.com'), VERIFIED_DEV_ORIGIN);
      // Allowlisted Shared URL is preserved exactly
      assert.equal(resolveActiveOAuthOrigin(VERIFIED_SHARED_ORIGIN), VERIFIED_SHARED_ORIGIN);

      const st = createGoogleOAuthState({
        restaurantId: 202,
        ownerUid: 'uid-2',
        organisationId: 1,
        idToken: 'tok-2',
        locationIndex: 0,
        originCandidate: VERIFIED_SHARED_ORIGIN,
      });
      assert.equal(st.origin, VERIFIED_SHARED_ORIGIN);
      assert.equal(st.redirectUri, `${VERIFIED_SHARED_ORIGIN}/api/auth/google/callback`);

      const authUrl = buildGoogleAuthorizationUrl({
        state: st.state,
        redirectUriOverride: st.redirectUri,
      });
      assert.equal(
        new URL(authUrl.url).searchParams.get('redirect_uri'),
        `${VERIFIED_SHARED_ORIGIN}/api/auth/google/callback`
      );
    }
  );
});

test('accepts published Cloud Run origins and Firebase Google Popup OAuth Client ID', () => {
  withEnv(
    {
      GOOGLE_CLIENT_ID: '999999999999-newclienthash.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'GOCSPX-test-secret',
      APP_URL: VERIFIED_DEV_ORIGIN,
    },
    () => {
      const publishedCloudRunOrigin = 'https://localboost-prod-12345.asia-south1.run.app';
      assert.equal(resolveActiveOAuthOrigin(publishedCloudRunOrigin), publishedCloudRunOrigin);

      const origins = getConfiguredGoogleOAuthOrigins(publishedCloudRunOrigin);
      assert.equal(origins[0], publishedCloudRunOrigin);

      const pubCfg = getPublicGoogleOAuthConfigStatus(publishedCloudRunOrigin);
      assert.equal(pubCfg.redirectUri, `${publishedCloudRunOrigin}/api/auth/google/callback`);
      assert.equal(pubCfg.authorizedRedirectUris[0], `${publishedCloudRunOrigin}/api/auth/google/callback`);

      assert.equal(isCredentialMismatchedWithActiveClient(FIREBASE_APPLET_OAUTH_CLIENT_ID), false);
    }
  );
});

