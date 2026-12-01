import { isExactDigitalSettlementJournal } from './pbos-receivable-settlement.ts';
import { readShiftDrawerCash } from './pbos-shift-drawer.ts';
import crypto from 'node:crypto';
import { createBalancedJournalEntry, computeTrialBalance } from '../domain/pos/engines/accountingEngine.ts';
import type { DailyExpense, JournalEntry } from '../domain/pos/types/domain.ts';
import { PBOS_FIRESTORE_COLLECTIONS as C, PbosPersistenceError, type PbosPersistenceAdapter } from './pbos-firestore-store.ts';
import { assertFinanceScope, sameScope, type FinanceContext } from './pbos-finance-scope.ts';
import { requirePaise, safeInteger, sumPaise } from './pbos-exact-money.ts';
import { normalizeCanonicalShift, cashierShiftKey } from './pbos-shift-accounting.ts';
import type { PbosBillRecord } from './pbos-internal-workflows.ts';
import { istBusinessDateKey } from '../domain/pos/utils/formatters.ts';

const readRoles = ['owner','administrator','manager','accountant'];
const expenseAccounts: Partial<Record<DailyExpense['category'], string>> = {
  SALARIES: '6100', RENT: '6200', ELECTRICITY: '6300', WATER: '6300', GAS: '6300',
  MARKETING: '6500', DELIVERY_COMMISSION: '6500', GATEWAY_CHARGES: '6500',
  REPAIRS: '6400', HOUSEKEEPING: '6400', LICENCES: '6700', ADMIN: '6700',
};
function fail(code: string, message: string, status = 409): never { throw new PbosPersistenceError(code, message, status); }
function day(value: unknown, code = 'INVALID_DATE'): string {
  const key = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !Number.isFinite(Date.parse(key)) || new Date(key).toISOString().slice(0,10) !== key) fail(code, 'A valid YYYY-MM-DD business date is required; reconcile invalid posted dates.', code === 'INVALID_DATE' ? 422 : 409);
  return key;
}
function integer(value: number): bigint {
  if (!Number.isSafeInteger(value)) fail('LEDGER_RECONCILIATION_REQUIRED', 'Ledger contains an invalid paise amount.');
  return BigInt(value);
}
function checked(value: bigint) {
  try { return safeInteger(value); } catch { return fail('LEDGER_AMOUNT_OVERFLOW', 'Ledger range exceeds safe integer paise; select a smaller period.'); }
}
type ScopedJournal = JournalEntry & { orgId: number; outletId: string };
export interface LedgerProfitLoss {
  grossSalesPaise: number; discountsPaise: number; gstCollectedPaise: number;
  netSalesExclGstPaise: number; cogsPaise: number; grossProfitPaise: number; grossMarginPct: number | null;
  operatingExpensesPaise: number; otherIncomePaise: number; ebitdaPaise: number;
  monthlyDepreciationPaise: number; interestExpensePaise: number; netProfitPaise: number; netMarginPct: number | null;
}

/** Period return on posted capital movements; not an annualised or average-equity ratio. */
export function postedCapitalMetrics(equity: bigint, debt: bigint, profit: bigint | null) {
  const ratio = (n: bigint | null, denominator: bigint, scale: bigint) => {
    if (n === null || denominator <= 0n) return null;
    const magnitude = n < 0n ? -n : n;
    return checked((n < 0n ? -1n : 1n) * ((magnitude * scale + denominator / 2n) / denominator)) / 100;
  };
  return { equityPaise: checked(equity), debtPaise: checked(debt),
    roiPercent: debt < 0n || equity <= 0n ? null : ratio(profit,equity+debt,10000n),
    roePercent: ratio(profit,equity,10000n),
    debtToEquity: debt < 0n ? null : ratio(debt,equity,100n),
    basis: 'period profit / closing posted equity and loan balances; not annualised' };
}

