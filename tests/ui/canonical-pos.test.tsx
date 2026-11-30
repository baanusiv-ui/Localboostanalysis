import { beforeAll, afterAll, expect, test, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup, configure } from '@testing-library/react';
import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';
import express from 'express';
import type { Server } from 'node:http';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
vi.mock('../../src/lib/firebase', () => ({ auth: { currentUser: { uid: 'fixture-cashier' } } }));
import { CanonicalPosBillingModule } from '../../src/components/pos/CanonicalPosBillingModule';
import { CanonicalShiftModule } from '../../src/components/pos/CanonicalShiftModule';
import { CanonicalAccountingModule } from '../../src/components/pos/CanonicalAccountingModule';
import { CanonicalCapitalModule } from '../../src/components/pos/CanonicalCapitalModule';
import { openCanonicalShift } from '../../src/services/pbos-shift-accounting';
import { createBalancedJournalEntry } from '../../src/domain/pos/engines/accountingEngine';
import { pbosProtectedRouter } from '../../src/routes/pbos';
import { setAuthMemberResolverForTests } from '../../src/middleware/auth';
import { adminAuth } from '../../src/lib/firebase-admin';
import { setAuthToken } from '../../src/lib/api';
import { createFirestoreAdminPbosAdapter, setPbosPersistenceAdapterForTests, PBOS_FIRESTORE_COLLECTIONS as C } from '../../src/services/pbos-firestore-store';

if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8085') throw new Error('Only the local demo emulator is allowed.');
// These assertions await real authenticated HTTP and cold Firestore transactions, not mocked promises.
configure({ asyncUtilTimeout: 30_000 });
const app = initializeApp({ projectId: 'demo-pbos-ui-acceptance' }, 'pos-ui-acceptance');
const db = getFirestore(app); const adapter = createFirestoreAdminPbosAdapter(db);
let server: Server; let base: string;
const nodeFetch = globalThis.fetch;
beforeAll(async () => {
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: webcrypto });
  setPbosPersistenceAdapterForTests(adapter);
  vi.spyOn(adminAuth, 'verifyIdToken').mockImplementation(async token => ({ uid: token === 'refund-manager-token' ? 'fixture-manager' : token === 'finance-fixture-token' ? 'fixture-accountant' : 'fixture-cashier', email: 'staff@fixture.test', email_verified: true } as any));
  setAuthMemberResolverForTests(async ({uid}) => ({ organisationId: 500, role: uid === 'fixture-manager' ? 'manager' : uid === 'fixture-accountant' ? 'accountant' : 'cashier', assignedOutletIds: ['valayapatty-main'],
    authorizedOutletIds: ['valayapatty-main'], status: 'active' }));
  await db.recursiveDelete(db.collection(C.bills));
  const product = { id: 'UI-COFFEE', sku: 'UI-COFFEE', barcode: '', name: 'Acceptance coffee', tamilName: 'காபி', category: 'coffee',
    pricePaise: 6000, taxRatePercent: 5, taxInclusive: true, packagingCostPaise: 0, description: '', allergens: [], isVeg: true,
    available: true, department: 'BEVERAGE', modifiers: [] };
  await adapter.setDoc(C.menuCatalog, 'valayapatty-main__UI-COFFEE', { sku: product.sku, commercialProduct: product,
    name: product.name, tamilName: product.tamilName, category: product.category, priceInr: 60, availability: 'in_stock',
    availableOnWebsite: true, outletId: 'valayapatty-main', imageUrl: '', recipeId: null, updatedAt: '' });
  const api = express(); api.use(express.json()); api.use('/api/v1/pbos', pbosProtectedRouter);
  server = await new Promise<Server>((resolve) => { const listener = api.listen(0, '127.0.0.1', () => resolve(listener)); });
  base = `http://127.0.0.1:${(server.address() as any).port}`;
  globalThis.fetch = ((url: any, init?: any) => nodeFetch(new URL(String(url), base), init)) as typeof fetch;
  setAuthToken('controlled-fixture-token');
});
afterAll(async () => {
  cleanup(); setAuthToken(null); globalThis.fetch = nodeFetch; vi.restoreAllMocks();
  setAuthMemberResolverForTests(null); setPbosPersistenceAdapterForTests(null);
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await db.terminate(); await deleteApp(app);
});

