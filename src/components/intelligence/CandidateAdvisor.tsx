import {ownerAssurance} from '../../security/owner-session.mjs';
import {useEffect,useState} from 'react';
import {growthWindows} from '../../services/growth-index-evidence.mjs';
import {advisorDays,posAdvice,growthAdvice,declineThreshold,minimumPriorCount,type Advice} from '../../lib/candidateAdvisor';
import {loadExchangeSales} from '../../lib/executivePosExchange';
import {parseGrowthIndex} from './CandidateGrowthIndex';
import {buttonSecondaryClass,cardClass} from '../ui/primitives';
import type {CandidateAccess} from '../executive/SupabaseExecutiveDashboard';

export function CandidateAdvisor({access,scopeKey,token,onNavigate,fetchImpl=fetch}:{access:CandidateAccess;scopeKey:string;token:()=>Promise<string|null>;onNavigate:(s:string)=>void;fetchImpl?:typeof fetch}){
 const allowed=access.ok&&access.role==='OWNER'&&ownerAssurance(access);
 const [end,setEnd]=useState(()=>growthWindows().current.endDate),[revision,refresh]=useState(0),[loaded,setLoaded]=useState<{key:string;items:Advice[]}|null>(null);
 const key=JSON.stringify([scopeKey,end,revision]);
 let windows:ReturnType<typeof growthWindows>|null;try{windows=growthWindows(end);}catch{windows=null;}
 useEffect(()=>{
  if(!allowed||!revision)return;
  try{growthWindows(end);}catch{return;}
  const a=new AbortController(),{signal}=a;
  void(async()=>{
   const pos=loadExchangeSales({getToken:token,days:advisorDays(end),signal,fetchImpl}).catch(()=>null);
   const growth=(async()=>{const t=await token();if(!t||signal.aborted)throw Error();
    const r=await fetchImpl('/api/candidate/growth-index?end='+encodeURIComponent(end),{headers:{Authorization:'Bearer '+t},credentials:'omit',cache:'no-store',signal});
    if(!r.ok)throw Error();return parseGrowthIndex(await r.json(),end);
   })().catch(()=>null);
   const [p,g]=await Promise.all([pos,growth]);
   if(!signal.aborted)setLoaded({key,items:[...posAdvice(p,end),...growthAdvice(g,end)].sort((a,b)=>Number(a.kind==='coverage')-Number(b.kind==='coverage'))});
  })();
  return()=>a.abort();
 },[allowed,key,revision,end,token,fetchImpl]);
 if(!allowed)return <p role="status">Verified owner sign-in required.</p>;
 const current=loaded?.key===key?loaded:null;
 return <section className={cardClass+' p-4 space-y-3'} aria-label="Evidence-first owner advisor">
  <h3 className="font-semibold">Owner action review</h3>
  <p>Deterministic evidence rules, not an AI model response, forecast or causal diagnosis. Read-only. Nothing is applied or sent.</p>
  <p>Review a decline of {Math.abs(declineThreshold)}% or more only with a prior count of at least {minimumPriorCount}. POS requires all 14 completed calendar-day snapshots, publication after the respective day ended and latest publication within 24 hours; not proof of shift closure. Provider comparison uses exact periods and the existing 14-day import freshness rule.</p>
  <label>Comparison period end (IST) <input type="date" className="border rounded p-2" value={end} onChange={e=>{setEnd(e.target.value);refresh(0);setLoaded(null);}}/></label>
  {windows?<p>Current {windows.current.startDate} – {windows.current.endDate} · Previous {windows.previous.startDate} – {windows.previous.endDate}</p>:<p role="alert">Choose a valid completed date in the last 90 days.</p>}
  <button type="button" className={buttonSecondaryClass} disabled={!windows||revision>0&&!current} onClick={()=>refresh(n=>n+1)}>Review evidence</button>
  {current?<><p role="status">{current.items.filter(i=>i.kind==='review').length} measured review prompts · {current.items.filter(i=>i.kind==='coverage').length} evidence checks. Not an all-clear assessment.</p>
   <ul className="space-y-2">{current.items.map(i=><li key={i.id} className="border rounded p-3"><strong>{i.title}</strong><p>{i.kind==='review'?'Measured review':'Evidence gap'} · {i.evidence}</p><p>{i.action}</p><button className={buttonSecondaryClass} type="button" onClick={()=>onNavigate(i.section)}>Open {i.section}</button></li>)}</ul>
  </>:revision>0?<p role="status">Reading scoped evidence…</p>:<p>Run a review to read stored evidence.</p>}
  <div className="border rounded p-3 space-y-2"><h4>Other decision sources</h4><p>Competitor comparisons, authoritative food costs and scoped outlet observations are not evaluated here. Review the owning workspaces; no claim of availability or completeness.</p>
  {['Competitor Intelligence','Food Costing & Menu Engineering','Equipment Intelligence','Settings & Connections'].map(s=><button type="button" className={buttonSecondaryClass+' mr-2'} key={s} onClick={()=>onNavigate(s)}>{s}</button>)}
  <p>Model access, forecasting, persistent action plans, owner approval execution and feedback history remain unverified.</p></div>
 </section>;
}
