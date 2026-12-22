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
 app.use('/exchange',createPbosCandidateExchangeRouter({scope,enabled:()=>enabled,authorize:async (req:typeof scope & {authorization?:string})=>{assert.equal(req.organizationId,scope.organizationId);assert.equal(req.outletId,scope.outletId);return req.authorization==='Bearer test'?{ok:true,...scope,outletId:foreign?'other':scope.outletId,role,aal}:{ok:false,status:403};},query:async(sql:string,args:unknown[])=>{reads++;assert.match(sql,/^select /);assert.deepEqual(args,['paanagam','branch_valayapatty','2026-12-15']);return {rows:[]};}}));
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
  enabled=false;assert.equal((await get()).status,503);assert.equal(reads,1);
 }finally{await new Promise(resolve=>server.close(resolve));if(oldA===undefined)delete process.env.PAANAGAM_SUPABASE_CANDIDATE;else process.env.PAANAGAM_SUPABASE_CANDIDATE=oldA;if(oldB===undefined)delete process.env.POS_PBOS_EXCHANGE_REHEARSAL;else process.env.POS_PBOS_EXCHANGE_REHEARSAL=oldB;}
});

test('loyalty returns only scoped closed-day totals behind MFA',async()=>{
 let aal='aal1',reads=0;
 const row={businessDay:'2025-01-01',members:1,redemptions:0,customers:0,returningCustomers:0};
 const app=express();
 app.use(createPbosCandidateExchangeRouter({scope,enabled:()=>true,authorize:async()=>({...scope,role:'OWNER',ok:true,aal}),
  query:async(sql:string,args:unknown[])=>{
   assert.deepEqual(args,Object.values(scope));assert.match(sql,/loyalty_daily/);
   reads++;return {rows:[{...row,privateField:'excluded'}]};
  }}));
 const server=app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 const addr=server.address();assert.ok(addr&&typeof addr!=='string');
 const url='http://127.0.0.1:'+addr.port+'/loyalty';
 try{
  assert.equal((await fetch(url)).status,403);
  aal='aal2';assert.equal((await fetch(url+'?outletId=other')).status,400);
  assert.equal(reads,0);
  assert.deepEqual((await (await fetch(url)).json()).summary,row);
  row.returningCustomers=1;
  assert.equal((await fetch(url)).status,503);
 }finally{server.close();}
});
