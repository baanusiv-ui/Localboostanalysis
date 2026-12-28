import {ownerAssurance} from '../../security/owner-session.mjs';
import {ContentDraft} from './ContentDraft';
import {useEffect,useState} from 'react';
import {FacilitiesBackup} from './FacilitiesBackup';
import type {CandidateAccess} from '../executive/SupabaseExecutiveDashboard';
import {KpiCard,KpiGrid,StateBlock,cardClass,buttonSecondaryClass} from '../ui/primitives';
type SourceState='imported'|'no_import'|'unavailable';
type Facebook={startDate:string;endDate:string;retrievedAt:string;pageViews:number;postEngagements:number;organicVideoViews:number};
type Evidence={google:{state:SourceState;records:number|null;retrievedAt:string|null};facebook:{state:SourceState;report:Facebook|null};instagram:{state:'not_configured'};whatsapp:{state:'separate_integration'}};
const states=['imported','no_import','unavailable'];
const count=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const timestamp=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&Date.parse(v)<=Date.now()+60000;
const dateOk=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function parseProviderEvidence(v:unknown):Evidence{
 const r=v as Evidence&{ok?:unknown;source?:unknown;syncMode?:unknown};
 if(!r||r.ok!==true||r.source!=='Windsor.ai'||r.syncMode!=='manual_import'||!r.google||!r.facebook||!states.includes(r.google.state)||!states.includes(r.facebook.state)||r.instagram?.state!=='not_configured'||r.whatsapp?.state!=='separate_integration')throw Error('Invalid source');
 const g=r.google,f=r.facebook,p=f.report;
 if(g.state==='imported'?(!count(g.records)||g.records===0||!timestamp(g.retrievedAt)):g.retrievedAt!==null||g.records!==(g.state==='no_import'?0:null))throw Error('Invalid Google evidence');
 if(f.state==='imported'?(!p||!dateOk(p.startDate)||!dateOk(p.endDate)||p.startDate>p.endDate||Date.parse(p.endDate)>Date.now()||!timestamp(p.retrievedAt)||Date.parse(p.retrievedAt)<Date.parse(p.endDate)||!count(p.pageViews)||!count(p.postEngagements)||!count(p.organicVideoViews)):p!==null)throw Error('Invalid Facebook evidence');
 return {google:g,facebook:f,instagram:{state:'not_configured'},whatsapp:{state:'separate_integration'}};
}
const stateLabel=(v:SourceState)=>v==='imported'?'Stored evidence available':v==='no_import'?'No imported evidence':'Evidence unavailable';
const timeLabel=(v:string|null)=>v?new Date(v).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST':'Not available';
export function CandidateProviderEvidence({mode,token,access,scopeKey,onNavigate,fetchImpl}:{mode:'social'|'connections';token:()=>Promise<string|null>;access:CandidateAccess|null;scopeKey:string;onNavigate:(name:string)=>void;fetchImpl?:typeof fetch}){
 const allowed=access?.ok===true&&access.role==='OWNER'&&ownerAssurance(access);
 const [rev,refresh]=useState(0),[loaded,setLoaded]=useState<{key:string;data:Evidence|null}|null>(null);
 const key=JSON.stringify([scopeKey,rev]);
 useEffect(()=>{
  if(!allowed){setLoaded(null);return;}const abort=new AbortController();
  void(async()=>{const t=await token();if(!t||abort.signal.aborted)throw Error('Session required');const r=await (fetchImpl??fetch)('/api/candidate/provider-evidence',{headers:{Authorization:'Bearer '+t},cache:'no-store',credentials:'omit',signal:abort.signal});if(!r.ok)throw Error('Unavailable');const data=parseProviderEvidence(await r.json());if(!abort.signal.aborted)setLoaded({key,data});})().catch(()=>{if(!abort.signal.aborted)setLoaded({key,data:null});});
  return()=>abort.abort();
 },[allowed,key,token,fetchImpl]);
 if(!allowed)return <p role="status">Provider evidence requires verified owner sign-in.</p>;
 const current=loaded?.key===key?loaded:null,data=current?.data,fb=data?.facebook.report;
 return <section aria-label={mode==='social'?'Meta social intelligence':'Google and Meta connections'} className="space-y-4 min-w-0">
 {mode==='social'&&<ContentDraft key={scopeKey}/>}
 <header className={cardClass+' p-4 space-y-3'}><h3 className="text-lg font-semibold">{mode==='social'?'Meta — Facebook & Instagram':'Google & Meta integration evidence'}</h3><p>Read-only Windsor.ai imports. Stored evidence does not prove current authorization, token health or automatic sync.</p><button className={buttonSecondaryClass} type="button" onClick={()=>refresh(n=>n+1)}>Refresh stored evidence</button></header>
 {!current?<StateBlock kind="loading" title="Loading provider evidence…"/>:!data?<StateBlock kind="error" title="Provider evidence could not be read." onRetry={()=>refresh(n=>n+1)}/>:<>
 {mode==='connections'&&<section className={cardClass+' p-4 space-y-2'} aria-label="Google Business Profile"><h4 className="font-semibold">Google Business Profile</h4><p>{stateLabel(data.google.state)}</p><p className="text-xs">Recorded days: {data.google.records??'Not available'} · Last import: {timeLabel(data.google.retrievedAt)}</p><button type="button" className={buttonSecondaryClass} onClick={()=>onNavigate('Local Intelligence')}>Open Local Intelligence</button></section>}
 <section className={cardClass+' p-4 space-y-3'} aria-label="Facebook Page"><h4 className="font-semibold">Facebook Page — Paanagam</h4><p>{stateLabel(data.facebook.state)}</p>{fb&&<p className="text-xs">{fb.startDate} – {fb.endDate} · Last import: {timeLabel(fb.retrievedAt)}</p>}{mode==='social'&&<KpiGrid><KpiCard label="Page profile views" value={fb?.pageViews}/><KpiCard label="Post engagements" value={fb?.postEngagements}/><KpiCard label="Organic video views" value={fb?.organicVideoViews}/></KpiGrid>}{mode==='connections'&&<button type="button" className={buttonSecondaryClass} onClick={()=>onNavigate('Social & Content Intelligence')}>Open Social Intelligence</button>}</section>
 <section className={cardClass+' p-4 space-y-2'} aria-label="Instagram"><h4 className="font-semibold">Instagram</h4><p>No approved account configured in this candidate. Reach, followers and views are unavailable.</p></section>
 {mode==='connections'&&<section className={cardClass+' p-4 space-y-2'} aria-label="WhatsApp isolation"><h4 className="font-semibold">PBOS WhatsApp</h4><p>Separate integration. No POS or website WhatsApp credentials are used.</p></section>}
 </>}
 {mode==='connections'&&<FacilitiesBackup key={scopeKey} token={token} fetchImpl={fetchImpl}/>}
 <section className={cardClass+' p-4 space-y-2'}><h4 className="font-semibold">Publishing and moderation</h4><p>Posting, scheduling, review replies, comment moderation and direct messages are not enabled in this candidate. No ad spending or publishing occurs.</p>{mode==='social'&&<button type="button" className={buttonSecondaryClass} onClick={()=>onNavigate('Settings & Connections')}>Settings &amp; Connections</button>}</section>
 </section>;
}