/** Read-time projection of the single journal ledger; no duplicate transaction/analytics store. */
export async function getFinanceLedger(a: PbosPersistenceAdapter, c: FinanceContext, period: { from?: string; to?: string } = {}) {
  assertFinanceScope(c, readRoles);
  const from = period.from ? day(period.from) : null; const to = period.to ? day(period.to) : null;
  if (from && to && from > to) fail('INVALID_PERIOD', 'Start date must precede end date.', 422);
  const inPeriod = (date: string) => (!from || date >= from) && (!to || date <= to);
  return a.runTransaction(async tx => {
    const all = (await tx.list<ScopedJournal>(C.journalEntries, { field: 'outletId', value: c.outletId })).filter(r => sameScope(r.data,c));
    const journalEntries: ScopedJournal[] = [];
    let totalDebit = 0n; let totalCredit = 0n;
    for (const { id, data: entry } of all) {
      if (entry.id !== id) fail('LEDGER_RECONCILIATION_REQUIRED', 'Journal identity differs from its immutable document ID.');
      const date = day(istBusinessDateKey(String(entry.date || '')), 'LEDGER_RECONCILIATION_REQUIRED');
      if (!inPeriod(date)) continue;
      if (!entry.id || !Array.isArray(entry.lines) || !entry.lines.length || typeof entry.narration!=='string' || typeof entry.referenceId!=='string' || typeof entry.postedBy!=='string') fail('LEDGER_RECONCILIATION_REQUIRED', 'Journal identity or lines require reconciliation.');
      let debit = 0n; let credit = 0n;
      for (const line of entry.lines) {
        const d = integer(line.debitPaise); const k = integer(line.creditPaise);
        if (d < 0n || k < 0n || (d > 0n && k > 0n) || typeof line.accountCode !== 'string' || !/^\d{4}$/.test(line.accountCode) || typeof line.accountName!=='string') fail('LEDGER_RECONCILIATION_REQUIRED', `Journal ${entry.id} has invalid debit/credit lines.`);
        debit += d; credit += k;
      }
      if (debit <= 0n || debit !== credit || debit !== integer(entry.totalDebitPaise) || credit !== integer(entry.totalCreditPaise)) fail('LEDGER_RECONCILIATION_REQUIRED', `Journal ${entry.id} does not balance.`);
      totalDebit += debit; totalCredit += credit; journalEntries.push(entry);
    }
    checked(totalDebit); checked(totalCredit);
    journalEntries.sort((x,y) => x.date.localeCompare(y.date) || x.id.localeCompare(y.id));
    const registers = (await tx.list<any>(C.gstRegisters, { field: 'outletId', value: c.outletId })).map(r => r.data)
      .filter(r => sameScope(r,c) && ['invoice','credit_note'].includes(r.kind) && inPeriod(day(istBusinessDateKey(String(r.createdAt || '')), 'GST_RECONCILIATION_REQUIRED')));
    const bills = (await tx.list<PbosBillRecord>(C.bills, { field: 'outletId', value: c.outletId })).map(r => r.data).filter(r => sameScope(r,c));
    const journalById = new Map(all.map(r=>[r.id,r.data]));
    const expenses = (await tx.list<DailyExpense & { orgId: number; outletId: string; businessDate?: string; journalId?: string }>(C.dailyExpenses, { field: 'outletId', value: c.outletId })).map(r => r.data)
      .filter(r=>sameScope(r,c)).map(r=>{
        const journalId=r.journalId || r.id;const journal=journalById.get(journalId);
        if(!journal)fail('EXPENSE_RECONCILIATION_REQUIRED',`Expense ${r.id} is missing its scoped posting journal.`);
        return {...r,journalId,businessDate:day(r.businessDate || istBusinessDateKey(journal.date),'LEDGER_RECONCILIATION_REQUIRED')};
      }).filter(r=>inPeriod(r.businessDate));
    const bankAccounts = (await tx.list<any>(C.bankAccounts,{field:'outletId',value:c.outletId})).filter(r=>sameScope(r.data,c))
      .map(r=>({id:r.id,bankName:String(r.data.bankName||''),accountMasked:String(r.data.accountMasked||'')}));
    const shiftRows = (await tx.list<any>(C.shifts,{field:'outletId',value:c.outletId})).filter(r=>sameScope(r.data,c));
    const shiftById = new Map(shiftRows.map(r=>[r.id,r.data]));
    const openShifts = shiftRows.filter(r=>r.data.status==='OPEN' && shiftById.get(cashierShiftKey(c.outletId,r.data.cashierUid||r.data.cashierId,c.orgId))?.shiftId===r.id)
      .map(r=>({id:r.id,cashierUid:String(r.data.cashierUid||r.data.cashierId||''),cashierName:String(r.data.cashierName||'')}));
    const byBill = new Map(bills.map(b => [b.billId,b]));
    const invoiceIds = new Set(registers.filter(r=>r.kind==='invoice').map(r=>r.billId));
    const creditIds = new Set(registers.filter(r=>r.kind==='credit_note').map(r=>r.billId));
    const postedCredit = (b:PbosBillRecord) => isPostedCreditInvoice(b,journalById.get(b.creditAuthorization?.journalId || ''));
    const recognized = (b:PbosBillRecord) => ['confirmed','refunded'].includes(b.paymentStatus) || postedCredit(b);
    let unpostedSales = 0; let unpostedRefunds = 0;
    for(const bill of bills.filter(b=>recognized(b)||Boolean(b.creditAuthorization))){
      const recognitionDate=bill.confirmedAt || bill.createdAt;
      if(!recognitionDate || inPeriod(day(istBusinessDateKey(recognitionDate),'LEDGER_RECONCILIATION_REQUIRED'))){if(!invoiceIds.has(bill.billId)||!recognized(bill))unpostedSales++;}
      if(bill.paymentStatus==='refunded'){
        const refundDate=bill.commercialSale?.refundedAt;
        if(!refundDate || inPeriod(day(istBusinessDateKey(refundDate),'LEDGER_RECONCILIATION_REQUIRED'))){if(!creditIds.has(bill.billId))unpostedRefunds++;}
      }
    }
    let billed = 0n; let gst = 0n; let taxable = 0n; let discounts = 0n; let expectedCogs = 0n; let incompleteCosting = 0;
    for (const row of registers) {
      const net = integer(row.netPaise), tax = integer(row.taxPaise), total = integer(row.totalPaise);
      if (net + tax !== total) fail('GST_RECONCILIATION_REQUIRED', 'GST register net plus tax does not equal the invoice total.');
      if((row.kind==='invoice'&&[net,tax,total].some(v=>v<0n))||(row.kind==='credit_note'&&[net,tax,total].some(v=>v>0n)))fail('GST_RECONCILIATION_REQUIRED','GST register signs do not match the invoice or credit note.');
      if((row.cgstPaise!==undefined||row.sgstPaise!==undefined) && (integer(row.cgstPaise)+integer(row.sgstPaise)!==tax))fail('GST_RECONCILIATION_REQUIRED','GST components do not equal total recorded tax.');
      billed += total; gst += tax; taxable += net;
      const bill = byBill.get(row.billId);
      if (!bill?.commercialSale || bill.costingStatus !== 'complete' || !recognized(bill)) incompleteCosting++;
      if (bill?.commercialSale) {
        const sign = row.kind === 'credit_note' ? -1n : 1n;
        discounts += requirePaise(bill.commercialSale.discountPaise) * sign;
        expectedCogs += requirePaise(bill.commercialSale.cogsPaise) * sign;
      }
    }
    const balance = (test: (code: string) => boolean) => journalEntries.reduce((sum,j) => sum + j.lines.reduce((n,l) => test(l.accountCode) ? n + integer(l.debitPaise) - integer(l.creditPaise) : n, 0n),0n);
    const sales = -balance(code => code === '4000'); const cogs = balance(code => code.startsWith('5'));
    const operating = balance(code => code.startsWith('6') && code !== '6600' && code !== '6750'); const interest = balance(code => code === '6750'); const depreciation = balance(code => code === '6600');
    const other = -balance(code => code.startsWith('4') && code !== '4000');
    const grossProfit = sales - cogs; const ebitda = grossProfit - operating + other; const netProfit = ebitda - depreciation - interest;
    const pct = (n: bigint, d: bigint) => d > 0n ? checked((n < 0n ? -1n : 1n) * (((n < 0n ? -n : n) * 1000n + d / 2n) / d)) / 10 : null;
    const pnl: LedgerProfitLoss = { grossSalesPaise: checked(billed), discountsPaise: checked(discounts), gstCollectedPaise: checked(gst),
      netSalesExclGstPaise: checked(sales), cogsPaise: checked(cogs), grossProfitPaise: checked(grossProfit), grossMarginPct: pct(grossProfit,sales),
      operatingExpensesPaise: checked(operating), otherIncomePaise: checked(other), ebitdaPaise: checked(ebitda),
      monthlyDepreciationPaise: checked(depreciation), interestExpensePaise: checked(interest), netProfitPaise: checked(netProfit), netMarginPct: pct(netProfit,sales) };
    const profitabilityAvailable = incompleteCosting === 0 && unpostedSales === 0 && unpostedRefunds === 0 && sales === taxable && balance(code=>code==='5000') === expectedCogs;
    // Capital balances include postings before the selected profit period.
    // Validate those entries through the same ledger checks before exposing ratios.
    let closingEquity = 0n; let closingDebt = 0n; let capitalHistoryValid = true;
    for (const {id,data:entry} of all) {
      const date = day(istBusinessDateKey(String(entry.date || '')), 'LEDGER_RECONCILIATION_REQUIRED');
      if (to && date > to) continue;
      if (entry.id !== id || !Array.isArray(entry.lines) || !entry.lines.length) { capitalHistoryValid=false; break; }
      let debit=0n, credit=0n;
      for (const l of entry.lines) {
        const d=integer(l.debitPaise), k=integer(l.creditPaise);
        if(d<0n || k<0n || (d>0n && k>0n)) capitalHistoryValid=false;
        debit+=d; credit+=k;
        if(l.accountCode==='3000'||l.accountCode==='3100') closingEquity+=k-d;
        if(l.accountCode==='2300') closingDebt+=k-d;
      }
      if(debit<=0n||debit!==credit||debit!==integer(entry.totalDebitPaise)||credit!==integer(entry.totalCreditPaise)) capitalHistoryValid=false;
    }
    const settlementRecords=(await tx.list<any>(C.idempotency,{field:'outletId',value:c.outletId})).filter(r=>sameScope(r.data,c)&&r.id.startsWith('receivable_'));
    const reconciliation=reconcileCreditHistory(bills,all,settlementRecords);
    const creditCollections=journalEntries.filter(j=>j.id.startsWith('receivable_'));
    const receivablesAnalytics={
      periodRecognizedNetRevenuePaise:profitabilityAvailable?checked(sales):null,
      periodPostedDigitalCreditCollectionsPaise:reconciliation.valid?checked(creditCollections.reduce((sum,j)=>sum+BigInt(j.totalDebitPaise),0n)):null,
      currentRecordedCreditOutstandingPaise:reconciliation.valid?checked(reconciliation.outstanding):null,
      reconciliationStatus:reconciliation.valid?'RECONCILED':'RECONCILIATION_REQUIRED',
      basis:'Scoped historical account 1100 and settlement record reconciliation; current outstanding, not historical as-of or bank-verified.'
    };
    const investmentMetrics = capitalHistoryValid ? postedCapitalMetrics(closingEquity,closingDebt,profitabilityAvailable ? netProfit : null) : null;
    return { receivablesAnalytics, investmentMetrics, scope: { orgId: c.orgId, outletId: c.outletId, from, to, timeZone:'Asia/Kolkata' }, journalEntries, dailyExpenses: expenses, bankAccounts, openShifts,
      trial: computeTrialBalance(journalEntries), pnl: profitabilityAvailable ? pnl : null,
      coverage: { scope: 'organisation-scoped posted records only', incompleteCosting, unpostedSales, unpostedRefunds, salesRegisterVariancePaise: checked(sales-taxable),
        cogsVariancePaise: checked(balance(code=>code==='5000')-expectedCogs),
        profitabilityAvailable }, generatedAt: new Date().toISOString() };
  });
}

