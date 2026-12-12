import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateGmbConnectionStatus,
  getPublicGoogleOAuthConfigStatus,
  refreshGoogleAccessToken,
} from '../src/lib/google-oauth.ts';
import { decryptCredential, encryptCredential } from '../src/lib/crypto.ts';

const TEST_CLIENT = {
  clientId: '998877665544-smartgmbtest.apps.googleusercontent.com',
  clientSecret: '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lue',
};

function makeJsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('simultaneous refreshes share work only for the same grant and can retry after revocation', async () => {
  const grants: string[] = [];
  let fail = false;
  const fetchImpl: typeof fetch = async (_input, init) => {
    const grant = new URLSearchParams(String(init?.body)).get('refresh_token')!;
    grants.push(grant);
    return fail
      ? makeJsonResponse(400, { error: 'invalid_grant', error_description: 'private provider details' })
      : makeJsonResponse(200, { access_token: `access-for-${grant}`, refresh_token: `rotated-${grant}` });
  };
  const options = { fetchImpl, clientOverride: TEST_CLIENT };
  const [first, duplicate, other] = await Promise.all([
    refreshGoogleAccessToken('grant-a', options),
    refreshGoogleAccessToken('grant-a', options),
    refreshGoogleAccessToken('grant-b', options),
  ]);
  assert.deepEqual(grants, ['grant-a', 'grant-b']);
  assert.deepEqual(first, duplicate);
  assert.notEqual(first.accessToken, other.accessToken);
  assert.equal(first.refreshToken, 'rotated-grant-a');
  fail = true;
  await assert.rejects(refreshGoogleAccessToken('grant-a', options), {
    message: 'invalid_grant: Google OAuth token refresh failed.',
  });
  fail = false;
  await refreshGoogleAccessToken('grant-a', options);
  assert.deepEqual(grants, ['grant-a', 'grant-b', 'grant-a', 'grant-a']);
});


