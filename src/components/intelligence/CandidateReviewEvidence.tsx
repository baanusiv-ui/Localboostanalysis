import {ownerAssurance} from '../../security/owner-session.mjs';
import {useEffect,useState} from 'react';
import {growthWindows} from '../../services/growth-index-evidence.mjs';
import {compareReviews,unknownReview} from '../../services/review-cohort-evidence.mjs';
import type {CandidateAccess} from '../executive/SupabaseExecutiveDashboard';
import {buttonSecondaryClass,cardClass} from '../ui/primitives';
type UnknownCohort={state:'missing'|'partial'|'stale'|'invalid';observedAt:null;newReviews:null;repliedAsOf:null;ratingCounts:null;responseRate:null;averageRating:null;medianFirstReplyMinutes:null};
type Cohort=UnknownCohort|{state:'reported';observedAt:string;newReviews:number;repliedAsOf:number;ratingCounts:number[];responseRate:number|null;averageRating:number|null;medianFirstReplyMinutes:number|null};
export type ReviewEvidenceReport={current:Cohort;previous:Cohort;countChange:number|null;percentChange:number|null};
const states:Record<string,string>={reported:'Verified stored cohort',missing:'No stored evidence',partial:'Coverage or original creation not verified',stale:'Observation older than 14 days',invalid:'Invalid or unavailable evidence'};
const count=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=5000;
function parseCohort(raw:unknown,window:{endDate:string}):Cohort{
 const r=raw as Cohort;
 if(!r||!Object.hasOwn(states,r.state))throw Error('Invalid report');
 if(r.state!=='reported'){
  if(Object.keys(unknownReview(r.state)).some(k=>k!=='state'&&(r as Record<string,unknown>)[k]!==null))throw Error('Unexpected values');
  return unknownReview(r.state) as UnknownCohort;
 }
 const n=r.newReviews,b=r.repliedAsOf,ratings=r.ratingCounts,observed=Date.parse(r.observedAt);
 if(!count(n)||!count(b)||b>n||!Array.isArray(ratings)||ratings.length!==5||!ratings.every(count)||ratings.reduce((a,v)=>a+v,0)!==n||
 !Number.isFinite(observed)||observed<Date.parse(window.endDate+'T00:00:00+05:30')+86400000||observed>Date.now()+60000||Date.now()-observed>14*86400000||
 r.responseRate!==(n?100*b/n:null)||r.averageRating!==(n?ratings.reduce((a,v,i)=>a+v*(i+1),0)/n:null)||
 (r.medianFirstReplyMinutes!==null&&(!b||!Number.isFinite(r.medianFirstReplyMinutes)||r.medianFirstReplyMinutes<0||r.medianFirstReplyMinutes>10*365*24*60||!Number.isInteger(r.medianFirstReplyMinutes*2))))throw Error('Invalid cohort');
 return {state:'reported',observedAt:r.observedAt,newReviews:n,repliedAsOf:b,ratingCounts:ratings,responseRate:r.responseRate,averageRating:r.averageRating,medianFirstReplyMinutes:r.medianFirstReplyMinutes};
}
export function parseReviewEvidence(raw:unknown,end:string):ReviewEvidenceReport{
 const r=raw as ReviewEvidenceReport&{ok?:boolean;source?:string;syncMode?:string;windows?:ReturnType<typeof growthWindows>};
 const expected=growthWindows(end);
 if(r?.ok!==true||r.source!=='Google Business Profile via Windsor.ai'||r.syncMode!=='manual_import'||r.windows?.current?.startDate!==expected.current.startDate||r.windows.current.endDate!==expected.current.endDate||r.windows?.previous?.startDate!==expected.previous.startDate||r.windows.previous.endDate!==expected.previous.endDate)throw Error('Invalid report');
 const current=parseCohort(r.current,expected.current),previous=parseCohort(r.previous,expected.previous),change=compareReviews(current,previous);
 if(r.countChange!==change.countChange||r.percentChange!==change.percentChange)throw Error('Invalid change');
 return {current,previous,...change};
}
function CohortCard({label,cohort}:{label:string;cohort:Cohort}){
 return <div className="border rounded p-3 min-w-0 space-y-1"><h4 className="font-semibold">{label}</h4><p>{states[cohort.state]}</p>{cohort.state==='reported'&&cohort.ratingCounts&&<>
  <p>New verified reviews: {cohort.newReviews} · Replied as of observation: {cohort.repliedAsOf}</p><p>Response coverage: {cohort.responseRate===null?'Not defined':cohort.responseRate.toFixed(1)+'%'} · Avg rating: {cohort.averageRating===null?'—':cohort.averageRating.toFixed(2)+' / 5'}</p>
  <p>Awaiting a reply at observation · {cohort.newReviews-cohort.repliedAsOf} of {cohort.newReviews}. Low ratings (1–2 stars) · {cohort.ratingCounts[0]+cohort.ratingCounts[1]}. Ratings alone do not establish sentiment.</p>
  <ul aria-label={label+' rating distribution'}>{cohort.ratingCounts.map((n,i)=><li className="flex items-center gap-2" key={i}><span className="w-16">{i+1} star</span><span className="grow bg-slate-100 rounded"><span className="block bg-orange-500 h-2 rounded" style={{width:(cohort.newReviews?100*n/cohort.newReviews:0)+'%'}}/></span><span>{n}</span></li>)}</ul>
  <p>Median first reply delay: {cohort.medianFirstReplyMinutes===null?'Not verified':cohort.medianFirstReplyMinutes+' minutes'}</p><p className="text-xs">Observed {cohort.observedAt}</p></>}</div>;
}
export function CandidateReviewEvidence({token,access,scopeKey,fetchImpl=fetch}:{token:()=>Promise<string|null>;access:CandidateAccess;scopeKey:string;fetchImpl?:typeof fetch}){
 const allowed=access.ok&&access.role==='OWNER'&&ownerAssurance(access);
 const [end,setEnd]=useState(()=>growthWindows().current.endDate),[revision,refresh]=useState(0),[loaded,setLoaded]=useState<{key:string;report:ReviewEvidenceReport|null}|null>(null);
 const key=JSON.stringify([scopeKey,end,revision]);
 let windows:ReturnType<typeof growthWindows>|null;try{windows=growthWindows(end);}catch{windows=null;}
 useEffect(()=>{
  if(!allowed||!revision)return;
  try{growthWindows(end);}catch{return;}
  const c=new AbortController(),{signal}=c;
  void(async()=>{const t=await token();if(!t||signal.aborted)throw Error();const response=await fetchImpl('/api/candidate/review-evidence?end='+encodeURIComponent(end),{headers:{Authorization:'Bearer '+t},credentials:'omit',cache:'no-store',signal});
   if(!response.ok)throw Error();const report=parseReviewEvidence(await response.json(),end);if(!signal.aborted)setLoaded({key,report});
  })().catch(()=>{if(!signal.aborted)setLoaded({key,report:null});});
  return()=>c.abort();
 },[allowed,end,key,revision,token,fetchImpl]);
 if(!allowed)return null;
 const current=loaded?.key===key?loaded:null,report=current?.report;
 return <section aria-label="Weekly review evidence" className={cardClass+' p-4 space-y-3 min-w-0'}>
  <h3 className="font-semibold">Google reviews · weekly evidence</h3><p>Equal completed IST seven-day cohorts. Original creation and stable-ID deduplication must be verified; edited dates and empty provider exports are not new-review counts. Response coverage is replies as of each observation, not replies sent during the week.</p>
  <label>Current week end date (IST) <input type="date" className="border rounded p-2" value={end} onChange={e=>{setEnd(e.target.value);refresh(0);setLoaded(null);}}/></label>
  {windows?<p>Current {windows.current.startDate} – {windows.current.endDate} · Previous {windows.previous.startDate} – {windows.previous.endDate}</p>:<p role="alert">Choose a valid completed date within 90 days.</p>}
  <button className={buttonSecondaryClass} type="button" disabled={!windows||(revision>0&&!current)} onClick={()=>refresh(n=>n+1)}>Compare stored review evidence</button>
  {report?<><p role="status">New-review change: {report.countChange===null?'Not verified':report.countChange} · Growth rate: {report.percentChange===null?'Not defined / unverified':report.percentChange.toFixed(1)+'%'}</p><div className="grid gap-3 md:grid-cols-2"><CohortCard label="Current week" cohort={report.current}/><CohortCard label="Previous week" cohort={report.previous}/></div></>:current?<p role="alert">Review evidence could not be read.</p>:revision>0?<p role="status">Reading stored review evidence…</p>:<p>Actual review counts and response evidence not verified.</p>}
  <p>Manual stored aggregates only; no review text, identities, AI sentiment claims, or reply posting. First reply timing requires historical first reply evidence; latest reply edit time is not first response.</p>
 </section>;
}
