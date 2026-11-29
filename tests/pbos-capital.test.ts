import test from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryPbosAdapter, PBOS_FIRESTORE_COLLECTIONS as C } from '../src/services/pbos-firestore-store.ts';
import { getCapitalRegister, postCapitalRecord } from '../src/services/pbos-capital-service.ts';
import { registerBusinessBankAccount, getFinanceLedger } from '../src/services/pbos-ledger-service.ts';
const c={orgId:11,outletId:'main',uid:'accountant',role:'accountant',assignedOutletIds:['main'],authorizedOutletIds:['main']};
const body={kind:'OWNER_CAPITAL' as const,idempotencyKey:'capital-1',name:'Recorded owner',amountPaise:100001,businessDate:'2026-11-29',bankAccountId:''};
async function setup(){const a=createInMemoryPbosAdapter();const bank=await registerBusinessBankAccount(a,c,{reference:'bank',bankName:'Recorded bank',accountMasked:'****1234'});return {a,input:{...body,bankAccountId:bank.id}};}
test('concurrent capital receipt posts once with balanced non-revenue entries and rejects changed-kind retry',async()=>{
 const {a,input}=await setup();const [one,two]=await Promise.all([postCapitalRecord(a,c,input),postCapitalRecord(a,c,input)]);assert.equal(one.id,two.id);
 await assert.rejects(postCapitalRecord(a,c,{...input,kind:'BUSINESS_LOAN'}),(e:any)=>e.code==='CAPITAL_CONFLICT');
 const rows=await a.queryDocs<any>(C.journalEntries);assert.equal(rows.length,1);assert.equal(rows[0].data.totalDebitPaise,100001);assert.equal(rows[0].data.lines[1].accountCode,'3000');
 const ledger=await getFinanceLedger(a,c);assert.equal(ledger.trial.balanced,true);assert.equal(ledger.pnl?.netProfitPaise,0);
 const reg=await getCapitalRegister(a,c);assert.equal(reg.investments[0].ownershipPercent,null);assert.equal(reg.investments[0].interestRatePercent,null);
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
 for(const patch of [{amountPaise:0},{amountPaise:1.1},{amountPaise:Number.MAX_SAFE_INTEGER+1},{businessDate:'2026-02-30'},{kind:'RENTAL_DEPOSIT'},{name:''}])await assert.rejects(postCapitalRecord(a,c,{...input,...patch} as any));
 await assert.rejects(postCapitalRecord(a,c,{...input,kind:'ASSET_PURCHASE',category:'Machine',usefulLifeYears:0,depreciationMethod:'SLM'}));
 assert.equal((await a.queryDocs(C.journalEntries)).length,0);assert.equal((await a.queryDocs(C.investments)).length,0);
});
