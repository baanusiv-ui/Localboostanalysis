import { createBalancedJournalEntry } from '../domain/pos/engines/accountingEngine.ts';
import crypto from 'node:crypto';
import { PBOS_FIRESTORE_COLLECTIONS as C, PbosPersistenceError, type PbosPersistenceAdapter } from './pbos-firestore-store.ts';
import { requirePaise, sumPaise, safeInteger } from './pbos-exact-money.ts';
import { assertFinanceScope, sameScope, type FinanceContext } from './pbos-finance-scope.ts';
export async function recordPettyCashEntry(a:PbosPersistenceAdapter,c:FinanceContext,input:{entryId:string;type:'REPLENISH_TRANSFER'|'PETTY_EXPENSE';amountPaise:number;sourceAccount:string;category?:string;note?:string;shiftId?:string}) {
 assertFinanceScope(c,['owner','manager','accountant']);requirePaise(input.amountPaise);
 if(!input.amountPaise||!['REPLENISH_TRANSFER','PETTY_EXPENSE'].includes(input.type)||!input.entryId||!['1010','1030','1020'].includes(input.sourceAccount)||(input.type==='PETTY_EXPENSE'&&input.sourceAccount!=='1020')||(input.type==='REPLENISH_TRANSFER'&&input.sourceAccount==='1020')) throw new PbosPersistenceError('INVALID_PETTY_ENTRY','Invalid petty cash entry',422);
 const id=crypto.createHash('sha256').update(JSON.stringify([c.orgId,c.outletId,input.entryId])).digest('hex');
 return a.runTransaction(async tx=>{
 const prior=await tx.get<any>(C.pettyCashEntries,id);if(prior) throw new PbosPersistenceError('DUPLICATE_PETTY_ENTRY','Entry already recorded',409);
 const shift = input.shiftId || input.sourceAccount === '1010' ? await tx.get<any>(C.cashierShifts,input.shiftId||'missing') : null;
 if((input.shiftId||input.sourceAccount==='1010')&&(!sameScope(shift,c)||shift.status!=='OPEN'))throw new PbosPersistenceError('INVALID_SHIFT','Open scoped shift required',409);
 const rows=(await tx.list<any>(C.pettyCashEntries,{field:'outletId',value:c.outletId})).map(x=>x.data).filter(x=>sameScope(x,c));
 const row={orgId:c.orgId,outletId:c.outletId,type:input.type,amountPaise:input.amountPaise,sourceAccount:input.sourceAccount,category:input.category||'',note:input.note||'',shiftId:input.shiftId||null,createdBy:c.uid,createdAt:new Date().toISOString()};
 const all=[...rows,row];const totalExpensesPaise=sumPaise(all.filter(x=>x.type==='PETTY_EXPENSE').map(x=>x.amountPaise));const replenished=sumPaise(all.filter(x=>x.type==='REPLENISH_TRANSFER').map(x=>x.amountPaise));if(totalExpensesPaise>replenished)throw new PbosPersistenceError('INSUFFICIENT_PETTY_CASH','Insufficient petty cash',409);
 const transfer=input.type==='REPLENISH_TRANSFER';
 const journal=createBalancedJournalEntry({id:'petty_'+id,branchId:c.outletId,referenceId:id,narration:input.type,postedBy:c.uid,lines:[{accountCode:transfer?'1020':'6400',accountName:transfer?'Petty Cash':'Operating Expenses',debitPaise:input.amountPaise,creditPaise:0},{accountCode:input.sourceAccount,accountName:input.sourceAccount==='1010'?'Sales Drawer':input.sourceAccount==='1030'?'Business Bank':'Petty Cash',debitPaise:0,creditPaise:input.amountPaise}]});
 tx.create(C.journalEntries,journal.id,{...journal,orgId:c.orgId,outletId:c.outletId});tx.create(C.pettyCashEntries,id,row);
 if(shift)tx.set(C.cashierShifts,input.shiftId!,{...shift,ledgerRevision:(shift.ledgerRevision||0)+1});
 return {entryId:id,...row,totalExpensesPaise,balancePaise:replenished-totalExpensesPaise};
 });
}

