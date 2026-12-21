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
