import {annotateReplies,dispatch,repliesConfigured} from './whatsapp-dispatch.mjs';
import {ownerAssurance} from '../security/owner-session.mjs';
import express from 'express';
import {createHmac,timingSafeEqual} from 'node:crypto';
import {PAANAGAM_WHATSAPP_CONFIG,isCrossAppSecretReuse,isObsoleteWhatsappAssetId,resolveWhatsappAppSecret} from '../config/metaWhatsappConfig.ts';
import {projectCandidateInbox,PBOS_INBOX_SAMPLE_LIMIT,reviewDecision} from './candidate-whatsapp-inbox-read.ts';
import {planSharedWhatsappRoutes} from './wacrm-shared-routing-plan.ts';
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
 const mode=env.PBOS_WHATSAPP_SOURCE??'direct';
 const shared=phone===PAANAGAM_WHATSAPP_CONFIG.phoneNumberId;
 const relayKey=env.PBOS_WHATSAPP_RELAY_KEY_HEX?.trim();
 const validKey=/^[a-f0-9]{64}$/.test(relayKey??'')&&
   ![secret,token,env.META_APP_SECRET,env.WHATSAPP_ACCESS_TOKEN].some(v=>v?.trim().toLowerCase()===relayKey);
 const credentials=secret&&!isCrossAppSecretReuse(env)&&(mode==='shared'
   ? validKey
   : mode==='direct'&&!shared&&token&&token!==secret&&token!=='localboost_wa_verify');
 const configured=env.PBOS_WHATSAPP_INBOX_ENABLED==='1'&&tenant[0]==='paanagam'&&tenant[1]==='branch_valayapatty'&&
   credentials&&
   Number.isSafeInteger(restaurantId)&&restaurantId>0&&[phone,waba].every(v=>v&&/^\d+$/.test(v)&&!isObsoleteWhatsappAssetId(v));
 const binding=async()=>{
   const {rows}=await query(`select legacy_org as "organisationId" from pbos.whatsapp_binding
    where organization_id=$1 and outlet_id=$2 and restaurant_id=$3 and phone=$4 and waba=$5 and enabled`,
    [...tenant,restaurantId,phone,waba]);
   if(rows.length!==1||!Number.isSafeInteger(rows[0].organisationId)||rows[0].organisationId<1)throw Error();
   return {organisationId:rows[0].organisationId,restaurantId,phoneNumberId:phone,wabaId:waba};
 };
 return {configured:Boolean(configured),binding,secret,token,tenant,mode,relayKey};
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
   if(!a?.ok||a.role!=='OWNER'||!ownerAssurance(a)||a.organizationId!==runtime.scope.organizationId||a.outletId!==runtime.scope.outletId||runtime.scope.organizationId!=='paanagam'||runtime.scope.outletId!=='branch_valayapatty')return res.status(a?.status===503?503:403).json({ok:false});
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

