import {PAANAGAM_WHATSAPP_CONFIG} from '../src/config/metaWhatsappConfig.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {randomBytes,createHmac} from 'node:crypto';
import {callbackPaths,createPbosCallback} from '../src/services/candidate-whatsapp.mjs';

test('direct callbacks require dedicated secret and verified binding before a durable acknowledgement',async()=>{
 const secret=randomBytes(32).toString('hex'),token=randomBytes(16).toString('hex');
 const env={PBOS_WHATSAPP_INBOX_ENABLED:'1',WHATSAPP_WEBHOOK_VERIFY_TOKEN:token,WHATSAPP_META_APP_SECRET:secret,
  WHATSAPP_PHONE_NUMBER_ID:'111222333',WHATSAPP_WABA_ID:'444555666',PBOS_WHATSAPP_RESTAURANT_ID:'7'};
 const scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
 let bound=false,offline=false;
 const saved=new Set<string>();
 const runtime={scope,query:async(sql:string,args:unknown[])=>{
  assert.deepEqual(args.slice(0,2),Object.values(scope));
  if(sql.startsWith('select'))return {rows:bound?[{organisationId:12}]:[]};
  if(offline)throw Error();
  assert.match(sql,/on conflict do nothing/);
  for(const item of JSON.parse(String(args[2])))saved.add(item.id);
  return {rows:[]};
 }};
 const app=express();
 app.use('/shared',createPbosCallback(runtime,{...env,META_APP_SECRET:secret}));
 app.use(callbackPaths,createPbosCallback(runtime,env));
 const server=app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 const addr=server.address();assert.ok(addr&&typeof addr!=='string');
 const base='http://127.0.0.1:'+addr.port;
 const challenge='?hub.mode=subscribe&hub.verify_token='+token+'&hub.challenge=123';
 const entry={id:env.WHATSAPP_WABA_ID,changes:[{field:'messages',value:{metadata:{phone_number_id:env.WHATSAPP_PHONE_NUMBER_ID},messages:[{id:'wamid.fixture'}]}}]};
 const post=(entries=[entry],key=secret)=>{
  const body=JSON.stringify({object:'whatsapp_business_account',entry:entries});
  return fetch(base+'/webhook',{method:'POST',body,headers:{'content-type':'application/json','x-hub-signature-256':'sha256='+createHmac('sha256',key).update(body).digest('hex')}});
 };
 try{
  assert.equal((await fetch(base+'/shared'+challenge)).status,503);
  assert.equal((await post()).status,503);
  bound=true;
  for(const path of callbackPaths)assert.equal(await (await fetch(base+path+challenge)).text(),'123');
  assert.equal((await post([entry],'bad')).status,401);
  assert.equal((await post([entry,{...entry,id:'other'}])).status,403);
  offline=true;assert.equal((await post()).status,503);assert.equal(saved.size,0);
  offline=false;assert.equal((await post()).status,200);assert.equal((await post()).status,200);
  assert.equal(saved.size,1);
 }finally{server.close();}
});

