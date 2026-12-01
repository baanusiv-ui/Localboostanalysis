import test from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryPbosAdapter, PBOS_FIRESTORE_COLLECTIONS as C } from '../src/services/pbos-firestore-store.ts';
import { getFinanceLedger, recordDailyOperatingExpense, registerBusinessBankAccount } from '../src/services/pbos-ledger-service.ts';
import { openCanonicalShift, closeCanonicalShift, submitPettyExpense, decidePettyExpense } from '../src/services/pbos-shift-accounting.ts';
import { istBusinessDateKey } from '../src/domain/pos/utils/formatters.ts';
import { getPbosOperationalState, recordBillAndRunWorkflows, confirmBillPayment } from '../src/services/pbos-internal-workflows.ts';
import { refundCommercialBill } from '../src/services/pbos-pos-service.ts';
import { priceCommercialCheckout } from '../src/services/pbos-commercial-pricing.ts';
import { createBalancedJournalEntry } from '../src/domain/pos/engines/accountingEngine.ts';
import { ledgerCsv } from '../src/domain/pos/utils/ledgerExport.ts';

const outletId='valayapatty-main';
const owner={orgId:11,outletId,uid:'owner',role:'owner',authorizedOutletIds:[outletId],assignedOutletIds:[outletId]};
const today=()=>new Date().toISOString().slice(0,10);
const expense={idempotencyKey:'expense-fixture',category:'RENT' as const,payee:'Fixture landlord',description:'Recorded rent',amountPaise:1500,businessDate:today(),funding:'CASH' as const};

test('approved drawer expense commits once, rejects changed retries and closes with the actual remaining cash',async()=>{
  const a=createInMemoryPbosAdapter();
  const shift=await openCanonicalShift(a,outletId,'owner',{cashierUid:'cashier',cashierName:'Fixture cashier',deviceId:'fixture-terminal',openingCashPaise:10000,openingPettyCashPaise:0,configuredPettyFloatPaise:0},11);
  const body={...expense,shiftId:shift.id};
  const [one,two]=await Promise.all([recordDailyOperatingExpense(a,owner,body),recordDailyOperatingExpense(a,owner,body)]);
  assert.equal(one.id,two.id);
  await assert.rejects(recordDailyOperatingExpense(a,owner,{...body,amountPaise:1600}),(e:any)=>e.code==='EXPENSE_CONFLICT');
  await assert.rejects(recordDailyOperatingExpense(a,owner,{...body,idempotencyKey:'overdraw',amountPaise:8501}),(e:any)=>e.code==='INSUFFICIENT_DRAWER_CASH');
  assert.equal((await a.queryDocs(C.dailyExpenses)).length,1);
  const ledger=await getFinanceLedger(a,owner);
  assert.ok(ledger.pnl);
  assert.equal(ledger.pnl.operatingExpensesPaise,1500);assert.equal(ledger.pnl.netProfitPaise,-1500);assert.equal(ledger.trial.balanced,true);
  const closed=await closeCanonicalShift(a,outletId,'cashier',{shiftId:shift.id,aggregateCashPaise:8500,countedPettyCashPaise:0},11);
  assert.equal(closed.cashVariancePaise,0);assert.equal((await a.queryDocs(C.journalEntries)).length,1);
});

