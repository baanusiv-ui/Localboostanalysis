import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PRODUCTION_SUPABASE_URL,
  PRODUCTION_AUTH_ISSUER,
  resolveSupabaseConfig,
  isValidPublishableKey,
} from '../supabase-runtime/env-config.mjs';
import { createPbosGoogleOptionalAuthorization } from '../supabase-runtime/google-owner-authorization.mjs';
import { validateDatabaseTarget } from '../supabase-runtime/server.mjs';

test('production defaults remain unchanged when PBOS_STAGING_MODE is not 1', () => {
  const cfg = resolveSupabaseConfig({});
  assert.equal(cfg.mode, 'production');
  assert.equal(cfg.supabaseUrl, PRODUCTION_SUPABASE_URL);
  assert.equal(cfg.authIssuer, PRODUCTION_AUTH_ISSUER);
});

test('staging mode accepts explicit isolated Auth and DB endpoints', () => {
  const local = resolveSupabaseConfig({
    PBOS_STAGING_MODE: '1',
    PBOS_STAGING_SUPABASE_URL: 'http://127.0.0.1:54321',
    PBOS_STAGING_DATABASE_URL: 'postgresql://staging_admin:pw@127.0.0.1:5433/pbos_staging',
  });
  assert.equal(local.mode, 'staging');
  assert.equal(local.supabaseUrl, 'http://127.0.0.1:54321');
  assert.equal(local.authIssuer, 'http://127.0.0.1:54321/auth/v1');

  const remote = resolveSupabaseConfig({
    PBOS_STAGING_MODE: '1',
    PBOS_STAGING_SUPABASE_URL: 'https://staging-auth.example.com/',
    PBOS_STAGING_DATABASE_URL: 'postgresql://staging_user:pw@staging-db.example.com:5432/pbos_staging',
  });
  assert.equal(remote.supabaseUrl, 'https://staging-auth.example.com');
  assert.equal(remote.authIssuer, 'https://staging-auth.example.com/auth/v1');
});

test('staging mode fails closed on missing config, prod URLs, prod DB hosts and mixed config', () => {
  // Missing staging Auth URL
  assert.throws(() =>
    resolveSupabaseConfig({
      PBOS_STAGING_MODE: '1',
      PBOS_STAGING_DATABASE_URL: 'postgresql://staging_admin:pw@127.0.0.1:5433/pbos_staging',
    })
  );
  // Missing staging DB URL
  assert.throws(() =>
    resolveSupabaseConfig({
      PBOS_STAGING_MODE: '1',
      PBOS_STAGING_SUPABASE_URL: 'http://127.0.0.1:54321',
    })
  );
  // Production Supabase Auth URL rejected in staging
  assert.throws(() =>
    resolveSupabaseConfig({
      PBOS_STAGING_MODE: '1',
      PBOS_STAGING_SUPABASE_URL: PRODUCTION_SUPABASE_URL,
      PBOS_STAGING_DATABASE_URL: 'postgresql://staging_admin:pw@127.0.0.1:5433/pbos_staging',
    })
  );
  // Production DB host rejected in staging
  assert.throws(() =>
    resolveSupabaseConfig({
      PBOS_STAGING_MODE: '1',
      PBOS_STAGING_SUPABASE_URL: 'http://127.0.0.1:54321',
      PBOS_STAGING_DATABASE_URL: 'postgresql://paanagam_pbos_runtime:pw@db.dmazzhiyljwxwthkzsuv.supabase.co:5432/postgres',
    })
  );
  // Mixed config rejected
  assert.throws(() =>
    resolveSupabaseConfig({
      PBOS_STAGING_MODE: '1',
      PBOS_STAGING_SUPABASE_URL: 'http://127.0.0.1:54321',
      PBOS_STAGING_DATABASE_URL: 'postgresql://staging_admin:pw@127.0.0.1:5433/pbos_staging',
      PBOS_SUPABASE_DATABASE_URL: 'postgresql://paanagam_pbos_runtime:pw@db.dmazzhiyljwxwthkzsuv.supabase.co:5432/postgres',
    })
  );
  // Non-loopback plain HTTP rejected
  assert.throws(() =>
    resolveSupabaseConfig({
      PBOS_STAGING_MODE: '1',
      PBOS_STAGING_SUPABASE_URL: 'http://staging-auth.example.com',
      PBOS_STAGING_DATABASE_URL: 'postgresql://staging_admin:pw@127.0.0.1:5433/pbos_staging',
    })
  );
});

test('local staging JWT key allowed only in staging mode; production validation unchanged', () => {
  const prodKey = ['sb', 'publishable', 'testfixture'].join('_');
  const localJwtLike = ['syntheticHeader', 'syntheticPayload', 'syntheticSig'].join('.');
  assert.equal(isValidPublishableKey(prodKey, 'production'), true);
  assert.equal(isValidPublishableKey(prodKey, 'staging'), true);
  assert.equal(isValidPublishableKey(localJwtLike, 'production'), false);
  assert.equal(isValidPublishableKey(localJwtLike, 'staging'), true);
  assert.equal(isValidPublishableKey('', 'staging'), false);
});

