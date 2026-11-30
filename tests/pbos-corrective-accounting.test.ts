import test from 'node:test';
import assert from 'node:assert/strict';
import {buildJournalEntriesForSale,buildYearOverYearRevenueSeries,createBalancedJournalEntry,buildJournalEntriesForSaleCancellation} from '../src/domain/pos/engines/accountingEngine.ts';
test('empty sales never invent revenue',()=>{
 const r=buildYearOverYearRevenueSeries({sales:[],branchIds:['branch_valayapatty'],selectedBranchId:'ALL'});
 assert.equal(r.priorYtdPaise,0);assert.equal(r.currentYtdPaise,0);
 assert.ok(r.series.every(m=>m.priorYearPaise===0&&m.currentYearPaise===null&&m.yoyGrowthPct===null));
});
test('journal preserves event date and rejects negative legs',()=>{
 const params={id:'j',branchId:'b',referenceId:'r',narration:'test',postedBy:'u',eventDate:'2026-01-01T00:00:00Z',lines:[{accountCode:'1010',accountName:'Cash',debitPaise:100,creditPaise:0},{accountCode:'4000',accountName:'Sales',debitPaise:0,creditPaise:100}]};
 assert.equal(createBalancedJournalEntry(params).date,params.eventDate);
 assert.throws(()=>createBalancedJournalEntry({...params,lines:[{...params.lines[0],debitPaise:-1}]}));
});

test('full cancellation journal identifiers remain stable across retries',()=>{
 const sale={id:'sale-1',branchId:'b',billNumber:'B1',totalPaise:105,taxPaise:5,cogsPaise:20,paymentMethod:'CASH'} as Parameters<typeof buildJournalEntriesForSaleCancellation>[0]['sale'];
 const run=()=>buildJournalEntriesForSaleCancellation({sale,stockRestored:true,postedBy:'u'});
 assert.deepEqual(run().map(e=>e.id),run().map(e=>e.id));
 for(const e of run())assert.equal(e.totalDebitPaise,e.totalCreditPaise);
});

test('credit and partial sales post outstanding receivables without inventing cash',()=>{
 for(const paid of [0,40]){
 const sale={id:'s',branchId:'b',billNumber:'B',totalPaise:105,taxPaise:5,cogsPaise:0,createdAt:'2026-01-01T00:00:00Z',cashierName:'u',paymentStatus:paid?'PARTIAL':'CREDIT',paymentSplits:paid?[{method:'CASH',amountPaise:paid}]:[]} as Parameters<typeof buildJournalEntriesForSale>[0];
 const [entry]=buildJournalEntriesForSale(sale);
 assert.equal(entry.lines.find(l=>l.accountCode==='1100')?.debitPaise,105-paid);
 assert.equal(entry.totalDebitPaise,entry.totalCreditPaise);
 }
});

test('discount-model journal rejects unbacked loyalty tender',()=>{
 const sale={id:'s',branchId:'b',billNumber:'B',totalPaise:100,taxPaise:0,cogsPaise:0,createdAt:'2026-01-01T00:00:00Z',cashierName:'u',paymentStatus:'PAID',paymentSplits:[{method:'LOYALTY',amountPaise:100}]} as Parameters<typeof buildJournalEntriesForSale>[0];
 assert.throws(()=>buildJournalEntriesForSale(sale),/Loyalty redemption/);
});
