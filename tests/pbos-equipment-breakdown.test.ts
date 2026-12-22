import assert from 'node:assert/strict';
import {test} from 'node:test';
import express from 'express';
import {createCandidateFacilitiesRouter,validateFacilityEvent} from '../src/services/candidate-facilities-router.mjs';

const scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
const actor='10000000-0000-4000-8000-000000000002';
const event={eventId:'10000000-0000-4000-8000-000000000003',kind:'equipment',category:'Breakdown',title:'Milk boiler',zone:'Kitchen',status:'OPEN',notes:'Observed failure',dueDate:null,kwh:null};
const breakdown={downtimeMinutes:45,severity:'HIGH',cause:'Heater stopped',correctiveAction:'Isolated and requested inspection'};
test('structured breakdown validation retains existing observation compatibility',()=>{
 assert.equal(Object.hasOwn(validateFacilityEvent(event).body,'breakdown'),false);
 assert.deepEqual(validateFacilityEvent({...event,breakdown}).body.breakdown,breakdown);
 assert.equal(validateFacilityEvent({...event,breakdown:{...breakdown,downtimeMinutes:0}}).body.breakdown?.downtimeMinutes,0);
 for(const b of [null,{}, {...breakdown,downtimeMinutes:-1},{...breakdown,downtimeMinutes:0.1},{...breakdown,downtimeMinutes:10081},{...breakdown,severity:'UNKNOWN'},{...breakdown,cause:''},{...breakdown,correctiveAction:'x'.repeat(241)},{...breakdown,secret:'unexpected'}]){
  assert.throws(()=>validateFacilityEvent({...event,breakdown:b}));
 }
 assert.throws(()=>validateFacilityEvent({...event,category:'Inspection',breakdown}));
 assert.throws(()=>validateFacilityEvent({...event,kind:'housekeeping',category:'Cleaning task',breakdown}));
});
test('active facility router accepts structured downtime, preserves exact retry and rejects conflicting records',async()=>{
 let saved:unknown[]|undefined;let aal='aal2';
 const app=express();
 app.use('/facilities',createCandidateFacilitiesRouter({scope,authorize:async()=>({ok:true,...scope,role:'OWNER',aal,userId:actor}),query:async(sql:string,args:unknown[])=>{
  assert.deepEqual(args.slice(0,2),[scope.organizationId,scope.outletId]);
  if(sql.startsWith('insert')){if(saved)return {rows:[]};saved=args;return {rows:[{event_id:event.eventId}]};}
  if(sql.startsWith('select event_id from'))return {rows:JSON.stringify(saved)===JSON.stringify(args)?[{event_id:event.eventId}]:[]};
  return {rows:[{eventId:event.eventId,kind:'equipment',body:JSON.parse(String(saved?.[5])),recordedAt:'2026-12-21T00:00:00Z'}]};
 }}));
 const server=await new Promise<import('node:http').Server>(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
 const addr=server.address();assert.ok(addr&&typeof addr!=='string');
 const url='http://127.0.0.1:'+addr.port+'/facilities';
 const post=(data:unknown)=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
 try{
  aal='aal1';assert.equal((await post({...event,breakdown})).status,403);aal='aal2';
  assert.equal((await post({...event,breakdown:{...breakdown,downtimeMinutes:10081}})).status,400);
  assert.equal((await post({...event,breakdown})).status,201);
  assert.equal((await post({...event,breakdown})).status,200);
  assert.equal((await post({...event,breakdown:{...breakdown,downtimeMinutes:46}})).status,409);
  const res=await fetch(url+'?kind=equipment');assert.equal(res.status,200);
  assert.deepEqual((await res.json()).rows[0].breakdown,breakdown);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
