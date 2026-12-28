import {ownerAssurance} from '../security/owner-session.mjs';
import express from 'express';
import {validateFacilityEvent,kinds,uuid,correctionId} from './facility-validation.mjs';
export {validateFacilityEvent};
export function createCandidateFacilitiesRouter({authorize,query,scope}){
 if(typeof authorize!=='function'||typeof query!=='function'||scope?.organizationId!=='paanagam'||scope?.outletId!=='branch_valayapatty')throw Error('Approved scope required');
 const router=express.Router();
 router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
 router.use(async(req,res,next)=>{
  try{const a=await authorize({authorization:req.get('authorization'),...scope});
   if(!a?.ok||a.role!=='OWNER'||!ownerAssurance(a)||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId||!uuid(a.userId))return res.status(a?.status===503?503:403).json({ok:false});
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
   const parent=e.body.corrects;
   if(parent&&e.eventId!==await correctionId(parent))return res.status(400).json({ok:false});
   const inserted=parent?await query(`insert into pbos.facility_events(organization_id,outlet_id,event_id,actor,kind,body)
     select organization_id,outlet_id,$3::uuid,$4::uuid,kind,$6::jsonb from pbos.facility_events
     where organization_id=$1 and outlet_id=$2 and kind=$5 and event_id=$7::uuid
     on conflict do nothing returning event_id`,[...args,parent])
    :await query('insert into pbos.facility_events(organization_id,outlet_id,event_id,actor,kind,body) values($1,$2,$3,$4,$5,$6::jsonb) on conflict do nothing returning event_id',args);
   if(inserted.rows.length===1)return res.status(201).json({ok:true,eventId:e.eventId});
   const existing=await query('select event_id from pbos.facility_events where organization_id=$1 and outlet_id=$2 and event_id=$3 and actor=$4 and kind=$5 and body=$6::jsonb',args);
   return existing.rows.length===1?res.json({ok:true,eventId:e.eventId}):res.status(409).json({ok:false});
  }catch{return res.status(503).json({ok:false});}
 });
 router.use((_req,res)=>res.status(405).json({ok:false}));
 router.use((err,_req,res,_next)=>res.status(err?.status===413?413:400).json({ok:false}));
 return router;
}
