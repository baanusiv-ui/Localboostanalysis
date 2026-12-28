import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {createCandidateFacilitiesRouter,validateFacilityEvent} from '../src/services/candidate-facilities-router.mjs';
const scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
const event={eventId:'10000000-0000-4000-8000-000000000001',kind:'equipment',category:'Energy reading',title:'Meter',zone:'Kitchen',status:'PASS',dueDate:null,notes:'Manual measurement',kwh:0};
const actor='10000000-0000-4000-8000-000000000002';
test('validated manual facility events preserve measured zero and reject invalid or cross-kind data',()=>{
 assert.equal(validateFacilityEvent(event).body.kwh,0);
 assert.equal(validateFacilityEvent({...event,notes:'First line\nSecond line'}).body.notes,'First line Second line');
 for(const invalid of [{...event,kwh:-1},{...event,kwh:null},{...event,dueDate:'2026-02-30'},{...event,kind:'housekeeping'},{...event,organizationId:'other'},{...event,status:'UNKNOWN'},{...event,title:''}])assert.throws(()=>validateFacilityEvent(invalid));
});
test('owner MFA and fixed scope, append-only idempotent submission, restricted reads',async()=>{
 let role='OWNER',aal='aal2',outlet=scope.outletId,stored:unknown[]|null=null,calls=0;
 const app=express();
 app.use('/facilities',createCandidateFacilitiesRouter({scope,authorize:async(req:typeof scope&{authorization?:string})=>req.authorization==='Bearer fixture'?{ok:true,role,aal,...scope,outletId:outlet,userId:actor}:{ok:false,status:403},query:async(sql:string,args:unknown[])=>{
  calls++;assert.deepEqual(args.slice(0,2),[scope.organizationId,scope.outletId]);
  if(sql.startsWith('insert')){if(stored)return {rows:[]};stored=args;return {rows:[{event_id:event.eventId}]};}
  if(sql.startsWith('select event_id from'))return {rows:JSON.stringify(stored)===JSON.stringify(args)?[{event_id:event.eventId}]:[]};
  assert.match(sql,/limit 100/);return {rows:[]};
 }}));
 const server=await new Promise<import('node:http').Server>(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
 const addr=server.address();assert.ok(addr&&typeof addr!=='string');const url='http://127.0.0.1:'+addr.port+'/facilities';
 const read=(token=true)=>fetch(url+'?kind=equipment',{headers:token?{authorization:'Bearer fixture'}:{}});
 const post=(data:unknown)=>fetch(url,{method:'POST',headers:{authorization:'Bearer fixture','content-type':'application/json'},body:JSON.stringify(data)});
 try{
  assert.equal((await read(false)).status,403);role='VIEWER';assert.equal((await post(event)).status,403);role='OWNER';aal='aal1';assert.equal((await read()).status,403);aal='aal2';outlet='other';assert.equal((await read()).status,403);outlet=scope.outletId;
  assert.equal((await post({...event,kwh:-1})).status,400);assert.equal(calls,0);
  assert.deepEqual(await(await read()).json(),{ok:true,source:'owner_manual',limit:100,rows:[]});
  assert.equal((await post(event)).status,201);assert.equal((await post(event)).status,200);assert.equal((await post({...event,title:'Different'})).status,409);
  assert.equal((await fetch(url,{method:'DELETE',headers:{authorization:'Bearer fixture'}})).status,405);
 }finally{await new Promise(resolve=>server.close(resolve));}
});

import {sealFacilities,verifyFacilities} from '../src/lib/facilityArchive';
test('audited export enforces owner MFA, refuses partial backups and verifies locally',async()=>{
 let aal='aal1',large=false;
 const app=express();
 app.use(createCandidateFacilitiesRouter({scope,authorize:async()=>({...scope,ok:true,role:'OWNER',aal,userId:actor}),query:async(sql:string,args:unknown[])=>{
  assert.deepEqual(args.slice(0,2),Object.values(scope));
  if(sql.startsWith('select section'))return {rows:[{section:'Search Intelligence',requests:4,latest:new Date(),actor}]};
  assert.match(sql,/insert into pbos.section_access/);assert.equal(args[2],actor);
  return {rows:large?Array(1001).fill(null):[{...validateFacilityEvent(event),recordedAt:new Date(),actor}]};
 }}));
 const server=app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 const addr=server.address();assert.ok(addr&&typeof addr!=='string');
 const url='http://127.0.0.1:'+addr.port;
 try{
  for(const path of ['/backup','/access-history'])assert.equal((await fetch(url+path)).status,403);
  aal='aal2';
  assert.equal((await fetch(url+'/backup?outlet=other')).status,400);
  const history=await (await fetch(url+'/access-history')).json();
  assert.equal(history.rows[0].actor,undefined);
  const data=await (await fetch(url+'/backup')).json();
  assert.equal(data.records[0].actor,undefined);
  assert.equal(data.records[0].body.kwh,0);
  const pass=crypto.randomUUID();
  const archive=await sealFacilities(data,pass);
  assert.equal(archive.includes('Kitchen'),false);
  assert.equal((await verifyFacilities(archive,pass)).count,1);
  await assert.rejects(verifyFacilities(archive,crypto.randomUUID()));
  await assert.rejects(sealFacilities({...data,outletId:'foreign'},pass));
  large=true;assert.equal((await fetch(url+'/backup')).status,413);
 }finally{server.close();}
});

test('disposable archive replay validates every row and refuses duplicate keys',async()=>{
 const pass=crypto.randomUUID(),createdAt=new Date().toISOString();
 const row={...validateFacilityEvent(event),recordedAt:createdAt};
 const archive=(records:unknown[])=>sealFacilities({ok:true,...scope,createdAt,records},pass);
 const result=await verifyFacilities(await archive([row]),pass);
 assert.match(result.checksum,/^[a-f0-9]{64}$/);
 await assert.rejects(verifyFacilities(await archive([row,row]),pass));
 await assert.rejects(verifyFacilities(await archive([{...row,body:{...row.body,extra:true}}]),pass));
});

import {correctionId} from '../src/services/facility-validation.mjs';
test('facility corrections have one scoped successor and preserve idempotent retries',async()=>{
 const app=express();
 let stored='';
 app.use(createCandidateFacilitiesRouter({scope,authorize:async()=>({...scope,ok:true,role:'OWNER',aal:'aal2',userId:actor}),query:async(sql:string,args:unknown[])=>{
  assert.deepEqual(args.slice(0,2),Object.values(scope));
  if(sql.startsWith('insert')){
   assert.match(sql,/kind=\$5 and event_id=\$7/);
   if(stored||args[6]!==event.eventId)return {rows:[]};
   stored=String(args[5]);return {rows:[{}]};
  }
  return {rows:args[5]===stored?[{}]:[]};
 }}));
 const server=await new Promise<import('node:http').Server>(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
 try{
  const addr=server.address();assert.ok(addr&&typeof addr!=='string');
  const post=(body:unknown)=>fetch('http://127.0.0.1:'+addr.port,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const revision={...event,eventId:await correctionId(event.eventId),corrects:event.eventId,kwh:5};
  assert.equal((await post({...revision,eventId:actor})).status,400);
  assert.equal((await post({...revision,corrects:actor,eventId:await correctionId(actor)})).status,409);
  assert.equal((await post(revision)).status,201);
  assert.equal((await post(revision)).status,200);
  assert.equal((await post({...revision,kwh:10})).status,409);
 }finally{server.close();}
});
