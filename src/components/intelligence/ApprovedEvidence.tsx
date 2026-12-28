import { ResponsiveTableContainer } from '../ResponsiveTableContainer';
import {useEffect,useState} from 'react';
import {ChartCard,buttonSecondaryClass,cardClass} from '../ui/primitives';

import {entryFor,type CandidateView} from '../../lib/candidateNavigation';
const messages:Record<string,string>={
 missing:'No approved snapshot available.',invalid:'Inconsistent evidence. Results withheld.',empty:'No records in this snapshot.',
 stale:'Snapshot is stale. Refresh the upstream evidence.',error:'Read failed. Retry or check connection access.'};
type Hour={hour:string;entries:number;exits:number};
function HourlyTraffic({hours}:{hours:Hour[]}){
 const max=Math.max(1,...hours.flatMap(row=>[row.entries,row.exits]));
 return <ChartCard title="Hourly traffic (IST)" description="Entry and exit counts share the same scale.">
  <ResponsiveTableContainer ariaLabel="Hourly entries and exits">
  <table className="w-full text-sm"><thead><tr><th>Hour</th><th>In</th><th>Out</th></tr></thead>
   <tbody>{hours.map(row=><tr key={row.hour}><th scope="row">{row.hour}:00</th>
    {[row.entries,row.exits].map((count,i)=><td key={i} className="text-center">
     <meter aria-hidden="true" className="w-full block" max={max} value={count}/>{count}
    </td>)}
   </tr>)}</tbody>
  </table>
  </ResponsiveTableContainer>
 </ChartCard>;
}
type Result={scheduleCount?:number;runCount?:number;failures?:number[];hourly?:Hour[];kind:string;state:string;source?:string;observedAt?:string;approvalRef?:string;lines?:string[]};
function parse(r:Result,kind:string){
 if(r?.kind!==kind)throw Error();
 if(r.state==='missing'||r.state==='invalid')return {kind,state:r.state} as Result;
 if(!['empty','reported','stale'].includes(r.state)||typeof r.source!=='string'||typeof r.approvalRef!=='string'||
  typeof r.observedAt!=='string'||!Number.isFinite(Date.parse(r.observedAt))||Date.parse(r.observedAt)>Date.now()+60000||
  !Array.isArray(r.lines)||r.lines.length>250||r.lines.some(s=>typeof s!=='string'||s.length>1024)||
  (r.state==='reported')!==(r.lines.length>0))throw Error();
 if(kind==='workflows'&&r.state==='reported'){
  const {scheduleCount:s,runCount:n,failures}=r;
  if(s===undefined||n===undefined||!Array.isArray(failures)||![s,n].every(x=>Number.isSafeInteger(x)&&x>=0)||s+n>r.lines.length||
    failures.some(i=>!Number.isSafeInteger(i)||i<0||i>=n))throw Error();
 }
 if(kind==='footfall'&&r.state==='reported'){
  if(r.source!=='smartconnect'||!Array.isArray(r.hourly)||!r.hourly.length||r.hourly.length>24||
    r.hourly.some((row,i)=>row.hour!==String(i).padStart(2,'0')||
     ![row.entries,row.exits].every(n=>Number.isSafeInteger(n)&&n>=0)))throw Error();
  if(Date.now()-Date.parse(r.observedAt)>300000)return {kind,state:'stale'};
 }
 return r;
}
function snapshotLines(result:Result,view?:CandidateView){
 const lines=result.lines??[];
 if(result.kind!=='workflows')return lines.slice(0,result.hourly?2:undefined);
 const {scheduleCount:s=0,runCount:n=0,failures=[]}=result;
 if(view==='schedules')return lines.slice(0,s);
 if(view==='history')return lines.slice(s,s+n);
 if(view==='recovery')return failures.map(i=>lines[s+i]);
 return lines.slice(s+n);
}
export function ApprovedEvidence({section,token,view}:{section:string;view?:CandidateView;token:()=>Promise<string|null>}){
 const [request,choose]=useState<{kind:string}>(),[loaded,save]=useState<{result:Result;token:typeof token}>();
 const result=loaded?.token===token?loaded.result:undefined;
 const set=(value?:Result)=>save(value?{result:value,token}:undefined);
 useEffect(()=>{
  if(!result?.observedAt||result.state!=='reported')return;
  const {kind}=result;
  const ttl=kind==='footfall'?300000:kind==='inbox'?900000:86400000;
  const timer=setTimeout(()=>set({kind,state:'stale'}),Math.max(0,Date.parse(result.observedAt)+ttl-Date.now()));
  return ()=>clearTimeout(timer);
 },[result]);
 const options=entryFor(section)?.snapshots;
 useEffect(()=>{
  if(!request)return;
  const {kind}=request;
  const controller=new AbortController(),{signal}=controller;
  void(async()=>{
   const t=await token();if(!t||signal.aborted)throw Error();
   const response=await fetch('/api/candidate/approved-evidence/'+kind,{signal,credentials:'omit',cache:'no-store',headers:{Authorization:'Bearer '+t}});
   if(!response.ok)throw Error();
   const value=parse(await response.json(),kind);
   if(!signal.aborted)set(value);
  })().catch(()=>{if(!signal.aborted)set({kind,state:'error'});});
  return ()=>controller.abort();
 },[request,token]);
 if(!options)return null;
 const lines=result?snapshotLines(result,view):[];
 return <section className={cardClass+' p-4 space-y-3 break-words'} aria-label="Approved evidence lookup">
  <h3>{section} snapshots</h3>
  <p>Each source has its own reporting period. Page filters do not change stored snapshots. No live requests to providers.</p>
  <div className="flex flex-wrap gap-2">{Object.entries(options).map(([kind,title])=>
   <button type="button" className={buttonSecondaryClass+' whitespace-normal'} key={kind} disabled={request?.kind===kind&&!result}
    aria-pressed={request?.kind===kind} onClick={()=>{set(undefined);choose({kind});}}>{title}</button>)}</div>
  {request&&!result&&<p role="status">Reading {options[request.kind]}…</p>}
  {result&&<><h4>{options[result.kind]}</h4>
   {result.observedAt&&<p>{result.source} · {result.observedAt} · Approval reference {result.approvalRef}</p>}
   {result.kind==='footfall'&&result.state==='reported'&&result.hourly&&<HourlyTraffic hours={result.hourly}/>}
   {result.state==='reported'&&lines.length?<ul>{lines.map((line,i)=><li className="border-t py-2" key={i}>{line}</li>)}</ul>:
    <p role={['error','invalid'].includes(result.state)?'alert':'status'}>{result.state==='reported'?'No matching records in this snapshot.':messages[result.state]}</p>}</>}
 </section>;
}
