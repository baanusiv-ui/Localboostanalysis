import test from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryPbosAdapter, PBOS_FIRESTORE_COLLECTIONS as C } from '../src/services/pbos-firestore-store.ts';
import { reconcileBankBatch } from '../src/services/pbos-bank-reconciliation.ts';
import { getPbosOperationalState, syncOfflineBillsBatch } from '../src/services/pbos-internal-workflows.ts';
import { openCanonicalShift, closeCanonicalShift } from '../src/services/pbos-shift-accounting.ts';
import { priceCommercialCheckout } from '../src/services/pbos-commercial-pricing.ts';

test('scoped gateway batch accepts original invoice references, posts exact fees once and rejects alias duplicates', async () => {
  const a = createInMemoryPbosAdapter();
  const context = { orgId: 11, outletId: 'outlet-a', uid: 'owner', role: 'owner', authorizedOutletIds: ['outlet-a'] };
  await a.setDoc(C.bills, 'bill-a', { orgId: 11, outletId: 'outlet-a', billId: 'bill-a', billNumber: 'PNG-TEST-1',
    paymentStatus: 'confirmed', commercialSale: { paymentSplits: [{ method: 'UPI', amountPaise: 10000 }] } });
  await a.setDoc(C.bankTransactions, 'statement-a', { orgId: 11, outletId: 'outlet-a', id: 'statement-a', utr: 'fixture-utr',
    direction: 'CREDIT', status: 'UNMATCHED', amountPaise: 9800 });
  const batch = { batchRef: 'fixture-utr', mode: 'UPI' as const, statementId: 'statement-a', billIds: ['PNG-TEST-1'], gatewayFeePaise: 200 };
  await assert.rejects(reconcileBankBatch(a, { ...context, orgId: 12 }, batch));
  await assert.rejects(reconcileBankBatch(a, context, { ...batch, billIds: ['bill-a', 'PNG-TEST-1'] }), (e: any) => e.code === 'DUPLICATE_BILL');
  const outcomes = await Promise.allSettled([reconcileBankBatch(a, context, batch), reconcileBankBatch(a, context, batch)]);
  assert.equal(outcomes.filter(r => r.status === 'fulfilled').length, 1);
  const journals = await a.queryDocs<any>(C.journalEntries);
  assert.equal(journals.length, 1); assert.equal(journals[0].data.orgId, 11);
  assert.equal(journals[0].data.totalDebitPaise, 10000); assert.equal(journals[0].data.totalCreditPaise, 10000);
  assert.equal(journals[0].data.lines.find((l: any) => l.accountCode === '6500').debitPaise, 200);
});

test('tenant-bound offline capture commits in its open shift and acknowledges replay after that shift closes', async () => {
  const a = createInMemoryPbosAdapter(); const outletId = 'valayapatty-main';
  const state = await getPbosOperationalState(outletId, { adapter: a });
  const shift = await openCanonicalShift(a, outletId, 'owner', { cashierUid: 'cashier', cashierName: 'Fixture cashier',
    deviceId: 'fixture-terminal', openingCashPaise: 0, openingPettyCashPaise: 0, configuredPettyFloatPaise: 0 }, 11);
  const checkout = { lines: [{ sku: state.catalog[0].sku, qty: 1 }], orderType: 'TAKEAWAY' as const, discountPercent: 0, tenders: [] };
  const total = priceCommercialCheckout(state.catalog, checkout, false).totals.totalPaise;
  const capture = { orgId: 11, outletId, actorUid: 'cashier', idempotencyKey: 'scoped-offline-fixture', offlineCreatedAt: new Date().toISOString(),
    paymentMode: 'cash' as const, paymentStatus: 'confirmed' as const, items: checkout.lines,
    commercial: { ...checkout, tenders: [{ method: 'CASH' as const, amountPaise: total }] } };
  const sync = (offlineBills = [capture]) => syncOfflineBillsBatch({ orgId: 11, outletId, createdByUid: 'cashier', createdByRole: 'cashier', adapter: a, offlineBills });
  const denied = await sync([{ ...capture, orgId: 12 }]);
  assert.equal(denied.acknowledgments[0].status, 'rejected');
  assert.equal(denied.acknowledgments[0].code, 'OFFLINE_SCOPE_UNVERIFIED');
  assert.equal((await a.queryDocs(C.bills)).length, 0);
  const first = await sync();
  assert.equal(first.acknowledgments.length, 1);
  assert.equal(first.acknowledgments[0].status, 'committed');
  await closeCanonicalShift(a, outletId, 'cashier', { shiftId: shift.id, aggregateCashPaise: total, countedPettyCashPaise: 0 }, 11);
  const replay = await sync();
  assert.equal(replay.acknowledgments.length, 1);
  assert.equal(replay.acknowledgments[0].status, 'duplicate');
  assert.equal(replay.acknowledgments[0].billId, first.acknowledgments[0].billId);
  const bills = await a.queryDocs<any>(C.bills);
  assert.equal(bills.length, 1); assert.equal(bills[0].data.orgId, 11); assert.equal(bills[0].data.commercialSale.shiftId, shift.id);
});
