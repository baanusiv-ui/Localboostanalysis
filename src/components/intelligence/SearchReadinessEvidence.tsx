import {useEffect,useState} from 'react';
import {buttonSecondaryClass,cardClass} from '../ui/primitives';

const agents=['Googlebot','Bingbot','Applebot','OAI-SearchBot','PerplexityBot','GPTBot','Google-Extended','ClaudeBot'];
const paths=['/en/menu','/valayapatty-cafe'];
type Agent={agent:string;namedGroup:boolean;allowRoot:boolean;disallowRoot:boolean};
type Result<T>={status:number|null;evidence:T|null};
type Sitemap={reportedUrls:number;landing:{path:string;listed:boolean}[]};
type Html={canonical:string;baseHrefPresent:boolean;alternates:{language:string;state:string;observedTag:string|null}[];otherAlternateCount:number;jsonLd:{scripts:number;validJson:number;invalidJson:number;observedTypes:string[]}};
type Page=Result<{xRobotsTagPresent:boolean;html?:Html|null}>&{path:string};
type Report={checkedAt:string;robots:Result<Agent[]>;sitemap:Result<Sitemap>;pages:Page[]};
const bool=(x:unknown)=>typeof x==='boolean';
const metaStates:Record<string,string>={missing:'Not observed',multiple:'Multiple tags — review',self:'Self URL',same_origin:'Same-origin different URL',other_origin:'Different origin — review',invalid:'Invalid reference',unverified_base:'Base href present; target not evaluated',expected_menu_target:'Expected localized menu URL',different_menu_target:'Different localized menu URL — review'};
const knownTypes=['CafeOrCoffeeShop','LocalBusiness','Restaurant','FoodEstablishment','Menu','MenuSection','MenuItem','WebPage'];
const validCount=(n:unknown,max:number)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=max;
function validHtml(h:Html|null|undefined){
 if(h===null||h===undefined)return true;
 const j=h.jsonLd;
 return Object.hasOwn(metaStates,h.canonical)&&bool(h.baseHrefPresent)&&Array.isArray(h.alternates)&&h.alternates.length===4&&h.alternates.every((a,i)=>a?.language===['ta','en','hi','x-default'][i]&&Object.hasOwn(metaStates,a.state)&&(['missing','multiple'].includes(a.state)?a.observedTag===null:[a.language,...(a.language==='x-default'?[]:[a.language+'-in'])].includes(a.observedTag??'')))&&validCount(h.otherAlternateCount,500)&&j&&validCount(j.scripts,100)&&validCount(j.validJson,100)&&validCount(j.invalidJson,100)&&j.validJson+j.invalidJson===j.scripts&&Array.isArray(j.observedTypes)&&j.observedTypes.length<=knownTypes.length&&new Set(j.observedTypes).size===j.observedTypes.length&&j.observedTypes.every(t=>knownTypes.includes(t))&&(j.validJson>0||j.observedTypes.length===0);
}
const statusOk=(r:Result<unknown>)=>r&&(r.status===null||Number.isInteger(r.status)&&r.status>=100&&r.status<=599)&&(r.evidence===null||r.status===200);
function parse(value:unknown):Report{
 const r=value as Report;
 if(!r||typeof r.checkedAt!=='string'||!Number.isFinite(Date.parse(r.checkedAt))||Date.parse(r.checkedAt)>Date.now()+120000||!statusOk(r.robots)||!statusOk(r.sitemap)||!Array.isArray(r.pages)||r.pages.length!==paths.length)throw Error('Invalid evidence');
 if(r.robots.evidence!==null&&(!Array.isArray(r.robots.evidence)||r.robots.evidence.length!==agents.length||!r.robots.evidence.every((a,i)=>a?.agent===agents[i]&&bool(a.namedGroup)&&bool(a.allowRoot)&&bool(a.disallowRoot)&&(a.namedGroup||!a.allowRoot&&!a.disallowRoot))))throw Error('Invalid robots evidence');
 const s=r.sitemap.evidence;
 if(s!==null&&(!s||!Number.isSafeInteger(s.reportedUrls)||s.reportedUrls<0||s.reportedUrls>5000||!Array.isArray(s.landing)||s.landing.length!==paths.length||!s.landing.every((p,i)=>p?.path===paths[i]&&bool(p.listed))||s.landing.filter(p=>p.listed).length>s.reportedUrls))throw Error('Invalid sitemap evidence');
 if(!r.pages.every((p,i)=>statusOk(p)&&p.path===paths[i]&&(p.evidence===null||bool(p.evidence?.xRobotsTagPresent)&&validHtml(p.evidence.html))))throw Error('Invalid landing evidence');
 return r;
}
const http=(r:Result<unknown>)=>r.status===null?'No response':'HTTP '+r.status;
export function SearchReadinessEvidence({token,fetchImpl=fetch}:{token:()=>Promise<string|null>;fetchImpl?:typeof fetch}){
 const [revision,refresh]=useState(0),[report,setReport]=useState<Report|null>();
 useEffect(()=>{
  if(!revision)return;
  const controller=new AbortController(),{signal}=controller;
  void(async()=>{
   const t=await token();if(!t||signal.aborted)throw Error();
   const r=await fetchImpl('/api/candidate/storefront/search-readiness',{headers:{Authorization:'Bearer '+t},credentials:'omit',cache:'no-store',signal});
   if(!r.ok)throw Error();
   const data=parse(await r.json());
   if(!signal.aborted)setReport(data);
  })().catch(()=>{if(!signal.aborted)setReport(null);});
  return()=>controller.abort();
 },[revision,token,fetchImpl]);
 const rules=report?.robots.evidence,sitemap=report?.sitemap.evidence;
 return <section aria-label="Public search readiness" className={cardClass+' p-4 space-y-3 min-w-0'}>
  <h3 className="font-semibold">Public crawler &amp; landing evidence</h3>
  <p className="text-sm">Read-only check of fixed public paths on 96degree.co.in. Reports named robots directives, sitemap entries, HTTP metadata and sampled static HTML tags. Does not verify effective crawler access, indexing, schema validity, ranking or AI citations.</p>
  <button type="button" className={buttonSecondaryClass} disabled={revision>0&&report===undefined} onClick={()=>{setReport(undefined);refresh(n=>n+1);}}>Check public search readiness</button>
  {report===null?<p role="alert">Public search readiness evidence unavailable.</p>:report?<>
   <p className="text-xs">Checked {new Date(report.checkedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST · May reuse evidence for one minute</p>
   <h4>robots.txt · {http(report.robots)}</h4>
   {rules?<ul className="grid gap-1 sm:grid-cols-2">{rules.map(a=><li key={a.agent} className="border rounded p-2 text-sm"><strong>{a.agent}</strong><br/>{!a.namedGroup?'No named group found; other rules may apply':a.allowRoot&&a.disallowRoot?'Both Allow: / and Disallow: / found — review intent':a.allowRoot?'Named Allow: / found':a.disallowRoot?'Named Disallow: / found':'No literal root directive found'}</li>)}</ul>:<p>Named directives not verified.</p>}
   {rules?.some(a=>a.allowRoot&&a.disallowRoot)&&<p role="status">Review contradictory root directives with the owner; do not assume a crawler is allowed or blocked.</p>}
   <h4>sitemap.xml · {http(report.sitemap)}</h4>
   <p>{sitemap?sitemap.reportedUrls+' unique public URLs reported in the supported sitemap.':'Sitemap membership not verified.'}</p>
   <ul className="space-y-2">{report.pages.map((p,i)=><li key={p.path} className="border rounded p-2 text-sm"><strong>{p.path}</strong> · {http(p)}<br/>{sitemap?sitemap.landing[i].listed?'Listed in sampled sitemap':'Not listed in sampled sitemap; review discovery links':'Sitemap membership unavailable'}<br/>{p.evidence?p.evidence.xRobotsTagPresent?'X-Robots-Tag present; review directives':'No X-Robots-Tag header observed':'Page header evidence unavailable'}<br/>
   {p.evidence?.html?<><span>Static canonical: {metaStates[p.evidence.html.canonical]}</span><ul className="pl-3">{p.evidence.html.alternates.map(a=><li key={a.language}>hreflang {a.observedTag??a.language}: {metaStates[a.state]}</li>)}</ul>
    <span>Other hreflang tags: {p.evidence.html.otherAlternateCount} · JSON-LD scripts: {p.evidence.html.jsonLd.scripts}; parseable JSON: {p.evidence.html.jsonLd.validJson}; invalid: {p.evidence.html.jsonLd.invalidJson}.</span><br/><span>Recognized literal types: {p.evidence.html.jsonLd.observedTypes.join(', ')||'None observed in supported static scope'}</span>
    <br/><span>Static HTML only; rendered metadata, reciprocal alternate links and schema validity are not verified.</span></>:<span>Static HTML metadata not verified.</span>}</li>)}</ul>
  </>:revision>0?<p role="status">Checking fixed public paths…</p>:null}
 </section>;
}