test('google-owner-authorization enforces expected staging issuer and rejects cross-tenant or wrong issuer', async () => {
  const stagingIssuer = 'http://127.0.0.1:54321/auth/v1';
  const uid = '11111111-1111-4111-8111-111111111111';
  const sid = '22222222-2222-4222-8222-222222222222';
  const nowSec = 1_800_000_000;
  const authorize = createPbosGoogleOptionalAuthorization({
    mode: 'google_optional',
    expectedIssuer: stagingIssuer,
    now: () => nowSec,
    strictAuthorize: async () => ({ ok: false, status: 403 }),
    verifyClaims: async (tok: string) => ({
      data: {
        claims: {
          iss: tok.startsWith('good.') ? stagingIssuer : PRODUCTION_AUTH_ISSUER,
          role: 'authenticated',
          aud: 'authenticated',
          is_anonymous: false,
          aal: 'aal1',
          sub: uid,
          session_id: sid,
          exp: nowSec + 300,
        },
      },
    }),
    googleOwnerLookup: async () => 'OWNER',
  });

  const wrongTenant = await authorize({
    organizationId: 'other_org',
    outletId: 'branch_valayapatty',
    authorization: 'Bearer good.payload.sig',
  });
  assert.equal(wrongTenant.ok, false);

  const wrongIssuer = await authorize({
    organizationId: 'paanagam',
    outletId: 'branch_valayapatty',
    authorization: 'Bearer bad.payload.sig',
  });
  assert.equal(wrongIssuer.ok, false);

  const validStaging = await authorize({
    organizationId: 'paanagam',
    outletId: 'branch_valayapatty',
    authorization: 'Bearer good.payload.sig',
  });
  assert.equal(validStaging.ok, true);
  assert.equal(validStaging.role, 'OWNER');
});

test('validateDatabaseTarget enforces strict staging and production database separation', () => {
  const stagingUri = 'postgresql://pbos_staging_reader:localpw@127.0.0.1:5433/pbos_staging';
  const prodUri = 'postgresql://paanagam_pbos_runtime:pw@db.dmazzhiyljwxwthkzsuv.supabase.co:5432/postgres';

  // Staging accepts isolated loopback DB with dedicated role when explicit loopback no-TLS flag is set
  const stg = validateDatabaseTarget(stagingUri, { PBOS_STAGING_ALLOW_LOOPBACK_NO_TLS: '1' }, 'staging');
  assert.equal(stg.host, '127.0.0.1');
  assert.equal(stg.port, 5433);
  assert.equal(stg.database, 'pbos_staging');
  assert.equal(stg.user, 'pbos_staging_reader');
  assert.equal(stg.ssl, false);

  // Staging rejects plaintext loopback without explicit flag
  assert.throws(() => validateDatabaseTarget(stagingUri, {}, 'staging'));

  // Staging rejects production host, production role, or default /postgres DB
  assert.throws(() => validateDatabaseTarget(prodUri, { PBOS_STAGING_ALLOW_LOOPBACK_NO_TLS: '1' }, 'staging'));
  assert.throws(() =>
    validateDatabaseTarget(
      'postgresql://paanagam_pbos_runtime:pw@127.0.0.1:5433/pbos_staging',
      { PBOS_STAGING_ALLOW_LOOPBACK_NO_TLS: '1' },
      'staging'
    )
  );
  assert.throws(() =>
    validateDatabaseTarget(
      'postgresql://pbos_staging_reader:pw@127.0.0.1:5433/postgres',
      { PBOS_STAGING_ALLOW_LOOPBACK_NO_TLS: '1' },
      'staging'
    )
  );

  // Production rejects staging loopback DB and requires verified TLS CA
  assert.throws(() => validateDatabaseTarget(stagingUri, { SUPABASE_DATABASE_CA: 'ca-pem' }, 'production'));
  assert.throws(() => validateDatabaseTarget(prodUri, {}, 'production'));

  // Production accepts exact production Supabase target with verified TLS CA
  const prod = validateDatabaseTarget(prodUri, { SUPABASE_DATABASE_CA: 'ca-pem' }, 'production');
  assert.equal(prod.host, 'db.dmazzhiyljwxwthkzsuv.supabase.co');
  assert.equal(prod.port, 5432);
  assert.equal(prod.database, 'postgres');
  assert.equal(prod.user, 'paanagam_pbos_runtime');
  assert.deepEqual(prod.ssl, {
    ca: 'ca-pem',
    rejectUnauthorized: true,
    servername: 'db.dmazzhiyljwxwthkzsuv.supabase.co',
  });
});
