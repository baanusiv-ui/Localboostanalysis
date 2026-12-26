import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { PosSalesSummary } from '../src/lib/api';
import { canAccessPbosRoute, resolveNavigationTarget, ROUTE_REGISTRY, LEGACY_ROUTE_REDIRECTS } from '../src/config/routeRegistry';
import { parseSyncTimestamp, sourceDataState } from '../src/lib/dataState';
import {
  EXEC_TARGETS, MIN_RATED_REVIEWS, addDays, buildExecutiveAlerts, buildExecutiveSales, buildHourlyTransactions,
  computeBusinessHealth, executiveSourceState, formatInr, isValidDateKey, istDateKey, parseHourKey, periodWindow,
  posSourceState, reputationScore, salesMomentumScore,
} from '../src/lib/executiveDashboard';

// 2026-12-17 09:51 IST = 2026-12-17 04:21 UTC
const NOW = Date.parse('2026-12-17T04:21:00Z');
const FRESH = '2026-12-17T03:00:00Z';

function row(date: string, net: number, orders: number, extra: Partial<PosSalesSummary> = {}): PosSalesSummary {
  return {
    id: 1, restaurantId: 1, periodDate: date, periodType: 'daily', grossSales: net, netSales: net,
    orderCount: orders, avgOrderValue: orders ? net / orders : 0, dedupeKey: `k-${date}`, sourceProvider: 'pos', syncedAt: FRESH, ...extra,
  };
}
/** One valid row per day for [from, to] inclusive. */
function days(from: string, to: string, net = 1000, orders = 10): PosSalesSummary[] {
  const out: PosSalesSummary[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(row(d, net, orders));
  return out;
}

/* ── IST / INR ── */
test('IST business day rolls over at 18:30 UTC, not midnight UTC', () => {
  assert.equal(istDateKey(Date.parse('2026-12-16T18:29:00Z')), '2026-12-16');
  assert.equal(istDateKey(Date.parse('2026-12-16T18:30:00Z')), '2026-12-17');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});
test('INR formatting uses Indian grouping and returns null for missing values', () => {
  assert.equal(formatInr(1234567), '₹12,34,567');
  assert.equal(formatInr(null), null);
  assert.equal(formatInr(undefined), null);
  assert.equal(formatInr(Number.NaN), null);
});
test('date keys must be real calendar dates', () => {
  assert.ok(isValidDateKey('2026-12-17'));
  assert.ok(isValidDateKey('2028-02-29'));
  for (const bad of ['2026-02-31', '2026-13-01', '2026-12-1', '17-12-2026', '', null, 20261217]) assert.equal(isValidDateKey(bad), false);
});

/* ── Windows, coverage, comparison ── */
test('multi-day periods cover completed days only; today is its own provisional window', () => {
  assert.deepEqual(periodWindow('7d', NOW), { startDate: '2026-12-10', endDate: '2026-12-16', days: 7, provisional: false });
  assert.deepEqual(periodWindow('today', NOW), { startDate: '2026-12-17', endDate: '2026-12-17', days: 1, provisional: true });
});
test('missing POS data is null, never zero', () => {
  const s = buildExecutiveSales([], '7d', NOW);
  assert.equal(s.today.netSales, null);
  assert.equal(s.current.netSales, null);
  assert.equal(s.current.coverage, 0);
  assert.equal(s.comparable, false);
  assert.equal(s.deltaSalesPct, null);
  assert.ok(s.series.every((d) => d.netSales === null && !d.hasData));
  assert.equal(buildExecutiveSales(null, 'today', NOW).today.avgTransactionValue, null);
});
test("today's figures come from the IST day row and are marked provisional", () => {
  const s = buildExecutiveSales([row('2026-12-17', 5000, 40), row('2026-12-16', 4000, 20)], 'today', NOW);
  assert.equal(s.today.netSales, 5000);
  assert.equal(s.today.orders, 40);
  assert.equal(s.today.avgTransactionValue, 125);
  assert.equal(s.today.provisional, true);
  assert.equal(s.current.provisional, true);
});
test('a day in progress is never compared with a full day', () => {
  const s = buildExecutiveSales([row('2026-12-17', 5000, 40), row('2026-12-16', 4000, 20)], 'today', NOW);
  assert.equal(s.comparable, false);
  assert.equal(s.deltaSalesPct, null);
  assert.match(s.comparisonNote!, /still in progress/);
});
test('7-day comparison needs both periods fully covered, and excludes today', () => {
  const rows = [...days('2026-12-03', '2026-12-09', 1000, 10), ...days('2026-12-10', '2026-12-16', 1500, 10), row('2026-12-17', 99999, 1)];
  const s = buildExecutiveSales(rows, '7d', NOW);
  assert.equal(s.current.startDate, '2026-12-10');
  assert.equal(s.current.endDate, '2026-12-16');
  assert.equal(s.previous.startDate, '2026-12-03');
  assert.equal(s.current.netSales, 10500); // today's 99999 excluded
  assert.equal(s.current.complete, true);
  assert.equal(s.comparable, true);
  assert.equal(s.comparisonNote, null);
  assert.equal(s.deltaSalesPct, 50);
  assert.equal(s.deltaOrdersPct, 0);
  assert.equal(s.deltaAvgValuePct, 50);
});
test('incomplete coverage on either side withholds every delta and says why', () => {
  const missingCurrentDay = [...days('2026-12-03', '2026-12-09'), ...days('2026-12-10', '2026-12-16').filter((r) => r.periodDate !== '2026-12-12')];
  const a = buildExecutiveSales(missingCurrentDay, '7d', NOW);
  assert.equal(a.current.daysWithData, 6);
  assert.equal(a.current.coverage, 0.86);
  assert.equal(a.current.complete, false);
  assert.equal(a.comparable, false);
  assert.equal(a.deltaSalesPct, null);
  assert.equal(a.deltaOrdersPct, null);
  assert.equal(a.deltaAvgValuePct, null);
  assert.match(a.comparisonNote!, /6 of 7 days.*7 of 7/);
  assert.equal(a.current.netSales, 6000); // totals still shown, as partial
  const missingPrevious = buildExecutiveSales(days('2026-12-10', '2026-12-16'), '7d', NOW);
  assert.equal(missingPrevious.comparable, false);
  assert.match(missingPrevious.comparisonNote!, /0 of 7/);
});
test('no percentage change when the previous period total is zero', () => {
  const rows = [...days('2026-12-03', '2026-12-09', 0, 0), ...days('2026-12-10', '2026-12-16')];
  const s = buildExecutiveSales(rows, '7d', NOW);
  assert.equal(s.comparable, true);
  assert.equal(s.deltaSalesPct, null);
});
test('duplicate imports are deduplicated but distinct batches are summed', () => {
  assert.equal(buildExecutiveSales([row('2026-12-17', 1000, 10), row('2026-12-17', 1000, 10)], 'today', NOW).today.netSales, 1000);
  const batches = [row('2026-12-17', 1000, 10, { dedupeKey: 'a' }), row('2026-12-17', 500, 5, { dedupeKey: 'b' })];
  assert.equal(buildExecutiveSales(batches, 'today', NOW).today.netSales, 1500);
});

/* ── Malformed / future records ── */
test('malformed, future-dated and future-stamped rows never affect any metric', () => {
  const bad = [
    row('2026-12-17', Number.NaN, 5, { dedupeKey: '1' }),
    row('2026-12-17', 100, -1, { dedupeKey: '2' }),
    row('2026-12-17', 100, 1.5, { dedupeKey: '3' }),
    row('2026-12-17', -50, 1, { dedupeKey: '4' }),
    row('2026-12-17', 500, 0, { dedupeKey: '5' }), // revenue with no transactions
    row('2026-12-18', 999, 9, { dedupeKey: '6' }), // future business day
    row('2026-02-31', 999, 9, { dedupeKey: '7' }), // not a real date
    row('2026-12-17', 100, 1, { dedupeKey: '8', syncedAt: '2026-12-20T00:00:00Z' }), // future timestamp
    row('2026-12-17', 100, 1, { dedupeKey: '9', syncedAt: 'not-a-date' }),
    row('2026-12-17', 100, 1, { dedupeKey: '10', syncedAt: '' }),
    row('2026-12-17', 999, 9, { dedupeKey: '11', periodType: 'weekly' }),
  ];
  const s = buildExecutiveSales(bad, 'today', NOW);
  assert.equal(s.today.netSales, null);
  assert.equal(s.latestDataDate, null);
  assert.equal(s.rejectedRows, 10); // the weekly row is simply not a daily record
  assert.equal(posSourceState(bad, false, NOW).state, 'unavailable');
});
test('a valid row beside bad ones still counts and the bad ones are counted', () => {
  const s = buildExecutiveSales([row('2026-12-17', 700, 7), row('2026-12-16', 100, 1, { dedupeKey: 'x', syncedAt: '2027-01-01T00:00:00Z' })], 'today', NOW);
  assert.equal(s.today.netSales, 700);
  assert.equal(s.rejectedRows, 1);
});

/* ── Hourly transactions ── */
test('hour keys parse in 24h and 12h forms; junk is rejected', () => {
  assert.equal(parseHourKey('14'), 14);
  assert.equal(parseHourKey('08:00'), 8);
  assert.equal(parseHourKey('2 PM'), 14);
  assert.equal(parseHourKey('12AM'), 0);
  assert.equal(parseHourKey('12 PM'), 12);
  for (const bad of ['25', '14:30', 'lunch', '', '13 PM', '0 AM']) assert.equal(parseHourKey(bad), null, bad);
});
test('hourly transactions: peak, labels, complete flag, window restriction', () => {
  const rows = [
    row('2026-12-16', 100, 7, { hourlyOrders: { '9': 1, '17': 6 } }),
    row('2026-12-15', 100, 5, { hourlyOrders: { '17': 5 } }),
    row('2026-11-01', 100, 50, { hourlyOrders: { '11': 50 } }), // outside window
  ];
  const h = buildHourlyTransactions(rows, '7d', NOW)!;
  assert.equal(h.peak!.hour, 17);
  assert.equal(h.peak!.transactions, 11);
  assert.equal(h.peak!.label, '5 PM');
  assert.ok(!h.buckets.some((b) => b.hour === 11));
  assert.equal(h.complete, false); // 2 of 7 days
  assert.equal(h.daysWithHourly, 2);
  assert.equal(h.days, 7);
});
test('hourly is complete only when every day has valid figures that add up to its bills', () => {
  const full = days('2026-12-10', '2026-12-16', 1000, 10).map((r) => ({ ...r, hourlyOrders: { '9': 4, '17': 6 } }));
  assert.equal(buildHourlyTransactions(full, '7d', NOW)!.complete, true);
  const short = full.map((r, i) => (i === 0 ? { ...r, hourlyOrders: { '9': 4, '17': 5 } } : r)); // 9 of 10 bills
  assert.equal(buildHourlyTransactions(short, '7d', NOW)!.complete, false);
});
test('invalid hourly data is discarded, never partially used', () => {
  const dupKeys = row('2026-12-16', 100, 10, { hourlyOrders: { '9': 5, '09:00': 5 } });
  const fractional = row('2026-12-15', 100, 10, { hourlyOrders: { '9': 2.5 } });
  const negative = row('2026-12-14', 100, 10, { hourlyOrders: { '9': -1 } });
  const junkKey = row('2026-12-13', 100, 10, { hourlyOrders: { lunch: 3 } });
  const tooMany = row('2026-12-12', 100, 5, { hourlyOrders: { '9': 9 } }); // more hourly bills than bills
  const empty = row('2026-12-11', 100, 5, { hourlyOrders: {} });
  assert.equal(buildHourlyTransactions([dupKeys, fractional, negative, junkKey, tooMany, empty], '7d', NOW), null);
});
test('hourly figures from a batch without hourly data make the day incomplete, not complete', () => {
  const rows = [
    row('2026-12-16', 1000, 10, { dedupeKey: 'a', hourlyOrders: { '9': 5 } }),
    row('2026-12-16', 1000, 10, { dedupeKey: 'b' }),
  ];
  assert.equal(buildHourlyTransactions(rows, '7d', NOW), null);
});

/* ── Health score ── */
test('health score renormalises over available pillars and never treats missing as 0', () => {
  const full = computeBusinessHealth([
    { id: 'sales', label: 'Sales', score: 80, weight: 40 },
    { id: 'reputation', label: 'Reputation', score: 100, weight: 30 },
    { id: 'digital', label: 'Digital', score: 60, weight: 20 },
    { id: 'connectivity', label: 'Connectivity', score: 50, weight: 10 },
  ]);
  assert.equal(full.score, 79);
  assert.equal(full.band, 'healthy');
  assert.equal(full.partial, false);
  const partial = computeBusinessHealth([
    { id: 'sales', label: 'Sales', score: null, weight: 40 },
    { id: 'reputation', label: 'Reputation', score: 90, weight: 30 },
    { id: 'digital', label: 'Digital', score: 70, weight: 20 },
    { id: 'connectivity', label: 'Connectivity', score: 90, weight: 10 },
  ]);
  assert.equal(partial.partial, true);
  assert.deepEqual(partial.missing, ['Sales']);
  assert.equal(partial.insufficient, false);
});
test('health score is withheld with fewer than two business pillars, however good they look', () => {
  const one = computeBusinessHealth([
    { id: 'sales', label: 'Sales', score: null, weight: 35 },
    { id: 'reputation', label: 'Reputation', score: 100, weight: 25 },
    { id: 'digital', label: 'Digital', score: null, weight: 25 },
    { id: 'connectivity', label: 'Connectivity', score: 100, weight: 15 },
  ]);
  assert.equal(one.score, null);
  assert.equal(one.band, 'unavailable');
  assert.equal(one.insufficient, true);
  const onlyConn = computeBusinessHealth([{ id: 'connectivity', label: 'Connectivity', score: 0, weight: 1 }]);
  assert.equal(onlyConn.score, null);
});
test('score mappings are bounded; reputation needs enough rated reviews', () => {
  assert.equal(salesMomentumScore(null), null);
  assert.equal(salesMomentumScore(0), 60);
  assert.equal(salesMomentumScore(500), 100);
  assert.equal(salesMomentumScore(-500), 0);
  assert.equal(reputationScore(5, MIN_RATED_REVIEWS), 100);
  assert.equal(reputationScore(1, 50), 0);
  assert.equal(reputationScore(5, MIN_RATED_REVIEWS - 1), null);
  assert.equal(reputationScore(5, null), null);
  assert.equal(reputationScore(null, 50), null);
  assert.equal(reputationScore(6, 50), null);
  assert.equal(reputationScore(0, 50), null);
});

/* ── Freshness / source state ── */
test('future and malformed sync timestamps are rejected', () => {
  assert.equal(parseSyncTimestamp('2026-12-17T03:00:00Z', NOW), Date.parse('2026-12-17T03:00:00Z'));
  assert.equal(parseSyncTimestamp('2026-12-17T04:23:00Z', NOW), Date.parse('2026-12-17T04:23:00Z')); // within skew
  assert.equal(parseSyncTimestamp('2026-12-17T05:00:00Z', NOW), null);
  assert.equal(parseSyncTimestamp('garbage', NOW), null);
  assert.equal(parseSyncTimestamp('', NOW), null);
  assert.equal(parseSyncTimestamp(undefined, NOW), null);
  assert.equal(sourceDataState({ canonicalState: 'CONNECTED_VERIFIED', lastSyncAt: '2027-01-01T00:00:00Z' }, NOW), 'unavailable');
});
test('source state distinguishes verified, stale, unavailable and not connected', () => {
  const fresh = new Date(NOW - 60_000).toISOString();
  const old = new Date(NOW - 3 * 86_400_000).toISOString();
  const ok = { canonicalState: 'CONNECTED_VERIFIED' };
  assert.equal(executiveSourceState({ service: ok, lastSyncAt: fresh }, NOW), 'verified');
  assert.equal(executiveSourceState({ service: ok, lastSyncAt: old }, NOW), 'stale');
  assert.equal(executiveSourceState({ service: ok, lastSyncAt: null }, NOW), 'unavailable');
  assert.equal(executiveSourceState({ service: { canonicalState: 'DEGRADED' }, lastSyncAt: fresh }, NOW), 'stale'); // unverified is never verified
  assert.equal(executiveSourceState({ service: undefined, lastSyncAt: fresh }, NOW), 'stale');
  assert.equal(executiveSourceState({ service: { canonicalState: 'NOT_CONFIGURED' }, lastSyncAt: null }, NOW), 'not_connected');
  assert.equal(executiveSourceState({ service: { canonicalState: 'DISCONNECTED' }, lastSyncAt: fresh }, NOW), 'not_connected');
  assert.equal(executiveSourceState({ service: ok, lastSyncAt: fresh, loading: true }, NOW), 'loading');
});
test('POS state comes from sales rows only: fresh telemetry cannot validate stale sales', () => {
  const stale = row('2026-12-10', 100, 1, { syncedAt: '2026-12-10T03:00:00Z' });
  const fresh = row('2026-12-17', 100, 1, { syncedAt: FRESH });
  assert.deepEqual(posSourceState([fresh], false, NOW), { state: 'verified', lastSyncAt: '2026-12-17T03:00:00.000Z' });
  assert.equal(posSourceState([stale], false, NOW).state, 'stale');
  assert.equal(posSourceState([], false, NOW).state, 'unavailable');
  assert.equal(posSourceState([fresh], true, NOW).state, 'loading');
  assert.equal(posSourceState.length <= 3, true); // no telemetry parameter exists to be misused
});

/* ── Alerts ── */
test('alerts are prioritised high → low and only raised from real evidence', () => {
  const rows = [...days('2026-12-03', '2026-12-09', 1000, 10), ...days('2026-12-10', '2026-12-16', 700, 10)];
  const sales = buildExecutiveSales(rows, '7d', NOW);
  assert.equal(sales.deltaSalesPct, -30);
  const alerts = buildExecutiveAlerts({
    sales, posState: 'stale', pendingReplyDrafts: 2, unreadWhatsapp: 1, avgRating: 3.6, ratedReviewCount: 20,
    sources: [{ provider: 'meta_facebook', label: 'Meta', state: 'unavailable' }],
  });
  assert.ok(!alerts.some(a => a.id === 'sales-drop'));
  assert.equal(buildExecutiveAlerts({ sales, posState: 'verified', pendingReplyDrafts: 0, unreadWhatsapp: 0, avgRating: null, sources: [] })[0].id, 'sales-drop');
  const order = ['high', 'medium', 'low'];
  assert.deepEqual(alerts.map((a) => order.indexOf(a.severity)), alerts.map((a) => order.indexOf(a.severity)).sort((a, b) => a - b));
  assert.ok(alerts.some((a) => a.id === 'pos-stale'));
  assert.ok(alerts.some((a) => a.id === 'rating-low'));
  assert.ok(alerts.some((a) => a.id === 'source-meta_facebook'));
});
test('no sales-drop alert from incomplete periods; no rating alert from too few reviews', () => {
  const partial = buildExecutiveSales([...days('2026-12-03', '2026-12-09', 1000, 10), ...days('2026-12-10', '2026-12-12', 100, 10)], '7d', NOW);
  const a = buildExecutiveAlerts({ sales: partial, posState: 'verified', pendingReplyDrafts: 0, unreadWhatsapp: 0, avgRating: 2.0, ratedReviewCount: 3, sources: [] });
  assert.equal(a.length, 0);
  const none = buildExecutiveAlerts({ sales: buildExecutiveSales([], '7d', NOW), posState: 'verified', pendingReplyDrafts: 0, unreadWhatsapp: 0, avgRating: null, sources: [] });
  assert.equal(none.length, 0);
});
test('rejected POS records raise a visible alert; POS not connected is a high alert', () => {
  const sales = buildExecutiveSales([row('2026-12-18', 1, 1)], '7d', NOW);
  const a = buildExecutiveAlerts({ sales, posState: 'not_connected', pendingReplyDrafts: 0, unreadWhatsapp: 0, avgRating: null, sources: [] });
  assert.equal(a[0].id, 'pos-unavailable');
  assert.ok(a.some((x) => x.id === 'pos-rejected'));
});

/* ── Navigation ── */
test('every drill-down target is a direct, retained registry route (no legacy redirects)', () => {
  for (const [name, t] of Object.entries(EXEC_TARGETS)) {
    const id = `${t.section}:${t.subTab}`;
    assert.ok(ROUTE_REGISTRY[id], `${name} → ${id} is not in ROUTE_REGISTRY`);
    assert.ok(!Object.prototype.hasOwnProperty.call(LEGACY_ROUTE_REDIRECTS, id), `${name} → ${id} is a legacy route`);
    assert.deepEqual(resolveNavigationTarget(t.section, t.subTab), { section: t.section, subTab: t.subTab }, `${name} must resolve to itself`);
  }
});
test('RBAC: unknown and customer roles get no drill-downs; owner gets all', () => {
  for (const t of Object.values(EXEC_TARGETS)) {
    assert.equal(canAccessPbosRoute('owner', resolveNavigationTarget(t.section, t.subTab)), true, `owner ${t.section}:${t.subTab}`);
    assert.equal(canAccessPbosRoute(undefined, resolveNavigationTarget(t.section, t.subTab)), false);
    assert.equal(canAccessPbosRoute('customer', resolveNavigationTarget(t.section, t.subTab)), false);
  }
  assert.equal(canAccessPbosRoute('manager', resolveNavigationTarget('ai_advisor', 'advisor_brief')), false); // owner-only
});

/* ── Server projection (static) ── */
test('dashboard route validates POS rows and stays read-only', () => {
  const src = fs.readFileSync('src/routes/master-upgrade.ts', 'utf8');
  for (const needle of ['isValidDateKey(periodDate)', 'periodDate > todayIst', 'poisonedDates', 'seenHours', 'Number.isSafeInteger(Number(v))']) {
    assert.ok(src.includes(needle), `route is missing: ${needle}`);
  }
  const start = src.indexOf("'/restaurants/:restaurantId/master/dashboard'");
  const route = src.slice(start, src.indexOf('res.json(', start));
  assert.ok(!/\bsetDoc\(|\bpatchDoc\(|updateDoc|deleteDoc|addDoc|nextNumericId\(/.test(route), 'dashboard route must not write');
});

test('Yesterday uses the previous completed IST day, never today', () => {
  assert.deepEqual(periodWindow('yesterday', NOW), { startDate: '2026-12-16', endDate: '2026-12-16', days: 1, provisional: false });
  const sales = buildExecutiveSales([row('2026-12-15', 100, 2), row('2026-12-16', 80, 2), row('2026-12-17', 9000, 10)], 'yesterday', NOW);
  assert.equal(sales.current.netSales, 80);
  assert.equal(sales.previous.netSales, 100);
  assert.equal(sales.deltaSalesPct, -20);
});
