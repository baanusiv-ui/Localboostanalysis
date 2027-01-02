import assert from 'node:assert/strict';
import test from 'node:test';
import { validateOwnerTarget, buildTargetAuditEvent } from '../src/lib/ownerTargets.ts';
import { paginateDateRange } from '../src/lib/executivePosExchange.ts';

test('validateOwnerTarget accepts valid integer-paise target and fails closed on invalid inputs', () => {
  const valid = validateOwnerTarget({
    organizationId: 'org_paanagam',
    outletId: 'valayapatty',
    periodKind: 'monthly',
    effectiveFrom: '2027-01-01',
    revenueTargetPaise: 50000000,
    operatingProfitTargetPaise: 10000000,
    foodCostTargetPct: 33.33,
    approvedBy: 'owner@paanagam',
    note: 'Q1 FY27 target',
  });
  assert.equal(valid.revenueTargetPaise, 50000000);
  assert.equal(valid.foodCostTargetPct, 33.33);

  assert.throws(() => validateOwnerTarget({ ...valid, revenueTargetPaise: 0 }));
  assert.throws(() => validateOwnerTarget({ ...valid, revenueTargetPaise: -100 }));
  assert.throws(() => validateOwnerTarget({ ...valid, revenueTargetPaise: 100.5 }));
  assert.throws(() => validateOwnerTarget({ ...valid, approvedBy: '' }));
  assert.throws(() => validateOwnerTarget({ ...valid, periodKind: 'yearly' }));
  assert.throws(() => validateOwnerTarget({ ...valid, effectiveFrom: '2027-02-30' }));
});

test('buildTargetAuditEvent distinguishes created vs superseded targets', () => {
  const target = validateOwnerTarget({
    organizationId: 'org_paanagam',
    outletId: 'valayapatty',
    periodKind: 'daily',
    effectiveFrom: '2027-01-02',
    revenueTargetPaise: 1500000,
    operatingProfitTargetPaise: null,
    foodCostTargetPct: 33,
    approvedBy: 'owner@paanagam',
  });
  const created = buildTargetAuditEvent(target, null, '2027-01-02T09:00:00Z', 'Initial approval');
  assert.equal(created.action, 'created');
  const updated = buildTargetAuditEvent(target, 1200000, '2027-01-02T10:00:00Z', 'Revised Q1');
  assert.equal(updated.action, 'superseded');
  assert.equal(updated.previousRevenueTargetPaise, 1200000);
});

test('paginateDateRange splits >62 day ranges cleanly with zero gaps or duplicates', () => {
  const pages90 = paginateDateRange('2026-10-01', '2026-12-29'); // 90 days inclusive
  assert.equal(pages90.length, 2);
  assert.equal(pages90[0].days.length, 62);
  assert.equal(pages90[1].days.length, 28);
  const all = pages90.flatMap((p) => p.days);
  assert.equal(all.length, 90);
  assert.equal(new Set(all).size, 90);
  assert.equal(all[0], '2026-10-01');
  assert.equal(all[89], '2026-12-29');

  assert.throws(() => paginateDateRange('2026-12-29', '2026-10-01'));
  assert.throws(() => paginateDateRange('2026-10-01', '2026-12-29', 63));
  assert.throws(() => paginateDateRange('2026-02-30', '2026-03-05'));
});
