import express from 'express';
import {createHmac,timingSafeEqual} from 'node:crypto';
import {isCrossAppSecretReuse,isObsoleteWhatsappAssetId,resolveWhatsappAppSecret} from '../config/metaWhatsappConfig.ts';
import {projectCandidateInbox,PBOS_INBOX_SAMPLE_LIMIT} from './candidate-whatsapp-inbox-read.ts';
import {extractPbosWhatsappEvents} from './pbos-whatsapp-inbox.ts';

const match=(actual,expected)=>{
 if(typeof actual!=='string'||!expected)return false;
 const a=Buffer.from(actual),b=Buffer.from(expected);
 return a.length===b.length&&timingSafeEqual(a,b);
};
export const callbackPaths=['/api/webhooks/whatsapp','/whatsapp/webhook','/api/v1/webhooks/whatsapp','/webhook'];

function callbackConfiguration({scope,query},env){
 const secret=resolveWhatsappAppSecret(env);
 const token=env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim();
 const phone=env.WHATSAPP_PHONE_NUMBER_ID?.trim();
 const waba=(env.WHATSAPP_WABA_ID||env.WHATSAPP_BUSINESS_ACCOUNT_ID)?.trim();
 const restaurantId=Number(env.PBOS_WHATSAPP_RESTAURANT_ID);
 const tenant=[scope?.organizationId,scope?.outletId];
 const configured=env.PBOS_WHATSAPP_INBOX_ENABLED==='1'&&tenant[0]==='paanagam'&&tenant[1]==='branch_valayapatty'&&
   secret&&token&&token!==secret&&token!=='localboost_wa_verify'&&!isCrossAppSecretReuse(env)&&
   Number.isSafeInteger(restaurantId)&&restaurantId>0&&[phone,waba].every(v=>v&&/^\d+$/.test(v)&&!isObsoleteWhatsappAssetId(v));
 const binding=async()=>{
   const {rows}=await query(`select legacy_org as "organisationId" from pbos.whatsapp_binding
    where organization_id=$1 and outlet_id=$2 and restaurant_id=$3 and phone=$4 and waba=$5 and enabled`,
    [...tenant,restaurantId,phone,waba]);
   if(rows.length!==1||!Number.isSafeInteger(rows[0].organisationId)||rows[0].organisationId<1)throw Error();
   return {organisationId:rows[0].organisationId,restaurantId,phoneNumberId:phone,wabaId:waba};
 };
 return {configured:Boolean(configured),binding,secret,token,tenant};
}

// Public readiness reports configuration only; no binding or inbound delivery claim.
export function whatsappConfigurationState(runtime,retained,dbOk,env=process.env){
 if(env.PBOS_WHATSAPP_INBOX_ENABLED!=='1')return 'disabled';
 return retained&&dbOk&&callbackConfiguration(runtime,env).configured?'configured':'unavailable';
}

// Owner-only read of the exact binding used by the receiver; never access inbox contents.
export function createWhatsappReadinessRouter(runtime,env=process.env){
 const router=express.Router();
 router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
 router.get('/',async(req,res)=>{
  try{
   const a=await runtime.authorize({authorization:req.get('authorization'),...runtime.scope});
   if(!a?.ok||a.role!=='OWNER'||a.aal!=='aal2'||a.organizationId!==runtime.scope.organizationId||a.outletId!==runtime.scope.outletId||runtime.scope.organizationId!=='paanagam'||runtime.scope.outletId!=='branch_valayapatty')return res.status(a?.status===503?503:403).json({ok:false});
   if(Object.keys(req.query).length)return res.status(400).json({ok:false});
   const config=callbackConfiguration(runtime,env);
   let state=env.PBOS_WHATSAPP_INBOX_ENABLED!=='1'?'disabled':!config.configured?'unavailable':'binding_unavailable';
   if(config.configured){try{await config.binding();state='binding_verified';}catch{state='binding_unavailable';}}
   return res.json({ok:true,state,deliveryVerified:false});
  }catch{return res.status(503).json({ok:false});}
 });
 router.use((_req,res)=>res.status(405).json({ok:false}));
 return router;
}

