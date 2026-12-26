import {EnergyIntelligence} from './EnergyIntelligence';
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
type EventInput={eventId:string;kind:FacilityKind;category:string;title:string;zone:string;status:Status;dueDate:string|null;notes:string;kwh:number|null;breakdown?:Breakdown};
type FacilityEvent=EventInput&{recordedAt:string};
type Loaded={key:string;rows:FacilityEvent[]|null};
export function parseFacilityRows(value:unknown,kind:FacilityKind):FacilityEvent[]{
 const v=value as {ok?:unknown;source?:unknown;rows?:unknown}|null;
 if(v?.ok!==true||v.source!=='owner_manual'||!Array.isArray(v.rows)||v.rows.length>100)throw Error('Invalid response');
 const seen=new Set<string>();
 return v.rows.map(raw=>{
  const r=raw as FacilityEvent;
  if(!r||r.kind!==kind||typeof r.eventId!=='string'||seen.has(r.eventId)||!categories[kind].includes(r.category)||typeof r.title!=='string'||typeof r.zone!=='string'||!statuses.includes(r.status)||typeof r.notes!=='string'||r.dueDate!==null&&(typeof r.dueDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(r.dueDate))||r.kwh!==null&&(typeof r.kwh!=='number'||!Number.isFinite(r.kwh)||r.kwh<0)||typeof r.recordedAt!=='string'||!Number.isFinite(Date.parse(r.recordedAt)))throw Error('Invalid observation');
  const b=r.breakdown;
  if(b!==undefined&&(kind!=='equipment'||r.category!=='Breakdown'||!b||typeof b!=='object'||Object.keys(b).length!==4||!Number.isSafeInteger(b.downtimeMinutes)||b.downtimeMinutes<0||b.downtimeMinutes>10080||!severities.includes(b.severity)||typeof b.cause!=='string'||!b.cause.trim()||b.cause.length>240||typeof b.correctiveAction!=='string'||!b.correctiveAction.trim()||b.correctiveAction.length>240))throw Error('Invalid breakdown');
  seen.add(r.eventId);return {eventId:r.eventId,kind,category:r.category,title:r.title,zone:r.zone,status:r.status,dueDate:r.dueDate,notes:r.notes,kwh:r.kwh,...(b!==undefined?{breakdown:{downtimeMinutes:b.downtimeMinutes,severity:b.severity,cause:b.cause,correctiveAction:b.correctiveAction}}:{}),recordedAt:r.recordedAt};
 });
}
export function CandidateFacilities({kind,token,access,scopeKey,fetchImpl=fetch}:{kind:FacilityKind;token:()=>Promise<string|null>;access:CandidateAccess|null;scopeKey:string;fetchImpl?:typeof fetch}){
 const allowed=access?.ok===true&&access.role==='OWNER'&&access.aal==='aal2';
 const [rev,refresh]=useState(0),[loaded,setLoaded]=useState<Loaded|null>(null);
 const [category,setCategory]=useState(categories[kind][0]),[title,setTitle]=useState(''),[zone,setZone]=useState(''),[status,setStatus]=useState<Status>('OPEN'),[due,setDue]=useState(''),[notes,setNotes]=useState(''),[kwh,setKwh]=useState('');
 const [downtime,setDowntime]=useState(''),[severity,setSeverity]=useState<Breakdown['severity']>('MEDIUM'),[cause,setCause]=useState(''),[action,setAction]=useState('');
 const [pending,setPending]=useState<EventInput|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [filter,setFilter]=useState(''),[statusFilter,setStatusFilter]=useState('');
 const key=JSON.stringify([scopeKey,kind,rev]);
 useEffect(()=>{
  if(!allowed){setLoaded(null);return;}const abort=new AbortController();
  void(async()=>{const bearer=await token();if(!bearer||abort.signal.aborted)throw Error('Session unavailable');const res=await fetchImpl('/api/candidate/facilities?kind='+kind,{headers:{Authorization:'Bearer '+bearer},cache:'no-store',credentials:'omit',signal:abort.signal});if(!res.ok)throw Error('Source unavailable');const rows=parseFacilityRows(await res.json(),kind);if(!abort.signal.aborted)setLoaded({key,rows});})().catch(()=>{if(!abort.signal.aborted)setLoaded({key,rows:null});});
  return()=>abort.abort();
 },[allowed,key,kind,token,fetchImpl]);
 if(!allowed)return <p role="status">{titles[kind]} requires verified owner MFA.</p>;
 const current=loaded?.key===key?loaded:null,rows=current?.rows;
 const isBreakdown=kind==='equipment'&&category==='Breakdown';
 const term=filter.trim().toLowerCase();
 const visibleRows=(rows??[]).filter(r=>(!statusFilter||r.status===statusFilter)&&(!term||[r.title,r.category,r.zone,r.notes].some(v=>v.toLowerCase().includes(term))));
 const clearDraft=()=>{if(busy||pending)return;setCategory(categories[kind][0]);setTitle('');setZone('');setStatus('OPEN');setDue('');setNotes('');setKwh('');setDowntime('');setSeverity('MEDIUM');setCause('');setAction('');setMessage('');};
 const breakdownRows=rows?.filter(r=>r.category==='Breakdown')??[];
 const measured=breakdownRows.filter(r=>r.breakdown!==undefined);
 const save=async()=>{
  if(busy||!allowed)return;
  if(!pending&&(!title.trim()||!zone.trim()||category==='Energy reading'&&(kwh.trim()===''||!Number.isFinite(Number(kwh))||Number(kwh)<0||Number(kwh)>1000000)))return;
  if(!pending&&isBreakdown&&(downtime.trim()===''||!Number.isSafeInteger(Number(downtime))||Number(downtime)<0||Number(downtime)>10080||!cause.trim()||!action.trim()))return;
  let draft=pending;
  try{
   setBusy(true);setMessage('');
   draft=draft??{eventId:crypto.randomUUID(),kind,category,title:title.trim(),zone:zone.trim(),status,dueDate:due||null,notes:notes.trim(),kwh:category==='Energy reading'?Number(kwh):null,...(isBreakdown?{breakdown:{downtimeMinutes:Number(downtime),severity,cause:cause.trim(),correctiveAction:action.trim()}}:{})};
   setPending(draft);
   const bearer=await token();if(!bearer)throw Error('Session unavailable');
   const response=await fetchImpl('/api/candidate/facilities',{method:'POST',headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},cache:'no-store',credentials:'omit',body:JSON.stringify(draft)});
   if(!pending&&(response.status===400||response.status===413)){
    setPending(null);setMessage('Observation rejected. Correct the fields and submit again.');return;
   }
   const result=await response.json();
   if(!response.ok||result.ok!==true||result.eventId!==draft.eventId)throw Error('Not confirmed');
   setPending(null);setTitle('');setZone('');setNotes('');setDue('');setKwh('');setDowntime('');setSeverity('MEDIUM');setCause('');setAction('');setMessage('Observation recorded.');refresh(n=>n+1);
  }catch{setMessage('Save not confirmed. Retry the same observation to avoid a duplicate.');}
  finally{setBusy(false);}
 };
 return <section aria-label={titles[kind]} className="min-w-0 space-y-4">
  <p>Manual owner-verified observations · Valayapatty · IST. Not a live sensor feed or proof of statutory compliance.</p>
  <section className={cardClass+' p-4 space-y-2'}><h3 className="font-semibold">Operational checklist guide</h3><ul className="list-disc pl-5 space-y-1">{guide[kind].map(item=><li key={item}>{item}</li>)}</ul></section>
  {!current?<StateBlock kind="loading" title="Loading facility observations…"/>:!rows?<StateBlock kind="unavailable" title="Facility record store not available" message="The dedicated Supabase schema and access must be reviewed and activated. Missing records are not zero." onRetry={()=>refresh(n=>n+1)}/>:<>
   <KpiGrid><KpiCard label="Recent observations" value={rows.length}/><KpiCard label="Open observations (recent 100)" value={rows.filter(r=>r.status==='OPEN').length}/><KpiCard label="Failed observations (recent 100)" value={rows.filter(r=>r.status==='FAIL').length}/></KpiGrid>
   {kind==='equipment'&&<section className={cardClass+' p-4 space-y-2'} aria-label="Breakdown observations"><h3 className="font-semibold">Breakdown &amp; downtime</h3><KpiGrid><KpiCard label="Breakdown observations (recent 100)" value={breakdownRows.length}/><KpiCard label="Recorded downtime minutes" value={measured.length?measured.reduce((sum,r)=>sum+r.breakdown!.downtimeMinutes,0):null}/><KpiCard label="Critical breakdown observations" value={measured.length?measured.filter(r=>r.breakdown!.severity==='CRITICAL').length:null}/></KpiGrid><p>{measured.length} of {breakdownRows.length} breakdown observations have structured downtime. Sum of recorded durations only; overlapping incidents and repeat observations can double-count. Not unique downtime or verified equipment availability.</p></section>}
   <button type="button" className={buttonSecondaryClass} onClick={()=>refresh(n=>n+1)}>Refresh records</button>
   {kind==='equipment'&&<EnergyIntelligence rows={rows}/>}
   {rows.length>0&&<div className="grid gap-2 sm:grid-cols-2"><label>Search observations<input type="search" className={inputClass} value={filter} onChange={e=>setFilter(e.target.value)}/></label><label>Filter by status<select className={inputClass} value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="">All statuses</option>{statuses.map(v=><option key={v}>{v}</option>)}</select></label><p role="status">Showing {visibleRows.length} of {rows.length} observations</p></div>}
   {!rows.length?<StateBlock kind="empty" title="No facility observations recorded yet"/>:!visibleRows.length?<StateBlock kind="empty" title="No matching observations"/>:
   <ResponsiveTableContainer ariaLabel="Recent facility observations">
    <table className="w-full text-sm"><caption>Recent manual observations (maximum 100)</caption><thead><tr>{['Recorded (IST)','Category','Item','Zone / team','Status','Due date','kWh',...(kind==='equipment'?['Downtime (min)','Severity','Cause','Corrective action']:[]),'Notes'].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{visibleRows.map(r=><tr key={r.eventId}><td>{new Date(r.recordedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}</td><td>{r.category}</td><td>{r.title}</td><td>{r.zone}</td><td>{r.status}</td><td>{r.dueDate??'Not recorded'}</td><td>{r.kwh??'Not measured'}</td>{kind==='equipment'&&<><td>{r.breakdown?.downtimeMinutes??'Not recorded'}</td><td>{r.breakdown?.severity??'Not recorded'}</td><td>{r.breakdown?.cause??'Not recorded'}</td><td>{r.breakdown?.correctiveAction??'Not recorded'}</td></>}<td>{r.notes}</td></tr>)}</tbody></table>
   </ResponsiveTableContainer>}
  </>}
  <form className={cardClass+' p-4 space-y-3'} onSubmit={e=>{e.preventDefault();void save();}}>
   <h3 className="font-semibold">Record an observation</h3><p>Use team/role labels rather than personal identifiers. Records are append-only; do not enter private credentials or employee personal details.</p>
   <fieldset disabled={busy||Boolean(pending)} className="grid gap-3 sm:grid-cols-2">
    <label>Category<select className={inputClass} value={category} onChange={e=>setCategory(e.target.value)}>{categories[kind].map(v=><option key={v}>{v}</option>)}</select></label>
    <label>Item / task<input className={inputClass} required maxLength={120} value={title} onChange={e=>setTitle(e.target.value)}/></label>
    <label>Zone / responsible team<input className={inputClass} required maxLength={80} value={zone} onChange={e=>setZone(e.target.value)}/></label>
    <label>Observed status<select className={inputClass} value={status} onChange={e=>setStatus(e.target.value as Status)}>{statuses.map(v=><option key={v}>{v}</option>)}</select></label>
    <label>Due date (optional)<input className={inputClass} type="date" value={due} onChange={e=>setDue(e.target.value)}/></label>
    {category==='Energy reading'&&<label>Recorded energy (kWh)<input className={inputClass} type="number" min="0" max="1000000" step="any" required value={kwh} onChange={e=>setKwh(e.target.value)}/></label>}
    {isBreakdown&&<>
     <label>Downtime minutes<input className={inputClass} type="number" min="0" max="10080" step="1" required value={downtime} onChange={e=>setDowntime(e.target.value)}/></label>
     <label>Severity<select className={inputClass} value={severity} onChange={e=>setSeverity(e.target.value as Breakdown['severity'])}>{severities.map(v=><option key={v}>{v}</option>)}</select></label>
     <label>Observed cause<input className={inputClass} maxLength={240} required value={cause} onChange={e=>setCause(e.target.value)}/></label>
     <label>Corrective action<input className={inputClass} maxLength={240} required value={action} onChange={e=>setAction(e.target.value)}/></label>
    </>}
    <label className="sm:col-span-2">Notes<textarea className={inputClass} maxLength={240} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
   </fieldset>
   <div className="flex flex-wrap gap-2"><button className={buttonPrimaryClass} disabled={busy||!rows} type="submit">{busy?'Saving…':pending?'Retry same observation':'Record observation'}</button><button className={buttonSecondaryClass} disabled={busy||Boolean(pending)} type="button" onClick={clearDraft}>Clear unsaved form</button></div>
   {message&&<p role="status">{message}</p>}
  </form>
 </section>;
}
