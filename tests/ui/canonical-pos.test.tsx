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
import { openCanonicalShift } from '../../src/services/pbos-shift-accounting';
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
  vi.spyOn(adminAuth, 'verifyIdToken').mockImplementation(async () => ({ uid: 'fixture-cashier', email: 'cashier@fixture.test', email_verified: true } as any));
  setAuthMemberResolverForTests(async () => ({ organisationId: 500, role: 'cashier', assignedOutletIds: ['valayapatty-main'],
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
