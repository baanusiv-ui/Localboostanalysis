import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInMemoryPbosAdapter,
  PBOS_FIRESTORE_COLLECTIONS as C,
} from '../src/services/pbos-firestore-store.ts';
import {
  getPbosOperationalState,
  recordBillAndRunWorkflows,
} from '../src/services/pbos-internal-workflows.ts';
import {
  openShift,
  closeShift,
  getCashierShift,
} from '../src/services/pbos-shift-service.ts';
import {
  getGeneralLedger,
  getFinancialStatements,
  getGstComplianceReport,
  generateFinanceCsvExport,
} from '../src/services/pbos-finance-service.ts';
import {
  importBankStatement,
  parseBankStatementCsv,
  reconcileBankBatch,
  revertBankMatch,
} from '../src/services/pbos-bank-reconciliation.ts';
import { submitPettyExpense, decidePettyExpense } from '../src/services/pbos-shift-accounting.ts';
import { recordDailyOperatingExpense, registerBusinessBankAccount } from '../src/services/pbos-ledger-service.ts';
import { postCapitalRecord } from '../src/services/pbos-capital-service.ts';
import { refundCommercialBill } from '../src/services/pbos-pos-service.ts';
import type { Product } from '../src/domain/pos/types/domain.ts';

const OUTLET_ID = 'valayapatty-main';
const ORG_ID = 11;
const scope = (uid: string, role: string) => ({orgId: ORG_ID, outletId: OUTLET_ID, uid, role, assignedOutletIds: [OUTLET_ID], authorizedOutletIds: [OUTLET_ID]});
const owner = scope('owner-1', 'owner');

const sampleProduct: Product = {
  id: 'prod-paanagam-1',
  sku: 'PG-001',
  barcode: '8901',
  name: 'Traditional Paanagam',
  tamilName: 'பாரம்பரிய பானகம்',
  category: 'drinks',
  pricePaise: 5000, // ₹50.00 inclusive of 5% GST
  taxRatePercent: 5,
  taxInclusive: true,
  packagingCostPaise: 0,
  description: '',
  allergens: [],
  isVeg: true,
  available: true,
  department: 'BEVERAGE',
  modifiers: [{ id: 'extra-elachi', name: 'Extra Cardamom', tamilName: 'கூடுதல் ஏலக்காய்', pricePaise: 1000 }],
  sizeOptions: [{ variant: 'REGULAR', label: 'Regular', pricePaise: 5000 }],
};

function makeCatalogRow(p: Product) {
  return {
    sku: p.sku,
    name: p.name,
    tamilName: p.tamilName,
    category: p.category,
    priceInr: p.pricePaise / 100,
    commercialProduct: p,
    unitCostInr: 0,
    grossMarginPct: 0,
    availability: 'in_stock' as const,
    availableOnWebsite: true,
    descriptionEn: '',
    descriptionTa: '',
    isSignature: false,
    imageUrl: '',
    recipeId: null,
    recipeVersion: 1,
    outletId: OUTLET_ID,
    updatedAt: new Date().toISOString(),
  };
}

async function setupFixture() {
  const adapter = createInMemoryPbosAdapter();
  await getPbosOperationalState(OUTLET_ID, { adapter });
  await adapter.setDoc(C.menuCatalog, `${OUTLET_ID}__${sampleProduct.sku}`, makeCatalogRow(sampleProduct));
  return adapter;
}

