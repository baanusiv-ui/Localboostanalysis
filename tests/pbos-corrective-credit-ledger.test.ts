import test from 'node:test';
import assert from 'node:assert/strict';
import {isPostedCreditInvoice} from '../src/services/pbos-ledger-service.ts';
test('credit recognition requires scoped balanced original receivable posting',()=>{
 const b={paymentStatus:'pending',commercialSale:{paymentStatus:'CREDIT',totalPaise:6000},creditAuthorization:{status:'APPROVED',customerId:'c1',journalId:'j1'},outstandingPaise:0,billNumber:'B1',orgId:1,outletId:'outlet'};
 const j={id:'j1',referenceId:'B1',orgId:1,outletId:'outlet',totalDebitPaise:6000,totalCreditPaise:6000,lines:[{accountCode:'1100',debitPaise:6000,creditPaise:0},{accountCode:'4000',debitPaise:0,creditPaise:6000}]};
 assert.equal(isPostedCreditInvoice(b,j),true);
 assert.equal(isPostedCreditInvoice(b,null),false);
 assert.equal(isPostedCreditInvoice(b,{...j,orgId:2}),false);
 assert.equal(isPostedCreditInvoice({...b,outstandingPaise:6001},j),false);
 assert.equal(isPostedCreditInvoice(b,{...j,lines:[{accountCode:'1010',debitPaise:6000,creditPaise:0},j.lines[1]]}),false);
});

test('digital collection journal must contain exactly clearing debit and receivable credit',async()=>{
 const {isExactDigitalSettlementJournal}=await import('../src/services/pbos-receivable-settlement.ts');
 const j={totalDebitPaise:40,totalCreditPaise:40,lines:[{accountCode:'1040',debitPaise:40,creditPaise:0},{accountCode:'1100',debitPaise:0,creditPaise:40}]};
 assert.equal(isExactDigitalSettlementJournal(j,40),true);
 assert.equal(isExactDigitalSettlementJournal({...j,lines:[...j.lines,{accountCode:'4000',debitPaise:0,creditPaise:1}]},40),false);
 assert.equal(isExactDigitalSettlementJournal(j,41),false);
});

test('historical account 1100 reconciliation rejects missing, duplicate and orphan settlements',async()=>{
 const {reconcileCreditHistory}=await import('../src/services/pbos-ledger-service.ts');
 const scope={orgId:1,outletId:'outlet'};
 const b={...scope,billId:'b1',billNumber:'B1',paymentStatus:'pending',commercialSale:{paymentStatus:'CREDIT',totalPaise:100},creditAuthorization:{status:'APPROVED',customerId:'c1',journalId:'j1'},outstandingPaise:60};
 const source={id:'j1',data:{...scope,id:'j1',referenceId:'B1',totalDebitPaise:100,totalCreditPaise:100,lines:[{accountCode:'1100',debitPaise:100,creditPaise:0},{accountCode:'4000',debitPaise:0,creditPaise:100}]}};
 const id='receivable_fixture';
 const settlement={id,data:{...scope,id,referenceId:'b1',totalDebitPaise:40,totalCreditPaise:40,lines:[{accountCode:'1040',debitPaise:40,creditPaise:0},{accountCode:'1100',debitPaise:0,creditPaise:40}]}};
 const record={id,data:{...scope,id,journalId:id,billId:'b1',customerId:'c1',amountPaise:40,method:'UPI'}};
 assert.deepEqual(reconcileCreditHistory([b],[source,settlement],[record]),{valid:true,outstanding:60n});
 assert.equal(reconcileCreditHistory([b],[source],[record]).valid,false);
 assert.equal(reconcileCreditHistory([b],[source,settlement],[]).valid,false);
 assert.equal(reconcileCreditHistory([b],[source,settlement],[record,record]).valid,false);
 assert.equal(reconcileCreditHistory([{...b,outstandingPaise:61}],[source,settlement],[record]).valid,false);
 assert.equal(reconcileCreditHistory([b],[source,settlement,{...source,id:'orphan'}],[record]).valid,false);
});
