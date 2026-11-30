import test from 'node:test';
import assert from 'node:assert/strict';
import {confirmBillPayment} from '../src/services/pbos-internal-workflows.ts';
import {createInMemoryPbosAdapter,PBOS_FIRESTORE_COLLECTIONS as C} from '../src/services/pbos-firestore-store.ts';
test('ordinary confirmation refuses posted credit invoices before any journal or GST write',async()=>{
 const a=createInMemoryPbosAdapter();
 for(const [i,state] of [{paymentStatus:'credit'},{paymentStatus:'partial'},{paymentStatus:'pending',creditAuthorization:{status:'APPROVED'}},{paymentStatus:'pending',outstandingPaise:0}].entries()){
  const billId='credit-'+i;
  const bill={billId,outletId:'valayapatty-main',orgId:1,...state};
  await a.setDoc(C.bills,billId,bill);
  await assert.rejects(confirmBillPayment({adapter:a,billId,outletId:'valayapatty-main',orgId:1}), (e:any)=>e.code==='CREDIT_SETTLEMENT_REQUIRED');
  assert.deepEqual(await a.getDoc(C.bills,billId),bill);
 }
 assert.equal((await a.queryDocs(C.journalEntries)).length,0);
 assert.equal((await a.queryDocs(C.gstRegisters)).length,0);
});
