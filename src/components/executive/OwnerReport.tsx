import React,{useEffect,useState} from 'react';
import {buildExecutiveSales,buildExecutiveAlerts,posSourceState,istDateKey,formatInr} from '../../lib/executiveDashboard';
import {loadExchangeSales,exchangeDaysForPeriod} from '../../lib/executivePosExchange';

async function readReport(token:()=>Promise<string|null>,signal:AbortSignal,fetchImpl:typeof fetch){
 const now=Date.now();
 const data=await loadExchangeSales({getToken:token,days:exchangeDaysForPeriod('7d',now).filter(day=>day!==istDateKey(now)),signal,fetchImpl});
 if(data.disabled||data.failedDays.length)throw Error('Incomplete exchange');
 const valid=data.rows.filter(r=>Date.parse(r.syncedAt)>=Date.parse(r.periodDate+'T18:30:00.000Z'));
 const sales=buildExecutiveSales(valid,'7d',now);
 const alerts=buildExecutiveAlerts({sales,posState:posSourceState(valid,false,now).state,
  pendingReplyDrafts:0,unreadWhatsapp:0,avgRating:null,sources:[]});
 const evidence=new Map(valid.map(r=>[r.periodDate,r]));
 const csv=['date_ist,candidate_net_sales_inr,transactions,coverage,source,revision,published_at_utc',
  ...sales.series.map(d=>{const r=d.hasData?evidence.get(d.date):undefined;return [d.date,d.netSales?.toFixed(2)??'',d.orders??'',d.hasData?'reported':data.rows.some(r=>r.periodDate===d.date)?'unverified':'missing','pos_candidate_exchange',r?.id??'',r?new Date(r.syncedAt).toISOString():''].join(',');})].join('\r\n');
 return {sales,alerts,csv};
}

export function OwnerReport({token,fetchImpl=fetch}:{token:()=>Promise<string|null>;fetchImpl?:typeof fetch}){
 const [requested,setRequested]=useState(false);
 const [revision,refresh]=useState(0);
 const reload=()=>{setReport(undefined);refresh(n=>n+1);};
 const [report,setReport]=useState<Awaited<ReturnType<typeof readReport>>|null>();
 useEffect(()=>{
  if(!requested)return;
  const controller=new AbortController();
  const {signal}=controller;
  readReport(token,signal,fetchImpl).then(data=>{if(!signal.aborted)setReport(data);})
   .catch(()=>{if(!signal.aborted)setReport(null);});
  return ()=>controller.abort();
 },[requested,revision,token,fetchImpl]);
 if(!requested)return <button type="button" className="rounded border p-2" onClick={()=>setRequested(true)}>Run weekly POS report</button>;
 if(!report)return <div><p role="status">{report===undefined?'Checking seven-day report…':'Report unavailable. Check the POS exchange and refresh.'}</p>{report===null&&<button type="button" className="rounded border p-2" onClick={reload}>Retry weekly report</button>}</div>;
 const {sales,alerts,csv}=report;
 return <section className="rounded border p-4 space-y-3" aria-label="Weekly POS report">
  <h3>POS report · {sales.series[0].date} to {sales.series[6].date} IST</h3>
  <p>Non-authoritative POS candidate snapshots · {sales.current.daysWithData} of 7 completed calendar days reported. Blank metric cells indicate missing or unverified data. Publication after day end is not proof of shift closure.</p>
  <p>{sales.current.complete?'Full reported period':'Partial reported period'} · Net sales: {formatInr(sales.current.netSales,2)??'Unavailable'} · Recorded bills: {sales.current.orders??'Unavailable'}. Independent refund totals are not exposed by this report contract.</p>
  {sales.current.daysWithData>0&&<a className="underline" download={'candidate-sales-'+sales.series[6].date+'.csv'} href={'data:text/csv;charset=utf-8,'+encodeURIComponent(csv)}>Download daily CSV</a>}
  <button type="button" className="rounded border p-2" onClick={reload}>Refresh weekly report</button>
  <h4>POS alerts</h4>
  {sales.comparisonNote&&<p>{sales.comparisonNote}</p>}
  {alerts.map(a=><article key={a.id}><strong>{a.severity} · {a.title}</strong><p>{a.detail}</p></article>)}
  {alerts.length===0&&sales.comparable&&<p>No POS alert triggered by these rules; not an all-clear assessment.</p>}
 </section>;
}
