import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  GOOGLE_BUSINESS_SCOPES,
  GOOGLE_OAUTH_CALLBACK_PATH,
  VERIFIED_DEV_ORIGIN,
  VERIFIED_SHARED_ORIGIN,
  getPublicGoogleOAuthConfigStatus,
  isDevOrPreviewOrigin,
  isProductionStableOrigin,
  isRevisionSpecificCloudRunHost,
  resolveActiveOAuthOrigin,
  resolveStableProductionOrigin,
} from '../src/lib/google-oauth.ts';
import { GbpSyncManager } from '../src/services/gbp-sync-manager.ts';
import {
  NAMAKKAL_MARKET_META_CONFIG,
  PAANAGAM_WHATSAPP_CONFIG,
} from '../src/config/metaWhatsappConfig.ts';

const TARGET_GOOGLE_CLIENT_ID =
  '316335710412-5gok8aj36uca0g106smka2g7kiu9f9m9.apps.googleusercontent.com';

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

test('Google Client ID alignment, business.manage scope, and secret redaction', () => {
  assert.ok(GOOGLE_BUSINESS_SCOPES.includes('https://www.googleapis.com/auth/business.manage'));
  assert.equal(GOOGLE_OAUTH_CALLBACK_PATH, '/api/auth/google/callback');

  const envExample = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf8');
  assert.ok(envExample.includes(`GOOGLE_CLIENT_ID="${TARGET_GOOGLE_CLIENT_ID}"`));
  assert.ok(envExample.includes(`VITE_GOOGLE_CLIENT_ID="${TARGET_GOOGLE_CLIENT_ID}"`));

  const growthClientSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/lib/growthSuiteClient.ts'),
    'utf8'
  );
  assert.ok(growthClientSrc.includes(TARGET_GOOGLE_CLIENT_ID));
  assert.equal(growthClientSrc.includes('GOOGLE_CLIENT_SECRET'), false);

  withEnv(
    {
      GOOGLE_CLIENT_ID: TARGET_GOOGLE_CLIENT_ID,
      GOOGLE_CLIENT_SECRET: 'synthetic-test-google-client-secret-never-exposed',
      PRODUCTION_APP_URL: 'https://localboost-628429809448.asia-east1.run.app',
      APP_URL: undefined,
    },
    () => {
      const pub = getPublicGoogleOAuthConfigStatus();
      assert.equal(pub.configured, true);
      assert.equal(pub.clientId, TARGET_GOOGLE_CLIENT_ID);
      assert.equal(pub.isProductionStableOrigin, true);
      assert.equal(
        pub.stableProductionRedirectUri,
        'https://localboost-628429809448.asia-east1.run.app/api/auth/google/callback'
      );
      assert.equal(
        JSON.stringify(pub).includes('synthetic-test-google-client-secret-never-exposed'),
        false
      );
    }
  );
});

test('Production OAuth origin validation rejects revision-specific and dev/preview hosts', () => {
  assert.equal(
    isRevisionSpecificCloudRunHost('localboost---rev-00012-abc.asia-east1.run.app'),
    true
  );
  assert.equal(isRevisionSpecificCloudRunHost('localboost-628429809448.asia-east1.run.app'), false);
  assert.equal(isDevOrPreviewOrigin(VERIFIED_DEV_ORIGIN), true);
  assert.equal(isDevOrPreviewOrigin(VERIFIED_SHARED_ORIGIN), true);
  assert.equal(isProductionStableOrigin(VERIFIED_DEV_ORIGIN), false);
  assert.equal(
    isProductionStableOrigin('localboost---rev-00012-abc.asia-east1.run.app'),
    false
  );
  assert.equal(
    isProductionStableOrigin('https://localboost---rev-00012-abc.asia-east1.run.app'),
    false
  );
  assert.equal(
    isProductionStableOrigin('https://localboost-628429809448.asia-east1.run.app'),
    true
  );

  withEnv(
    {
      NODE_ENV: 'production',
      PRODUCTION_APP_URL: 'https://localboost-628429809448.asia-east1.run.app',
      APP_URL: VERIFIED_DEV_ORIGIN,
    },
    () => {
      assert.equal(
        resolveStableProductionOrigin(),
        'https://localboost-628429809448.asia-east1.run.app'
      );
      // Dev, preview, and revision-specific Cloud Run hostnames must normalize to stable production URL
      assert.equal(
        resolveActiveOAuthOrigin(VERIFIED_DEV_ORIGIN),
        'https://localboost-628429809448.asia-east1.run.app'
      );
      assert.equal(
        resolveActiveOAuthOrigin(VERIFIED_SHARED_ORIGIN),
        'https://localboost-628429809448.asia-east1.run.app'
      );
      assert.equal(
        resolveActiveOAuthOrigin('https://localboost---rev-00042-xyz.asia-east1.run.app'),
        'https://localboost-628429809448.asia-east1.run.app'
      );
    }
  );
});

