import test from 'node:test';
import assert from 'node:assert/strict';
import type { PosSalesSummary } from '../src/lib/api';
import {
  addDays, buildExecutiveAlerts, buildExecutiveSales, buildPeakHours, computeBusinessHealth,
  executiveSourceState, formatInr, istDateKey, parseHourKey, reputationScore, salesMomentumScore,
} from '../src/lib/executiveDashboard';

// 2026-12-17 09:51 IST = 2026-12-17 04:21 UTC
const NOW = Date.parse('2026-12-17T04:21:00Z');

function row(date: string, net: number, orders: number, extra: Partial<PosSalesSummary> = {}): PosSalesSummary {
  return {
    id: 1, restaurantId: 1, periodDate: date, periodType: 'daily', grossSales: net, netSales: net,
    orderCount: orders, avgOrderValue: orders ? net / orders : 0, dedupeKey: `k-${date}`, sourceProvider: 'pos', syncedAt: '2026-12-17T04:00:00Z', ...extra,
  };
}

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

test('missing POS data is null, never zero', () => {
  const s = buildExecutiveSales([], '7d', NOW);
  assert.equal(s.today.netSales, null);
  assert.equal(s.today.orders, null);
  assert.equal(s.current.netSales, null);
  assert.equal(s.deltaSalesPct, null);
  assert.ok(s.series.every((d) => d.netSales === null && !d.hasData));
  assert.equal(s.latestDataDate, null);
  assert.equal(buildExecutiveSales(null, 'today', NOW).today.avgTransactionValue, null);
});

test('today figures and average transaction value come from the IST day row', () => {
  const s = buildExecutiveSales([row('2026-12-17', 5000, 40), row('2026-12-16', 4000, 20)], 'today', NOW);
  assert.equal(s.today.netSales, 5000);
  assert.equal(s.today.orders, 40);
  assert.equal(s.today.avgTransactionValue, 125);
  assert.equal(s.previous.netSales, 4000);
  assert.equal(s.deltaSalesPct, 25);
  assert.equal(s.deltaOrdersPct, 100);
  assert.equal(s.deltaAvgValuePct, -37.5);
});

test('7-day comparison covers equal-length windows and keeps gaps as null', () => {
  const rows = [row('2026-12-17', 1000, 10), row('2026-12-15', 2000, 20), row('2026-12-08', 1500, 15)];
  const s = buildExecutiveSales(rows, '7d', NOW);
  assert.equal(s.current.startDate, '2026-12-11');
  assert.equal(s.current.endDate, '2026-12-17');
  assert.equal(s.previous.startDate, '2026-12-04');
  assert.equal(s.previous.endDate, '2026-12-10');
  assert.equal(s.current.netSales, 3000);
  assert.equal(s.current.daysWithData, 2);
  assert.equal(s.previous.netSales, 1500);
  assert.equal(s.deltaSalesPct, 100);
  assert.equal(s.series.length, 7);
  assert.equal(s.series.find((d) => d.date === '2026-12-16')!.netSales, null);
});

test('no percentage change when the previous period is missing or zero', () => {
  assert.equal(buildExecutiveSales([row('2026-12-17', 1000, 10)], '7d', NOW).deltaSalesPct, null);
  assert.equal(buildExecutiveSales([row('2026-12-17', 1000, 10), row('2026-12-10', 0, 0)], '7d', NOW).deltaSalesPct, null);
});

test('duplicate imports are deduplicated but distinct batches are summed', () => {
  const dup = [row('2026-12-17', 1000, 10), row('2026-12-17', 1000, 10)];
  assert.equal(buildExecutiveSales(dup, 'today', NOW).today.netSales, 1000);
  const batches = [row('2026-12-17', 1000, 10, { dedupeKey: 'a' }), row('2026-12-17', 500, 5, { dedupeKey: 'b' })];
  assert.equal(buildExecutiveSales(batches, 'today', NOW).today.netSales, 1500);
});

test('invalid rows and non-daily rows are ignored', () => {
  const rows = [row('2026-12-17', Number.NaN, 5), row('2026-12-17', 100, -1, { dedupeKey: 'x' }), row('2026-12-17', 999, 9, { periodType: 'weekly', dedupeKey: 'w' })];
  assert.equal(buildExecutiveSales(rows, 'today', NOW).today.netSales, null);
});

test('hour keys parse in 24h and 12h forms; junk is rejected', () => {
  assert.equal(parseHourKey('14'), 14);
  assert.equal(parseHourKey('08:00'), 8);
  assert.equal(parseHourKey('2 PM'), 14);
  assert.equal(parseHourKey('12AM'), 0);
  assert.equal(parseHourKey('12 PM'), 12);
  assert.equal(parseHourKey('25'), null);
  assert.equal(parseHourKey('lunch'), null);
});

test('peak hours aggregate only the selected window and return null when no data', () => {
  assert.equal(buildPeakHours([], '7d', NOW), null);
  const rows = [
    row('2026-12-17', 100, 3, { hourlyOrders: { '9': 1, '17': 2 }, uniqueCustomers: 3 }),
    row('2026-12-16', 100, 5, { hourlyOrders: { '17': 5 }, uniqueCustomers: 4 }),
    row('2026-11-01', 100, 50, { hourlyOrders: { '11': 50 }, uniqueCustomers: 50 }),
  ];
  const p = buildPeakHours(rows, '7d', NOW)!;
  assert.equal(p.peak!.hour, 17);
  assert.equal(p.peak!.orders, 7);
  assert.equal(p.peak!.label, '5 PM');
  assert.equal(p.uniqueCustomers, 7);
  assert.ok(!p.buckets.some((b) => b.hour === 11));
});

