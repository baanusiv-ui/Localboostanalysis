import test from 'node:test';
import assert from 'node:assert/strict';
import {setCustomerCreditPolicy,authorizeCreditExposure} from '../src/services/pbos-credit-authorization.ts';
import {createInMemoryPbosAdapter,PBOS_FIRESTORE_COLLECTIONS as C} from '../src/services/pbos-firestore-store.ts';
test('server policy caps concurrent credit origination in same transaction',async()=>{
 const a=createInMemoryPbosAdapter();
 const c={orgId:1,outletId:'valayapatty-main',uid:'owner',role:'owner',authorizedOutletIds:['valayapatty-main']};
 await assert.rejects(a.runTransaction(tx=>authorizeCreditExposure(tx,c,'c1',60)));
 await setCustomerCreditPolicy(a,c,{customerId:'c1',limitPaise:100,enabled:true});
 const issue=(id:string)=>a.runTransaction(async tx=>{
  await authorizeCreditExposure(tx,c,'c1',60);
  tx.create(C.bills,id,{orgId:1,outletId:c.outletId,creditAuthorization:{customerId:'c1',status:'APPROVED'},outstandingPaise:60});
 });
 const results=await Promise.allSettled([issue('b1'),issue('b2')]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 assert.equal((await a.queryDocs(C.bills)).length,1);
 await setCustomerCreditPolicy(a,c,{customerId:'c1',limitPaise:100,enabled:false});
 await assert.rejects(a.runTransaction(tx=>authorizeCreditExposure(tx,c,'c1',1)));
});
