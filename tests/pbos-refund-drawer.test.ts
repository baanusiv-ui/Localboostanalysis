import test from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryPbosAdapter, PBOS_FIRESTORE_COLLECTIONS as C } from '../src/services/pbos-firestore-store.ts';
import { getPbosOperationalState, recordBillAndRunWorkflows } from '../src/services/pbos-internal-workflows.ts';
import { refundCommercialBill } from '../src/services/pbos-pos-service.ts';
import { openCanonicalShift, closeCanonicalShift } from '../src/services/pbos-shift-accounting.ts';
import { recordDailyOperatingExpense } from '../src/services/pbos-ledger-service.ts';

const outlet='valayapatty-main';const org=55;
async function fixture(cashPart=6000,opening=10000){
 const a=createInMemoryPbosAdapter();await getPbosOperationalState(outlet,{adapter:a});
 const product={id:'REFUND-COFFEE',sku:'PG-001',barcode:'',name:'Refund fixture',tamilName:'',category:'coffee',pricePaise:6000,taxRatePercent:5,taxInclusive:true,packagingCostPaise:0,description:'',allergens:[],isVeg:true,available:true,department:'BEVERAGE',modifiers:[]};
 const rows=await a.queryDocs<any>(C.menuCatalog);const catalog=rows.find(r=>r.data.sku==='PG-001')!;
 await a.setDoc(C.menuCatalog,catalog.id,{...catalog.data,outletId:outlet,commercialProduct:product});
 const shift=await openCanonicalShift(a,outlet,'manager',{cashierUid:'cashier',cashierName:'Cashier',deviceId:'terminal',openingCashPaise:opening,openingPettyCashPaise:0,configuredPettyFloatPaise:0},org);
 const tenders=[...(cashPart?[{method:'CASH' as const,amountPaise:cashPart}]:[]),...(cashPart<6000?[{method:'UPI' as const,amountPaise:6000-cashPart}]:[])];
 const result=await recordBillAndRunWorkflows({adapter:a,outletId:outlet,orgId:org,createdByUid:'cashier',createdByRole:'cashier',items:[{sku:'PG-001',qty:1}],paymentMode:'split',paymentStatus:'confirmed',idempotencyKey:'refund-fixture',commercial:{lines:[{sku:'PG-001',qty:1}],orderType:'DINE_IN',discountPercent:0,tenders}});
 const refund=(method:'CASH'|'UPI')=>refundCommercialBill(a,outlet,'manager',{billId:result.bill.billId,reason:'Controlled return',refundMethod:method},org);
 const close=(count:number)=>closeCanonicalShift(a,outlet,'cashier',{shiftId:shift.id,aggregateCashPaise:count,countedPettyCashPaise:0},org);
 return {a,shift,bill:result.bill,refund,close};
}
for(const [cashPart,method,expected] of [[6000,'UPI',16000],[2000,'CASH',6000],[0,'CASH',4000],[6000,'CASH',10000]] as const){
 test(`refund ${method} after ${cashPart} cash tender preserves actual drawer movements`,async()=>{
  const f=await fixture(cashPart);await Promise.all([f.refund(method),f.refund(method)]);
  const note=await f.a.getDoc<any>(C.creditNotes,f.bill.billId);assert.equal(note.drawerAttributionVersion,1);assert.equal(note.cashShiftId,method==='CASH'?f.shift.id:null);
  const response=await f.close(expected);assert.equal(response.cashVariancePaise,0);assert.equal('expectedCashPaise' in response,false);
  const closed=await f.a.getDoc<any>(C.shifts,f.shift.id);assert.equal(closed.expectedSalesCashPaise,expected);
  assert.equal((await f.a.queryDocs(C.creditNotes)).length,1);
  for(const j of await f.a.queryDocs<any>(C.journalEntries))assert.equal(j.data.totalDebitPaise,j.data.totalCreditPaise);
 });
}
test('cash refund cannot overdraw split-tender receipts and leaves the original sale intact',async()=>{
 const f=await fixture(2000,0);const before=await f.a.queryDocs(C.journalEntries);
 await assert.rejects(f.refund('CASH'),(e:any)=>e.code==='INSUFFICIENT_DRAWER_CASH');
 assert.equal((await f.a.getDoc<any>(C.bills,f.bill.billId)).paymentStatus,'confirmed');assert.equal((await f.a.queryDocs(C.creditNotes)).length,0);assert.deepEqual(await f.a.queryDocs(C.journalEntries),before);
});
test('closed historical drawer denies cash refund but digital refund never rewrites its count',async()=>{
 const f=await fixture();await f.close(16000);const before=await f.a.getDoc<any>(C.shifts,f.shift.id);
 await assert.rejects(f.refund('CASH'),(e:any)=>e.code==='OPEN_REFUND_DRAWER_REQUIRED');await f.refund('UPI');assert.deepEqual(await f.a.getDoc(C.shifts,f.shift.id),before);
});
test('drawer expenses after a digital refund use retained gross cash without allowing overdraft',async()=>{
 const f=await fixture();await f.refund('UPI');
 const c={orgId:org,outletId:outlet,uid:'accountant',role:'accountant',authorizedOutletIds:[outlet],assignedOutletIds:[outlet]};
 const expense={idempotencyKey:'after-refund',category:'ADMIN' as const,payee:'Fixture supplier',description:'Fixture expense',amountPaise:15000,businessDate:new Date().toISOString().slice(0,10),funding:'CASH' as const,shiftId:f.shift.id};
 await recordDailyOperatingExpense(f.a,c,expense);
 await assert.rejects(recordDailyOperatingExpense(f.a,c,{...expense,idempotencyKey:'overdraw',amountPaise:1001}),(e:any)=>e.code==='INSUFFICIENT_DRAWER_CASH');
 assert.equal((await f.close(1000)).cashVariancePaise,0);
});
test('legacy unattributed credit notes remain blocked rather than guessed at close',async()=>{
 const f=await fixture();await f.refund('CASH');const note=await f.a.getDoc<any>(C.creditNotes,f.bill.billId);delete note.drawerAttributionVersion;await f.a.setDoc(C.creditNotes,f.bill.billId,note);
 await assert.rejects(f.close(10000),(e:any)=>e.code==='SHIFT_RECONCILIATION_REQUIRED');
});
test('refund rejects a source drawer from a different organisation',async()=>{
 const f=await fixture();const shift=await f.a.getDoc<any>(C.shifts,f.shift.id);await f.a.setDoc(C.shifts,f.shift.id,{...shift,orgId:56});
 await assert.rejects(f.refund('CASH'),(e:any)=>e.code==='REFUND_SHIFT_SCOPE_CONFLICT');
});