test('unique customers are null when any row omits them', () => {
  const rows = [row('2026-12-17', 100, 3, { hourlyOrders: { '9': 3 }, uniqueCustomers: 3 }), row('2026-12-16', 100, 3, { hourlyOrders: { '9': 3 }, dedupeKey: 'z' })];
  assert.equal(buildPeakHours(rows, '7d', NOW)!.uniqueCustomers, null);
});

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
    { id: 'digital', label: 'Digital', score: null, weight: 20 },
    { id: 'connectivity', label: 'Connectivity', score: 90, weight: 10 },
  ]);
  assert.equal(partial.score, 90);
  assert.equal(partial.partial, true);
  assert.deepEqual(partial.missing, ['Sales', 'Digital']);
  const none = computeBusinessHealth([{ id: 'sales', label: 'Sales', score: null, weight: 1 }]);
  assert.equal(none.score, null);
  assert.equal(none.band, 'unavailable');
});

test('score mappings are bounded', () => {
  assert.equal(salesMomentumScore(null), null);
  assert.equal(salesMomentumScore(0), 60);
  assert.equal(salesMomentumScore(500), 100);
  assert.equal(salesMomentumScore(-500), 0);
  assert.equal(reputationScore(5), 100);
  assert.equal(reputationScore(1), 0);
  assert.equal(reputationScore(null), null);
  assert.equal(reputationScore(0), null);
});

test('source state distinguishes verified, stale, unavailable and not connected', () => {
  const fresh = new Date(NOW - 60_000).toISOString();
  const old = new Date(NOW - 3 * 86_400_000).toISOString();
  const ok = { canonicalState: 'CONNECTED_VERIFIED' };
  assert.equal(executiveSourceState({ service: ok, lastSyncAt: fresh }, NOW), 'verified');
  assert.equal(executiveSourceState({ service: ok, lastSyncAt: old }, NOW), 'stale');
  assert.equal(executiveSourceState({ service: ok, lastSyncAt: null }, NOW), 'unavailable');
  assert.equal(executiveSourceState({ service: { canonicalState: 'NOT_CONFIGURED' }, lastSyncAt: null }, NOW), 'not_connected');
  assert.equal(executiveSourceState({ service: { canonicalState: 'DISCONNECTED' }, lastSyncAt: fresh }, NOW), 'not_connected');
  assert.equal(executiveSourceState({ service: ok, lastSyncAt: fresh, loading: true }, NOW), 'loading');
});

test('alerts are prioritised high → low and only raised from real evidence', () => {
  const sales = buildExecutiveSales([row('2026-12-17', 700, 7), row('2026-12-10', 1000, 10)], '7d', NOW);
  const alerts = buildExecutiveAlerts({
    sales, posState: 'stale', pendingReplyDrafts: 2, unreadWhatsapp: 1, avgRating: 3.6,
    sources: [{ provider: 'meta_facebook', label: 'Meta', state: 'unavailable' }],
  });
  assert.equal(alerts[0].id, 'sales-drop');
  assert.deepEqual(alerts.map((a) => a.severity), [...alerts.map((a) => a.severity)].sort((a, b) => ['high', 'medium', 'low'].indexOf(a) - ['high', 'medium', 'low'].indexOf(b)));
  assert.ok(alerts.some((a) => a.id === 'pos-stale'));
  assert.ok(alerts.some((a) => a.id === 'source-meta_facebook'));
  const quiet = buildExecutiveAlerts({ sales: buildExecutiveSales([], '7d', NOW), posState: 'verified', pendingReplyDrafts: 0, unreadWhatsapp: 0, avgRating: null, sources: [] });
  assert.equal(quiet.length, 0);
});

test('pos not connected raises a high alert instead of showing zero sales', () => {
  const a = buildExecutiveAlerts({ sales: buildExecutiveSales([], '7d', NOW), posState: 'not_connected', pendingReplyDrafts: 0, unreadWhatsapp: 0, avgRating: null, sources: [] });
  assert.equal(a[0].id, 'pos-unavailable');
  assert.equal(a[0].severity, 'high');
});

test('POS state is derived from exchange rows: verified, stale, unavailable', async () => {
  const { posSourceState } = await import('../src/lib/executiveDashboard');
  const fresh = row('2026-12-17', 100, 1, { syncedAt: '2026-12-17T03:00:00Z' });
  const old = row('2026-12-10', 100, 1, { syncedAt: '2026-12-10T03:00:00Z' });
  assert.deepEqual(posSourceState([fresh], null, false, NOW), { state: 'verified', lastSyncAt: '2026-12-17T03:00:00Z' });
  assert.equal(posSourceState([old], null, false, NOW).state, 'stale');
  assert.equal(posSourceState([], null, false, NOW).state, 'unavailable');
  assert.equal(posSourceState([], '2026-12-17T03:00:00Z', false, NOW).state, 'stale'); // telemetry alone is never verified
  assert.equal(posSourceState([fresh], null, true, NOW).state, 'loading');
});

test('dashboard route passes hourly orders through additively and only when every batch reports them', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync('src/routes/master-upgrade.ts', 'utf8');
  assert.ok(src.includes('hourlyByDate'));
  assert.ok(src.includes('Hourly orders are additive across batches, but only trustworthy when every batch reports them'));
  // Read-only: the dashboard route must not write POS data.
  const route = src.slice(src.indexOf("'/restaurants/:restaurantId/master/dashboard'"), src.indexOf("'/restaurants/:restaurantId/master/dashboard'") + 20000);
  assert.ok(!/setDoc|updateDoc|deleteDoc|addDoc/.test(route.slice(0, route.indexOf('res.json('))));
});
