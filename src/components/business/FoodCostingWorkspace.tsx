import {useEffect,useState} from 'react';
import type {CandidateAccess} from '../executive/SupabaseExecutiveDashboard';
import {SupabaseUnitEconomics} from './SupabaseUnitEconomics';
import {CANDIDATE_PERIODS,exchangeDaysForPeriod,loadExchangeSales,type ExchangeLoad} from '../../lib/executivePosExchange';
import type {ExecutivePeriod} from '../../lib/executiveDashboard';
import './business-intelligence.css';

export function FoodCostingWorkspace({token,access,scopeKey,fetchImpl}:{token:()=>Promise<string|null>;access:CandidateAccess;scopeKey:string;fetchImpl?:typeof fetch}){
 const allowed=access.ok===true&&access.role==='OWNER'&&access.aal==='aal2';
 const [period,setPeriod]=useState<ExecutivePeriod>('7d');
 const [revision,refresh]=useState(0);
 const [loaded,setLoaded]=useState<{key:string;exchange:ExchangeLoad|null;now:number}|null>(null);
 const key=JSON.stringify([scopeKey,period,revision]);
 useEffect(()=>{
  if(!allowed){setLoaded(null);return;}
  const abort=new AbortController(),now=Date.now();
  void loadExchangeSales({getToken:token,days:exchangeDaysForPeriod(period,now),signal:abort.signal,fetchImpl})
   .then(exchange=>{if(!abort.signal.aborted)setLoaded({key,exchange,now});})
   .catch(()=>{if(!abort.signal.aborted)setLoaded({key,exchange:null,now});});
  return()=>abort.abort();
 },[allowed,key,period,token,fetchImpl]);
 if(!allowed)return <p role="status">Food Costing requires verified owner MFA.</p>;
 const current=loaded?.key===key?loaded:null;
 const exchange=current?.exchange;
 useEffect(()=>{
  if(!allowed||!current||exchange?.disabled)return;
  const due=Date.now()+15*60_000;
  const check=()=>{
   if(document.visibilityState==='visible'&&Date.now()>=due)refresh(n=>n+1);
  };
  const timer=window.setTimeout(check,15*60_000);
  document.addEventListener('visibilitychange',check);
  return()=>{
   window.clearTimeout(timer);
   document.removeEventListener('visibilitychange',check);
  };
 },[allowed,current,exchange?.disabled]);
 return <section className="bi-module" aria-label="Food Costing and Menu Engineering">
  <header><h2>Food Costing &amp; Menu Engineering</h2><p>POS is the authoritative source of stock, recipes and recorded FIFO costs. PBOS provides read-only analysis and owner-entered costing plans. IST · INR.</p></header>
  <div className="bi-controls" role="radiogroup" aria-label="Food costing period">
   {CANDIDATE_PERIODS.map(p=><button key={p.id} type="button" role="radio" aria-checked={period===p.id} onClick={()=>setPeriod(p.id)}>{p.label}</button>)}
   <button type="button" onClick={()=>refresh(n=>n+1)}>Refresh POS evidence</button>
  </div>
  <p role="status">{!current?'Checking POS economics…':!exchange||exchange.disabled?'POS economics unavailable. Manual planning remains available.':exchange.economicsByDay?.length?exchange.economicsByDay.length+' day(s) with economics evidence across the fetched windows. Select Menu Engineering for selected-period details.':'No economics evidence in the fetched windows.'}</p>
  {exchange&&!exchange.disabled&&current&&<p>POS check started {new Date(current.now).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST. FIFO and BOM evidence refresh every 15 minutes while visible. {exchange.failedDays.length>0&&<strong>Incomplete exchange. {exchange.failedDays.length} daily requests failed.</strong>}</p>}
  <SupabaseUnitEconomics key={scopeKey} exchange={exchange} period={period} now={current?.now??Date.now()}/>
  <p>Current ingredient purchase prices, recipe-line quantities, and actual post-refund profitability require an approved POS projection. Do not infer them from historical FIFO totals.</p>
 </section>;
}
