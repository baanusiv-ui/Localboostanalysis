import { beforeAll, afterAll, expect, test, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';
import express from 'express';
import type { Server } from 'node:http';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
vi.mock('../../src/lib/firebase', () => ({ auth: { currentUser: { uid: 'fixture-cashier' } } }));
import { CanonicalPosBillingModule } from '../../src/components/pos/CanonicalPosBillingModule';
import { pbosProtectedRouter } from '../../src/routes/pbos';
import { setAuthMemberResolverForTests } from '../../src/middleware/auth';
import { adminAuth } from '../../src/lib/firebase-admin';
import { setAuthToken } from '../../src/lib/api';
import { createFirestoreAdminPbosAdapter, setPbosPersistenceAdapterForTests, PBOS_FIRESTORE_COLLECTIONS as C } from '../../src/services/pbos-firestore-store';

if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8085') throw new Error('Only the local demo emulator is allowed.');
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
  render(<CanonicalPosBillingModule userRole="cashier" />);
  const productButton = await screen.findByRole('button', { name: /Acceptance coffee/ });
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
  expect((await adapter.queryDocs<any>(C.heldBills))[0].data.status).toBe('billed');
  const journal = await adapter.queryDocs<any>(C.journalEntries);
  expect(journal.some((entry) => entry.data.referenceId === bills[0].data.billNumber)).toBe(true);
  for (const entry of journal) expect(entry.data.totalDebitPaise).toBe(entry.data.totalCreditPaise);
  await waitFor(() => expect(screen.getByText(/Download PDF/)).toBeTruthy());
  const denied = await fetch('/api/v1/pbos/pos/workspace?outletId=other-outlet', { headers: { Authorization: 'Bearer controlled-fixture-token' } });
  expect(denied.status).toBe(403);
  const finances = await fetch('/api/v1/pbos/finance/summary', { headers: { Authorization: 'Bearer controlled-fixture-token' } });
  expect(finances.status).toBe(403);
});