// Owner evidence view and separate, append-only review gate. Never dispatches.
export function createPbosInboxReadRouter(runtime,env=process.env,transport=fetch){
 const router=express.Router();
 router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
 router.get('/',async(req,res)=>{
  try{
   const a=await runtime.authorize({authorization:req.get('authorization'),...runtime.scope});
   if(!a?.ok||a.role!=='OWNER'||!ownerAssurance(a)||a.organizationId!==runtime.scope.organizationId||a.outletId!==runtime.scope.outletId||runtime.scope.organizationId!=='paanagam'||runtime.scope.outletId!=='branch_valayapatty')return res.status(a?.status===503?503:403).json({ok:false});
   if(Object.keys(req.query).length)return res.status(400).json({ok:false});
   if(env.PBOS_WHATSAPP_INBOX_READ_ENABLED!=='1')return res.json({ok:true,state:'disabled',sendEnabled:false});
   const config=callbackConfiguration(runtime,env);
   if(!config.configured)return res.json({ok:true,state:'binding_unavailable',sendEnabled:false});
   const binding=await config.binding();
   const {rows}=await runtime.query(`select event_id,received_at,body from pbos.whatsapp_inbox
    where organization_id=$1 and outlet_id=$2 and body#>>'{binding,organisationId}'=$3 and body#>>'{binding,restaurantId}'=$4
      and body#>>'{binding,phoneNumberId}'=$5 and body#>>'{binding,wabaId}'=$6
    order by received_at desc,event_id limit $7`,[...config.tenant,String(binding.organisationId),String(binding.restaurantId),binding.phoneNumberId,binding.wabaId,PBOS_INBOX_SAMPLE_LIMIT]);
   const sample=projectCandidateInbox(binding,config.mode==='shared'?rows.filter(r=>r.body?.ownership==='pbos_customer_v1'):rows);
   const reviewEnabled=env.PBOS_WHATSAPP_REVIEW_ENABLED==='1';
   if(reviewEnabled){
    const messages=sample.conversations.flatMap(c=>c.messages);
    if(messages.length){
     const audit=await runtime.query(`select event_id,evidence_digest,decision,recorded_at,actor from pbos.whatsapp_inbox_review
       where organization_id=$1 and outlet_id=$2 and event_id=any($3::text[])`,[...config.tenant,messages.map(m=>m.eventId)]);
     for(const m of messages){
      const saved=audit.rows.find(r=>r.event_id===m.eventId);
      if(!saved)continue;
      m.reviewActor=saved.actor;
      m.audit=saved.evidence_digest===m.evidenceDigest&&saved.decision===reviewDecision(m.review)
       ?{state:'recorded',recordedAt:new Date(saved.recorded_at).toISOString()}: {state:'evidence_changed'};
     }
     if(repliesConfigured(env)){
      try{await annotateReplies(runtime,config.tenant,rows,messages,a.userId);}
      catch{for(const m of messages)m.replyState='blocked';}
     }
     for(const m of messages)delete m.reviewActor;
    }
   }
   return res.json({ok:true,state:'sample_available',...sample,reviewEnabled});
  }catch{return res.status(503).json({ok:false,state:'unavailable',sendEnabled:false});}
 });
 router.post('/reply',express.json({limit:'8kb',strict:true}),async(req,res)=>{
  try{
   const a=await runtime.authorize({authorization:req.get('authorization'),...runtime.scope});
   if(!a?.ok||a.role!=='OWNER'||!ownerAssurance(a)||a.organizationId!==runtime.scope.organizationId||a.outletId!==runtime.scope.outletId||
      runtime.scope.organizationId!=='paanagam'||runtime.scope.outletId!=='branch_valayapatty'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(a.userId??''))return res.status(a?.status===503?503:403).json({ok:false});
   if(env.PBOS_WHATSAPP_INBOX_READ_ENABLED!=='1'||env.PBOS_WHATSAPP_REVIEW_ENABLED!=='1')return res.status(403).json({ok:false,state:'disabled'});
   if(!repliesConfigured(env))return res.status(403).json({ok:false,state:'disabled'});
   const b=req.body;
   if(Object.keys(req.query).length||!b||Object.keys(b).sort().join(',')!=='eventId,evidenceDigest,text'||
      ![b.eventId,b.evidenceDigest].every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v))||
      typeof b.text!=='string'||!b.text.trim()||b.text.length>1000||/[\x00-\x08\x0b-\x1f\x7f]/.test(b.text))
    return res.status(400).json({ok:false});
   const config=callbackConfiguration(runtime,env);
   if(!config.configured)return res.status(503).json({ok:false});
   const state=await dispatch(runtime,config,await config.binding(),a.userId,{...b,text:b.text.trim()},env.PBOS_WHATSAPP_ACCESS_TOKEN,transport);
   return res.status(state==='accepted'?200:state==='blocked'?409:502).json({ok:state==='accepted',state});
  }catch{return res.status(503).json({ok:false,state:'unknown'});}
 });
 router.post('/review',express.json({limit:'2kb',strict:true}),async(req,res)=>{
  try{
   const a=await runtime.authorize({authorization:req.get('authorization'),...runtime.scope});
   if(!a?.ok||a.role!=='OWNER'||!ownerAssurance(a)||a.organizationId!==runtime.scope.organizationId||a.outletId!==runtime.scope.outletId||
      runtime.scope.organizationId!=='paanagam'||runtime.scope.outletId!=='branch_valayapatty'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(a.userId??''))return res.status(a?.status===503?503:403).json({ok:false});
   if(env.PBOS_WHATSAPP_INBOX_READ_ENABLED!=='1'||env.PBOS_WHATSAPP_REVIEW_ENABLED!=='1')return res.status(403).json({ok:false,state:'disabled'});
   const b=req.body;
   if(Object.keys(req.query).length||!b||Object.keys(b).sort().join(',')!=='decision,eventId,evidenceDigest'||
      typeof b.eventId!=='string'||!/^[a-f0-9]{64}$/.test(b.eventId)||typeof b.evidenceDigest!=='string'||!/^[a-f0-9]{64}$/.test(b.evidenceDigest)||
      !['draft_reviewed','human_reviewed','opt_out_reviewed'].includes(b.decision))return res.status(400).json({ok:false});
   const config=callbackConfiguration(runtime,env);
   if(!config.configured)return res.status(503).json({ok:false});
   const binding=await config.binding();
   const source=await runtime.query(`select event_id,received_at,body from pbos.whatsapp_inbox
     where organization_id=$1 and outlet_id=$2 and event_id=$3`,[...config.tenant,b.eventId]);
   if(source.rows.length!==1||(config.mode==='shared'&&source.rows[0].body?.ownership!=='pbos_customer_v1'))return res.status(404).json({ok:false});
   const sample=projectCandidateInbox(binding,source.rows);
   const message=sample.conversations.flatMap(c=>c.messages)[0];
   if(!message||message.eventId!==b.eventId||message.evidenceDigest!==b.evidenceDigest||reviewDecision(message.review)!==b.decision)return res.status(409).json({ok:false});
   const args=[...config.tenant,b.eventId,b.evidenceDigest,b.decision,a.userId];
   const inserted=await runtime.query(`insert into pbos.whatsapp_inbox_review(organization_id,outlet_id,event_id,evidence_digest,decision,actor)
     values($1,$2,$3,$4,$5,$6::uuid) on conflict do nothing returning recorded_at`,args);
   if(inserted.rows.length===1)return res.status(201).json({ok:true,state:'recorded',sendEnabled:false,consentVerified:false,recordedAt:new Date(inserted.rows[0].recorded_at).toISOString()});
   const existing=await runtime.query(`select recorded_at from pbos.whatsapp_inbox_review where organization_id=$1 and outlet_id=$2
     and event_id=$3 and evidence_digest=$4 and decision=$5 and actor=$6::uuid`,args);
   if(existing.rows.length!==1)return res.status(409).json({ok:false});
   return res.json({ok:true,state:'recorded',sendEnabled:false,consentVerified:false,recordedAt:new Date(existing.rows[0].recorded_at).toISOString()});
  }catch{return res.status(503).json({ok:false});}
 });
 router.use((_req,res)=>res.status(405).json({ok:false}));
 router.use((err,_req,res,_next)=>res.status(err?.status===413?413:400).json({ok:false}));
 return router;
}

