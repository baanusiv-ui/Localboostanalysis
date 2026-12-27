import {useEffect,useState} from 'react';
import {buttonSecondaryClass} from '../ui/primitives';
import type {localSummary} from '../../services/local-observations.mjs';

type Report=ReturnType<typeof localSummary>;
const dateLabel=(date:string)=>date.slice(0,10)+(Date.now()-Date.parse(date)>30*86400000?' (stale)':'');

export function LocalObservations({token,comparison=false}:{comparison?:boolean;token:()=>Promise<string|null>}){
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
   const validDate=(value:unknown)=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&Date.parse(value)<=Date.parse(r.reviewedAt);
   if(!validDate(r.reviewedAt)||Date.parse(r.reviewedAt)>Date.now()+60000||r.maps.length+r.backlinks.length>250||
    !r.maps.every(m=>m&&validDate(m.observedAt)&&(!m.priorAt||validDate(m.priorAt))&&
      ['query','device','language','competitor'].every(k=>typeof m[k]==='string')&&
      Number.isInteger(m.depth)&&m.depth>0&&m.depth<=100&&[m.rank,m.competitorRank].every(n=>n===null||Number.isInteger(n)&&n>0&&n<=m.depth)&&
      (m.rankGap===undefined||m.rankGap===(m.rank===null||m.competitorRank===null?null:m.rank-m.competitorRank)))||
    !r.backlinks.every(b=>b&&validDate(b.observedAt)&&typeof b.present==='boolean'&&typeof b.host==='string')||
    r.referringHosts!==new Set(r.backlinks.filter(b=>b.present).map(b=>b.host)).size)throw Error();
   setResult(r);
  })().catch(()=>{if(!signal.aborted)setResult('error');});
  return ()=>controller.abort();
 },[token,revision]);
 const comparable=typeof result==='object'?result.maps.filter(r=>r.locationId==='locations/10795263805288867929'&&r.competitorPlaceId&&r.evidenceRef):[];
 return <section className="space-y-2 break-words" aria-label={comparison?'Competitor comparison':'Reviewed local visibility'}>
  <h4>{comparison?'Competitor comparison':'Maps rankings and local backlinks'}</h4>
  {comparison&&<p>Google Maps observations with listing IDs and evidence references only. Each row uses its own date and search point. Competitor search volume and sales are unavailable.</p>}
  <p>Manual observations only. Live tracking unavailable. Observations older than 30 days are marked stale.</p>
  <button className={buttonSecondaryClass} type="button" disabled={result==='loading'} onClick={()=>refresh(n=>n+1)}>{comparison?'Compare Maps observations':'Read local observations'}</button>
  {result==='loading'&&<p role="status">Reading observations…</p>}
  {result==='missing'&&<p>No reviewed observations stored.</p>}
  {(result==='error'||result==='invalid')&&<p role="alert">Local evidence {result==='invalid'?'invalid':'unavailable'}.</p>}
  {typeof result==='object'&&<>
   <p>Reviewed {dateLabel(result.reviewedAt)} · UTC dates</p>
   {comparison?<>{!comparable.length&&<p>No identified competitor observations available.</p>}
    {comparable.map((r,i)=><article key={i} className="border rounded p-3 break-all">
     <strong>{r.competitor} · {r.query}</strong>
     <p>{r.latE5/1e5}, {r.lngE5/1e5} · {r.language} · {r.device} · {dateLabel(r.observedAt)} · Top {r.depth}</p>
     <p>Outlet {r.rank??'outside range'} · Competitor {r.competitorRank??'outside range'}</p>
     <p>{r.rankGap==null?'Rank gap unavailable':r.rankGap>0?'Outlet trails by '+r.rankGap:'Outlet leads by '+Math.abs(r.rankGap)}</p>
     {r.priorAt&&<p>Positions gained since {dateLabel(r.priorAt)} · Outlet {r.improvement??'unavailable'} · Competitor {r.competitorImprovement??'unavailable'}</p>}
     <p>Place {r.competitorPlaceId} · Evidence {r.evidenceRef}</p>
    </article>)}</>:<>
   {!result.maps.length&&<p>No Maps observations.</p>}
   {result.maps.map((r,i)=><p key={i}>{r.query} · {r.latE5/1e5}, {r.lngE5/1e5} · {r.device} · {r.language} · {dateLabel(r.observedAt)}
    <br/>{r.locationId?'Evidence '+r.evidenceRef:'Listing identity unverified'} · Top {r.depth} · Outlet {r.rank??'outside range'} · {r.competitor} {r.competitorRank??'outside range'}
    <br/>{r.improvement===null?'No comparable prior rank':('Positions gained since '+dateLabel(r.priorAt)+': '+r.improvement)}</p>)}
   {result.backlinks.length?<p>Distinct referring hosts at last observation · {result.referringHosts}. Coverage limited to reviewed links. Authority score unavailable.</p>:<p>No local link evidence.</p>}
   {result.backlinks.map((b,i)=><p key={i} className="break-all">{b.sourcePage??b.host} · {b.area} → {b.target} · {b.present?'Present':'Absent'} · {dateLabel(b.observedAt)}
    <br/>{b.change} · {b.linkType??'Type unknown'} · {b.relevance??'Relevance unknown'} · Evidence {b.evidenceRef??'unavailable'}</p>)}
   </>}
  </>}
 </section>;
}
