import {ownerAssurance} from '../../security/owner-session.mjs';
import {CandidatePeriodToolbar} from '../business/CandidatePeriodToolbar';
import {useEffect,useState} from 'react';
import type {CandidateAccess} from '../executive/SupabaseExecutiveDashboard';
import {SupabaseUnitEconomics} from './SupabaseUnitEconomics';
import {useCandidateSalesRange} from './useCandidateSalesRange';
import type {ExecutivePeriod} from '../../lib/executiveDashboard';
import type {CostingView} from '../../lib/candidateNavigation';
import './business-intelligence.css';

export function FoodCostingWorkspace({selectedPeriod,onPeriodChange,token,access,scopeKey,fetchImpl,active=true,view,onViewChange} :{selectedPeriod?:ExecutivePeriod;onPeriodChange?:(p:ExecutivePeriod)=>void;token:()=>Promise<string|null>;access:CandidateAccess;scopeKey:string;fetchImpl?:typeof fetch;active?:boolean;view?:CostingView;onViewChange?:(view:CostingView)=>void}){
 const allowed=access.ok===true&&access.role==='OWNER'&&ownerAssurance(access);
 const [localPeriod,setLocalPeriod]=useState<ExecutivePeriod>('7d');
 const period=selectedPeriod??localPeriod,setPeriod=onPeriodChange??setLocalPeriod;
 const {current,refresh}=useCandidateSalesRange({token,scopeKey,active:allowed&&active,period,setPeriod,fetchImpl});
 const exchange=current?.exchange;
 useEffect(()=>{
  if(!allowed||!active||!current||exchange?.disabled)return;
  const due=Date.now()+15*60_000;
  let requested=false;
  const check=()=>{
   if(!requested&&document.visibilityState==='visible'&&Date.now()>=due){
    requested=true;
    refresh();
   }
  };
  const timer=window.setTimeout(check,15*60_000);
  document.addEventListener('visibilitychange',check);
  return()=>{
   window.clearTimeout(timer);
   document.removeEventListener('visibilitychange',check);
  };
 },[allowed,active,current,exchange?.disabled,refresh]);
 if(!allowed)return <p role="status">Food Costing requires verified owner sign-in.</p>;
 return <section className="bi-module" aria-label="Food Costing and Menu Engineering">
  <header><h2>Food Costing &amp; Menu Engineering</h2><p>POS is the authoritative source of stock, recipes and recorded FIFO costs. PBOS provides read-only analysis and owner-entered costing plans. IST · INR.</p></header>
  <CandidatePeriodToolbar label="Food costing period" period={period} setPeriod={setPeriod} busy={!current} refresh={refresh} refreshLabel="Refresh POS evidence" />
  <p role="status">{!current?'Checking POS economics…':!exchange||exchange.disabled?'POS economics unavailable. Manual planning remains available.':exchange.economicsByDay?.length?exchange.economicsByDay.length+' day(s) with economics evidence across the fetched windows. Select Menu Engineering for selected-period details.':'No economics evidence in the fetched windows.'}</p>
  {exchange&&!exchange.disabled&&current&&<p>POS check started {new Date(current.now).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST. FIFO and BOM evidence refresh every 15 minutes while visible. {exchange.failedDays.length>0&&<strong>Incomplete exchange. {exchange.failedDays.length} days failed to load.</strong>}</p>}
  <SupabaseUnitEconomics key={scopeKey} exchange={exchange} period={period} now={current?.now??Date.now()} view={view} onViewChange={onViewChange}/>
  <p>Unsaved plans remain in this verified session while navigating. Save a local costing plan before refreshing or signing out.</p>
  <p>Current ingredient purchase prices, recipe-line quantities, and actual post-refund profitability require an approved POS projection. Do not infer them from historical FIFO totals.</p>
 </section>;
}
