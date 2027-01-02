import { buildExecutiveSales, type ExecutivePeriod, type PosSalesSummary } from './executiveDashboard.ts';
import { analyzeProfitability } from './businessProfitability.ts';
import type { CandidateFinancialsByDay } from './candidateFinancials.ts';

export type RevenueDrivers = {
  netChangeInr: number;
  volumeEffectInr: number;
  avgBillEffectInr: number;
};

export type AggregatedPeriodCosts = {
  netCogsPaise: number | null;
  operatingExpensesPaise: number | null;
  wastageCostPaise: number | null;
  daysCovered: number;
  complete: boolean;
  fresh: boolean;
};

/** Strictly aggregates validated per-day post-refund POS financial projections for the period.
 * Fails closed (null) if ANY day in the period is missing, incomplete, stale or omits a metric.
 */
export function aggregatePeriodCosts(
  dates: readonly string[],
  financialsByDay: readonly CandidateFinancialsByDay[] | undefined
): AggregatedPeriodCosts {
  if (!dates.length || !financialsByDay?.length) {
    return { netCogsPaise: null, operatingExpensesPaise: null, wastageCostPaise: null, daysCovered: 0, complete: false, fresh: false };
  }
  const byDay = new Map(financialsByDay.map((row) => [row.day, row.financials]));
  const matched = dates.map((d) => byDay.get(d) ?? null);
  const daysCovered = matched.filter((m) => m !== null).length;
  const complete = daysCovered === dates.length && matched.every((m) => m !== null && m.reportingComplete);
  const fresh = daysCovered === dates.length && matched.every((m) => m !== null && m.sourceFresh);

  const sumField = (key: 'netCogsPaise' | 'operatingExpensesPaise' | 'wastageCostPaise'): number | null => {
    if (!complete || !fresh) return null;
    let total = 0;
    for (const item of matched) {
      const val = item?.[key];
      if (typeof val !== 'number' || !Number.isSafeInteger(val) || val < 0) return null;
      total += val;
      if (!Number.isSafeInteger(total)) return null;
    }
    return total;
  };

  return {
    netCogsPaise: sumField('netCogsPaise'),
    operatingExpensesPaise: sumField('operatingExpensesPaise'),
    wastageCostPaise: sumField('wastageCostPaise'),
    daysCovered,
    complete,
    fresh,
  };
}

/** Exact arithmetic split of net revenue change into bill-volume vs average-bill effects.
 * Returns null unless both completed periods are comparable with positive prior orders and revenue.
 * Never infers causality or substitutes missing inputs with zero.
 */
export function decomposeRevenueDrivers(sales: ReturnType<typeof buildExecutiveSales>): RevenueDrivers | null {
  const { current, previous, comparable } = sales;
  if (
    !comparable ||
    current.netSales === null ||
    previous.netSales === null ||
    previous.netSales <= 0 ||
    current.orders === null ||
    previous.orders === null ||
    previous.orders <= 0 ||
    current.avgTransactionValue === null ||
    previous.avgTransactionValue === null
  ) {
    return null;
  }
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const volumeEffectInr = round2((current.orders - previous.orders) * previous.avgTransactionValue);
  const netChangeInr = round2(current.netSales - previous.netSales);
  const avgBillEffectInr = round2(netChangeInr - volumeEffectInr);
  return { netChangeInr, volumeEffectInr, avgBillEffectInr };
}

export function analyzeBusinessPeriod(
  rows: readonly PosSalesSummary[],
  period: ExecutivePeriod,
  now: number,
  comparisonsTrusted = true,
  financialsByDay?: readonly CandidateFinancialsByDay[]
) {
  const computed=buildExecutiveSales(rows,period,now);
  const sales= !comparisonsTrusted&&computed.comparable?{...computed,comparable:false,comparisonNote:"Comparison withheld because the POS exchange is stale or a read failed.",deltaSalesPct:null,deltaOrdersPct:null,deltaAvgValuePct:null}:computed;
  const current = sales.current;
  const daily = sales.series.filter((d) => d.netSales !== null);
  const averagePerReportedDay = current.netSales !== null && current.daysWithData > 0
    ? Math.round(current.netSales / current.daysWithData * 100) / 100 : null;
  const complete = current.complete && !current.provisional && comparisonsTrusted;
  const best = complete ? daily.reduce<(typeof daily)[number] | null>((a, b) =>
    !a || b.netSales! > a.netSales! ? b : a, null) : null;
  const periodDates = sales.series.map((d) => d.date);
  const costs = aggregatePeriodCosts(periodDates, financialsByDay);
  const profitability = analyzeProfitability({
    netRevenuePaise: current.netSales !== null ? Math.round(current.netSales * 100) : null,
    netCogsPaise: costs.netCogsPaise,
    operatingExpensesPaise: costs.operatingExpensesPaise,
    wastageCostPaise: costs.wastageCostPaise,
    complete: current.complete && !current.provisional && costs.complete,
    fresh: comparisonsTrusted && costs.fresh,
  });
  const drivers = decomposeRevenueDrivers(sales);
  // A day is flagged only against a complete, positive prior-period baseline.
  // A threshold is a rule, not a statistical significance claim or forecast.
  const baseline = sales.comparable && sales.previous.netSales !== null && sales.previous.netSales > 0
    ? sales.previous.netSales / sales.previous.days : null;
  const deviations = baseline === null || period === 'today' ? [] : daily
    .map((d) => ({ date: d.date, change: Math.round((d.netSales! / baseline - 1) * 100) }))
    .filter((d) => Math.abs(d.change) >= 30);
  const actions: string[] = [];
  if (!complete) actions.push('Complete the daily POS exchange before drawing period-wide conclusions.');
  if (profitability.grossProfitPaise === null) actions.push('Connect approved post-refund COGS and operating expense projections before reviewing actual profit.');
  if (sales.comparable && sales.deltaSalesPct !== null && sales.deltaSalesPct <= -15)
    actions.push('Review the sales decline in Sales Intelligence; investigate possible causes before acting.');
  if (deviations.length) actions.push('Review flagged dates against opening hours, promotions and local events.');
  if (!actions.length) actions.push('Review data coverage and compare the next completed period.');
  return { sales, averagePerReportedDay, best, baseline, deviations, actions, profitability, costs, drivers };
}