test('original POS UI action passes API auth, commits one Firestore invoice/journal, and updates the receipt UI', async () => {
  const shift = await openCanonicalShift(adapter, 'valayapatty-main', 'fixture-manager', { cashierUid: 'fixture-cashier',
    cashierName: 'Fixture cashier', deviceId: 'fixture-terminal', openingCashPaise: 0, openingPettyCashPaise: 0, configuredPettyFloatPaise: 0 }, 500);
  render(<CanonicalPosBillingModule userRole="cashier" />);
  const productButton = await screen.findByRole('button', { name: /Acceptance coffee/ }, { timeout: 30_000 });
  fireEvent.click(productButton);
  fireEvent.click(screen.getByRole('button', { name: 'Hold' }));
  const resume = await screen.findByRole('button', { name: /Resume Table/ });
  expect((await adapter.queryDocs<any>(C.heldBills)).filter((row) => row.data.status === 'held')).toHaveLength(1);
  fireEvent.click(resume);
  await waitFor(() => expect((screen.getByRole('button', { name: /Collect/ }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'CASH' }));
  fireEvent.click(screen.getByRole('button', { name: /Collect/ }));
  await screen.findByText(/Print Receipt/, {}, { timeout: 30_000 });
  const bills = await adapter.queryDocs<any>(C.bills);
  expect(bills).toHaveLength(1); expect(bills[0].data.commercialSale.totalPaise).toBe(6000);
  expect(bills[0].data.commercialSale.shiftId).toBe(shift.id);
  expect((await adapter.queryDocs<any>(C.heldBills))[0].data.status).toBe('billed');
  const journal = await adapter.queryDocs<any>(C.journalEntries);
  expect(journal.some((entry) => entry.data.referenceId === bills[0].data.billNumber)).toBe(true);
  for (const entry of journal) expect(entry.data.totalDebitPaise).toBe(entry.data.totalCreditPaise);
  await waitFor(() => expect(screen.getByText(/Download PDF/)).toBeTruthy());
  const denied = await fetch('/api/v1/pbos/pos/workspace?outletId=other-outlet', { headers: { Authorization: 'Bearer controlled-fixture-token' } });
  expect(denied.status).toBe(403);
  const finances = await fetch('/api/v1/pbos/finance/summary', { headers: { Authorization: 'Bearer controlled-fixture-token' } });
  expect(finances.status).toBe(403);
  cleanup(); render(<CanonicalShiftModule userRole="cashier" />);
  await screen.findByRole('button', { name: 'Submit my blind count' });
  const shiftResponse = await fetch('/api/v1/pbos/pos/shifts', { headers: { Authorization: 'Bearer controlled-fixture-token' } });
  const shiftPayload = await shiftResponse.json();
  expect(shiftPayload.shifts[0].openingCashPaise).toBeUndefined();
  expect(shiftPayload.shifts[0].expectedSalesCashPaise).toBeUndefined();
  for (const denomination of ['500','200','100','50','20','10']) fireEvent.change(screen.getByLabelText(`₹${denomination} note count`), { target: { value: denomination === '50' || denomination === '10' ? '1' : '0' } });
  fireEvent.change(screen.getByLabelText('Coins total (paise)'), { target: { value: '0' } });
  fireEvent.change(screen.getByLabelText('Counted petty cash (paise)'), { target: { value: '0' } });
  fireEvent.click(screen.getByRole('button', { name: 'Submit my blind count' }));
  await screen.findByText('Blind count committed and shift closed.');
  const closed = await adapter.getDoc<any>(C.shifts, shift.id);
  expect(closed?.status).toBe('CLOSED'); expect(closed?.cashVariancePaise).toBe(0);
  const noShiftBill = await fetch('/api/v1/pbos/bills', { method: 'POST', headers: { Authorization: 'Bearer controlled-fixture-token', 'Content-Type': 'application/json' },
    body: JSON.stringify({ outletId: 'valayapatty-main', items: [{ sku: 'UI-COFFEE', qty: 1 }], paymentMode: 'cash', paymentStatus: 'confirmed', idempotencyKey: 'closed-shift-sale',
      commercial: { lines: [{ sku: 'UI-COFFEE', qty: 1 }], orderType: 'DINE_IN', discountPercent: 0, tenders: [{ method: 'CASH', amountPaise: 6000 }] } }) });
  expect(noShiftBill.status).toBe(409); expect((await noShiftBill.json()).code).toBe('OPEN_SHIFT_REQUIRED');
  expect(await adapter.queryDocs(C.bills)).toHaveLength(1);
});

test('emulator transactions serialize concurrent checkout and shift closing without an orphan sale', async () => {
  cleanup();
  const shift = await openCanonicalShift(adapter, 'valayapatty-main', 'fixture-manager', { cashierUid: 'fixture-cashier',
    cashierName: 'Fixture cashier', deviceId: 'fixture-terminal', openingCashPaise: 0, openingPettyCashPaise: 0, configuredPettyFloatPaise: 0 }, 500);
  const headers = { Authorization: 'Bearer controlled-fixture-token', 'Content-Type': 'application/json' };
  const [saleResponse, closeResponse] = await Promise.all([
    fetch('/api/v1/pbos/bills', { method: 'POST', headers, body: JSON.stringify({ outletId: 'valayapatty-main', items: [{ sku: 'UI-COFFEE', qty: 1 }],
      paymentMode: 'cash', paymentStatus: 'confirmed', idempotencyKey: 'concurrent-shift-sale', commercial: { lines: [{ sku: 'UI-COFFEE', qty: 1 }], orderType: 'DINE_IN', discountPercent: 0, tenders: [{ method: 'CASH', amountPaise: 6000 }] } }) }),
    fetch('/api/v1/pbos/pos/shifts/close', { method: 'POST', headers, body: JSON.stringify({ shiftId: shift.id,
      denominations: { 500: 0, 200: 0, 100: 0, 50: 0, 20: 0, 10: 0, coinsPaise: 0 }, countedPettyCashPaise: 0 }) }),
  ]);
  expect(closeResponse.status).toBe(200);
  expect(await closeResponse.json()).toMatchObject({ id: shift.id, status: 'CLOSED' });
  expect([201, 409]).toContain(saleResponse.status);
  const closed = await adapter.getDoc<any>(C.shifts, shift.id);
  expect(closed.status).toBe('CLOSED');
  const sales = (await adapter.queryDocs<any>(C.bills)).filter(r => r.data.commercialSale?.shiftId === shift.id);
  if (saleResponse.status === 201) {
    expect(sales).toHaveLength(1); expect(sales[0].data.commercialSale.cashierName).toBe('Fixture cashier');
    expect(closed.expectedSalesCashPaise).toBe(6000); expect(closed.cashVariancePaise).toBe(-6000);
  } else {
    expect((await saleResponse.json()).code).toBe('OPEN_SHIFT_REQUIRED');
    expect(sales).toHaveLength(0); expect(closed.expectedSalesCashPaise).toBe(0);
  }
  for (const row of await adapter.queryDocs<any>(C.journalEntries)) expect(row.data.totalDebitPaise).toBe(row.data.totalCreditPaise);
});

test('original expense and accounting UI registers scoped bank metadata and commits a balanced Firestore expense through authenticated HTTP',async()=>{
  cleanup();setAuthToken('finance-fixture-token');
  render(<CanonicalAccountingModule organisationId={500} userRole="accountant" view="expenses" />);
  await screen.findByText('Daily Operating Expenses');
  fireEvent.change(screen.getByLabelText('Internal bank reference'),{target:{value:'ui-finance-bank'}});
  fireEvent.change(screen.getByLabelText('Bank name'),{target:{value:'Fixture Bank'}});
  fireEvent.change(screen.getByLabelText('Masked account suffix'),{target:{value:'****1234'}});
  fireEvent.click(screen.getByRole('button',{name:'Register bank reference'}));
  await screen.findByText('Bank reference registered. Statement balances require an actual import.');
  const bank=(await adapter.queryDocs<any>(C.bankAccounts)).find(r=>r.data.reference==='ui-finance-bank')!;
  expect(bank.data.orgId).toBe(500);expect(bank.data.balancePaise).toBeUndefined();
  fireEvent.change(screen.getByLabelText('Registered bank account'),{target:{value:bank.id}});
  fireEvent.change(screen.getByLabelText('Expense category'),{target:{value:'RENT'}});
  fireEvent.change(screen.getByLabelText('Expense payee'),{target:{value:'Fixture landlord'}});
  fireEvent.change(screen.getByLabelText('Expense description'),{target:{value:'UI fixture rent'}});
  fireEvent.change(screen.getByLabelText('Expense amount in rupees'),{target:{value:'10.25'}});
  fireEvent.click(screen.getByRole('button',{name:'Post Expense'}));
  await screen.findByText('Expense and balanced journal committed.');
  const expense=(await adapter.queryDocs<any>(C.dailyExpenses)).find(r=>r.data.description==='UI fixture rent')!;
  expect(expense.data.orgId).toBe(500);expect(expense.data.amountPaise).toBe(1025);
  const journal=await adapter.getDoc<any>(C.journalEntries,expense.data.journalId);
  expect(journal.totalDebitPaise).toBe(1025);expect(journal.totalCreditPaise).toBe(1025);expect(journal.orgId).toBe(500);
  cleanup();render(<CanonicalAccountingModule organisationId={500} userRole="accountant" />);
  fireEvent.click(await screen.findByRole('button',{name:'General Ledger'}));
  await screen.findByText(/UI fixture rent/);
  expect((screen.getByRole('button',{name:'Export ledger CSV'}) as HTMLButtonElement).disabled).toBe(false);
  const denied=await fetch('/api/v1/pbos/finance/ledger',{headers:{Authorization:'Bearer controlled-fixture-token'}});
  expect(denied.status).toBe(403);
  const expenseCountBefore=(await adapter.queryDocs(C.dailyExpenses)).length;
  const deniedWrite=await fetch('/api/v1/pbos/finance/expenses',{method:'POST',headers:{Authorization:'Bearer controlled-fixture-token','Content-Type':'application/json'},
    body:JSON.stringify({idempotencyKey:'cashier-forged-expense',category:'RENT',payee:'Fixture landlord',description:'Unauthorised fixture',amountPaise:1,
      businessDate:new Date().toISOString().slice(0,10),funding:'BANK',bankAccountId:bank.id})});
  expect(deniedWrite.status).toBe(403);expect((await adapter.queryDocs(C.dailyExpenses)).length).toBe(expenseCountBefore);
  const other=await fetch('/api/v1/pbos/finance/ledger?outletId=other-outlet',{headers:{Authorization:'Bearer finance-fixture-token'}});
  expect(other.status).toBe(403);
});

test('capital form posts an asset through verified HTTP and native Firestore with a stable QR label and protected writes',async()=>{
  cleanup();setAuthToken('finance-fixture-token');
  render(<CanonicalCapitalModule organisationId={500} userRole="accountant"/>);
  await screen.findByText('Investments, Capital & Fixed Assets Register');
  const bank=(await adapter.queryDocs<any>(C.bankAccounts)).find(r=>r.data.reference==='ui-finance-bank')!;
  fireEvent.change(screen.getByLabelText('Posting type'),{target:{value:'ASSET_PURCHASE'}});
  fireEvent.change(screen.getByLabelText('Name'),{target:{value:'UI freezer'}});
  fireEvent.change(screen.getByLabelText('Amount in rupees'),{target:{value:'1000.01'}});
  fireEvent.change(screen.getByLabelText('Bank account'),{target:{value:bank.id}});
  fireEvent.change(screen.getByLabelText('Asset category'),{target:{value:'Refrigeration'}});
  fireEvent.click(screen.getByRole('button',{name:'Post capital or asset entry'}));
  await screen.findByText('Register and balanced journal posted.');
  const qr=await screen.findByRole('img',{name:'Asset QR for UI freezer'});
  expect(qr.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);
  const rows=(await adapter.queryDocs<any>(C.fixedAssets)).filter(r=>r.data.name==='UI freezer');expect(rows).toHaveLength(1);
  expect(rows[0].data.purchaseCostPaise).toBe(100001);expect(rows[0].data.orgId).toBe(500);expect(rows[0].data.accumulatedDepreciationPaise).toBe(0);
  const journal=await adapter.getDoc<any>(C.journalEntries,rows[0].data.journalId);
  expect(journal.totalDebitPaise).toBe(100001);expect(journal.totalCreditPaise).toBe(100001);expect(journal.lines[0].accountCode).toBe('1500');
  fireEvent.change(screen.getByLabelText('Action type'),{target:{value:'DEPRECIATION'}});
  fireEvent.change(screen.getByLabelText('Action record'),{target:{value:rows[0].id}});
  fireEvent.change(screen.getByLabelText('Approval reason'),{target:{value:'UI approved depreciation'}});
  fireEvent.change(screen.getByLabelText('Approved amount in rupees'),{target:{value:'100.01'}});
  fireEvent.click(screen.getByRole('button',{name:'Approve and post action'}));
  await screen.findByText('Approved action and balanced journal posted.');
  await waitFor(async()=>expect((await adapter.getDoc<any>(C.fixedAssets,rows[0].id)).accumulatedDepreciationPaise).toBe(10001));
  await screen.findByText(/UI approved depreciation · Approved by fixture-accountant/);
  const action=(await adapter.queryDocs<any>(C.capitalActions)).find(r=>r.data.recordId===rows[0].id)!;
  const depreciationJournal=await adapter.getDoc<any>(C.journalEntries,action.data.journalId);
  expect(depreciationJournal.lines[0].accountCode).toBe('6600');expect(depreciationJournal.totalDebitPaise).toBe(10001);
  const denied=await fetch('/api/v1/pbos/finance/capital',{method:'POST',headers:{Authorization:'Bearer controlled-fixture-token','Content-Type':'application/json'},body:JSON.stringify({})});expect(denied.status).toBe(403);
  const other=await fetch('/api/v1/pbos/finance/capital?outletId=other-outlet',{headers:{Authorization:'Bearer finance-fixture-token'}});expect(other.status).toBe(403);
});

test('native capital action races prevent principal over-recovery and duplicate depreciation periods without partial journals',async()=>{
  cleanup();setAuthToken('finance-fixture-token');
  const bank=(await adapter.queryDocs<any>(C.bankAccounts)).find(r=>r.data.reference==='ui-finance-bank')!;
  const headers={Authorization:'Bearer finance-fixture-token','Content-Type':'application/json'};
  const post=async(path:string,body:unknown)=>{const response=await fetch(`/api/v1/pbos/finance/capital${path}`,{method:'POST',headers,body:JSON.stringify(body)});return {status:response.status,body:await response.json()};};
  const loan=await post('',{idempotencyKey:'native-loan',kind:'BUSINESS_LOAN',name:'Native concurrent loan',amountPaise:10000,businessDate:'2003-01-01',bankAccountId:bank.id});expect(loan.status).toBe(201);
  const payment={kind:'LOAN_REPAYMENT',recordId:loan.body.record.id,amountPaise:6000,businessDate:'2003-01-02',reason:'Concurrent principal fixture',bankAccountId:bank.id};
  const payments=await Promise.all(['a','b'].map(id=>post('/actions',{...payment,idempotencyKey:`native-payment-${id}`})));
  expect(payments.map(p=>p.status).sort()).toEqual([201,409]);expect((await adapter.getDoc<any>(C.investments,loan.body.record.id)).recoveredPaise).toBe(6000);
  const asset=await post('',{idempotencyKey:'native-depreciation-asset',kind:'ASSET_PURCHASE',name:'Native race asset',amountPaise:10000,businessDate:'2003-01-01',bankAccountId:bank.id,category:'Fixture machine',usefulLifeYears:5,depreciationMethod:'SLM'});expect(asset.status).toBe(201);
  const charge={kind:'DEPRECIATION',recordId:asset.body.record.id,amountPaise:1000,businessDate:'2003-02-01',period:'2003-02',reason:'Concurrent monthly fixture'};
  const charges=await Promise.all(['a','b'].map(id=>post('/actions',{...charge,idempotencyKey:`native-charge-${id}`})));
  expect(charges.map(p=>p.status).sort()).toEqual([201,409]);expect((await adapter.getDoc<any>(C.fixedAssets,asset.body.record.id)).accumulatedDepreciationPaise).toBe(1000);
  const schedules=await Promise.all(['a','b'].map(id=>post('/schedules',{idempotencyKey:`native-schedule-${id}`,recordId:asset.body.record.id,effectiveMonth:'2003-03',residualValuePaise:0})));
  expect(schedules.map(p=>p.status).sort()).toEqual([201,409]);
  const scheduledAsset=await adapter.getDoc<any>(C.fixedAssets,asset.body.record.id);expect(scheduledAsset.accumulatedDepreciationPaise).toBe(1000);expect(scheduledAsset.depreciationSchedule.effectiveMonth).toBe('2003-03');
  const rows=(await adapter.queryDocs<any>(C.capitalActions)).filter(r=>[loan.body.record.id,asset.body.record.id].includes(r.data.recordId));expect(rows).toHaveLength(2);
  for(const r of rows){const j=await adapter.getDoc<any>(C.journalEntries,r.data.journalId);expect(j.totalDebitPaise).toBe(j.totalCreditPaise);}
  const denied=await fetch('/api/v1/pbos/finance/capital/actions',{method:'POST',headers:{...headers,Authorization:'Bearer controlled-fixture-token'},body:JSON.stringify({...payment,idempotencyKey:'forged-cashier-payment'})});expect(denied.status).toBe(403);
});

test('approved schedule UI calculates and posts its next exact charge through native Firestore without posting on schedule approval',async()=>{
  cleanup();setAuthToken('finance-fixture-token');
  const bank=(await adapter.queryDocs<any>(C.bankAccounts)).find(r=>r.data.reference==='ui-finance-bank')!;
  const response=await fetch('/api/v1/pbos/finance/capital',{method:'POST',headers:{Authorization:'Bearer finance-fixture-token','Content-Type':'application/json'},body:JSON.stringify({idempotencyKey:'ui-scheduled-asset',kind:'ASSET_PURCHASE',name:'UI scheduled machine',amountPaise:100001,businessDate:'2004-01-15',bankAccountId:bank.id,category:'Machine',usefulLifeYears:5,depreciationMethod:'SLM'})});expect(response.status).toBe(201);
  const {record}=await response.json();const before=(await adapter.queryDocs(C.journalEntries)).length;
  render(<CanonicalCapitalModule organisationId={500} userRole="accountant"/>);
  await screen.findByText('Investments, Capital & Fixed Assets Register');
  fireEvent.change(screen.getByLabelText('Schedule asset'),{target:{value:record.id}});
  fireEvent.change(screen.getByLabelText('Effective month'),{target:{value:'2004-01'}});
  fireEvent.change(screen.getByLabelText('Residual value in rupees'),{target:{value:'0'}});
  fireEvent.click(screen.getByRole('button',{name:'Approve schedule'}));
  await screen.findByText('Depreciation schedule approved. Charges require a separate posting approval.');
  expect((await adapter.queryDocs(C.journalEntries)).length).toBe(before);
  fireEvent.click(await screen.findByRole('button',{name:'Approve scheduled charge for UI scheduled machine 2004-01'}));
  await screen.findByText('Scheduled depreciation and balanced journal posted.');
  await waitFor(async()=>expect((await adapter.getDoc<any>(C.fixedAssets,record.id)).accumulatedDepreciationPaise).toBe(1667));
  const action=(await adapter.queryDocs<any>(C.capitalActions)).find(r=>r.data.recordId===record.id)!;expect(action.data.period).toBe('2004-01');expect(action.data.businessDate).toBe('2004-01-15');
  const journal=await adapter.getDoc<any>(C.journalEntries,action.data.journalId);expect(journal.totalDebitPaise).toBe(1667);expect(journal.totalCreditPaise).toBe(1667);
  await screen.findByRole('button',{name:'Approve scheduled charge for UI scheduled machine 2004-02'});
});

test('deposit and interest forms post distinct accounting through native Firestore with bounded refunds and unique interest references',async()=>{
  cleanup();setAuthToken('finance-fixture-token');
  const bank=(await adapter.queryDocs<any>(C.bankAccounts)).find(r=>r.data.reference==='ui-finance-bank')!;
  const loan=(await adapter.queryDocs<any>(C.investments)).find(r=>r.data.investorName==='Native concurrent loan')!;
  render(<CanonicalCapitalModule organisationId={500} userRole="accountant"/>);
  await screen.findByText('Investments, Capital & Fixed Assets Register');
  fireEvent.change(screen.getByLabelText('Posting type'),{target:{value:'RENTAL_DEPOSIT'}});
  fireEvent.change(screen.getByLabelText('Name'),{target:{value:'UI rental deposit'}});
  fireEvent.change(screen.getByLabelText('Amount in rupees'),{target:{value:'1000.01'}});
  fireEvent.change(screen.getByLabelText('Business date'),{target:{value:'2005-01-01'}});
  fireEvent.change(screen.getByLabelText('Bank account'),{target:{value:bank.id}});
  fireEvent.click(screen.getByRole('button',{name:'Post capital or asset entry'}));
  await screen.findByText('Register and balanced journal posted.');
  const deposit=(await adapter.queryDocs<any>(C.investments)).find(r=>r.data.investorName==='UI rental deposit')!;
  const journal=await adapter.getDoc<any>(C.journalEntries,deposit.data.journalId);expect(journal.lines[0].accountCode).toBe('1400');expect(journal.totalDebitPaise).toBe(100001);
  fireEvent.change(await screen.findByLabelText('Action type'),{target:{value:'DEPOSIT_REFUND'}});
  fireEvent.change(screen.getByLabelText('Action record'),{target:{value:deposit.id}});
  fireEvent.change(screen.getByLabelText('Posting date'),{target:{value:'2005-01-02'}});
  fireEvent.change(screen.getByLabelText('Approval reason'),{target:{value:'UI actual partial refund'}});
  fireEvent.change(screen.getByLabelText('Approved amount in rupees'),{target:{value:'400.00'}});
  fireEvent.change(screen.getByLabelText('Payment bank account'),{target:{value:bank.id}});
  fireEvent.click(screen.getByRole('button',{name:'Approve and post action'}));
  await screen.findByText('Approved action and balanced journal posted.');
  await waitFor(async()=>expect((await adapter.getDoc<any>(C.investments,deposit.id)).recoveredPaise).toBe(40000));
  const post=async(body:unknown)=>{const response=await fetch('/api/v1/pbos/finance/capital/actions',{method:'POST',headers:{Authorization:'Bearer finance-fixture-token','Content-Type':'application/json'},body:JSON.stringify(body)});return response.status;};
  const refund={kind:'DEPOSIT_REFUND',recordId:deposit.id,amountPaise:60001,businessDate:'2005-01-02',reason:'Native refund race',bankAccountId:bank.id};
  expect((await Promise.all(['a','b'].map(id=>post({...refund,idempotencyKey:`native-deposit-${id}`})))).sort()).toEqual([201,409]);
  expect((await adapter.getDoc<any>(C.investments,deposit.id)).recoveredPaise).toBe(100001);
  fireEvent.change(await screen.findByLabelText('Action type'),{target:{value:'LOAN_INTEREST_PAYMENT'}});
  fireEvent.change(screen.getByLabelText('Action record'),{target:{value:loan.id}});
  fireEvent.change(screen.getByLabelText('Posting date'),{target:{value:'2005-01-03'}});
  fireEvent.change(screen.getByLabelText('Approval reason'),{target:{value:'UI actual loan interest'}});
  fireEvent.change(screen.getByLabelText('Interest payment reference'),{target:{value:'ui-interest-01'}});
  fireEvent.change(screen.getByLabelText('Approved amount in rupees'),{target:{value:'12.34'}});
  fireEvent.change(screen.getByLabelText('Payment bank account'),{target:{value:bank.id}});
  fireEvent.click(screen.getByRole('button',{name:'Approve and post action'}));
  await screen.findByText(/UI actual loan interest · Approved by fixture-accountant/);
  const interest=(await adapter.queryDocs<any>(C.capitalActions)).find(r=>r.data.paymentReference==='UI-INTEREST-01')!;
  expect((await adapter.getDoc<any>(C.journalEntries,interest.data.journalId)).lines[0].accountCode).toBe('6750');expect(interest.data.amountPaise).toBe(1234);
  const payment={kind:'LOAN_INTEREST_PAYMENT',recordId:loan.id,amountPaise:123,businessDate:'2005-01-04',reason:'Native reference race',bankAccountId:bank.id,paymentReference:'native-interest-voucher'};
  expect((await Promise.all(['a','b'].map(id=>post({...payment,idempotencyKey:`native-interest-${id}`})))).sort()).toEqual([201,409]);
  expect((await adapter.getDoc<any>(C.investments,loan.id)).recoveredPaise).toBe(loan.data.recoveredPaise);
  expect((await adapter.queryDocs<any>(C.capitalActions)).filter(r=>r.data.paymentReference==='NATIVE-INTEREST-VOUCHER')).toHaveLength(1);
});

test('agreement form versions source fields without a journal and native concurrent edits preserve principal recovery',async()=>{
  cleanup();setAuthToken('finance-fixture-token');
  const loan=(await adapter.queryDocs<any>(C.investments)).find(r=>r.data.investorName==='Native concurrent loan')!;
  const bank=(await adapter.queryDocs<any>(C.bankAccounts)).find(r=>r.data.reference==='ui-finance-bank')!;
  const before=(await adapter.queryDocs(C.journalEntries)).length;
  render(<CanonicalCapitalModule organisationId={500} userRole="accountant"/>);
  await screen.findByText('Investments, Capital & Fixed Assets Register');
  fireEvent.change(screen.getByLabelText('Agreement funding record'),{target:{value:loan.id}});
  fireEvent.change(screen.getByLabelText('Agreement reference'),{target:{value:'UI loan agreement'}});
  fireEvent.change(screen.getByLabelText('Nominal loan interest in basis points'),{target:{value:'1250'}});
  fireEvent.click(screen.getByRole('button',{name:'Approve agreement revision'}));
  await screen.findByText('Agreement revision recorded. No financial charge generated.');
  await screen.findByText(/UI loan agreement · Revision 1 · Approved by fixture-accountant/);
  await screen.findByText(/Nominal agreement interest 12.5%/);
  expect((await adapter.queryDocs(C.journalEntries)).length).toBe(before);
  const headers={Authorization:'Bearer finance-fixture-token','Content-Type':'application/json'};
  const post=async(path:string,body:unknown)=>{const response=await fetch(`/api/v1/pbos/finance/capital/${path}`,{method:'POST',headers,body:JSON.stringify(body)});return response.status;};
  const terms={recordId:loan.id,expectedRevision:1,agreementReference:'Native signed amendment',ownershipBasisPoints:null,interestBasisPoints:1000};
  const results=await Promise.all([post('terms',{...terms,idempotencyKey:'native-terms-amendment'}),post('actions',{kind:'LOAN_REPAYMENT',recordId:loan.id,idempotencyKey:'native-terms-repayment',amountPaise:1000,businessDate:'2005-01-05',reason:'Principal concurrent with agreement',bankAccountId:bank.id})]);
  expect(results).toEqual([201,201]);
  const current=await adapter.getDoc<any>(C.investments,loan.id);expect(current.termsRevision).toBe(2);expect(current.recoveredPaise).toBe(loan.data.recoveredPaise+1000);expect(current.interestRatePercent).toBe(10);
  const edits=await Promise.all(['a','b'].map((key,i)=>post('terms',{...terms,idempotencyKey:`native-terms-editor-${key}`,expectedRevision:2,interestBasisPoints:800+i*100})));
  expect(edits.sort()).toEqual([201,409]);
  const history=(await adapter.queryDocs<any>(C.capitalTerms)).filter(r=>r.data.recordId===loan.id);expect(history).toHaveLength(3);expect(history.find(r=>r.data.revision===1)!.data.interestBasisPoints).toBe(1250);
  const denied=await fetch('/api/v1/pbos/finance/capital/terms',{method:'POST',headers:{...headers,Authorization:'Bearer controlled-fixture-token'},body:JSON.stringify({...terms,idempotencyKey:'forged-cashier-terms'})});expect(denied.status).toBe(403);
});

test('original accounting UI shows reconciled posted profit for the selected period, including actual other income and depreciation',async()=>{
  cleanup();setAuthToken('finance-fixture-token');
  // Controlled reporting fixtures in the demo emulator. Real sale producer/credit-note costing is
  // independently exercised in pbos-ledger.test.ts; no production records are used here.
  const scope={orgId:500,outletId:'valayapatty-main'};const date='2001-01-01';
  const post=async(id:string,lines:any[])=>{
    const row=createBalancedJournalEntry({id,branchId:scope.outletId,referenceId:'report-fixture',narration:'Controlled report fixture',postedBy:'fixture-accountant',lines});
    await adapter.setDoc(C.journalEntries,id,{...row,...scope,date});
  };
  await post('report-invoice',[
    {accountCode:'1010',accountName:'Cash',debitPaise:10500,creditPaise:0},
    {accountCode:'4000',accountName:'Sales',debitPaise:0,creditPaise:10000},
    {accountCode:'2100',accountName:'GST',debitPaise:0,creditPaise:500},
  ]);
  await post('report-cost',[
    {accountCode:'5000',accountName:'COGS',debitPaise:4000,creditPaise:0},
    {accountCode:'1200',accountName:'Inventory',debitPaise:0,creditPaise:4000},
  ]);
  await post('report-depreciation',[
    {accountCode:'6600',accountName:'Depreciation',debitPaise:1000,creditPaise:0},
    {accountCode:'1590',accountName:'Accumulated depreciation',debitPaise:0,creditPaise:1000},
  ]);
  await post('report-other-income',[
    {accountCode:'1010',accountName:'Cash',debitPaise:100,creditPaise:0},
    {accountCode:'4900',accountName:'Other income',debitPaise:0,creditPaise:100},
  ]);
  await adapter.setDoc(C.bills,'report-fixture',{...scope,billId:'report-fixture',createdAt:`${date}T12:00:00.000Z`,paymentStatus:'confirmed',costingStatus:'complete',
    commercialSale:{discountPaise:0,cogsPaise:4000}});
  await adapter.setDoc(C.gstRegisters,'report-fixture',{...scope,billId:'report-fixture',kind:'invoice',createdAt:`${date}T12:00:00.000Z`,netPaise:10000,taxPaise:500,totalPaise:10500});
  render(<CanonicalAccountingModule organisationId={500} userRole="accountant" />);
  fireEvent.change(screen.getByLabelText('From'),{target:{value:date}});
  fireEvent.change(screen.getByLabelText('Through'),{target:{value:date}});
  const result=await screen.findByText(/Posted Net Result/);
  expect(result.nextElementSibling?.textContent?.replace(/\s/g,'')).toBe('₹51.00');
  expect(screen.getByText('Other Recorded Income').nextElementSibling?.textContent?.replace(/\s/g,'')).toBe('₹1.00');
  expect(screen.getByText('Less: Posted Depreciation').nextElementSibling?.textContent?.replace(/\s/g,'')).toBe('-₹10.00');
  // This report-only stub is not a valid checkout invoice and must not leak into subsequent sale fixtures.
  await adapter.deleteDoc(C.bills,'report-fixture');
  await adapter.deleteDoc(C.gstRegisters,'report-fixture');
});

test('cash expense and blind close serialize on the same native Firestore drawer without partial expense journals',async()=>{
  cleanup();const shift=await openCanonicalShift(adapter,'valayapatty-main','fixture-accountant',{cashierUid:'fixture-cashier',cashierName:'Fixture cashier',
    deviceId:'fixture-terminal',openingCashPaise:10000,openingPettyCashPaise:0,configuredPettyFloatPaise:0},500);
  const [expenseResponse,closeResponse]=await Promise.all([
    fetch('/api/v1/pbos/finance/expenses',{method:'POST',headers:{Authorization:'Bearer finance-fixture-token','Content-Type':'application/json','X-Organisation-Id':'500'},
      body:JSON.stringify({idempotencyKey:'native-cash-expense-race',category:'RENT',payee:'Fixture vendor',description:'Native drawer expense fixture',amountPaise:1500,
        businessDate:new Date().toISOString().slice(0,10),funding:'CASH',shiftId:shift.id})}),
    fetch(`/api/v1/pbos/cashier-shifts/${shift.id}/close`,{method:'POST',headers:{Authorization:'Bearer controlled-fixture-token','Content-Type':'application/json','X-Organisation-Id':'500'},
      body:JSON.stringify({countedCashPaise:8500})}),
  ]);
  expect(closeResponse.status).toBe(200);
  expect([201,409]).toContain(expenseResponse.status);
  const closed=await adapter.getDoc<any>(C.shifts,shift.id);expect(closed.status).toBe('CLOSED');
  const expenses=(await adapter.queryDocs<any>(C.dailyExpenses)).filter(r=>r.data.description==='Native drawer expense fixture');
  const expenseJournals=(await adapter.queryDocs<any>(C.journalEntries)).filter(r=>r.data.narration==='Native drawer expense fixture');
  if(expenseResponse.status===201){
    expect(expenses).toHaveLength(1);expect(expenseJournals).toHaveLength(1);expect(closed.expectedSalesCashPaise).toBe(8500);expect(closed.cashVariancePaise).toBe(0);
    expect(await adapter.getDoc(C.journalEntries,expenses[0].data.journalId)).not.toBeNull();
  }else{
    expect(expenses).toHaveLength(0);expect(expenseJournals).toHaveLength(0);expect(closed.expectedSalesCashPaise).toBe(10000);expect(closed.cashVariancePaise).toBe(-1500);
  }
  for(const row of await adapter.queryDocs<any>(C.journalEntries))expect(row.data.totalDebitPaise).toBe(row.data.totalCreditPaise);
});

test('original refund UI preserves digital refund drawer cash through API and native Firestore blind close',async()=>{
 cleanup();setAuthToken('controlled-fixture-token');
 const shift=await openCanonicalShift(adapter,'valayapatty-main','fixture-manager',{cashierUid:'fixture-cashier',cashierName:'Fixture cashier',deviceId:'refund-ui',openingCashPaise:10000,openingPettyCashPaise:0,configuredPettyFloatPaise:0},500);
 const headers={Authorization:'Bearer controlled-fixture-token','Content-Type':'application/json','X-Organisation-Id':'500'};
 const capture=await fetch('/api/v1/pbos/bills',{method:'POST',headers,body:JSON.stringify({outletId:'valayapatty-main',items:[{sku:'UI-COFFEE',qty:1}],paymentMode:'cash',paymentStatus:'confirmed',idempotencyKey:'refund-ui-capture',commercial:{lines:[{sku:'UI-COFFEE',qty:1}],orderType:'DINE_IN',discountPercent:0,tenders:[{method:'CASH',amountPaise:6000}]}})});
 const captured=await capture.json();expect(capture.status,JSON.stringify(captured)).toBe(201);const {bill}=captured;
 setAuthToken('refund-manager-token');render(<CanonicalPosBillingModule userRole="manager" />);
 const returns=await screen.findByRole('button',{name:/Returns \(/});fireEvent.click(returns);
 fireEvent.change(screen.getByLabelText('Select Paid Bill'),{target:{value:bill.billId}});
 fireEvent.click(screen.getByRole('button',{name:'Process Refund & Post Reversal'}));
 await screen.findByText(new RegExp(`Refund ${bill.billNumber} posted`));
 const note=await adapter.getDoc<any>(C.creditNotes,bill.billId);expect(note).toMatchObject({refundMethod:'UPI',cashShiftId:null,drawerAttributionVersion:1,amountPaise:6000});
 const response=await fetch('/api/v1/pbos/pos/shifts/close',{method:'POST',headers,body:JSON.stringify({shiftId:shift.id,aggregateCashPaise:16000,countedPettyCashPaise:0})});
 expect(response.status).toBe(200);const blind=await response.json();expect(blind.cashVariancePaise).toBe(0);expect(blind.expectedCashPaise).toBeUndefined();
 expect((await adapter.getDoc<any>(C.shifts,shift.id)).expectedSalesCashPaise).toBe(16000);cleanup();
});

test('native refund versus blind close race cannot debit a closed drawer or omit a committed cash refund',async()=>{
 cleanup();const shift=await openCanonicalShift(adapter,'valayapatty-main','fixture-manager',{cashierUid:'fixture-cashier',cashierName:'Fixture cashier',deviceId:'refund-race',openingCashPaise:10000,openingPettyCashPaise:0,configuredPettyFloatPaise:0},500);
 const headers={Authorization:'Bearer controlled-fixture-token','Content-Type':'application/json','X-Organisation-Id':'500'};
 const capture=await fetch('/api/v1/pbos/bills',{method:'POST',headers,body:JSON.stringify({outletId:'valayapatty-main',items:[{sku:'UI-COFFEE',qty:1}],paymentMode:'cash',paymentStatus:'confirmed',idempotencyKey:'refund-close-race',commercial:{lines:[{sku:'UI-COFFEE',qty:1}],orderType:'DINE_IN',discountPercent:0,tenders:[{method:'CASH',amountPaise:6000}]}})});expect(capture.status).toBe(201);const {bill}=await capture.json();
 const [refund,close]=await Promise.all([
  fetch('/api/v1/pbos/pos/refunds',{method:'POST',headers:{...headers,Authorization:'Bearer finance-fixture-token'},body:JSON.stringify({billId:bill.billId,reason:'Native refund race',refundMethod:'CASH'})}),
  fetch('/api/v1/pbos/pos/shifts/close',{method:'POST',headers,body:JSON.stringify({shiftId:shift.id,aggregateCashPaise:10000,countedPettyCashPaise:0})})
 ]);
 expect(close.status).toBe(200);expect([200,409]).toContain(refund.status);
 const closed=await adapter.getDoc<any>(C.shifts,shift.id);const note=await adapter.getDoc<any>(C.creditNotes,bill.billId);
 expect(closed.status).toBe('CLOSED');expect(closed.expectedSalesCashPaise).toBe(refund.status===200?10000:16000);
 expect(Boolean(note)).toBe(refund.status===200);
 if(note)expect(note.cashShiftId).toBe(shift.id);
 const journal=await adapter.queryDocs<any>(C.journalEntries);for(const row of journal)expect(row.data.totalDebitPaise).toBe(row.data.totalCreditPaise);
});

test('pending cancellation endpoint rejects accountant and foreign outlet requests',async()=>{
 for(const [token,outlet] of [['finance-fixture-token','valayapatty-main'],['controlled-fixture-token','other-outlet']]){
  const response=await nodeFetch(base+'/api/v1/pbos/bills/nonexistent/cancel-pending',{method:'POST',headers:{Authorization:'Bearer '+token,'X-Outlet-Id':outlet,'Content-Type':'application/json'},body:'{}'});
  expect(response.status).toBe(403);
 }
});