test('1 & 2. Valid GMB connection returns CONNECTED and remains detected on subsequent page refresh', async () => {
  const fetchMock: typeof fetch = async (input) => {
    const url = String(input);
    if (url.startsWith('https://oauth2.googleapis.com/tokeninfo')) {
      return makeJsonResponse(200, {
        email: 'psivakumar1974@gmail.com',
        scope: 'https://www.googleapis.com/auth/business.manage openid email',
        expires_in: '3400',
      });
    }
    if (url === 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts') {
      return makeJsonResponse(200, {
        accounts: [{ name: 'accounts/101202303', accountName: 'Paanagam' }],
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const session = {
    accessToken: 'ya29.valid_live_access_token',
    refreshToken: '1//0g_valid_refresh_token',
    email: 'psivakumar1974@gmail.com',
    scope: 'https://www.googleapis.com/auth/business.manage',
    oauthClientId: TEST_CLIENT.clientId,
    expiresAt: new Date(Date.now() + 45 * 60 * 1000).toISOString(),
  };

  // Initial check
  const first = await evaluateGmbConnectionStatus({
    clientOverride: TEST_CLIENT,
    storedSession: session,
    integrationStatus: 'connected',
    existingAccountName: 'accounts/101202303',
    existingLocationName: 'locations/987654321',
    existingLocationTitle: 'Paanagam (பானகம்)',
    fetchImpl: fetchMock,
  });

  assert.equal(first.state, 'CONNECTED');
  assert.equal(first.connected, true);
  assert.equal(first.message, 'Google Business Profile connected successfully.');
  assert.equal(first.checks.oauthValid, true);
  assert.equal(first.checks.accessTokenValid, true);
  assert.equal(first.checks.apiAccessible, true);
  assert.equal(first.checks.accountLocationVerified, true);
  assert.equal(first.accountName, 'accounts/101202303');
  assert.equal(first.locationTitle, 'Paanagam (பானகம்)');

  // Simulated page refresh -> re-runs backend check, remains CONNECTED
  const afterRefresh = await evaluateGmbConnectionStatus({
    clientOverride: TEST_CLIENT,
    storedSession: session,
    integrationStatus: 'connected',
    existingAccountName: 'accounts/101202303',
    existingLocationName: 'locations/987654321',
    existingLocationTitle: 'Paanagam (பானகம்)',
    fetchImpl: fetchMock,
  });

  assert.equal(afterRefresh.state, 'CONNECTED');
  assert.equal(afterRefresh.connected, true);
});

test('3. Expired access token with valid refresh token automatically reconnects to CONNECTED', async () => {
  let persistedToken: string | null = null;
  let refreshBodySent = '';

  const fetchMock: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url === 'https://oauth2.googleapis.com/token') {
      refreshBodySent = String(init?.body || '');
      return makeJsonResponse(200, {
        access_token: 'ya29.freshly_refreshed_access_token',
        expires_in: 3600,
        scope: 'https://www.googleapis.com/auth/business.manage openid email',
        token_type: 'Bearer',
      });
    }
    if (url === 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts') {
      const authHeader = (init?.headers as Record<string, string>)?.Authorization || '';
      assert.equal(authHeader, 'Bearer ya29.freshly_refreshed_access_token');
      return makeJsonResponse(200, {
        accounts: [{ name: 'accounts/101202303', accountName: 'Paanagam' }],
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const result = await evaluateGmbConnectionStatus({
    clientOverride: TEST_CLIENT,
    storedSession: {
      accessToken: 'ya29.expired_token',
      refreshToken: '1//0g_valid_refresh_token',
      email: 'psivakumar1974@gmail.com',
      scope: 'https://www.googleapis.com/auth/business.manage',
      oauthClientId: TEST_CLIENT.clientId,
      expiresAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(), // expired 10 mins ago
    },
    integrationStatus: 'connected',
    existingAccountName: 'accounts/101202303',
    existingLocationTitle: 'Paanagam',
    fetchImpl: fetchMock,
    onTokenRefreshed: async (refreshed) => {
      // Verify encrypted persistence round-trip
      const enc = encryptCredential({
        accessToken: refreshed.accessToken,
        refreshToken: refreshed.refreshToken,
        oauthClientId: refreshed.oauthClientId,
      });
      const dec = decryptCredential<{ accessToken: string }>(
        enc.encryptedPayload,
        enc.iv,
        enc.authTag
      );
      persistedToken = dec.accessToken;
    },
  });

  assert.equal(result.state, 'CONNECTED');
  assert.equal(result.connected, true);
  assert.equal(result.autoRefreshed, true);
  assert.equal(result.checks.tokenRefreshAttempted, true);
  assert.equal(result.checks.tokenRefreshSucceeded, true);
  assert.equal(persistedToken, 'ya29.freshly_refreshed_access_token');
  assert.ok(refreshBodySent.includes('grant_type=refresh_token'));
  assert.ok(refreshBodySent.includes(`client_id=${encodeURIComponent(TEST_CLIENT.clientId)}`));
});

test('4. Revoked credentials (invalid_grant) transition to NOT_CONNECTED so configuration screen appears', async () => {
  const fetchMock: typeof fetch = async (input) => {
    const url = String(input);
    if (url.startsWith('https://oauth2.googleapis.com/tokeninfo')) {
      return makeJsonResponse(400, {
        error: 'invalid_token',
        error_description: 'Invalid Value',
      });
    }
    if (url === 'https://oauth2.googleapis.com/token') {
      return makeJsonResponse(400, {
        error: 'invalid_grant',
        error_description: 'Token has been expired or revoked.',
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const result = await evaluateGmbConnectionStatus({
    clientOverride: TEST_CLIENT,
    storedSession: {
      accessToken: 'ya29.revoked_access_token',
      refreshToken: '1//0g_revoked_refresh_token',
      email: 'psivakumar1974@gmail.com',
      scope: 'https://www.googleapis.com/auth/business.manage',
      oauthClientId: TEST_CLIENT.clientId,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    },
    integrationStatus: 'connected',
    fetchImpl: fetchMock,
  });

  assert.equal(result.state, 'NOT_CONNECTED');
  assert.equal(result.connected, false);
  assert.equal(result.checks.tokenRefreshAttempted, true);
  assert.equal(result.checks.tokenRefreshSucceeded, false);
  assert.match(result.error || '', /invalid_grant/i);
});

test('5. Missing credentials or having only Client ID/Secret without OAuth session returns NOT_CONNECTED', async () => {
  const savedId = process.env.GOOGLE_CLIENT_ID;
  const savedSecret = process.env.GOOGLE_CLIENT_SECRET;
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;

  try {
    // 5a: Neither Client ID/Secret nor session exist
    const missingAll = await evaluateGmbConnectionStatus({
      clientOverride: null,
      storedSession: null,
      integrationStatus: null,
    });
    assert.equal(missingAll.state, 'NOT_CONNECTED');
    assert.equal(missingAll.connected, false);
    assert.equal(missingAll.checks.oauthConfigured, false);

    // 5b: Client ID & Client Secret exist, but NO OAuth session -> MUST NOT falsely report CONNECTED
    const onlyAppCreds = await evaluateGmbConnectionStatus({
      clientOverride: TEST_CLIENT,
      storedSession: null,
      integrationStatus: 'connected', // even if stale DB flag says connected!
    });
    assert.equal(onlyAppCreds.state, 'NOT_CONNECTED');
    assert.equal(onlyAppCreds.connected, false);
    assert.equal(onlyAppCreds.checks.oauthConfigured, true);
    assert.equal(onlyAppCreds.checks.oauthValid, false);
  } finally {
    if (savedId !== undefined) process.env.GOOGLE_CLIENT_ID = savedId;
    if (savedSecret !== undefined) process.env.GOOGLE_CLIENT_SECRET = savedSecret;
  }
});

test('6. Google Business Profile API failure returns API_ERROR (never falsely CONNECTED)', async () => {
  const fetchMock: typeof fetch = async (input) => {
    const url = String(input);
    if (url.startsWith('https://oauth2.googleapis.com/tokeninfo')) {
      return makeJsonResponse(200, {
        email: 'psivakumar1974@gmail.com',
        scope: 'https://www.googleapis.com/auth/business.manage',
        expires_in: '3000',
      });
    }
    if (url === 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts') {
      return makeJsonResponse(403, {
        error: {
          code: 403,
          message: 'My Business Account Management API has not been used in project 123456 or it is disabled.',
        },
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const result = await evaluateGmbConnectionStatus({
    clientOverride: TEST_CLIENT,
    storedSession: {
      accessToken: 'ya29.valid_token_but_api_disabled',
      refreshToken: '1//0g_refresh_token',
      email: 'psivakumar1974@gmail.com',
      scope: 'https://www.googleapis.com/auth/business.manage',
      oauthClientId: TEST_CLIENT.clientId,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    },
    integrationStatus: 'connected',
    fetchImpl: fetchMock,
  });

  assert.equal(result.state, 'API_ERROR');
  assert.equal(result.connected, false);
  assert.equal(result.canRetry, true);
  assert.equal(result.checks.apiAccessible, false);
  assert.match(result.error || '', /disabled/i);
});

test('7. Successful reconnection transitions from DISCONNECTED to CONNECTED and never exposes Client Secret', async () => {
  const before = await evaluateGmbConnectionStatus({
    clientOverride: TEST_CLIENT,
    storedSession: null,
    integrationStatus: 'disconnected',
  });
  assert.equal(before.state, 'DISCONNECTED');
  assert.equal(before.connected, false);

  const fetchMock: typeof fetch = async (input) => {
    const url = String(input);
    if (url.startsWith('https://oauth2.googleapis.com/tokeninfo')) {
      return makeJsonResponse(200, {
        email: 'psivakumar1974@gmail.com',
        scope: 'https://www.googleapis.com/auth/business.manage openid email',
        expires_in: '3590',
      });
    }
    if (url === 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts') {
      return makeJsonResponse(200, {
        accounts: [{ name: 'accounts/555666777', accountName: 'Paanagam' }],
      });
    }
    if (url.includes('/locations')) {
      return makeJsonResponse(200, {
        locations: [{ name: 'locations/111222333', title: 'Paanagam (பானகம்)' }],
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const after = await evaluateGmbConnectionStatus({
    clientOverride: TEST_CLIENT,
    storedSession: {
      accessToken: 'ya29.newly_connected_token',
      refreshToken: '1//0g_newly_connected_refresh',
      email: 'psivakumar1974@gmail.com',
      scope: 'https://www.googleapis.com/auth/business.manage',
      oauthClientId: TEST_CLIENT.clientId,
      expiresAt: new Date(Date.now() + 59 * 60 * 1000).toISOString(),
    },
    integrationStatus: 'connected',
    fetchImpl: fetchMock,
  });

  assert.equal(after.state, 'CONNECTED');
  assert.equal(after.connected, true);
  assert.equal(after.accountName, 'accounts/555666777');
  assert.equal(after.locationName, 'locations/111222333');
  assert.equal(after.locationTitle, 'Paanagam (பானகம்)');

  // Security check: public config NEVER contains Client Secret
  const publicCfg = getPublicGoogleOAuthConfigStatus(null, TEST_CLIENT);
  const serialized = JSON.stringify(publicCfg);
  assert.equal(serialized.includes(TEST_CLIENT.clientSecret), false);
  assert.equal(publicCfg.hasClientSecret, true);
  assert.equal(publicCfg.clientId, TEST_CLIENT.clientId);
});

test('8. Normal DISCONNECTED state emits error=null and stale disconnected flag never overrides a valid vaulted token', async () => {
  const disconnectedNoToken = await evaluateGmbConnectionStatus({
    clientOverride: TEST_CLIENT,
    storedSession: null,
    integrationStatus: 'disconnected',
  });
  assert.equal(disconnectedNoToken.state, 'DISCONNECTED');
  assert.equal(disconnectedNoToken.connected, false);
  assert.equal(disconnectedNoToken.error, null);

  const fetchMock: typeof fetch = async (input) => {
    const url = String(input);
    if (url.startsWith('https://oauth2.googleapis.com/tokeninfo')) {
      return makeJsonResponse(200, {
        email: 'psivakumar1974@gmail.com',
        scope: 'https://www.googleapis.com/auth/business.manage openid email',
        expires_in: '3500',
      });
    }
    if (url === 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts') {
      return makeJsonResponse(200, {
        accounts: [{ name: 'accounts/777888999', accountName: 'Paanagam' }],
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const selfHealed = await evaluateGmbConnectionStatus({
    clientOverride: TEST_CLIENT,
    storedSession: {
      accessToken: 'ya29.valid_vaulted_token',
      refreshToken: '1//0g_valid_refresh',
      email: 'psivakumar1974@gmail.com',
      scope: 'https://www.googleapis.com/auth/business.manage',
      oauthClientId: TEST_CLIENT.clientId,
      expiresAt: new Date(Date.now() + 45 * 60 * 1000).toISOString(),
    },
    integrationStatus: 'disconnected', // stale DB status should never hide a verified live session
    existingAccountName: 'accounts/777888999',
    existingLocationName: 'locations/111222333',
    existingLocationTitle: 'Paanagam (பானகம்)',
    fetchImpl: fetchMock,
  });

  assert.equal(selfHealed.state, 'CONNECTED');
  assert.equal(selfHealed.connected, true);
  assert.equal(selfHealed.error, null);
});

test('8. Stale integrationStatus="disconnected" with a valid stored OAuth session recovers to CONNECTED (never false Disconnected)', async () => {
  const fetchMock: typeof fetch = async (input) => {
    const url = String(input);
    if (url.startsWith('https://oauth2.googleapis.com/tokeninfo')) {
      return makeJsonResponse(200, {
        email: 'psivakumar1974@gmail.com',
        scope: 'https://www.googleapis.com/auth/business.manage openid email',
        expires_in: '3200',
      });
    }
    if (url === 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts') {
      return makeJsonResponse(200, {
        accounts: [{ name: 'accounts/101202303', accountName: 'Paanagam' }],
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const res = await evaluateGmbConnectionStatus({
    clientOverride: TEST_CLIENT,
    storedSession: {
      accessToken: 'ya29.valid_session_despite_stale_flag',
      refreshToken: '1//0g_valid_refresh_token',
      email: 'psivakumar1974@gmail.com',
      scope: 'https://www.googleapis.com/auth/business.manage',
      oauthClientId: TEST_CLIENT.clientId,
      expiresAt: new Date(Date.now() + 40 * 60 * 1000).toISOString(),
    },
    integrationStatus: 'disconnected',
    existingAccountName: 'accounts/101202303',
    existingLocationTitle: 'Paanagam',
    fetchImpl: fetchMock,
  });

  assert.equal(res.state, 'CONNECTED');
  assert.equal(res.connected, true);
  assert.equal(res.error, null);
});

test('9. Proactive token refresh triggers within 10 minutes before expiry and retains refreshToken when Google omits it', async () => {
  let savedRefreshToken: string | null = null;
  const fetchMock: typeof fetch = async (input) => {
    const url = String(input);
    if (url === 'https://oauth2.googleapis.com/token') {
      // Google refresh_token grant typically omits refresh_token in response
      return makeJsonResponse(200, {
        access_token: 'ya29.proactively_refreshed_token',
        expires_in: 3600,
        scope: 'https://www.googleapis.com/auth/business.manage',
        token_type: 'Bearer',
      });
    }
    if (url === 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts') {
      return makeJsonResponse(200, {
        accounts: [{ name: 'accounts/101202303', accountName: 'Paanagam' }],
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const res = await evaluateGmbConnectionStatus({
    clientOverride: TEST_CLIENT,
    storedSession: {
      accessToken: 'ya29.expiring_soon_token',
      refreshToken: '1//0g_permanent_offline_refresh_token',
      email: 'psivakumar1974@gmail.com',
      scope: 'https://www.googleapis.com/auth/business.manage',
      oauthClientId: TEST_CLIENT.clientId,
      expiresAt: new Date(Date.now() + 7 * 60 * 1000).toISOString(), // 7 min left (< 10 min proactive buffer)
    },
    integrationStatus: 'connected',
    existingAccountName: 'accounts/101202303',
    fetchImpl: fetchMock,
    onTokenRefreshed: async (refreshed) => {
      savedRefreshToken = refreshed.refreshToken;
    },
  });

  assert.equal(res.state, 'CONNECTED');
  assert.equal(res.autoRefreshed, true);
  assert.equal(savedRefreshToken, '1//0g_permanent_offline_refresh_token');
});

test('10. GbpSyncManager preserves workspace OAuth Client ID via clientConfigResolver and proactively keeps token alive across ticks', async () => {
  const { GbpSyncManager } = await import('../src/services/gbp-sync-manager.ts');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');

  const tmpFile = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'localboost-keepalive-')),
    'state.json'
  );
  const savedEnvClientId = process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_ID; // Workspace Client ID only (not in process.env)

  try {
    let nowMs = Date.parse('2026-11-20T10:00:00.000Z');
    let refreshCount = 0;
    let syncCount = 0;

    const manager = new GbpSyncManager({
      stateFilePath: tmpFile,
      nowFn: () => nowMs,
      sleepFn: async () => {},
      clientConfigResolver: async () => TEST_CLIENT,
      tokenRefresher: async (ctx) => {
        refreshCount += 1;
        assert.equal(ctx.refreshToken, '1//0g_persistent_refresh_token');
        return {
          accessToken: `ya29.keepalive_token_${refreshCount}`,
          refreshToken: null, // Simulate Google omitting refresh_token
          expiresAt: new Date(nowMs + 3600_000),
          scope: 'https://www.googleapis.com/auth/business.manage',
          oauthClientId: TEST_CLIENT.clientId,
        };
      },
      executor: async (ctx) => {
        syncCount += 1;
        assert.equal(ctx.oauthClientId, TEST_CLIENT.clientId);
        return {
          success: true,
          performanceSynced: true,
          accountId: 'accounts/101202303',
        };
      },
    });

    const auth = await manager.onOAuthAuthorized({
      restaurantId: 909,
      ownerUid: 'owner_909',
      restaurantName: 'Paanagam',
      googleAccessToken: 'ya29.initial_token',
      googleRefreshToken: '1//0g_persistent_refresh_token',
      googleEmail: 'psivakumar1974@gmail.com',
      oauthClientId: TEST_CLIENT.clientId,
      grantedScope: 'https://www.googleapis.com/auth/business.manage',
      expiresAt: new Date(nowMs + 3600_000),
      locationIndex: 0,
    });

    assert.equal(auth.ranLiveSync, true);
    assert.equal(auth.syncState.token_expired, false);
    assert.equal(syncCount, 1);

    // Advance 50 minutes (10 minutes before expiry -> inside 15-min proactive keep-alive window)
    nowMs += 50 * 60_000;
    const tick1 = await manager.runScheduledTick();
    assert.equal(refreshCount, 1, 'Must proactively refresh token before expiry');
    assert.equal(tick1.pausedExpiredToken, 0);
    assert.equal(manager.store.getByRestaurantId(909)?.token_expired, false);

    // Advance another 50 minutes -> second proactive refresh proves refreshToken was retained!
    nowMs += 50 * 60_000;
    const tick2 = await manager.runScheduledTick();
    assert.equal(refreshCount, 2, 'Must retain refreshToken and keep refreshing indefinitely');
    assert.equal(tick2.pausedExpiredToken, 0);
    assert.equal(manager.store.getByRestaurantId(909)?.token_expired, false);
    assert.equal(syncCount, 2, 'Hourly sync must keep running seamlessly');
  } finally {
    if (savedEnvClientId !== undefined) process.env.GOOGLE_CLIENT_ID = savedEnvClientId;
  }
});
