import { useEffect,useRef,useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { buildExecutiveSales, buildHourlyTransactions, formatInr, formatIstDateTime, istDateKey, posSourceState, type ExecutivePeriod } from '../../lib/executiveDashboard';
import { CANDIDATE_PERIODS } from '../../lib/executivePosExchange';
import { ChartCard, KpiCard, KpiGrid, DataStateChip, buttonSecondaryClass, cardClass } from '../ui/primitives';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';
import { PosExchangeCandidatePanel } from '../PosExchangeCandidatePanel';
import type { CandidateAccess } from '../executive/SupabaseExecutiveDashboard';

import {useCandidateSalesRange,type CandidateSalesRange} from '../business/useCandidateSalesRange';
import {CandidateSalesCsvLink} from '../business/CandidateSalesCsvLink';

type Props = { token: () => Promise<string | null>; access: CandidateAccess; scopeKey: string; fetchImpl?: typeof fetch; sharedRange?:CandidateSalesRange };
const money = (value: number | null) => formatInr(value, 2) ?? 'Not available';
const pct = (value: number | null) => value === null ? 'Not comparable' : (value > 0 ? '+' : '') + value + '%';
const muted = 'text-xs text-[#6B5142] dark:text-[#D4C2AD]';

export function SupabaseSalesIntelligence({ token, access, scopeKey, fetchImpl, sharedRange }: Props) {
  const allowed = access.ok === true && access.role === 'OWNER' && access.aal === 'aal2';
  const [localPeriod,setLocalPeriod]=useState<ExecutivePeriod>('today');
  const local=useCandidateSalesRange({token,scopeKey,active:allowed&&!sharedRange,period:localPeriod,setPeriod:setLocalPeriod,fetchImpl});
  const {period,setPeriod,current,refresh}=sharedRange??local;
  const [detail,setDetail]=useState<{scope:string;day:string;request:number}|null>(null);
  const activeDetail=detail?.scope===scopeKey+':'+period?detail:null;
  const detailDay=activeDetail?.day??null;
  const openDetail=(day:string)=>setDetail(previous=>({scope:scopeKey+':'+period,day,request:(previous?.request??0)+1}));
  const detailsRef=useRef<HTMLElement|null>(null);
  useEffect(()=>{if(detailDay)detailsRef.current?.focus();},[detailDay,activeDetail?.request]);
  if (!allowed) return <p role="status">Sales Intelligence requires verified owner MFA.</p>;
  const exchange = current?.exchange;
  const sales = current && exchange && !exchange.disabled ? buildExecutiveSales(exchange.rows, period, current.now) : null;
  const hourly = current && exchange && !exchange.disabled ? buildHourlyTransactions(exchange.rows, period, current.now) : null;
  const pos = current && exchange && !exchange.disabled ? posSourceState(exchange.rows, false, current.now) : null;
  const state = pos && exchange?.failedDays.length && pos.state === 'verified' ? 'stale' : pos?.state;
  const provisional = period === 'today' || !sales?.current.complete || Boolean(exchange?.failedDays.length) || state !== 'verified';
  const comparable = Boolean(sales?.comparable && !exchange?.failedDays.length && state === 'verified');
  return <section aria-label="Sales Intelligence" className="min-w-0 space-y-4">
    <header className="space-y-1">
      <h2 className="text-lg font-semibold">Sales Intelligence</h2>
      <p className={muted}>Candidate POS exchange · IST · INR · Read-only, non-authoritative. Not for live financial reporting.</p>
      <p className={muted}>Trial and commercial sales are not separately identified in the published snapshots.</p>
    </header>
    <div role="radiogroup" aria-label="Sales period" className="flex flex-wrap items-center gap-2">
      {CANDIDATE_PERIODS.map(p => <button key={p.id} type="button" role="radio" aria-checked={period === p.id} onClick={() => setPeriod(p.id)} className={buttonSecondaryClass + (period === p.id ? ' font-bold underline' : '')}>{p.label}</button>)}
      <button type="button" disabled={!current} className={buttonSecondaryClass} onClick={refresh}>Refresh</button>
    </div>
    {!current ? <p role="status">Checking scoped POS snapshots…</p> : !exchange ? <p role="alert">POS exchange unavailable.</p> : exchange.disabled ? <p role="status">POS exchange not connected.</p> : sales && <>
      <div className="flex flex-wrap items-center gap-2">
        {state && <DataStateChip state={state} label="POS candidate" detail={pos?.lastSyncAt ? 'synced ' + formatIstDateTime(pos.lastSyncAt) : undefined}/>}
        <span className={muted}>{provisional ? 'Provisional / incomplete / stale' : 'Complete snapshot coverage; not authoritative'}</span>
      </div>
      <section aria-label="Sales KPIs">
      <p className={muted}>Select net revenue or transactions to inspect the last day of this window.</p>
      <KpiGrid>
        <KpiCard label="Net revenue" value={formatInr(sales.current.netSales)} onClick={()=>openDetail(sales.current.endDate)} />
        <KpiCard label="Transactions" value={sales.current.orders} onClick={()=>openDetail(sales.current.endDate)} />
        <KpiCard label="Average bill" value={formatInr(sales.current.avgTransactionValue, 2)} />
        <KpiCard label="Peak transaction hour" value={hourly?.peak?.label} freshness={hourly?.peak ? hourly.peak.transactions + ' bills · IST' : undefined}/>
      </KpiGrid>
      </section>
      <p role="status" className={muted}>{sales.current.daysWithData}/{sales.current.days} current days reported. {exchange.failedDays.length} failed reads; {exchange.missingDays.length} missing snapshots across requested dates. Missing is not zero. {sales.rejectedRows ? sales.rejectedRows + ' invalid records excluded.' : ''}</p>
      <ChartCard title="Daily net revenue" description={sales.current.startDate + ' to ' + sales.current.endDate} summary="Candidate daily net revenue in INR; missing days are blank.">
        {sales.series.some(d => d.hasData) ? <div className="h-48 w-full"><ResponsiveContainer width="100%" height="100%"><AreaChart data={sales.series} margin={{left:-12,right:8,top:4}}><CartesianGrid strokeDasharray="3 3" opacity={0.2}/><XAxis dataKey="date" tick={{fontSize:10}} minTickGap={20}/><YAxis tick={{fontSize:11}}/><Tooltip formatter={v => money(typeof v === 'number' ? v : null)}/><Area dataKey="netSales" name="Net revenue" stroke="#C66A32" fill="#C66A32" fillOpacity={0.15} connectNulls={false} dot={sales.series.length <= 14}/></AreaChart></ResponsiveContainer></div> : <p className={muted}>No reported sales for this period.</p>}
        <details>
          <summary className="min-h-[44px] cursor-pointer">Daily records</summary>
          <ResponsiveTableContainer ariaLabel="Daily sales records">
            <table className="w-full text-sm"><thead><tr><th scope="col">Date</th><th scope="col">Net revenue</th><th scope="col">Bills</th></tr></thead><tbody>{sales.series.map(d => <tr key={d.date}><td><button type="button" className="underline" onClick={()=>openDetail(d.date)}>{d.date}</button></td><td>{money(d.netSales)}</td><td>{d.orders ?? 'Not available'}</td></tr>)}</tbody></table>
          </ResponsiveTableContainer>
        </details>
      </ChartCard>
      <ChartCard title="Hourly transactions" description="Recorded bills by IST hour; not footfall or hourly revenue." summary="Hourly bill counts from reported snapshots.">
        {hourly ? <><div className="h-44 w-full"><ResponsiveContainer width="100%" height="100%"><BarChart data={hourly.buckets} margin={{left:-16,right:8}}><CartesianGrid strokeDasharray="3 3" opacity={0.2}/><XAxis dataKey="label" tick={{fontSize:10}}/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="transactions" name="Bills" fill="#D6A437" radius={[4,4,0,0]}/></BarChart></ResponsiveContainer></div><p className={muted}>{hourly.daysWithHourly}/{hourly.days} days have hourly records. {hourly.complete ? 'Recorded totals reconcile.' : 'Partial hourly coverage.'} Unlisted hours are not certified zero.</p></> : <p className={muted}>Hourly data unavailable.</p>}
      </ChartCard>
      <CandidateSalesCsvLink sales={sales} exchange={exchange} now={current.now}/>
      <section className={cardClass + ' p-4 space-y-2'} aria-label="Sales comparison">
        <h3 className="font-semibold">Period comparison</h3>
        <p className={muted}>{sales.comparisonNote ?? (comparable ? 'Equal-length completed IST periods.' : 'Comparison withheld because the exchange is stale or incomplete.')}</p>
        {comparable && <KpiGrid><KpiCard label="Revenue change" value={pct(sales.deltaSalesPct)}/><KpiCard label="Transaction change" value={pct(sales.deltaOrdersPct)}/><KpiCard label="Average bill change" value={pct(sales.deltaAvgValuePct)}/></KpiGrid>}
      </section>
    </>}
    <section className={cardClass + ' p-4 space-y-2'} ref={detailsRef} tabIndex={-1} aria-label="Daily reconciliation">
      <h3 className="font-semibold">Daily reconciliation</h3>
      <p className={muted}>View recorded refunds, collections, hourly sales and product demand for a specific date.</p>
      <button className={buttonSecondaryClass} type="button" onClick={() => detailDay?setDetail(null):openDetail(sales?.current.endDate??istDateKey())}>{detailDay ? 'Close daily reconciliation' : 'Open daily reconciliation'}</button>
      {detailDay && <PosExchangeCandidatePanel key={JSON.stringify([scopeKey,detailDay,activeDetail?.request])} initialDay={detailDay} getAccessToken={token}/>}
    </section>
    <p className={muted}>Actual footfall, unique customers and production forecasts require separate verified source data.</p>
  </section>;
}
