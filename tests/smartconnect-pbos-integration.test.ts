import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getLatestSmartConnectSnapshot,
  ingestSmartConnectSync,
  SmartConnectOfflineSyncQueue,
} from '../server/services/smartConnectAdapter.ts';

test('SmartConnect PBOS adapter enforces tenant isolation, deduplication, and stale detection', () => {
  const initial = getLatestSmartConnectSnapshot(1, 'valayapatty-main');
  assert.equal(initial.status, 'unavailable');

  // Cross-outlet payload rejected
  assert.throws(() => {
    ingestSmartConnectSync(1, 'valayapatty-main', { outletId: 'other-outlet', entriesToday: 5 }, 'k1');
  }, /Forbidden/);

  // Valid sync accepted
  const freshIso = new Date().toISOString();
  const res1 = ingestSmartConnectSync(
    1,
    'valayapatty-main',
    {
      outletId: 'valayapatty-main',
      entriesToday: 14,
      exitsToday: 11,
      estimatedLiveOccupancy: 3,
      peakHour: '17:00',
      wifiRegistrations: 6,
      generatedAt: freshIso,
    },
    'sync-key-1'
  );
  assert.equal(res1.accepted, true);
  assert.equal(res1.duplicate, false);

  // Duplicate idempotencyKey rejected cleanly
  const res2 = ingestSmartConnectSync(
    1,
    'valayapatty-main',
    { outletId: 'valayapatty-main', entriesToday: 99, generatedAt: freshIso },
    'sync-key-1'
  );
  assert.equal(res2.duplicate, true);
  assert.equal(res2.snapshot.entriesToday, 14);

  // Stale detection when generatedAt is older than maxStaleMs
  const staleSnap = getLatestSmartConnectSnapshot(1, 'valayapatty-main', -1);
  assert.equal(staleSnap.status, 'stale');
});

test('SmartConnectOfflineSyncQueue deduplicates and preserves tenant isolation', () => {
  const queue = new SmartConnectOfflineSyncQueue();
  const sample = getLatestSmartConnectSnapshot(1, 'valayapatty-main');
  assert.equal(queue.enqueue('evt-1', 'tenant-a', sample), true);
  assert.equal(queue.enqueue('evt-1', 'tenant-a', sample), false);
  assert.equal(queue.listPending('tenant-a',sample.outletId).length, 1);
  assert.equal(queue.listPending('tenant-b',sample.outletId).length, 0);
  assert.equal(queue.enqueue('evt-1','tenant-b',sample),true);
  assert.equal(queue.enqueue('evt-1','tenant-a',{...sample,outletId:'another'}),true);
  queue.markSynced('evt-1','tenant-a',sample.outletId);
  assert.equal(queue.listPending('tenant-b',sample.outletId).length,1);
  assert.equal(queue.listPending('tenant-a','another').length,1);
  assert.equal(queue.listPending('tenant-a',sample.outletId).length, 0);
});


import { readFileSync } from 'node:fs';
import { hasPbosPermission } from '../src/lib/pbos-rbac.ts';

test('SmartConnect sync write requires governance, not dashboard read permission', () => {
  const routes = readFileSync(new URL('../src/routes/pbos.ts', import.meta.url), 'utf8');
  assert.match(routes, /pbosProtectedRouter\.post\('\/smartconnect\/sync',\s*requirePbosPermission\('settings:governance'\)/);
  assert.match(routes, /pbosProtectedRouter\.get\('\/smartconnect\/summary',\s*requirePbosPermission\('executive_dashboard:read'\)/);
  assert.equal(hasPbosPermission('viewer', 'executive_dashboard:read'), true);
  assert.equal(hasPbosPermission('viewer', 'settings:governance'), false);
  assert.equal(hasPbosPermission('owner', 'settings:governance'), true);
  assert.equal(hasPbosPermission('administrator', 'settings:governance'), true);
});


test('SmartConnect rejects cross-outlet duplicates and never marks invalid timestamps fresh', () => {
  const outletId = 'freshness-test';
  for (const [key, generatedAt] of [
    ['invalid', 'not-a-date'],
    ['future', new Date(Date.now() + 3_600_000).toISOString()],
    ['old', new Date(Date.now() - 3_600_000).toISOString()],
  ]) {
    const result = ingestSmartConnectSync(91, outletId, { outletId, generatedAt, entriesToday: 4 }, key);
    assert.equal(result.snapshot.status, 'stale');
    assert.equal(getLatestSmartConnectSnapshot(91, outletId).status, 'stale');
  }
  assert.throws(() => ingestSmartConnectSync(91, outletId, { outletId: 'wrong-outlet' }, 'old'), /Forbidden/);
});