export interface DailyExpenseInput {
  idempotencyKey: string; category: DailyExpense['category']; payee: string; description: string;
  amountPaise: number; businessDate: string; funding: 'CASH' | 'BANK'; bankAccountId?: string; shiftId?: string;
}
export async function recordDailyOperatingExpense(a: PbosPersistenceAdapter, c: FinanceContext, input: DailyExpenseInput) {
  assertFinanceScope(c, readRoles);
  if(!input || typeof input!=='object')fail('INVALID_EXPENSE','Expense details are required.',422);
  const code = typeof input.category==='string' && Object.hasOwn(expenseAccounts,input.category) ? expenseAccounts[input.category] : undefined;
  if (!code || !['CASH','BANK'].includes(input.funding) || !Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0 ||
      typeof input.idempotencyKey!=='string' || !/^[a-zA-Z0-9_.:-]{1,128}$/.test(input.idempotencyKey) || typeof input.payee !== 'string' || !input.payee.trim() || typeof input.description !== 'string' || !input.description.trim()) fail('INVALID_EXPENSE', 'Expense requires category, payee, description, funding and positive integer paise.', 422);
  const businessDate = day(input.businessDate);
  const normalized = { category: input.category, payee: input.payee.trim().slice(0,200), description: input.description.trim().slice(0,1000),
    amountPaise: input.amountPaise, businessDate, funding: input.funding, bankAccountId: input.funding === 'BANK' ? String(input.bankAccountId || '') : null,
    shiftId: input.funding === 'CASH' ? String(input.shiftId || '') : null };
  const id = crypto.createHash('sha256').update(JSON.stringify([c.orgId,c.outletId,input.idempotencyKey])).digest('hex');
  const fingerprint = crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
  return a.runTransaction(async tx => {
    const prior = await tx.get<any>(C.dailyExpenses,id);
    if (prior) { if (!sameScope(prior,c) || prior.fingerprint !== fingerprint) fail('EXPENSE_CONFLICT', 'Expense key already has different values.'); return prior; }
    let shift: any = null;
    if (input.funding === 'BANK') {
      if (!normalized.bankAccountId) fail('BANK_ACCOUNT_REQUIRED', 'Choose a registered bank account.', 422);
      const bank = await tx.get<any>(C.bankAccounts,normalized.bankAccountId);
      if (!sameScope(bank,c)) fail('BANK_ACCOUNT_NOT_FOUND', 'Bank account is not registered at this outlet.', 404);
    } else {
      const raw = normalized.shiftId ? await tx.get<any>(C.shifts,normalized.shiftId) : null;
      if (!sameScope(raw,c) || raw.status !== 'OPEN') fail('OPEN_SHIFT_REQUIRED', 'Cash expenses require the actual open drawer shift.');
      shift = normalizeCanonicalShift(raw);
      const pointer=await tx.get<any>(C.activeShifts,cashierShiftKey(c.outletId,shift.cashierUid,c.orgId));
      if(shift.id!==normalized.shiftId || pointer?.shiftId!==shift.id)fail('SHIFT_STATE_CONFLICT','Drawer identity requires reconciliation before recording a payment.');
      const drawer = await readShiftDrawerCash(tx,shift);
      const available = BigInt(drawer.availablePaise);
      if (requirePaise(input.amountPaise)>available) fail('INSUFFICIENT_DRAWER_CASH','Expense exceeds the recorded cash available in this drawer.');
    }
    const createdAt = new Date().toISOString(); const fundingAccountCode = input.funding === 'CASH' ? '1010' : '1030';
    const journal = createBalancedJournalEntry({ id: `expense_${id}`, branchId: c.outletId, referenceId: id,
      narration: normalized.description, postedBy: c.uid, lines: [
        { accountCode: code, accountName: normalized.category, debitPaise: input.amountPaise, creditPaise: 0 },
        { accountCode: fundingAccountCode, accountName: input.funding === 'CASH' ? 'Sales drawer' : 'Business bank account', debitPaise: 0, creditPaise: input.amountPaise },
      ] });
    const record = { ...normalized, id, branchId: c.outletId, orgId: c.orgId, outletId: c.outletId, fundingAccountCode,
      approvedBy: c.uid, createdAt, fingerprint, journalId: journal.id, status: 'POSTED' };
    tx.create(C.dailyExpenses,id,record); tx.create(C.journalEntries,journal.id,{...journal,date:businessDate,orgId:c.orgId,outletId:c.outletId});
    if (shift) tx.set(C.shifts,shift.id,{...shift,ledgerRevision:(shift.ledgerRevision||0)+1});
    tx.create(C.internalEvents,`expense_${id}`,{executionId:`expense_${id}`,orgId:c.orgId,outletId:c.outletId,eventType:'expense_posted',
      workflow:'expense_to_accounting',idempotencyKey:input.idempotencyKey,status:'completed',attempts:1,summary:'Daily expense and balanced journal committed.',
      relatedEntityId:id,executedAt:createdAt,entityId:id,journalId:journal.id,actorUid:c.uid,createdAt});
    return record;
  });
}
export type FinanceLedgerView = Awaited<ReturnType<typeof getFinanceLedger>>;