test('Canonical multi-channel ledger consolidates Counter, Website & WhatsApp sales with valid shiftId and balanced journals', async () => {
  const adapter = await setupFixture();

  // Open an active shift first
  const shift = await openShift(adapter, scope('cashier-01', 'cashier'), {
    cashierUid: 'cashier-01',
    deviceId: 'fixture-terminal',
    configuredPettyFloatPaise: 200000,
    cashierName: 'Karthik',
    openingCashPaise: 300000,
    openingPettyCashPaise: 200000,
  });

  // 1. Counter POS Sale (CASH ₹50 + Card ₹10 modifier = ₹60)
  const counterSale = await recordBillAndRunWorkflows({
    adapter,
    orgId: ORG_ID,
    outletId: OUTLET_ID,
    sourceChannel: 'pos_counter',
    paymentMode: 'split',
    paymentStatus: 'confirmed',
    idempotencyKey: 'tx-counter-1',
    createdByUid: 'cashier-01',
    createdByRole: 'cashier',
    items: [{ sku: 'PG-001', qty: 1 }],
    commercial: {
      lines: [{ sku: 'PG-001', qty: 1, modifierIds: ['extra-elachi'] }],
      orderType: 'DINE_IN',
      discountPercent: 0,
      tenders: [
        { method: 'CASH', amountPaise: 4000 },
        { method: 'UPI', amountPaise: 2000 },
      ],
    },
  });

  assert.equal(counterSale.bill.commercialSale?.shiftId, shift.id);
  assert.equal(counterSale.bill.commercialSale?.totalPaise, 6000);

  // 2. Website Order Sale
  const webSale = await recordBillAndRunWorkflows({
    adapter,
    orgId: ORG_ID,
    outletId: OUTLET_ID,
    sourceChannel: 'website',
    paymentMode: 'upi',
    paymentStatus: 'confirmed',
    idempotencyKey: 'tx-web-1',
    createdByRole: 'customer',
    items: [{ sku: 'PG-001', qty: 1 }],
  });
  assert.equal(webSale.bill.sourceChannel, 'website');

  // 3. WhatsApp Order Sale
  const waSale = await recordBillAndRunWorkflows({
    adapter,
    orgId: ORG_ID,
    outletId: OUTLET_ID,
    sourceChannel: 'whatsapp',
    paymentMode: 'cash',
    paymentStatus: 'confirmed',
    idempotencyKey: 'tx-wa-1',
    createdByRole: 'customer',
    items: [{ sku: 'PG-001', qty: 1 }],
  });
  assert.equal(waSale.bill.sourceChannel, 'whatsapp');

  // 4. Idempotency check (replaying counterSale should NOT create duplicate bill/journals)
  const replaySale = await recordBillAndRunWorkflows({
    adapter,
    orgId: ORG_ID,
    outletId: OUTLET_ID,
    sourceChannel: 'pos_counter',
    paymentMode: 'split',
    paymentStatus: 'confirmed',
    idempotencyKey: 'tx-counter-1',
    createdByUid: 'cashier-01',
    createdByRole: 'cashier',
    items: [{ sku: 'PG-001', qty: 1 }],
    commercial: {
      lines: [{ sku: 'PG-001', qty: 1, modifierIds: ['extra-elachi'] }],
      orderType: 'DINE_IN',
      discountPercent: 0,
      tenders: [
        { method: 'CASH', amountPaise: 4000 },
        { method: 'UPI', amountPaise: 2000 },
      ],
    },
  });
  assert.equal(replaySale.duplicate, true);
  assert.equal((await adapter.queryDocs(C.bills)).length, 3);

  // Verify General Ledger balance
  const gl = await getGeneralLedger(adapter, owner);
  assert.equal(gl.trialBalance.balanced, true);
  assert.equal(gl.trialBalance.totalDebitPaise, gl.trialBalance.totalCreditPaise);
});

