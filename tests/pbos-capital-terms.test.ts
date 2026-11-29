import test from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryPbosAdapter, PBOS_FIRESTORE_COLLECTIONS as C } from '../src/services/pbos-firestore-store.ts';
import { postCapitalRecord, getCapitalRegister, postCapitalAction } from '../src/services/pbos-capital-service.ts';
import { registerBusinessBankAccount } from '../src/services/pbos-ledger-service.ts';
import { approveCapitalTerms } from '../src/services/pbos-capital-terms-service.ts';
const c={orgId:11,outletId:'main',uid:'accountant',role:'accountant',assignedOutletIds:['main'],authorizedOutletIds:['main']};
async function setup(kind:'BUSINESS_LOAN'|'OWNER_CAPITAL'|'RENTAL_DEPOSIT'='BUSINESS_LOAN'){
 const a=createInMemoryPbosAdapter();const bank=await registerBusinessBankAccount(a,c,{reference:'bank',bankName:'Fixture bank',accountMasked:'****1234'});
 const record=await postCapitalRecord(a,c,{kind,idempotencyKey:'funding',name:'Actual agreement fixture',amountPaise:100001,businessDate:'2000-01-01',bankAccountId:bank.id});
 return {a,record,bank,input:{idempotencyKey:'terms',recordId:record.id,expectedRevision:0,agreementReference:'Actual loan agreement',ownershipBasisPoints:null,interestBasisPoints:1250}};
}
test('approved agreement revisions retain immutable history, exact source percentage fields and original funding without generating journals',async()=>{
 const {a,record,input}=await setup();const first=await approveCapitalTerms(a,c,input);
 const second=await approveCapitalTerms(a,c,{...input,idempotencyKey:'terms-v2',expectedRevision:1,agreementReference:'Signed amendment',interestBasisPoints:0});
 assert.equal(first.revision,1);assert.equal(second.revision,2);assert.equal((await approveCapitalTerms(a,c,input)).id,first.id);
 const view=await getCapitalRegister(a,c);assert.equal(view.terms.length,2);assert.equal(view.terms[0].interestBasisPoints,1250);assert.equal(view.investments[0].interestRatePercent,0);assert.equal(view.investments[0].principalPaise,100001);assert.equal(view.investments[0].journalId,record.journalId);assert.equal((await a.queryDocs(C.journalEntries)).length,1);
 await assert.rejects(approveCapitalTerms(a,c,{...input,interestBasisPoints:1400}),(e:any)=>e.code==='CAPITAL_TERMS_CONFLICT');
});
test('concurrent terms revisions reject stale editors while financial actions preserve both latest terms and principal recovery',async()=>{
 const {a,record,bank,input}=await setup();const results=await Promise.allSettled([approveCapitalTerms(a,c,input),approveCapitalTerms(a,c,{...input,idempotencyKey:'other-editor',interestBasisPoints:1300})]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal((results.find(r=>r.status==='rejected') as PromiseRejectedResult).reason.code,'CAPITAL_TERMS_STALE');
 await postCapitalAction(a,c,{idempotencyKey:'repayment',recordId:record.id,kind:'LOAN_REPAYMENT',amountPaise:1234,businessDate:'2000-01-02',reason:'Actual principal payment',bankAccountId:bank.id});
 const view=await getCapitalRegister(a,c);assert.equal(view.investments[0].termsRevision,1);assert.equal(view.investments[0].recoveredPaise,1234);assert.equal(view.terms.length,1);
});
test('terms require correct funding type, explicit signed agreement, bounded precision, verified finance scope and zero side effects on rejection',async()=>{
 const {a,input}=await setup();
 for(const patch of [{agreementReference:''},{interestBasisPoints:12.5},{interestBasisPoints:10001},{expectedRevision:-1},{interestBasisPoints:null},{ownershipBasisPoints:5000}])await assert.rejects(approveCapitalTerms(a,c,{...input,...patch}));
 await assert.rejects(approveCapitalTerms(a,{...c,role:'cashier'},input),(e:any)=>e.statusCode===403);
 await assert.rejects(approveCapitalTerms(a,{...c,orgId:12},input),(e:any)=>e.code==='CAPITAL_RECORD_NOT_FOUND');
 assert.equal((await a.queryDocs(C.capitalTerms)).length,0);assert.equal((await a.queryDocs(C.journalEntries)).length,1);
 const equity=await setup('OWNER_CAPITAL');await approveCapitalTerms(equity.a,c,{...equity.input,ownershipBasisPoints:3333,interestBasisPoints:null});assert.equal((await getCapitalRegister(equity.a,c)).investments[0].ownershipPercent,33.33);
 const deposit=await setup('RENTAL_DEPOSIT');await approveCapitalTerms(deposit.a,c,{...deposit.input,ownershipBasisPoints:null,interestBasisPoints:null});assert.equal((await getCapitalRegister(deposit.a,c)).investments[0].interestRatePercent,null);
});
