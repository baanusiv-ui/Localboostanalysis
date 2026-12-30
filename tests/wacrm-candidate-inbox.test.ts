import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import express from 'express';
import {canonicalMetaContact} from '../src/lib/wacrm-contact-identity.ts';
import {projectCandidateInbox} from '../src/services/candidate-whatsapp-inbox-read.ts';
import {extractPbosWhatsappEvents} from '../src/services/pbos-whatsapp-inbox.ts';
import {createPbosInboxReadRouter} from '../src/services/candidate-whatsapp.mjs';

const binding={organisationId:12,restaurantId:7,phoneNumberId:'111222333',wabaId:'444555666'};
const pack=(messages:any[]=[],statuses:any[]=[])=>({object:'whatsapp_business_account',entry:[{id:binding.wabaId,changes:[{field:'messages',value:{metadata:{phone_number_id:binding.phoneNumberId},messages,statuses}}]}]});
const msg=(id:string,from='919876543210',body='Hello')=>({id:'wamid.'+id,from,timestamp:'1800000000',type:'text',text:{body}});
const rows=(envelope:any)=>extractPbosWhatsappEvents(binding,envelope).map(body=>({event_id:body.id,body,received_at:'2026-12-28T01:00:00Z'}));
test('Duplicate provider message identity must carry the exact same signed message',()=>{
 const original=msg('dup');
 // A regrouped repeat stays one event; changed text or recipient is ambiguous.
 const repeated=pack([original,{...original,text:{...original.text}}]);
 assert.equal(extractPbosWhatsappEvents(binding,repeated).length,1);
 for(const conflict of [{...original,from:'919812345678'},{...original,text:{body:'Different'}},{...original,timestamp:'1800000001'}]){
  assert.throws(()=>extractPbosWhatsappEvents(binding,pack([original,conflict])),/Conflicting PBOS provider message identity/);
 }
});
test('Exact WACRM-adapted Meta identity never fuzzy-merges national numbers or mismatched identifiers',()=>{
 assert.equal(canonicalMetaContact('919876543210','+919876543210'),'919876543210');
 for(const [a,b] of [['919876543210','9190876543210'],['0123456789','0123456789'],['abc919876543210','919876543210'],['1234567','1234567']])assert.equal(canonicalMetaContact(a,b),null);
});
test('Scoped inbox sample groups only verified exact inbound identities, excludes probes and never discloses full number or claims consent',()=>{
 const inbound=rows(pack([msg('one'),msg('two'),msg('other','919812345678'),msg('probe_1'),msg('bad','abc919876543210')],[{id:'wamid.status',recipient_id:'919876543210',status:'read'}]));
 const foreign={...inbound[0],body:{...inbound[0].body,binding:{...binding,restaurantId:99}}};
 const result=projectCandidateInbox(binding,[...inbound,foreign]);
 assert.equal(result.conversations.length,2);
 assert.deepEqual(result.conversations.map(c=>c.sampleMessages).sort(),[1,2]);
 assert.equal(result.statusEvents,1);
 assert.equal(result.excluded,3);
 assert.equal(result.sendEnabled,false);assert.equal(result.consentVerified,false);
 assert.doesNotMatch(JSON.stringify(result),/919876543210|919812345678|wamid\.status/);
});
test('Candidate-only inbound preview handles safe text and attachments without emitting media IDs or location coordinates',()=>{
 const messages=[
  {...msg('a'),type:'location',location:{latitude:12.3,longitude:45.6,address:'private address'}},
  {...msg('b'),type:'image',image:{id:'private-media-id',caption:'Photo'}},
  {...msg('c'),type:'interactive',interactive:{list_reply:{title:'Menu',id:'private-selection-id'}}},
 ];
 const sample=projectCandidateInbox(binding,rows(pack(messages)));
 const found=sample.conversations[0].messages;
 assert.deepEqual(found.map(m=>[m.type,m.preview]),[['location','Attachment or event received'],['image','Photo'],['interactive','Menu']]);
 assert.doesNotMatch(JSON.stringify(sample),/private address|private-media-id|private-selection-id|12\.3|45\.6/);
});
test('Signed incoming opt-out, receipt request and complaint require human review; ordinary enquiries get unsent bilingual drafts',()=>{
 const sample=projectCandidateInbox(binding,rows(pack([
  msg('stop',undefined,'Please stop messaging me'),msg('bill',undefined,'Need my bill'),msg('complaint',undefined,'Wrong order'),msg('menu',undefined,'What is on the menu?')
 ])));
 const reviews=sample.conversations[0].messages.map(m=>m.review);
 assert.deepEqual(reviews.map(r=>r.state),['consent_review','human_review','human_review','draft_only']);
 assert.ok(reviews.every(r=>r.requiresHuman));
 assert.equal(sample.sendEnabled,false);assert.equal(sample.consentVerified,false);
 assert.equal(reviews[0].intent,'opt_out');
 assert.equal(reviews[1].intent,'order');
 assert.equal(reviews[2].intent,'complaint');
});
test('Long signed messages cannot yield a draft from an incomplete preview; late opt-out is flagged',()=>{
 const sample=projectCandidateInbox(binding,rows(pack([
  msg('long',undefined,'Menu '+ 'a'.repeat(550)),
  msg('late-stop',undefined,'Menu '+ 'a'.repeat(550)+' unsubscribe')
 ])));
 assert.deepEqual(sample.conversations[0].messages.map(m=>m.review.state),['human_review','consent_review']);
 assert.ok(sample.conversations[0].messages.every(m=>m.preview.length<=500));
});
test('Candidate inbox read gate, exact scope and AAL2; never writes or sends',async()=>{
 const env={PBOS_WHATSAPP_INBOX_ENABLED:'1',PBOS_WHATSAPP_INBOX_READ_ENABLED:'1',WHATSAPP_WEBHOOK_VERIFY_TOKEN:randomBytes(16).toString('hex'),
  WHATSAPP_META_APP_SECRET:randomBytes(32).toString('hex'),WHATSAPP_PHONE_NUMBER_ID:binding.phoneNumberId,WHATSAPP_WABA_ID:binding.wabaId,PBOS_WHATSAPP_RESTAURANT_ID:String(binding.restaurantId)};
 const scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
 let role='OWNER',aal='aal1',outletId=scope.outletId,sqlReads=0;
 const runtime={scope,authorize:async()=>({ok:true,...scope,outletId,role,aal}),query:async(sql:string,args:unknown[])=>{
  sqlReads++;assert.match(sql,/^select/i);if(sql.includes('whatsapp_binding'))return {rows:[{organisationId:binding.organisationId}]};
  assert.match(sql,/from pbos\.whatsapp_inbox/);assert.deepEqual(args,[scope.organizationId,scope.outletId,'12','7',binding.phoneNumberId,binding.wabaId,100]);
  return {rows:rows(pack([msg('test')]))};
 }};
 const app=express();app.use('/inbox',createPbosInboxReadRouter(runtime,env));app.use('/disabled',createPbosInboxReadRouter(runtime,{...env,PBOS_WHATSAPP_INBOX_READ_ENABLED:'0'}));
 const server=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));const address=server.address();assert.ok(address&&typeof address!=='string');const url='http://127.0.0.1:'+address.port;
 try{
  assert.equal((await fetch(url+'/inbox')).status,403);aal='aal2';role='MANAGER';assert.equal((await fetch(url+'/inbox')).status,403);role='OWNER';
  outletId='foreign';assert.equal((await fetch(url+'/inbox')).status,403);outletId=scope.outletId;
  assert.equal((await fetch(url+'/inbox?outlet=foreign')).status,400);
  assert.equal((await fetch(url+'/inbox',{method:'POST'})).status,405);
  assert.deepEqual(await(await fetch(url+'/disabled')).json(),{ok:true,state:'disabled',sendEnabled:false});
  assert.equal(sqlReads,0);
  const response=await fetch(url+'/inbox');assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const data=await response.json();assert.equal(data.state,'sample_available');assert.equal(data.conversations[0].sampleMessages,1);
  assert.equal(data.sendEnabled,false);assert.equal(sqlReads,2);
 }finally{server.close();}
});

