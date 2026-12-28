import {ownerAssurance} from '../../security/owner-session.mjs';
import { useEffect, useState } from 'react';
import type {CandidateAccess} from '../executive/SupabaseExecutiveDashboard';
import {buttonSecondaryClass,cardClass} from '../ui/primitives';

const states={
 disabled:'Independent receiver disabled',
 unavailable:'Receiver configuration unavailable',
 binding_unavailable:'Configuration present; binding unavailable',
 binding_verified:'Configured outlet binding verified',
} as const;

export function CandidateWhatsappReadiness({token,access,scopeKey,fetchImpl=fetch}:{token:()=>Promise<string|null>;access:CandidateAccess;scopeKey:string;fetchImpl?:typeof fetch}){
 const allowed=access.ok&&access.role==='OWNER'&&ownerAssurance(access);
 const [attempt,refresh]=useState(0);
 const [result,setResult]=useState<{key:string;state:keyof typeof states|null}>();
 const key=JSON.stringify([scopeKey,attempt]);
 const current=result?.key===key?result:undefined;
 useEffect(()=>{
  if(!allowed||!attempt)return;
  const c=new AbortController(),{signal}=c;
  void(async()=>{
   const t=await token();if(!t||signal.aborted)throw Error();
   const r=await fetchImpl('/api/candidate/whatsapp-readiness',{headers:{Authorization:'Bearer '+t},cache:'no-store',credentials:'omit',signal});
   if(!r.ok)throw Error();const b=await r.json();
   if(b?.ok!==true||b.deliveryVerified!==false||!Object.hasOwn(states,b.state))throw Error();
   if(!signal.aborted)setResult({key,state:b.state});
  })().catch(()=>{if(!signal.aborted)setResult({key,state:null});});
  return()=>c.abort();
 },[allowed,attempt,key,token,fetchImpl]);
 if(!allowed)return null;
 return <section aria-label="Independent PBOS WhatsApp" className={cardClass+' p-4 space-y-3'}>
  <h3 className="font-semibold">Independent PBOS WhatsApp</h3>
  <p>On the shared number, WACRM accepts verified non-campaign enquiries without a keyword. This check confirms receiver configuration and outlet binding only.</p>
  <button type="button" className={buttonSecondaryClass} disabled={attempt>0&&!current} onClick={()=>refresh(n=>n+1)}>Check PBOS WhatsApp readiness</button>
  <p role="status">{current?(current.state?states[current.state]:'Readiness unavailable'):attempt?'Checking receiver binding…':'Receiver binding not verified'}</p>
  <p>Inbound delivery, conversation queue, consent, retention and outbound replies remain unverified. No message content is read or sent by this check.</p>
 </section>;
}
