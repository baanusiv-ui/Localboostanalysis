import {ownerAssurance} from '../../security/owner-session.mjs';
import {useEffect,useState} from 'react';
import {growthWindows,summarizeGrowthIndex,growthPillars,indexVersion} from '../../services/growth-index-evidence.mjs';
import {buttonSecondaryClass,cardClass} from '../ui/primitives';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';
import type {CandidateAccess} from '../executive/SupabaseExecutiveDashboard';

type Window={startDate:string;endDate:string};
type Pillar={id:string;label:string;metric:string;weight:number;section:string;state:string;current:number|null;previous:number|null;deltaPct:number|null;component:number|null};
export type GrowthIndexReport={version:string;eligible:number;total:number;index:number|null;current:Window;previous:Window;pillars:Pillar[]};
const stateLabel:Record<string,string>={missing:'Missing comparable evidence',invalid:'Invalid/unavailable source',stale:'Import older than 14 days',blocked:'M5 review evidence incomplete',zero_baseline:'Prior period zero; change not defined',reported:'Comparable evidence'};
export function parseGrowthIndex(v:unknown,end:string):GrowthIndexReport{
 const r=v as GrowthIndexReport&{ok?:boolean;source?:string;syncMode?:string};
 const expected=growthWindows(end);
 if(r?.ok!==true||r.source!=='Windsor.ai'||r.syncMode!=='manual_import'||r.version!==indexVersion||r.current?.startDate!==expected.current.startDate||r.current?.endDate!==expected.current.endDate||r.previous?.startDate!==expected.previous.startDate||r.previous?.endDate!==expected.previous.endDate||!Array.isArray(r.pillars)||r.pillars.length!==growthPillars.length)throw Error('Invalid report');
 const facts=Object.fromEntries(r.pillars.map((p,i)=>{
  if(p?.id!==growthPillars[i].id||!Object.hasOwn(stateLabel,p.state))throw Error('Invalid pillar');
  if(p.state==='reported'||p.state==='zero_baseline'){
   if(!Number.isSafeInteger(p.current)||p.current!<0||!Number.isSafeInteger(p.previous)||p.previous!<0)throw Error('Invalid counts');
   return [p.id,{state:'reported',current:p.current,previous:p.previous}];
  }
  if(p.current!==null||p.previous!==null)throw Error('Invalid missing counts');
  return [p.id,{state:p.state}];
 }));
 const calculated=summarizeGrowthIndex(facts);
 if(r.eligible!==calculated.eligible||r.total!==calculated.total||r.index!==calculated.index||r.pillars.some((p,i)=>p.state!==calculated.pillars[i].state||p.deltaPct!==calculated.pillars[i].deltaPct||p.component!==calculated.pillars[i].component))throw Error('Index mismatch');
 return {...expected,...calculated};
}
export function CandidateGrowthIndex({access,scopeKey,token,onNavigate,fetchImpl=fetch}:{access:CandidateAccess;scopeKey:string;token:()=>Promise<string|null>;onNavigate:(s:string)=>void;fetchImpl?:typeof fetch}){
 const allowed=access.ok&&access.role==='OWNER'&&ownerAssurance(access);
 const [end,setEnd]=useState(()=>growthWindows().current.endDate),[revision,refresh]=useState(0),[loaded,setLoaded]=useState<{key:string;report:GrowthIndexReport|null}|null>(null);
 const key=JSON.stringify([scopeKey,end,revision]);
 let windows:ReturnType<typeof growthWindows>|null;try{windows=growthWindows(end);}catch{windows=null;}
 useEffect(()=>{
  if(!allowed||!revision)return;
  try{growthWindows(end);}catch{return;}
  const a=new AbortController(),{signal}=a;
  void(async()=>{const t=await token();if(!t||signal.aborted)throw Error();
   const r=await fetchImpl('/api/candidate/growth-index?end='+encodeURIComponent(end),{headers:{Authorization:'Bearer '+t},credentials:'omit',cache:'no-store',signal});
   if(!r.ok)throw Error();const report=parseGrowthIndex(await r.json(),end);if(!signal.aborted)setLoaded({key,report});
  })().catch(()=>{if(!signal.aborted)setLoaded({key,report:null});});
  return()=>a.abort();
 },[allowed,key,revision,end,token,fetchImpl]);
 if(!allowed)return <p role="status">Verified owner sign-in required.</p>;
 const current=loaded?.key===key?loaded:null,report=current?.report;
 return <section className={cardClass+' p-4 space-y-3 min-w-0'} aria-label="Digital Growth Index">
  <h3 className="font-semibold">Digital Growth Index · evidence and momentum</h3>
  <p className="text-sm">Proposed advisory model digital-momentum-v1. Five equal 20% pillars, comparing identical adjacent seven-day periods. Component = 50 + half the percentage change capped at ±100%; full index = weighted average. Not a financial, ranking or business health score.</p>
  <p>Requires all five verified comparable pillars, positive prior baseline and retrieval within 14 days. Missing, invalid, stale or zero baseline is not zero momentum. M5 requires complete original-creation review cohorts; overall score remains unavailable until all five pillars qualify.</p>
  <label>Current period end date (IST) <input type="date" value={end} onChange={e=>{setEnd(e.target.value);refresh(0);setLoaded(null);}} className="border rounded p-2"/></label>
  {windows?<p className="text-sm">Current {windows.current.startDate} – {windows.current.endDate} · Previous {windows.previous.startDate} – {windows.previous.endDate}</p>:<p role="alert">Choose a valid completed date in the last 90 days.</p>}
  <button type="button" className={buttonSecondaryClass} disabled={!windows||(revision>0&&!current)} onClick={()=>refresh(n=>n+1)}>Compare stored growth evidence</button>
  {current&&!report?<p role="alert">Growth evidence could not be read.</p>:report?<><p role="status">Comparable pillars: {report.eligible} of {report.total} · Index: {report.index===null?'Unavailable — insufficient evidence':report.index.toFixed(1)}</p>
   <ResponsiveTableContainer ariaLabel="Digital growth evidence comparison">
    <table className="w-full text-sm"><thead><tr>{['Pillar and metric','Current','Previous','Change','Component / 100','Coverage','Details'].map(h=><th className="text-left p-2" scope="col" key={h}>{h}</th>)}</tr></thead><tbody>{report.pillars.map(p=><tr key={p.id} className="border-t"><td className="p-2">{p.label} · {p.metric} ({p.weight}%)</td><td className="p-2">{p.current??'—'}</td><td className="p-2">{p.previous??'—'}</td><td className="p-2">{p.deltaPct===null?'—':p.deltaPct.toFixed(1)+'%'}</td><td className="p-2">{p.component===null?'—':p.component.toFixed(1)}</td><td className="p-2">{stateLabel[p.state]}</td><td className="p-2"><button type="button" className={buttonSecondaryClass} onClick={()=>onNavigate(p.section)}>{p.section}</button></td></tr>)}</tbody></table>
   </ResponsiveTableContainer>
  </>:revision>0?<p role="status">Reading stored evidence…</p>:<p>Index unavailable until comparable records are checked.</p>}
  <p>Source: existing scoped provider imports only. Review recommendations in AI Advisor; connection diagnostics belong in Settings &amp; Connections.</p>
  <button type="button" className={buttonSecondaryClass} onClick={()=>onNavigate('Settings & Connections')}>Settings &amp; Connections</button>
 </section>;
}
