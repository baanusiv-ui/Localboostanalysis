import {ownerAssurance} from '../../security/owner-session.mjs';
import {useEffect,useState} from 'react';
import {citationProviders,citationFields,summarizeCitations} from '../../services/citation-evidence.mjs';
import {buttonSecondaryClass,cardClass} from '../ui/primitives';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';
import type {CandidateAccess} from '../executive/SupabaseExecutiveDashboard';
type Row=ReturnType<typeof summarizeCitations>[number];
const states:Record<string,string>={unknown:'Not verified',invalid:'Invalid observation',stale:'Observation older than 30 days',reported:'Stored observation'};
const matches:Record<string,string>={unknown:'Not comparable',match:'Match',different_text:'Text differs — review'};
function parse(value:unknown):Row[]{
 const r=value as {ok?:boolean;syncMode?:string;rows?:Row[]};
 if(r?.ok!==true||r.syncMode!=='manual_import'||!Array.isArray(r.rows)||r.rows.length!==4)throw Error('Invalid report');
 const raw=r.rows.flatMap<Partial<NonNullable<Row['record']>>>((row,i)=>{
  if(row?.provider!==citationProviders[i].id||!Object.hasOwn(states,row.state))throw Error('Invalid provider');
  if(row.state==='reported'||row.state==='stale'){if(!row.record)throw Error('Missing observation');return [row.record];}
  if(row.record!==null)throw Error('Unexpected record');
  return row.state==='invalid'?[{documentId:citationProviders[i].documentId}]:[];
 });
 const calculated=summarizeCitations(raw);
 if(calculated.some((row,i)=>row.state!==r.rows![i].state||citationFields.some(f=>row.comparison[f]!==r.rows![i].comparison[f])))throw Error('Invalid comparison');
 return calculated;
}
export function CandidateCitationEvidence({token,access,scopeKey,fetchImpl=fetch}:{token:()=>Promise<string|null>;access:CandidateAccess;scopeKey:string;fetchImpl?:typeof fetch}){
 const allowed=access.ok&&access.role==='OWNER'&&ownerAssurance(access);
 const [revision,refresh]=useState(0),[loaded,setLoaded]=useState<{key:string;rows:Row[]|null}|null>(null);
 const key=JSON.stringify([scopeKey,revision]);
 useEffect(()=>{
  if(!allowed||revision===0)return;
  const controller=new AbortController(),{signal}=controller;
  void(async()=>{const t=await token();if(!t||signal.aborted)throw Error();
   const res=await fetchImpl('/api/candidate/citations',{headers:{Authorization:'Bearer '+t},credentials:'omit',cache:'no-store',signal});
   if(!res.ok)throw Error();const rows=parse(await res.json());if(!signal.aborted)setLoaded({key,rows});
  })().catch(()=>{if(!signal.aborted)setLoaded({key,rows:null});});
  return()=>controller.abort();
 },[allowed,revision,key,token,fetchImpl]);
 if(!allowed)return null;
 const current=loaded?.key===key?loaded:null,rows=current?.rows;
 return <section aria-label="Directory citation and NAP evidence" className={cardClass+' p-4 space-y-3 min-w-0'}>
  <h3 className="font-semibold">Directory citations · name, address and phone</h3>
  <p>Compare stored public listing observations against the scoped Google Business Profile observation. Manual imports only; no directory scans, listing edits or claim of absence from missing records. Text comparison is conservative; translated names and alternate address formats need human review.</p>
  <button className={buttonSecondaryClass} type="button" disabled={revision>0&&!current} onClick={()=>refresh(n=>n+1)}>Check stored citations</button>
  {rows?<><p role="status">{rows.slice(1).filter(r=>r.state==='reported').length} of 3 directories have fresh stored observations. Freshness limit: 30 days.</p>
   <ResponsiveTableContainer ariaLabel="Directory NAP comparisons">
    <table className="w-full text-sm"><thead><tr>{['Listing','Observation','Name','Address','Phone','Source reference'].map(h=><th scope="col" key={h} className="p-2 text-left">{h}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.provider} className="border-t"><td className="p-2">{r.label}{r.provider==='google_business_profile'?' (reference)':''}</td><td className="p-2">{states[r.state]}{r.record&&<div>{r.record.observedAt}</div>}</td>{citationFields.map(f=><td key={f} className="p-2">{r.record?.[f]??'—'}{r.provider!=='google_business_profile'&&<div>{matches[r.comparison[f]]}</div>}</td>)}<td className="p-2 break-all">{r.record?.reference??'—'}</td></tr>)}</tbody></table>
   </ResponsiveTableContainer>
   <p>Next action: obtain a dated listing observation for each unverified directory; review differences with the owner before changing any public listing.</p>
  </>:current?<p role="alert">Stored citation evidence could not be read.</p>:revision>0?<p role="status">Reading stored citations…</p>:<p>Directory consistency not verified. Check stored evidence when ready.</p>}
 </section>;
}