test('bank registration stores masked metadata without inventing a balance; bank expenses and reports fail closed across tenants and roles',async()=>{
  const a=createInMemoryPbosAdapter();
  const bank=await registerBusinessBankAccount(a,owner,{reference:'fixture-bank',bankName:'Fixture Bank',accountMasked:'****1234'});
  assert.equal('balancePaise' in bank,false);
  await assert.rejects(registerBusinessBankAccount(a,{...owner,role:'administrator'},{reference:'not-permitted',bankName:'Fixture Bank',accountMasked:'****1234'}));
  await assert.rejects(registerBusinessBankAccount(a,owner,{reference:'plain',bankName:'Fixture Bank',accountMasked:'123456789'}));
  const bankExpense={...expense,funding:'BANK' as const,bankAccountId:bank.id,amountPaise:3333};
  const cashier={...owner,role:'cashier',uid:'cashier'};
  await assert.rejects(recordDailyOperatingExpense(a,cashier,bankExpense));await assert.rejects(getFinanceLedger(a,cashier));
  await assert.rejects(recordDailyOperatingExpense(a,{...owner,orgId:12},bankExpense),(e:any)=>e.code==='BANK_ACCOUNT_NOT_FOUND');
  await recordDailyOperatingExpense(a,owner,bankExpense);
  const report=await getFinanceLedger(a,owner);
  assert.ok(report.pnl);
  assert.equal(report.pnl.operatingExpensesPaise,3333);assert.equal(report.pnl.monthlyDepreciationPaise,0);
  assert.equal(report.bankAccounts.length,1);assert.equal('balancePaise' in report.bankAccounts[0],false);
  const other=await getFinanceLedger(a,{...owner,orgId:12});assert.equal(other.journalEntries.length,0);assert.equal(other.bankAccounts.length,0);
  await assert.rejects(recordDailyOperatingExpense(a,owner,{...bankExpense,idempotencyKey:'fraction',amountPaise:0.5}));
  await assert.rejects(recordDailyOperatingExpense(a,owner,{...bankExpense,idempotencyKey:'bad-category',category:'PETTY_CASH_TRANSFER'}));
  await assert.rejects(recordDailyOperatingExpense(a,owner,{...bankExpense,idempotencyKey:'bad-date',businessDate:'2026-02-30'}));
});