import { DEFAULT_CHART_OF_ACCOUNTS, computeTrialBalance } from '../domain/pos/engines/accountingEngine.ts';
import type { JournalEntry } from '../domain/pos/types/domain.ts';
export interface ScopedFinancialStatementsFilter extends FinanceContext { startDate?: string; endDate?: string }
export async function getGeneralLedger(
  adapter: PbosPersistenceAdapter,
  filter: ScopedFinancialStatementsFilter
) {
  assertFinanceScope(filter, ['owner','manager','accountant']);
  const cleanOutlet = filter.outletId;
  const journalDocs = await adapter.queryDocs<JournalEntry>(
    C.journalEntries,
    cleanOutlet && cleanOutlet !== 'all' ? { field: 'outletId', value: cleanOutlet } : undefined
  );

  let entries = journalDocs.map((d) => d.data).filter(e => sameScope(e, filter));
  if (filter.startDate) {
    entries = entries.filter((e) => e.date >= filter.startDate!);
  }
  if (filter.endDate) {
    entries = entries.filter((e) => e.date <= filter.endDate!);
  }
  entries.sort((a, b) => Date.parse(a.date || '') - Date.parse(b.date || ''));

  // Account Balances
  const accountBalances = new Map<
    string,
    { code: string; name: string; debitPaise: number; creditPaise: number; balancePaise: number; entryCount: number }
  >();

  for (const acct of DEFAULT_CHART_OF_ACCOUNTS) {
    accountBalances.set(acct.code, {
      code: acct.code,
      name: acct.name,
      debitPaise: 0,
      creditPaise: 0,
      balancePaise: 0,
      entryCount: 0,
    });
  }

  for (const entry of entries) {
    for (const line of entry.lines) {
      let acct = accountBalances.get(line.accountCode);
      if (!acct) {
        acct = {
          code: line.accountCode,
          name: line.accountName,
          debitPaise: 0,
          creditPaise: 0,
          balancePaise: 0,
          entryCount: 0,
        };
        accountBalances.set(line.accountCode, acct);
      }
      acct.debitPaise += line.debitPaise;
      acct.creditPaise += line.creditPaise;
      acct.entryCount += 1;
      // Normal balance: Asset, Expense, COGS -> Debit - Credit; Liability, Equity, Revenue -> Credit - Debit
      const isDebitNormal = ['1', '5', '6'].includes(line.accountCode.charAt(0));
      acct.balancePaise = isDebitNormal ? acct.debitPaise - acct.creditPaise : acct.creditPaise - acct.debitPaise;
    }
  }

  const trialBalance = computeTrialBalance(entries);

  return {
    accounts: Array.from(accountBalances.values()).sort((a, b) => a.code.localeCompare(b.code)),
    journalEntries: entries,
    trialBalance,
    totalEntries: entries.length,
  };
}

/**
 * Generate Complete Financial Statements (Trial Balance, P&L, Balance Sheet, Cash Flow).
 */
