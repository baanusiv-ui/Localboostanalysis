import express from 'express';
import {createHmac,timingSafeEqual} from 'node:crypto';
import {isCrossAppSecretReuse,isObsoleteWhatsappAssetId,resolveWhatsappAppSecret} from '../config/metaWhatsappConfig.ts';
import {extractPbosWhatsappEvents} from './pbos-whatsapp-inbox.ts';

const match=(actual,expected)=>{
 if(typeof actual!=='string'||!expected)return false;
 const a=Buffer.from(actual),b=Buffer.from(expected);
 return a.length===b.length&&timingSafeEqual(a,b);
};
export const callbackPaths=['/api/webhooks/whatsapp','/whatsapp/webhook','/api/v1/webhooks/whatsapp','/webhook'];

export function createPbosCallback({scope,query},env=process.env){
 const router=express.Router();
 const secret=resolveWhatsappAppSecret(env);
 const token=env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim();
 const phone=env.WHATSAPP_PHONE_NUMBER_ID?.trim();
 const waba=(env.WHATSAPP_WABA_ID||env.WHATSAPP_BUSINESS_ACCOUNT_ID)?.trim();
 const restaurantId=Number(env.PBOS_WHATSAPP_RESTAURANT_ID);
 const tenant=[scope.organizationId,scope.outletId];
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
