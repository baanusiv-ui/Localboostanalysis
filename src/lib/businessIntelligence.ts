import { buildExecutiveSales, type ExecutivePeriod, type PosSalesSummary } from './executiveDashboard.ts';

export function analyzeBusinessPeriod(rows: readonly PosSalesSummary[], period: ExecutivePeriod, now: number, comparisonsTrusted=true) {
  const computed=buildExecutiveSales(rows,period,now);
  const sales= !comparisonsTrusted&&computed.comparable?{...computed,comparable:false,comparisonNote:"Comparison withheld because the POS exchange is stale or a read failed.",deltaSalesPct:null,deltaOrdersPct:null,deltaAvgValuePct:null}:computed;
  const current = sales.current;
  const daily = sales.series.filter((d) => d.netSales !== null);
  const averagePerReportedDay = current.netSales !== null && current.daysWithData > 0
    ? Math.round(current.netSales / current.daysWithData * 100) / 100 : null;
  const complete = current.complete && !current.provisional && comparisonsTrusted;
  const best = complete ? daily.reduce<(typeof daily)[number] | null>((a, b) =>
    !a || b.netSales! > a.netSales! ? b : a, null) : null;
  // A day is flagged only against a complete, positive prior-period baseline.
  // A threshold is a rule, not a statistical significance claim or forecast.
  const baseline = sales.comparable && sales.previous.netSales !== null && sales.previous.netSales > 0
    ? sales.previous.netSales / sales.previous.days : null;
  const deviations = baseline === null || period === 'today' ? [] : daily
    .map((d) => ({ date: d.date, change: Math.round((d.netSales! / baseline - 1) * 100) }))
    .filter((d) => Math.abs(d.change) >= 30);
  const actions: string[] = [];
  if (!complete) actions.push('Complete the daily POS exchange before drawing period-wide conclusions.');
  if (sales.comparable && sales.deltaSalesPct !== null && sales.deltaSalesPct <= -15)
    actions.push('Review the sales decline in Sales Intelligence; investigate possible causes before acting.');
  if (deviations.length) actions.push('Review flagged dates against opening hours, promotions and local events.');
  if (!actions.length) actions.push('Review data coverage and compare the next completed period.');
  return { sales, averagePerReportedDay, best, baseline, deviations, actions };
}
