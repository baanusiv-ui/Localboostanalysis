import React,{useEffect,useState} from 'react';
import {PosExchangeCandidatePanel} from './PosExchangeCandidatePanel';
import { ResponsiveTableContainer } from './ResponsiveTableContainer';
import {sections} from '../services/section-names.mjs';
type Row={collection:string;records:number;latest:string};
export function RetainedSections({token}:{token:()=>Promise<string|null>}){
 const [section,select]=useState('Executive Dashboard');
 const [rows,setRows]=useState<Row[]|null>(null);
 const [error,setError]=useState(false);
 const [revision,reload]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setRows(null);setError(false);
  void(async()=>{
   const t=await token();
   if(!t)throw Error();
   const r=await fetch('/api/candidate/intelligence?section='+encodeURIComponent(section),{headers:{Authorization:'Bearer '+t},cache:'no-store',signal:controller.signal});
   if(!r.ok)throw Error();
   const data=await r.json();
   if(!controller.signal.aborted)setRows(data.rows);
  })().catch(()=>{if(!controller.signal.aborted)setError(true)});
  return ()=>controller.abort();
 },[section,token,revision]);
 return <section>
 <label>Intelligence section<select value={section} onChange={e=>{setRows(null);select(e.target.value)}}>{Object.keys(sections).map(s=><option key={s}>{s}</option>)}</select></label>
 <button onClick={()=>reload(n=>n+1)}>Refresh</button>
 {error?<p role="alert">Could not verify access or read this section.</p>:!rows?<p>Checking source data…</p>:<>
 {section==='AI Advisor'&&<p>Forecasts and production recommendations are unavailable until authoritative sales history is established.</p>}
 {section!=='Sales Intelligence'&&(rows.length?
 <ResponsiveTableContainer ariaLabel="Available intelligence source records">
 <table><caption>Available source records</caption><thead><tr><th>Source</th><th>Records</th><th>Last update (IST)</th></tr></thead>
 <tbody>{rows.map(row=><tr key={row.collection}><td>{row.collection.replace(/^pbos/,'').replace(/([a-z])([A-Z])/g,'$1 $2')}</td><td>{row.records}</td><td>{new Date(row.latest).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}</td></tr>)}</tbody></table>
 </ResponsiveTableContainer>:<p>No source records available for this section.</p>)}
 {['Executive Dashboard','Sales Intelligence','Business Intelligence'].includes(section)&&<PosExchangeCandidatePanel key={revision} getAccessToken={token}/>}
 </>}
 </section>;
}
