import {ownerAssurance} from '../../security/owner-session.mjs';
import {SEARCH_VIEWS as tabs,type NestedNavigation} from '../../lib/candidateNavigation';
import {BrandObservations} from '../intelligence/BrandObservations';
import {useEffect,useState} from 'react';
import {SearchReadinessEvidence} from './SearchReadinessEvidence';
import {SearchDimensionEvidence} from './SearchDimensionEvidence';
import {ConversionDimensionEvidence} from './ConversionDimensionEvidence';
import type {CandidateAccess} from '../executive/SupabaseExecutiveDashboard';
import {KpiCard,KpiGrid,StateBlock,cardClass,buttonSecondaryClass} from '../ui/primitives';
type Period={startDate:string;endDate:string;retrievedAt:string};
type Search=Period&{clicks:number;impressions:number;position:number|null};
type Analytics=Period&{sessions:number;pageViews:number};
type Report={searchconsole:Search|null;googleanalytics4:Analytics|null};

type Tab=typeof tabs[number];
const strategies={
 SEO:{title:'Search engine optimization',description:'Google organic search and website analytics. Source totals may use different reporting periods.',metrics:[]},
 AEO:{title:'Answer engine optimization',description:'Track verified answer appearances and FAQ answer visibility. No answer-engine observations have been imported.',metrics:['Verified answer appearances','FAQ visibility']},
 GEO:{title:'Generative engine optimization',description:'Track citations from generative answer engines. Search Console impressions cannot establish AI citations.',metrics:['Verified AI citations','Mentioned answer engines']},
 AIO:{title:'AI search visibility',description:'Track directly observed AI Overview and AI search appearances. Google generative AI page metrics, when imported, are separate from directly observed appearances.',metrics:['Verified AI Overview appearances','AI search visibility']}
} as const;
const count=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
function dateOk(v:unknown):v is string{return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;}
function period(v:unknown):Period{
 const p=v as Period;
 if(!p||!dateOk(p.startDate)||!dateOk(p.endDate)||p.startDate>p.endDate||Date.parse(p.endDate)>Date.now()||Date.parse(p.endDate)-Date.parse(p.startDate)>366*86400000||typeof p.retrievedAt!=='string'||!Number.isFinite(Date.parse(p.retrievedAt))||Date.parse(p.retrievedAt)<Date.parse(p.endDate)||Date.parse(p.retrievedAt)>Date.now()+60000)throw Error('Invalid period');
 return {startDate:p.startDate,endDate:p.endDate,retrievedAt:p.retrievedAt};
}
export function parseSearchReport(v:unknown):Report{
 const r=v as {ok?:unknown;source?:unknown;syncMode?:unknown;searchconsole?:Search|null;googleanalytics4?:Analytics|null};
 if(!r||r.ok!==true||r.source!=='Windsor.ai'||r.syncMode!=='manual_import')throw Error('Invalid provider response');
 const s=r.searchconsole,g=r.googleanalytics4;
 if(s!==null&&(!s||!count(s.clicks)||!count(s.impressions)||s.clicks>s.impressions||(s.impressions===0?s.position!==null:typeof s.position!=='number'||!Number.isFinite(s.position)||s.position<=0)))throw Error('Invalid search metrics');
 if(g!==null&&(!g||!count(g.sessions)||!count(g.pageViews)))throw Error('Invalid analytics metrics');
 return {searchconsole:s?{...period(s),clicks:s.clicks,impressions:s.impressions,position:s.position}:null,googleanalytics4:g?{...period(g),sessions:g.sessions,pageViews:g.pageViews}:null};
}
const dateLabel=(p:Period)=>p.startDate+' – '+p.endDate+' · Imported '+new Date(p.retrievedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST';
export function CandidateSearchEvidence({selectedView,onViewChange,token,access,scopeKey,onSettings,fetchImpl,website=false,conversion=false}:NestedNavigation&{website?:boolean;conversion?:boolean;token:()=>Promise<string|null>;access:CandidateAccess|null;scopeKey:string;onSettings:()=>void;fetchImpl?:typeof fetch}){
 const allowed=access?.ok===true&&access.role==='OWNER'&&ownerAssurance(access);
 const [localTab,setLocalTab]=useState<Tab>('SEO');
 const tab=tabs.find(t=>t===selectedView)??localTab,setTab=onViewChange??setLocalTab;
 const [rev,refresh]=useState(0),[loaded,setLoaded]=useState<{key:string;report:Report|null}|null>(null);
 const key=JSON.stringify([scopeKey,rev]);
 useEffect(()=>{
  if(!allowed){setLoaded(null);return;}
  const abort=new AbortController();
  void(async()=>{
   const t=await token();if(!t||abort.signal.aborted)throw Error('Session required');
   const r=await (fetchImpl??fetch)('/api/candidate/search-evidence',{headers:{Authorization:'Bearer '+t},credentials:'omit',cache:'no-store',signal:abort.signal});
   if(!r.ok)throw Error('Source unavailable');
   const report=parseSearchReport(await r.json());
   if(!abort.signal.aborted)setLoaded({key,report});
  })().catch(()=>{if(!abort.signal.aborted)setLoaded({key,report:null});});
  return()=>abort.abort();
 },[allowed,key,token,fetchImpl]);
 if(!allowed)return <p role="status">Search Intelligence requires verified owner sign-in.</p>;
 const current=loaded?.key===key?loaded:null,s=current?.report?.searchconsole,g=current?.report?.googleanalytics4,config=strategies[tab];
 if(conversion)return <section className={cardClass+' p-4 space-y-3'} aria-label="Conversion Intelligence">
  <h3 className="font-semibold">GA4 conversion evidence</h3><p>Traffic denominators are not purchases. Conversion rate and cost per acquisition require verified events and attribution.</p>
  <button type="button" className={buttonSecondaryClass} onClick={()=>refresh(n=>n+1)}>Refresh GA4 evidence</button>
  {!current?<StateBlock kind="loading" title="Checking GA4 report…"/>:!current.report?<StateBlock kind="error" title="GA4 report unavailable" onRetry={()=>refresh(n=>n+1)}/>:g?<><p>{dateLabel(g)}</p><KpiGrid><KpiCard label="Sessions" value={g.sessions}/><KpiCard label="Page views" value={g.pageViews}/></KpiGrid></>:<StateBlock kind="empty" title="No imported GA4 report"/>}
  <ConversionDimensionEvidence key={scopeKey} token={token} fetchImpl={fetchImpl}/>
 </section>;
 if(website)return <section className={cardClass+' p-4 space-y-3'} aria-label="Storefront analytics">
  <h3 className="font-semibold">Storefront analytics</h3>
  <p>Stored reports from separate providers. Sessions and clicks can cover different dates.</p>
  {!current?<StateBlock kind="loading" title="Checking website reports…"/>:!current.report?
   <StateBlock kind="error" title="Website reports unavailable" onRetry={()=>refresh(n=>n+1)}/>:<>
   <h4>Search Console · 96degree.co.in</h4>
   {s?<><p>{dateLabel(s)}</p><KpiGrid>
     <KpiCard label="Organic clicks" value={s.clicks}/>
     <KpiCard label="Search click-through rate" value={s.impressions?(100*s.clicks/s.impressions).toFixed(2)+'%':null}/>
   </KpiGrid></>:<p>No imported Search Console report.</p>}
   <h4>GA4 · Property 558347354</h4>
   {g?<><p>{dateLabel(g)}</p><KpiGrid>
     <KpiCard label="Sessions" value={g.sessions}/><KpiCard label="Page views" value={g.pageViews}/>
     <KpiCard label="Views per session" value={g.sessions?(g.pageViews/g.sessions).toFixed(2):null}/>
   </KpiGrid></>:<p>No imported GA4 report.</p>}
  </>}
 </section>;
 return <section aria-label="Search Intelligence"  className="space-y-4 min-w-0">
  <header className={cardClass+' p-4 space-y-3'}><h3 className="text-lg font-semibold">Search &amp; AI visibility</h3><p className="text-sm">SEO · AEO · GEO · AIO. Stored, read-only evidence. Refresh does not contact Google or run a scheduled job.</p>
   <div role="group" aria-label="Visibility strategy" className="grid grid-cols-4 gap-1">{tabs.map(t=><button type="button" key={t} aria-pressed={tab===t} className={buttonSecondaryClass+(tab===t?' bg-[#6b1d2f] !text-white':'')} onClick={()=>setTab(t)}>{t}</button>)}</div>
   <div className="flex flex-wrap gap-2"><button type="button" className={buttonSecondaryClass} onClick={()=>refresh(n=>n+1)}>Refresh stored evidence</button><button type="button" className={buttonSecondaryClass} onClick={onSettings}>Settings &amp; Connections</button></div>
  </header>
  <section className={cardClass+' p-4 space-y-3'} aria-label={config.title}><h3 className="font-semibold">{config.title}</h3><p>{config.description}</p>
   {tab==='SEO'?(!current?<StateBlock kind="loading" title="Loading search evidence…"/>:!current.report?<StateBlock kind="error" title="Search evidence could not be read." onRetry={()=>refresh(n=>n+1)}/>:<>
    <h4 className="font-semibold">Google Search Console</h4><p className="text-xs">{s?dateLabel(s):'No imported Search Console report.'}</p><KpiGrid><KpiCard label="Search impressions" value={s?.impressions}/><KpiCard label="Search clicks" value={s?.clicks}/><KpiCard label="Click-through rate" value={s&&s.impressions>0?(100*s.clicks/s.impressions).toFixed(2)+'%':null}/><KpiCard label="Average search position" value={s?.position?.toFixed(2)}/></KpiGrid>
    <h4 className="font-semibold">Google Analytics 4</h4><p className="text-xs">{g?dateLabel(g):'No imported GA4 report.'}</p><KpiGrid><KpiCard label="Website sessions" value={g?.sessions}/><KpiCard label="Page views" value={g?.pageViews}/></KpiGrid><p className="text-xs">Provider period totals are not summed across days. Missing data is not zero; search clicks do not equal sessions.</p>
   </>):tab==='GEO'?<BrandObservations key={key} token={token} fetchImpl={fetchImpl}/>:<><KpiGrid>{config.metrics.map(label=><KpiCard key={label} label={label} value={null}/>)}</KpiGrid><StateBlock kind="unavailable" title="Direct observation required" message="No direct brand appearance observations are available. Provider aggregates below do not establish scores or citations."/></>}
  </section>
  {tab==='SEO'&&<SearchDimensionEvidence key={'query:'+scopeKey} kind="queryPage" token={token} fetchImpl={fetchImpl}/>}
  {tab==='AIO'&&<SearchDimensionEvidence key={'ai:'+scopeKey} kind="googleAiPage" token={token} fetchImpl={fetchImpl}/>}
  {tab==='AEO'&&<SearchReadinessEvidence faqOnly key={'faq:'+scopeKey} token={token} fetchImpl={fetchImpl}/>}
  {tab==='SEO'&&<SearchReadinessEvidence key={scopeKey} token={token} fetchImpl={fetchImpl}/>}
 </section>;
}
