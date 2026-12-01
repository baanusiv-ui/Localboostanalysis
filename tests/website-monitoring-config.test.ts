import test from 'node:test';
import assert from 'node:assert/strict';
import {createInMemoryPbosAdapter} from '../src/services/pbos-firestore-store.ts';
import {readWebsiteMonitorConfig,saveWebsiteMonitorConfig} from '../src/services/website-monitoring-config.ts';
const scope={organizationId:'org',outletId:'outlet',websiteId:'site'};
test('configuration absent by default and isolated by organization and outlet',async()=>{
 const store=createInMemoryPbosAdapter();
 assert.equal(await readWebsiteMonitorConfig(store,scope),null);
 const saved=await saveWebsiteMonitorConfig(store,scope,{url:'https://example.com',enabled:false},100);
 assert.deepEqual(await readWebsiteMonitorConfig(store,scope),saved);
 assert.equal(await readWebsiteMonitorConfig(store,{...scope,organizationId:'other'}),null);
 assert.equal(await readWebsiteMonitorConfig(store,{...scope,outletId:'other'}),null);
});
test('rejects unsafe URL and stale configuration updates',async()=>{
 const store=createInMemoryPbosAdapter();
 await assert.rejects(saveWebsiteMonitorConfig(store,scope,{url:'http://localhost',enabled:true},100));
 await saveWebsiteMonitorConfig(store,scope,{url:'https://example.com',enabled:false},100);
 await assert.rejects(saveWebsiteMonitorConfig(store,scope,{url:'https://example.com',enabled:true},99));
 assert.equal((await readWebsiteMonitorConfig(store,scope))?.enabled,false);
});