test('Blind shift closing, denomination count, fixed petty cash float & replenishment internal transfer without duplicate expense', async () => {
  const adapter = await setupFixture();

  // 1. Open Shift with ₹3,000 sales float and ₹2,000 petty float
  const shift = await openShift(adapter, scope('cashier-02', 'cashier'), {
    cashierUid: 'cashier-02',
    deviceId: 'fixture-terminal',
    configuredPettyFloatPaise: 200000,
    cashierName: 'Priya',
    openingCashPaise: 300000,
    openingPettyCashPaise: 200000,
  });

  // 2. Record ₹500 cash sale inside this shift
  await recordBillAndRunWorkflows({
    adapter,
    orgId: ORG_ID,
    outletId: OUTLET_ID,
    sourceChannel: 'pos_counter',
    paymentMode: 'cash',
    paymentStatus: 'confirmed',
    idempotencyKey: 'shift-sale-1',
    createdByUid: 'cashier-02',
    createdByRole: 'cashier',
    items: [{ sku: 'PG-001', qty: 10 }],
    commercial: {
      lines: [{ sku: 'PG-001', qty: 10 }],
      orderType: 'TAKEAWAY',
      discountPercent: 0,
      tenders: [{ method: 'CASH', amountPaise: 50000 }],
    },
  });

  // 3. Record ₹250 petty cash expense voucher and approve it
  const voucher = await submitPettyExpense(adapter, OUTLET_ID, 'cashier-02', {
    id: 'fixture-voucher',
    shiftId: shift.id,
    category: 'Milk & Perishables',
    payee: 'Local Dairy',
    description: 'Emergency milk packets',
    amountPaise: 25000,
  }, ORG_ID);
  assert.equal(voucher.approvalStatus, 'PENDING');

  const approved = await decidePettyExpense(adapter, OUTLET_ID, 'manager-1', voucher.id, true, ORG_ID);
  assert.equal(approved.approvalStatus, 'APPROVED');

  // 4. Close shift blindly:
  // Expected drawer cash = 300000 + 50000 = 350000 (₹3,500)
  // Suppose cashier counts 7 x ₹500 notes = 350000 (exact)
  // Expected petty cash = 200000 - 25000 = 175000 (₹1,750)
  // Replenishment target = 200000 - 175000 = 25000 (₹250 internal transfer 1010 -> 1020)
  const cashier = scope('cashier-02', 'cashier');
  const openView = await getCashierShift(adapter, cashier, shift.id);
  assert.equal('expectedSalesCashPaise' in openView, false);
  const count = { shiftId: shift.id, denominations: {500: 7, 200: 0, 100: 0, 50: 0, 20: 0, 10: 0, coinsPaise: 0}, countedPettyCashPaise: 175000 };
  const closingRes = await closeShift(adapter, cashier, count);
  assert.equal('expectedSalesCashPaise' in closingRes, false);
  assert.equal('expectedPettyCashPaise' in closingRes, false);
  assert.equal(closingRes.cashVariancePaise, 0);
  assert.equal(closingRes.pettyCashVariancePaise, 0);
  const management = await getCashierShift(adapter, owner, shift.id);
  assert.ok('expectedSalesCashPaise' in management);
  assert.equal(management.expectedSalesCashPaise, 350000);
  assert.equal(management.expectedPettyCashPaise, 175000);
  assert.equal(management.replenishmentPaise, 25000);
  const journalCount = (await adapter.queryDocs(C.journalEntries)).length;
  assert.deepEqual(await closeShift(adapter, cashier, count), closingRes);
  assert.equal((await adapter.queryDocs(C.journalEntries)).length, journalCount);
  await assert.rejects(getCashierShift(adapter, {...owner, orgId: 12}, shift.id));
  const events = await adapter.queryDocs<any>(C.internalEvents);
  assert.ok(events.some(e => e.data.workflow === 'shift_closing_to_admin_report' && e.data.shiftId === shift.id));

  // Verify accounting:
  // Petty cash expense (25000) is counted ONCE in operating expenses (Account 6400),
  // NOT twice from the replenishment journal (which is Debit 1020, Credit 1010).
  const statements = await getFinancialStatements(adapter, owner);
  assert.equal(statements.trialBalance.balanced, true);
  assert.equal(statements.balanceSheet.balanced, true);
  assert.equal(statements.profitAndLoss.operatingExpenses.maintenancePaise, 25000);
  assert.equal(statements.profitAndLoss.operatingExpenses.totalPaise, 25000);
  // Final Cash in Drawer 1010 = 50000 (sale) - 25000 (replenished) = 25000 paise (journal delta)
  // Final Petty Cash Float 1020 = -25000 (expense) + 25000 (replenished) = 0 paise delta (maintained at fixed float!)
  assert.equal(statements.balanceSheet.currentAssets.pettyCashFloatPaise, 0);
});

