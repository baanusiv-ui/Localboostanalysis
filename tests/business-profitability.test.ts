import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeProfitability } from '../src/lib/businessProfitability.ts';
import { decomposeRevenueDrivers } from '../src/lib/businessIntelligence.ts';
import { buildExecutiveSales, type PosSalesSummary } from '../src/lib/executiveDashboard.ts';

test('analyzeProfitability computes exact integer-paise profit and margins for complete fresh inputs', () => {
  const result = analyzeProfitability({
    netRevenuePaise: 100000,
    netCogsPaise: 35000,
    operatingExpensesPaise: 25000,
    complete: true,
    fresh: true,
  });
  assert.equal(result.grossProfitPaise, 65000);
  assert.equal(result.operatingProfitPaise, 40000);
  assert.equal(result.grossMarginPct, 65);
  assert.equal(result.operatingMarginPct, 40);
});

test('analyzeProfitability allows recorded zero COGS/expenses and keeps zero-revenue margins null', () => {
  const zeroRevenue = analyzeProfitability({
    netRevenuePaise: 0,
    netCogsPaise: 0,
    operatingExpensesPaise: 0,
    complete: true,
    fresh: true,
  });
  assert.equal(zeroRevenue.grossProfitPaise, 0);
  assert.equal(zeroRevenue.operatingProfitPaise, 0);
  assert.equal(zeroRevenue.grossMarginPct, null);
  assert.equal(zeroRevenue.operatingMarginPct, null);
});

test('analyzeProfitability fails closed on missing, incomplete, stale, negative, or non-integer inputs', () => {
  const missingExpenses = analyzeProfitability({
    netRevenuePaise: 10000,
    netCogsPaise: 3000,
    operatingExpensesPaise: null,
    complete: true,
    fresh: true,
  });
  assert.equal(missingExpenses.grossProfitPaise, 7000);
  assert.equal(missingExpenses.grossMarginPct, 70);
  assert.equal(missingExpenses.operatingProfitPaise, null);
  assert.equal(missingExpenses.operatingMarginPct, null);

  const cases = [
    { netRevenuePaise: 10000, netCogsPaise: null, operatingExpensesPaise: 1000, complete: true, fresh: true },
    { netRevenuePaise: 10000, netCogsPaise: 3000, operatingExpensesPaise: 1000, complete: false, fresh: true },
    { netRevenuePaise: 10000, netCogsPaise: 3000, operatingExpensesPaise: 1000, complete: true, fresh: false },
    { netRevenuePaise: -100, netCogsPaise: 0, operatingExpensesPaise: 0, complete: true, fresh: true },
    { netRevenuePaise: 100.5, netCogsPaise: 0, operatingExpensesPaise: 0, complete: true, fresh: true },
  ];
  for (const input of cases) {
    const res = analyzeProfitability(input);
    assert.equal(res.grossProfitPaise, null);
    assert.equal(res.operatingProfitPaise, null);
    assert.equal(res.grossMarginPct, null);
    assert.equal(res.operatingMarginPct, null);
  }
});

test('decomposeRevenueDrivers splits net change cleanly and returns null when non-comparable', () => {
  const now = Date.parse('2027-01-03T12:00:00+05:30');
  const row = (periodDate: string, netSales: number, orderCount: number): PosSalesSummary => ({
    id: 1,
    restaurantId: 1,
    periodDate,
    periodType: 'daily',
    grossSales: netSales,
    netSales,
    orderCount,
    avgOrderValue: netSales / orderCount,
    dedupeKey: `pos_candidate_exchange:${periodDate}:r1`,
    sourceProvider: 'pos_candidate_exchange',
    syncedAt: '2027-01-03T06:00:00Z',
  });
  const comparable = buildExecutiveSales([row('2027-01-01', 1000, 10), row('2027-01-02', 1500, 12)], 'yesterday', now);
  const drivers = decomposeRevenueDrivers(comparable);
  assert.ok(drivers);
  assert.equal(drivers.netChangeInr, 500);
  assert.equal(drivers.volumeEffectInr, 200);
  assert.equal(drivers.avgBillEffectInr, 300);

  const missingPrior = buildExecutiveSales([row('2027-01-02', 1500, 12)], 'yesterday', now);
  assert.equal(decomposeRevenueDrivers(missingPrior), null);
});
