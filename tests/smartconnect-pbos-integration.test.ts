import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getLatestSmartConnectSnapshot,
  ingestSmartConnectSync,
  SmartConnectOfflineSyncQueue,
} from '../server/services/smartConnectAdapter.ts';

test('SmartConnect PBOS adapter enforces tenant isolation, deduplication, and stale detection', () => {
  const initial = getLatestSmartConnectSnapshot(1, 'valayapatty-main');
  assert.equal(initial.status, 'unavailable');

  // Cross-outlet payload rejected
  assert.throws(() => {
    ingestSmartConnectSync(1, 'valayapatty-main', { outletId: 'other-outlet', entriesToday: 5 }, 'k1');
  }, /Forbidden/);

  // Valid sync accepted
  const freshIso = new Date().toISOString();
  const res1 = ingestSmartConnectSync(
    1,
    'valayapatty-main',
    {
      outletId: 'valayapatty-main',
      entriesToday: 14,
      exitsToday: 11,
      estimatedLiveOccupancy: 3,
      peakHour: '17:00',
      wifiRegistrations: 6,
      generatedAt: freshIso,
    },
    'sync-key-1'
  );
  assert.equal(res1.accepted, true);
  assert.equal(res1.duplicate, false);

  // Duplicate idempotencyKey rejected cleanly
  const res2 = ingestSmartConnectSync(
    1,
    'valayapatty-main',
    { outletId: 'valayapatty-main', entriesToday: 99, generatedAt: freshIso },
    'sync-key-1'
  );
  assert.equal(res2.duplicate, true);
  assert.equal(res2.snapshot.entriesToday, 14);

  // Stale detection when generatedAt is older than maxStaleMs
  const staleSnap = getLatestSmartConnectSnapshot(1, 'valayapatty-main', -1);
  assert.equal(staleSnap.status, 'stale');
});

test('SmartConnectOfflineSyncQueue deduplicates and preserves tenant isolation', () => {
  const queue = new SmartConnectOfflineSyncQueue();
  const sample = getLatestSmartConnectSnapshot(1, 'valayapatty-main');
  assert.equal(queue.enqueue('evt-1', 'tenant-a', sample), true);
  assert.equal(queue.enqueue('evt-1', 'tenant-a', sample), false);
  assert.equal(queue.listPending('tenant-a',sample.outletId).length, 1);
  assert.equal(queue.listPending('tenant-b',sample.outletId).length, 0);
  assert.equal(queue.enqueue('evt-1','tenant-b',sample),true);
  assert.equal(queue.enqueue('evt-1','tenant-a',{...sample,outletId:'another'}),true);
  queue.markSynced('evt-1','tenant-a',sample.outletId);
  assert.equal(queue.listPending('tenant-b',sample.outletId).length,1);
  assert.equal(queue.listPending('tenant-a','another').length,1);
  assert.equal(queue.listPending('tenant-a',sample.outletId).length, 0);
});


import { readFileSync } from 'node:fs';
import { hasPbosPermission } from '../src/lib/pbos-rbac.ts';

