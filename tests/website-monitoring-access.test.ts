import test from 'node:test';
import assert from 'node:assert/strict';
import {createInMemoryPbosAdapter} from '../src/services/pbos-firestore-store.ts';
import {createWebsiteMonitoringAccess} from '../src/services/website-monitoring-access.ts';
const scope={organizationId:'1',outletId:'outlet',websiteId:'site'};
const actor={role:'owner',organizationId:1,authorizedOutletIds:['outlet']};
test('only verified privileged actors can configure their own website',async()=>{
 const service=createWebsiteMonitoringAccess(createInMemoryPbosAdapter(),async()=>({scope,url:'https://example.com',verified:true}));
 assert.equal((await service.save(actor,scope,true)).enabled,true);
 assert.equal((await service.read(actor,scope))?.url,'https://example.com/');
 for(const role of ['cashier','manager','marketing_staff','unknown'])await assert.rejects(service.save({...actor,role},scope,true));
 await assert.rejects(service.save({...actor,organizationId:2},scope,true));
 await assert.rejects(service.save({...actor,authorizedOutletIds:[]},scope,true));
 await assert.rejects(service.save(actor,{...scope,websiteId:'other'},true));
});
test('unverified website fails closed',async()=>{
 const service=createWebsiteMonitoringAccess(createInMemoryPbosAdapter(),async()=>({scope,url:'https://example.com',verified:false}));
 await assert.rejects(service.save(actor,scope,true));
});
