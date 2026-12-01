import test from 'node:test';
import assert from 'node:assert/strict';
import {createInMemoryPbosAdapter} from '../src/services/pbos-firestore-store.ts';
import {createWebsiteMonitoringScheduler} from '../src/services/website-monitoring-scheduler.ts';
const scope={organizationId:'org',outletId:'outlet',websiteId:'site'};
const clock=()=>Date.parse('2026-11-30T00:00:00Z');
test('disabled scheduler never calls provider',async()=>{let calls=0;const s=createWebsiteMonitoringScheduler({store:createInMemoryPbosAdapter(),scope,enabled:false,clock,onError:()=>{},provider:{measure:async()=>{calls++;return {score:null,available:true};}}});s.start();await s.tick();await s.stop();assert.equal(calls,0);});
test('scheduler prevents overlapping ticks and drains active work on stop',async()=>{let calls=0;let release!:()=>void;const gate=new Promise<void>(r=>{release=r;});const s=createWebsiteMonitoringScheduler({store:createInMemoryPbosAdapter(),scope,enabled:true,clock,onError:()=>{},provider:{measure:async()=>{calls++;await gate;return {score:null,available:true};}}});s.start();s.start();await s.tick();const done=s.stop();release();await done;await s.tick();assert.equal(calls,1);});
