import { useEffect, useState } from 'react';
import { loyaltySelectedDay, parseLoyaltySummary } from '../../services/loyalty-summary.mjs';
import { KpiCard, KpiGrid, buttonSecondaryClass } from '../ui/primitives';

export function LoyaltySummary({
  token,
  fetchImpl = fetch,
}: {
  token: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
}) {
  const [day,setDay] = useState('');
  const [revision, refresh] = useState(0);
  const [loaded,setLoaded] = useState<{key:string;summary:ReturnType<typeof parseLoyaltySummary>;failed:boolean;missingContract?:boolean}>();
  let valid=true;
  try { if(day) loyaltySelectedDay(day); } catch { valid=false; }
  const key=JSON.stringify([day,revision]);
  const current=loaded?.key===key?loaded:undefined;
  const summary=current?.summary;
  const reload = () => { setLoaded(undefined); refresh(n => n + 1); };
  useEffect(() => {
    if(!valid)return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      const bearer = await token();
      if (!bearer || signal.aborted) throw Error();
      const response = await fetchImpl('/api/candidate/pos-exchange/loyalty'+(day?'?day='+encodeURIComponent(day):''), {
        headers: { Authorization: 'Bearer ' + bearer },
        credentials: 'omit',
        cache: 'no-store',
        signal,
      });
      if(response.status===503){
        const error=await response.json();
        if(error?.ok===false&&error.state==='contract_missing'){
          if(!signal.aborted)setLoaded({key,summary:null,failed:true,missingContract:true});
          return;
        }
      }
      if (!response.ok) throw Error();
      const body = await response.json();
      if (body?.ok !== true || body.source!=='pos_pbos_exchange.loyalty_daily'||body.requestedDay!==(day||null)) throw Error();
      const value = parseLoyaltySummary(body.summary);
      if (value&&day&&value.businessDay!==day)throw Error();
      if (!signal.aborted) setLoaded({key,summary:value,failed:false});
    })().catch(() => {
      if (!signal.aborted) setLoaded({key,summary:null,failed:true});
    });
    return () => controller.abort();
  }, [token, fetchImpl, day, key, valid]);
  const todayIst = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const ageDays = summary ? Math.floor((Date.parse(todayIst) - Date.parse(summary.businessDay)) / 86_400_000) : 0;
  return (
    <section aria-label="Daily loyalty evidence" className="space-y-3">
      <label>Completed IST day (blank for latest reported) <input type="date" className="border rounded p-2" value={day} onChange={e=>{setLoaded(undefined);setDay(e.target.value);}} /></label>
      <button type="button" className={buttonSecondaryClass} disabled={!day} onClick={()=>{setLoaded(undefined);setDay('');}}>Latest reported day</button>
      <button type="button" className={buttonSecondaryClass} disabled={!valid || !current} onClick={reload}>{current?.failed?'Retry loyalty evidence':'Refresh loyalty evidence'}</button>
      {!valid?<p role="alert">Choose a completed IST day within the last 90 days.</p>:!current?<p role="status">Checking loyalty evidence…</p>:current.missingContract?'POS loyalty feed is not installed.':current.failed?<p role="status">Daily POS loyalty summary unavailable.</p>:!summary?<p role="status">No stored POS loyalty summary for {day||'a completed day'}; missing is not zero.</p>:<>
      <h3>
        {day?'Selected POS day':'Latest reported POS day'} · {summary.businessDay} IST · Revision {summary.revision}
        {ageDays > 2 && <span className="ml-2 text-xs text-amber-800">{day?`(Historical · ${ageDays}d old)`:`(Stale · ${ageDays}d old)`}</span>}
      </h3>
      <p className="text-sm">Source: restricted POS daily loyalty exchange. Stored summary; publishing and production reconciliation not verified.</p>
      <KpiGrid>
        <KpiCard label="Members at close" value={summary.members} />
        <KpiCard label="Redemptions" value={summary.redemptions} />
        <KpiCard label="Identified customers" value={summary.customers} />
        <KpiCard label="Returning customers" value={summary.returningCustomers} />
        <KpiCard label="Returning share" value={summary.customers ? ((summary.returningCustomers * 100) / summary.customers).toFixed(1) + '%' : null} />
      </KpiGrid>
      <p>One reported day only: returning customers / identified customers ({summary.returningCustomers} / {summary.customers}). Anonymous visits are excluded by the proposed POS contract. No cumulative unique-customer or cohort retention rate inferred.</p>
      </>}
      <p>Campaign conversion, eligible rewards and redemption rate are unavailable without a verified eligible population and campaign-specific POS evidence. PBOS does not issue rewards or contact customers here.</p>
    </section>
  );
}
