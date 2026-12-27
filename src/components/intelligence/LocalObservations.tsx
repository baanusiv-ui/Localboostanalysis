import {useEffect,useState} from 'react';
import {buttonSecondaryClass} from '../ui/primitives';
import type {localSummary} from '../../services/local-observations.mjs';

type Report=ReturnType<typeof localSummary>;
const dateLabel=(date:string)=>date.slice(0,10)+(Date.now()-Date.parse(date)>30*86400000?' (stale)':'');

export function LocalObservations({token}:{token:()=>Promise<string|null>}){
 const [revision,refresh]=useState(0);
 const [result,setResult]=useState<Report|'missing'|'invalid'|'error'|'loading'>();
 useEffect(()=>{
  if(!revision)return;
  const controller=new AbortController(),{signal}=controller;
  setResult('loading');
  void (async()=>{
   const t=await token();
   if(!t||signal.aborted)throw Error();
   const response=await fetch('/api/candidate/search-evidence/local-observations',{
    headers:{Authorization:'Bearer '+t},credentials:'omit',cache:'no-store',signal
   });
   if(!response.ok)throw Error();
   const data=await response.json();
   if(data?.ok!==true||signal.aborted)throw Error();
   if(data.state==='missing'||data.state==='invalid')return setResult(data.state);
   const r:Report=data.report;
   if(data.state!=='reported'||!Array.isArray(r?.maps)||!Array.isArray(r.backlinks)||
      !Number.isSafeInteger(r.referringHosts)||!Number.isFinite(Date.parse(r.reviewedAt)))throw Error();
   setResult(r);
  })().catch(()=>{if(!signal.aborted)setResult('error');});
  return ()=>controller.abort();
 },[token,revision]);
 return <section className="space-y-2 break-words" aria-label="Reviewed local visibility">
  <h4>Maps rankings and local backlinks</h4>
  <p>Manual observations only. Live tracking unavailable. Observations older than 30 days are marked stale.</p>
  <button className={buttonSecondaryClass} type="button" disabled={result==='loading'} onClick={()=>refresh(n=>n+1)}>Read local observations</button>
  {result==='loading'&&<p role="status">Reading observations…</p>}
  {result==='missing'&&<p>No reviewed observations stored.</p>}
  {(result==='error'||result==='invalid')&&<p role="alert">Local evidence {result==='invalid'?'invalid':'unavailable'}.</p>}
  {typeof result==='object'&&<>
   <p>Reviewed {dateLabel(result.reviewedAt)} · UTC dates</p>
   {!result.maps.length&&<p>No Maps observations.</p>}
   {result.maps.map((r,i)=><p key={i}>{r.query} · {r.latE5/1e5}, {r.lngE5/1e5} · {r.device} · {r.language} · {dateLabel(r.observedAt)}
    <br/>Top {r.depth} · Outlet {r.rank??'outside range'} · {r.competitor} {r.competitorRank??'outside range'}
    <br/>{r.improvement===null?'No comparable prior rank':('Positions gained since '+dateLabel(r.priorAt)+': '+r.improvement)}</p>)}
   {result.backlinks.length?<p>Distinct referring hosts at last observation · {result.referringHosts}. Coverage limited to reviewed links. Authority score unavailable.</p>:<p>No local link evidence.</p>}
   {result.backlinks.map((b,i)=><p key={i}>{b.host} · {b.area} → {b.target} · {b.present?'Present':'Absent'} · {dateLabel(b.observedAt)}</p>)}
  </>}
 </section>;
}