export async function getFinancialStatements(
  adapter: PbosPersistenceAdapter,
  filter: ScopedFinancialStatementsFilter
) {
  const gl = await getGeneralLedger(adapter, filter);
  const accountsByCode = new Map(gl.accounts.map((a) => [a.code, a]));

  const getBalance = (code: string) => accountsByCode.get(code)?.balancePaise ?? 0;
  const getDebit = (code: string) => accountsByCode.get(code)?.debitPaise ?? 0;
  const getCredit = (code: string) => accountsByCode.get(code)?.creditPaise ?? 0;

  // 1. Profit and Loss Statement
  const revenuePaise = getCredit('4000') - getDebit('4000') + getCredit('4900') - getDebit('4900');
  const cogsPaise = getDebit('5000') - getCredit('5000');
  const wastageLossPaise = getDebit('5100') - getCredit('5100');
  const totalCogsPaise = cogsPaise + wastageLossPaise;
  const grossProfitPaise = revenuePaise - totalCogsPaise;

  const salariesPaise = getDebit('6100') - getCredit('6100');
  const rentPaise = getDebit('6200') - getCredit('6200');
  const utilitiesPaise = getDebit('6300') - getCredit('6300');
  const maintenancePaise = getDebit('6400') - getCredit('6400') + getDebit('6700') - getCredit('6700');
  const marketingPaise = getDebit('6500') - getCredit('6500');
  const depreciationPaise = getDebit('6600') - getCredit('6600');
  const shortagePaise = getDebit('6900') - getCredit('6900');
  const totalOperatingExpensesPaise =
    salariesPaise + rentPaise + utilitiesPaise + maintenancePaise + marketingPaise + shortagePaise;

  const ebitdaPaise = grossProfitPaise - totalOperatingExpensesPaise;
  const netProfitPaise = ebitdaPaise - depreciationPaise;

  // 2. Balance Sheet
  // Current Assets
  const cashSalesDrawerPaise = getBalance('1010');
  const pettyCashFloatPaise = getBalance('1020');
  const bankAccountPaise = getBalance('1030');
  const clearingReceivablePaise = getBalance('1040');
  const inventoryStockPaise = getBalance('1200');
  const semiFinishedStockPaise = getBalance('1210');
  const totalCurrentAssetsPaise =
    cashSalesDrawerPaise +
    pettyCashFloatPaise +
    bankAccountPaise +
    clearingReceivablePaise +
    inventoryStockPaise +
    semiFinishedStockPaise;

  // Non-Current Assets
  const fixedAssetsPaise = getDebit('1500') - getCredit('1500');
  const accumulatedDepreciationPaise = getCredit('1590') - getDebit('1590');
  const netFixedAssetsPaise = fixedAssetsPaise - accumulatedDepreciationPaise;
  const totalAssetsPaise = totalCurrentAssetsPaise + netFixedAssetsPaise;

  // Liabilities
  const gstPayablePaise = getCredit('2100') - getDebit('2100');
  const accountsPayablePaise = getCredit('2200') - getDebit('2200');
  const loansPayablePaise = getCredit('2300') - getDebit('2300');
  const totalLiabilitiesPaise = gstPayablePaise + accountsPayablePaise + loansPayablePaise;

  // Equity
  const capitalPaise = getCredit('3000') - getDebit('3000');
  const retainedEarningsPaise = (getCredit('3100') - getDebit('3100')) + netProfitPaise;
  const totalEquityPaise = capitalPaise + retainedEarningsPaise;

  // 3. Cash Flow Statement
  const cashFromOperationsPaise = netProfitPaise + depreciationPaise - (clearingReceivablePaise + inventoryStockPaise - accountsPayablePaise - gstPayablePaise);
  const cashFromInvestingPaise = -fixedAssetsPaise;
  const cashFromFinancingPaise = capitalPaise + loansPayablePaise;
  const netCashFlowPaise = cashFromOperationsPaise + cashFromInvestingPaise + cashFromFinancingPaise;

  return {
    period: {
      startDate: filter.startDate || 'All Time',
      endDate: filter.endDate || new Date().toISOString().slice(0, 10),
      outletId: filter.outletId || 'all',
    },
    trialBalance: gl.trialBalance,
    profitAndLoss: {
      revenuePaise,
      cogsPaise: totalCogsPaise,
      grossProfitPaise,
      grossMarginPct: revenuePaise > 0 ? Number(((grossProfitPaise / revenuePaise) * 100).toFixed(2)) : 0,
      operatingExpenses: {
        salariesPaise,
        rentPaise,
        utilitiesPaise,
        maintenancePaise,
        marketingPaise,
        shortagePaise,
        totalPaise: totalOperatingExpensesPaise,
      },
      ebitdaPaise,
      depreciationPaise,
      netProfitPaise,
      netMarginPct: revenuePaise > 0 ? Number(((netProfitPaise / revenuePaise) * 100).toFixed(2)) : 0,
    },
    balanceSheet: {
      currentAssets: {
        cashSalesDrawerPaise,
        pettyCashFloatPaise,
        bankAccountPaise,
        clearingReceivablePaise,
        inventoryStockPaise,
        semiFinishedStockPaise,
        totalPaise: totalCurrentAssetsPaise,
      },
      nonCurrentAssets: {
        fixedAssetsPaise,
        accumulatedDepreciationPaise,
        netFixedAssetsPaise,
      },
      totalAssetsPaise,
      liabilities: {
        gstPayablePaise,
        accountsPayablePaise,
        loansPayablePaise,
        totalPaise: totalLiabilitiesPaise,
      },
      equity: {
        capitalPaise,
        retainedEarningsPaise,
        totalPaise: totalEquityPaise,
      },
      balanced: totalAssetsPaise === totalLiabilitiesPaise + totalEquityPaise,
    },
    cashFlow: {
      cashFromOperationsPaise,
      cashFromInvestingPaise,
      cashFromFinancingPaise,
      netCashFlowPaise,
    },
  };
}


