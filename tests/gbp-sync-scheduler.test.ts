import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  GBP_MAX_AUTO_RETRIES,
  GBP_QUOTA_USER_MESSAGE,
  GBP_RATE_LIMIT_COOLDOWN_MS,
  GBP_SYNC_INTERVAL_MS,
  GbpSyncManager,
  GoogleApiRateLimiter,
  formatIstTimestamp,
  makeDefaultBusinessProfileId,
  type CachedGbpPerformanceSnapshot,
} from '../src/services/gbp-sync-manager.ts';

function createTempStateFile(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'localboost-gbp-test-'));
  return path.join(dir, `${name}.json`);
}

function makeSamplePerformance(searchViews: number, mapsViews: number, syncedAt: string): CachedGbpPerformanceSnapshot {
  return {
    dataSource: 'google_performance_api',
    syncedAt,
    locationResource: 'locations/1234567890',
    apiError: null,
    dateRangeStart: '2026-10-20',
    dateRangeEnd: '2026-11-18',
    profileViews: searchViews + mapsViews,
    searchViewsTotal: searchViews,
    mapsViewsTotal: mapsViews,
    directionRequests: 48,
    callClicks: 22,
    websiteClicks: 35,
    dailyViewsTrend: [
      {
        date: '2026-11-18',
        searchViews,
        mapsViews,
        directionRequests: 48,
        callClicks: 22,
        websiteClicks: 35,
      },
    ],
  };
}

