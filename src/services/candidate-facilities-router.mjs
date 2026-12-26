import express from 'express';
import {normalizeDowntimeInterval} from './facility-downtime.mjs';
import {normalizeMeterObservation} from './facility-energy.mjs';
const kinds={
 equipment:['Inspection','Preventive maintenance','Breakdown','Energy reading'],
 housekeeping:['Opening checklist','Closing checklist','Cleaning task','Staff duty','Hygiene inspection'],
 compliance:['Licence review','Safety inspection','Corrective action']
};
const statuses=['OPEN','COMPLETED','PASS','FAIL'];
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const clean=(v,max,required=false)=>{if(typeof v!=='string'||v.trim().length>max||/[\u0000-\u001f\u007f]/.test(v)||required&&!v.trim())throw Error('Invalid text');return v.trim();};
export function validateFacilityEvent(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['eventId','kind','category','title','zone','status','dueDate','notes','kwh','breakdown','downtimeInterval','meterObservation'].includes(k))||!uuid(input.eventId)||!Object.hasOwn(kinds,input.kind)||!kinds[input.kind].includes(input.category)||!statuses.includes(input.status))throw Error('Invalid observation');
 /** @type {{category:string,title:string,zone:string,status:string,notes:string,dueDate:string|null,kwh:number|null,breakdown?:{downtimeMinutes:number,severity:string,cause:string,correctiveAction:string},downtimeInterval?:ReturnType<typeof normalizeDowntimeInterval>,meterObservation?:ReturnType<typeof normalizeMeterObservation>}} */
 const body={category:input.category,title:clean(input.title,120,true),zone:clean(input.zone,80,true),status:input.status,notes:clean(typeof input.notes==='string'?input.notes.replace(/\r\n|\r|\n/g,' '):input.notes??'',240),dueDate:input.dueDate??null,kwh:input.kwh??null};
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
export function createCandidateFacilitiesRouter({authorize,query,scope}){
 if(typeof authorize!=='function'||typeof query!=='function'||scope?.organizationId!=='paanagam'||scope?.outletId!=='branch_valayapatty')throw Error('Approved scope required');
 const router=express.Router();
 router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
 router.use(async(req,res,next)=>{
  try{const a=await authorize({authorization:req.get('authorization'),...scope});
   if(!a?.ok||a.role!=='OWNER'||a.aal!=='aal2'||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId||!uuid(a.userId))return res.status(a?.status===503?503:403).json({ok:false});
   res.locals.actor=a.userId;next();
  }catch{return res.status(503).json({ok:false});}
 });
 router.get('/backup',async(req,res)=>{
  if(Object.keys(req.query).length)return res.sendStatus(400);
  try{
   const result=await query(`with audit as (
     insert into pbos.section_access(organization_id,outlet_id,actor,section)
     values($1,$2,$3,'Facilities backup requested')
    ) select event_id as "eventId",kind,body,recorded_at as "recordedAt"
    from pbos.facility_events where organization_id=$1 and outlet_id=$2
    order by recorded_at desc,event_id desc limit 1001`,[scope.organizationId,scope.outletId,res.locals.actor]);
   if(result.rows.length>1000)return res.sendStatus(413);
   const records=result.rows.map(row=>{
    const e=validateFacilityEvent({...row.body,eventId:row.eventId,kind:row.kind});
    return {...e,recordedAt:new Date(row.recordedAt).toISOString()};
   });
   return res.json({ok:true,organizationId:scope.organizationId,outletId:scope.outletId,createdAt:new Date().toISOString(),records});
  }catch{return res.sendStatus(503);}
 });
 router.get('/access-history',async(req,res)=>{
  if(Object.keys(req.query).length)return res.sendStatus(400);
  try{
   const r=await query(`select section,count(*)::int as requests,max(accessed_at) as latest
    from pbos.section_access where organization_id=$1 and outlet_id=$2
    and accessed_at>=now()-interval '30 days' group by section order by latest desc limit 100`,[scope.organizationId,scope.outletId]);
   return res.json({ok:true,rows:r.rows.map(({section,requests,latest})=>({section,requests,latest}))});
  }catch{return res.sendStatus(503);}
 });
 router.get('/',async(req,res)=>{
  if(Object.keys(req.query).length!==1||typeof req.query.kind!=='string'||!Object.hasOwn(kinds,req.query.kind))return res.status(400).json({ok:false});
  try{const r=await query('select event_id as "eventId",kind,body,recorded_at as "recordedAt" from pbos.facility_events where organization_id=$1 and outlet_id=$2 and kind=$3 order by recorded_at desc,event_id desc limit 100',[scope.organizationId,scope.outletId,req.query.kind]);
   const rows=r.rows.map(row=>{const e=validateFacilityEvent({eventId:row.eventId,kind:row.kind,...row.body});if(e.kind!==req.query.kind||!Number.isFinite(Date.parse(row.recordedAt)))throw Error('Invalid stored observation');return {eventId:e.eventId,kind:e.kind,...e.body,recordedAt:new Date(row.recordedAt).toISOString()};});
   return res.json({ok:true,source:'owner_manual',limit:100,rows});
  }catch{return res.status(503).json({ok:false});}
 });
 router.post('/',express.json({limit:'8kb',strict:true}),async(req,res)=>{
  if(Object.keys(req.query).length)return res.status(400).json({ok:false});
  let e;try{e=validateFacilityEvent(req.body);}catch{return res.status(400).json({ok:false});}
  try{
   const args=[scope.organizationId,scope.outletId,e.eventId,res.locals.actor,e.kind,JSON.stringify(e.body)];
   // Atomic insert, immutable records; retry same ID returns success only for identical content and actor.
   const inserted=await query('insert into pbos.facility_events(organization_id,outlet_id,event_id,actor,kind,body) values($1,$2,$3,$4,$5,$6::jsonb) on conflict do nothing returning event_id',args);
   if(inserted.rows.length===1)return res.status(201).json({ok:true,eventId:e.eventId});
   const existing=await query('select event_id from pbos.facility_events where organization_id=$1 and outlet_id=$2 and event_id=$3 and actor=$4 and kind=$5 and body=$6::jsonb',args);
   return existing.rows.length===1?res.json({ok:true,eventId:e.eventId}):res.status(409).json({ok:false});
  }catch{return res.status(503).json({ok:false});}
 });
 router.use((_req,res)=>res.status(405).json({ok:false}));
 router.use((err,_req,res,_next)=>res.status(err?.status===413?413:400).json({ok:false}));
 return router;
}
