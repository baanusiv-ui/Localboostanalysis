import crypto from 'node:crypto';
import {
  DEFAULT_CHART_OF_ACCOUNTS,
  computeTrialBalance,
  createBalancedJournalEntry,
} from '../domain/pos/engines/accountingEngine.ts';
import type {
  Account,
  DailyExpense,
  FixedAsset,
  InvestmentRecord,
  JournalEntry,
  JournalLine,
  PettyCashExpense,
  Sale,
} from '../domain/pos/types/domain.ts';
import {
  PBOS_FIRESTORE_COLLECTIONS as C,
  PbosPersistenceError,
  type PbosPersistenceAdapter,
} from './pbos-firestore-store.ts';
import type { PbosBillRecord } from './pbos-internal-workflows.ts';
import { formatINR } from '../domain/pos/utils/formatters.ts';

export interface PettyExpenseCreateParams {
  outletId: string;
  shiftId: string;
  voucherNumber?: string;
  category: string;
  payee: string;
  description: string;
  amountPaise: number;
  supportingEvidenceUrl?: string;
  createdByUid: string;
  createdByName: string;
}

export interface DailyExpenseCreateParams {
  outletId: string;
  category: DailyExpense['category'];
  description: string;
  payee: string;
  amountPaise: number;
  paymentAccountCode?: '1010' | '1030' | '2200'; // Cash in hand, Bank, or Accounts Payable
  sourceRef?: string;
  approvedBy: string;
}

export interface InvestmentCreateParams {
  outletId: string;
  investorName: string;
  type: InvestmentRecord['type'];
  ownershipPercent?: number;
  principalPaise: number;
  interestRatePercent?: number;
  depositAccountCode?: '1030' | '1010';
  postedByUid: string;
}

export interface FinancialStatementsFilter {
  outletId?: string;
  startDate?: string;
  endDate?: string;
}

/**
 * Record a new petty cash expense voucher (starts in PENDING status).
 */