test('readiness uses actual receiver predicate and owner-only exact binding, never inbox or delivery claim',async()=>{
 const {whatsappConfigurationState,createWhatsappReadinessRouter}=await import('../src/services/candidate-whatsapp.mjs');
 const secret=randomBytes(32).toString('hex'), token=randomBytes(16).toString('hex');
 const env={PBOS_WHATSAPP_INBOX_ENABLED:'1',WHATSAPP_WEBHOOK_VERIFY_TOKEN:token,WHATSAPP_META_APP_SECRET:secret,
  WHATSAPP_PHONE_NUMBER_ID:'111222333',WHATSAPP_WABA_ID:'444555666',PBOS_WHATSAPP_RESTAURANT_ID:'7'};
 const scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
 let aal='aal1',role='OWNER',outletId=scope.outletId,reads=0,rows:unknown[]=[];
 const runtime={scope,authorize:async()=>({ok:true,...scope,outletId,role,aal}),query:async(sql:string,args:unknown[])=>{
  reads++;assert.match(sql,/^select .*from pbos.whatsapp_binding/s);assert.doesNotMatch(sql,/whatsapp_inbox/);
  assert.deepEqual(args,[scope.organizationId,scope.outletId,7,env.WHATSAPP_PHONE_NUMBER_ID,env.WHATSAPP_WABA_ID]);return {rows};
 }};
 assert.equal(whatsappConfigurationState(runtime,true,true,env),'configured');
 assert.equal(whatsappConfigurationState(runtime,true,false,env),'unavailable');
 assert.equal(whatsappConfigurationState(runtime,false,true,env),'unavailable');
 assert.equal(whatsappConfigurationState(runtime,true,true,{PBOS_WHATSAPP_INBOX_ENABLED:'1',PBOS_WHATSAPP_APP_SECRET:secret,PBOS_WHATSAPP_VERIFY_TOKEN:token}),'unavailable');
 assert.equal(whatsappConfigurationState(runtime,true,true,{...env,META_APP_SECRET:secret}),'unavailable');
 assert.equal(whatsappConfigurationState(runtime,true,true,{...env,PBOS_WHATSAPP_INBOX_ENABLED:'0'}),'disabled');assert.equal(reads,0);
 const app=express();app.use('/probe',createWhatsappReadinessRouter(runtime,env));app.use('/disabled',createWhatsappReadinessRouter(runtime,{...env,PBOS_WHATSAPP_INBOX_ENABLED:'0'}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const address=server.address();assert.ok(address&&typeof address!=='string');
 const url='http://127.0.0.1:'+address.port;
 try{
  assert.equal((await fetch(url+'/probe')).status,403);aal='aal2';
  role='MANAGER';assert.equal((await fetch(url+'/probe')).status,403);role='OWNER';
  outletId='foreign';assert.equal((await fetch(url+'/probe')).status,403);outletId=scope.outletId;
  assert.equal((await fetch(url+'/probe?outlet=foreign')).status,400);assert.equal((await fetch(url+'/probe',{method:'POST'})).status,405);
  assert.deepEqual(await(await fetch(url+'/disabled')).json(),{ok:true,state:'disabled',deliveryVerified:false});assert.equal(reads,0);
  assert.deepEqual(await(await fetch(url+'/probe')).json(),{ok:true,state:'binding_unavailable',deliveryVerified:false});
  rows=[{organisationId:3,private:'do-not-return'}];
  const ok=await fetch(url+'/probe');assert.equal(ok.headers.get('cache-control'),'no-store');
  assert.deepEqual(await ok.json(),{ok:true,state:'binding_verified',deliveryVerified:false});assert.equal(reads,2);
 }finally{server.close();}
});

test('shared WACRM ingress requires independent ownership and Meta signatures before scoped ingestion',async()=>{
 const key=randomBytes(32),secret=randomBytes(32).toString('hex'),now=Math.floor(Date.now()/1000);
 const env={PBOS_WHATSAPP_INBOX_ENABLED:'1',PBOS_WHATSAPP_SOURCE:'shared',PBOS_WHATSAPP_RELAY_KEY_HEX:key.toString('hex'),
  WHATSAPP_META_APP_SECRET:secret,WHATSAPP_PHONE_NUMBER_ID:'111222333',WHATSAPP_WABA_ID:'444555666',PBOS_WHATSAPP_RESTAURANT_ID:'7'};
 const scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
 const saved=new Set<string>();let bound=true,online=true;
 const runtime={scope,query:async(sql:string,args:unknown[])=>{
  if(sql.startsWith('select'))return {rows:bound?[{organisationId:12}]:[]};
  if(!online)throw Error();
  assert.match(sql,/on conflict do nothing/);
  for(const event of JSON.parse(String(args[2]))){
   if(event.ownership==='pbos_preference_v1'){
    assert.equal(event.payload,undefined);saved.add(event.preference);
   }else saved.add(event.providerMessageId);
  }
  return {rows:[]};
 }};
 const app=express();app.use('/relay',createPbosCallback(runtime,env));
 app.use('/unsafe',createPbosCallback(runtime,{...env,WHATSAPP_PHONE_NUMBER_ID:PAANAGAM_WHATSAPP_CONFIG.phoneNumberId,
  PBOS_WHATSAPP_SOURCE:'direct',WHATSAPP_WEBHOOK_VERIFY_TOKEN:'fixture'}));
 app.use('/missing',createPbosCallback(runtime,{...env,PBOS_WHATSAPP_RELAY_KEY_HEX:''}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 const addr=server.address();assert.ok(addr&&typeof addr!=='string');
 const base='http://127.0.0.1:'+addr.port;
 const message={id:'wamid.test',from:'919999999999',type:'text',text:{body:'What is on the menu?'}};
 const row={id:message.id,organisationId:12,restaurantId:7,complete:true,campaignInbound:'excluded',matches:[]};
 async function post(rows:unknown[],messages:unknown[]=[message],time=now,signingKey=key,appSecret=secret){
  const value={metadata:{phone_number_id:env.WHATSAPP_PHONE_NUMBER_ID},messages,statuses:[{id:'wamid.pos',status:'read'}]};
  const body=JSON.stringify({object:'whatsapp_business_account',entry:[{id:env.WHATSAPP_WABA_ID,changes:[{field:'messages',value}]}]});
  const proof=Buffer.from(JSON.stringify(rows)).toString('base64url');
  const mac=createHmac('sha256',signingKey).update('pbos-wa-v1.'+time+'.'+proof+'.'+body).digest('hex');
  const meta='sha256='+createHmac('sha256',appSecret).update(body).digest('hex');
  return (await fetch(base+'/relay',{method:'POST',body,headers:{'content-type':'application/json','x-hub-signature-256':meta,
   'x-pbos-timestamp':String(time),'x-pbos-signature':mac,'x-pbos-ownership':proof}})).status;
 }
 try{
  assert.equal((await fetch(base+'/unsafe')).status,503);
  assert.equal((await fetch(base+'/missing')).status,503);
  assert.equal((await fetch(base+'/relay')).status,405);
  assert.equal(await post([row],undefined,now-301),401);
  assert.equal(await post([row],undefined,now,randomBytes(32)),401);
  assert.equal(await post([row],undefined,now,key,'bad'),401);
  for(const bad of [[],[row,row],[{...row,complete:false}],[{...row,campaignInbound:'unknown'}],[{...row,restaurantId:1}],[{...row,id:'foreign'}]])
   assert.equal(await post(bad),403);
  assert.equal(await post([row],[message,{...message,from:'919999999998'}]),403);
  const reply={...message,context:{id:'wamid.receipt'}};
  assert.equal(await post([row],[reply]),403);
  assert.equal(await post([{...row,campaignInbound:'claimed'}]),200);
  bound=false;assert.equal(await post([row]),503);bound=true;
  online=false;assert.equal(await post([row]),503);online=true;
  assert.equal(saved.size,0);
  const batch=[message,{...message,id:'wamid.campaign'}];
  const proof=[row,{...row,id:'wamid.campaign',campaignInbound:'claimed'}];
  assert.equal(await post(proof,batch),200);assert.equal(await post(proof,batch),200);
  assert.deepEqual([...saved],[message.id]);
  const match={organisationId:12,restaurantId:7,phoneNumberId:env.WHATSAPP_PHONE_NUMBER_ID,wabaId:env.WHATSAPP_WABA_ID,
   recipient:message.from,messageId:reply.context.id,owner:'pos_receipt'};
  assert.equal(await post([{...row,id:'wamid.reply',matches:[match]}],[{...reply,id:'wamid.reply'}]),200);
  assert.ok(saved.has('wamid.reply'));
  const grant={...message,timestamp:String(now),text:{body:'PBOS REPLY YES'}};
  assert.equal(await post([{...row,preference:'granted'}],[message]),403);
  assert.equal(await post([{...row,preference:'granted'}],[{...grant,context:reply.context}]),403);
  assert.equal(await post([{...row,preference:'granted'}],[grant]),200);
  assert.equal(await post([{...row,preference:'revoked'}],[{...grant,context:reply.context,text:{body:'STOP'}}]),200);
  assert.ok(saved.has('granted')&&saved.has('revoked'));
 }finally{server.close();}
});
