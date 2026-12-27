import {useEffect,useState} from 'react';
import {validateConversionReport,proposedGbpWebsite} from '../../services/conversion-dimension-evidence.mjs';
import {buttonSecondaryClass,cardClass} from '../ui/primitives';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

type Kind='events'|'manualAcquisition'|'gbpCampaign';
type EventRow={eventName:string;eventCount:number};
type CampaignRow={manualSource:string;manualMedium:string;manualCampaign:string;sessions:number};
type AcquisitionRow={manualSource:string;manualMedium:string;sessions:number};
type Report<T>={startDate:string;endDate:string;retrievedAt:string;rows:T[]};
type Evidence<T>={state:'missing'|'invalid'|'reported';report:Report<T>|null};
type Reports={events:Evidence<EventRow>;manualAcquisition:Evidence<AcquisitionRow>;gbpCampaign:Evidence<CampaignRow>};
function read<T>(item:unknown,kind:Kind):Evidence<T>{
 const data=item as Evidence<T>;
 if(!data)throw Error();
 if((data.state==='missing'||data.state==='invalid')&&data.report===null)return data;
 if(data.state!=='reported')throw Error();
 return {state:'reported',report:validateConversionReport(data.report,kind)};
}
function parse(v:unknown):Reports{
 const data=v as {ok?:boolean;events?:unknown;manualAcquisition?:unknown;gbpCampaign?:unknown};
 if(data?.ok!==true)throw Error();
 return {events:read<EventRow>(data.events,'events'),manualAcquisition:read<AcquisitionRow>(data.manualAcquisition,'manualAcquisition'),gbpCampaign:data.gbpCampaign===undefined?{state:'missing',report:null}:read<CampaignRow>(data.gbpCampaign,'gbpCampaign')};
}
function Period({report}:{report:Report<unknown>}){
 return <><p className="text-xs">GA4 property 558347354 · Windsor.ai manual import · {report.startDate} – {report.endDate} · Retrieved {new Date(report.retrievedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</p>{Date.now()-Date.parse(report.endDate)>7*86400000&&<p role="status">Reporting period ended over seven days ago; not current.</p>}</>;
}
function Missing({state}:{state:'missing'|'invalid'|'reported'}){
 return state==='invalid'?<p role="alert">Invalid report; metrics withheld.</p>:<p>No imported report; metrics unavailable, not zero.</p>;
}
export function ConversionDimensionEvidence({token,fetchImpl=fetch}:{token:()=>Promise<string|null>;fetchImpl?:typeof fetch}){
 const [revision,refresh]=useState(0),[data,setData]=useState<Reports|null>(),[filter,setFilter]=useState('');
 useEffect(()=>{
  if(!revision)return;
  const a=new AbortController(),{signal}=a;
  void(async()=>{const t=await token();if(!t||signal.aborted)throw Error();
   const r=await fetchImpl('/api/candidate/search-evidence/conversion-dimensions',{headers:{Authorization:'Bearer '+t},credentials:'omit',cache:'no-store',signal});
   if(!r.ok)throw Error();const result=parse(await r.json());if(!signal.aborted)setData(result);
  })().catch(()=>{if(!signal.aborted)setData(null);});
  return()=>a.abort();
 },[revision,token,fetchImpl]);
 const events=data?.events.report,acq=data?.manualAcquisition.report,gbp=data?.gbpCampaign.report,wa=events?.rows.find(r=>r.eventName==='whatsapp_click'),menu=events?.rows.find(r=>r.eventName==='view_menu');
 const visible=events?.rows.filter(r=>r.eventName.includes(filter.trim().toLowerCase())).sort((a,b)=>b.eventCount-a.eventCount||a.eventName.localeCompare(b.eventName))??[];
 return <section className={cardClass+' p-4 space-y-3 min-w-0'} aria-label="GA4 event and acquisition evidence">
  <h3 className="font-semibold">GA4 event and acquisition evidence</h3>
  <p>Returned approved aggregate rows only. Events are interactions, not unique people, completed calls, messages, purchases or attributed sales. Consent and tracking coverage may be incomplete.</p>
  <button className={buttonSecondaryClass} type="button" disabled={revision>0&&data===undefined} onClick={()=>{setData(undefined);refresh(n=>n+1);}}>Read stored event and acquisition reports</button>
  {data===null?<p role="alert">Stored GA4 dimension evidence unavailable.</p>:data?<>
   <h4 className="font-semibold">Website interactions</h4>
   {events?<><Period report={events}/><p>Menu view events: {menu?menu.eventCount:'Not returned / unverified'}</p><p>WhatsApp click events: {wa?wa.eventCount:'Not returned / unverified'}. A click is not a sent message.</p>
    <label className="block">Filter events <input value={filter} onChange={e=>setFilter(e.target.value)} className="border rounded p-2 w-full"/></label>
    {visible.length?
     <ResponsiveTableContainer ariaLabel="GA4 aggregate event counts">
      <table className="w-full text-sm"><thead><tr><th className="text-left p-2">Event</th><th className="text-right p-2">Count</th></tr></thead><tbody>{visible.map(r=><tr key={r.eventName} className="border-t"><td className="p-2 break-words">{r.eventName}</td><td className="p-2 text-right">{r.eventCount}</td></tr>)}</tbody></table>
     </ResponsiveTableContainer>:<p>{events.rows.length?'No matching returned events.':'No approved event rows returned; not zero interactions.'}</p>}
   </>:<Missing state={data.events.state}/>}
   <p>Call clicks: tracking mapping unverified. Do not infer call volume. Confirm the tag and consent-gated event mapping before measuring.</p>
   <h4 className="font-semibold">Manual acquisition (UTM source / medium)</h4>
   {acq?<><Period report={acq}/>{acq.rows.length?
     <ResponsiveTableContainer ariaLabel="GA4 manual source medium sessions">
      <table className="w-full text-sm"><thead><tr><th className="text-left p-2">Manual source</th><th className="text-left p-2">Manual medium</th><th className="text-right p-2">Sessions</th></tr></thead><tbody>{acq.rows.map(r=><tr key={JSON.stringify([r.manualSource,r.manualMedium])} className="border-t"><td className="p-2">{r.manualSource}</td><td className="p-2">{r.manualMedium}</td><td className="p-2 text-right">{r.sessions}</td></tr>)}</tbody></table>
     </ResponsiveTableContainer>:<p>No approved manual acquisition rows returned.</p>}</>:<Missing state={data.manualAcquisition.state}/>}
   <p>Sessions are provider rows, not summed. No source label alone proves GBP attribution; a verified listing UTM and matching measurement are required. Event reports and acquisition reports may cover different periods; do not calculate conversion rate from these independent aggregates.</p>
   <h4 className="font-semibold">Google Business Profile campaign attribution · proposed tag</h4>
   <p>Proposed website URL for owner review only. It has not been applied or confirmed as the listing URL.</p><code className="block break-all select-all text-xs">{proposedGbpWebsite}</code>
   {gbp?<><Period report={gbp}/><p>Sessions matching google / organic / gbp_valayapatty: {gbp.rows.length?gbp.rows[0].sessions:'No matching rows returned / unverified'}</p></>:<Missing state={data.gbpCampaign.state}/>}
   <p>Matching tags alone do not establish GBP origin, calls, messages or purchases. Verify the actual listing URL, consent-gated measurement and matching tagged sessions before claiming attribution. No provider changes or automatic tracking activation here.</p>
  </>:revision>0?<p role="status">Reading stored GA4 reports…</p>:null}
 </section>;
}
