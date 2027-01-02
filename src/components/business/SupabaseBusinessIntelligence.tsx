import {ownerAssurance} from '../../security/owner-session.mjs';
import {CandidatePeriodToolbar} from '../business/CandidatePeriodToolbar';
import { useEffect, useState } from 'react';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';
import type { CandidateAccess } from '../executive/SupabaseExecutiveDashboard';
import { analyzeBusinessPeriod } from '../../lib/businessIntelligence';
import { computeRepeatVisitMetrics, computeFootfallConversionMetrics } from '../../lib/customerIntelligence';
import { forecastNextPeriodRevenue, backtestRevenueForecast } from '../../lib/forecastingAndTargets';
import { assessBusinessRisks, buildEvidenceSwot } from '../../lib/strategyAndRisk';
import { parseLoyaltySummary } from '../../services/loyalty-summary.mjs';
import { formatInr, formatIstDateTime, posSourceState, type ExecutivePeriod } from '../../lib/executiveDashboard';
import { parseSyncTimestamp } from '../../lib/dataState';
import {useCandidateSalesRange,type CandidateSalesRange} from './useCandidateSalesRange';
import {CandidateSalesCsvLink} from './CandidateSalesCsvLink';
import './business-intelligence.css';

type SourceRow = { collection: string; records: number; latest: string };
type LoyaltyData = ReturnType<typeof parseLoyaltySummary>;
type Props = { token: () => Promise<string | null>; access: CandidateAccess; scopeKey: string; onSales: () => void; onFoodCosting?: () => void; onNavigate?: (section: string) => void; sharedRange?:CandidateSalesRange };
type LoadedSources = {key:string;token:()=>Promise<string|null>;sources:SourceRow[]|null};
type LoadedLoyalty = {key:string;token:()=>Promise<string|null>;summary:LoyaltyData};
const INR = (n: number | null) => formatInr(n, 2) ?? 'Not available';
const pct = (n: number | null) => n === null ? 'Not comparable' : (n > 0 ? '+' : '') + n + '%';
const sourceNames: Record<string, string> = { pbosAnalytics: 'Analytics', pbosGrowthAudits: 'Growth audits' };
const dependencies = [
  ['Product/category mix', 'Scoped item-level sales exchange'],
  ['Customer retention and repeat visits', 'Privacy-safe deduplicated customer aggregates'],
  ['Actual footfall and conversion', 'Verified visitor counter data'],
  ['Targets and forecasting', 'Approved target configuration and authoritative historical series'],
  ['AI/SWOT analysis', 'Verified intelligence document content and AI adapter'],
];
export function SupabaseBusinessIntelligence({ token, access, scopeKey, onSales, onFoodCosting, onNavigate, sharedRange }: Props) {
  const allowed = access.ok === true && access.role === 'OWNER' && ownerAssurance(access);
  const [localPeriod,setLocalPeriod]=useState<ExecutivePeriod>('7d');
  const local=useCandidateSalesRange({token,scopeKey,active:allowed&&!sharedRange,period:localPeriod,setPeriod:setLocalPeriod});
  const {period,setPeriod,current,refresh,revision}=sharedRange??local;
  const [loadedSources,setLoadedSources]=useState<LoadedSources|null>(null);
  const [loadedLoyalty,setLoadedLoyalty]=useState<LoadedLoyalty|null>(null);
  const key=JSON.stringify([scopeKey,revision]);
  useEffect(()=>{
    setLoadedSources(null);
    setLoadedLoyalty(null);
    if (!allowed)return;
    const abort=new AbortController();
    const now=Date.now();
    const readSources = async () => {
      const t = await token();
      if (!t) throw Error('Session unavailable');
      const r = await fetch('/api/candidate/intelligence?section=Business%20Intelligence', {
        cache: 'no-store', credentials: 'omit', signal: abort.signal, headers: { Authorization: 'Bearer ' + t },
      });
      if (!r.ok) throw Error('Source inventory unavailable');
      const data = await r.json();
      if (!Array.isArray(data.rows)) throw Error('Invalid source inventory');
      return (data.rows as SourceRow[]).filter((row) => row && Object.hasOwn(sourceNames, row.collection)
        && Number.isSafeInteger(row.records) && row.records >= 0 && parseSyncTimestamp(row.latest, now) !== null);
    };
    const readLoyalty = async (): Promise<LoyaltyData> => {
      const t = await token();
      if (!t) return null;
      const r = await fetch('/api/candidate/pos-exchange/loyalty', {
        cache: 'no-store', credentials: 'omit', signal: abort.signal, headers: { Authorization: 'Bearer ' + t },
      });
      if (!r.ok) return null;
      const body = await r.json();
      if (body?.ok !== true || body.source !== 'pos_pbos_exchange.loyalty_daily') return null;
      return parseLoyaltySummary(body.summary ?? null, now);
    };
    void readSources().then(sources=>{if(!abort.signal.aborted)setLoadedSources({key,token,sources});})
      .catch(()=>{if(!abort.signal.aborted)setLoadedSources({key,token,sources:null});});
    void readLoyalty().then(summary=>{if(!abort.signal.aborted)setLoadedLoyalty({key,token,summary});})
      .catch(()=>{if(!abort.signal.aborted)setLoadedLoyalty({key,token,summary:null});});
    return()=>abort.abort();
  },[allowed,key,token]);
  if (!allowed) return <p role="status">Business Intelligence requires verified owner sign-in.</p>;
  const sources=loadedSources?.key===key&&loadedSources.token===token?loadedSources:null;
  const loyaltySummary=loadedLoyalty?.key===key&&loadedLoyalty.token===token?loadedLoyalty.summary:null;
  const exchange=current?.exchange;
  const validExchange=exchange&&!exchange.disabled;
  const pos=current&&exchange&&!exchange.disabled?posSourceState(exchange.rows,false,current.now):null;
  const fresh=Boolean(pos?.state==='verified'&&exchange&&!exchange.failedDays.length);
  const analysis=current&&validExchange?analyzeBusinessPeriod(exchange.rows,period,current.now,fresh,exchange.financialsByDay):null;
  const sales = analysis?.sales;
  return <section className="bi-module" aria-label="Business Intelligence">
    <header><h2>Business Intelligence</h2><p>Candidate insights · IST · INR · Read-only, not for live financial reporting.</p></header>
    <CandidatePeriodToolbar label="Business period" period={period} setPeriod={setPeriod} busy={!current} refresh={refresh} />
    {!current ? <p role="status">Checking scoped data…</p> : <>
      {!exchange ? <p role="alert">POS exchange unavailable.</p> : exchange.disabled ? <p role="status">POS exchange not connected.</p> : <>
        <p role="status">{exchange.failedDays.length > 0 ? exchange.failedDays.length + ' day(s) failed to load. ' : ''}{exchange.missingDays.length > 0 ? exchange.missingDays.length + ' day(s) have no snapshot. ' : ''}Missing days are not zero. {pos?.state==='stale'?'POS snapshots are stale. ':pos?.state==='unavailable'?'POS freshness unavailable. ':''}{pos?.lastSyncAt?'Latest publication: '+formatIstDateTime(pos.lastSyncAt)+'.':''}</p>
        {sales && analysis && <>
          <p>Select a growth KPI to open Sales Intelligence with this period.</p>
          <div className="bi-grid">
            <button type="button" className="bi-kpi" onClick={onSales}><span>Revenue growth</span><strong>{pct(sales.deltaSalesPct)}</strong></button>
            <button type="button" className="bi-kpi" onClick={onSales}><span>Transaction growth</span><strong>{pct(sales.deltaOrdersPct)}</strong></button>
            <button type="button" className="bi-kpi" onClick={onSales}><span>Average bill change</span><strong>{pct(sales.deltaAvgValuePct)}</strong></button>
            <div className="bi-kpi"><span>Revenue per reported day</span><strong>{INR(analysis.averagePerReportedDay)}</strong></div>
          </div>
          <p>{sales.current.daysWithData}/{sales.current.days} current days reported; {sales.previous.daysWithData}/{sales.previous.days} prior days reported. {sales.comparisonNote ?? 'Equal-length completed IST periods.'}</p>
          <section aria-label="Performance comparison"><h3>Period comparison</h3>
            <ResponsiveTableContainer ariaLabel="Period comparison">
              <table><caption>Candidate figures; incomplete periods are partial totals</caption><thead><tr><th scope="col">Metric</th><th scope="col">Current</th><th scope="col">Prior</th></tr></thead>
              <tbody><tr><th scope="row">Net revenue</th><td>{INR(sales.current.netSales)}</td><td>{INR(sales.previous.netSales)}</td></tr>
              <tr><th scope="row">Transactions</th><td>{sales.current.orders ?? 'Not available'}</td><td>{sales.previous.orders ?? 'Not available'}</td></tr>
              <tr><th scope="row">Average bill</th><td>{INR(sales.current.avgTransactionValue)}</td><td>{INR(sales.previous.avgTransactionValue)}</td></tr></tbody></table>
            </ResponsiveTableContainer>
          </section>
          <CandidateSalesCsvLink sales={sales} exchange={exchange} now={current.now}/>
          <section aria-label="Profitability and cost coverage"><h3>Profitability &amp; cost coverage</h3>
            <p>Actual gross and operating profit require complete, fresh, same-period post-refund COGS and operating expense projections from POS. Missing cost inputs are never shown as zero.</p>
            <div className="bi-grid">
              <div className="bi-kpi"><span>Gross profit</span><strong>{analysis.profitability.grossProfitPaise === null ? 'Unavailable' : INR(analysis.profitability.grossProfitPaise / 100)}</strong></div>
              <div className="bi-kpi"><span>Gross margin</span><strong>{analysis.profitability.grossMarginPct === null ? 'Unavailable' : analysis.profitability.grossMarginPct.toFixed(1) + '%'}</strong></div>
              <div className="bi-kpi"><span>Operating profit (before depreciation)</span><strong>{analysis.profitability.operatingProfitPaise === null ? 'Unavailable' : INR(analysis.profitability.operatingProfitPaise / 100)}</strong></div>
              <div className="bi-kpi"><span>Operating margin (before depreciation)</span><strong>{analysis.profitability.operatingMarginPct === null ? 'Unavailable' : analysis.profitability.operatingMarginPct.toFixed(1) + '%'}</strong></div>
            </div>
            <div className="bi-grid">
              <div className="bi-kpi"><span>Post-refund COGS (5000)</span><strong>{analysis.costs.netCogsPaise === null ? 'Unavailable' : INR(analysis.costs.netCogsPaise / 100)}</strong></div>
              <div className="bi-kpi"><span>Operating expenses (6xxx excl. 6600)</span><strong>{analysis.costs.operatingExpensesPaise === null ? 'Unavailable' : INR(analysis.costs.operatingExpensesPaise / 100)}</strong></div>
              <div className="bi-kpi"><span>Return wastage (5100, deducted once)</span><strong>{analysis.costs.wastageCostPaise === null ? 'Unavailable' : INR(analysis.costs.wastageCostPaise / 100)}</strong></div>
            </div>
            <p className="notice">Depreciation (account 6600) is excluded; operating profit above is before depreciation and is not final net profit. Sales coverage: {sales.current.daysWithData}/{sales.current.days} day(s) · Cost coverage: {analysis.costs.daysCovered}/{sales.current.days} day(s) · Source timestamp: {pos?.lastSyncAt ? formatIstDateTime(pos.lastSyncAt) + ' IST' : 'Unavailable'}{analysis.costs.complete && analysis.costs.fresh ? ' · Basis: post-refund ledger (excludes purchases, capital & transfers).' : ' · Post-refund COGS & operating expenses: awaiting approved POS projection.'}</p>
          </section>
          {analysis.drivers && <section aria-label="Revenue driver decomposition"><h3>Revenue driver decomposition</h3>
            <p>Observed arithmetic split of net revenue change vs. the prior completed period. Investigate underlying causes before acting (facts, not causal hypotheses).</p>
            <ResponsiveTableContainer ariaLabel="Revenue driver decomposition">
              <table><caption>Volume vs. average bill contribution (INR)</caption><thead><tr><th scope="col">Component</th><th scope="col">Impact (INR)</th></tr></thead>
              <tbody><tr><th scope="row">Bill volume effect</th><td>{INR(analysis.drivers.volumeEffectInr)}</td></tr>
              <tr><th scope="row">Average bill effect</th><td>{INR(analysis.drivers.avgBillEffectInr)}</td></tr>
              <tr><th scope="row">Net revenue change</th><td>{INR(analysis.drivers.netChangeInr)}</td></tr></tbody></table>
            </ResponsiveTableContainer>
          </section>}
          <section><h3>Performance signals</h3><p>Best reported day in a complete period: {analysis.best ? analysis.best.date + ' · ' + INR(analysis.best.netSales) : 'Not available'}</p>
          {analysis.baseline === null ? <p>Deviation analysis requires a complete positive prior-period baseline.</p> : <p>{analysis.deviations.length} day(s) differ by at least 30% from prior daily average ({INR(analysis.baseline)}). This is a rule-based signal, not statistical significance.</p>}
          {analysis.deviations.length > 0 && <ul>{analysis.deviations.map(d => <li key={d.date}>{d.date}: {pct(d.change)}</li>)}</ul>}
          <button type="button" onClick={onSales}>Open Sales Intelligence</button></section>
          <section aria-label="Customer and footfall conversion"><h3>Customer &amp; footfall conversion</h3>
            <p>Privacy-safe aggregates only (no names, phone numbers or customer IDs). Unverified feeds stay Unavailable — never zero.</p>
            {(() => {
              const repeat = computeRepeatVisitMetrics(loyaltySummary);
              const conv = computeFootfallConversionMetrics({
                grossVerifiedBills: sales.current.orders,
                receiptConsentedBills: null,
                unidentifiedBills: null,
                distinctConsentedContacts: null,
                visitorFootfall: null,
              });
              return (
                <div className="bi-grid">
                  <div className="bi-kpi"><span>Repeat visit rate</span><strong>{repeat.repeatVisitRatePct === null ? 'Unavailable' : repeat.repeatVisitRatePct.toFixed(1) + '%'}</strong></div>
                  <div className="bi-kpi"><span>Loyalty redemption rate</span><strong>{repeat.redemptionRatePct === null ? 'Unavailable' : repeat.redemptionRatePct.toFixed(1) + '%'}</strong></div>
                  <div className="bi-kpi"><span>Identified bill share</span><strong>{conv.identifiedBillSharePct === null ? 'Unavailable' : conv.identifiedBillSharePct.toFixed(1) + '%'}</strong></div>
                  <div className="bi-kpi"><span>Visitor-to-bill conversion</span><strong>{conv.visitorToBillConversionPct === null ? 'Unavailable' : conv.visitorToBillConversionPct.toFixed(1) + '%'}</strong></div>
                </div>
              );
            })()}
          </section>
          <section aria-label="Revenue forecast and targets"><h3>Revenue forecast &amp; backtest</h3>
            {(() => {
              const history = sales.series.map((d) => ({
                date: d.date,
                netRevenuePaise: d.netSales !== null ? Math.round(d.netSales * 100) : null,
              }));
              const fc = forecastNextPeriodRevenue(history);
              const bt = backtestRevenueForecast(history);
              if (!fc.ready) {
                return <p className="notice">Forecast suppressed — {fc.daysUsed}/{fc.minDaysRequired} closed day(s) available. Predictions are withheld until sufficient verified history exists.</p>;
              }
              return (
                <div className="bi-grid">
                  <div className="bi-kpi"><span>Daily forecast (95% CI)</span><strong>{INR(fc.dailyMeanPaise / 100)} ({INR(fc.dailyLower95Paise / 100)}–{INR(fc.dailyUpper95Paise / 100)})</strong></div>
                  <div className="bi-kpi"><span>7-day forecast</span><strong>{INR(fc.weeklyForecastPaise / 100)}</strong></div>
                  <div className="bi-kpi"><span>30-day forecast</span><strong>{INR(fc.monthlyForecastPaise / 100)}</strong></div>
                  <div className="bi-kpi"><span>Backtest MAPE</span><strong>{bt === null ? 'Unavailable' : bt.mapePct.toFixed(1) + '% (' + bt.observations + 'd)'}</strong></div>
                </div>
              );
            })()}
          </section>
          <section><h3>Owner actions · rule-based</h3><ul>{analysis.actions.map(a => <li key={a}>{a}</li>)}</ul></section>
          {(() => {
            const risks = assessBusinessRisks({
              deltaSalesPct: sales.comparable ? sales.deltaSalesPct : null,
              operatingMarginPct: analysis.profitability.operatingMarginPct,
              wastageCostPaise: analysis.costs.wastageCostPaise,
              netRevenuePaise: sales.current.netSales !== null ? Math.round(sales.current.netSales * 100) : null,
              costVariancePct: null,
              actualUnits: null,
              breakEvenUnits: null,
            });
            const swot = buildEvidenceSwot({
              deltaSalesPct: sales.comparable ? sales.deltaSalesPct : null,
              operatingMarginPct: analysis.profitability.operatingMarginPct,
              risks,
              hasPeakHourData: false,
            });
            const hasSwot = swot.strengths.length + swot.weaknesses.length + swot.opportunities.length + swot.threats.length > 0;
            return (<>
              <section aria-label="Risk intelligence"><h3>Risk intelligence</h3>
                {risks.length === 0 ? <p className="notice">No verified risk signals triggered for this period (missing metrics are not treated as safe).</p> : (
                  <ul>{risks.map((r) => <li key={r.id}><strong>[{r.severity.toUpperCase()}] {r.title}</strong> — {r.evidence}</li>)}</ul>
                )}
              </section>
              {hasSwot && <section aria-label="Evidence-based SWOT"><h3>Evidence-based SWOT</h3>
                <div className="bi-grid">
                  {swot.strengths.length > 0 && <div className="bi-kpi"><span>Strengths</span><ul>{swot.strengths.map((i) => <li key={i.text}>{i.text} <em>({i.basis === 'observed_fact' ? 'Observed fact' : 'Hypothesis'})</em></li>)}</ul></div>}
                  {swot.weaknesses.length > 0 && <div className="bi-kpi"><span>Weaknesses</span><ul>{swot.weaknesses.map((i) => <li key={i.text}>{i.text} <em>({i.basis === 'observed_fact' ? 'Observed fact' : 'Hypothesis'})</em></li>)}</ul></div>}
                  {swot.opportunities.length > 0 && <div className="bi-kpi"><span>Opportunities</span><ul>{swot.opportunities.map((i) => <li key={i.text}>{i.text} <em>({i.basis === 'observed_fact' ? 'Observed fact' : 'Hypothesis'})</em></li>)}</ul></div>}
                  {swot.threats.length > 0 && <div className="bi-kpi"><span>Threats</span><ul>{swot.threats.map((i) => <li key={i.text}>{i.text} <em>({i.basis === 'observed_fact' ? 'Observed fact' : 'Hypothesis'})</em></li>)}</ul></div>}
                </div>
              </section>}
            </>);
          })()}
        </>}
      </>}
      <section><h3>Source readiness</h3><p>Record counts indicate available source inventory, not verified provider connectivity or business metrics.</p>
      {!sources ? <p role="status">Checking source inventory…</p> : sources.sources === null ? <p role="alert">Source inventory unavailable.</p> : sources.sources.length === 0 ? <p>No scoped source records reported.</p> :
          <ResponsiveTableContainer ariaLabel="Business intelligence source inventory">
        <table><caption>Scoped PostgreSQL records</caption><thead><tr><th scope="col">Source</th><th scope="col">Records</th><th scope="col">Latest update (IST)</th></tr></thead>
        <tbody>{sources.sources.map(s => <tr key={s.collection}><td>{sourceNames[s.collection]}</td><td>{s.records}</td><td>{formatIstDateTime(s.latest) ?? 'Not available'}</td></tr>)}</tbody></table>
      </ResponsiveTableContainer>}</section>
    </>}
    {onFoodCosting&&<section><h3>Food Costing &amp; Menu Engineering</h3><p>Use the dedicated workspace for recipe costs, POS evidence and menu plans.</p><button type="button" onClick={onFoodCosting}>Open Food Costing</button></section>}
    {onNavigate&&<section aria-label="Related intelligence"><h3>Related intelligence</h3><div className="bi-controls">
      <button type="button" onClick={()=>onNavigate('Competitor Intelligence')}>Competitor Intelligence</button>
      <button type="button" onClick={()=>onNavigate('Growth Overview')}>Growth Overview</button>
      <button type="button" onClick={()=>onNavigate('AI Advisor')}>AI Advisor</button>
      <button type="button" onClick={()=>onNavigate('Customers & Loyalty')}>Customers &amp; Loyalty</button>
    </div></section>}
    <details><summary>Unavailable metrics and dependencies</summary><dl>{dependencies.map(([name, requirement]) => <div key={name}><dt>{name}</dt><dd>Not available — {requirement}.</dd></div>)}</dl><p>The scoped range API currently supports periods up to 30 days with a prior comparison. Forecasts remain suppressed until at least 14 verified closed days are available. Persistent owner-approved target storage and custom date-range pagination await live backend wiring.</p></details>
  </section>;
}
