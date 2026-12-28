import {ownerAssurance} from '../../security/owner-session.mjs';
import {LocalObservations} from './LocalObservations';
import {useEffect,useState} from 'react';
import type {CandidateAccess} from '../executive/SupabaseExecutiveDashboard';
import {KpiCard,KpiGrid,StateBlock,cardClass,buttonSecondaryClass} from '../ui/primitives';
import {ResponsiveTableContainer} from '../ResponsiveTableContainer';
type Row={day:string;retrievedAt:string;impressions:number;callClicks:number;directionRequests:number;websiteClicks:number};
const fields=['impressions','callClicks','directionRequests','websiteClicks'] as const;
function parse(data:unknown):Row[]{
 if(!data||typeof data!=='object')throw Error('Invalid source');
 const v=data as {ok?:unknown;syncMode?:unknown;rows?:unknown};
 if(v.ok!==true||v.syncMode!=='manual_import'||!Array.isArray(v.rows)||v.rows.length>30)throw Error('Invalid source');
 const seen=new Set<string>();
 return v.rows.map(raw=>{
  const r=raw as Row;
  if(!r||typeof r.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(r.day)||!Number.isFinite(Date.parse(r.day))||new Date(r.day+'T00:00:00Z').toISOString().slice(0,10)!==r.day||seen.has(r.day)||typeof r.retrievedAt!=='string'||!Number.isFinite(Date.parse(r.retrievedAt))||!fields.every(k=>Number.isSafeInteger(r[k])&&r[k]>=0))throw Error('Invalid record');
  seen.add(r.day);
  return r;
 }).sort((a,b)=>a.day.localeCompare(b.day));
}
export function CandidateGbpPerformance({token,access,scopeKey}:{token:()=>Promise<string|null>;access:CandidateAccess|null;scopeKey:string}){
 const allowed=access?.ok===true&&access.role==='OWNER'&&ownerAssurance(access);
 const [rev,refresh]=useState(0),[loaded,setLoaded]=useState<{key:string;rows:Row[]|null}|null>(null);
 const [from,setFrom]=useState(''),[to,setTo]=useState('');
 const key=JSON.stringify([scopeKey,rev]);
 useEffect(()=>{
  if(!allowed){setLoaded(null);return;}
  const abort=new AbortController();
  void(async()=>{
   const t=await token();if(!t||abort.signal.aborted)throw Error('Session required');
   const response=await fetch('/api/candidate/gbp-performance',{headers:{Authorization:'Bearer '+t},cache:'no-store',credentials:'omit',signal:abort.signal});
   if(!response.ok)throw Error('Source unavailable');
   const rows=parse(await response.json());
   if(!abort.signal.aborted)setLoaded({key,rows});
  })().catch(()=>{if(!abort.signal.aborted)setLoaded({key,rows:null});});
  return()=>abort.abort();
 },[allowed,key,token]);
 if(!allowed)return null;
 const current=loaded?.key===key?loaded:null,rows=current?.rows;
 const invalidRange=Boolean(from&&to&&from>to);
 const selected=invalidRange?[]:(rows??[]).filter(r=>(!from||r.day>=from)&&(!to||r.day<=to));
 const total=(field:typeof fields[number])=>selected.length?selected.reduce((n,r)=>n+r[field],0):null;
 const latest=rows?.length?new Date(Math.max(...rows.map(r=>Date.parse(r.retrievedAt)))).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):null;
 return <section aria-label="Google Business Profile performance" className={cardClass+' p-4 space-y-3'}>
  <header><h3 className="text-lg font-semibold">Google Business Profile</h3><p>Search and Maps performance · Windsor.ai verified source import</p><p className="text-xs">Manual import only. Refresh reads stored records; it does not sync Google. Missing dates are not zeros.</p><button className={buttonSecondaryClass} type="button" onClick={()=>refresh(n=>n+1)}>Refresh stored GBP data</button></header>
  {!current?<StateBlock kind="loading" title="Loading imported Google metrics…"/>:!rows?<StateBlock kind="error" title="Google records could not be read." onRetry={()=>refresh(n=>n+1)}/>:!rows.length?<StateBlock kind="empty" title="No imported Google records available."/>:<>
   <p className="text-sm">{rows.length} recorded days · {rows[0].day} to {rows[rows.length-1].day} · Latest import (IST): {latest}</p>
   <div className="flex flex-wrap gap-3 items-end"><label>From date<input className="block w-full" type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>To date<input className="block w-full" type="date" value={to} onChange={e=>setTo(e.target.value)}/></label><button type="button" className={buttonSecondaryClass} onClick={()=>{setFrom('');setTo('');}}>Clear dates</button></div>
   {invalidRange?<p role="alert">Start date must be on or before end date.</p>:<p role="status">{selected.length} of {rows.length} imported days selected. Totals include recorded days only.</p>}
   <KpiGrid>{([['Search and Maps impressions','impressions'],['Direction requests','directionRequests'],['Call clicks','callClicks'],['Website clicks','websiteClicks']] as const).map(([label,field])=><KpiCard key={field} label={label} value={total(field)}/>)}</KpiGrid>
   <ResponsiveTableContainer ariaLabel="Imported daily Google performance">
    <table className="w-full text-sm"><caption>Recorded daily metrics</caption><thead><tr>{['Date','Impressions','Directions','Calls','Website clicks'].map(h=><th scope="col" key={h}>{h}</th>)}</tr></thead><tbody>{selected.map(r=><tr key={r.day}><td>{r.day}</td><td>{r.impressions}</td><td>{r.directionRequests}</td><td>{r.callClicks}</td><td>{r.websiteClicks}</td></tr>)}</tbody></table>
   </ResponsiveTableContainer>
   {!selected.length&&!invalidRange&&<StateBlock kind="empty" title="No imported records in the selected period."/>}
  </>}
  <LocalObservations key={scopeKey} token={token}/>
 </section>;
}