/** Registry metadata only. A registered account does not assert an imported or live balance. */
export async function registerBusinessBankAccount(a: PbosPersistenceAdapter,c: FinanceContext,input: { reference: string; bankName: string; accountMasked: string }) {
  assertFinanceScope(c,['owner','accountant']);
  if(!input || typeof input!=='object')fail('INVALID_BANK_REFERENCE','Bank reference details are required.',422);
  if (typeof input.reference!=='string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(input.reference) || typeof input.bankName!=='string' || !input.bankName.trim() || input.bankName.length>120 ||
    typeof input.accountMasked!=='string' || !/^[*xX• -]{1,32}[0-9]{2,4}$/.test(input.accountMasked)) fail('INVALID_BANK_REFERENCE','Provide a bank name, internal reference and masked account suffix.',422);
  const id=crypto.createHash('sha256').update(JSON.stringify([c.orgId,c.outletId,input.reference])).digest('hex');
  return a.runTransaction(async tx=>{
    const prior=await tx.get<any>(C.bankAccounts,id);
    if(prior){if(!sameScope(prior,c)||prior.bankName!==input.bankName.trim()||prior.accountMasked!==input.accountMasked)fail('BANK_REFERENCE_CONFLICT','Bank reference already has different metadata.');return prior;}
    const row={id,orgId:c.orgId,outletId:c.outletId,branchId:c.outletId,reference:input.reference,bankName:input.bankName.trim(),accountMasked:input.accountMasked,createdBy:c.uid,createdAt:new Date().toISOString()};
    tx.create(C.bankAccounts,id,row); return row;
  });
}

