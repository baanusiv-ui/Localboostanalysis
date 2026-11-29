import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteAssetDepreciation, type ApprovedAssetSchedule } from '../src/domain/pos/utils/assetDepreciation.ts';
import { buildProfitAndLoss } from './original-pos/src/engines/accountingEngine.ts';
import { createInMemoryPbosAdapter, PBOS_FIRESTORE_COLLECTIONS as C } from '../src/services/pbos-firestore-store.ts';
import { approveAssetSchedule, getCapitalRegister, postCapitalAction, postCapitalRecord } from '../src/services/pbos-capital-service.ts';
import { registerBusinessBankAccount, getFinanceLedger } from '../src/services/pbos-ledger-service.ts';
const scope={orgId:11,outletId:'main',uid:'accountant',role:'accountant',assignedOutletIds:['main'],authorizedOutletIds:['main']};
const schedule:ApprovedAssetSchedule={id:'fixture',effectiveMonth:'2000-01',residualValuePaise:0,wdvRateBasisPoints:null,method:'SLM',usefulLifeYears:5,approvedBy:'accountant',approvedAt:'2000-01-01',rule:'ORIGINAL_ANNUAL_THEN_MONTHLY_HALF_UP_V1'};
test('approved integer SLM and explicit 15 percent WDV quotes match the original annual-then-monthly arithmetic',()=>{
 for(const method of ['SLM','WDV'] as const)for(const cost of [100001,100055,578123,99999999])for(const years of [1,3,5,10]){
   const asset={id:'fixture',branchId:'main',qrLabel:'fixture',name:'fixture',category:'fixture',purchaseDate:'2000-01-01',purchaseCostPaise:cost,usefulLifeYears:years,depreciationMethod:method,accumulatedDepreciationPaise:Math.floor(cost/7),warrantyUntil:'',status:'OPERATIONAL' as const};
   const original=buildProfitAndLoss({sales:[],expenses:[],assets:[asset]}).monthlyDepreciationPaise;
   const quote=quoteAssetDepreciation({...asset,depreciationSchedule:{...schedule,method,usefulLifeYears:years,wdvRateBasisPoints:method==='WDV'?1500:null}});
   assert.equal(quote?.amountPaise,original);
 }
});
test('schedule residual cap and final-life true-up conserve every paise; sub-paise monthly charges wait for the final charge',()=>{
 const asset={id:'fixture',purchaseDate:'2000-01-01',purchaseCostPaise:100001,accumulatedDepreciationPaise:0,depreciationPeriods:[] as string[],depreciationSchedule:{...schedule,residualValuePaise:1000,usefulLifeYears:1}};
 for(let i=0;i<12;i++){const q=quoteAssetDepreciation(asset)!;assert.equal(q.amountPaise,i===11?8251:8250);assert.equal(q.finalPeriod,i===11);asset.accumulatedDepreciationPaise+=q.amountPaise;asset.depreciationPeriods.push(q.period);}
 assert.equal(asset.accumulatedDepreciationPaise,99001);assert.equal(quoteAssetDepreciation(asset),null);
 const tiny={...asset,purchaseCostPaise:1,accumulatedDepreciationPaise:0,depreciationPeriods:[],depreciationSchedule:{...schedule,residualValuePaise:0,usefulLifeYears:1}};
 const q=quoteAssetDepreciation(tiny)!;assert.equal(q.period,'2000-12');assert.equal(q.amountPaise,1);assert.equal(quoteAssetDepreciation({...tiny,accumulatedDepreciationPaise:1,depreciationPeriods:['2000-12']}),null);
});
async function setup(method:'SLM'|'WDV'='SLM'){
 const a=createInMemoryPbosAdapter();const bank=await registerBusinessBankAccount(a,scope,{reference:'bank',bankName:'Fixture bank',accountMasked:'****1234'});
 const asset=await postCapitalRecord(a,scope,{idempotencyKey:'asset',kind:'ASSET_PURCHASE',name:'Fixture machine',amountPaise:100001,businessDate:'2000-01-15',bankAccountId:bank.id,category:'Machine',usefulLifeYears:5,depreciationMethod:method});
 return {a,asset,input:{recordId:asset.id,idempotencyKey:'schedule',effectiveMonth:'2000-01',residualValuePaise:0}};
}
test('schedule approval is immutable, scoped and idempotent, with no financial posting until a charge is approved',async()=>{
 const {a,asset,input}=await setup();const [one,two]=await Promise.all([approveAssetSchedule(a,scope,input),approveAssetSchedule(a,scope,input)]);assert.equal(one.id,two.id);
 assert.equal((await a.queryDocs(C.journalEntries)).length,1);assert.equal((await getCapitalRegister(a,scope)).assets[0].nextDepreciation?.businessDate,'2000-01-15');
 await assert.rejects(approveAssetSchedule(a,scope,{...input,residualValuePaise:1}),(e:any)=>e.code==='ASSET_SCHEDULE_CONFLICT');
 await assert.rejects(approveAssetSchedule(a,{...scope,orgId:12},input),(e:any)=>e.code==='CAPITAL_RECORD_NOT_FOUND');
 assert.equal((await a.getDoc<any>(C.fixedAssets,asset.id)).purchaseCostPaise,100001);
});
test('scheduled postings enforce calculated amount, next period and source date while updating actual ledger depreciation',async()=>{
 const {a,asset,input}=await setup();await approveAssetSchedule(a,scope,input);
 const charge={idempotencyKey:'charge',recordId:asset.id,kind:'DEPRECIATION' as const,businessDate:'2000-01-15',period:'2000-01',reason:'Approved scheduled charge',amountPaise:1667};
 await assert.rejects(postCapitalAction(a,scope,{...charge,amountPaise:1668}),(e:any)=>e.code==='SCHEDULE_CHARGE_MISMATCH');
 await assert.rejects(postCapitalAction(a,scope,{...charge,businessDate:'2000-02-01',period:'2000-02'}),(e:any)=>e.code==='SCHEDULE_CHARGE_MISMATCH');
 await postCapitalAction(a,scope,charge);assert.equal((await getFinanceLedger(a,scope)).pnl?.monthlyDepreciationPaise,1667);
 const quote=(await getCapitalRegister(a,scope)).assets[0].nextDepreciation!;assert.equal(quote.period,'2000-02');assert.equal(quote.amountPaise,1667);
});
test('WDV rate is explicit; invalid schedules, unauthorized approvals and future charges cannot post',async()=>{
 const {a,input}=await setup('WDV');
 await assert.rejects(approveAssetSchedule(a,scope,input),(e:any)=>e.code==='INVALID_ASSET_SCHEDULE');
 await assert.rejects(approveAssetSchedule(a,{...scope,role:'cashier'},{...input,wdvRateBasisPoints:1500}),(e:any)=>e.statusCode===403);
 for(const patch of [{effectiveMonth:'1999-12'},{effectiveMonth:'2005-01'},{residualValuePaise:100002},{wdvRateBasisPoints:0}])await assert.rejects(approveAssetSchedule(a,scope,{...input,wdvRateBasisPoints:1500,...patch}));
 await approveAssetSchedule(a,scope,{...input,wdvRateBasisPoints:1500});assert.equal((await getCapitalRegister(a,scope)).assets[0].nextDepreciation?.amountPaise,1250);
 const future=await postCapitalRecord(a,scope,{idempotencyKey:'future-asset',kind:'ASSET_PURCHASE',name:'Explicit future fixture',amountPaise:100001,businessDate:'2090-01-01',bankAccountId:(await a.queryDocs<any>(C.bankAccounts))[0].id,category:'Fixture',usefulLifeYears:5,depreciationMethod:'SLM'});
 await approveAssetSchedule(a,scope,{...input,recordId:future.id,idempotencyKey:'future-schedule',effectiveMonth:'2090-01'});
 await assert.rejects(postCapitalAction(a,scope,{idempotencyKey:'future-charge',recordId:future.id,kind:'DEPRECIATION',amountPaise:1667,period:'2090-01',businessDate:'2090-01-01',reason:'Not due'}),(e:any)=>e.code==='SCHEDULE_NOT_DUE');
});
