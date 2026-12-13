import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDailySalesTrendSeries } from '../src/lib/dailySalesTrend.ts';
import type { PosSalesSummary } from '../src/lib/api.ts';

let nextId = 1;
function makeSummary(overrides: Partial<PosSalesSummary>): PosSalesSummary {
  const id = nextId++;
  return {
    id,
    restaurantId: 1,
    periodDate: '2026-11-20',
    periodType: 'daily',
    grossSales: 10500,
    netSales: 10000,
    taxAmount: 500,
    orderCount: 25,
    avgOrderValue: 420,
    dineInOrders: 15,
    takeawayOrders: 5,
    dedupeKey: `fixture:${id}`,
    sourceProvider: 'Paanagam POS',
    syncedAt: '2026-11-20T22:00:00Z',
    ...overrides,
  };
}

test('Daily Sales Trend: returns clean empty state when no POS sales summaries exist', () => {
  const res = buildDailySalesTrendSeries([], '30d');
  assert.equal(res.hasData, false);
  assert.equal(res.points.length, 0);
  assert.equal(res.avgDailyNetSales, null);
  assert.equal(res.peakDay, null);
  assert.equal(res.deltaPctVsPrior, null);
});

test('Daily Sales Trend: merges same-day entries, computes peak day, average, AOV, and prior-window delta', () => {
  const summaries: PosSalesSummary[] = [
    // Prior 7d window (Nov 7–13)
    makeSummary({ periodDate: '2026-11-10', grossSales: 10500, netSales: 10000, orderCount: 20 }),
    makeSummary({ periodDate: '2026-11-12', grossSales: 10500, netSales: 10000, orderCount: 20 }),
    // Current 7d window (Nov 14–20)
    makeSummary({ periodDate: '2026-11-18', grossSales: 12600, netSales: 12000, orderCount: 30, dineInOrders: 18, takeawayOrders: 6 }),
    // Duplicate date on Nov 20 should merge cleanly
    makeSummary({ periodDate: '2026-11-20', grossSales: 10500, netSales: 10000, orderCount: 25, dineInOrders: 15, takeawayOrders: 5 }),
    makeSummary({ periodDate: '2026-11-20', grossSales: 8400, netSales: 8000, orderCount: 20, dineInOrders: 10, takeawayOrders: 5 }),
  ];

  const res7d = buildDailySalesTrendSeries(summaries, '7d', new Date('2026-11-20T23:59:59Z'));
  assert.equal(res7d.hasData, true);
  assert.equal(res7d.points.length, 2);
  assert.equal(res7d.totalNetSales, 30000);
  assert.equal(res7d.totalGrossSales, 31500);
  assert.equal(res7d.totalOrders, 75);
  assert.equal(res7d.avgDailyNetSales, 15000);
  assert.equal(res7d.avgTicketSize, 420);
  assert.equal(res7d.peakDay?.date, '2026-11-20');
  assert.equal(res7d.peakDay?.netSales, 18000);
  assert.equal(res7d.peakDay?.orderCount, 45);
  // Current 30000 vs prior 20000 => +50%
  assert.equal(res7d.deltaPctVsPrior, 50);

  const nov20 = res7d.points.find((p) => p.date === '2026-11-20');
  assert.ok(nov20);
  assert.equal(nov20.dineInOrders, 25);
  assert.equal(nov20.takeawayOrders, 10);
  assert.equal(nov20.deliveryOrders, null);
});


test('Daily Sales Trend: repeated import key replaces older snapshot and zero net stays zero', () => {
  const initial = makeSummary({dedupeKey:'repeat', grossSales:1000,netSales:900,orderCount:3,syncedAt:'2026-11-20T10:00:00Z'});
  const latest = {...initial,netSales:0,syncedAt:'2026-11-20T11:00:00Z'};
  const res = buildDailySalesTrendSeries([latest,initial,latest], '7d', new Date('2026-11-20T23:59:59Z'));
  assert.equal(res.totalGrossSales,1000);
  assert.equal(res.totalNetSales,0);
  assert.equal(res.totalOrders,3);
});


test('reported refunds retain signed net and unknown channel counts remain unknown', () => {
  const result = buildDailySalesTrendSeries([
    makeSummary({ netSales: -100, grossSales: 0, orderCount: 0, dineInOrders: null, takeawayOrders: null }),
    makeSummary({ netSales: 20, grossSales: 20, orderCount: 1, dineInOrders: 1, takeawayOrders: 0 }),
  ], 'all');
  assert.equal(result.totalNetSales, -80);
  assert.equal(result.points[0].dineInOrders, null);
  assert.equal(result.points[0].takeawayOrders, null);
  assert.equal(result.points[0].deliveryOrders, null);
});
