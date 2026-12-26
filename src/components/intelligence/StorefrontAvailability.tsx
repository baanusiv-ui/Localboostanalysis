import React,{useEffect,useState} from 'react';

import {dueWebsiteMonitorJobs} from '../../config/websiteMonitoringSchedule';

type MenuEvidence={state:'reported'|'unavailable'|'invalid'|'not_checked';reportedItems:number|null;reportedSyncAt:string|null};
type Result={path:string;status:number|null;available:boolean;elapsedMs:number;menu?:MenuEvidence};
type Check={checkedAt:string;results:Result[]};
function menuEvidenceOk(r:Result,checkedAt:string){
 const m=r.menu;
 // Older backend responses have only HTTP evidence. Never imply menu sync from those.
 if(!m)return true;
 if(r.path!=='/api/menu'||!['reported','unavailable','invalid','not_checked'].includes(m.state))return false;
 if(m.state==='reported')return r.available&&typeof m.reportedItems==='number'&&Number.isSafeInteger(m.reportedItems)&&m.reportedItems>=0&&m.reportedItems<=5000&&typeof m.reportedSyncAt==='string'&&Number.isFinite(Date.parse(m.reportedSyncAt))&&Date.parse(m.reportedSyncAt)<=Date.parse(checkedAt)+120000;
 return m.reportedItems===null&&m.reportedSyncAt===null;
}
function menuLabel(r:Result){
 if(!r.menu||r.menu.state==='not_checked')return 'Menu status not verified';
 if(r.menu.state==='unavailable')return 'POS menu unavailable (not zero items)';
 if(r.menu.state==='invalid')return 'Menu response invalid or unverified';
 return 'Website reports '+r.menu.reportedItems+' public item(s) · Reported sync '+new Date(r.menu.reportedSyncAt!).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST · Not reconciled to current POS';
}
export function StorefrontAvailability({token,fetchImpl=fetch,automation=false}:{automation?:boolean;token:()=>Promise<string|null>;fetchImpl?:typeof fetch}){
  const [enabled,setEnabled]=useState(false);
  const ran=React.useRef('');
  const [check,setCheck]=useState<Check|null>();
  const [revision,refresh]=React.useReducer(n=>n+1,0);
  useEffect(()=>{
    if(!automation||!enabled||(revision>0&&check===undefined))return;
    const evaluate=()=>{
      if(document.visibilityState!=='visible')return;
      const job=dueWebsiteMonitorJobs(new Date()).find(j=>j.job==='availability');
      if(job && ran.current!==job.key){
        ran.current=job.key;
        setCheck(undefined);
        refresh();
      }
    };
    evaluate();
    const timer=window.setInterval(evaluate,60000);
    document.addEventListener('visibilitychange',evaluate);
    return ()=>{
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange',evaluate);
    };
  },[enabled,automation,revision,check]);
  useEffect(()=>{
    if(!revision)return;
    const controller=new AbortController();
    const {signal}=controller;
    void (async()=>{
      const credential=await token();
      if(!credential||signal.aborted)throw Error();
      const response=await fetchImpl('/api/candidate/storefront',{headers:{Authorization:'Bearer '+credential},signal,credentials:'omit',cache:'no-store'});
      if(!response.ok)throw Error();
      const data:Check=await response.json();
      if(!Number.isFinite(Date.parse(data.checkedAt))||data.results.length!==4||
        !data.results.every((r,i)=>r.path===['/ta','/en','/hi','/api/menu'][i]&&typeof r.available==='boolean'&&
          (r.status===null||Number.isInteger(r.status))&&(!r.available||r.status===200)&&Number.isSafeInteger(r.elapsedMs)&&r.elapsedMs>=0&&menuEvidenceOk(r,data.checkedAt)))throw Error();
      if(!signal.aborted)setCheck(data);
    })().catch(()=>{if(!signal.aborted)setCheck(null);});
    return ()=>controller.abort();
  },[revision,token,fetchImpl]);
  return <section className="space-y-2 p-4" aria-label="Website availability">
    <h3>96degree.co.in availability</h3>
    {automation&&<label className="block"><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/> Check once per day from 05:30 IST while visible. Leaving Automation Centre ends this session.</label>}
    <p>Checks HTTP reachability and the public menu response separately. Results may be reused for one minute. The reported menu timestamp is not proof of current POS accuracy.</p>
    <button type="button" className="rounded border p-2" disabled={revision>0&&check===undefined} onClick={()=>{setCheck(undefined);refresh();}}>Check storefront</button>
    {check===null?<p role="alert">Check unavailable</p>:check?<>
      <p>Checked {new Date(check.checkedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</p>
      <ul>{check.results.map(r=><li key={r.path}>{r.path} · {r.available?'Available (HTTP)':'Check failed'} · {r.status??'No response'} · {r.elapsedMs} ms{r.path==='/api/menu'&&<p>{menuLabel(r)}</p>}</li>)}</ul>
    </>:revision>0?<p role="status">Checking storefront…</p>:null}
  </section>;
}