// Read-only owner view, gated separately from callback ingestion and sending.
export function createPbosInboxReadRouter(runtime,env=process.env){
 const router=express.Router();
 router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
 router.get('/',async(req,res)=>{
  try{
   const a=await runtime.authorize({authorization:req.get('authorization'),...runtime.scope});
   if(!a?.ok||a.role!=='OWNER'||a.aal!=='aal2'||a.organizationId!==runtime.scope.organizationId||a.outletId!==runtime.scope.outletId||runtime.scope.organizationId!=='paanagam'||runtime.scope.outletId!=='branch_valayapatty')return res.status(a?.status===503?503:403).json({ok:false});
   if(Object.keys(req.query).length)return res.status(400).json({ok:false});
   if(env.PBOS_WHATSAPP_INBOX_READ_ENABLED!=='1')return res.json({ok:true,state:'disabled',sendEnabled:false});
   const config=callbackConfiguration(runtime,env);
   if(!config.configured)return res.json({ok:true,state:'binding_unavailable',sendEnabled:false});
   const binding=await config.binding();
   const {rows}=await runtime.query(`select event_id,received_at,body from pbos.whatsapp_inbox
    where organization_id=$1 and outlet_id=$2 and body#>>'{binding,organisationId}'=$3 and body#>>'{binding,restaurantId}'=$4
      and body#>>'{binding,phoneNumberId}'=$5 and body#>>'{binding,wabaId}'=$6
    order by received_at desc,event_id limit $7`,[...config.tenant,String(binding.organisationId),String(binding.restaurantId),binding.phoneNumberId,binding.wabaId,PBOS_INBOX_SAMPLE_LIMIT]);
   return res.json({ok:true,state:'sample_available',...projectCandidateInbox(binding,rows)});
  }catch{return res.status(503).json({ok:false,state:'unavailable',sendEnabled:false});}
 });
 router.use((_req,res)=>res.status(405).json({ok:false}));
 return router;
}

export function createPbosCallback(runtime,env=process.env){
 const router=express.Router();
 const {configured,binding,secret,token,tenant}=callbackConfiguration(runtime,env);
 const {query}=runtime;
 router.use((_req,res,next)=>{
   res.set('Cache-Control','no-store');
   if(!configured)return res.sendStatus(503);
   next();
 });
 router.get('/',async(req,res)=>{
   const challenge=req.query['hub.challenge'];
   if(req.query['hub.mode']!=='subscribe'||!match(req.query['hub.verify_token'],token)||
    typeof challenge!=='string'||!/^\d{1,128}$/.test(challenge))return res.sendStatus(403);
   try{await binding();res.type('text/plain').send(challenge);}catch{res.sendStatus(503);}
 });
 router.post('/',express.raw({type:'application/json',limit:'256kb',inflate:false}),async(req,res)=>{
   if(!Buffer.isBuffer(req.body)||Object.keys(req.query).length)return res.sendStatus(400);
   const signature='sha256='+createHmac('sha256',secret).update(req.body).digest('hex');
   if(!match(req.get('x-hub-signature-256'),signature))return res.sendStatus(401);
   let bound;
   try{bound=await binding();}catch{return res.sendStatus(503);}
   let events;
   try{events=extractPbosWhatsappEvents(bound,JSON.parse(req.body.toString('utf8')));}
   catch{return res.sendStatus(403);}
   try{
     await query(`insert into pbos.whatsapp_inbox(organization_id,outlet_id,event_id,body)
      select $1,$2,event->>'id',event from jsonb_array_elements($3::jsonb) as event
      on conflict do nothing`,[...tenant,JSON.stringify(events)]);
     res.sendStatus(200);
   }catch{res.sendStatus(503);}
 });
 return router;
}
