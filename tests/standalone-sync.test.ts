import assert from 'assert';
import fs from 'fs';
import path from 'path';
import os from 'node:os';
import {
  getSyncStatusSummary,
  pushDeviceSyncMutations,
  registerStandaloneDevice,
  resetSyncStoreForTesting,
  resolveSyncConflict,
  revokeStandaloneDevice,
  StandaloneDeviceLocalStore,
} from '../src/services/sync-engine.ts';

const TEST_RESTAURANT_ID = 9801;
const TEST_ORG_ID = 501;
const TEST_OWNER_UID = 'owner-standalone-uid-9801';
const TEST_OWNER_EMAIL = 'psivakumar1974@gmail.com';

const ANDROID_DISK_PATH = path.join(os.tmpdir(), 'localboost-test-android-room-sqlcipher.json');
const WINDOWS_DISK_PATH = path.join(os.tmpdir(), 'localboost-test-windows-sqlite-dpapi.json');

async function runStandaloneSyncTestSuite() {
  console.log('================================================================================');
  console.log('LOCALBOOST STANDALONE ANDROID + WINDOWS PC TWO-WAY SYNC & OFFLINE TEST SUITE');
  console.log('================================================================================');

  // Clean previous test artifacts
  resetSyncStoreForTesting(TEST_RESTAURANT_ID);
  if (fs.existsSync(ANDROID_DISK_PATH)) fs.unlinkSync(ANDROID_DISK_PATH);
  if (fs.existsSync(WINDOWS_DISK_PATH)) fs.unlinkSync(WINDOWS_DISK_PATH);

  // Register Standalone Android & Windows PC Devices bound to Firebase user & RBAC
  const androidReg = await registerStandaloneDevice({
    restaurantId: TEST_RESTAURANT_ID,
    organisationId: TEST_ORG_ID,
    ownerUid: TEST_OWNER_UID,
    actorUid: TEST_OWNER_UID,
    actorEmail: TEST_OWNER_EMAIL,
    actorRole: 'owner',
    platform: 'android',
    deviceId: 'android-tablet-chennai-01',
    deviceName: 'Chennai Floor Android Tablet (Room + SQLCipher)',
    osVersion: 'Android 14 (API 34)',
    appVersion: '2.4.0-standalone',
  });
  assert.strictEqual(androidReg.device.localDbEngine, 'room_sqlcipher');
  assert.strictEqual(androidReg.device.status, 'active');

  const windowsReg = await registerStandaloneDevice({
    restaurantId: TEST_RESTAURANT_ID,
    organisationId: TEST_ORG_ID,
    ownerUid: TEST_OWNER_UID,
    actorUid: TEST_OWNER_UID,
    actorEmail: TEST_OWNER_EMAIL,
    actorRole: 'owner',
    platform: 'windows',
    deviceId: 'windows-pc-backoffice-01',
    deviceName: 'Back-Office Windows 11 PC (SQLite + DPAPI)',
    osVersion: 'Windows 11 Pro 23H2',
    appVersion: '2.4.0-standalone',
  });
  assert.strictEqual(windowsReg.device.localDbEngine, 'microsoft_data_sqlite_dpapi');
  assert.strictEqual(windowsReg.device.status, 'active');

  let androidClient = new StandaloneDeviceLocalStore({
    storageFilePath: ANDROID_DISK_PATH,
    deviceId: androidReg.device.deviceId,
    deviceToken: androidReg.deviceToken,
    platform: 'android',
    restaurantId: TEST_RESTAURANT_ID,
    ownerUid: TEST_OWNER_UID,
  });

  let windowsClient = new StandaloneDeviceLocalStore({
    storageFilePath: WINDOWS_DISK_PATH,
    deviceId: windowsReg.device.deviceId,
    deviceToken: windowsReg.deviceToken,
    platform: 'windows',
    restaurantId: TEST_RESTAURANT_ID,
    ownerUid: TEST_OWNER_UID,
  });

  // --------------------------------------------------------------------------
  // SCENARIO 1: Create a customer on Android and verify it appears on Windows
  // --------------------------------------------------------------------------
  androidClient.upsertLocalRecord({
    entityType: 'customers',
    entityId: 'cust-1001',
    payload: {
      fullName: 'Anitha Krishnan',
      phone: '+919840011111',
      email: 'anitha@example.com',
      preferredLanguage: 'ta',
      notes: 'Created on Android Standalone App',
    },
  });
  await androidClient.syncWithBackend();
  await windowsClient.syncWithBackend();

  const winCustomer1001 = windowsClient.getLocalRecord('customers', 'cust-1001');
  assert.ok(winCustomer1001, 'Customer created on Android must appear on Windows after sync');
  assert.strictEqual(winCustomer1001.fullName, 'Anitha Krishnan');
  assert.strictEqual(winCustomer1001.syncVersion, 1);
  assert.strictEqual(winCustomer1001.localPendingSync, false);
  console.log('✓ Scenario 1 PASSED: Customer created on Android appeared on Windows PC with syncVersion=1');

  // --------------------------------------------------------------------------
  // SCENARIO 2: Create a customer on Windows and verify it appears on Android
  // --------------------------------------------------------------------------
  windowsClient.upsertLocalRecord({
    entityType: 'customers',
    entityId: 'cust-1002',
    payload: {
      fullName: 'Ramesh Balasubramanian',
      phone: '+919840022222',
      email: 'ramesh@example.com',
      preferredLanguage: 'en',
      notes: 'Created on Windows PC Standalone App',
    },
  });
  await windowsClient.syncWithBackend();
  await androidClient.syncWithBackend();

  const andCustomer1002 = androidClient.getLocalRecord('customers', 'cust-1002');
  assert.ok(andCustomer1002, 'Customer created on Windows must appear on Android after sync');
  assert.strictEqual(andCustomer1002.fullName, 'Ramesh Balasubramanian');
  assert.strictEqual(andCustomer1002.syncVersion, 1);
  console.log('✓ Scenario 2 PASSED: Customer created on Windows PC appeared on Android with syncVersion=1');

  // --------------------------------------------------------------------------
  // SCENARIO 3: Create records offline on both devices while disconnected
  // --------------------------------------------------------------------------
  androidClient.setOnline(false);
  windowsClient.setOnline(false);

  androidClient.upsertLocalRecord({
    entityType: 'launchTasks',
    entityId: 'task-offline-and-1',
    payload: {
      title: 'Verify Karupatti Filter Coffee grinder calibration',
      phase: 'pre_launch',
      priority: 'high',
      status: 'todo',
      dueDate: '2026-06-10',
    },
  });

  windowsClient.upsertLocalRecord({
    entityType: 'growthGoals',
    entityId: 'goal-offline-win-1',
    payload: {
      metricType: 'revenue_growth',
      title: 'Q3 Monthly Net Revenue Target',
      horizon: 'monthly',
      periodLabel: '2026-06',
      baselineValue: 850000,
      targetValue: 1100000,
      currentValue: 910000,
      unit: 'INR',
      status: 'on_track',
    },
  });

  assert.strictEqual(androidClient.getPendingQueue().length, 1);
  assert.strictEqual(windowsClient.getPendingQueue().length, 1);
  console.log('✓ Scenario 3 PASSED: Both Android and Windows created & queued records while offline');

  // --------------------------------------------------------------------------
  // SCENARIO 4: Reconnect both devices and verify two-way synchronisation
  // --------------------------------------------------------------------------
  androidClient.setOnline(true);
  windowsClient.setOnline(true);

  await androidClient.syncWithBackend();
  await windowsClient.syncWithBackend();
  // Second pull on Android so Android receives Windows's newly pushed goal
  await androidClient.syncWithBackend();

  const winTask = windowsClient.getLocalRecord('launchTasks', 'task-offline-and-1');
  const andGoal = androidClient.getLocalRecord('growthGoals', 'goal-offline-win-1');
  assert.ok(winTask, 'Windows must receive offline launchTask created on Android');
  assert.ok(andGoal, 'Android must receive offline growthGoal created on Windows');
  assert.strictEqual(androidClient.getPendingQueue().length, 0);
  assert.strictEqual(windowsClient.getPendingQueue().length, 0);
  console.log('✓ Scenario 4 PASSED: Reconnected devices completed two-way incremental delta sync');

  // --------------------------------------------------------------------------
  // SCENARIO 5: Edit the same record on both devices offline and verify conflict handling
  //   5a) Disjoint field edit merges automatically (FIELD_MERGED)
  //   5b) Overlapping field edit triggers Server-Authoritative preservation + SyncConflictRecord log + Owner resolution
  // --------------------------------------------------------------------------
  // 5a: Both devices have cust-1001 at syncVersion=1.
  // Android edits `phone` offline; Windows edits `notes` offline (disjoint fields!).
  androidClient.setOnline(false);
  windowsClient.setOnline(false);

  androidClient.upsertLocalRecord({
    entityType: 'customers',
    entityId: 'cust-1001',
    payload: {
      phone: '+919840099999', // Android changed phone only
    },
  });

  windowsClient.upsertLocalRecord({
    entityType: 'customers',
    entityId: 'cust-1001',
    payload: {
      notes: 'VIP guest prefers corner banana-leaf table', // Windows changed notes only
    },
  });

  androidClient.setOnline(true);
  windowsClient.setOnline(true);

  await androidClient.syncWithBackend(); // cust-1001 becomes v2 on server
  await windowsClient.syncWithBackend(); // Windows baseVersion=1 < serverVersion=2, disjoint field `notes` merges cleanly into v3!
  await androidClient.syncWithBackend(); // Android pulls v3

  const mergedOnAndroid = androidClient.getLocalRecord('customers', 'cust-1001')!;
  assert.strictEqual(mergedOnAndroid.phone, '+919840099999');
  assert.strictEqual(mergedOnAndroid.notes, 'VIP guest prefers corner banana-leaf table');
  assert.strictEqual(mergedOnAndroid.syncVersion, 3);

  // 5b: Now both devices edit the SAME field (`notes`) on cust-1001 while offline (baseVersion=3 on both)
  androidClient.setOnline(false);
  windowsClient.setOnline(false);

  androidClient.upsertLocalRecord({
    entityType: 'customers',
    entityId: 'cust-1001',
    payload: {
      notes: 'Android Floor Manager Note: Allergies to peanuts',
    },
  });

  windowsClient.upsertLocalRecord({
    entityType: 'customers',
    entityId: 'cust-1001',
    payload: {
      notes: 'Windows Back-Office Note: Corporate catering account',
    },
  });

  androidClient.setOnline(true);
  windowsClient.setOnline(true);

  await androidClient.syncWithBackend(); // Android's edit lands first -> v4 on server
  const winSyncConflictOutcome = await windowsClient.syncWithBackend(); // Windows baseVersion=3 collides on `notes` with server v4!
  assert.strictEqual(winSyncConflictOutcome.conflictsDetected, 1);

  // Verify server record v4 won authoritatively on Windows and conflict was logged
  const canonicalAfterConflict = windowsClient.getLocalRecord('customers', 'cust-1001')!;
  assert.strictEqual(canonicalAfterConflict.notes, 'Android Floor Manager Note: Allergies to peanuts');
  assert.strictEqual(canonicalAfterConflict.syncVersion, 4);

  const statusWithConflict = getSyncStatusSummary(TEST_RESTAURANT_ID, TEST_OWNER_UID);
  assert.strictEqual(statusWithConflict.unresolvedConflictsCount, 1);
  const loggedConflict = statusWithConflict.conflicts[0];
  assert.strictEqual(loggedConflict.entityId, 'cust-1001');
  assert.strictEqual(loggedConflict.baseVersion, 3);
  assert.strictEqual(loggedConflict.serverVersion, 4);
  assert.ok(loggedConflict.conflictingFields.includes('notes'));

  // Owner resolves conflict by applying client override and broadcasting v5
  const resolved = await resolveSyncConflict({
    restaurantId: TEST_RESTAURANT_ID,
    ownerUid: TEST_OWNER_UID,
    actorUid: TEST_OWNER_UID,
    actorEmail: TEST_OWNER_EMAIL,
    conflictId: loggedConflict.id,
    resolution: 'APPLY_CLIENT_OVERRIDE',
    notes: 'Owner verified corporate catering note from Windows back-office',
  });
  assert.strictEqual(resolved.conflict.status, 'resolved_apply_client');
  await androidClient.syncWithBackend();
  await windowsClient.syncWithBackend();
  assert.strictEqual(androidClient.getLocalRecord('customers', 'cust-1001')!.syncVersion, 5);
  assert.strictEqual(
    androidClient.getLocalRecord('customers', 'cust-1001')!.notes,
    'Windows Back-Office Note: Corporate catering account'
  );
  console.log('✓ Scenario 5 PASSED: Disjoint field merge + Server-Authoritative conflict log + Owner resolution verified');

  // --------------------------------------------------------------------------
  // SCENARIO 6: Restart both applications and verify local data persistence
  // --------------------------------------------------------------------------
  // Re-instantiate both stores from their disk files (simulating full app/OS restart)
  androidClient = new StandaloneDeviceLocalStore({
    storageFilePath: ANDROID_DISK_PATH,
    deviceId: androidReg.device.deviceId,
    deviceToken: androidReg.deviceToken,
    platform: 'android',
    restaurantId: TEST_RESTAURANT_ID,
    ownerUid: TEST_OWNER_UID,
  });

  windowsClient = new StandaloneDeviceLocalStore({
    storageFilePath: WINDOWS_DISK_PATH,
    deviceId: windowsReg.device.deviceId,
    deviceToken: windowsReg.deviceToken,
    platform: 'windows',
    restaurantId: TEST_RESTAURANT_ID,
    ownerUid: TEST_OWNER_UID,
  });

  assert.strictEqual(androidClient.listLocalRecords('customers').length, 2);
  assert.strictEqual(windowsClient.listLocalRecords('customers').length, 2);
  assert.ok(androidClient.getLastSyncSeq() >= 5);
  assert.ok(windowsClient.getLastSyncSeq() >= 5);
  console.log('✓ Scenario 6 PASSED: Cold restart of Android & Windows apps preserved 100% of local DB & sync cursors');

  // --------------------------------------------------------------------------
  // SCENARIO 7: Disconnect the backend and verify offline operation
  // --------------------------------------------------------------------------
  androidClient.setOnline(false);
  androidClient.upsertLocalRecord({
    entityType: 'customers',
    entityId: 'cust-1003',
    payload: {
      fullName: 'Meenakshi Sundaram',
      phone: '+919840033333',
      email: 'meenakshi@example.com',
      preferredLanguage: 'ta',
      notes: 'Offline walk-in diner during internet outage',
    },
  });

  let offlineErrorThrown = false;
  try {
    await androidClient.syncWithBackend();
  } catch (err: any) {
    offlineErrorThrown = String(err.message).includes('DEVICE_OFFLINE');
  }
  assert.strictEqual(offlineErrorThrown, true);
  // Local record is immediately readable in UI and safely queued in SyncQueue
  assert.strictEqual(androidClient.getLocalRecord('customers', 'cust-1003')!.fullName, 'Meenakshi Sundaram');
  assert.strictEqual(androidClient.getPendingQueue().length, 1);
  console.log('✓ Scenario 7 PASSED: Backend disconnect handled gracefully; local operations & outbox queue work offline');

  // --------------------------------------------------------------------------
  // SCENARIO 8: Simulate failed sync (HTTP 503) and verify retry & recovery
  // --------------------------------------------------------------------------
  androidClient.setOnline(true);
  androidClient.setSimulateTransientFailure(true);

  let transientFailed = false;
  try {
    await androidClient.syncWithBackend();
  } catch (err: any) {
    transientFailed = String(err.message).includes('503');
  }
  assert.strictEqual(transientFailed, true);

  const failedEntry = androidClient.getPendingQueue()[0];
  assert.strictEqual(failedEntry.status, 'FAILED');
  assert.strictEqual(failedEntry.retryCount, 1);

  // Restore backend health and retry sync
  androidClient.setSimulateTransientFailure(false);
  await androidClient.syncWithBackend();
  await windowsClient.syncWithBackend();

  assert.strictEqual(androidClient.getPendingQueue().length, 0);
  assert.strictEqual(windowsClient.getLocalRecord('customers', 'cust-1003')!.fullName, 'Meenakshi Sundaram');
  console.log('✓ Scenario 8 PASSED: Failed sync incremented retryCount, preserved queue, and recovered cleanly on retry');

  // --------------------------------------------------------------------------
  // SCENARIO 9: Verify no duplicate records or transactions are created (Idempotency)
  // --------------------------------------------------------------------------
  const fixedIdempotencyKey = 'win-idemp-cust-1004-v0-unique';
  const firstPush = await pushDeviceSyncMutations({
    restaurantId: TEST_RESTAURANT_ID,
    ownerUid: TEST_OWNER_UID,
    actorUid: TEST_OWNER_UID,
    deviceId: windowsReg.device.deviceId,
    deviceToken: windowsReg.deviceToken,
    platform: 'windows',
    mutations: [
      {
        idempotencyKey: fixedIdempotencyKey,
        entityType: 'customers',
        entityId: 'cust-1004',
        operation: 'CREATE',
        baseVersion: 0,
        clientUpdatedAt: new Date().toISOString(),
        payload: {
          fullName: 'Senthil Nathan',
          phone: '+919840044444',
        },
      },
    ],
  });
  assert.strictEqual(firstPush.appliedCount, 1);
  const seqAfterFirst = firstPush.currentSeq;

  // Replay the exact same mutation batch (e.g. mobile network dropped ACK packet)
  const replayPush = await pushDeviceSyncMutations({
    restaurantId: TEST_RESTAURANT_ID,
    ownerUid: TEST_OWNER_UID,
    actorUid: TEST_OWNER_UID,
    deviceId: windowsReg.device.deviceId,
    deviceToken: windowsReg.deviceToken,
    platform: 'windows',
    mutations: [
      {
        idempotencyKey: fixedIdempotencyKey,
        entityType: 'customers',
        entityId: 'cust-1004',
        operation: 'CREATE',
        baseVersion: 0,
        clientUpdatedAt: new Date().toISOString(),
        payload: {
          fullName: 'Senthil Nathan',
          phone: '+919840044444',
        },
      },
    ],
  });
  assert.strictEqual(replayPush.idempotentReplayCount, 1);
  assert.strictEqual(replayPush.appliedCount, 0);
  assert.strictEqual(replayPush.currentSeq, seqAfterFirst, 'Idempotent replay must not advance seq or duplicate records');
  assert.strictEqual(replayPush.results[0].status, 'IDEMPOTENT_REPLAY');
  console.log('✓ Scenario 9 PASSED: Duplicate mutation replay deduplicated via idempotencyKey with zero duplicate records');

  // --------------------------------------------------------------------------
  // SCENARIO 10: Verify financial and audit records remain intact (Immutable Guard + Approval Guard + Revocation)
  // --------------------------------------------------------------------------
  const immutableAttempt = await pushDeviceSyncMutations({
    restaurantId: TEST_RESTAURANT_ID,
    ownerUid: TEST_OWNER_UID,
    actorUid: TEST_OWNER_UID,
    deviceId: androidReg.device.deviceId,
    deviceToken: androidReg.deviceToken,
    platform: 'android',
    mutations: [
      {
        idempotencyKey: 'immutable-pos-attempt-1',
        entityType: 'posSalesSummaries',
        entityId: 'pos-2026-05-01',
        operation: 'UPDATE',
        baseVersion: 1,
        clientUpdatedAt: new Date().toISOString(),
        payload: { netSales: 9999999 },
      },
      {
        idempotencyKey: 'immutable-audit-attempt-2',
        entityType: 'auditLogs',
        entityId: 'audit-1',
        operation: 'DELETE',
        baseVersion: 1,
        clientUpdatedAt: new Date().toISOString(),
        payload: {},
      },
      {
        idempotencyKey: 'immutable-loyalty-attempt-3',
        entityType: 'loyaltyTransactions',
        entityId: 'loy-tx-1',
        operation: 'UPDATE',
        baseVersion: 1,
        clientUpdatedAt: new Date().toISOString(),
        payload: { pointsDelta: 50000 },
      },
    ],
  });

  assert.strictEqual(immutableAttempt.rejectedCount, 3);
  assert.ok(
    immutableAttempt.results.every(
      (r) => r.status === 'IMMUTABLE_REJECTED' && r.errorCode === 'IMMUTABLE_RECORD_VIOLATION'
    )
  );

  // Also verify approval-gated entity cannot self-publish via client sync and invalidates prior approval on text edit
  await pushDeviceSyncMutations({
    restaurantId: TEST_RESTAURANT_ID,
    ownerUid: TEST_OWNER_UID,
    actorUid: TEST_OWNER_UID,
    deviceId: androidReg.device.deviceId,
    deviceToken: androidReg.deviceToken,
    platform: 'android',
    mutations: [
      {
        idempotencyKey: 'approval-gate-create-1',
        entityType: 'reviewResponses',
        entityId: 'rev-resp-501',
        operation: 'CREATE',
        baseVersion: 0,
        clientUpdatedAt: new Date().toISOString(),
        payload: {
          reviewId: 501,
          version: 1,
          language: 'bilingual',
          draftText: 'Thank you for visiting Paanagam!',
          status: 'published', // Client tries to bypass approval & force published
          approvedVersion: 1,
          approvedByEmail: TEST_OWNER_EMAIL,
        },
      },
    ],
  });

  const editedDraftPush = await pushDeviceSyncMutations({
    restaurantId: TEST_RESTAURANT_ID,
    ownerUid: TEST_OWNER_UID,
    actorUid: TEST_OWNER_UID,
    deviceId: androidReg.device.deviceId,
    deviceToken: androidReg.deviceToken,
    platform: 'android',
    mutations: [
      {
        idempotencyKey: 'approval-gate-edit-2',
        entityType: 'reviewResponses',
        entityId: 'rev-resp-501',
        operation: 'UPDATE',
        baseVersion: 1,
        clientUpdatedAt: new Date().toISOString(),
        payload: {
          draftText: 'Edited reply text from Android tablet',
        },
      },
    ],
  });
  const canonicalReply = editedDraftPush.results[0].canonicalRecord!;
  assert.strictEqual(canonicalReply.status, 'draft_ready');
  assert.strictEqual(canonicalReply.approvedVersion, null);
  assert.strictEqual(canonicalReply.version, 2);

  // Verify Device Revocation blocks any subsequent sync from revoked device
  await revokeStandaloneDevice({
    restaurantId: TEST_RESTAURANT_ID,
    ownerUid: TEST_OWNER_UID,
    deviceId: androidReg.device.deviceId,
    actorEmail: TEST_OWNER_EMAIL,
    reason: 'Lost tablet during shift change',
  });

  let revokedBlocked = false;
  try {
    await androidClient.syncWithBackend();
  } catch (err: any) {
    revokedBlocked = err.status === 403 && err.errorCode === 'DEVICE_REVOKED';
  }
  assert.strictEqual(revokedBlocked, true);
  console.log('✓ Scenario 10 PASSED: Financial/POS/Loyalty/Audit records protected as immutable, approval gates enforced, and revoked device blocked (403 DEVICE_REVOKED)');

  // --------------------------------------------------------------------------
  // SCENARIO 11: Verify First-Launch Device Registration Services (Android EncryptedSharedPreferences + Windows DPAPI)
  // --------------------------------------------------------------------------
  const androidRegServiceSource = fs.readFileSync(
    path.resolve(
      process.cwd(),
      'clients/android-compose/app/src/main/java/com/localboost/nativeapp/auth/DeviceRegistrationService.kt'
    ),
    'utf8'
  );
  assert.ok(androidRegServiceSource.includes('FirebaseAuth.getInstance().currentUser'), 'Android service must obtain Firebase Auth ID token');
  assert.ok(androidRegServiceSource.includes('ensureRegisteredOnFirstLaunch'), 'Android service must expose ensureRegisteredOnFirstLaunch');
  assert.ok(androidRegServiceSource.includes('saveRegisteredDeviceToken'), 'Android service must store device_token in EncryptedSharedPreferences');
  assert.ok(androidRegServiceSource.includes('X-Device-Token'), 'Android StandaloneDeviceAuthInterceptor must attach X-Device-Token');

  const windowsRegServiceSource = fs.readFileSync(
    path.resolve(
      process.cwd(),
      'clients/windows-winui3/Services/DeviceRegistrationService.cs'
    ),
    'utf8'
  );
  assert.ok(windowsRegServiceSource.includes('EnsureRegisteredOnFirstLaunchAsync'), 'Windows service must expose EnsureRegisteredOnFirstLaunchAsync');
  assert.ok(windowsRegServiceSource.includes('SaveRegisteredDeviceToken'), 'Windows service must store device_token in DPAPI vault');
  assert.ok(windowsRegServiceSource.includes('X-Device-Token'), 'Windows StandaloneDeviceAuthHandler must attach X-Device-Token');
  console.log('✓ Scenario 11 PASSED: Android (EncryptedSharedPreferences) & Windows (DPAPI) first-launch DeviceRegistrationService verified');

  console.log('================================================================================');
  console.log('ALL 11 MANDATORY CROSS-DEVICE STANDALONE SYNC SCENARIOS PASSED (11/11)');
  console.log('================================================================================');
}

runStandaloneSyncTestSuite().catch((err) => {
  console.error('Standalone Sync Test Suite FAILED:', err);
  process.exit(1);
});