export async function recordPettyCashExpense(
  adapter: PbosPersistenceAdapter,
  params: PettyExpenseCreateParams
): Promise<PettyCashExpense> {
  const cleanOutlet = String(params.outletId || 'valayapatty-main').trim().toLowerCase();
  const amountPaise = Math.round(Number(params.amountPaise || 0));
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new PbosPersistenceError('INVALID_AMOUNT', 'Petty cash expense amount must be a positive integer in paise.', 422);
  }

  const id = `PC-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const voucherNumber = params.voucherNumber || `PCV-${Date.now().toString().slice(-6)}`;
  const nowIso = new Date().toISOString();

  const record: PettyCashExpense = {
    id,
    branchId: cleanOutlet,
    shiftId: params.shiftId || 'UNASSIGNED',
    voucherNumber,
    category: String(params.category || 'General Miscellaneous').trim(),
    payee: String(params.payee || 'Vendor').trim(),
    description: String(params.description || '').trim(),
    amountPaise,
    createdByUid: params.createdByUid,
    createdByName: params.createdByName,
    approvalStatus: 'PENDING',
    postedToDailyExpense: false,
    createdAt: nowIso,
  };

  await adapter.runTransaction(async (tx) => {
    tx.create(C.pettyCashExpenses, id, { ...record, outletId: cleanOutlet });
  });

  return record;
}

/**
 * Approve or reject a petty cash expense.
 * When approved, immediately creates the corresponding balanced daily expense and journal entry
 * so petty cash expenses flow cleanly into general ledger and P&L.
 */
export async function decidePettyCashExpense(
  adapter: PbosPersistenceAdapter,
  params: {
    outletId: string;
    expenseId: string;
    decision: 'APPROVED' | 'REJECTED';
    approvedBy: string;
  }
): Promise<PettyCashExpense> {
  const cleanOutlet = String(params.outletId || 'valayapatty-main').trim().toLowerCase();

  return adapter.runTransaction(async (tx) => {
    const expense = await tx.get<PettyCashExpense & { outletId: string }>(C.pettyCashExpenses, params.expenseId);
    if (!expense || expense.branchId !== cleanOutlet) {
      throw new PbosPersistenceError('EXPENSE_NOT_FOUND', `Petty expense ${params.expenseId} not found.`, 404);
    }
    if (expense.approvalStatus !== 'PENDING') {
      throw new PbosPersistenceError('ALREADY_DECIDED', `Expense ${params.expenseId} is already ${expense.approvalStatus}.`, 409);
    }

    const updated: PettyCashExpense = {
      ...expense,
      approvalStatus: params.decision,
    };

    if (params.decision === 'APPROVED') {
      // Map petty cash category to general expense account
      const journalId = `je_pce_${expense.id}`;
      const journal = createBalancedJournalEntry({
        id: journalId,
        branchId: cleanOutlet,
        referenceId: expense.voucherNumber,
        narration: `Approved Petty Cash Expense: ${expense.category} - ${expense.description}`,
        postedBy: params.approvedBy,
        lines: [
          {
            accountCode: '6400', // Housekeeping & Maintenance / General Ops
            accountName: 'Housekeeping & Maintenance',
            debitPaise: expense.amountPaise,
            creditPaise: 0,
          },
          {
            accountCode: '1020', // Paid out of Petty Cash Float
            accountName: 'Petty Cash Imprest Float',
            debitPaise: 0,
            creditPaise: expense.amountPaise,
          },
        ],
      });
      tx.create(C.journalEntries, journal.id, { ...journal, outletId: cleanOutlet });
    }

    tx.set(C.pettyCashExpenses, params.expenseId, { ...updated, outletId: cleanOutlet });
    return updated;
  });
}

/**
 * Record a Daily Operating Expense (Salaries, Rent, Electricity, Utilities, Marketing, etc.).
 * Posts a balanced double-entry journal entry automatically:
 * Debit: Operating Expense Account (6100 - 6600)
 * Credit: Cash / Bank Account (1010 / 1030 / 2200)
 */
export async function recordDailyExpense(
  adapter: PbosPersistenceAdapter,
  params: DailyExpenseCreateParams
): Promise<DailyExpense> {
  const cleanOutlet = String(params.outletId || 'valayapatty-main').trim().toLowerCase();
  const amountPaise = Math.round(Number(params.amountPaise || 0));
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new PbosPersistenceError('INVALID_AMOUNT', 'Daily expense amount must be a positive integer in paise.', 422);
  }

  const id = `EXP-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const nowIso = new Date().toISOString();

  // Determine account mapping
  const expenseAccountMap: Record<DailyExpense['category'], { code: string; name: string }> = {
    SALARIES: { code: '6100', name: 'Salaries & Wages' },
    RENT: { code: '6200', name: 'Rent & Premises' },
    ELECTRICITY: { code: '6300', name: 'Electricity, Water & Gas' },
    WATER: { code: '6300', name: 'Electricity, Water & Gas' },
    GAS: { code: '6300', name: 'Electricity, Water & Gas' },
    MARKETING: { code: '6500', name: 'Marketing & Delivery Commissions' },
    DELIVERY_COMMISSION: { code: '6500', name: 'Marketing & Delivery Commissions' },
    GATEWAY_CHARGES: { code: '6500', name: 'Marketing & Delivery Commissions' },
    REPAIRS: { code: '6400', name: 'Housekeeping & Maintenance' },
    HOUSEKEEPING: { code: '6400', name: 'Housekeeping & Maintenance' },
    LICENCES: { code: '6400', name: 'Housekeeping & Maintenance' },
    ADMIN: { code: '6400', name: 'Housekeeping & Maintenance' },
    PETTY_CASH_TRANSFER: { code: '1020', name: 'Petty Cash Imprest Float' },
  };

  const expAccount = expenseAccountMap[params.category] || { code: '6400', name: 'Housekeeping & Maintenance' };
  const paymentCode = params.paymentAccountCode || '1010';
  const paymentAccountName =
    paymentCode === '1030'
      ? 'HDFC Business Bank Account'
      : paymentCode === '2200'
      ? 'Accounts Payable (Suppliers)'
      : 'Cash in Hand (Sales Drawer)';

  const dailyExpRecord: DailyExpense = {
    id,
    branchId: cleanOutlet,
    category: params.category,
    description: String(params.description || '').trim(),
    payee: String(params.payee || 'Payee').trim(),
    amountPaise,
    sourceRef: params.sourceRef || id,
    approvedBy: params.approvedBy,
    createdAt: nowIso,
  };

  return adapter.runTransaction(async (tx) => {
    // Balanced Journal Entry
    const journalId = `je_exp_${id}`;
    const journal = createBalancedJournalEntry({
      id: journalId,
      branchId: cleanOutlet,
      referenceId: id,
      narration: `Expense (${params.category}): ${params.description} - Paid to ${params.payee}`,
      postedBy: params.approvedBy,
      lines: [
        {
          accountCode: expAccount.code,
          accountName: expAccount.name,
          debitPaise: amountPaise,
          creditPaise: 0,
        },
        {
          accountCode: paymentCode,
          accountName: paymentAccountName,
          debitPaise: 0,
          creditPaise: amountPaise,
        },
      ],
    });

    tx.create(C.dailyExpenses, id, { ...dailyExpRecord, outletId: cleanOutlet });
    tx.create(C.journalEntries, journal.id, { ...journal, outletId: cleanOutlet });
    return dailyExpRecord;
  });
}

