import test from 'node:test';
import assert from 'node:assert/strict';
import {createInMemoryPbosAdapter} from '../src/services/pbos-firestore-store.ts';
import {runWebsiteMonitoring} from '../src/services/website-monitoring-worker.ts';
const scope={organizationId:'org',outletId:'outlet',websiteId:'site'};
const now=Date.parse('2026-11-30T00:00:00Z');
test('worker executes claimed job once across concurrent invocations',async()=>{const store=createInMemoryPbosAdapter();let calls=0;const provider={measure:async()=>{calls++;return {score:null,available:true};}};await Promise.all([runWebsiteMonitoring(store,scope,provider,()=>now),runWebsiteMonitoring(store,scope,provider,()=>now)]);assert.equal(calls,1);});
test('provider failure persists retry delay and later succeeds',async()=>{const store=createInMemoryPbosAdapter();const failed=await runWebsiteMonitoring(store,scope,{measure:async()=>{throw Error('offline');}},()=>now);assert.equal(failed[0].status,'failed');const provider={measure:async()=>({score:null,available:true})};assert.equal((await runWebsiteMonitoring(store,scope,provider,()=>now+1))[0].status,'skipped');assert.equal((await runWebsiteMonitoring(store,scope,provider,()=>now+60001))[0].status,'completed');});

test('unsupported jobs do not consume claims',async()=>{const store=createInMemoryPbosAdapter();let calls=0;const r=await runWebsiteMonitoring(store,scope,{supportedJobs:['performance'],measure:async()=>{calls++;return {score:80,available:null};}},()=>now);assert.equal(calls,0);assert.equal(r[0].status,'skipped');const next=await runWebsiteMonitoring(store,scope,{measure:async()=>({score:null,available:true})},()=>now);assert.equal(next[0].status,'completed');});
