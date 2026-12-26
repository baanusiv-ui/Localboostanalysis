import React,{useEffect,useState} from 'react';
import {buildExecutiveSales,buildExecutiveAlerts,posSourceState} from '../../lib/executiveDashboard';
import {loadExchangeSales,exchangeDaysForPeriod} from '../../lib/executivePosExchange';

async function readReport(token:()=>Promise<string|null>,signal:AbortSignal,fetchImpl:typeof fetch){
 const now=Date.now();
 const data=await loadExchangeSales({getToken:token,days:exchangeDaysForPeriod('7d',now),signal,fetchImpl});
 if(data.disabled||data.failedDays.length)throw Error('Incomplete exchange');
 const sales=buildExecutiveSales(data.rows,'7d',now);
 const alerts=buildExecutiveAlerts({sales,posState:posSourceState(data.rows,false,now).state,
  pendingReplyDrafts:0,unreadWhatsapp:0,avgRating:null,sources:[]});
 const csv=['date_ist,candidate_net_sales_inr,transactions,coverage',
  ...sales.series.map(d=>[d.date,d.netSales?.toFixed(2)??'',d.orders??'',d.hasData?'reported':'missing'].join(','))].join('\r\n');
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
  <p>Candidate snapshots · {sales.current.daysWithData} of 7 days reported. Blank cells indicate missing data.</p>
  {sales.current.daysWithData>0&&<a className="underline" download={'candidate-sales-'+sales.series[6].date+'.csv'} href={'data:text/csv;charset=utf-8,'+encodeURIComponent(csv)}>Download daily CSV</a>}
  <button type="button" className="rounded border p-2" onClick={reload}>Refresh weekly report</button>
  <h4>POS alerts</h4>
  {sales.comparisonNote&&<p>{sales.comparisonNote}</p>}
  {alerts.map(a=><article key={a.id}><strong>{a.severity} · {a.title}</strong><p>{a.detail}</p></article>)}
  {alerts.length===0&&sales.comparable&&<p>No POS alert triggered for this comparison.</p>}
 </section>;
}
