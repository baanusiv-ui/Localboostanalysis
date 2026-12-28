import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {createPbosCandidateExchangeRouter} from '../src/services/pbos-candidate-exchange-router.mjs';
const scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
test('candidate HTTP exchange is read-only, scoped and MFA-gated; no missing-as-zero',async()=>{
 const oldA=process.env.PAANAGAM_SUPABASE_CANDIDATE,oldB=process.env.POS_PBOS_EXCHANGE_REHEARSAL;
 process.env.PAANAGAM_SUPABASE_CANDIDATE='1';process.env.POS_PBOS_EXCHANGE_REHEARSAL='1';
 let role='OWNER',aal='aal2',reads=0,enabled=true,foreign=false;
 const app=express();
 app.use('/exchange',createPbosCandidateExchangeRouter({scope,enabled:()=>enabled,authorize:async (req:typeof scope & {authorization?:string})=>{assert.equal(req.organizationId,scope.organizationId);assert.equal(req.outletId,scope.outletId);return req.authorization==='Bearer test'?{ok:true,...scope,outletId:foreign?'other':scope.outletId,role,aal}:{ok:false,status:403};},query:async(sql:string,args:unknown[])=>{reads++;assert.match(sql,/^select /);assert.deepEqual(args,sql.includes('distinct on')?['paanagam','branch_valayapatty','2026-12-15','2026-12-16']:['paanagam','branch_valayapatty','2026-12-15']);return {rows:[]};}}));
 const server=await new Promise<import("node:http").Server>(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
 const address=server.address();
 assert.ok(address&&typeof address!=='string');
 const base='http://127.0.0.1:'+address.port+'/exchange/daily';
 const get=(q='?day=2026-12-15',token=true,method='GET')=>fetch(base+q,{method,headers:token?{authorization:'Bearer test'}:{}});
 try{
  assert.equal((await get(undefined,false)).status,403);
  role='MANAGER';assert.equal((await get()).status,403);
  role='VIEWER';assert.equal((await get()).status,403);role='OWNER';aal='aal1';assert.equal((await get()).status,403);aal='aal2';
  foreign=true;assert.equal((await get()).status,403);foreign=false;
  assert.equal((await get('?day=2026-02-30')).status,400);
  assert.equal((await get('?day=2026-12-15&outletId=other')).status,400);
  assert.equal((await get(undefined,true,'POST')).status,405);assert.equal(reads,0);
  const r=await get();assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');assert.deepEqual(await r.json(),{ok:true,state:'missing',authoritative:false,snapshot:null,day:'2026-12-15'});assert.equal(reads,1);
  const range=base.replace('/daily','/range');
  const rangeGet=(q='?start=2026-12-15&end=2026-12-16',method='GET')=>fetch(range+q,{method,headers:{authorization:'Bearer test'}});
  aal='aal1';assert.equal((await rangeGet()).status,403);aal='aal2';
  role='MANAGER';assert.equal((await rangeGet()).status,403);role='OWNER';
  for(const q of ['?start=2026-12-15&end=2026-12-16&outletId=foreign','?start=2026-12-15&start=2026-12-16&end=2026-12-16','?start=2026-10-01&end=2026-12-16','?start=2026-02-30&end=2026-12-16'])assert.equal((await rangeGet(q)).status,400);
  assert.equal((await rangeGet(undefined,'POST')).status,405);assert.equal(reads,1);
  const rr=await rangeGet();assert.equal(rr.status,200);assert.equal(rr.headers.get('cache-control'),'no-store');
  assert.deepEqual(await rr.json(),{ok:true,authoritative:false,start:'2026-12-15',end:'2026-12-16',replies:['2026-12-15','2026-12-16'].map(day=>({ok:true,day,state:'missing',authoritative:false,snapshot:null}))});assert.equal(reads,2);
  enabled=false;assert.equal((await get()).status,503);assert.equal((await rangeGet()).status,503);assert.equal(reads,2);
 }finally{await new Promise(resolve=>server.close(resolve));if(oldA===undefined)delete process.env.PAANAGAM_SUPABASE_CANDIDATE;else process.env.PAANAGAM_SUPABASE_CANDIDATE=oldA;if(oldB===undefined)delete process.env.POS_PBOS_EXCHANGE_REHEARSAL;else process.env.POS_PBOS_EXCHANGE_REHEARSAL=oldB;}
});

test('candidate /loyalty endpoint enforces owner AAL2, exact scope, and returns validated summary',async()=>{
 let role='OWNER',aal='aal2',foreign=false,enabled=true,empty=false,wrong=false;
 const selected=new Date(Date.now()+330*60000-86400000).toISOString().slice(0,10);
 const app=express();
 app.use('/exchange',createPbosCandidateExchangeRouter({
  scope,enabled:()=>enabled,
  authorize:async()=>({ok:true,...scope,outletId:foreign?'other':scope.outletId,role,aal}),
  query:async(sql:string,args:unknown[])=>{
   assert.match(sql,/loyalty_daily/);
   assert.match(sql,/revision desc limit 1/);
   assert.deepEqual(args.slice(0,2),['paanagam','branch_valayapatty']);
   assert.ok(args[2]===null||args[2]===selected);
   return {rows:empty?[]:[{businessDay:wrong?new Date(Date.parse(selected)-86400000).toISOString().slice(0,10):args[2]??'2026-12-15',revision:4,members:120,redemptions:9,customers:30,returningCustomers:12}]};
  },
 }));
 const server=await new Promise<import("node:http").Server>(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
 const address=server.address();
 assert.ok(address&&typeof address!=='string');
 const url='http://127.0.0.1:'+address.port+'/exchange/loyalty';
 try{
  role='MANAGER';assert.equal((await fetch(url)).status,403);role='OWNER';
  aal='aal1';assert.equal((await fetch(url)).status,403);aal='aal2';
  foreign=true;assert.equal((await fetch(url)).status,403);foreign=false;
  assert.equal((await fetch(url+'?outletId=other')).status,400);
  const ok=await fetch(url);assert.equal(ok.status,200);
  assert.deepEqual(await ok.json(),{ok:true,source:'pos_pbos_exchange.loyalty_daily',requestedDay:null,summary:{businessDay:'2026-12-15',revision:4,members:120,redemptions:9,customers:30,returningCustomers:12}});
  const chosen=await (await fetch(url+'?day='+selected)).json();assert.equal(chosen.summary.businessDay,selected);assert.equal(chosen.requestedDay,selected);
  for(const q of ['?day=2026-02-30','?day=2020-01-01','?day='+selected+'&day='+selected])assert.equal((await fetch(url+q)).status,400);
  wrong=true;assert.equal((await fetch(url+'?day='+selected)).status,503);wrong=false;
  empty=true;assert.equal((await (await fetch(url+'?day='+selected)).json()).summary,null);
  enabled=false;assert.equal((await fetch(url)).status,503);
 }finally{await new Promise(resolve=>server.close(resolve));}
});

test('POS purchase identity coverage uses dedicated hold, AAL2 and latest exact snapshot revision',async()=>{
 let role='OWNER',aal='aal2',foreign=false,enabled=true,coverageEnabled=false,empty=false,reads=0;
 const summary={businessDay:'2026-12-28',revision:2,grossVerifiedBills:5,receiptConsentedBills:2,unidentifiedBills:3,distinctConsentedContacts:1};
 const app=express();
 app.use('/exchange',createPbosCandidateExchangeRouter({
  scope,enabled:()=>enabled,coverageEnabled:()=>coverageEnabled,
  authorize:async()=>({ok:true,...scope,outletId:foreign?'other':scope.outletId,role,aal}),
  query:async(sql:string,args:unknown[])=>{
   reads++;assert.match(sql,/with latest as/);assert.match(sql,/candidate_snapshots[\s\S]*revision desc limit 1/);
   assert.match(sql,/join pos_pbos_exchange\.customer_receipt_coverage_daily c using\(organization_id,outlet_id,business_day,revision\)/);
   assert.deepEqual(args.slice(0,2),['paanagam','branch_valayapatty']);
   return {rows:empty?[]:[summary]};
  },
 }));
 const server=await new Promise<import("node:http").Server>(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
 const addr=server.address();assert.ok(addr&&typeof addr!=='string');const url='http://127.0.0.1:'+addr.port+'/exchange/customer-coverage';
 try{
  assert.equal((await fetch(url)).status,503);assert.equal(reads,0);coverageEnabled=true;
  aal='aal1';assert.equal((await fetch(url)).status,403);aal='aal2';
  role='MANAGER';assert.equal((await fetch(url)).status,403);role='OWNER';
  foreign=true;assert.equal((await fetch(url)).status,403);foreign=false;
  assert.equal((await fetch(url+'?branch=other')).status,400);
  assert.equal((await fetch(url,{method:'POST'})).status,405);assert.equal(reads,0);
  assert.deepEqual(await(await fetch(url)).json(),{ok:true,source:'pos_pbos_exchange.customer_receipt_coverage_daily',requestedDay:null,summary,marketingConsentVerified:false});
  empty=true;assert.equal((await(await fetch(url)).json()).summary,null);
  enabled=false;assert.equal((await fetch(url)).status,503);
 }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));}
});

test('optional POS feeds distinguish a missing relation from a denied read without exposing SQL',async()=>{
 let code='42P01';
 const app=express();
 app.use(createPbosCandidateExchangeRouter({scope,enabled:()=>true,coverageEnabled:()=>true,
  authorize:async()=>({...scope,ok:true,role:'OWNER',aal:'aal2'}),
  query:async()=>{throw Object.assign(Error('private query details'),{code});}}));
 const server=app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 try{
  const address=server.address();assert.ok(address&&typeof address==='object');
  for(const path of ['loyalty','customer-coverage']){
   for(code of ['42P01','42501']){
    const res:Response=await fetch('http://127.0.0.1:'+address.port+'/'+path);
    assert.equal(res.status,503);
    assert.deepEqual(await res.json(),{ok:false,state:code==='42P01'?'contract_missing':'unavailable'});
   }
  }
 }finally{server.close();}
});