test('SmartConnect sync write requires governance, not dashboard read permission', () => {
  const routes = readFileSync(new URL('../src/routes/pbos.ts', import.meta.url), 'utf8');
  assert.match(routes, /pbosProtectedRouter\.post\('\/smartconnect\/sync',\s*requirePbosPermission\('settings:governance'\)/);
  assert.match(routes, /pbosProtectedRouter\.get\('\/smartconnect\/summary',\s*requirePbosPermission\('executive_dashboard:read'\)/);
  assert.equal(hasPbosPermission('viewer', 'executive_dashboard:read'), true);
  assert.equal(hasPbosPermission('viewer', 'settings:governance'), false);
  assert.equal(hasPbosPermission('owner', 'settings:governance'), true);
  assert.equal(hasPbosPermission('administrator', 'settings:governance'), true);
});


test('SmartConnect rejects cross-outlet duplicates and never marks invalid timestamps fresh', () => {
  const outletId = 'freshness-test';
  for (const [key, generatedAt] of [
    ['invalid', 'not-a-date'],
    ['future', new Date(Date.now() + 3_600_000).toISOString()],
    ['old', new Date(Date.now() - 3_600_000).toISOString()],
  ]) {
    const result = ingestSmartConnectSync(91, outletId, { outletId, generatedAt, entriesToday: 4 }, key);
    assert.equal(result.snapshot.status, 'stale');
    assert.equal(getLatestSmartConnectSnapshot(91, outletId).status, 'stale');
  }
  assert.throws(() => ingestSmartConnectSync(91, outletId, { outletId: 'wrong-outlet' }, 'old'), /Forbidden/);
});

import express from 'express';
import {createSmartConnectRouter} from '../src/services/candidate-smartconnect.mjs';

test('Supabase aggregate survives router restart and rejects conflicting or unsafe syncs',async()=>{
 const scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
 let aal='aal1', saved:unknown[]|undefined;
 const runtime={scope,authorize:async()=>({...scope,userId:'owner',role:'OWNER',ok:true,aal}),
   query:async(sql:string,args:unknown[])=>{
     assert.deepEqual(args.slice(0,2),Object.values(scope));
     if(sql.startsWith('insert')){
       if(saved)return {rows:[]};
       saved=args;
       return {rows:[{}]};
     }
     if(sql.startsWith('select sync_key'))return {rows:JSON.stringify(args)===JSON.stringify(saved)?[{}]:[]};
     assert.match(sql,/order by observed_at desc/);
     return {rows:saved?[{body:JSON.parse(String(saved[4]))}]:[]};
   }};
 const app=express();
 app.use('/a',createSmartConnectRouter(runtime));
 app.use('/b',createSmartConnectRouter(runtime));
 const server=app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 const addr=server.address();assert.ok(addr && typeof addr!=='string');
 const base='http://127.0.0.1:'+addr.port;
 const payload={generatedAt:'2025-01-01T00:00:00Z',entriesToday:0,hourlyFootfall:[{hour:'12:00',entries:0,exits:0}]};
 const post=(extra={})=>fetch(base+'/a/sync',{method:'POST',headers:{'content-type':'application/json','x-idempotency-key':'sync1'},body:JSON.stringify({...payload,...extra})});
 const summary=async()=> (await (await fetch(base+'/b/summary')).json()).smartConnect;
 try{
   assert.equal((await post()).status,403);
   aal='aal2';
   assert.equal((await summary()).status,'unavailable');
   for(const invalid of [{outletId:'other'},{entriesToday:-1},{cameraHealth:{image:'raw'}},{generatedAt:'invalid'},{hourlyFootfall:[...payload.hourlyFootfall,...payload.hourlyFootfall]}])
     assert.equal((await post(invalid)).status,400);
   const data={entriesToday:4,hourlyFootfall:[{hour:'12:00',entries:4,exits:2}],cameraHealth:{decodedFps:10,inferenceFps:5,activeTracks:0,processingError:'private'}};
   assert.equal((await (await post(data)).json()).duplicate,false);
   assert.equal((await (await post(data)).json()).duplicate,true);
   assert.equal((await post()).status,409);
   const row=await summary();
   assert.equal(row.peakHour,'12:00');
   assert.equal(row.status,'stale');
   assert.equal(row.exitsToday,null);
   assert.equal(row.cameraHealth.processingError,'Processing error');
 }finally{server.close();}
});

import {pullSmartConnect} from '../src/services/candidate-smartconnect.mjs';
test('unattended pull uses device credentials only with fixed tenant, no redirect and durable replay',async()=>{
 const scope={organizationId:'paanagam',outletId:'branch_valayapatty'};
 const env={PBOS_SMARTCONNECT_PULL:'1',PBOS_SMARTCONNECT_TENANT:scope.organizationId,PBOS_SMARTCONNECT_OUTLET:scope.outletId,
  PBOS_SMARTCONNECT_DEVICE_ID:'fixture',PBOS_SMARTCONNECT_DEVICE_SECRET:crypto.randomUUID(),PBOS_SMARTCONNECT_ORIGIN:'https://device.example'};
 const received:RequestInit[]=[];
 const payload={...scope,tenantId:scope.organizationId,deviceId:'fixture',generatedAt:'2025-01-01T00:00:00Z',footfall:{entriesToday:1,exitsToday:0}};
 const request:typeof fetch=async(url,options)=>{
  assert.equal(url,'https://device.example/api/v1/smart-wifi/pbos/sync-payload');
  received.push(options!);
  return Response.json(payload);
 };
 let stored:unknown[]|undefined;
 const runtime={scope,query:async(sql:string,args:unknown[])=>{
   if(sql.startsWith('insert')){
    if(stored)return {rows:[]};
    stored=args;return {rows:[{}]};
   }
   return {rows:JSON.stringify(stored)===JSON.stringify(args)?[{}]:[]};
 }};
 assert.equal(await pullSmartConnect(runtime,{},request),'disabled');
 for(const override of [{PBOS_SMARTCONNECT_ORIGIN:'http://device.example'},{PBOS_SMARTCONNECT_TENANT:'other'},{PBOS_SMARTCONNECT_DEVICE_SECRET:''}]){
  assert.equal(await pullSmartConnect(runtime,{...env,...override},request),'unconfigured');
 }
 assert.equal(received.length,0);
 assert.equal(await pullSmartConnect(runtime,env,request),'saved');
 assert.equal(received[0].redirect,'error');
 assert.deepEqual(received[0].headers,{Authorization:'Bearer '+env.PBOS_SMARTCONNECT_DEVICE_SECRET,'x-pbos-device-id':'fixture','x-pbos-tenant-id':'paanagam'});
 assert.equal(stored?.[3],null);assert.equal(stored?.[5],'fixture');
 assert.equal(JSON.stringify(stored).includes(env.PBOS_SMARTCONNECT_DEVICE_SECRET),false);
 assert.equal(await pullSmartConnect(runtime,env,request),'duplicate');
 payload.footfall.entriesToday=2;
 assert.equal(await pullSmartConnect(runtime,env,request),'conflict');
 payload.outletId='foreign';
 assert.equal(await pullSmartConnect(runtime,env,request),'unavailable');
});