async function runTests() {
  const results: Array<{ name: string; passed: boolean; detail: string }> = [];

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      results.push({ name, passed: true, detail: 'PASS' });
      console.log(`✅ PASS: ${name}`);
    } catch (err: any) {
      results.push({ name, passed: false, detail: err?.message || String(err) });
      console.error(`❌ FAIL: ${name}`, err);
      throw err;
    }
  }

  // TEST 1: Dashboard refresh does not trigger additional API requests
  await test('1. Dashboard refresh does not trigger additional API requests', async () => {
    const stateFile = createTempStateFile('test1');
    let nowMs = Date.parse('2026-11-18T10:00:00.000Z');
    let executorCalls = 0;

    const manager = new GbpSyncManager({
      stateFilePath: stateFile,
      nowFn: () => nowMs,
      sleepFn: async () => {},
      executor: async () => {
        executorCalls += 1;
        return {
          success: true,
          performanceSynced: true,
          performanceMetrics: makeSamplePerformance(410, 290, new Date(nowMs).toISOString()),
        };
      },
    });

    const cachedPerf = makeSamplePerformance(300, 200, '2026-11-18T09:30:00.000Z');
    // Simulate 25 repeated dashboard refreshes / page navigations / logins
    for (let i = 0; i < 25; i += 1) {
      const status = manager.getCachedStatusForRestaurant({
        restaurantId: 101,
        ownerUid: 'owner_test_1',
        restaurantName: 'Paanagam',
        cachedPerformance: cachedPerf,
        lastSyncAt: '2026-11-18T09:30:00.000Z',
      });
      assert.equal(status.has_cached_performance, true);
      assert.equal(status.cached_performance?.searchViewsTotal, 300);
      assert.equal(status.timezone, 'Asia/Kolkata');
      assert.equal(status.policy, 'hourly_scheduler_only');
    }

    assert.equal(executorCalls, 0, 'Dashboard refreshes must trigger 0 outbound Google API calls');
    assert.equal(manager.rateLimiter.totalOutboundRequests, 0);
  });

  // TEST 2: Multiple dashboard users cannot trigger duplicate syncs
  await test('2. Multiple dashboard users cannot trigger duplicate syncs', async () => {
    const stateFile = createTempStateFile('test2');
    let nowMs = Date.parse('2026-11-18T10:00:00.000Z');
    let upstreamExecutions = 0;
    let rawFetchCalls = 0;

    const manager = new GbpSyncManager({
      stateFilePath: stateFile,
      nowFn: () => nowMs,
      sleepFn: async () => {},
      minSpacingMs: 0,
      fetchImpl: (async () => {
        rawFetchCalls += 1;
        await new Promise((r) => setTimeout(r, 30));
        return new Response(JSON.stringify({ accounts: [{ name: 'accounts/99' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }) as typeof fetch,
      executor: async (ctx) => {
        upstreamExecutions += 1;
        // Also verify request deduplication at the GoogleApiRateLimiter layer
        await Promise.all([
          manager.rateLimiter.fetchWithBackoff({
            service: 'mybusinessaccountmanagement',
            url: 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts',
            dedupeKey: `accounts:${ctx.record.restaurant_id}`,
          }),
          manager.rateLimiter.fetchWithBackoff({
            service: 'mybusinessaccountmanagement',
            url: 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts',
            dedupeKey: `accounts:${ctx.record.restaurant_id}`,
          }),
        ]);
        return {
          success: true,
          performanceSynced: true,
          accountId: 'accounts/99',
          performanceMetrics: makeSamplePerformance(520, 310, new Date(nowMs).toISOString()),
        };
      },
    });

    // Authorize once with an expired-window setup, then simulate 10 concurrent users trying to sync simultaneously
    const profileId = makeDefaultBusinessProfileId(202);
    manager.ensureProfileRecord({
      restaurantId: 202,
      ownerUid: 'owner_202',
      restaurantName: 'Paanagam',
      nextSyncAt: new Date(nowMs - 1000).toISOString(),
    });
    // Store encrypted credential via helper
    const authFirst = await manager.onOAuthAuthorized({
      restaurantId: 202,
      ownerUid: 'owner_202',
      restaurantName: 'Paanagam',
      googleAccessToken: 'ya29.valid_token_202',
      googleEmail: 'owner@example.com',
      grantedScope: 'https://www.googleapis.com/auth/business.manage',
      expiresAt: new Date(nowMs + 4 * 3600_000),
      locationIndex: 0,
    });
    assert.equal(authFirst.ranLiveSync, true);
    assert.equal(upstreamExecutions, 1);
    assert.equal(rawFetchCalls, 1, 'Concurrent identical HTTP requests must deduplicate to 1 upstream call');

    // Advance 61 minutes so sync is due again, then fire 10 concurrent sync calls for the same profile
    nowMs += GBP_SYNC_INTERVAL_MS + 60_000;
    const concurrentResults = await Promise.all(
      Array.from({ length: 10 }, () =>
        manager.executeSyncForProfile(profileId, { trigger: 'scheduler' })
      )
    );
    assert.equal(concurrentResults.length, 10);
    assert.equal(upstreamExecutions, 2, '10 simultaneous callers must execute at most 1 additional sync');
    assert.equal(manager.store.get(profileId)?.request_lock, false, 'request_lock must be cleanly released');
  });

  // TEST 3: Sync executes once per hour
  await test('3. Sync executes once per hour', async () => {
    const stateFile = createTempStateFile('test3');
    let nowMs = Date.parse('2026-11-18T10:00:00.000Z');
    let syncCount = 0;

    const manager = new GbpSyncManager({
      stateFilePath: stateFile,
      nowFn: () => nowMs,
      sleepFn: async () => {},
      executor: async () => {
        syncCount += 1;
        return {
          success: true,
          performanceSynced: true,
          accountId: 'accounts/303',
          performanceMetrics: makeSamplePerformance(100 + syncCount, 80 + syncCount, new Date(nowMs).toISOString()),
        };
      },
    });

    await manager.onOAuthAuthorized({
      restaurantId: 303,
      ownerUid: 'owner_303',
      restaurantName: 'Paanagam',
      googleAccessToken: 'ya29.valid_token_303',
      googleEmail: 'owner@example.com',
      grantedScope: 'https://www.googleapis.com/auth/business.manage',
      expiresAt: new Date(nowMs + 4 * 3600_000),
      locationIndex: 0,
    });
    assert.equal(syncCount, 1);

    // Tick at +15m, +30m, +59m -> MUST skip every time
    for (const mins of [15, 30, 59]) {
      nowMs = Date.parse('2026-11-18T10:00:00.000Z') + mins * 60_000;
      const tick = await manager.runScheduledTick();
      assert.equal(tick.executed, 0, `Must skip sync at +${mins} minutes`);
      assert.equal(syncCount, 1);
    }

    // Advance to +60m + 1s -> MUST execute exactly once
    nowMs = Date.parse('2026-11-18T10:00:00.000Z') + GBP_SYNC_INTERVAL_MS + 1000;
    const dueTick = await manager.runScheduledTick();
    assert.equal(dueTick.executed, 1, 'Must execute exactly once after 60 minutes');
    assert.equal(syncCount, 2);

    // Another immediate tick 5 seconds later -> MUST skip again
    nowMs += 5000;
    const afterTick = await manager.runScheduledTick();
    assert.equal(afterTick.executed, 0);
    assert.equal(syncCount, 2);
  });

  // TEST 4: HTTP 429 triggers controlled backoff (Retry-After + max 3 retries + 60-min cooldown)
  await test('4. HTTP 429 triggers controlled backoff (max 3 retries then 60-minute cooldown)', async () => {
    const stateFile = createTempStateFile('test4');
    let nowMs = Date.parse('2026-11-18T10:00:00.000Z');
    const sleepCalls: number[] = [];
    let http429Calls = 0;

    const rateLimiter = new GoogleApiRateLimiter({
      nowFn: () => nowMs,
      sleepFn: async (ms) => {
        sleepCalls.push(ms);
        nowMs += ms;
      },
      minSpacingMs: 0,
      baseBackoffMs: 1000,
      maxInlineRetryDelayMs: 30_000,
      maxRetries: GBP_MAX_AUTO_RETRIES,
      rateLimitCooldownMs: GBP_RATE_LIMIT_COOLDOWN_MS,
      fetchImpl: (async () => {
        http429Calls += 1;
        return new Response(
          JSON.stringify({
            error: {
              code: 429,
              message:
                "Quota exceeded for quota metric 'Requests' and limit 'Requests per minute' of service 'mybusinessaccountmanagement.googleapis.com'.",
            },
          }),
          {
            status: 429,
            headers: {
              'content-type': 'application/json',
              'retry-after': '5', // 5 seconds Retry-After header
            },
          }
        );
      }) as typeof fetch,
    });

    const firstAttempt = await rateLimiter.fetchWithBackoff({
      service: 'mybusinessaccountmanagement',
      url: 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts',
    });

    // 1 initial attempt + 3 automatic retries = 4 total calls, NEVER an infinite loop
    assert.equal(http429Calls, 4, 'Must execute 1 initial attempt + max 3 automatic retries');
    assert.equal(firstAttempt.rateLimited, true);
    assert.equal(firstAttempt.attemptsUsed, 3);
    assert.equal(sleepCalls.length, 3, 'Must sleep 3 times between retries');
    // Respects Retry-After: 5s (5000ms) on retries 0 & 1, exponential 4s < 5s -> 5000ms, retry 2 exp=4000 vs 5000 -> 5000ms
    assert.ok(sleepCalls.every((ms) => ms >= 5000), `Retry-After header (5000ms) must be respected; got ${sleepCalls.join(',')}`);

    // Subsequent call during the 60-minute cooldown MUST NOT touch Google API!
    const blocked = await rateLimiter.fetchWithBackoff({
      service: 'mybusinessaccountmanagement',
      url: 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts',
    });
    assert.equal(blocked.skippedDueToCooldown, true);
    assert.equal(http429Calls, 4, 'Must NOT call Google API while quota cooldown is active');

    // Verify full GbpSyncManager transitions to rate_limited with next_sync_at = now + 60m
    const manager = new GbpSyncManager({
      stateFilePath: stateFile,
      nowFn: () => nowMs,
      sleepFn: async () => {},
      executor: async () => ({
        success: false,
        performanceSynced: false,
        rateLimited: true,
        attemptsUsed: 3,
        errorMessage: GBP_QUOTA_USER_MESSAGE,
      }),
    });

    const res = await manager.onOAuthAuthorized({
      restaurantId: 404,
      ownerUid: 'owner_404',
      restaurantName: 'Paanagam',
      googleAccessToken: 'ya29.token_404',
      googleEmail: 'owner@example.com',
      grantedScope: 'https://www.googleapis.com/auth/business.manage',
      expiresAt: new Date(nowMs + 3 * 3600_000),
      locationIndex: 0,
    });

    assert.equal(res.syncState.sync_status, 'rate_limited');
    assert.equal(res.syncState.status_label, 'Rate Limited');
    assert.equal(res.syncState.retry_count, 3);
    assert.equal(res.syncState.quota_notice, GBP_QUOTA_USER_MESSAGE);
    const nextSyncMs = Date.parse(res.syncState.next_sync_at!);
    assert.equal(nextSyncMs, nowMs + GBP_RATE_LIMIT_COOLDOWN_MS, 'Must back off for 60 minutes after 3 failed 429 retries');
  });

  // TEST 5: Failed sync preserves cached data
  await test('5. Failed sync preserves cached data', async () => {
    const stateFile = createTempStateFile('test5');
    let nowMs = Date.parse('2026-11-18T10:00:00.000Z');
    let shouldFail = false;

    const manager = new GbpSyncManager({
      stateFilePath: stateFile,
      nowFn: () => nowMs,
      sleepFn: async () => {},
      executor: async () => {
        if (shouldFail) {
          return {
            success: false,
            performanceSynced: false,
            rateLimited: true,
            attemptsUsed: 3,
            errorMessage: GBP_QUOTA_USER_MESSAGE,
          };
        }
        return {
          success: true,
          performanceSynced: true,
          accountId: 'accounts/505',
          performanceMetrics: makeSamplePerformance(842, 619, new Date(nowMs).toISOString()),
        };
      },
    });

    await manager.onOAuthAuthorized({
      restaurantId: 505,
      ownerUid: 'owner_505',
      restaurantName: 'Paanagam',
      googleAccessToken: 'ya29.token_505',
      googleEmail: 'owner@example.com',
      grantedScope: 'https://www.googleapis.com/auth/business.manage',
      expiresAt: new Date(nowMs + 4 * 3600_000),
      locationIndex: 0,
    });

    const beforeStatus = manager.getCachedStatusForRestaurant({
      restaurantId: 505,
      ownerUid: 'owner_505',
      restaurantName: 'Paanagam',
    });
    assert.equal(beforeStatus.cached_performance?.searchViewsTotal, 842);
    assert.equal(beforeStatus.cached_performance?.mapsViewsTotal, 619);

    // Advance 61 minutes and simulate a failed 429 sync
    shouldFail = true;
    nowMs += GBP_SYNC_INTERVAL_MS + 60_000;
    await manager.runScheduledTick();

    const afterStatus = manager.getCachedStatusForRestaurant({
      restaurantId: 505,
      ownerUid: 'owner_505',
      restaurantName: 'Paanagam',
    });
    assert.equal(afterStatus.sync_status, 'rate_limited');
    assert.equal(afterStatus.has_cached_performance, true);
    assert.equal(afterStatus.cached_performance?.searchViewsTotal, 842, 'Cached Search Views must be preserved on failure');
    assert.equal(afterStatus.cached_performance?.mapsViewsTotal, 619, 'Cached Maps Views must be preserved on failure');
    assert.equal(afterStatus.last_successful_sync_at, '2026-11-18T10:00:00.000Z', 'Last successful sync timestamp must be preserved');
  });

  // TEST 6: Successful sync updates the last-sync timestamp (and IST formatting)
  await test('6. Successful sync updates the last-sync timestamp in IST', async () => {
    const stateFile = createTempStateFile('test6');
    let nowMs = Date.parse('2026-11-18T10:30:00.000Z'); // 04:00 PM IST

    const manager = new GbpSyncManager({
      stateFilePath: stateFile,
      nowFn: () => nowMs,
      sleepFn: async () => {},
      executor: async () => ({
        success: true,
        performanceSynced: true,
        accountId: 'accounts/606',
        performanceMetrics: makeSamplePerformance(990, 710, new Date(nowMs).toISOString()),
      }),
    });

    const auth = await manager.onOAuthAuthorized({
      restaurantId: 606,
      ownerUid: 'owner_606',
      restaurantName: 'Paanagam',
      googleAccessToken: 'ya29.token_606',
      googleEmail: 'owner@example.com',
      grantedScope: 'https://www.googleapis.com/auth/business.manage',
      expiresAt: new Date(nowMs + 4 * 3600_000),
      locationIndex: 0,
    });

    assert.equal(auth.syncState.sync_status, 'synced');
    assert.equal(auth.syncState.last_successful_sync_at, '2026-11-18T10:30:00.000Z');
    assert.equal(auth.syncState.next_sync_at, '2026-11-18T11:30:00.000Z');
    assert.ok(auth.syncState.last_successful_sync_ist?.includes('IST'), 'Must format last sync in Asia/Kolkata IST');
    assert.ok(auth.syncState.next_sync_ist?.includes('IST'), 'Must format next sync in Asia/Kolkata IST');
    assert.equal(auth.syncState.retry_count, 0);
    assert.equal(auth.syncState.request_lock, false);
    assert.equal(formatIstTimestamp('2026-11-18T10:30:00.000Z')?.includes('04:00'), true);
  });

  // TEST 7: Manual sync respects rate limits (hourly-scheduler-only policy, no manual override)
  await test('7. Manual sync respects rate limits and cannot bypass hourly scheduler policy', async () => {
    const stateFile = createTempStateFile('test7');
    let nowMs = Date.parse('2026-11-18T10:00:00.000Z');
    let executorCalls = 0;

    const manager = new GbpSyncManager({
      stateFilePath: stateFile,
      nowFn: () => nowMs,
      sleepFn: async () => {},
      executor: async () => {
        executorCalls += 1;
        return {
          success: true,
          performanceSynced: true,
          performanceMetrics: makeSamplePerformance(333, 222, new Date(nowMs).toISOString()),
        };
      },
    });

    await manager.onOAuthAuthorized({
      restaurantId: 707,
      ownerUid: 'owner_707',
      restaurantName: 'Paanagam',
      googleAccessToken: 'ya29.token_707',
      googleEmail: 'owner@example.com',
      grantedScope: 'https://www.googleapis.com/auth/business.manage',
      expiresAt: new Date(nowMs + 3600_000),
      locationIndex: 0,
    });
    assert.equal(executorCalls, 1);

    // Attempt 5 manual sync overrides — all MUST be rejected with HTTP 429 and 0 extra upstream calls
    for (let i = 0; i < 5; i += 1) {
      const decision = manager.requestManualSync({
        restaurantId: 707,
        ownerUid: 'owner_707',
        restaurantName: 'Paanagam',
      });
      assert.equal(decision.allowed, false);
      assert.equal(decision.status, 429);
      assert.equal(decision.code, 'HOURLY_SCHEDULER_ONLY');
      assert.equal(decision.syncState.manual_override_allowed, false);
    }
    assert.equal(executorCalls, 1, 'Manual sync attempts must NEVER bypass rate-limit or hourly scheduler policy');
  });

  // TEST 8: Scheduler survives application restarts + expired OAuth token auto-resume
  await test('8. Scheduler survives application restarts and auto-resumes on expired token re-auth', async () => {
    const stateFile = createTempStateFile('test8');
    let nowMs = Date.parse('2026-11-18T10:00:00.000Z');
    let boot1Executions = 0;

    const boot1 = new GbpSyncManager({
      stateFilePath: stateFile,
      nowFn: () => nowMs,
      sleepFn: async () => {},
      executor: async () => {
        boot1Executions += 1;
        return {
          success: true,
          performanceSynced: true,
          accountId: 'accounts/808',
          performanceMetrics: makeSamplePerformance(777, 444, new Date(nowMs).toISOString()),
        };
      },
    });

    await boot1.onOAuthAuthorized({
      restaurantId: 808,
      ownerUid: 'owner_808',
      restaurantName: 'Paanagam',
      googleAccessToken: 'ya29.token_808',
      googleEmail: 'owner@example.com',
      grantedScope: 'https://www.googleapis.com/auth/business.manage',
      expiresAt: new Date(nowMs + 90 * 60_000), // expires in 90 minutes
      locationIndex: 0,
    });
    assert.equal(boot1Executions, 1);

    // Simulate an abrupt server crash while a lock was held
    const profileId = makeDefaultBusinessProfileId(808);
    const acquired = boot1.store.tryAcquireLock(profileId, nowMs + 5000);
    assert.equal(acquired, true);
    assert.equal(boot1.store.get(profileId)?.request_lock, true);

    // --- SIMULATE APPLICATION RESTART (new GbpSyncManager instance reading same stateFile) ---
    let boot2Executions = 0;
    nowMs += 10 * 60_000; // 10 minutes after last successful sync
    const boot2 = new GbpSyncManager({
      stateFilePath: stateFile,
      nowFn: () => nowMs,
      sleepFn: async () => {},
      executor: async () => {
        boot2Executions += 1;
        return {
          success: true,
          performanceSynced: true,
          accountId: 'accounts/808',
          performanceMetrics: makeSamplePerformance(888, 555, new Date(nowMs).toISOString()),
        };
      },
    });

    const recoveredRec = boot2.store.get(profileId);
    assert.ok(recoveredRec, 'Persisted sync record must survive restart');
    assert.equal(recoveredRec.request_lock, false, 'Crashed stale request_lock must be automatically recovered on boot');
    assert.equal(recoveredRec.last_successful_sync_at, '2026-11-18T10:00:00.000Z');
    assert.equal(recoveredRec.cached_performance?.searchViewsTotal, 777, 'Cached metrics must survive restart');

    // Running tick 10 minutes after last sync must NOT fire duplicate sync after restart
    const earlyTick = await boot2.runScheduledTick();
    assert.equal(earlyTick.executed, 0, 'Restarted scheduler must honor persisted next_sync_at');
    assert.equal(boot2Executions, 0);

    // Advance past 60m (now = +61m, token still valid until +90m) -> MUST resume & run 1 sync
    nowMs = Date.parse('2026-11-18T10:00:00.000Z') + 61 * 60_000;
    const resumedTick = await boot2.runScheduledTick();
    assert.equal(resumedTick.executed, 1);
    assert.equal(boot2Executions, 1);
    assert.equal(boot2.store.get(profileId)?.cached_performance?.searchViewsTotal, 888);

    // Advance past token expiry (+130m) -> scheduler MUST pause cleanly without calling Google API
    nowMs = Date.parse('2026-11-18T10:00:00.000Z') + 130 * 60_000;
    const expiredTick = await boot2.runScheduledTick();
    assert.equal(expiredTick.executed, 0, 'Expired OAuth token must pause scheduled API calls');
    assert.equal(expiredTick.pausedExpiredToken, 1);
    assert.equal(boot2.store.get(profileId)?.token_expired, true);
    assert.equal(boot2.store.get(profileId)?.cached_performance?.searchViewsTotal, 888, 'Cached data preserved when token expires');

    // User visits and re-authorizes OAuth -> auto-resumes hourly sync!
    const reAuth = await boot2.onOAuthAuthorized({
      restaurantId: 808,
      ownerUid: 'owner_808',
      restaurantName: 'Paanagam',
      googleAccessToken: 'ya29.fresh_token_808',
      googleEmail: 'owner@example.com',
      grantedScope: 'https://www.googleapis.com/auth/business.manage',
      expiresAt: new Date(nowMs + 3600_000),
      locationIndex: 0,
    });
    assert.equal(reAuth.syncState.token_expired, false, 'Re-authorization must clear token_expired and auto-resume hourly sync');
    assert.equal(reAuth.ranLiveSync, true);
    assert.equal(boot2Executions, 2);
  });

  console.log(`\n🎉 All ${results.length}/8 GBP Synchronization & Rate-Limit Acceptance Tests PASSED!`);
}

runTests().catch((err) => {
  console.error('GBP Sync Test Suite Failed:', err);
  process.exit(1);
});
