import {useEffect,useState} from 'react';
import {istMonth,months,brandPeriod,compareBrand} from '../../services/brand-observations.mjs';
import {buttonSecondaryClass,cardClass} from '../ui/primitives';

const scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
const labels:Record<string,string>={mentioned:'Mentioned',not_mentioned:'Answer without mention',no_result:'No result',blocked:'Blocked',missing:'Not sampled'};
function read(data:any,month:string){
 const periods=months(month);
 if(data?.ok!==true||JSON.stringify(data.periods)!==JSON.stringify(periods)||!Array.isArray(data.reports)||data.reports.length!==2)throw Error();
 return periods.map((m,i)=>{
  const item=data.reports[i];
  if(item.report===null&&['missing','invalid'].includes(item.state))return {state:String(item.state),report:null};
  if(item.state!=='reported')throw Error();
  return brandPeriod(item.report,scope,m);
 });
}
export function BrandObservations({token,fetchImpl=fetch,summary=false}:{token:()=>Promise<string|null>;fetchImpl?:typeof fetch;summary?:boolean}){
 const [month,select]=useState(()=>istMonth(Date.now())),[rev,refresh]=useState(0);
 const [loaded,setLoaded]=useState<ReturnType<typeof read>|null>();
 const today=istMonth(Date.now());
 useEffect(()=>{
  if(!rev)return;
  const controller=new AbortController(),{signal}=controller;
  void(async()=>{
   const t=await token();if(!t||signal.aborted)throw Error();
   const response=await fetchImpl('/api/candidate/search-evidence/brand-observations?month='+encodeURIComponent(month),
    {headers:{Authorization:'Bearer '+t},credentials:'omit',cache:'no-store',signal});
   if(!response.ok)throw Error();
   const result=read(await response.json(),month);
   if(!signal.aborted)setLoaded(result);
  })().catch(()=>{if(!signal.aborted)setLoaded(null);});
  return ()=>controller.abort();
 },[month,rev,fetchImpl,token]);
 const current=loaded?.[0].report,prior=loaded?.[1].report;
 const metrics=current?compareBrand(current,prior):null;
 return <section aria-label="Monthly AI observations" className={cardClass+' p-4 space-y-3 break-words'}>
  <h3>Monthly AI brand visibility</h3>
  <p>Direct observation required</p><p>Reviewed manual samples only. Blocked, missing and no-result queries are excluded from answer counts. Mentions do not establish ranking or reach.</p>
  <label>Month (IST) <input type="month" min="2020-01" max={today} value={month} onChange={e=>{select(e.target.value);refresh(0);setLoaded(undefined);}}/></label>
  <button type="button" className={buttonSecondaryClass} disabled={!month||month>today||month<'2020-01'||!!rev&&loaded===undefined}
   onClick={()=>{setLoaded(undefined);refresh(n=>n+1);}}>Read monthly observations</button>
  {loaded===null?<p role="alert">Monthly evidence unavailable. Retry the read.</p>:!loaded?rev>0&&<p role="status">Loading monthly evidence…</p>:
   !current||!metrics?<p role="status">{loaded[0].state==='invalid'?'Invalid observation document. Metrics withheld.':'No approved sample stored for this month.'}</p>:<>
   <p>Set {current.setId} · Approval {current.approvalRef} · Reviewed {current.reviewedAt}</p>
   {month===today&&<p>Month in progress</p>}
   {Date.now()-Date.parse(current.reviewedAt)>31*86400000&&<p role="status">Historical evidence · review older than 31 days</p>}
   <p>{metrics.answered} answers from {metrics.rows.length} planned samples · Mentions {metrics.answered?metrics.mentions:'unavailable'}</p>
   <p>Previous month {months(month)[1]} · {prior?'Same query, set, model version, language and geography only':loaded[1].state} · Matched answers {metrics.matched} · Net mention change {metrics.change??'unavailable'}</p>
   {summary?<a className="underline" download={'brand-'+month+'.json'} href={'data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify({current,prior,metrics},null,2))}>Download reviewed comparison</a>:
    metrics.rows.map((s:{queryId:string;query:string;engine:string;model:string;version:string;language:string;geography:string;state:string;previous:string|null;observedAt:string|null;evidenceRef:string|null;citations:string[]|null},i:number)=><article className="border p-3 rounded" key={i}>
     <h4>{s.queryId} · {s.query}</h4><p>{s.engine} · {s.model} · {s.version} · {s.language} · {s.geography}</p>
     <p>{labels[s.state]} · Previous {s.previous?labels[s.previous]:'unmatched'}</p>
     {s.observedAt&&<p>{s.observedAt} · Evidence {s.evidenceRef}</p>}
     {s.citations?.length?s.citations.map((url:string)=><p key={url} className="break-all">{url}</p>):<p>{s.citations?'No citations observed':'Citations unavailable'}</p>}
    </article>)}
  </>}
 </section>;
}
