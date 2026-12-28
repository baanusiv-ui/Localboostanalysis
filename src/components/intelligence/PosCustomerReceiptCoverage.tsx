import {ownerAssurance} from '../../security/owner-session.mjs';
import {useState,useEffect} from 'react';
import {parseReceiptCoverageSummary} from '../../services/pos-customer-receipt-coverage.mjs';
import {cardClass,buttonSecondaryClass,KpiGrid,KpiCard} from '../ui/primitives';
import type {CandidateAccess} from '../executive/SupabaseExecutiveDashboard';
type Result=ReturnType<typeof parseReceiptCoverageSummary>;
export function PosCustomerReceiptCoverage({token,access,scopeKey,fetchImpl=fetch}:{token:()=>Promise<string|null>;access:CandidateAccess;scopeKey:string;fetchImpl?:typeof fetch}){
 const allowed=access.ok&&access.role==='OWNER'&&ownerAssurance(access);
 const [day,setDay]=useState(''),[attempt,refresh]=useState(0);
 const [result,setResult]=useState<{key:string;summary:Result;failed:boolean;missingContract?:boolean}>();
 const key=JSON.stringify([scopeKey,day,attempt]);
 const current=result?.key===key?result:undefined;
 useEffect(()=>{
  if(!allowed||!attempt)return;
  const controller=new AbortController(),{signal}=controller;
  void(async()=>{
   const t=await token();if(!t||signal.aborted)throw Error();
   const response=await fetchImpl('/api/candidate/pos-exchange/customer-coverage'+(day?'?day='+encodeURIComponent(day):''),{headers:{Authorization:'Bearer '+t},credentials:'omit',cache:'no-store',signal});
   if(response.status===503){
     const error=await response.json();
     if(error?.ok===false&&error.state==='contract_missing'){
       if(!signal.aborted)setResult({key,summary:null,failed:true,missingContract:true});
       return;
     }
   }
   if(!response.ok)throw Error();const b=await response.json();
   if(b?.ok!==true||b.source!=='pos_pbos_exchange.customer_receipt_coverage_daily'||b.requestedDay!==(day||null)||b.marketingConsentVerified!==false)throw Error();
   const summary=parseReceiptCoverageSummary(b.summary);
   if(summary&&day&&summary.businessDay!==day)throw Error();
   if(!signal.aborted)setResult({key,summary,failed:false});
  })().catch(()=>{if(!signal.aborted)setResult({key,summary:null,failed:true});});
  return()=>controller.abort();
 },[allowed,attempt,day,key,token,fetchImpl]);
 if(!allowed)return null;
 const summary=current?.summary;
 return <section className={cardClass+' p-4 space-y-3'} aria-label="POS customer receipt coverage">
  <h3 className="font-semibold">POS purchase identity coverage</h3>
  <p>Gross verified POS bills, including later refunds. Identified contacts count only recorded receipt consent, not total customers, visits, marketing consent or loyalty membership.</p>
  <label>IST day (blank for latest source revision) <input type="date" value={day} onChange={e=>{setDay(e.target.value);refresh(0);}} className="rounded border p-2"/></label>
  <button type="button" className={buttonSecondaryClass} disabled={attempt>0&&!current} onClick={()=>refresh(n=>n+1)}>Check POS receipt coverage</button>
  <p role="status">{!current?(attempt?'Checking POS evidence…':'Not verified'):current.missingContract?'POS receipt coverage feed is not installed.':current.failed?'POS evidence unavailable / held':!summary?'No coverage for the latest POS source revision; missing is not zero':`${summary.businessDay} IST · POS source revision ${summary.revision}`}</p>
  {summary&&<KpiGrid>
   <KpiCard label="Gross verified bills" value={summary.grossVerifiedBills}/>
   <KpiCard label="Receipt-consented bills" value={summary.receiptConsentedBills}/>
   <KpiCard label="Unidentified bills" value={summary.unidentifiedBills}/>
   <KpiCard label="Distinct known receipt contacts" value={summary.distinctConsentedContacts}/>
  </KpiGrid>}
  <p>Only anonymous aggregate counts cross from POS. No customer messaging is enabled by this evidence.</p>
 </section>;
}
