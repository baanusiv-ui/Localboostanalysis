import {ownerAssurance} from '../../security/owner-session.mjs';
import {correctionId,uuid} from '../../services/facility-validation.mjs';
import {EnergyIntelligence} from './EnergyIntelligence';
import {istMinuteToUtc,normalizeDowntimeInterval,summarizeDowntime} from '../../services/facility-downtime.mjs';
import {normalizeMeterObservation} from '../../services/facility-energy.mjs';
import {facilityReviewQueue} from '../../services/facility-observation-watch.mjs';
import {useEffect,useState} from 'react';
import type {CandidateAccess} from '../executive/SupabaseExecutiveDashboard';
import {KpiCard,KpiGrid,StateBlock,cardClass,inputClass,buttonPrimaryClass,buttonSecondaryClass} from '../ui/primitives';
import {ResponsiveTableContainer} from '../ResponsiveTableContainer';
export type FacilityKind='equipment'|'housekeeping'|'compliance';
const categories:Record<FacilityKind,readonly string[]>={equipment:['Inspection','Preventive maintenance','Breakdown','Energy reading'],housekeeping:['Opening checklist','Closing checklist','Cleaning task','Staff duty','Hygiene inspection'],compliance:['Licence review','Safety inspection','Corrective action']};
const titles={equipment:'Equipment Intelligence',housekeeping:'Staff & Housekeeping',compliance:'Compliance & Inspections'};
const guide={equipment:['Coffee brewer, milk boiler and refrigerator inspections','Preventive servicing and breakdown records','Manual electricity readings; SmartConnect telemetry not connected'],housekeeping:['Opening: clean counters, tables and handwash area; check chiller and equipment','Closing: clean brewing vessels and prep surfaces; record sanitation and meter checks','Assign duties by team or role; no payroll or biometric attendance'],compliance:['Licence and renewal review','Safety and hygiene inspections','Corrective actions and due dates']};
const statuses=['OPEN','COMPLETED','PASS','FAIL'] as const;
type Status=typeof statuses[number];
const severities=['LOW','MEDIUM','HIGH','CRITICAL'] as const;
type Breakdown={downtimeMinutes:number;severity:typeof severities[number];cause:string;correctiveAction:string};
type EventInput={corrects?:string;eventId:string;kind:FacilityKind;category:string;title:string;zone:string;status:Status;dueDate:string|null;notes:string;kwh:number|null;breakdown?:Breakdown;downtimeInterval?:ReturnType<typeof normalizeDowntimeInterval>;meterObservation?:ReturnType<typeof normalizeMeterObservation>};
type FacilityEvent=EventInput&{recordedAt:string};
type Loaded={token:()=>Promise<string|null>;key:string;rows:FacilityEvent[]|null};
export function parseFacilityRows(value:unknown,kind:FacilityKind):FacilityEvent[]{
 const v=value as {ok?:unknown;source?:unknown;rows?:unknown}|null;
 if(v?.ok!==true||v.source!=='owner_manual'||!Array.isArray(v.rows)||v.rows.length>100)throw Error('Invalid response');
 const seen=new Set<string>();
 return v.rows.map(raw=>{
  const r=raw as FacilityEvent;
  if(!r||r.kind!==kind||typeof r.eventId!=='string'||seen.has(r.eventId)||!categories[kind].includes(r.category)||typeof r.title!=='string'||typeof r.zone!=='string'||!statuses.includes(r.status)||typeof r.notes!=='string'||r.dueDate!==null&&(typeof r.dueDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(r.dueDate))||r.kwh!==null&&(typeof r.kwh!=='number'||!Number.isFinite(r.kwh)||r.kwh<0)||typeof r.recordedAt!=='string'||!Number.isFinite(Date.parse(r.recordedAt)))throw Error('Invalid observation');
  const b=r.breakdown;
  if(b!==undefined&&(kind!=='equipment'||r.category!=='Breakdown'||!b||typeof b!=='object'||Object.keys(b).length!==4||!Number.isSafeInteger(b.downtimeMinutes)||b.downtimeMinutes<0||b.downtimeMinutes>10080||!severities.includes(b.severity)||typeof b.cause!=='string'||!b.cause.trim()||b.cause.length>240||typeof b.correctiveAction!=='string'||!b.correctiveAction.trim()||b.correctiveAction.length>240))throw Error('Invalid breakdown');
  const interval=r.downtimeInterval===undefined?undefined:(kind==='equipment'&&r.category==='Breakdown'&&b?normalizeDowntimeInterval(r.downtimeInterval,b.downtimeMinutes):(()=>{throw Error('Invalid downtime interval')})());
  const meter=r.meterObservation===undefined?undefined:(kind==='equipment'&&r.category==='Energy reading'?normalizeMeterObservation(r.meterObservation,r.kwh):(()=>{throw Error('Invalid cumulative reading')})());
  if(r.corrects!==undefined&&(!uuid(r.corrects)||r.corrects===r.eventId))throw Error('Invalid correction');
  seen.add(r.eventId);return {...(r.corrects?{corrects:r.corrects}:{}),eventId:r.eventId,kind,category:r.category,title:r.title,zone:r.zone,status:r.status,dueDate:r.dueDate,notes:r.notes,kwh:r.kwh,...(b!==undefined?{breakdown:{downtimeMinutes:b.downtimeMinutes,severity:b.severity,cause:b.cause,correctiveAction:b.correctiveAction}}:{}),...(interval?{downtimeInterval:interval}:{}),...(meter?{meterObservation:meter}:{}),recordedAt:r.recordedAt};
 });
}
export function CandidateFacilities({kind,token,access,scopeKey,fetchImpl=fetch}:{kind:FacilityKind;token:()=>Promise<string|null>;access:CandidateAccess|null;scopeKey:string;fetchImpl?:typeof fetch}){
 const allowed=access?.ok===true&&access.role==='OWNER'&&ownerAssurance(access);
 const [rev,refresh]=useState(0),[loaded,setLoaded]=useState<Loaded|null>(null);
 const [category,setCategory]=useState(categories[kind][0]),[title,setTitle]=useState(''),[zone,setZone]=useState(''),[status,setStatus]=useState<Status>('OPEN'),[due,setDue]=useState(''),[notes,setNotes]=useState(''),[kwh,setKwh]=useState('');
 const [downtime,setDowntime]=useState(''),[severity,setSeverity]=useState<Breakdown['severity']>('MEDIUM'),[cause,setCause]=useState(''),[action,setAction]=useState('');
 const [useInterval,setUseInterval]=useState(false),[asset,setAsset]=useState(''),[start,setStart]=useState(''),[end,setEnd]=useState('');
 const [cumulative,setCumulative]=useState(false),[meterRef,setMeterRef]=useState(''),[cycle,setCycle]=useState(''),[meterTime,setMeterTime]=useState('');
 const [pending,setPending]=useState<EventInput|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [filter,setFilter]=useState(''),[statusFilter,setStatusFilter]=useState(''),[selectedEvent,setSelectedEvent]=useState('');
 const [editing,setEditing]=useState('');
 const key=JSON.stringify([scopeKey,kind,rev]);
 useEffect(()=>{
  if(!allowed){setLoaded(null);return;}const abort=new AbortController();
  void(async()=>{const bearer=await token();if(!bearer||abort.signal.aborted)throw Error('Session unavailable');const res=await fetchImpl('/api/candidate/facilities?kind='+kind,{headers:{Authorization:'Bearer '+bearer},cache:'no-store',credentials:'omit',signal:abort.signal});if(!res.ok)throw Error('Source unavailable');const rows=parseFacilityRows(await res.json(),kind);if(!abort.signal.aborted)setLoaded({token,key,rows});})().catch(()=>{if(!abort.signal.aborted)setLoaded({token,key,rows:null});});
  return()=>abort.abort();
 },[allowed,key,kind,token,fetchImpl]);
 if(!allowed)return <p role="status">{titles[kind]} requires verified owner sign-in.</p>;
 const current=loaded?.key===key&&loaded.token===token?loaded:null;
 const history=current?.rows;
 const replaced=new Set(history?.map(r=>r.corrects));
 const rows=history?.filter(r=>!replaced.has(r.eventId));
 const edit=(r:FacilityEvent)=>{
  const minute=(iso:string)=>new Date(Date.parse(iso)+19800000).toISOString().slice(0,16);
  setEditing(r.eventId);setCategory(r.category);setTitle(r.title);setZone(r.zone);
  setStatus(r.status);setNotes(r.notes);setDue(r.dueDate??'');setKwh(String(r.kwh??''));
  setDowntime(String(r.breakdown?.downtimeMinutes??''));setSeverity(r.breakdown?.severity??'MEDIUM');
  setCause(r.breakdown?.cause??'');setAction(r.breakdown?.correctiveAction??'');
  const d=r.downtimeInterval,m=r.meterObservation;
  setUseInterval(!!d);setAsset(d?.assetReference??'');setStart(d?minute(d.startAt):'');setEnd(d?minute(d.endAt):'');
  setCumulative(!!m);setMeterRef(m?.meterReference??'');setCycle(m?.counterCycle??'');setMeterTime(m?minute(m.observedAt):'');
  setMessage('');
  document.getElementById('facility-title')?.focus();
 };
 const isBreakdown=kind==='equipment'&&category==='Breakdown';
 const term=filter.trim().toLowerCase();
 const visibleRows=(rows??[]).filter(r=>(!selectedEvent||r.eventId===selectedEvent)&&(!statusFilter||r.status===statusFilter)&&(!term||[r.title,r.category,r.zone,r.notes].some(v=>v.toLowerCase().includes(term))));
 const clearDraft=()=>{if(busy||pending)return;setEditing('');setCategory(categories[kind][0]);setTitle('');setZone('');setStatus('OPEN');setDue('');setNotes('');setKwh('');setDowntime('');setSeverity('MEDIUM');setCause('');setAction('');setUseInterval(false);setAsset('');setStart('');setEnd('');setCumulative(false);setMeterRef('');setCycle('');setMeterTime('');setMessage('');};
 const breakdownRows=rows?.filter(r=>r.category==='Breakdown')??[];
 const measured=breakdownRows.filter(r=>r.breakdown!==undefined);
 const intervalSummary=summarizeDowntime(breakdownRows);
 const followups=facilityReviewQueue(rows??[]);
 const save=async()=>{
  if(busy||!allowed)return;
  if(!pending&&(!title.trim()||!zone.trim()||category==='Energy reading'&&(kwh.trim()===''||!Number.isFinite(Number(kwh))||Number(kwh)<0||Number(kwh)>1000000)))return;
  if(!pending&&isBreakdown&&(downtime.trim()===''||!Number.isSafeInteger(Number(downtime))||Number(downtime)<0||Number(downtime)>10080||!cause.trim()||!action.trim()))return;
  let interval:EventInput['downtimeInterval'];
  if(!pending&&isBreakdown&&useInterval){try{interval=normalizeDowntimeInterval({version:1,assetReference:asset.trim().toUpperCase(),startAt:istMinuteToUtc(start),endAt:istMinuteToUtc(end)},Number(downtime));}catch{setMessage('Enter a valid closed IST interval, equipment reference and matching duration.');return;}}
  let meter:EventInput['meterObservation'];
  if(!pending&&category==='Energy reading'&&cumulative){try{meter=normalizeMeterObservation({version:1,meterReference:meterRef.trim().toUpperCase(),counterCycle:cycle.trim().toUpperCase(),observedAt:istMinuteToUtc(meterTime)},Number(kwh));}catch{setMessage('Enter the cumulative meter reference, counter cycle and observed IST time.');return;}}
  let draft=pending;
  try{
   setBusy(true);setMessage('');
   draft=draft??{...(editing?{eventId:await correctionId(editing),corrects:editing}:{eventId:crypto.randomUUID()}),kind,category,title:title.trim(),zone:zone.trim(),status,dueDate:due||null,notes:notes.trim(),kwh:category==='Energy reading'?Number(kwh):null,...(isBreakdown?{breakdown:{downtimeMinutes:Number(downtime),severity,cause:cause.trim(),correctiveAction:action.trim()}}:{}),...(interval?{downtimeInterval:interval}:{}),...(meter?{meterObservation:meter}:{})};
   setPending(draft);
   const bearer=await token();if(!bearer)throw Error('Session unavailable');
   const response=await fetchImpl('/api/candidate/facilities',{method:'POST',headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},cache:'no-store',credentials:'omit',body:JSON.stringify(draft)});
   if(!pending&&(response.status===400||response.status===413)){
    setPending(null);setMessage('Observation rejected. Correct the fields and submit again.');return;
   }
   if(editing&&response.status===409){
    setPending(null);setMessage('Correction conflict. Refresh records and review the latest observation.');return;
   }
   const result=await response.json();
   if(!response.ok||result.ok!==true||result.eventId!==draft.eventId)throw Error('Not confirmed');
   setEditing('');setSelectedEvent('');setPending(null);setTitle('');setZone('');setNotes('');setDue('');setKwh('');setDowntime('');setSeverity('MEDIUM');setCause('');setAction('');setUseInterval(false);setAsset('');setStart('');setEnd('');setCumulative(false);setMeterRef('');setCycle('');setMeterTime('');setMessage('Observation recorded.');refresh(n=>n+1);
  }catch{setMessage('Save not confirmed. Retry the same observation to avoid a duplicate.');}
  finally{setBusy(false);}
 };
 return <section aria-label={titles[kind]} className="min-w-0 space-y-4">
  <p>Manual owner-verified observations · Valayapatty · IST. Not a live sensor feed or proof of statutory compliance.</p>
  <section className={cardClass+' p-4 space-y-2'}><h3 className="font-semibold">Operational checklist guide</h3><ul className="list-disc pl-5 space-y-1">{guide[kind].map(item=><li key={item}>{item}</li>)}</ul></section>
  {!current?<StateBlock kind="loading" title="Loading facility observations…"/>:!rows?<StateBlock kind="unavailable" title="Facility record store not available" message="The dedicated Supabase schema and access must be reviewed and activated. Missing records are not zero." onRetry={()=>refresh(n=>n+1)}/>:<>
   <KpiGrid><KpiCard label="Recent observations" value={rows.length}/><KpiCard label="Open observations (recent 100)" value={rows.filter(r=>r.status==='OPEN').length}/><KpiCard label="Failed observations (recent 100)" value={rows.filter(r=>r.status==='FAIL').length}/></KpiGrid>
   {kind==='equipment'&&<section className={cardClass+' p-4 space-y-2'} aria-label="Breakdown observations"><h3 className="font-semibold">Breakdown &amp; downtime</h3><KpiGrid><KpiCard label="Breakdown observations (recent 100)" value={breakdownRows.length}/><KpiCard label="Recorded downtime minutes" value={measured.length?measured.reduce((sum,r)=>sum+r.breakdown!.downtimeMinutes,0):null}/><KpiCard label="Critical breakdown observations" value={measured.length?measured.filter(r=>r.breakdown!.severity==='CRITICAL').length:null}/></KpiGrid><p>{measured.length} of {breakdownRows.length} breakdown observations have structured downtime. Sum of recorded durations only; overlapping incidents and repeat observations can double-count. Not unique downtime or verified equipment availability.</p>
    <KpiGrid><KpiCard label="Recorded interval union (minutes)" value={intervalSummary.anyRecordedMinutes}/><KpiCard label="Observations with closed intervals" value={intervalSummary.intervalCount}/></KpiGrid>
    <p>{intervalSummary.missing} of {intervalSummary.observations} breakdown observations lack a closed interval. Union merges overlaps and repeats within the returned 100 records, across equipment references; not total outlet outage or verified availability. Manual references are not registered asset IDs.</p>
    {intervalSummary.assets.length>0&&<ul className="list-disc pl-5">{intervalSummary.assets.map(a=><li key={a.assetReference}>{a.assetReference}: {a.unionMinutes} union minutes ({a.intervalCount} recorded intervals)</li>)}</ul>}
   </section>}
   <section className={cardClass+' p-4 space-y-2'} aria-label="Recorded observation review">
    <h3>Review recorded observations · {followups.asOf} IST</h3>
    <p>Open or failed observations with past/today due dates, plus other recorded failures. Only the latest 100 records in this workspace. Repeated records may refer to the same issue; current closure, task schedules and compliance status are not verified.</p>
    {!followups.items.length?<p>No matching review prompts in the returned observations; not proof that all duties are complete.</p>:<ul className="space-y-2">{followups.items.map(item=><li key={item.eventId} className="border rounded p-2"><strong>{item.urgency==='overdue'?'Recorded due date passed':item.urgency==='due_today'?'Recorded due today':'Recorded failure'}</strong> · {item.title} · {item.category} · {item.status}<p>Due {item.dueDate??'not recorded'} · Recorded {new Date(item.recordedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</p><button type="button" className={buttonSecondaryClass} onClick={()=>{setFilter('');setStatusFilter('');setSelectedEvent(item.eventId);}}>View observation</button></li>)}</ul>}
   </section>
   <button type="button" className={buttonSecondaryClass} onClick={()=>{setSelectedEvent('');refresh(n=>n+1);}}>Refresh records</button>
   {kind==='equipment'&&<EnergyIntelligence rows={rows}/>}
   {selectedEvent&&<p role="status">History filtered to one recorded observation. <button type="button" className={buttonSecondaryClass} onClick={()=>setSelectedEvent('')}>Show all observations</button></p>}
   <details><summary>Observation audit history (latest 100 entries)</summary>
    <ol>{history?.map(r=><li className="break-words" key={r.eventId}>{r.recordedAt} · {r.title} · {r.status} · {r.eventId}
     {r.corrects&&' · Corrects '+r.corrects}{replaced.has(r.eventId)&&' · Superseded'}
     <pre className="whitespace-pre-wrap break-all">{JSON.stringify(r,null,2)}</pre></li>)}</ol>
   </details>
   {rows.length>0&&<div className="grid gap-2 sm:grid-cols-2"><label>Search observations<input type="search" className={inputClass} value={filter} onChange={e=>setFilter(e.target.value)}/></label><label>Filter by status<select className={inputClass} value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="">All statuses</option>{statuses.map(v=><option key={v}>{v}</option>)}</select></label><p role="status">Showing {visibleRows.length} of {rows.length} observations</p></div>}
   {!rows.length?<StateBlock kind="empty" title="No facility observations recorded yet"/>:!visibleRows.length?<StateBlock kind="empty" title="No matching observations"/>:
   <ResponsiveTableContainer ariaLabel="Recent facility observations">
    <table className="w-full text-sm"><caption>Recent manual observations (maximum 100)</caption><thead><tr>{['Recorded (IST)','Category','Item','Zone / team','Status','Due date','kWh',...(kind==='equipment'?['Downtime (min)','Severity','Cause','Corrective action']:[]),'Notes','Action'].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{visibleRows.map(r=><tr key={r.eventId}><td>{new Date(r.recordedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}</td><td>{r.category}</td><td>{r.title}</td><td>{r.zone}</td><td>{r.status}</td><td>{r.dueDate??'Not recorded'}</td><td>{r.kwh??'Not measured'}{r.meterObservation&&<div>{r.meterObservation.meterReference} / {r.meterObservation.counterCycle} · cumulative · {new Date(r.meterObservation.observedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</div>}</td>{kind==='equipment'&&<><td>{r.breakdown?.downtimeMinutes??'Not recorded'}</td><td>{r.breakdown?.severity??'Not recorded'}</td><td>{r.breakdown?.cause??'Not recorded'}</td><td>{r.breakdown?.correctiveAction??'Not recorded'}{r.downtimeInterval&&<div>{r.downtimeInterval.assetReference} · {new Date(r.downtimeInterval.startAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} – {new Date(r.downtimeInterval.endAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</div>}</td></>}<td>{r.notes}</td><td><button type="button" disabled={busy||!!pending||!!editing||!!title||!!zone||!!notes} className={buttonSecondaryClass} onClick={()=>edit(r)}>Edit observation</button></td></tr>)}</tbody></table>
   </ResponsiveTableContainer>}
  </>}
  <form className={cardClass+' p-4 space-y-3'} onSubmit={e=>{e.preventDefault();void save();}}>
   <h3 className="font-semibold">{editing?'Correct observation '+editing:'Record an observation'}</h3><p>Use team/role labels rather than personal identifiers. Records are append-only; do not enter private credentials or employee personal details.</p>
   <fieldset disabled={busy||Boolean(pending)} className="grid gap-3 sm:grid-cols-2">
    <label>Category<select className={inputClass} value={category} onChange={e=>setCategory(e.target.value)}>{categories[kind].map(v=><option key={v}>{v}</option>)}</select></label>
    <label>Item / task<input id="facility-title" className={inputClass} required maxLength={120} value={title} onChange={e=>setTitle(e.target.value)}/></label>
    <label>Zone / responsible team<input className={inputClass} required maxLength={80} value={zone} onChange={e=>setZone(e.target.value)}/></label>
    <label>Observed status<select className={inputClass} value={status} onChange={e=>setStatus(e.target.value as Status)}>{statuses.map(v=><option key={v}>{v}</option>)}</select></label>
    <label>Due date (optional)<input className={inputClass} type="date" value={due} onChange={e=>setDue(e.target.value)}/></label>
    {category==='Energy reading'&&<><label>Recorded energy (kWh)<input className={inputClass} type="number" min="0" max="1000000" step="any" required value={kwh} onChange={e=>setKwh(e.target.value)}/></label>
     <label><input type="checkbox" checked={cumulative} onChange={e=>setCumulative(e.target.checked)}/> Known cumulative meter reading (optional)</label>
     {cumulative&&<><label>Manual meter reference<input className={inputClass} required maxLength={40} value={meterRef} onChange={e=>setMeterRef(e.target.value)}/></label>
     <label>Counter cycle (change after reset or rollover)<input className={inputClass} required maxLength={40} value={cycle} onChange={e=>setCycle(e.target.value)}/></label>
     <label>Meter observation (IST)<input className={inputClass} type="datetime-local" required value={meterTime} onChange={e=>setMeterTime(e.target.value)}/></label></>}</>}
    {isBreakdown&&<>
     <label>Downtime minutes<input className={inputClass} type="number" min="0" max="10080" step="1" required value={downtime} onChange={e=>setDowntime(e.target.value)}/></label>
     <label>Severity<select className={inputClass} value={severity} onChange={e=>setSeverity(e.target.value as Breakdown['severity'])}>{severities.map(v=><option key={v}>{v}</option>)}</select></label>
     <label>Observed cause<input className={inputClass} maxLength={240} required value={cause} onChange={e=>setCause(e.target.value)}/></label>
     <label>Corrective action<input className={inputClass} maxLength={240} required value={action} onChange={e=>setAction(e.target.value)}/></label>
     <label><input type="checkbox" checked={useInterval} onChange={e=>setUseInterval(e.target.checked)}/> Record known closed interval (optional)</label>
     {useInterval&&<><label>Manual equipment reference<input className={inputClass} maxLength={40} required value={asset} onChange={e=>setAsset(e.target.value)} placeholder="e.g. BOILER-1"/></label>
      <label>Downtime start (IST)<input type="datetime-local" className={inputClass} required value={start} onChange={e=>setStart(e.target.value)}/></label>
      <label>Downtime end (IST)<input type="datetime-local" className={inputClass} required value={end} onChange={e=>setEnd(e.target.value)}/></label></>}
    </>}
    <label className="sm:col-span-2">Notes<textarea className={inputClass} maxLength={240} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
   </fieldset>
   <div className="flex flex-wrap gap-2"><button className={buttonPrimaryClass} disabled={busy||!rows} type="submit">{busy?'Saving…':pending?'Retry same observation':editing?'Save correction':'Record observation'}</button><button className={buttonSecondaryClass} disabled={busy||Boolean(pending)} type="button" onClick={clearDraft}>Clear unsaved form</button></div>
   {message&&<p role="status">{message}</p>}
  </form>
 </section>;
}
