import { useEffect, useId, useState } from 'react';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';
import type { CandidateAccess } from '../executive/SupabaseExecutiveDashboard';
import { analyzeBusinessPeriod } from '../../lib/businessIntelligence';
import { CANDIDATE_PERIODS } from '../../lib/executivePosExchange';
import { formatInr, formatIstDateTime, posSourceState, type ExecutivePeriod } from '../../lib/executiveDashboard';
import { parseSyncTimestamp } from '../../lib/dataState';
import {useCandidateSalesRange,type CandidateSalesRange} from './useCandidateSalesRange';
import {CandidateSalesCsvLink} from './CandidateSalesCsvLink';
import './business-intelligence.css';

type SourceRow = { collection: string; records: number; latest: string };
type Props = { token: () => Promise<string | null>; access: CandidateAccess; scopeKey: string; onSales: () => void; onFoodCosting?: () => void; sharedRange?:CandidateSalesRange };
type LoadedSources = {key:string;token:()=>Promise<string|null>;sources:SourceRow[]|null};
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
export function SupabaseBusinessIntelligence({ token, access, scopeKey, onSales, onFoodCosting,sharedRange }: Props) {
  const allowed = access.ok === true && access.role === 'OWNER' && access.aal === 'aal2';
  const [localPeriod,setLocalPeriod]=useState<ExecutivePeriod>('7d');
  const local=useCandidateSalesRange({token,scopeKey,active:allowed&&!sharedRange,period:localPeriod,setPeriod:setLocalPeriod});
  const {period,setPeriod,current,refresh,revision}=sharedRange??local;
  const [loadedSources,setLoadedSources]=useState<LoadedSources|null>(null);
  const radio=useId();
  const key=JSON.stringify([scopeKey,revision]);
  useEffect(()=>{
    setLoadedSources(null);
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
    void readSources().then(sources=>{if(!abort.signal.aborted)setLoadedSources({key,token,sources});})
      .catch(()=>{if(!abort.signal.aborted)setLoadedSources({key,token,sources:null});});
    return()=>abort.abort();
  },[allowed,key,token]);
  if (!allowed) return <p role="status">Business Intelligence requires verified owner MFA.</p>;
  const sources=loadedSources?.key===key&&loadedSources.token===token?loadedSources:null;
  const exchange=current?.exchange;
  const validExchange=exchange&&!exchange.disabled;
  const pos=current&&exchange&&!exchange.disabled?posSourceState(exchange.rows,false,current.now):null;
  const fresh=Boolean(pos?.state==='verified'&&exchange&&!exchange.failedDays.length);
  const analysis=current&&validExchange?analyzeBusinessPeriod(exchange.rows,period,current.now,fresh):null;
  const sales = analysis?.sales;
  return <section className="bi-module" aria-label="Business Intelligence">
    <header><h2>Business Intelligence</h2><p>Candidate insights · IST · INR · Read-only, not for live financial reporting.</p></header>
    <div className="bi-controls" role="radiogroup" aria-label="Business period">
      {CANDIDATE_PERIODS.map(p => <button type="button" key={p.id} id={radio + p.id} role="radio" aria-checked={period === p.id} onClick={() => setPeriod(p.id)}>{p.label}</button>)}
      <button type="button" onClick={refresh}>Refresh</button>
    </div>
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
          <section><h3>Performance signals</h3><p>Best reported day in a complete period: {analysis.best ? analysis.best.date + ' · ' + INR(analysis.best.netSales) : 'Not available'}</p>
          {analysis.baseline === null ? <p>Deviation analysis requires a complete positive prior-period baseline.</p> : <p>{analysis.deviations.length} day(s) differ by at least 30% from prior daily average ({INR(analysis.baseline)}). This is a rule-based signal, not statistical significance.</p>}
          {analysis.deviations.length > 0 && <ul>{analysis.deviations.map(d => <li key={d.date}>{d.date}: {pct(d.change)}</li>)}</ul>}
          <button type="button" onClick={onSales}>Open Sales Intelligence</button></section>
          <section><h3>Owner actions · rule-based</h3><ul>{analysis.actions.map(a => <li key={a}>{a}</li>)}</ul></section>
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
    <details><summary>Unavailable metrics and dependencies</summary><dl>{dependencies.map(([name, requirement]) => <div key={name}><dt>{name}</dt><dd>Not available — {requirement}.</dd></div>)}</dl><p>The scoped range API supports the existing periods up to 30 days with a prior comparison. Custom date selection is not yet available. No predictions or fabricated data are shown.</p></details>
  </section>;
}
