import test from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryPbosAdapter, PBOS_FIRESTORE_COLLECTIONS as C } from '../src/services/pbos-firestore-store.ts';
import { getCapitalRegister, postCapitalRecord, postCapitalAction } from '../src/services/pbos-capital-service.ts';
import { registerBusinessBankAccount, getFinanceLedger } from '../src/services/pbos-ledger-service.ts';
const c={orgId:11,outletId:'main',uid:'accountant',role:'accountant',assignedOutletIds:['main'],authorizedOutletIds:['main']};
const body={kind:'OWNER_CAPITAL' as const,idempotencyKey:'capital-1',name:'Recorded owner',amountPaise:100001,businessDate:'2026-11-29',bankAccountId:''};
async function setup(){const a=createInMemoryPbosAdapter();const bank=await registerBusinessBankAccount(a,c,{reference:'bank',bankName:'Recorded bank',accountMasked:'****1234'});return {a,input:{...body,bankAccountId:bank.id}};}

test('refundable rental deposits post as assets and bounded refunds restore bank without revenue or expense',async()=>{
 const {a,input}=await setup();const deposit=await postCapitalRecord(a,c,{...input,kind:'RENTAL_DEPOSIT'});
 const initial=await a.getDoc<any>(C.journalEntries,deposit.journalId);assert.deepEqual(initial.lines.map((l:any)=>[l.accountCode,l.debitPaise,l.creditPaise]),[['1400',100001,0],['1030',0,100001]]);
 const action={idempotencyKey:'deposit-refund',recordId:deposit.id,kind:'DEPOSIT_REFUND' as const,amountPaise:60001,businessDate:'2026-11-29',reason:'Actual deposit refund received',bankAccountId:input.bankAccountId};
 const results=await Promise.allSettled([postCapitalAction(a,c,action),postCapitalAction(a,c,{...action,idempotencyKey:'other-refund'})]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 const row=(results.find(r=>r.status==='fulfilled') as PromiseFulfilledResult<any>).value;const j=await a.getDoc<any>(C.journalEntries,row.journalId);assert.deepEqual(j.lines.map((l:any)=>[l.accountCode,l.debitPaise,l.creditPaise]),[['1030',60001,0],['1400',0,60001]]);
 assert.equal((await getCapitalRegister(a,c)).investments[0].recoveredPaise,60001);assert.equal((await getFinanceLedger(a,c)).pnl?.netProfitPaise,0);
 await assert.rejects(postCapitalAction(a,c,{...action,idempotencyKey:'wrong-action',kind:'CAPITAL_DRAWING'}),(e:any)=>e.code==='CAPITAL_ACTION_MISMATCH');
});

test('interest is a separately referenced expense, never principal recovery; duplicate references and changed retries cannot post twice',async()=>{
 const {a,input}=await setup();const loan=await postCapitalRecord(a,c,{...input,kind:'BUSINESS_LOAN'});
 const action={idempotencyKey:'interest',recordId:loan.id,kind:'LOAN_INTEREST_PAYMENT' as const,amountPaise:1234,businessDate:'2026-11-29',reason:'Actual loan interest paid',bankAccountId:input.bankAccountId,paymentReference:' bank-voucher-01 '};
 const [one,two]=await Promise.all([postCapitalAction(a,c,action),postCapitalAction(a,c,action)]);assert.equal(one.id,two.id);assert.equal(one.paymentReference,'BANK-VOUCHER-01');
 await assert.rejects(postCapitalAction(a,c,{...action,idempotencyKey:'duplicate-reference',paymentReference:'BANK-VOUCHER-01'}),(e:any)=>e.code==='INTEREST_REFERENCE_CONFLICT');
 await assert.rejects(postCapitalAction(a,c,{...action,amountPaise:1235}),(e:any)=>e.code==='CAPITAL_CONFLICT');
 await assert.rejects(postCapitalAction(a,c,{...action,idempotencyKey:'missing-reference',paymentReference:''}),(e:any)=>e.code==='INTEREST_REFERENCE_REQUIRED');
 const j=await a.getDoc<any>(C.journalEntries,one.journalId);assert.equal(j.lines[0].accountCode,'6750');assert.equal(j.totalDebitPaise,1234);
 const reg=await getCapitalRegister(a,c);assert.equal(reg.investments[0].recoveredPaise,0);assert.equal(reg.investments[0].principalPaise,100001);assert.equal(reg.actions.length,1);assert.equal((await getFinanceLedger(a,c)).pnl?.netProfitPaise,-1234);
 await assert.rejects(postCapitalAction(a,{...c,role:'cashier'},{...action,idempotencyKey:'cashier'}),(e:any)=>e.statusCode===403);
 await assert.rejects(postCapitalAction(a,{...c,orgId:12},{...action,idempotencyKey:'foreign'}),(e:any)=>e.code==='CAPITAL_RECORD_NOT_FOUND');
});
test('concurrent capital receipt posts once with balanced non-revenue entries and rejects changed-kind retry',async()=>{
 const {a,input}=await setup();const [one,two]=await Promise.all([postCapitalRecord(a,c,input),postCapitalRecord(a,c,input)]);assert.equal(one.id,two.id);
 await assert.rejects(postCapitalRecord(a,c,{...input,kind:'BUSINESS_LOAN'}),(e:any)=>e.code==='CAPITAL_CONFLICT');
 const rows=await a.queryDocs<any>(C.journalEntries);assert.equal(rows.length,1);assert.equal(rows[0].data.totalDebitPaise,100001);assert.equal(rows[0].data.lines[1].accountCode,'3000');
 const ledger=await getFinanceLedger(a,c);assert.equal(ledger.trial.balanced,true);assert.equal(ledger.pnl?.netProfitPaise,0);
 const reg=await getCapitalRegister(a,c);assert.equal(reg.investments[0].ownershipPercent,null);assert.equal(reg.investments[0].interestRatePercent,null);
});

test('principal repayments serialize, never over-recover and preserve acquisition and immutable action history',async()=>{
 const {a,input}=await setup();const loan=await postCapitalRecord(a,c,{...input,kind:'BUSINESS_LOAN'});
 const action={idempotencyKey:'repayment',recordId:loan.id,kind:'LOAN_REPAYMENT' as const,amountPaise:60001,businessDate:'2026-11-29',reason:'Recorded principal payment',bankAccountId:input.bankAccountId};
 const results=await Promise.allSettled([postCapitalAction(a,c,action),postCapitalAction(a,c,{...action,idempotencyKey:'second-payment'})]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal((results.find(r=>r.status==='rejected') as PromiseRejectedResult).reason.code,'RECOVERY_EXCEEDS_PRINCIPAL');
 const receipt=results.find(r=>r.status==='fulfilled') as PromiseFulfilledResult<any>;
 const retry=await postCapitalAction(a,c,{...action,idempotencyKey:receipt.value.idempotencyKey});assert.equal(retry.id,receipt.value.id);
 const reg=await getCapitalRegister(a,c);assert.equal(reg.investments[0].principalPaise,100001);assert.equal(reg.investments[0].recoveredPaise,60001);assert.equal(reg.actions.length,1);
 assert.equal((await getFinanceLedger(a,c)).pnl?.netProfitPaise,0);
 await assert.rejects(postCapitalAction(a,c,{...action,idempotencyKey:'wrong-type',kind:'CAPITAL_DRAWING'}),(e:any)=>e.code==='CAPITAL_ACTION_MISMATCH');
});

test('approved depreciation posts once per month, rejects over-book amounts and retirement reverses cost and accumulated depreciation',async()=>{
 const {a,input}=await setup();const asset=await postCapitalRecord(a,c,{...input,kind:'ASSET_PURCHASE',category:'Machine',usefulLifeYears:5,depreciationMethod:'SLM'});
 const action={idempotencyKey:'depreciation',recordId:asset.id,kind:'DEPRECIATION' as const,amountPaise:10001,businessDate:'2026-11-29',period:'2026-11',reason:'Approved actual monthly charge'};
 const [one,two]=await Promise.all([postCapitalAction(a,c,action),postCapitalAction(a,c,action)]);assert.equal(one.id,two.id);
 await assert.rejects(postCapitalAction(a,c,{...action,idempotencyKey:'duplicate-month'}),(e:any)=>e.code==='DEPRECIATION_ALREADY_POSTED');
 await assert.rejects(postCapitalAction(a,c,{...action,idempotencyKey:'over-book',amountPaise:90001,businessDate:'2026-12-01',period:'2026-12'}),(e:any)=>e.code==='DEPRECIATION_EXCEEDS_BOOK');
 const retired=await postCapitalAction(a,c,{idempotencyKey:'retire',recordId:asset.id,kind:'ASSET_RETIREMENT',amountPaise:0,businessDate:'2026-11-30',reason:'Approved zero-proceeds retirement'});
 const j=await a.getDoc<any>(C.journalEntries,retired.journalId);assert.equal(j.totalDebitPaise,100001);assert.equal(j.totalCreditPaise,100001);
 assert.deepEqual(j.lines.map((l:any)=>[l.accountCode,l.debitPaise,l.creditPaise]),[['1590',10001,0],['6800',90000,0],['1500',0,100001]]);
 const reg=await getCapitalRegister(a,c);assert.equal(reg.assets[0].purchaseCostPaise,100001);assert.equal(reg.assets[0].accumulatedDepreciationPaise,10001);assert.equal(reg.assets[0].retiredAt,'2026-11-30');
 const ledger=await getFinanceLedger(a,c);assert.equal(ledger.pnl?.monthlyDepreciationPaise,10001);assert.equal(ledger.pnl?.netProfitPaise,-100001);assert.equal(ledger.trial.balanced,true);
 await assert.rejects(postCapitalAction(a,c,{...action,idempotencyKey:'after-retire',businessDate:'2026-12-01',period:'2026-12'}),(e:any)=>e.code==='ASSET_RETIRED');
});

test('capital actions fail closed for roles, foreign records, altered retries, periods and backdated postings without partial records',async()=>{
 const {a,input}=await setup();const capital=await postCapitalRecord(a,c,input);
 const action={idempotencyKey:'drawing',recordId:capital.id,kind:'CAPITAL_DRAWING' as const,amountPaise:1,businessDate:'2026-11-30',reason:'Approved return of capital',bankAccountId:input.bankAccountId};
 await assert.rejects(postCapitalAction(a,{...c,role:'cashier'},action),(e:any)=>e.statusCode===403);
 await assert.rejects(postCapitalAction(a,{...c,orgId:12},action),(e:any)=>e.code==='CAPITAL_RECORD_NOT_FOUND');
 await assert.rejects(postCapitalAction(a,c,{...action,businessDate:'2026-11-28'}),(e:any)=>e.code==='CAPITAL_DATE_CONFLICT');
 await assert.rejects(postCapitalAction(a,c,{...action,kind:'DEPRECIATION',period:'2026-12'}),(e:any)=>e.code==='INVALID_DEPRECIATION_PERIOD');
 await assert.rejects(postCapitalAction(a,c,{...action,kind:'ASSET_RETIREMENT',amountPaise:1}),(e:any)=>e.code==='INVALID_CAPITAL_ACTION');
 assert.equal((await a.queryDocs(C.capitalActions)).length,0);
 await postCapitalAction(a,c,action);
 await assert.rejects(postCapitalAction(a,c,{...action,amountPaise:2}),(e:any)=>e.code==='CAPITAL_CONFLICT');
 await assert.rejects(postCapitalAction(a,c,{...action,idempotencyKey:'backdate',businessDate:'2026-11-29'}),(e:any)=>e.code==='CAPITAL_DATE_CONFLICT');
 assert.equal((await a.queryDocs(C.capitalActions)).length,1);assert.equal((await a.queryDocs(C.journalEntries)).length,2);
});
test('loans and asset purchases preserve paise and distinct liability/asset postings and durable QR identity',async()=>{
 const {a,input}=await setup();await postCapitalRecord(a,c,{...input,kind:'BUSINESS_LOAN'});
 const asset=await postCapitalRecord(a,c,{...input,idempotencyKey:'asset',kind:'ASSET_PURCHASE',amountPaise:99001,category:'Refrigeration',name:'Actual freezer',usefulLifeYears:8,depreciationMethod:'WDV',warrantyUntil:'2028-11-29'});
 assert.ok('qrPayload' in asset);assert.match(asset.qrPayload,/^pbos:asset:11:main:/);assert.equal(asset.accumulatedDepreciationPaise,0);
 const journals=(await a.queryDocs<any>(C.journalEntries)).map(r=>r.data);assert.deepEqual(journals.map(j=>j.lines[1].accountCode).sort(),['1030','2300']);assert.equal(journals.find(j=>j.id===asset.journalId).lines[0].accountCode,'1500');
 assert.equal((await getFinanceLedger(a,c)).pnl?.netProfitPaise,0);assert.equal((await getCapitalRegister(a,{...c,orgId:12})).assets.length,0);
});
test('capital financial writes deny administrators/cashiers, cross-outlet funding and malformed dates/paise before any journal',async()=>{
 const {a,input}=await setup();
 for(const role of ['administrator','cashier','manager'])await assert.rejects(postCapitalRecord(a,{...c,role},input),(e:any)=>e.statusCode===403);
 await assert.rejects(getCapitalRegister(a,{...c,role:'cashier'}),(e:any)=>e.statusCode===403);
 await assert.rejects(postCapitalRecord(a,{...c,orgId:12},input),(e:any)=>e.code==='BANK_ACCOUNT_NOT_FOUND');
 await assert.rejects(postCapitalRecord(a,{...c,outletId:'other'},input),(e:any)=>e.statusCode===403);
 for(const patch of [{amountPaise:0},{amountPaise:1.1},{amountPaise:Number.MAX_SAFE_INTEGER+1},{businessDate:'2026-02-30'},{kind:'UNKNOWN_FUNDING_KIND'},{name:''}])await assert.rejects(postCapitalRecord(a,c,{...input,...patch} as any));
 await assert.rejects(postCapitalRecord(a,c,{...input,kind:'ASSET_PURCHASE',category:'Machine',usefulLifeYears:0,depreciationMethod:'SLM'}));
 assert.equal((await a.queryDocs(C.journalEntries)).length,0);assert.equal((await a.queryDocs(C.investments)).length,0);
});