test('Financial statements, capital investments, daily operating expenses & Balance Sheet equilibrium', async () => {
  const adapter = await setupFixture();

  const bank = await registerBusinessBankAccount(adapter, owner, {reference: 'fixture-bank', bankName: 'HDFC Bank', accountMasked: '****3456'});
  const businessDate = '2026-11-28';
  await postCapitalRecord(adapter, owner, {idempotencyKey:'owner-capital', kind:'OWNER_CAPITAL', name:'Sivakumar', amountPaise:50000000, businessDate, bankAccountId:bank.id});
  await postCapitalRecord(adapter, owner, {idempotencyKey:'business-loan', kind:'BUSINESS_LOAN', name:'HDFC SME Loan', amountPaise:20000000, businessDate, bankAccountId:bank.id});
  await recordDailyOperatingExpense(adapter, owner, {idempotencyKey:'rent', category:'RENT', payee:'Valayapatty Complex', description:'November Shop Rent', amountPaise:2500000, businessDate, funding:'BANK', bankAccountId:bank.id});

  // Record Sale ₹1,000 (UPI)
  await recordBillAndRunWorkflows({
    adapter,
    orgId: ORG_ID,
    outletId: OUTLET_ID,
    sourceChannel: 'pos_counter',
    paymentMode: 'upi',
    paymentStatus: 'confirmed',
    idempotencyKey: 'fin-sale-1',
    createdByRole: 'cashier',
    createdByUid: 'c1',
    items: [{ sku: 'PG-001', qty: 20 }],
    commercial: {
      lines: [{ sku: 'PG-001', qty: 20 }],
      orderType: 'DINE_IN',
      discountPercent: 0,
      tenders: [{ method: 'UPI', amountPaise: 100000 }],
    },
  });

  const stmts = await getFinancialStatements(adapter, owner);
  assert.equal(stmts.trialBalance.balanced, true);
  assert.equal(stmts.balanceSheet.balanced, true);
  assert.equal(stmts.balanceSheet.equity.capitalPaise, 50000000);
  assert.equal(stmts.balanceSheet.liabilities.loansPayablePaise, 20000000);
  assert.equal(stmts.balanceSheet.currentAssets.bankAccountPaise, 50000000 + 20000000 - 2500000);
  assert.equal(stmts.profitAndLoss.operatingExpenses.rentPaise, 2500000);
  assert.ok(stmts.profitAndLoss.revenuePaise > 0);
});

