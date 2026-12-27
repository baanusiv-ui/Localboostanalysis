import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {enrollmentEligibility} from '../supabase-runtime/enrollment-eligibility.mjs';
import {discoverTotp,startSetup} from '../supabase-runtime/factor-setup.mjs';
import {devCommand} from '../scripts/dev-entry.mjs';
const sub=randomUUID(),sid=randomUUID(),now=1000;
const claims={sub,session_id:sid,iss:'https://dmazzhiyljwxwthkzsuv.supabase.co/auth/v1',aud:'authenticated',role:'authenticated',is_anonymous:false,exp:1100,aal:'aal1'};
const evidence={userId:sub,sessionId:sid,aal:'aal1',googleSubject:'123456',role:'OWNER',status:'active',organizationId:'paanagam',outletId:'branch_valayapatty'};
test('enrollment requires verified current owner identity and active exact membership, never grants business access',async()=>{
 const run=(c={},e={})=>enrollmentEligibility({key:randomBytes(32).toString('hex'),now:()=>now,
  verifyClaims:async()=>({data:{claims:{...claims,...c}}}),
  query:async(sql:string,args:unknown[])=>{
   assert.match(sql,/^select pbos.google_owner_evidence_v1/);
   assert.deepEqual(args.slice(0,2),[sub,sid]);
   return {rows:[{evidence:{...evidence,...e}}]};
  }})('Bearer a.b.c');
 assert.equal(await run(),200);
 for(const c of [{exp:999},{iss:'other'},{is_anonymous:true},{aal:'aal2'},{nbf:1020},{aud:'other'}])assert.equal(await run(c),403);
 for(const e of [{userId:randomUUID()},{sessionId:randomUUID()},{googleSubject:null},{status:'inactive'},{role:'MANAGER'},{organizationId:'other'},{outletId:'other'}])assert.equal(await run({},e),403);
});
test('preserves verified TOTP even when a duplicate pending entry precedes it',()=>{
 const rows=discoverTotp({totp:[{id:'a',status:'unverified'}],all:[{id:'a',factor_type:'totp',status:'verified'},{id:'b',factor_type:'phone',status:'verified'}]});
 assert.deepEqual(rows,{verified:[{id:'a',status:'verified'}],pending:[]});
});
test('setup refuses a denied owner, an identity change or missing factor discovery and never replaces verified factors',async()=>{
 let calls=0,access_token='first';
 const client={auth:{getSession:async()=>({data:{session:{access_token}}}),mfa:{
  listFactors:async()=>({data:{totp:[{id:'v',status:'verified'}],all:[]}}),
  enroll:async()=>{calls++;throw Error();}
 }}};
 const eligible=async()=>Response.json({eligible:true});
 await assert.rejects(startSetup(client,async()=>Response.json({eligible:false})));
 assert.deepEqual(await startSetup(client,eligible),{id:'v',qr:null});
 await assert.rejects(startSetup(client,async()=>{access_token='second';return eligible();}));
 assert.throws(()=>discoverTotp({totp:[]}));
 assert.equal(calls,0);
});
test('Studio routes candidate traffic to its own same-origin entry point',()=>{
 assert.deepEqual(devCommand({}),['tsx','server.ts']);
 assert.deepEqual(devCommand({PAANAGAM_SUPABASE_CANDIDATE:'1'}),['npm','run','dev:pbos']);
 assert.throws(()=>devCommand({PBOS_RETAINED_CANDIDATE:'1'}));
});

import {prepareEnrollment} from '../supabase-runtime/enrollment-eligibility.mjs';
import {ownerSetupHost} from '../supabase-runtime/owner-setup-host.mjs';
import {once} from 'node:events';
test('missing broker read disables setup independently of business sign-in',async()=>{
 const check=await prepareEnrollment({query:async(sql:string)=>{
  assert.match(sql,/has_function_privilege/);
  return {rows:[{ready:false}]};
 }});
 assert.equal(await check('Bearer a.b.c'),503);
});
test('isolated setup host serves eligibility but no candidate business APIs',async()=>{
 const server=ownerSetupHost({publishable:'public',canEnroll:async(h:string)=>h==='Bearer allowed'?200:403}).listen(0,'127.0.0.1');
 try{
  await once(server,'listening');
  const address=server.address();
  assert.ok(address&&typeof address==='object');
  const base='http://127.0.0.1:'+address.port;
  const path=base+'/api/candidate/enrollment-eligibility';
  assert.equal((await fetch(path)).status,403);
  const response=await fetch(path,{headers:{Authorization:'Bearer allowed'}});
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(await response.json(),{eligible:true});
  assert.equal((await fetch(base+'/api/candidate/session')).status,404);
  assert.deepEqual(await (await fetch(base+'/config.json')).json(),{publishableKey:'public'});
 }finally{server.close();}
});