async function paidFixture(pending=false){
  const a=createInMemoryPbosAdapter();const state=await getPbosOperationalState(outletId,{adapter:a});
  await openCanonicalShift(a,outletId,'owner',{cashierUid:'cashier',cashierName:'Fixture cashier',deviceId:'ledger-fixture',openingCashPaise:0,openingPettyCashPaise:0,configuredPettyFloatPaise:0},11);
  const checkout={lines:[{sku:'PG-001',qty:1}],orderType:'TAKEAWAY' as const,discountPercent:0,tenders:[]};
  const total=priceCommercialCheckout(state.catalog,checkout,false).totals.totalPaise;
  const created=await recordBillAndRunWorkflows({orgId:11,outletId,createdByUid:'cashier',createdByRole:'cashier',items:checkout.lines,
    paymentMode:'cash',paymentStatus:pending?'pending':'confirmed',idempotencyKey:'ledger-sale',commercial:{...checkout,tenders:[{method:'CASH',amountPaise:total}]},adapter:a});
  return {a,bill:created.bill};
}
test('actual canonical sale, late confirmation and credit note retain organisation on journals and reconcile the report',async()=>{
  const {a,bill}=await paidFixture(true);
  await assert.rejects(confirmBillPayment({billId:bill.billId,outletId,orgId:12,adapter:a}),(e:any)=>e.code==='ORGANISATION_SCOPE_DENIED');
  await confirmBillPayment({billId:bill.billId,outletId,orgId:11,adapter:a});
  const report=await getFinanceLedger(a,owner);
  assert.ok(report.pnl);
  assert.equal(report.pnl.netSalesExclGstPaise,bill.commercialSale!.totalPaise-bill.commercialSale!.taxPaise);
  assert.equal(report.pnl.cogsPaise,bill.commercialSale!.cogsPaise);assert.equal(report.coverage.profitabilityAvailable,true);
  for(const row of report.journalEntries)assert.equal(row.orgId,11);
  await assert.rejects(refundCommercialBill(a,outletId,'owner',{billId:bill.billId,reason:'Fixture return',refundMethod:'CASH'},12));
  await refundCommercialBill(a,outletId,'owner',{billId:bill.billId,reason:'Fixture return',refundMethod:'CASH'},11);
  const returned=await getFinanceLedger(a,owner);
  assert.ok(returned.pnl);
  assert.equal(returned.pnl.netSalesExclGstPaise,0);assert.equal(returned.pnl.cogsPaise,0);assert.equal(returned.pnl.gstCollectedPaise,0);
  assert.equal(returned.coverage.profitabilityAvailable,true);
  assert.equal((await getFinanceLedger(a,owner,{from:'2099-01-01',to:'2099-12-31'})).journalEntries.length,0);
});
test('incomplete costing and missing COGS block profitability; malformed journals fail reconciliation instead of yielding confident totals',async()=>{
  const {a,bill}=await paidFixture();
  await a.setDoc(C.bills,bill.billId,{...bill,costingStatus:'incomplete'});
  const incomplete=await getFinanceLedger(a,owner);assert.equal(incomplete.coverage.profitabilityAvailable,false);assert.equal(incomplete.pnl,null);
  await a.setDoc(C.bills,bill.billId,{...bill,costingStatus:'complete'});
  await a.deleteDoc(C.journalEntries,`je_cogs_${bill.billId}`);
  const missing=await getFinanceLedger(a,owner);assert.notEqual(missing.coverage.cogsVariancePaise,0);assert.equal(missing.coverage.profitabilityAvailable,false);
  const malformed={id:'malformed',orgId:12,outletId,date:today(),lines:[],totalDebitPaise:1,totalCreditPaise:0};
  await a.setDoc(C.journalEntries,'malformed',malformed);
  await getFinanceLedger(a,owner);
  await a.setDoc(C.journalEntries,'malformed',{...malformed,orgId:11});
  await assert.rejects(getFinanceLedger(a,owner),(e:any)=>e.code==='LEDGER_RECONCILIATION_REQUIRED');
});
test('a prepared return retains the actual consumed cost as stock loss in the posted result',async()=>{
  const {a,bill}=await paidFixture();
  await a.setDoc(C.bills,bill.billId,{...bill,commercialSale:{...bill.commercialSale,kdsStatus:'PREPARING'}});
  await refundCommercialBill(a,outletId,'owner',{billId:bill.billId,reason:'Prepared fixture return',refundMethod:'CASH'},11);
  const report=await getFinanceLedger(a,owner);assert.ok(report.pnl);
  assert.equal(report.pnl.netSalesExclGstPaise,0);assert.equal(report.pnl.cogsPaise,bill.commercialSale!.cogsPaise);
  assert.equal(report.pnl.netProfitPaise,-bill.commercialSale!.cogsPaise);assert.equal(report.coverage.profitabilityAvailable,true);
});
test('inconsistent GST component totals and invoice signs block the financial report',async()=>{
  const {a,bill}=await paidFixture();const register=(await a.getDoc<any>(C.gstRegisters,bill.billId))!;
  await a.setDoc(C.gstRegisters,bill.billId,{...register,cgstPaise:register.taxPaise,sgstPaise:1});
  await assert.rejects(getFinanceLedger(a,owner),(e:any)=>e.code==='GST_RECONCILIATION_REQUIRED');
  await a.setDoc(C.gstRegisters,bill.billId,{...register,netPaise:-register.netPaise,taxPaise:-register.taxPaise,totalPaise:-register.totalPaise});
  await assert.rejects(getFinanceLedger(a,owner),(e:any)=>e.code==='GST_RECONCILIATION_REQUIRED');
});
test('paid legacy channel records without canonical postings withhold profit instead of silently omitting sales',async()=>{
  const a=createInMemoryPbosAdapter();await getPbosOperationalState(outletId,{adapter:a});
  await recordBillAndRunWorkflows({orgId:11,outletId,createdByUid:'cashier',createdByRole:'cashier',items:[{sku:'PG-001',qty:1}],
    paymentMode:'cash',paymentStatus:'confirmed',idempotencyKey:'legacy-channel-fixture',adapter:a});
  const report=await getFinanceLedger(a,owner);
  assert.equal(report.coverage.unpostedSales,1);assert.equal(report.coverage.profitabilityAvailable,false);assert.equal(report.pnl,null);
});
test('ledger uses posted depreciation only and exported descriptions cannot execute spreadsheet formulas',async()=>{
  const a=createInMemoryPbosAdapter();const journal=createBalancedJournalEntry({id:'depreciation',branchId:outletId,referenceId:'fixture-depreciation',narration:'=HYPERLINK("bad")',postedBy:'owner',lines:[
    {accountCode:'6600',accountName:'Posted depreciation',debitPaise:500,creditPaise:0},
    {accountCode:'1590',accountName:'Accumulated depreciation',debitPaise:0,creditPaise:500},
  ]});
  await a.setDoc(C.journalEntries,journal.id,{...journal,orgId:11,outletId});
  const report=await getFinanceLedger(a,owner);assert.ok(report.pnl);assert.equal(report.pnl.monthlyDepreciationPaise,500);assert.equal(report.pnl.netProfitPaise,-500);
  const csv=ledgerCsv(report.journalEntries);assert.ok(csv.includes("'=HYPERLINK"));assert.ok(csv.includes('"Debit (paise)"'));
  assert.equal((await a.queryDocs(C.journalEntries)).length,1);
});
test('timestamp period filtering uses the IST business day while preserving the original recorded timestamp in exports',async()=>{
  const a=createInMemoryPbosAdapter();const date='2026-11-29T19:00:00.000Z';
  const row=createBalancedJournalEntry({id:'midnight-fixture',branchId:outletId,referenceId:'midnight',narration:'Business day boundary',postedBy:'owner',lines:[
    {accountCode:'6400',accountName:'Expense',debitPaise:100,creditPaise:0},
    {accountCode:'1030',accountName:'Bank',debitPaise:0,creditPaise:100},
  ]});
  await a.setDoc(C.journalEntries,row.id,{...row,date,orgId:11,outletId});
  const report=await getFinanceLedger(a,owner,{from:'2026-11-30',to:'2026-11-30'});
  assert.equal(report.journalEntries.length,1);assert.ok(report.pnl);assert.equal(report.pnl.operatingExpensesPaise,100);
  assert.equal((await getFinanceLedger(a,owner,{from:'2026-11-29',to:'2026-11-29'})).journalEntries.length,0);
  const csv=ledgerCsv(report.journalEntries);assert.ok(csv.includes('"2026-11-30"'));assert.ok(csv.includes(date));
});
test('petty expense projections link their actual posting journal without overwriting the original voucher date or counting replenishment as an expense',async()=>{
  const a=createInMemoryPbosAdapter();
  const shift=await openCanonicalShift(a,outletId,'owner',{cashierUid:'cashier',cashierName:'Fixture cashier',deviceId:'fixture-terminal',openingCashPaise:10000,openingPettyCashPaise:5000,configuredPettyFloatPaise:5000},11);
  const voucher=await submitPettyExpense(a,outletId,'cashier',{id:'historical-voucher',shiftId:shift.id,category:'ADMIN',payee:'Fixture vendor',description:'Fixture supplies',amountPaise:1500},11);
  await a.setDoc(C.pettyExpenses,voucher.id,{...voucher,createdAt:'2001-01-01T12:00:00.000Z'});
  await decidePettyExpense(a,outletId,'owner',voucher.id,true,11);
  await closeCanonicalShift(a,outletId,'cashier',{shiftId:shift.id,denominations:{500:0,200:0,100:1,50:0,20:0,10:0,coinsPaise:0},countedPettyCashPaise:3500},11);
  const date=istBusinessDateKey(new Date());const report=await getFinanceLedger(a,owner,{from:date,to:date});
  assert.equal(report.dailyExpenses.length,1);assert.equal(report.dailyExpenses[0].businessDate,date);
  assert.equal(report.dailyExpenses[0].createdAt,'2001-01-01T12:00:00.000Z');
  assert.ok(report.pnl);assert.equal(report.pnl.operatingExpensesPaise,1500);
  assert.equal(report.journalEntries.length,2);
});
