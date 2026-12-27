import React,{useState,useEffect} from 'react';
import {sealFacilities,verifyFacilities} from '../../lib/facilityArchive';

type Entry={section:string;requests:number;latest:string};
export function FacilitiesBackup({token,fetchImpl=fetch}:{token:()=>Promise<string|null>;fetchImpl?:typeof fetch}){
 const [pass,setPass]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const [history,setHistory]=useState<Entry[]>();
 const controller=React.useRef<AbortController|null>(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 async function run(action:'backup'|'access-history'|'verify',file?:File){
  if(busy)return;
  const abort=new AbortController();
  controller.current=abort;
  setBusy(true);setNotice('');
  if(action==='access-history')setHistory(undefined);
  try{
   if(action==='verify'){
    if(!file||file.size>12000000)throw Error();
    const result=await verifyFacilities(await file.text(),pass);
    setNotice('Verified '+result.count+' records from '+result.createdAt+'. Isolated memory replay matched. SHA-256 '+result.checksum+'. No database records restored.');
    return;
   }
   const bearer=await token();
   if(!bearer||abort.signal.aborted)throw Error();
   const response=await fetchImpl('/api/candidate/facilities/'+action,{signal:abort.signal,cache:'no-store',credentials:'omit',headers:{Authorization:'Bearer '+bearer}});
   if(response.status===413){setNotice('More than 1,000 records. Export stopped to avoid a partial backup.');return;}
   if(!response.ok)throw Error();
   const data=await response.json();
   if(!data.ok)throw Error();
   if(action==='access-history'){
    if(!Array.isArray(data.rows)||!data.rows.every((r:Entry)=>typeof r.section==='string'&&Number.isSafeInteger(r.requests)&&Number.isFinite(Date.parse(r.latest))))throw Error();
    setHistory(data.rows);
    return;
   }
   const archive=await sealFacilities(data,pass);
   if(abort.signal.aborted)return;
   const link=document.createElement('a');
   link.href=URL.createObjectURL(new Blob([archive],{type:'application/json'}));
   link.download='facilities-'+data.createdAt.slice(0,10)+'.json';
   link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
   setNotice('Download requested. Verify the saved file before relying on it.');
  }catch{setNotice(action==='verify'?'Cannot verify file or passphrase.':'Request unavailable.');}
  finally{setBusy(false);setPass('');}
 }
 return <fieldset disabled={busy} className="space-y-3 rounded border p-4">
  <legend>Facilities backup and access history</legend>
  <p>Exports manual facilities observations only, up to 1,000 records. Encryption and verification run locally. Keep the passphrase separately. It cannot be recovered.</p>
  <label>Recovery passphrase (12 or more characters)<input type="password" autoComplete="new-password" maxLength={256} value={pass} onChange={e=>setPass(e.target.value)} className="block border p-2"/></label>
  <button type="button" disabled={pass.trim().length<12} onClick={()=>void run('backup')}>Download encrypted backup</button>
  <label className="block">Verify saved backup<input type="file" accept=".json" disabled={pass.trim().length<12} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void run('verify',f);}}/></label>
  <button type="button" onClick={()=>void run('access-history')}>Review 30 days of section access</button>
  {history&&<ul>{history.length===0?<li>No access records returned</li>:history.map(r=><li key={r.section}>{r.section} · {r.requests} requests · latest {new Date(r.latest).toLocaleString()}</li>)}</ul>}
  <p role="status">{busy?'Working…':notice}</p>
 </fieldset>;
}