test('Owner review requires exact evidence, explicit gate, and AAL2; replay is immutable and no send or consent is changed',async()=>{
 const env={PBOS_WHATSAPP_INBOX_ENABLED:'1',PBOS_WHATSAPP_INBOX_READ_ENABLED:'1',PBOS_WHATSAPP_REVIEW_ENABLED:'1',
  WHATSAPP_WEBHOOK_VERIFY_TOKEN:randomBytes(16).toString('hex'),WHATSAPP_META_APP_SECRET:randomBytes(32).toString('hex'),
  WHATSAPP_PHONE_NUMBER_ID:binding.phoneNumberId,WHATSAPP_WABA_ID:binding.wabaId,PBOS_WHATSAPP_RESTAURANT_ID:String(binding.restaurantId)};
 const scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
 const actor='00000000-0000-4000-8000-000000000001',data=rows(pack([msg('review',undefined,'Do not contact me')]));
 const message=projectCandidateInbox(binding,data).conversations[0].messages[0];
 const request={eventId:message.eventId,evidenceDigest:message.evidenceDigest,decision:'opt_out_reviewed'};
 const date='2026-12-28T01:01:00Z';
 let role='OWNER',aal='aal1',userId=actor,saved:any[]|null=null,attempts=0;
 const runtime={scope,authorize:async()=>({ok:true,...scope,role,aal,userId}),query:async(sql:string,args:unknown[])=>{
  if(sql.includes('whatsapp_binding'))return {rows:[{organisationId:binding.organisationId}]};
  if(sql.startsWith('insert')){
   assert.match(sql,/insert into pbos\.whatsapp_inbox_review/);assert.deepEqual(args,[scope.organizationId,scope.outletId,request.eventId,request.evidenceDigest,request.decision,userId]);
   attempts++;if(saved)return {rows:[]};saved=args;return {rows:[{recorded_at:date}]};
  }
  assert.match(sql,/^select/);
  if(sql.includes('whatsapp_inbox_review')){
   if(sql.includes('actor='))return {rows:JSON.stringify(saved)===JSON.stringify(args)?[{recorded_at:date}]:[]};
   return {rows:saved?[{event_id:request.eventId,evidence_digest:request.evidenceDigest,decision:request.decision,recorded_at:date}]:[]};
  }
  return {rows:data};
 }};
 const app=express();app.use('/inbox',createPbosInboxReadRouter(runtime,env));app.use('/off',createPbosInboxReadRouter(runtime,{...env,PBOS_WHATSAPP_REVIEW_ENABLED:'0'}));
 const server=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));const addr=server.address();assert.ok(addr&&typeof addr!=='string');
 const base='http://127.0.0.1:'+addr.port;
 const post=(body:any,path='/inbox/review')=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 try{
  assert.equal((await post(request)).status,403);aal='aal2';role='MANAGER';assert.equal((await post(request)).status,403);role='OWNER';
  assert.equal((await post(request,'/off/review')).status,403);
  assert.equal((await post({...request,customerPhone:'not allowed'})).status,400);
  assert.equal((await post({...request,evidenceDigest:'1'.repeat(64)})).status,409);
  assert.equal((await post({...request,decision:'draft_reviewed'})).status,409);assert.equal(attempts,0);
  const first=await post(request);assert.equal(first.status,201);assert.deepEqual(await first.json(),{ok:true,state:'recorded',sendEnabled:false,consentVerified:false,recordedAt:'2026-12-28T01:01:00.000Z'});
  const replay=await post(request);assert.equal(replay.status,200);
  userId='00000000-0000-4000-8000-000000000002';assert.equal((await post(request)).status,409);
  const read=await(await fetch(base+'/inbox')).json();assert.equal(read.reviewEnabled,true);
  assert.deepEqual(read.conversations[0].messages[0].audit,{state:'recorded',recordedAt:'2026-12-28T01:01:00.000Z'});
  assert.equal(read.sendEnabled,false);assert.equal(read.consentVerified,false);
  assert.doesNotMatch(JSON.stringify(read),/00000000-0000-4000-8000/);
 }finally{server.close();}
});