test('Bank reconciliation CSV parsing, PG fee deduction, reversible matching & GST compliance reports', async () => {
  const adapter = await setupFixture();

  // Save bank account
  const acct = await registerBusinessBankAccount(adapter, owner, {reference:'fixture-bank', bankName:'HDFC Bank', accountMasked:'****3456'});
  assert.ok(acct.id);

  // Record ₹1,000 UPI sale (100000 paise)
  const sale = await recordBillAndRunWorkflows({
    adapter,
    orgId: ORG_ID,
    outletId: OUTLET_ID,
    sourceChannel: 'pos_counter',
    paymentMode: 'upi',
    paymentStatus: 'confirmed',
    idempotencyKey: 'bank-fee-sale',
    createdByRole: 'cashier',
    createdByUid: 'c1',
    items: [{ sku: 'PG-001', qty: 20 }],
    commercial: {
      lines: [{ sku: 'PG-001', qty: 20 }],
      orderType: 'TAKEAWAY',
      discountPercent: 0,
      tenders: [{ method: 'UPI', amountPaise: 100000 }],
    },
  });

  // Parse CSV statement where PG deducted ₹20 (2000 paise) fee -> net credit ₹980 (98000 paise)
  const csv = `Date,UTR,Description,Amount,Type\n2026-11-28,UTR-RAZORPAY-99,Razorpay Settlement,980.00,CREDIT`;
  const parsedRows = parseBankStatementCsv(csv, acct.id);
  assert.equal(parsedRows.length, 1);
  assert.equal(parsedRows[0].amountPaise, 98000);

  const imp = await importBankStatement(adapter, OUTLET_ID, owner.uid, parsedRows, owner);
  assert.equal(imp.inserted, 1);

  const txRow = (await adapter.queryDocs<any>(C.bankTransactions))[0].data;

  // Match with feePaise = 2000
  const matched = await reconcileBankBatch(adapter, owner, {batchRef:'UTR-RAZORPAY-99', mode:'UPI', statementId:txRow.id, billIds:[sale.bill.billId], gatewayFeePaise:2000});
  assert.equal(matched.status, 'CLEARED');

  // Verify Clearing Receivable (1040) is zeroed and PG Fee (6500) is 2000 paise
  let stmts = await getFinancialStatements(adapter, owner);
  assert.equal(stmts.trialBalance.balanced, true);
  assert.equal(stmts.balanceSheet.currentAssets.clearingReceivablePaise, 0);
  assert.equal(stmts.balanceSheet.currentAssets.bankAccountPaise, 98000);
  assert.equal(stmts.profitAndLoss.operatingExpenses.marketingPaise, 2000);

  // Revert bank match
  await assert.rejects(revertBankMatch(adapter, {...owner, orgId:12}, txRow.id, 'Cross tenant reversal'));
  await assert.rejects(revertBankMatch(adapter, scope('manager-1','manager'), txRow.id, 'Unauthorized reversal'));
  const reverted = await revertBankMatch(adapter, owner, txRow.id, 'Wrong settlement batch matched');
  assert.equal(reverted.status, 'UNMATCHED');

  stmts = await getFinancialStatements(adapter, owner);
  assert.equal(stmts.trialBalance.balanced, true);
  assert.equal(stmts.balanceSheet.currentAssets.clearingReceivablePaise, 100000);
  assert.equal(stmts.balanceSheet.currentAssets.bankAccountPaise, 0);

  // Issue refund on another sale to verify credit note in GST report
  await openShift(adapter, scope('c1','cashier'), {cashierUid:'c1', cashierName:'Fixture cashier', deviceId:'fixture-refund', openingCashPaise:0, openingPettyCashPaise:0, configuredPettyFloatPaise:0});
  const sale2 = await recordBillAndRunWorkflows({
    adapter,
    orgId: ORG_ID,
    outletId: OUTLET_ID,
    sourceChannel: 'pos_counter',
    paymentMode: 'cash',
    paymentStatus: 'confirmed',
    idempotencyKey: 'gst-refund-sale',
    createdByRole: 'cashier',
    createdByUid: 'c1',
    items: [{ sku: 'PG-001', qty: 2 }],
    commercial: {
      lines: [{ sku: 'PG-001', qty: 2 }],
      orderType: 'DINE_IN',
      discountPercent: 0,
      tenders: [{ method: 'CASH', amountPaise: 10000 }],
    },
  });
  await refundCommercialBill(adapter, OUTLET_ID, 'manager-1', {
    billId: sale2.bill.billId,
    reason: 'Wrong order',
    refundMethod: 'CASH',
  }, ORG_ID);

  const gstReport = await getGstComplianceReport(adapter, owner);
  assert.equal(gstReport.gstr1.invoiceCount, 2);
  assert.equal(gstReport.gstr1.creditNotesCount, 1);
  // Net taxable + tax across both sales minus refund should equal sale1 total (100000 paise)
  assert.equal(gstReport.gstr1.totalInvoiceValuePaise, 100000);
  assert.equal(gstReport.gstr1.classificationStatus, 'UNVERIFIED');
  assert.equal(gstReport.filingReady, false);
  assert.equal(gstReport.gstr1.totalCgstPaise + gstReport.gstr1.totalSgstPaise, gstReport.gstr1.totalTaxPaise);

  // Verify CSV exports
  const gstr1Csv = generateFinanceCsvExport('gstr1', gstReport);
  assert.ok(gstr1Csv.includes('Invoice Number,Date,Kind'));
  const tbCsv = generateFinanceCsvExport('trial_balance', stmts);
  assert.ok(tbCsv.includes('TOTAL,Total Balance'));
});
