import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeProfitability } from '../src/lib/businessProfitability.ts';
import { aggregatePeriodCosts, analyzeBusinessPeriod, decomposeRevenueDrivers } from '../src/lib/businessIntelligence.ts';
import { validateCandidateFinancials, type CandidateFinancialsByDay } from '../src/lib/candidateFinancials.ts';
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

test('validateCandidateFinancials enforces exact post-refund ledger schema and prevents extra fields', () => {
  assert.equal(validateCandidateFinancials(null), null);
  assert.equal(validateCandidateFinancials(undefined), null);
  const valid = validateCandidateFinancials({
    netCogsPaise: 30000,
    operatingExpensesPaise: 15000,
    wastageCostPaise: 2500,
    reportingComplete: true,
    sourceFresh: true,
    basis: 'post_refund_ledger_only',
  });
  assert.deepEqual(valid, {
    netCogsPaise: 30000,
    operatingExpensesPaise: 15000,
    wastageCostPaise: 2500,
    reportingComplete: true,
    sourceFresh: true,
    basis: 'post_refund_ledger_only',
  });

  // Wrong basis (e.g. gross purchases) rejected
  assert.throws(() => validateCandidateFinancials({
    netCogsPaise: 30000, operatingExpensesPaise: 15000, wastageCostPaise: 2500,
    reportingComplete: true, sourceFresh: true, basis: 'gross_purchases',
  }));
  // Extra fields (e.g. capitalTransferPaise) rejected
  assert.throws(() => validateCandidateFinancials({
    netCogsPaise: 30000, operatingExpensesPaise: 15000, wastageCostPaise: 2500,
    reportingComplete: true, sourceFresh: true, basis: 'post_refund_ledger_only',
    capitalTransferPaise: 50000,
  }));
  // Negative cost rejected
  assert.throws(() => validateCandidateFinancials({
    netCogsPaise: -1, operatingExpensesPaise: 0, wastageCostPaise: 0,
    reportingComplete: true, sourceFresh: true, basis: 'post_refund_ledger_only',
  }));
});

test('analyzeBusinessPeriod wires verified POS financials, handles operating losses, and fails closed on stale/incomplete days', () => {
  const now = Date.parse('2027-01-03T12:00:00+05:30');
  const row = (periodDate: string, netSales: number, orderCount: number): PosSalesSummary => ({
    id: 1, restaurantId: 1, periodDate, periodType: 'daily',
    grossSales: netSales, netSales, orderCount, avgOrderValue: netSales / orderCount,
    dedupeKey: `pos_candidate_exchange:${periodDate}:r1`,
    sourceProvider: 'pos_candidate_exchange',
    syncedAt: '2027-01-03T06:00:00Z',
  });
  const fin = (day: string, netCogsPaise: number, operatingExpensesPaise: number, wastageCostPaise: number, reportingComplete = true, sourceFresh = true): CandidateFinancialsByDay => ({
    day, revision: 1, publishedAt: '2027-01-03T06:00:00Z',
    financials: { netCogsPaise, operatingExpensesPaise, wastageCostPaise, reportingComplete, sourceFresh, basis: 'post_refund_ledger_only' },
  });

  // Profitable day: revenue 1000.00 (100000p), COGS 350.00 (35000p), wastage 60.00 (6000p), opex 250.00 (25000p)
  // Gross = 100000 - 35000 = 65000 (65%); Operating = 65000 - 6000 - 25000 = 34000 (34%) — wastage deducted EXACTLY ONCE
  const profit = analyzeBusinessPeriod([row('2027-01-02', 1000, 10)], 'yesterday', now, true, [fin('2027-01-02', 35000, 25000, 6000)]);
  assert.equal(profit.profitability.grossProfitPaise, 65000);
  assert.equal(profit.profitability.operatingProfitPaise, 34000);
  assert.equal(profit.profitability.grossMarginPct, 65);
  assert.equal(profit.profitability.operatingMarginPct, 34);
  assert.equal(profit.costs.wastageCostPaise, 6000);

  // Operating loss: revenue 1000.00, COGS 600.00, opex 700.00 -> gross +400, operating -300 (-30%)
  const loss = analyzeBusinessPeriod([row('2027-01-02', 1000, 10)], 'yesterday', now, true, [fin('2027-01-02', 60000, 70000, 0)]);
  assert.equal(loss.profitability.grossProfitPaise, 40000);
  assert.equal(loss.profitability.operatingProfitPaise, -30000);
  assert.equal(loss.profitability.operatingMarginPct, -30);

  // Incomplete or stale -> fail closed
  const incomplete = aggregatePeriodCosts(['2027-01-02'], [fin('2027-01-02', 35000, 25000, 0, false, true)]);
  assert.equal(incomplete.netCogsPaise, null);
  assert.equal(incomplete.operatingExpensesPaise, null);
  const stale = analyzeBusinessPeriod([row('2027-01-02', 1000, 10)], 'yesterday', now, false, [fin('2027-01-02', 35000, 25000, 0, true, true)]);
  assert.equal(stale.profitability.grossProfitPaise, null);
  assert.equal(stale.profitability.operatingProfitPaise, null);
});
