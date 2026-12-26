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
