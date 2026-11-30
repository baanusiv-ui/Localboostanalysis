import test from 'node:test';
import assert from 'node:assert/strict';
import {buildYearOverYearRevenueSeries,createBalancedJournalEntry} from '../src/domain/pos/engines/accountingEngine.ts';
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