/** Recognition requires the explicit credit marker and matching posted receivable journal. */
export function isPostedCreditInvoice(b:any,j:any):boolean {
 if(b?.paymentStatus!=='pending'||b.commercialSale?.paymentStatus!=='CREDIT'||b.creditAuthorization?.status!=='APPROVED'||!b.creditAuthorization.customerId||!Number.isSafeInteger(b.outstandingPaise)||b.outstandingPaise<0)return false;
 const total=b.commercialSale.totalPaise;
 if(!Number.isSafeInteger(total)||total<=0||b.outstandingPaise>total||!j||j.id!==b.creditAuthorization.journalId||j.referenceId!==b.billNumber||j.orgId!==b.orgId||j.outletId!==b.outletId||!Array.isArray(j.lines))return false;
 let debit=0n,credit=0n,receivable=0n;
 for(const l of j.lines){
  if(!Number.isSafeInteger(l.debitPaise)||!Number.isSafeInteger(l.creditPaise)||l.debitPaise<0||l.creditPaise<0||(l.debitPaise>0&&l.creditPaise>0))return false;
  debit+=BigInt(l.debitPaise);credit+=BigInt(l.creditPaise);
  if(l.accountCode==='1100')receivable+=BigInt(l.debitPaise)-BigInt(l.creditPaise);
 }
 return debit===credit&&debit===BigInt(total)&&j.totalDebitPaise===total&&j.totalCreditPaise===total&&receivable===BigInt(total);
}

