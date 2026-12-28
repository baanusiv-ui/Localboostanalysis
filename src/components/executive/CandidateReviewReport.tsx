import {ownerAssurance} from '../../security/owner-session.mjs';
import {useState,useEffect} from 'react';
import {growthWindows} from '../../services/growth-index-evidence.mjs';
import {parseReviewEvidence,type ReviewEvidenceReport} from '../intelligence/CandidateReviewEvidence';
import {buttonSecondaryClass,cardClass} from '../ui/primitives';
import type {CandidateAccess} from './SupabaseExecutiveDashboard';

export function CandidateReviewReport({access,token,scopeKey,fetchImpl=fetch,onNavigate}:{access:CandidateAccess;token:()=>Promise<string|null>;scopeKey:string;fetchImpl?:typeof fetch;onNavigate:(s:string)=>void}){
 const allowed=access.ok&&access.role==='OWNER'&&ownerAssurance(access);
 const [end,setEnd]=useState(()=>growthWindows().current.endDate),[revision,refresh]=useState(0),[loaded,setLoaded]=useState<{key:string;report:ReviewEvidenceReport|null}|null>(null);
 const key=JSON.stringify([scopeKey,end,revision]);
 let windows:ReturnType<typeof growthWindows>|null;try{windows=growthWindows(end);}catch{windows=null;}
 useEffect(()=>{
  if(!allowed||!revision)return;
  try{growthWindows(end);}catch{return;}
  const a=new AbortController(),{signal}=a;
  void(async()=>{const t=await token();if(!t||signal.aborted)throw Error();
   const r=await fetchImpl('/api/candidate/review-evidence?end='+encodeURIComponent(end),{headers:{Authorization:'Bearer '+t},credentials:'omit',cache:'no-store',signal});
   if(!r.ok)throw Error();const report=parseReviewEvidence(await r.json(),end);if(!signal.aborted)setLoaded({key,report});
  })().catch(()=>{if(!signal.aborted)setLoaded({key,report:null});});
  return()=>a.abort();
 },[allowed,key,revision,end,token,fetchImpl]);
 if(!allowed)return <p role="status">Verified owner sign-in required.</p>;
 const current=loaded?.key===key?loaded:null,report=current?.report;
 const rows=report&&windows?(['current','previous'] as const).map(k=>({period:k,...windows[k],...report[k]})):[];
 const csv=['period,start_ist,end_ist,source,coverage,observed_at_utc,new_verified_reviews,replied_as_of,response_rate_pct,avg_rating,median_first_reply_minutes,unanswered_as_of,one_two_star_reviews',...rows.map(r=>[r.period,r.startDate,r.endDate,'Google Business Profile via Windsor.ai',r.state,r.observedAt?new Date(r.observedAt).toISOString():'',r.newReviews??'',r.repliedAsOf??'',r.responseRate??'',r.averageRating??'',r.medianFirstReplyMinutes??'',r.state==='reported'?r.newReviews-r.repliedAsOf:'',r.ratingCounts?r.ratingCounts[0]+r.ratingCounts[1]:''].join(','))].join('\r\n');
 return <section className={cardClass+' p-4 space-y-3'} aria-label="Weekly review report">
 <h3>Weekly review growth and response report</h3><p>Existing M5 validated cohort aggregates; no reviewer names, text or reply posting. Observed replies as of the recorded evidence time; not replies during that week. Blank metrics mean unavailable or undefined.</p>
 <label>Review report end (IST) <input type="date" className="border rounded p-2" value={end} onChange={e=>{setEnd(e.target.value);refresh(0);setLoaded(null);}}/></label>
 {windows?<p>Current {windows.current.startDate} – {windows.current.endDate} · Previous {windows.previous.startDate} – {windows.previous.endDate}</p>:<p role="alert">Choose a valid completed date within 90 days.</p>}
 <button type="button" className={buttonSecondaryClass} disabled={!windows||revision>0&&!current} onClick={()=>refresh(n=>n+1)}>Run weekly review report</button>
 {revision>0&&!current&&windows&&<p role="status">Loading review cohorts…</p>}
 {report?<><ul>{rows.map(r=><li key={r.period}>{r.period}: {r.state} · New reviews {r.newReviews??'Unavailable'} · Replied as of observation {r.repliedAsOf??'Unavailable'} · Response coverage {r.responseRate===null?'Unavailable / undefined':r.responseRate.toFixed(1)+'%'} · Average rating {r.averageRating===null?'Unavailable / undefined':r.averageRating.toFixed(2)} · Median first reply {r.medianFirstReplyMinutes===null?'Unavailable':r.medianFirstReplyMinutes+' min'} · Observed {r.observedAt??'Unavailable'}</li>)}</ul>
 <p>New-review change: {report.countChange??'Unavailable'} · Growth: {report.percentChange===null?'Unavailable / undefined':report.percentChange.toFixed(1)+'%'}</p>
 <a className="underline" download={'candidate-review-'+end+'.csv'} href={'data:text/csv;charset=utf-8,'+encodeURIComponent(csv)}>Download review evidence CSV</a>
 </>:current?<p role="alert">Review report unavailable. Retry after checking the scoped source.</p>:revision>0?<p role="status">Reading review evidence…</p>:<p>Stored evidence not yet checked.</p>}
 <button type="button" className={buttonSecondaryClass} onClick={()=>onNavigate('Reputation & Sentiment')}>Open review analysis</button>
 </section>;
}
