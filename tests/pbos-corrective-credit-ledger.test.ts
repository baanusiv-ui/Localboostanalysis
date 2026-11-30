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