/** All scoped account 1100 postings must be attributable to one canonical credit invoice or settlement. */
export function reconcileCreditHistory(bills:any[],journals:{id:string;data:any}[],records:{id:string;data:any}[]):{valid:boolean;outstanding:bigint}{
 const invalid={valid:false,outstanding:0n};
 const byId=new Map(journals.map(r=>[r.id,r.data]));
 const creditBills=bills.filter(b=>Boolean(b.creditAuthorization));
 const byBill=new Map(creditBills.map(b=>[b.billId,b]));
 if(byId.size!==journals.length||byBill.size!==creditBills.length)return invalid;
 const used=new Set<string>(),recordIds=new Set<string>(),settled=new Map<string,bigint>();
 for(const b of creditBills){
  const id=b.creditAuthorization.journalId;
  if(used.has(id)||!isPostedCreditInvoice(b,byId.get(id)))return invalid;
  used.add(id);
 }
 for(const {id,data:r} of records){
  const b=byBill.get(r.billId),j=byId.get(id);
  if(recordIds.has(id)||used.has(id)||!b||r.id!==id||r.journalId!==id||r.customerId!==b.creditAuthorization.customerId||r.orgId!==b.orgId||r.outletId!==b.outletId||!['UPI','CARD','ONLINE'].includes(r.method)||!j||j.id!==id||j.referenceId!==b.billId||j.orgId!==b.orgId||j.outletId!==b.outletId||!isExactDigitalSettlementJournal(j,r.amountPaise))return invalid;
  recordIds.add(id);used.add(id);
  settled.set(b.billId,(settled.get(b.billId)||0n)+BigInt(r.amountPaise));
 }
 let outstanding=0n;
 for(const b of creditBills){
  const remaining=BigInt(b.commercialSale.totalPaise)-(settled.get(b.billId)||0n);
  if(remaining<0n||remaining!==BigInt(b.outstandingPaise))return invalid;
  outstanding+=remaining;
 }
 let accountBalance=0n;
 for(const {id,data:j} of journals){
  if(!Array.isArray(j.lines))return invalid;
  if(id.startsWith('receivable_')&&!recordIds.has(id))return invalid;
  for(const l of j.lines){
   if(l.accountCode!=='1100')continue;
   if(!used.has(id)||!Number.isSafeInteger(l.debitPaise)||!Number.isSafeInteger(l.creditPaise)||l.debitPaise<0||l.creditPaise<0)return invalid;
   accountBalance+=BigInt(l.debitPaise)-BigInt(l.creditPaise);
  }
 }
 return accountBalance===outstanding?{valid:true,outstanding}:invalid;
}
