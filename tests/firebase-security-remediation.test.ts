import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { resolveFirebaseClientConfig } from '../src/lib/firebase.ts';
import {
  FIRESTORE_TARGET_CONFIG,
  parseAndValidateServiceAccountJson,
} from '../src/lib/firebase-admin.ts';

test('Firebase CLI targets the SDK project and named database while emulators stay on loopback', () => {
  const read = (file: string) => JSON.parse(fs.readFileSync(path.resolve(process.cwd(), file), 'utf8'));
  const client = resolveFirebaseClientConfig({});
  assert.equal(read('.firebaserc').projects.default, client.sdkConfig.projectId);
  assert.deepEqual(read('firebase.json').firestore, [
    { database: client.firestoreDatabaseId, rules: 'firestore.rules' },
  ]);
  const local = read('firebase.emulator.json');
  assert.equal(local.firestore.rules, 'firestore.rules');
  assert.deepEqual(local.emulators.firestore, { host: '127.0.0.1', port: 8085 });
  assert.deepEqual(local.emulators.auth, { host: '127.0.0.1', port: 9099 });
  const namedEmulator = read('firebase.named-emulator.json');
  assert.deepEqual(namedEmulator.firestore, read('firebase.json').firestore);
  assert.deepEqual(namedEmulator.emulators.firestore, { host: '127.0.0.1', port: 8186 });
});

test('Firebase client config passes only required public SDK fields and supports VITE_FIREBASE_* overrides', () => {
  const defaultResolved = resolveFirebaseClientConfig({});
  assert.equal(defaultResolved.sdkConfig.projectId, 'gen-lang-client-0958063085');
  assert.equal(
    defaultResolved.firestoreDatabaseId,
    'ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7'
  );
  assert.deepEqual(
    Object.keys(defaultResolved.sdkConfig).sort(),
    ['apiKey', 'appId', 'authDomain', 'messagingSenderId', 'projectId', 'storageBucket'],
    'Must omit unnecessary fields (oAuthClientId, recaptchaSiteKey, measurementId) from initializeApp()'
  );

  const overridden = resolveFirebaseClientConfig({
    VITE_FIREBASE_API_KEY: 'AIza' + 'B'.repeat(35),
    VITE_FIREBASE_PROJECT_ID: 'override-project-id',
    VITE_FIREBASE_DATABASE_ID: 'override-db-id',
  });
  assert.equal(overridden.sdkConfig.apiKey, 'AIza' + 'B'.repeat(35));
  assert.equal(overridden.sdkConfig.projectId, 'override-project-id');
  assert.equal(overridden.firestoreDatabaseId, 'override-db-id');
});

test('Firebase Admin SDK enforces target project ID match and rejects malformed or cross-project service account JSON', () => {
  assert.equal(FIRESTORE_TARGET_CONFIG.projectId, 'gen-lang-client-0958063085');
  assert.equal(
    FIRESTORE_TARGET_CONFIG.databaseId,
    'ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7'
  );

  assert.equal(parseAndValidateServiceAccountJson(''), null);

  assert.throws(
    () => parseAndValidateServiceAccountJson('not-valid-json'),
    /not valid JSON/i
  );

  assert.throws(
    () =>
      parseAndValidateServiceAccountJson(
        JSON.stringify({
          type: 'service_account',
          project_id: 'different-project',
          client_email: 'sa@different-project.iam.gserviceaccount.com',
          private_key: 'synthetic-key-placeholder',
        }),
        'gen-lang-client-0958063085'
      ),
    /project mismatch/i
  );

  assert.throws(
    () =>
      parseAndValidateServiceAccountJson(
        JSON.stringify({
          type: 'service_account',
          project_id: 'gen-lang-client-0958063085',
        }),
        'gen-lang-client-0958063085'
      ),
    /missing required service account fields/i
  );
});

test('Historical Gitleaks test remediation: active Firebase API key is absent from tests/', () => {
  const cfg = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8')
  );
  const activeKeyHash = crypto
    .createHash('sha256')
    .update(String(cfg.apiKey || ''))
    .digest('hex');

  const testSource = fs.readFileSync(
    path.resolve(process.cwd(), 'tests/ecosystem-federation.test.ts'),
    'utf8'
  );
  const aizaMatches = testSource.match(/AIza[0-9A-Za-z_-]{20,}/g) || [];
  for (const match of aizaMatches) {
    const hash = crypto.createHash('sha256').update(match).digest('hex');
    assert.notEqual(
      hash,
      activeKeyHash,
      'Active Firebase Web API key must never appear in test files'
    );
  }
});

test('Firestore security rules enforce verified email on credentials/integrations list, org ownership on restaurant creation, and zero public allow-all rules', () => {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8').replace(/\r\n/g, '\n');

  // Zero public read/write rules
  assert.ok(!/allow\s+(?:read|write|get|list|create|update|delete)\s*:\s*if\s+true\b/.test(rules));

  // credentials and integrations list rules require isVerifiedUser(), not weak isSignedIn()
  for (const block of ['credentials', 'integrations']) {
    const idx = rules.indexOf(`match /${block}/`);
    assert.ok(idx !== -1, `Missing match block for ${block}`);
    const snippet = rules.slice(idx, idx + 400);
    assert.ok(
      snippet.includes('allow list: if isVerifiedUser() && resource.data.ownerUid == request.auth.uid;'),
      `${block} list rule must enforce isVerifiedUser()`
    );
  }

  // Organisation and restaurant creation enforce path ID and organisation ownership binding
  assert.ok(
    rules.includes('allow create: if isValidId(orgId) && isVerifiedUser() && isValidOrganisation(incoming())\n        && string(incoming().id) == orgId;'),
    'organisations create must bind incoming().id to orgId'
  );
  assert.ok(
    rules.includes(
      'allow create: if isValidId(restaurantId) && isVerifiedUser() && isValidRestaurant(incoming())\n        && string(incoming().id) == restaurantId\n        && isOrgOwner(string(incoming().organisationId));'
    ),
    'restaurants create must bind incoming().id to restaurantId and verify isOrgOwner'
  );

  // syncConflicts and masterCol enforce tenant immutability on updates
  assert.ok(
    rules.includes(
      'allow update: if isValidId(restaurantId) && isValidId(docId) && isRestaurantOwner(restaurantId) && isValidStudioEntity(incoming()) && hasTenantImm();'
    ),
    'syncConflicts update must enforce hasTenantImm()'
  );
  assert.ok(
    rules.includes(
      '&& existing().ownerUid == request.auth.uid\n          && incoming().ownerUid == existing().ownerUid\n          && incoming().restaurantId == existing().restaurantId;'
    ),
    'masterCol update must enforce tenant immutability'
  );
});

test('Public browser artifact scanner flags leaked Firebase service account markers', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pbos-pub-scan-'));
  try {
    fs.writeFileSync(
      path.join(tmpDir, 'bad-bundle.js'),
      'const leaked = {"type":"service_account","project_id":"gen-lang-client-0958063085"};',
      'utf8'
    );
    let exitStatus = 0;
    try {
      execFileSync(process.execPath, ['scripts/check-public-artifacts.mjs', tmpDir], {
        stdio: 'pipe',
      });
    } catch (err: any) {
      exitStatus = Number(err?.status ?? 1);
    }
    assert.equal(exitStatus, 1, 'check-public-artifacts.mjs must fail when service_account JSON appears in browser assets');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
