import {normalizeDowntimeInterval} from './facility-downtime.mjs';
import {normalizeMeterObservation} from './facility-energy.mjs';
export const kinds={
 equipment:['Inspection','Preventive maintenance','Breakdown','Energy reading'],
 housekeeping:['Opening checklist','Closing checklist','Cleaning task','Staff duty','Hygiene inspection'],
 compliance:['Licence review','Safety inspection','Corrective action']
};
const statuses=['OPEN','COMPLETED','PASS','FAIL'];
export const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const clean=(v,max,required=false)=>{if(typeof v!=='string'||v.trim().length>max||/[\u0000-\u001f\u007f]/.test(v)||required&&!v.trim())throw Error('Invalid text');return v.trim();};
export function validateFacilityEvent(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['eventId','corrects','kind','category','title','zone','status','dueDate','notes','kwh','breakdown','downtimeInterval','meterObservation'].includes(k))||!uuid(input.eventId)||!Object.hasOwn(kinds,input.kind)||!kinds[input.kind].includes(input.category)||!statuses.includes(input.status))throw Error('Invalid observation');
 /** @type {{corrects?:string,category:string,title:string,zone:string,status:string,notes:string,dueDate:string|null,kwh:number|null,breakdown?:{downtimeMinutes:number,severity:string,cause:string,correctiveAction:string},downtimeInterval?:ReturnType<typeof normalizeDowntimeInterval>,meterObservation?:ReturnType<typeof normalizeMeterObservation>}} */
 const body={category:input.category,title:clean(input.title,120,true),zone:clean(input.zone,80,true),status:input.status,notes:clean(typeof input.notes==='string'?input.notes.replace(/\r\n|\r|\n/g,' '):input.notes??'',240),dueDate:input.dueDate??null,kwh:input.kwh??null};
 if(Object.hasOwn(input,'corrects')){
  if(!uuid(input.corrects)||input.corrects.toLowerCase()===input.eventId.toLowerCase())throw Error('Invalid correction');
  body.corrects=input.corrects.toLowerCase();
 }
 if(body.dueDate!==null&&!day(body.dueDate))throw Error('Invalid due date');
 if(body.kwh!==null&&(input.kind!=='equipment'||body.category!=='Energy reading'||typeof body.kwh!=='number'||!Number.isFinite(body.kwh)||body.kwh<0||body.kwh>1000000))throw Error('Invalid energy reading');
 if(body.category==='Energy reading'&&body.kwh===null)throw Error('Energy reading required');
 // Optional for backward compatibility with legacy manual observations and exact retries.
 if(Object.hasOwn(input,'breakdown')){
  const b=input.breakdown;
  if(input.kind!=='equipment'||body.category!=='Breakdown'||!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==4||Object.keys(b).some(k=>!['downtimeMinutes','severity','cause','correctiveAction'].includes(k))||!Number.isSafeInteger(b.downtimeMinutes)||b.downtimeMinutes<0||b.downtimeMinutes>10080||!['LOW','MEDIUM','HIGH','CRITICAL'].includes(b.severity))throw Error('Invalid breakdown');
  body.breakdown={downtimeMinutes:b.downtimeMinutes,severity:b.severity,cause:clean(b.cause,240,true),correctiveAction:clean(b.correctiveAction,240,true)};
 }
 if(Object.hasOwn(input,'downtimeInterval')){
  if(input.kind!=='equipment'||body.category!=='Breakdown'||!body.breakdown)throw Error('Invalid downtime interval');
  body.downtimeInterval=normalizeDowntimeInterval(input.downtimeInterval,body.breakdown.downtimeMinutes);
 }
 if(Object.hasOwn(input,'meterObservation')){
  if(input.kind!=='equipment'||body.category!=='Energy reading')throw Error('Invalid cumulative reading');
  body.meterObservation=normalizeMeterObservation(input.meterObservation,body.kwh);
 }
 return {eventId:input.eventId.toLowerCase(),kind:input.kind,body};
}

// One successor per observation. The existing scoped primary key serializes
// concurrent corrections without an update grant or a new database object.
export async function correctionId(parent){
 if(!uuid(parent))throw Error('Invalid observation reference');
 const bytes=new TextEncoder().encode('pbos:facility:correction:'+parent.toLowerCase());
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
 const hex=Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
 return [hex.slice(0,8),hex.slice(8,12),'8'+hex.slice(13,16),'a'+hex.slice(17,20),hex.slice(20,32)].join('-');
}