test('shared reply rechecks the signed event, preferences and unique owner claim before one direct Meta request',async()=>{
 const env={PBOS_WHATSAPP_INBOX_ENABLED:'1',PBOS_WHATSAPP_INBOX_READ_ENABLED:'1',PBOS_WHATSAPP_REVIEW_ENABLED:'1',
  PBOS_WHATSAPP_REPLY_ENABLED:'1',PBOS_WHATSAPP_SOURCE:'shared',PBOS_WHATSAPP_RELAY_KEY_HEX:randomBytes(32).toString('hex'),
  PBOS_WHATSAPP_ACCESS_TOKEN:randomBytes(32).toString('hex'),WHATSAPP_META_APP_SECRET:randomBytes(32).toString('hex'),
  WHATSAPP_PHONE_NUMBER_ID:binding.phoneNumberId,WHATSAPP_WABA_ID:binding.wabaId,PBOS_WHATSAPP_RESTAURANT_ID:String(binding.restaurantId)};
 const scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
 const userId='00000000-0000-4000-8000-000000000001';
 const raw={...msg('reply'),timestamp:String(Math.floor(Date.now()/1000)-30)};
 const data=rows(pack([raw])).map(r=>({...r,body:{...r.body,ownership:'pbos_customer_v1'}}));
 const m=projectCandidateInbox(binding,data).conversations[0].messages[0];
 const input={eventId:m.eventId,evidenceDigest:m.evidenceDigest,text:'Thank you'};
 const preference={...binding,recipient:raw.from,source:'verified_existing_preference',purpose:'customer_reply',
  evidenceId:'c'.repeat(64),version:1,state:'granted',observedAt:Date.now()-1000,expiresAt:null};
 let role='MANAGER',claimed=false,outcome='',timeout=false;
 const preferences:typeof preference[]=[];
 const runtime={scope,authorize:async()=>({ok:true,...scope,role,aal:'aal1',singleFactorVerified:true,userId}),
  query:async(sql:string,args:unknown[])=>{
   assert.deepEqual(args.slice(0,2),Object.values(scope));
   if(sql.includes('whatsapp_binding'))return {rows:[{organisationId:binding.organisationId}]};
   if(sql.startsWith('insert')){
    assert.match(sql,/on conflict do nothing/);
    assert.equal(args[3],userId);
    if(claimed)return {rows:[]};
    claimed=true;return {rows:[{}]};
   }
   if(sql.startsWith('update')){outcome=String(args[3]);return {rows:[{}]};}
   if(sql.includes('whatsapp_reply_preferences'))return {rows:[{event_id:m.eventId,preferences}]};
   if(sql.includes('whatsapp_dispatch'))return {rows:[]};
   if(sql.includes('whatsapp_inbox_review'))return {rows:[{event_id:m.eventId,actor:userId,decision:'draft_reviewed',evidence_digest:m.evidenceDigest,recorded_at:new Date()}]};
   return {rows:data};
  }};
 const calls:any[]=[];
 const transport:typeof fetch=async(url,options)=>{
  calls.push({url,options});
  if(timeout)throw Error();
  return Response.json({messages:[{id:'wamid.accepted'}]});
 };
 const app=express();app.use('/inbox',createPbosInboxReadRouter(runtime,env,transport));
 const server=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));
 const addr=server.address();assert.ok(addr&&typeof addr!=='string');
 const url='http://127.0.0.1:'+addr.port+'/inbox';
 const post=(body:unknown=input)=>fetch(url+'/reply',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 try{
  assert.equal((await post()).status,403);role='OWNER';
  env.PBOS_WHATSAPP_REPLY_ENABLED='0';assert.equal((await post()).status,403);env.PBOS_WHATSAPP_REPLY_ENABLED='1';
  assert.equal((await post({...input,to:raw.from})).status,400);
  assert.equal((await post({...input,text:' '})).status,400);
  assert.equal((await post()).status,409);
  preferences.push({...preference,state:'revoked'});assert.equal((await post()).status,409);
  preferences[0]=preference;
  assert.equal((await post({...input,evidenceDigest:'0'.repeat(64)})).status,409);
  const item=data[0].body.payload.entry[0].changes[0].value.messages[0];
  item.timestamp='1000000000';assert.equal((await post()).status,409);
  item.timestamp=String(Math.floor(Date.now()/1000)-10);
  assert.equal(calls.length,0);
  const sample=await (await fetch(url)).json();
  assert.equal(sample.conversations[0].messages[0].replyState,'available');
  assert.ok(!JSON.stringify(sample).includes(userId));
  assert.deepEqual((await Promise.all([post(),post()])).map(r=>r.status).sort(),[200,409]);
  assert.equal(calls.length,1);assert.equal(outcome,'accepted');
  assert.equal(calls[0].url,'https://graph.facebook.com/v27.0/'+binding.phoneNumberId+'/messages');
  const sent=JSON.parse(calls[0].options.body);
  assert.equal(sent.to,raw.from);assert.equal(sent.context.message_id,raw.id);assert.equal(sent.text.body,input.text);
  claimed=false;timeout=true;
  assert.equal((await post()).status,502);assert.equal(outcome,'unknown');
  assert.equal((await post()).status,409);assert.equal(calls.length,2);
 }finally{server.close();}
});
