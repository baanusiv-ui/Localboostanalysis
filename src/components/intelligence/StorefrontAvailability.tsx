import React,{useEffect,useState} from 'react';

type Result={path:string;status:number|null;available:boolean;elapsedMs:number};
type Check={checkedAt:string;results:Result[]};
export function StorefrontAvailability({token,fetchImpl=fetch}:{token:()=>Promise<string|null>;fetchImpl?:typeof fetch}){
  const [check,setCheck]=useState<Check|null>();
  const [revision,refresh]=React.useReducer(n=>n+1,0);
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
          (r.status===null||Number.isInteger(r.status))&&(!r.available||r.status===200)&&Number.isSafeInteger(r.elapsedMs)))throw Error();
      if(!signal.aborted)setCheck(data);
    })().catch(()=>{if(!signal.aborted)setCheck(null);});
    return ()=>controller.abort();
  },[revision,token,fetchImpl]);
  return <section className="space-y-2 p-4" aria-label="Website availability">
    <h3>96degree.co.in availability</h3>
    <p>Checks HTTP status and content type. Results may be reused for one minute. Menu accuracy is unverified.</p>
    <button type="button" className="rounded border p-2" disabled={revision>0&&check===undefined} onClick={()=>{setCheck(undefined);refresh();}}>Check storefront</button>
    {check===null?<p role="alert">Check unavailable</p>:check?<>
      <p>Checked {new Date(check.checkedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</p>
      <ul>{check.results.map(r=><li key={r.path}>{r.path} · {r.available?'Available':'Check failed'} · {r.status??'No response'} · {r.elapsedMs} ms</li>)}</ul>
    </>:revision>0?<p role="status">Checking storefront…</p>:null}
  </section>;
}