// The routing authority signs the exact Meta bytes plus per-event ownership
// evidence. A valid Meta signature alone cannot exclude website campaigns.
function sharedEnquiries(bound,payload,proof){
 const records=JSON.parse(Buffer.from(proof,'base64url').toString('utf8'));
 if(!Array.isArray(records)||records.length>100)throw Error();
 const events=extractPbosWhatsappEvents(bound,payload);
 // The legacy splitter deduplicates by provider ID. Refuse ambiguous duplicates
 // before using one signed ownership decision for two different messages.
 const count=payload.entry.flatMap(e=>e.changes).reduce((n,c)=>n+(c.value.messages?.length??0),0);
 if(count!==events.filter(e=>e.kind==='message').length)throw Error();
 const inbound=new Set(events.filter(e=>e.kind==='message').map(e=>e.providerMessageId));
 const evidence=new Map();
 for(const row of records){
  if(!inbound.has(row?.id)||evidence.has(row.id)||row.organisationId!==bound.organisationId||
     row.restaurantId!==bound.restaurantId||row.complete!==true||!Array.isArray(row.matches)||
     !['claimed','excluded'].includes(row.campaignInbound))throw Error();
  evidence.set(row.id,row);
 }
 const revokeOnly=records.length>0&&records.every(r=>r.preference==='revoked');
 const enquiries=[];
 for(const event of events){
  if(event.kind!=='message')continue;
  const raw=event.payload.entry[0].changes[0].value.messages[0];
  const row=evidence.get(event.providerMessageId);
  if(!row&&revokeOnly)continue;
  if(!row||raw.id!==event.providerMessageId||typeof raw.type!=='string'||!raw.type.trim()||
     (raw.context!==undefined&&(typeof raw.context?.id!=='string'||!raw.context.id.trim()))||
     (!raw.context&&row.matches.length))throw Error();
  if(row.preference!==undefined){
   const text=raw.text?.body;
   const grant=row.preference==='granted'&&!raw.context&&!raw.referral&&/^PBOS REPLY YES$/i.test(text?.trim());
   const revoke=row.preference==='revoked'&&/^(?:stop|unsubscribe|opt[ -]?out|cancel|நிறுத்து|வேண்டாம்|बंद|रोकें)(?:[.!\s]|$)/iu.test(text?.trim());
   if(raw.type!=='text'||typeof text!=='string'||(!grant&&!revoke)||row.matches.length||
      row.campaignInbound!=='excluded'||!/^[1-9]\d{7,14}$/.test(raw.from)||!/^\d{10}$/.test(raw.timestamp)||
      Number(raw.timestamp)>Math.floor(Date.now()/1000)+300)throw Error();
   // Store only the signed decision, identity and scope. Never present it as an enquiry.
   enquiries.push({id:event.id,kind:'message',binding:bound,ownership:'pbos_preference_v1',
    preference:row.preference,recipient:raw.from,signedAt:raw.timestamp});
   continue;
  }
  const [decision]=planSharedWhatsappRoutes(bound,event.payload,()=>row);
  if(decision.destination==='review')throw Error();
  if(decision.destination==='pbos_customer')enquiries.push({...event,ownership:'pbos_customer_v1',routingReason:decision.reason});
 }
 return enquiries;
}

