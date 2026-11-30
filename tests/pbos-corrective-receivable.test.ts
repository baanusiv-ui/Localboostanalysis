import test from 'node:test';
import assert from 'node:assert/strict';
import {settleDigitalReceivable} from '../src/services/pbos-receivable-settlement.ts';
import {createInMemoryPbosAdapter,PBOS_FIRESTORE_COLLECTIONS as C} from '../src/services/pbos-firestore-store.ts';
test('digital settlement is atomic, scoped and idempotent',async()=>{
 const a=createInMemoryPbosAdapter();
 const c={orgId:1,outletId:'valayapatty-main',uid:'owner',role:'owner',authorizedOutletIds:['valayapatty-main']};
 const scope={orgId:1,outletId:c.outletId};
 await a.setDoc(C.bills,'b1',{...scope,billId:'b1',billNumber:'B1',paymentStatus:'credit',outstandingPaise:100,creditAuthorization:{customerId:'c1',status:'APPROVED',journalId:'j1'}});
 await a.setDoc(C.journalEntries,'j1',{...scope,referenceId:'B1',lines:[{accountCode:'1100',debitPaise:100,creditPaise:0},{accountCode:'4000',debitPaise:0,creditPaise:100}]});
 const input={billId:'b1',customerId:'c1',settlementId:'p1',amountPaise:40,method:'UPI' as const};
 const first=await settleDigitalReceivable(a,c,input);
 assert.deepEqual(await settleDigitalReceivable(a,c,input),first);
 assert.equal((await a.getDoc<any>(C.bills,'b1'))?.outstandingPaise,60);
 await assert.rejects(settleDigitalReceivable(a,c,{...input,settlementId:'p2',amountPaise:61}));
 await assert.rejects(settleDigitalReceivable(a,c,{...input,customerId:'other'}));
 assert.equal((await a.queryDocs(C.journalEntries)).length,2);
});

test('settlement refuses outstanding balance inconsistent with source journal',async()=>{
 const a=createInMemoryPbosAdapter();
 const c={orgId:1,outletId:'valayapatty-main',uid:'owner',role:'owner',authorizedOutletIds:['valayapatty-main']};
 const scope={orgId:1,outletId:c.outletId};
 await a.setDoc(C.bills,'b2',{...scope,billId:'b2',billNumber:'B2',paymentStatus:'credit',outstandingPaise:90,creditAuthorization:{customerId:'c1',status:'APPROVED',journalId:'j2'}});
 await a.setDoc(C.journalEntries,'j2',{...scope,referenceId:'B2',lines:[{accountCode:'1100',debitPaise:100,creditPaise:0},{accountCode:'4000',debitPaise:0,creditPaise:100}]});
 await assert.rejects(settleDigitalReceivable(a,c,{billId:'b2',customerId:'c1',settlementId:'p1',amountPaise:20,method:'UPI'}), (e:any)=>e.code==='CREDIT_RECONCILIATION_REQUIRED');
 assert.equal((await a.queryDocs(C.journalEntries)).length,1);
});
