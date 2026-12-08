import {useState} from 'react';
import {apiRequest} from '../../lib/api';
type Config={url:string;enabled:boolean;updatedAt:number};
export default function WebsiteMonitoringControls({restaurantId:_restaurantId,organisationId}:{restaurantId:number;organisationId?:number}){
 const [website,setWebsite]=useState('');
 const [outlet,setOutlet]=useState('');
 const [loaded,setLoaded]=useState<{website:string;outlet:string;config:Config|null}|null>(null);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 async function request(enabled?:boolean){
 const w=website.trim(),o=outlet.trim();
 if(!w||!o||busy)return;
 setBusy(true);setMessage('');setLoaded(null);
 try{
 const headers:Record<string,string>={'X-Outlet-Id':o};
 if(Number.isSafeInteger(organisationId)&&Number(organisationId)>0){headers['X-Organisation-Id']=String(organisationId);}
 const response=await apiRequest<{config:Config|null}>(`/api/v1/pbos/growth/monitoring/${encodeURIComponent(w)}`,{headers,...(enabled===undefined?{}:{method:'PUT',body:JSON.stringify({enabled})})});
 setLoaded({website:w,outlet:o,config:response.config});
 }catch{setMessage('Monitoring settings unavailable. Check website verification, outlet and owner/admin permissions.');}
 finally{setBusy(false);}
 }
 const current=loaded?.website===website.trim()&&loaded?.outlet===outlet.trim()?loaded:null;
 return <section className="rounded-xl border p-4 space-y-3" aria-label="Website monitoring settings">
 <h3 className="font-semibold">Website monitoring settings</h3>
 <p className="text-sm">Owner/admin only. Enter the registered website and outlet identifiers. Saving preferences does not confirm that the monitoring worker is active.</p>
 <label className="block">Website ID <input className="border rounded p-2 w-full" value={website} disabled={busy} onChange={e=>{setWebsite(e.target.value);setLoaded(null);setMessage('');}}/></label>
 <label className="block">Outlet ID <input className="border rounded p-2 w-full" value={outlet} disabled={busy} onChange={e=>{setOutlet(e.target.value);setLoaded(null);setMessage('');}}/></label>
 <button className="border rounded p-2" disabled={busy||!website.trim()||!outlet.trim()} onClick={()=>void request()}>Load verified settings</button>
 {busy&&<p role="status">Loading settings…</p>}
 {message&&<p role="alert">{message}</p>}
 {current&&<div className="space-y-2"><p>Website verification accepted by server.</p><p>Saved preference: {current.config?current.config.enabled?'Enabled':'Disabled':'Not configured'}</p>{current.config&&<p>{current.config.url} · Settings updated {new Date(current.config.updatedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</p>}<button className="border rounded p-2" disabled={busy} onClick={()=>void request(!current.config?.enabled)}>{current.config?.enabled?'Disable monitoring':'Enable monitoring'}</button></div>}
 </section>;
}