export function createPbosCallback(runtime,env=process.env){
 const router=express.Router();
 const {configured,binding,secret,token,tenant,mode,relayKey}=callbackConfiguration(runtime,env);
 const {query}=runtime;
 router.use((_req,res,next)=>{
   res.set('Cache-Control','no-store');
   if(!configured)return res.sendStatus(503);
   next();
 });
 router.get('/',async(req,res)=>{
   if(mode==='shared')return res.sendStatus(405);
   const challenge=req.query['hub.challenge'];
   if(req.query['hub.mode']!=='subscribe'||!match(req.query['hub.verify_token'],token)||
    typeof challenge!=='string'||!/^\d{1,128}$/.test(challenge))return res.sendStatus(403);
   try{await binding();res.type('text/plain').send(challenge);}catch{res.sendStatus(503);}
 });
 router.post('/',express.raw({type:'application/json',limit:'256kb',inflate:false}),async(req,res)=>{
   if(!Buffer.isBuffer(req.body)||Object.keys(req.query).length)return res.sendStatus(400);
   const signature='sha256='+createHmac('sha256',secret).update(req.body).digest('hex');
   if(!match(req.get('x-hub-signature-256'),signature))return res.sendStatus(401);
   const relay=mode==='shared';
   const proof=req.get('x-pbos-ownership')??'';
   if(relay){
     const time=req.get('x-pbos-timestamp')??'';
     if(!/^\d{10}$/.test(time)||Math.abs(Math.floor(Date.now()/1000)-Number(time))>300||
        !/^[A-Za-z0-9_-]{1,8192}$/.test(proof))return res.sendStatus(401);
     const mac=createHmac('sha256',Buffer.from(relayKey,'hex'))
       .update('pbos-wa-v1.'+time+'.'+proof+'.').update(req.body).digest('hex');
     if(!match(req.get('x-pbos-signature'),mac))return res.sendStatus(401);
   }
   let bound;
   try{bound=await binding();}catch{return res.sendStatus(503);}
   let events;
   try{
     const payload=JSON.parse(req.body.toString('utf8'));
     events=relay?sharedEnquiries(bound,payload,proof):extractPbosWhatsappEvents(bound,payload);
   }catch{return res.sendStatus(403);}
   if(!events.length)return res.sendStatus(200);
   try{
     await query(`insert into pbos.whatsapp_inbox(organization_id,outlet_id,event_id,body)
      select $1,$2,event->>'id',event from jsonb_array_elements($3::jsonb) as event
      on conflict do nothing`,[...tenant,JSON.stringify(events)]);
     res.sendStatus(200);
   }catch{res.sendStatus(503);}
 });
 return router;
}
