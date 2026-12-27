import {useEffect,useState} from 'react';
import {buttonSecondaryClass,cardClass} from '../ui/primitives';

const views:Record<string,Record<string,string>>={
 'Executive Dashboard':{finance:'Closed-period profit',footfall:'Visitor counts',reputation:'Review sample',inbox:'Inbox workload'},
 'Business Intelligence':{finance:'Profit and expenses',targets:'Target progress',forecast:'Revenue forecast',acquisition:'Campaign outcomes'},
 'Food Costing & Menu Engineering':{recipes:'Approved recipe costs',contribution:'Item contribution',handoff:'Recipe approval history'},
 'Social & Content Intelligence':{instagram:'Instagram reach',calendar:'Publication receipts'},
 'Conversion Intelligence':{acquisition:'Matched acquisition costs'},
 'Customers & Loyalty':{cohorts:'Returning customers',inbox:'Conversation assignments'},
 'Reputation & Sentiment':{reputation:'Reviewed themes and replies'},
 'Equipment Intelligence':{assets:'Maintenance due dates',footfall:'Hourly occupancy'},
 'Compliance & Inspections':{licences:'Inspection and expiry register'},
 'AI Advisor':{actions:'Recommendation decisions',forecast:'Closed-day forecast'},
 'Automation Centre':{workflows:'Schedule and run records'},
 'Reports & Alerts':{alerts:'Alert lifecycle'},
 'Settings & Connections':{outlet:'Outlet hours and currency'}
};
const messages:Record<string,string>={
 missing:'No approved snapshot available.',invalid:'Inconsistent evidence. Results withheld.',empty:'No records in this snapshot.',
 stale:'Snapshot is stale. Refresh the upstream evidence.',error:'Read failed. Retry or check connection access.'};
type Result={kind:string;state:string;source?:string;observedAt?:string;approvalRef?:string;lines?:string[]};
function parse(r:Result,kind:string){
 if(r?.kind!==kind)throw Error();
 if(r.state==='missing'||r.state==='invalid')return {kind,state:r.state} as Result;
 if(!['empty','reported','stale'].includes(r.state)||typeof r.source!=='string'||typeof r.approvalRef!=='string'||
  typeof r.observedAt!=='string'||!Number.isFinite(Date.parse(r.observedAt))||Date.parse(r.observedAt)>Date.now()+60000||
  !Array.isArray(r.lines)||r.lines.length>250||r.lines.some(s=>typeof s!=='string'||s.length>1024)||
  (r.state==='reported')!==(r.lines.length>0))throw Error();
 return r;
}
export function ApprovedEvidence({section,token}:{section:string;token:()=>Promise<string|null>}){
 const [request,choose]=useState<{kind:string}>(),[result,set]=useState<Result>();
 const options=views[section];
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
 return <section className={cardClass+' p-4 space-y-3 break-words'} aria-label="Approved evidence lookup">
  <h3>Read outlet snapshots</h3>
  <p>Each source has its own reporting period. Page filters do not change stored snapshots. No live requests to providers.</p>
  <div className="flex flex-wrap gap-2">{Object.entries(options).map(([kind,title])=>
   <button type="button" className={buttonSecondaryClass+' whitespace-normal'} key={kind} disabled={request?.kind===kind&&!result}
    aria-pressed={request?.kind===kind} onClick={()=>{set(undefined);choose({kind});}}>{title}</button>)}</div>
  {request&&!result&&<p role="status">Reading {options[request.kind]}…</p>}
  {result&&<><h4>{options[result.kind]}</h4>
   {result.observedAt&&<p>{result.source} · {result.observedAt} · Approval reference {result.approvalRef}</p>}
   {result.state==='reported'?<ul>{result.lines?.map((line,i)=><li className="border-t py-2" key={i}>{line}</li>)}</ul>:
    <p role={['error','invalid'].includes(result.state)?'alert':'status'}>{messages[result.state]}</p>}</>}
 </section>;
}
