import {ownerAssurance} from '../../security/owner-session.mjs';
import {useEffect,useState} from 'react';
import QRCode from 'qrcode';
import {growthWindows} from '../../services/growth-index-evidence.mjs';
import {expectedReviewUri,requestChannels,requestStatuses} from '../../services/review-request-evidence.mjs';
import type {CandidateAccess} from '../executive/SupabaseExecutiveDashboard';
import {buttonSecondaryClass,cardClass} from '../ui/primitives';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';
type Link={state:string;reviewUri:string|null;observedAt:string|null};
type Row={channel:string;requests:number;pending:number;delivered:number;failed:number;cancelled:number};
type RequestReport={state:string;observedAt:string|null;channels:Row[]|null;totalRequests:number|null};
type Report={link:Link;requests:RequestReport};
const label:Record<string,string>={reported:'Verified stored observation',missing:'No stored evidence',invalid:'Invalid/unavailable evidence',unverified:'Listing verification unavailable',stale:'Observation expired',partial:'Coverage, consent or deduplication unverified'};
const count=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=100000;
const fresh=(v:string|null,days:number)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&Date.parse(v)<=Date.now()+60000&&Date.now()-Date.parse(v)<=days*86400000;
function parse(raw:unknown,end:string):Report{
 const r=raw as Report&{ok?:boolean;syncMode?:string;window?:{startDate:string;endDate:string}};
 const window=growthWindows(end).current;
 if(r?.ok!==true||r.syncMode!=='manual_import'||r.window?.startDate!==window.startDate||r.window.endDate!==window.endDate||!r.link||!r.requests||!Object.hasOwn(label,r.link.state)||!Object.hasOwn(label,r.requests.state))throw Error('Invalid report');
 const l=r.link,q=r.requests;
 if(l.state==='reported'){
  if(l.reviewUri!==expectedReviewUri||!fresh(l.observedAt,30))throw Error('Invalid link');
 }else if(l.reviewUri!==null||l.observedAt!==null)throw Error('Unexpected link');
 if(q.state==='reported'){
  if(!fresh(q.observedAt,14)||Date.parse(q.observedAt!)<Date.parse(window.endDate+'T00:00:00+05:30')+86400000||!count(q.totalRequests)||!Array.isArray(q.channels)||q.channels.length!==requestChannels.length||
   !q.channels.every((row,i)=>row?.channel===requestChannels[i]&&count(row.requests)&&requestStatuses.every(k=>count(row[k]))&&requestStatuses.reduce((n,k)=>n+row[k],0)===row.requests)||
   q.channels.reduce((n,row)=>n+row.requests,0)!==q.totalRequests)throw Error('Invalid requests');
 }else if(q.observedAt!==null||q.channels!==null||q.totalRequests!==null)throw Error('Unexpected counts');
 return {link:l,requests:q};
}
export async function buildReviewQr(uri:string){
 if(uri!==expectedReviewUri)throw Error('Unverified destination');
 const svg=await QRCode.toString(uri,{type:'svg',errorCorrectionLevel:'M',margin:4,width:320});
 return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
}
export function CandidateReviewRequestEvidence({access,scopeKey,token,fetchImpl=fetch,qrImpl=buildReviewQr}:{access:CandidateAccess;scopeKey:string;token:()=>Promise<string|null>;fetchImpl?:typeof fetch;qrImpl?:typeof buildReviewQr}){
 const allowed=access.ok&&access.role==='OWNER'&&ownerAssurance(access);
 const [end,setEnd]=useState(()=>growthWindows().current.endDate),[revision,refresh]=useState(0),[loaded,setLoaded]=useState<{key:string;report:Report|null}|null>(null);
 const [qr,setQr]=useState<{key:string;data:string|null}|null>(null),[qrAttempt,setQrAttempt]=useState(0);
 const key=JSON.stringify([scopeKey,end,revision]);
 let window:ReturnType<typeof growthWindows>['current']|null;try{window=growthWindows(end).current;}catch{window=null;}
 useEffect(()=>{
  if(!allowed||!revision)return;
  try{growthWindows(end);}catch{return;}
  const c=new AbortController(),{signal}=c;
  void(async()=>{const t=await token();if(!t||signal.aborted)throw Error();const res=await fetchImpl('/api/candidate/review-requests?end='+encodeURIComponent(end),{headers:{Authorization:'Bearer '+t},cache:'no-store',credentials:'omit',signal});
   if(!res.ok)throw Error();const report=parse(await res.json(),end);if(!signal.aborted)setLoaded({key,report});
  })().catch(()=>{if(!signal.aborted)setLoaded({key,report:null});});
  return()=>c.abort();
 },[allowed,end,key,revision,token,fetchImpl]);
 const current=loaded?.key===key?loaded:null,report=current?.report,link=report?.link;
 const qrKey=JSON.stringify([key,qrAttempt]);
 useEffect(()=>{
  if(!allowed||!qrAttempt||link?.state!=='reported'||!fresh(link.observedAt,30)||link.reviewUri!==expectedReviewUri)return;
  let active=true;void qrImpl(link.reviewUri).then(data=>{if(active)setQr({key:qrKey,data});}).catch(()=>{if(active)setQr({key:qrKey,data:null});});
  return()=>{active=false;};
 },[allowed,link,qrAttempt,qrKey,qrImpl]);
 if(!allowed)return null;
 const preview=qr?.key===qrKey?qr:null,canPreview=link?.state==='reported'&&fresh(link.observedAt,30)&&link.reviewUri===expectedReviewUri;
 const reset=()=>{setQr(null);setQrAttempt(0);setLoaded(null);};
 return <section aria-label="Google review request evidence" className={cardClass+' p-4 space-y-3 min-w-0'}>
  <h3 className="font-semibold">Google review QR and request evidence</h3><p>Neutral review invitation only. No incentives, selective requests, automatic messages or publication. A QR preview is not a recorded request, click, completed review or conversion.</p>
  <label>Request period end date (IST) <input type="date" className="border rounded p-2" value={end} onChange={e=>{setEnd(e.target.value);refresh(0);reset();}}/></label>
  {window?<p>Completed seven days: {window.startDate} – {window.endDate}</p>:<p role="alert">Choose a valid completed date within 90 days.</p>}
  <button className={buttonSecondaryClass} type="button" disabled={!window||(revision>0&&!current)} onClick={()=>{reset();refresh(n=>n+1);}}>Check stored review link and requests</button>
  {report?<><div className="border rounded p-3 space-y-2"><h4 className="font-semibold">Google review destination</h4><p>{label[report.link.state]}</p>{canPreview?<><p className="break-all">{link.reviewUri}</p><p className="text-xs">Observed {link.observedAt} · expires after 30 days.</p>
   <button className={buttonSecondaryClass} type="button" disabled={qrAttempt>0&&!preview} onClick={()=>setQrAttempt(n=>n+1)}>Generate local QR preview</button>
   {preview?.data?<><img alt="Google review QR preview for Paanagam" src={preview.data} width={320} height={320} className="max-w-full h-auto"/><p>Owner preview only. Share only after verifying the destination on the café device.</p></>:preview?<p role="alert">QR generation failed.</p>:qrAttempt>0?<p role="status">Generating QR locally…</p>:null}</>:<p>QR unavailable until a fresh verified listing link is stored.</p>}</div>
   <div className="border rounded p-3 space-y-2"><h4 className="font-semibold">Recorded request cohort</h4><p>{label[report.requests.state]}</p>{report.requests.state==='reported'&&report.requests.channels?<><p role="status">Recorded requests: {report.requests.totalRequests} · Observed {report.requests.observedAt}</p>
   <ResponsiveTableContainer ariaLabel="Recorded review requests by channel">
    <table className="w-full text-sm"><thead><tr>{['Channel','Requests','Pending','Delivered','Failed','Cancelled'].map(h=><th scope="col" key={h} className="p-2 text-left">{h}</th>)}</tr></thead><tbody>{report.requests.channels.map(row=><tr key={row.channel} className="border-t"><td>{row.channel}</td><td>{row.requests}</td>{requestStatuses.map(k=><td key={k}>{row[k]}</td>)}</tr>)}</tbody></table>
   </ResponsiveTableContainer></>:<p>Request tracking unavailable; no event counts inferred.</p>}<p>Request status is as of the observation, not a review count. Requires consent, stable request IDs and cross-channel deduplication.</p></div>
  </>:current?<p role="alert">Stored review request evidence could not be read.</p>:revision>0?<p role="status">Reading stored evidence…</p>:<p>Review link and request tracking not verified.</p>}
 </section>;
}