/** Internal GST register summary, not a statutory filing or inferred HSN classification. */
export async function getGstComplianceReport(a:PbosPersistenceAdapter,c:ScopedFinancialStatementsFilter) {
 assertFinanceScope(c,['owner','manager','accountant']);
 const fail=():never=>{throw new PbosPersistenceError('GST_RECONCILIATION_REQUIRED','Recorded GST components require reconciliation.',409);};
 const validDate=(x:string)=>/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
 if((c.startDate&&!validDate(c.startDate))||(c.endDate&&!validDate(c.endDate))||(c.startDate&&c.endDate&&c.startDate>c.endDate))throw new PbosPersistenceError('INVALID_PERIOD','Invalid GST reporting period.',422);
 const rows=(await a.queryDocs<any>(C.gstRegisters,{field:'outletId',value:c.outletId})).map(x=>x.data).filter(x=>sameScope(x,c));
 const registers=rows.filter(x=>{if(typeof x.createdAt!=='string'||!Number.isFinite(Date.parse(x.createdAt)))fail();const day=new Date(Date.parse(x.createdAt)+19800000).toISOString().slice(0,10);return (!c.startDate||day>=c.startDate)&&(!c.endDate||day<=c.endDate);});
 let net=0n,cgst=0n,sgst=0n,total=0n,invoices=0,credits=0;
 for(const x of registers){
  if(!['invoice','credit_note'].includes(x.kind)||![x.netPaise,x.taxPaise,x.totalPaise,x.cgstPaise,x.sgstPaise].every(Number.isSafeInteger))fail();
  const n=BigInt(x.netPaise),t=BigInt(x.taxPaise),v=BigInt(x.totalPaise),cg=BigInt(x.cgstPaise),sg=BigInt(x.sgstPaise);
  if(n+t!==v||cg+sg!==t||(x.kind==='invoice'?[n,t,v,cg,sg].some(y=>y<0n):[n,t,v,cg,sg].some(y=>y>0n)))fail();
  if(x.kind==='invoice')invoices++;else credits++;
  net+=n;cgst+=cg;sgst+=sg;total+=v;
 }
 registers.sort((x,y)=>x.createdAt.localeCompare(y.createdAt));
 const gstr1={invoiceCount:invoices,creditNotesCount:credits,totalTaxableValuePaise:safeInteger(net),totalCgstPaise:safeInteger(cgst),totalSgstPaise:safeInteger(sgst),totalTaxPaise:safeInteger(cgst+sgst),totalInvoiceValuePaise:safeInteger(total),hsnSummary:[],classificationStatus:'UNVERIFIED' as const};
 return {outletId:c.outletId,orgId:c.orgId,registers,gstr1,gstr3b:{taxableSuppliesPaise:gstr1.totalTaxableValuePaise,cgstPayablePaise:gstr1.totalCgstPaise,sgstPayablePaise:gstr1.totalSgstPaise,totalTaxPayablePaise:gstr1.totalTaxPaise},filingReady:false};
}

/** CSV export of already authorized report data. Monetary cells are exact signed paise. */
export function generateFinanceCsvExport(type:'gstr1'|'trial_balance'|'expenses'|'general_ledger',data:any):string {
 const cell=(v:unknown)=>{let t=String(v??'');if(/^[\s]*[=+\-@]/.test(t))t="'"+t;return /[",\r\n]/.test(t)?'"'+t.replace(/"/g,'""')+'"':t;};
 const money=(v:number)=>{if(!Number.isSafeInteger(v))throw new PbosPersistenceError('INVALID_PAISE','Export requires exact integer paise.',422);const n=BigInt(v),a=n<0n?-n:n;return (n<0n?'-':'')+String(a/100n)+'.'+String(a%100n).padStart(2,'0');};
 const line=(...v:string[])=>v.join(',');
 if(type==='gstr1')return ['Invoice Number,Date,Kind,Taxable Value (INR),CGST (INR),SGST (INR),Total Value (INR)',...data.registers.map((r:any)=>line(cell(r.billNumber||r.billId),cell(r.createdAt),cell(r.kind),money(r.netPaise),money(r.cgstPaise),money(r.sgstPaise),money(r.totalPaise)))].join('\n');
 if(type==='trial_balance')return ['Account Code,Account Name,Debit (INR),Credit (INR)',...data.trialBalance.rows.map((r:any)=>line(cell(r.code),cell(r.name),money(r.debitPaise),money(r.creditPaise))),line('TOTAL','Total Balance',money(data.trialBalance.totalDebitPaise),money(data.trialBalance.totalCreditPaise))].join('\n');
 if(type==='expenses')return ['Expense ID,Date,Category,Payee,Description,Amount (INR),Approved By',...(data.expenses||data.dailyExpenses||[]).map((r:any)=>line(cell(r.id),cell(r.businessDate||r.createdAt),cell(r.category),cell(r.payee),cell(r.description),money(r.amountPaise),cell(r.approvedBy)))].join('\n');
 return ['Date,Entry ID,Reference,Narration,Account Code,Account Name,Debit (INR),Credit (INR),Posted By',...data.journalEntries.flatMap((j:any)=>j.lines.map((l:any)=>line(cell(j.date),cell(j.id),cell(j.referenceId),cell(j.narration),cell(l.accountCode),cell(l.accountName),money(l.debitPaise),money(l.creditPaise),cell(j.postedBy))))].join('\n');
}
