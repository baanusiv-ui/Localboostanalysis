import {useEffect,useState} from 'react';
import {validateDimensionReport,localIntent,keywordReviewCandidate} from '../../services/search-dimension-evidence.mjs';
import {buttonSecondaryClass,cardClass} from '../ui/primitives';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

type Kind='queryPage'|'googleAiPage';
type DimensionRow={query?:string;page:string;clicks:number;impressions:number;position?:number|null;searchType?:string};
type Report={documentId:string;startDate:string;endDate:string;retrievedAt:string;rows:DimensionRow[]};
type Evidence={state:'missing'|'invalid'|'reported';report:Report|null};
function parse(v:unknown,kind:Kind):Evidence{
 const data=v as {ok?:boolean;queryPage?:Evidence;googleAiPage?:Evidence};
 const item=data?.[kind];if(data?.ok!==true||!item)throw Error();
 if((item.state==='missing'||item.state==='invalid')&&item.report===null)return item;
 if(item.state!=='reported')throw Error();
 return {state:'reported',report:validateDimensionReport(item.report,kind)};
}
export function SearchDimensionEvidence({kind,token,fetchImpl=fetch}:{kind:Kind;token:()=>Promise<string|null>;fetchImpl?:typeof fetch}){
 const [intent,setIntent]=useState("");
 const [revision,refresh]=useState(0),[evidence,setEvidence]=useState<Evidence|null>(),[filter,setFilter]=useState(''),[onlyReview,setOnlyReview]=useState(false);
 useEffect(()=>{
  if(!revision)return;
  const a=new AbortController(),{signal}=a;
  void(async()=>{
   const t=await token();if(!t||signal.aborted)throw Error();
   const r=await fetchImpl('/api/candidate/search-evidence/dimensions',{headers:{Authorization:'Bearer '+t},credentials:'omit',cache:'no-store',signal});
   if(!r.ok)throw Error();
   const data=parse(await r.json(),kind);if(!signal.aborted)setEvidence(data);
  })().catch(()=>{if(!signal.aborted)setEvidence(null);});
  return()=>a.abort();
 },[kind,revision,token,fetchImpl]);
 const organic=kind==='queryPage',report=evidence?.report,needle=filter.trim().toLocaleLowerCase();
 const rows=report?.rows.filter(r=>(!organic||!intent||localIntent(r.query??"")===intent)&&[r.query,r.page].some(x=>x?.toLocaleLowerCase().includes(needle))&&(!organic||!onlyReview||keywordReviewCandidate(r))).sort((a,b)=>b.impressions-a.impressions||a.page.localeCompare(b.page))??[];
 return <section aria-label={organic?'Keyword and landing evidence':'Google generative AI search evidence'} className={cardClass+' p-4 space-y-3 min-w-0'}>
  <h3 className="font-semibold">{organic?'Keyword & landing opportunities':'Google generative AI page evidence'}</h3>
  <p>{organic?'Actual imported Google Search Console query/page aggregates, not keyword search volume or Maps rank.':'Separate Google Generative AI search metrics (web only), not brand mentions, citations, AI Overview rank or cross-engine visibility.'}</p>
  <button type="button" className={buttonSecondaryClass} disabled={revision>0&&evidence===undefined} onClick={()=>{setEvidence(undefined);refresh(n=>n+1);}}>Read stored {organic?'keyword':'Google AI'} evidence</button>
  {revision>0&&evidence===undefined&&<p role="status">Loading stored evidence…</p>}
  {evidence===null?<p role="alert">Stored dimension report unavailable.</p>:evidence?.state==='invalid'?<p role="alert">Invalid dimension report; metrics withheld.</p>:evidence?.state==='missing'?<p>Not imported; metrics unavailable, not zero.</p>:report?<>
   <p className="text-xs">Source: Windsor.ai / Search Console · sc-domain:96degree.co.in · {report.startDate} – {report.endDate} · Retrieved {new Date(report.retrievedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</p>
   {Date.now()-Date.parse(report.endDate)>7*86400000&&<p role="status">Reporting period ended more than seven days ago. Do not treat these rows as current.</p>}
   <p>Returned rows only; coverage may be incomplete. Do not sum average positions or infer total property demand. No returned rows does not establish zero demand.</p>
   <label className="block">Filter {organic?'keyword or page':'page'} <input className="border rounded p-2 w-full" value={filter} onChange={e=>setFilter(e.target.value)}/></label>
   {organic&&<><label>Local intent <select value={intent} onChange={e=>setIntent(e.target.value)}>
    <option value="">All queries</option><option>Place name</option><option>Proximity</option>
   </select></label><p className="text-sm">Place names cover Valayapatty and Namakkal. Proximity includes “near me”. These are query clues only. Combine with review candidates to prioritize landing pages by impressions.</p><label className="block"><input type="checkbox" checked={onlyReview} onChange={e=>setOnlyReview(e.target.checked)}/> Show review candidates only</label><p className="text-sm">Review threshold: ≥20 impressions, average position 8–20, CTR ≤3%. Advisory rule only; review relevant page title/content. Small samples are not scored.</p></>}
   <p>{rows.length} of {report.rows.length} returned rows</p>
   {rows.length?
   <ResponsiveTableContainer ariaLabel={organic?'Keyword and landing evidence rows':'Google AI page evidence rows'}>
    <table className="w-full text-sm text-left"><thead><tr>{(organic?['Query','Page','Impressions','Clicks','CTR','Avg position','Review']:['Page','Impressions','Clicks','CTR']).map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={JSON.stringify([r.query,r.page])} className="border-t">{organic&&<td className="p-2 break-words max-w-48">{r.query}{r.query&&localIntent(r.query)&&<small className="block">{localIntent(r.query)}</small>}</td>}<td className="p-2 break-all">{r.page}</td><td className="p-2">{r.impressions}</td><td className="p-2">{r.clicks}</td><td className="p-2">{r.impressions?(100*r.clicks/r.impressions).toFixed(2)+'%':'—'}</td>{organic&&<><td className="p-2">{r.position?.toFixed(2)??'—'}</td><td className="p-2">{keywordReviewCandidate(r)?'Review page':'No review signal'}</td></>}</tr>)}</tbody></table>
   </ResponsiveTableContainer>:<p>{report.rows.length?'No matching returned rows.':'No rows returned by the stored report.'}</p>}
  </>:revision>0?<p role="status">Reading stored report…</p>:null}
 </section>;
}