/**
 * Record Capital Contribution, Partner Capital, Business Loan, or Owner Drawing.
 */
export async function recordInvestmentTransaction(
  adapter: PbosPersistenceAdapter,
  params: InvestmentCreateParams
): Promise<InvestmentRecord> {
  const cleanOutlet = String(params.outletId || 'valayapatty-main').trim().toLowerCase();
  const principalPaise = Math.round(Number(params.principalPaise || 0));
  if (!Number.isSafeInteger(principalPaise) || principalPaise <= 0) {
    throw new PbosPersistenceError('INVALID_AMOUNT', 'Investment principal must be a positive integer in paise.', 422);
  }

  const id = `INV-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const nowIso = new Date().toISOString();

  const record: InvestmentRecord = {
    id,
    investorName: String(params.investorName || 'Owner').trim(),
    type: params.type,
    ownershipPercent: Number(params.ownershipPercent || 0),
    principalPaise,
    recoveredPaise: 0,
    interestRatePercent: Number(params.interestRatePercent || 0),
    branchId: cleanOutlet,
    createdAt: nowIso,
  };

  const depositCode = params.depositAccountCode || '1030';
  const depositName = depositCode === '1010' ? 'Cash in Hand (Sales Drawer)' : 'HDFC Business Bank Account';

  return adapter.runTransaction(async (tx) => {
    const journalId = `je_invest_${id}`;
    let journal: JournalEntry;

    if (params.type === 'OWNER_CAPITAL' || params.type === 'PARTNER_CAPITAL') {
      journal = createBalancedJournalEntry({
        id: journalId,
        branchId: cleanOutlet,
        referenceId: id,
        narration: `Capital Contribution from ${record.investorName}`,
        postedBy: params.postedByUid,
        lines: [
          { accountCode: depositCode, accountName: depositName, debitPaise: principalPaise, creditPaise: 0 },
          { accountCode: '3000', accountName: 'Owner & Partner Capital', debitPaise: 0, creditPaise: principalPaise },
        ],
      });
    } else if (params.type === 'BUSINESS_LOAN') {
      journal = createBalancedJournalEntry({
        id: journalId,
        branchId: cleanOutlet,
        referenceId: id,
        narration: `Business Loan from ${record.investorName}`,
        postedBy: params.postedByUid,
        lines: [
          { accountCode: depositCode, accountName: depositName, debitPaise: principalPaise, creditPaise: 0 },
          { accountCode: '2300', accountName: 'Business Loans Payable', debitPaise: 0, creditPaise: principalPaise },
        ],
      });
    } else {
      journal = createBalancedJournalEntry({
        id: journalId,
        branchId: cleanOutlet,
        referenceId: id,
        narration: `Rental Deposit for Premises`,
        postedBy: params.postedByUid,
        lines: [
          { accountCode: '1500', accountName: 'Fixed Assets & Equipment', debitPaise: principalPaise, creditPaise: 0 },
          { accountCode: depositCode, accountName: depositName, debitPaise: 0, creditPaise: principalPaise },
        ],
      });
    }

    tx.create(C.investments, id, { ...record, outletId: cleanOutlet });
    tx.create(C.journalEntries, journal.id, { ...journal, outletId: cleanOutlet });
    return record;
  });
}

/**
 * Fetch authoritative General Ledger & Chart of Accounts summary with real running balances.
 */
export async function getGeneralLedger(
  adapter: PbosPersistenceAdapter,
  filter: FinancialStatementsFilter
) {
  const cleanOutlet = filter.outletId ? String(filter.outletId).trim().toLowerCase() : undefined;
  const journalDocs = await adapter.queryDocs<JournalEntry>(
    C.journalEntries,
    cleanOutlet && cleanOutlet !== 'all' ? { field: 'outletId', value: cleanOutlet } : undefined
  );

  let entries = journalDocs.map((d) => d.data);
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
  filter: FinancialStatementsFilter
) {
  const gl = await getGeneralLedger(adapter, filter);
  const accountsByCode = new Map(gl.accounts.map((a) => [a.code, a]));

  const getBalance = (code: string) => accountsByCode.get(code)?.balancePaise ?? 0;
  const getDebit = (code: string) => accountsByCode.get(code)?.debitPaise ?? 0;
  const getCredit = (code: string) => accountsByCode.get(code)?.creditPaise ?? 0;

  // 1. Profit and Loss Statement
  const revenuePaise = getCredit('4000') - getDebit('4000');
  const cogsPaise = getDebit('5000') - getCredit('5000');
  const wastageLossPaise = getDebit('5100') - getCredit('5100');
  const totalCogsPaise = cogsPaise + wastageLossPaise;
  const grossProfitPaise = revenuePaise - totalCogsPaise;

  const salariesPaise = getDebit('6100') - getCredit('6100');
  const rentPaise = getDebit('6200') - getCredit('6200');
  const utilitiesPaise = getDebit('6300') - getCredit('6300');
  const maintenancePaise = getDebit('6400') - getCredit('6400');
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

/**
 * GST Register and Statutory Preparation Reports (GSTR-1 and GSTR-3B).
 */
export async function getGstComplianceReport(
  adapter: PbosPersistenceAdapter,
  filter: FinancialStatementsFilter
) {
  const cleanOutlet = filter.outletId && filter.outletId !== 'all' ? String(filter.outletId).trim().toLowerCase() : undefined;
  const gstDocs = await adapter.queryDocs<any>(
    C.gstRegisters,
    cleanOutlet ? { field: 'outletId', value: cleanOutlet } : undefined
  );

  let rows = gstDocs.map((d) => d.data);
  if (filter.startDate) {
    rows = rows.filter((r) => r.createdAt >= filter.startDate!);
  }
  if (filter.endDate) {
    rows = rows.filter((r) => r.createdAt <= filter.endDate!);
  }
  rows.sort((a, b) => Date.parse(a.createdAt || '') - Date.parse(b.createdAt || ''));

  let totalTaxablePaise = 0;
  let totalCgstPaise = 0;
  let totalSgstPaise = 0;
  let totalIgstPaise = 0;
  let totalInvoicePaise = 0;
  let totalCreditNotesPaise = 0;

  const hsnSummaryMap = new Map<
    string,
    { hsn: string; description: string; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; totalPaise: number; invoiceCount: number }
  >();

  // Default hospitality HSN
  const defaultHsn = '2106'; // Food and non-alcoholic traditional beverages
  hsnSummaryMap.set(defaultHsn, {
    hsn: defaultHsn,
    description: 'Traditional Prepared Food & Beverages (Paanagam, Tea, Coffee, Snacks)',
    taxablePaise: 0,
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise: 0,
    totalPaise: 0,
    invoiceCount: 0,
  });

  for (const row of rows) {
    const isCreditNote = row.kind === 'credit_note';
    const sign = isCreditNote ? -1 : 1;
    const net = Math.abs(row.netPaise || 0) * sign;
    const tax = Math.abs(row.taxPaise || 0) * sign;
    const tot = Math.abs(row.totalPaise || 0) * sign;

    totalTaxablePaise += net;
    totalInvoicePaise += tot;
    if (isCreditNote) totalCreditNotesPaise += Math.abs(tot);

    const absCgst = Math.round(Math.abs(tax) / 2);
    const absSgst = Math.abs(tax) - absCgst;
    const cgst = absCgst * sign;
    const sgst = absSgst * sign;
    totalCgstPaise += cgst;
    totalSgstPaise += sgst;

    const hsnRow = hsnSummaryMap.get(defaultHsn)!;
    hsnRow.taxablePaise += net;
    hsnRow.cgstPaise += cgst;
    hsnRow.sgstPaise += sgst;
    hsnRow.totalPaise += tot;
    hsnRow.invoiceCount += 1;
  }

  const gstr1 = {
    b2cSmallInvoicesCount: rows.filter((r) => r.kind !== 'credit_note').length,
    creditNotesCount: rows.filter((r) => r.kind === 'credit_note').length,
    totalTaxableValuePaise: totalTaxablePaise,
    totalCgstPaise,
    totalSgstPaise,
    totalIgstPaise,
    totalTaxPaise: totalCgstPaise + totalSgstPaise + totalIgstPaise,
    totalInvoiceValuePaise: totalInvoicePaise,
    hsnSummary: Array.from(hsnSummaryMap.values()),
  };

  const gstr3b = {
    taxableSuppliesPaise: totalTaxablePaise,
    igstPayablePaise: totalIgstPaise,
    cgstPayablePaise: totalCgstPaise,
    sgstPayablePaise: totalSgstPaise,
    totalTaxPayablePaise: totalCgstPaise + totalSgstPaise + totalIgstPaise,
  };

  return {
    outletId: cleanOutlet || 'all',
    startDate: filter.startDate || 'All Time',
    endDate: filter.endDate || new Date().toISOString().slice(0, 10),
    registers: rows,
    gstr1,
    gstr3b,
  };
}

/**
 * Format CSV export string for any PBOS finance report.
 */
export function generateFinanceCsvExport(type: 'gstr1' | 'trial_balance' | 'expenses' | 'general_ledger', data: any): string {
  if (type === 'gstr1') {
    const lines = [
      `Invoice Number,Date,Kind,Taxable Value (INR),CGST (INR),SGST (INR),Total Value (INR)`,
    ];
    for (const r of data.registers || []) {
      const isCredit = r.kind === 'credit_note';
      const sign = isCredit ? -1 : 1;
      const net = (Math.abs(r.netPaise || 0) * sign) / 100;
      const tax = (Math.abs(r.taxPaise || 0) * sign) / 100;
      const cgst = (tax / 2).toFixed(2);
      const sgst = (tax / 2).toFixed(2);
      const tot = (Math.abs(r.totalPaise || 0) * sign) / 100;
      lines.push(`${r.billNumber || r.billId},${(r.createdAt || '').slice(0, 10)},${r.kind || 'invoice'},${net.toFixed(2)},${cgst},${sgst},${tot.toFixed(2)}`);
    }
    return lines.join('\n');
  }

  if (type === 'trial_balance') {
    const lines = [`Account Code,Account Name,Debit (INR),Credit (INR)`];
    for (const r of data.trialBalance?.rows || []) {
      lines.push(`${r.code},"${r.name}",${(r.debitPaise / 100).toFixed(2)},${(r.creditPaise / 100).toFixed(2)}`);
    }
    lines.push(`TOTAL,Total Balance,${((data.trialBalance?.totalDebitPaise || 0) / 100).toFixed(2)},${((data.trialBalance?.totalCreditPaise || 0) / 100).toFixed(2)}`);
    return lines.join('\n');
  }

  if (type === 'expenses') {
    const lines = [`Expense ID,Date,Category,Payee,Description,Amount (INR),Approved By`];
    for (const e of data.expenses || []) {
      lines.push(`${e.id},${(e.createdAt || '').slice(0, 10)},${e.category},"${e.payee}","${e.description}",${((e.amountPaise || 0) / 100).toFixed(2)},${e.approvedBy}`);
    }
    return lines.join('\n');
  }

  // general_ledger
  const lines = [`Date,Entry ID,Reference,Narration,Account Code,Account Name,Debit (INR),Credit (INR),Posted By`];
  for (const je of data.journalEntries || []) {
    for (const line of je.lines || []) {
      lines.push(`${(je.date || '').slice(0, 10)},${je.id},${je.referenceId},"${je.narration.replace(/"/g, '""')}",${line.accountCode},"${line.accountName}",${(line.debitPaise / 100).toFixed(2)},${(line.creditPaise / 100).toFixed(2)},${je.postedBy}`);
    }
  }
  return lines.join('\n');
}