test('GbpSyncManager exposes quota telemetry and persists multi-location selection without bypassing hourly guard', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gbp-prod-test-'));
  const stateFile = path.join(tmpDir, 'gbp-state.json');
  const nowMs = Date.parse('2026-12-09T09:00:00.000Z');

  const manager = new GbpSyncManager({
    stateFilePath: stateFile,
    nowFn: () => nowMs,
    sleepFn: async () => {},
  });

  manager.ensureProfileRecord({
    restaurantId: 1,
    ownerUid: 'owner_1',
    restaurantName: 'Paanagam',
    accountId: 'accounts/100',
    locationIndex: 0,
    lastSuccessfulSyncAt: new Date(nowMs - 5 * 60_000).toISOString(),
    cachedPerformance: {
      dataSource: 'google_performance_api',
      searchViewsTotal: 420,
      mapsViewsTotal: 180,
    },
  });

  const switched = manager.updateLocationSelection({
    restaurantId: 1,
    ownerUid: 'owner_1',
    restaurantName: 'Paanagam',
    locationIndex: 2,
    accountId: 'accounts/100',
    placeName: 'Paanagam — Anna Nagar',
  });
  assert.equal(switched.account_id, 'accounts/100');
  assert.equal(manager.store.getByRestaurantId(1)?.location_index, 2);
  assert.equal(manager.store.getByRestaurantId(1)?.cached_place_name, 'Paanagam — Anna Nagar');

  const telemetry = manager.getQuotaAndCacheTelemetry();
  assert.equal(telemetry.cachedProfilesCount, 1);
  assert.equal(telemetry.maxRetries, 3);
  assert.ok(telemetry.minSpacingMs >= 1000);
  assert.ok(telemetry.rateLimitCooldownMs >= 60 * 60 * 1000);

  // Switching location or checking quota must still respect Test 7 hourly-scheduler-only guard
  const manualDecision = manager.requestManualSync({
    restaurantId: 1,
    ownerUid: 'owner_1',
    restaurantName: 'Paanagam',
  });
  assert.equal(manualDecision.allowed, false);
  assert.equal(manualDecision.status, 429);
  assert.equal(manualDecision.code, 'HOURLY_SCHEDULER_ONLY');
});

test('Owner approval guard is enforced on GBP profile updates and client code holds zero secrets', () => {
  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert.ok(serverSrc.includes("/api/v1/restaurants/:restaurantId/google/select-location"));
  assert.ok(serverSrc.includes("/api/v1/restaurants/:restaurantId/google/profile/update"));
  assert.ok(serverSrc.includes("/api/v1/restaurants/:restaurantId/google/quota-status"));
  assert.ok(serverSrc.includes("OWNER_APPROVAL_REQUIRED"));
  assert.ok(serverSrc.includes("ownerApproved !== true"));

  const componentFiles = [
    'src/components/SmartGmbConnectionPanel.tsx',
    'src/components/modules/MasterConnectedServicesModule.tsx',
    'src/components/modules/VisibilityAndReputation.tsx',
  ];
  for (const rel of componentFiles) {
    const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    assert.equal(src.includes('GOOGLE_CLIENT_SECRET'), false, `${rel} must not reference GOOGLE_CLIENT_SECRET`);
  }
});

test('Preserves existing Namakkal Market Meta and Paanagam Messaging WhatsApp credentials untouched', () => {
  assert.equal(NAMAKKAL_MARKET_META_CONFIG.appId, '29188659877407279');
  assert.equal(NAMAKKAL_MARKET_META_CONFIG.configId, '1445505124333564');
  assert.equal(NAMAKKAL_MARKET_META_CONFIG.businessId, '5650861795028175');
  assert.equal(PAANAGAM_WHATSAPP_CONFIG.metaAppId, '2778182889262054');
  assert.equal(PAANAGAM_WHATSAPP_CONFIG.wabaId, '1153607770460877');
  assert.equal(PAANAGAM_WHATSAPP_CONFIG.phoneNumberId, '1538899789298059');
});
