import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  PBOS_FIRESTORE_COLLECTIONS,
  PbosPersistenceError,
  createInMemoryPbosAdapter,
  decryptOfflineBillQueueEntry,
  encryptOfflineBillQueueEntry,
  migrateLegacyJsonStoreToFirestore,
  type PbosPersistenceAdapter,
} from '../src/services/pbos-firestore-store.ts';
import {
  confirmBillPayment,
  getPbosOperationalState,
  recordBillAndRunWorkflows,
  recordPurchaseAndAddFifoLot,
  resetPbosStoreForTests,
  retryFailedReceiptDispatches,
  setPbosWhatsappDispatcherForTests,
  syncOfflineBillsBatch,
} from '../src/services/pbos-internal-workflows.ts';
import {
  approveMigrationCutover,
  executeMigrationRun,
  PBOS_MASTER_FIREBASE_TARGET,
  reconcileMigrationRun,
  resetMigrationStoreForTests,
  rollbackMigrationRun,
  type FirebaseDbTarget,
  type MigrationDataAdapter,
  type MigrationDocumentRecord,
} from '../src/services/pbos-migration-service.ts';
import { verifyOrganisationScope, verifyOutletAccess } from '../src/lib/pbos-rbac.ts';
import { requirePbosPermission } from '../src/routes/pbos.ts';
import {
  requireAuth,
  requireRole,
  setAuthMemberResolverForTests,
  type AuthRequest,
} from '../src/middleware/auth.ts';
import { adminAuth } from '../src/lib/firebase-admin.ts';

const C = PBOS_FIRESTORE_COLLECTIONS;

function invokeMiddleware(
  mw: (req: AuthRequest, res: any, next: () => void) => unknown,
  reqOverrides: Partial<AuthRequest> & {
    headers?: Record<string, string>;
    query?: Record<string, unknown>;
    body?: Record<string, unknown>;
  }
): Promise<{ statusCode: number; body: any; nextCalled: boolean; req: AuthRequest }> {
  return new Promise((resolve) => {
    let statusCode = 200;
    let body: any = null;
    let nextCalled = false;
    const req = {
      headers: {},
      query: {},
      body: {},
      ...reqOverrides,
    } as AuthRequest;
    const res = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(payload: unknown) {
        body = payload;
        resolve({ statusCode, body, nextCalled, req });
        return this;
      },
      setHeader() {
        return this;
      },
    } as any;

    const out = mw(req, res, () => {
      nextCalled = true;
      resolve({ statusCode, body, nextCalled, req });
    });
    if (out && typeof (out as Promise<unknown>).then === 'function') {
      (out as Promise<unknown>).catch((err) => {
        statusCode = 500;
        body = { error: String(err) };
        resolve({ statusCode, body, nextCalled, req });
      });
    }
  });
}

test('1. Durable persistence survives container replacement across fresh workflow invocations', async () => {
  await resetPbosStoreForTests();
  const adapterA = createInMemoryPbosAdapter();

  await recordPurchaseAndAddFifoLot({
    outletId: 'valayapatty-main',
    ingredientCode: 'ING-COFFEE-DECOCTION',
    quantityPurchased: 20,
    unitCostInr: 680,
    lotId: 'LOT-FRESH-01',
    supplierName: 'Kumbakonam Roasters',
    invoiceRef: 'INV-ROAST-101',
    expiryDate: '2027-01-15',
    recordedByRole: 'manager',
    adapter: adapterA,
  });

  const billed = await recordBillAndRunWorkflows({
    outletId: 'valayapatty-main',
    paymentMode: 'upi',
    paymentStatus: 'confirmed',
    customerName: 'Karthik',
    customerPhone: '+919840011223',
    whatsappOptIn: false,
    items: [{ sku: 'PG-001', qty: 4 }],
    idempotencyKey: 'persist-survive-001',
    createdByRole: 'cashier',
    adapter: adapterA,
  });
  assert.equal(billed.duplicate, false);

  // Fresh adapter simulating a new stateless container reading the exact durable backing store
  const adapterB = createInMemoryPbosAdapter(adapterA.backingStore);
  const stateAfterRestart = await getPbosOperationalState('valayapatty-main', {
    adapter: adapterB,
  });

  assert.equal(stateAfterRestart.bills.length, 1);
  assert.equal(stateAfterRestart.bills[0].billId, billed.bill.billId);
  assert.equal(stateAfterRestart.purchases.length, 1);
  assert.equal(stateAfterRestart.purchases[0].lotId, 'LOT-FRESH-01');
  assert.equal(stateAfterRestart.analytics.totalBills, 1);
  assert.ok(stateAfterRestart.loyaltyCustomers.length === 1);
  const coffeeBatch = stateAfterRestart.inventory.find(
    (b) => b.ingredientCode === 'ING-COFFEE-DECOCTION'
  );
  assert.ok(coffeeBatch);
  assert.ok(coffeeBatch.lots.some((l) => l.lotId === 'LOT-FRESH-01'));
});

test('2. Safe legacy pbos-store.json migration imports missing docs and NEVER overwrites existing Firestore docs', async () => {
  const adapter = createInMemoryPbosAdapter();
  await adapter.setDoc(C.bills, 'BILL-EXISTING-1', {
    billId: 'BILL-EXISTING-1',
    outletId: 'valayapatty-main',
    grandTotalInr: 999,
    paymentStatus: 'confirmed',
    sourceMarker: 'authoritative_firestore',
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pbos-legacy-mig-'));
  const legacyPath = path.join(tmpDir, 'pbos-store.json');
  fs.writeFileSync(
    legacyPath,
    JSON.stringify({
      bills: [
        {
          billId: 'BILL-EXISTING-1',
          outletId: 'valayapatty-main',
          grandTotalInr: 111,
          paymentStatus: 'confirmed',
          sourceMarker: 'stale_json',
        },
        {
          billId: 'BILL-LEGACY-2',
          outletId: 'valayapatty-main',
          grandTotalInr: 220,
          paymentStatus: 'confirmed',
        },
      ],
      orders: [
        {
          orderId: 'ORD-LEGACY-1',
          outletId: 'valayapatty-main',
          status: 'completed',
        },
      ],
    }),
    'utf8'
  );

  try {
    const res = await migrateLegacyJsonStoreToFirestore(adapter, legacyPath);
    assert.equal(res.sourceFound, true);
    assert.equal(res.migratedCount, 2);
    assert.equal(res.skippedExistingCount, 1);

    const existing = await adapter.getDoc<Record<string, any>>(C.bills, 'BILL-EXISTING-1');
    assert.equal(existing?.grandTotalInr, 999);
    assert.equal(existing?.sourceMarker, 'authoritative_firestore');

    const importedBill = await adapter.getDoc<Record<string, any>>(C.bills, 'BILL-LEGACY-2');
    assert.equal(importedBill?.grandTotalInr, 220);
    assert.equal(importedBill?._migratedFromLegacyJson, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('3. Concurrent Promise.all billing + duplicate idempotency suppression prevent double inventory deduction', async () => {
  await resetPbosStoreForTests();
  const adapter = createInMemoryPbosAdapter();

  await getPbosOperationalState('valayapatty-main', { adapter });
  const initialBatch = await adapter.getDoc<any>(
    C.inventory,
    'valayapatty-main__ING-COFFEE-DECOCTION'
  );
  const startingQty = initialBatch.totalQuantity;

  const [b1, b2, b3] = await Promise.all([
    recordBillAndRunWorkflows({
      outletId: 'valayapatty-main',
      paymentMode: 'upi',
      paymentStatus: 'confirmed',
      items: [{ sku: 'PG-001', qty: 2 }],
      idempotencyKey: 'concurrent-key-alpha',
      createdByRole: 'cashier',
      adapter,
    }),
    recordBillAndRunWorkflows({
      outletId: 'valayapatty-main',
      paymentMode: 'upi',
      paymentStatus: 'confirmed',
      items: [{ sku: 'PG-001', qty: 2 }],
      idempotencyKey: 'concurrent-key-alpha', // exact duplicate racing concurrently
      createdByRole: 'cashier',
      adapter,
    }),
    recordBillAndRunWorkflows({
      outletId: 'valayapatty-main',
      paymentMode: 'cash',
      paymentStatus: 'confirmed',
      items: [{ sku: 'PG-001', qty: 3 }],
      idempotencyKey: 'concurrent-key-beta',
      createdByRole: 'cashier',
      adapter,
    }),
  ]);

  const alphaDuplicates = [b1, b2].filter((r) => r.duplicate).length;
  assert.equal(alphaDuplicates, 1);
  assert.equal(b3.duplicate, false);

  const state = await getPbosOperationalState('valayapatty-main', { adapter });
  assert.equal(state.bills.length, 2);

  // Recipe PG-001 uses 0.014 kg coffee decoction per cup -> 5 cups = 0.070 kg deducted
  const finalBatch = state.inventory.find((i) => i.ingredientCode === 'ING-COFFEE-DECOCTION')!;
  const expectedDeducted = 5 * 0.014;
  assert.ok(Math.abs(startingQty - finalBatch.totalQuantity - expectedDeducted) < 0.001);
});

test('4. Forced Firestore persistence failure throws 503 PbosPersistenceError with zero confirmation, loyalty, or WhatsApp dispatch', async () => {
  await resetPbosStoreForTests();
  const backingAdapter = createInMemoryPbosAdapter();
  await getPbosOperationalState('valayapatty-main', { adapter: backingAdapter });

  let whatsappDispatchCount = 0;
  setPbosWhatsappDispatcherForTests(async () => {
    whatsappDispatchCount += 1;
    return {
      accepted: true,
      deliveryMode: 'meta_cloud_api',
      providerMessageId: 'wamid.should_never_happen',
      status: 'sent',
    };
  });

  const failingAdapter: PbosPersistenceAdapter = {
    ...backingAdapter,
    async runTransaction() {
      throw new PbosPersistenceError('FIRESTORE_UNAVAILABLE', 'Simulated Firestore outage', 503);
    },
  };

  try {
    await assert.rejects(
      () =>
        recordBillAndRunWorkflows({
          outletId: 'valayapatty-main',
          paymentMode: 'upi',
          paymentStatus: 'confirmed',
          customerName: 'Fail Test',
          customerPhone: '+919876500001',
          whatsappOptIn: true,
          items: [{ sku: 'PG-001', qty: 1 }],
          idempotencyKey: 'fail-tx-001',
          createdByRole: 'cashier',
          adapter: failingAdapter,
        }),
      (err: unknown) => {
        assert.ok(err instanceof PbosPersistenceError);
        assert.equal(err.statusCode, 503);
        return true;
      }
    );

    assert.equal(whatsappDispatchCount, 0);
    const state = await getPbosOperationalState('valayapatty-main', { adapter: backingAdapter });
    assert.equal(state.bills.length, 0);
    assert.equal(state.loyaltyCustomers.length, 0);
  } finally {
    setPbosWhatsappDispatcherForTests(null);
  }
});

test('5. Pending bills withhold revenue, loyalty, and WhatsApp dispatch until confirmBillPayment, and receipt URL uses verified HTTPS', async () => {
  await resetPbosStoreForTests();
  const adapter = createInMemoryPbosAdapter();

  let dispatches = 0;
  setPbosWhatsappDispatcherForTests(async (input) => {
    dispatches += 1;
    assert.ok(input.receiptUrl.startsWith('https://'), 'Receipt URL must be absolute verified HTTPS');
    assert.ok(!input.receiptUrl.startsWith('/'), 'Receipt URL must not be relative');
    return {
      accepted: true,
      deliveryMode: 'meta_cloud_api',
      providerMessageId: 'wamid.HBgMOTE5ODc2NTQzMjEwVAgARGBI',
      status: 'sent',
    };
  });

  try {
    const pendingRes = await recordBillAndRunWorkflows({
      outletId: 'valayapatty-main',
      paymentMode: 'upi',
      paymentStatus: 'pending',
      customerName: 'Meenakshi',
      customerPhone: '+919876543211',
      whatsappOptIn: true,
      items: [{ sku: 'PG-001', qty: 2 }],
      idempotencyKey: 'pending-flow-01',
      createdByRole: 'cashier',
      adapter,
    });

    assert.equal(pendingRes.bill.paymentStatus, 'pending');
    assert.equal(dispatches, 0);
    assert.equal(pendingRes.analytics.confirmedRevenueInr, 0);
    assert.equal(pendingRes.loyaltyProfile, null);

    const confirmedRes = await confirmBillPayment({
      billId: pendingRes.bill.billId,
      outletId: 'valayapatty-main',
      paymentReference: 'UTR123456789',
      customerPhone: '+919876543211',
      whatsappOptIn: true,
      adapter,
    });

    assert.equal(confirmedRes.bill.paymentStatus, 'confirmed');
    assert.equal(confirmedRes.bill.whatsappReceiptStatus, 'api_submitted');
    assert.equal(confirmedRes.bill.whatsappProviderMessageId, 'wamid.HBgMOTE5ODc2NTQzMjEwVAgARGBI');
    assert.equal(confirmedRes.receiptDelivery?.acceptanceStatus, 'accepted_by_provider');
    assert.equal(dispatches, 1);
    assert.ok(confirmedRes.analytics.confirmedRevenueInr > 0);
    assert.ok(confirmedRes.loyaltyProfile && confirmedRes.loyaltyProfile.loyaltyPoints >= 1);
  } finally {
    setPbosWhatsappDispatcherForTests(null);
  }
});

test('6. Sandbox or failed Meta WhatsApp never fakes api_submitted and retries reuse exact idempotencyKey', async () => {
  await resetPbosStoreForTests();
  const adapter = createInMemoryPbosAdapter();
  const seenKeys: string[] = [];

  setPbosWhatsappDispatcherForTests(async (input) => {
    seenKeys.push(input.idempotencyKey);
    return {
      accepted: false,
      deliveryMode: 'inbox_sandbox',
      providerMessageId: 'wamid.sandbox_local_1',
      status: 'sandbox_queued',
      error: 'WHATSAPP_ACCESS_TOKEN missing',
    };
  });

  try {
    const first = await recordBillAndRunWorkflows({
      outletId: 'valayapatty-main',
      paymentMode: 'upi',
      paymentStatus: 'confirmed',
      customerName: 'Senthil',
      customerPhone: '+919894012345',
      whatsappOptIn: true,
      items: [{ sku: 'PG-002', qty: 1 }],
      idempotencyKey: 'wa-retry-bill-01',
      createdByRole: 'cashier',
      adapter,
    });

    assert.notEqual(first.bill.whatsappReceiptStatus, 'api_submitted');
    assert.equal(first.bill.whatsappReceiptStatus, 'queued_retry');
    assert.equal(first.receiptDelivery?.acceptanceStatus, 'queued_retry');

    const retriesBefore = await adapter.queryDocs<any>(C.failedEventRetries);
    assert.equal(retriesBefore.length, 1);
    assert.equal(retriesBefore[0].data.idempotencyKey, 'wa-retry-bill-01:wa_receipt');
    assert.equal(seenKeys[0], 'wa-retry-bill-01:wa_receipt');

    // Now switch to live Meta acceptance and retry
    setPbosWhatsappDispatcherForTests(async (input) => {
      seenKeys.push(input.idempotencyKey);
      return {
        accepted: true,
        deliveryMode: 'meta_cloud_api',
        providerMessageId: 'wamid.LIVE_RETRY_9988',
        status: 'sent',
      };
    });

    const retryOutcome = await retryFailedReceiptDispatches({
      outletId: 'valayapatty-main',
      adapter,
    });

    assert.equal(retryOutcome.attempted, 1);
    assert.equal(retryOutcome.succeeded, 1);
    assert.equal(seenKeys.length, 2);
    assert.equal(seenKeys[0], seenKeys[1], 'Retry MUST preserve exact deterministic idempotencyKey');

    const updatedBill = await adapter.getDoc<any>(C.bills, first.bill.billId);
    assert.equal(updatedBill.whatsappReceiptStatus, 'api_submitted');
    assert.equal(updatedBill.whatsappProviderMessageId, 'wamid.LIVE_RETRY_9988');
  } finally {
    setPbosWhatsappDispatcherForTests(null);
  }
});

test('7. Offline POS AES-256-GCM encryption/decryption round-trip, tamper rejection, and offline batch dedupe', async () => {
  await resetPbosStoreForTests();
  const adapter = createInMemoryPbosAdapter();
  const secret = 'test-pbos-offline-vault-key-32bytes!';

  const payload = {
    idempotencyKey: 'offline-vault-001',
    outletId: 'valayapatty-main',
    offlineCreatedAt: new Date().toISOString(),
    paymentMode: 'cash' as const,
    items: [{ sku: 'PG-001', qty: 3 }],
  };
  const envelope = encryptOfflineBillQueueEntry(payload, secret);
  assert.ok(envelope.iv && envelope.authTag && envelope.ciphertext);
  assert.ok(!envelope.ciphertext.includes('offline-vault-001'));

  const decrypted = decryptOfflineBillQueueEntry<typeof payload>(envelope, secret);
  assert.deepEqual(decrypted, payload);

  assert.throws(() =>
    decryptOfflineBillQueueEntry(envelope, 'wrong-secret-key-for-tamper-check!')
  );

  // Sync encrypted entry + duplicate check
  await recordBillAndRunWorkflows({
    outletId: 'valayapatty-main',
    paymentMode: 'cash',
    paymentStatus: 'confirmed',
    items: [{ sku: 'PG-001', qty: 1 }],
    idempotencyKey: 'offline-already-synced',
    createdByRole: 'cashier',
    adapter,
  });

  const syncRes = await syncOfflineBillsBatch({
    outletId: 'valayapatty-main',
    createdByRole: 'cashier',
    adapter,
    offlineBills: [
      {
        idempotencyKey: 'offline-already-synced',
        offlineCreatedAt: new Date().toISOString(),
        paymentStatus: 'confirmed',
        paymentMode: 'cash',
        items: [{ sku: 'PG-001', qty: 1 }],
      },
      {
        idempotencyKey: decrypted.idempotencyKey,
        offlineCreatedAt: new Date().toISOString(),
        paymentMode: 'cash',
        items: decrypted.items,
      },
    ],
  });
  assert.equal(syncRes.duplicateSkippedCount, 1);
  assert.equal(syncRes.syncedCount, 1);
});

test('8. Fail-closed outlet isolation blocks staff with empty or missing assignedOutletIds', async () => {
  const emptyCashier = verifyOutletAccess({
    role: 'cashier',
    requestedOutletId: 'valayapatty-main',
    assignedOutletIds: [],
  });
  assert.equal(emptyCashier.allowed, false);

  const undefinedManager = verifyOutletAccess({
    role: 'manager',
    requestedOutletId: 'valayapatty-main',
    assignedOutletIds: undefined,
  });
  assert.equal(undefinedManager.allowed, false);

  const mwRes = await invokeMiddleware(requirePbosPermission('billing:create'), {
    memberRole: 'cashier',
    assignedOutletIds: [],
    query: { outletId: 'valayapatty-main' },
  });
  assert.equal(mwRes.nextCalled, false);
  assert.equal(mwRes.statusCode, 403);
  assert.equal(mwRes.body?.code, 'OUTLET_ISOLATION_DENIED');
});

test('9. Fail-closed outlet isolation blocks staff assigned to outlet A from accessing outlet B', async () => {
  const denied = verifyOutletAccess({
    role: 'manager',
    requestedOutletId: 'salem-branch-2',
    assignedOutletIds: ['valayapatty-main'],
  });
  assert.equal(denied.allowed, false);

  const mwRes = await invokeMiddleware(requirePbosPermission('orders:read'), {
    memberRole: 'manager',
    assignedOutletIds: ['valayapatty-main'],
    headers: { 'x-outlet-id': 'salem-branch-2' },
  });
  assert.equal(mwRes.nextCalled, false);
  assert.equal(mwRes.statusCode, 403);
  assert.equal(mwRes.body?.code, 'OUTLET_ISOLATION_DENIED');
});

test('10. Customers are denied internal PBOS access and cross-organisation requests fail with 403', async () => {
  const custRes = await invokeMiddleware(requirePbosPermission('billing:create'), {
    memberRole: 'customer',
    organisationId: 101,
    assignedOutletIds: ['valayapatty-main'],
  });
  assert.equal(custRes.nextCalled, false);
  assert.equal(custRes.statusCode, 403);
  assert.equal(custRes.body?.code, 'CUSTOMER_INTERNAL_ACCESS_DENIED');

  const orgScopeDenied = verifyOrganisationScope({
    requestedOrganisationId: 202,
    verifiedOrganisationId: 101,
  });
  assert.equal(orgScopeDenied.allowed, false);

  const crossOrgRes = await invokeMiddleware(requirePbosPermission('billing:create'), {
    memberRole: 'manager',
    organisationId: 101,
    assignedOutletIds: ['valayapatty-main'],
    headers: { 'x-organisation-id': '202' },
  });
  assert.equal(crossOrgRes.nextCalled, false);
  assert.equal(crossOrgRes.statusCode, 403);
  assert.equal(crossOrgRes.body?.code, 'ORGANISATION_SCOPE_DENIED');
});

test('11. Cashiers are denied restricted finance & migration endpoints while scoped owner/administrator succeed', async () => {
  const cashierFinance = await invokeMiddleware(requirePbosPermission('finance:read'), {
    memberRole: 'cashier',
    organisationId: 101,
    assignedOutletIds: ['valayapatty-main'],
  });
  assert.equal(cashierFinance.nextCalled, false);
  assert.equal(cashierFinance.statusCode, 403);

  const cashierMigration = await invokeMiddleware(requirePbosPermission('migration:manage'), {
    memberRole: 'cashier',
    organisationId: 101,
    assignedOutletIds: ['valayapatty-main'],
  });
  assert.equal(cashierMigration.nextCalled, false);
  assert.equal(cashierMigration.statusCode, 403);

  const adminFinance = await invokeMiddleware(requirePbosPermission('finance:read'), {
    memberRole: 'administrator',
    organisationId: 101,
    authorizedOutletIds: ['valayapatty-main'],
    query: { outletId: 'valayapatty-main' },
  });
  assert.equal(adminFinance.nextCalled, true);

  const adminWrongOutlet = await invokeMiddleware(requirePbosPermission('finance:read'), {
    memberRole: 'administrator',
    organisationId: 101,
    authorizedOutletIds: ['valayapatty-main'],
    query: { outletId: 'rogue-other-org-outlet' },
  });
  assert.equal(adminWrongOutlet.nextCalled, false);
  assert.equal(adminWrongOutlet.statusCode, 403);
});

test('12. Auth middleware resolves invited/active staff via backend membership without owner escalation and rejects uninvited accounts', async () => {
  const verifyStub = mock.method(adminAuth, 'verifyIdToken', async (token: string) => {
    if (token === 'cashier-token') {
      return {
        uid: 'uid-cashier-1',
        email: 'cashier@paanagam.app',
        email_verified: true,
        name: 'Cashier Priya',
      } as any;
    }
    return {
      uid: 'uid-stranger-1',
      email: 'stranger@example.com',
      email_verified: true,
      name: 'Stranger',
    } as any;
  });

  setAuthMemberResolverForTests(async ({ email }) => {
    if (email === 'cashier@paanagam.app') {
      return {
        organisationId: 500,
        role: 'cashier',
        assignedOutletIds: ['valayapatty-main'],
        authorizedOutletIds: ['valayapatty-main'],
        status: 'active',
        memberId: 77,
        ownerUid: 'owner-root-uid',
      };
    }
    return null;
  });

  try {
    const allowedRes = await invokeMiddleware(requireAuth, {
      headers: {
        authorization: 'Bearer cashier-token',
        'x-role': 'owner', // attempted client header spoofing must be ignored
      },
    });
    assert.equal(allowedRes.nextCalled, true);
    assert.equal(allowedRes.req.memberRole, 'cashier');
    assert.equal(allowedRes.req.organisationId, 500);
    assert.deepEqual(allowedRes.req.assignedOutletIds, ['valayapatty-main']);

    const roleGate = await invokeMiddleware(requireRole(['owner']), {
      memberRole: allowedRes.req.memberRole,
    });
    assert.equal(roleGate.nextCalled, false);
    assert.equal(roleGate.statusCode, 403);

    const uninvitedRes = await invokeMiddleware(requireAuth, {
      headers: { authorization: 'Bearer stranger-token' },
    });
    assert.equal(uninvitedRes.nextCalled, false);
    assert.equal(uninvitedRes.statusCode, 403);
    assert.equal(uninvitedRes.body?.code, 'WORKSPACE_MEMBERSHIP_REQUIRED');
  } finally {
    setAuthMemberResolverForTests(null);
    verifyStub.mock.restore();
  }
});

test('13. Canonical migration writes POS, Website, and SOP records into live PBOS operational collections', async () => {
  await resetPbosStoreForTests();
  resetMigrationStoreForTests();
  const stateStore = createInMemoryPbosAdapter();

  const sourceDbs: Record<string, Record<string, MigrationDocumentRecord[]>> = {
    pos: {
      bills: [
        {
          id: 'pos-bill-101',
          collection: 'bills',
          data: {
            billNumber: 'PG/2026/101',
            outletId: 'valayapatty-main',
            paymentMode: 'upi',
            paymentStatus: 'confirmed',
            customerName: 'Ramesh',
            grandTotalInr: 180,
            gstTotalInr: 8.57,
            items: [],
            createdAt: '2026-11-10T09:00:00Z',
          },
        },
      ],
      orders: [],
      inventory: [
        {
          id: 'valayapatty-main__ING-COFFEE-DECOCTION',
          collection: 'inventory',
          data: {
            ingredientCode: 'ING-COFFEE-DECOCTION',
            ingredientName: 'Filter Coffee Decoction Blend',
            unit: 'kg',
            outletId: 'valayapatty-main',
            totalQuantity: 15,
            lots: [],
            reorderThreshold: 2,
            affectedSkus: ['PG-001'],
            updatedAt: '2026-11-10T09:00:00Z',
          },
        },
      ],
      purchases: [],
      shifts: [
        {
          id: 'SHIFT-MIG-01',
          collection: 'shifts',
          data: {
            outletId: 'valayapatty-main',
            declaredCashInr: 500,
            closedAt: '2026-11-10T22:00:00Z',
          },
        },
      ],
      menuItems: [],
    },
    website: {
      onlineOrders: [
        {
          id: 'WEB-MIG-01',
          collection: 'onlineOrders',
          data: {
            orderNumber: 'WEB-1001',
            outletId: 'valayapatty-main',
            sourceChannel: 'website',
            status: 'confirmed',
            totalInr: 120,
            createdAt: '2026-11-11T10:00:00Z',
          },
        },
      ],
      publicMenu: [],
      customerReviews: [
        {
          id: 'REV-MIG-01',
          collection: 'customerReviews',
          data: {
            outletId: 'valayapatty-main',
            authorName: 'Anitha',
            rating: 5,
            reviewText: 'Authentic brass filter coffee',
            analyzedAt: '2026-11-11T12:00:00Z',
          },
        },
      ],
      offers: [],
    },
    sop: {
      recipes: [
        {
          id: 'valayapatty-main__RCP-PG-001',
          collection: 'recipes',
          data: {
            outletId: 'valayapatty-main',
            sku: 'PG-001',
            name: 'Valayapatty Special Filter Coffee',
            version: 3,
          },
        },
      ],
      sops: [
        {
          id: 'SOP-001',
          collection: 'sops',
          data: {
            outletId: 'valayapatty-main',
            title: 'Decoction Brewing SOP',
            version: 2,
          },
        },
      ],
      trainingChecklists: [],
      recipeMedia: [],
    },
  };

  const canonicalAdapter: MigrationDataAdapter = {
    async probeTarget(target: FirebaseDbTarget) {
      if (target.key === 'master') {
        return { accessible: true, collectionsFound: [] };
      }
      return { accessible: true, collectionsFound: Object.keys(sourceDbs[target.key] || {}) };
    },
    async readCollection(target: FirebaseDbTarget, col: string) {
      if (target.key === 'master') {
        const docs = await stateStore.queryDocs(col);
        return docs.map((d) => ({ id: d.id, collection: col, data: d.data }));
      }
      return [...(sourceDbs[target.key]?.[col] || [])];
    },
    async writeCollectionDocs(_master, col, docs) {
      for (const doc of docs) {
        await stateStore.setDoc(col, doc.id, doc.data);
      }
      return docs.length;
    },
    async deleteCollectionDocs(_master, col, ids) {
      for (const id of ids) {
        await stateStore.deleteDoc(col, id);
      }
      return ids.length;
    },
  };

  for (const app of ['pos', 'website', 'sop'] as const) {
    const run = await executeMigrationRun({
      sourceApp: app,
      mode: 'live',
      adapter: canonicalAdapter,
      stateStore,
    });
    assert.equal(run.status, 'completed');
    const rec = await reconcileMigrationRun(run.runId, canonicalAdapter, stateStore);
    assert.equal(rec.reconciled, true);
    const cutover = await approveMigrationCutover({
      runId: run.runId,
      approvedByUid: 'owner-1',
      stateStore,
    });
    assert.equal(cutover.status, 'cutover_approved');
  }

  // Migrated records MUST appear directly in operational state (not orphaned pbos_migrated_*)
  const opState = await getPbosOperationalState('valayapatty-main', { adapter: stateStore });
  assert.ok(opState.bills.some((b) => b.billId === 'pos-bill-101'));
  assert.ok(opState.orders.some((o) => o.orderId === 'WEB-MIG-01'));
  assert.ok(opState.reviews.some((r) => r.reviewId === 'REV-MIG-01'));
  assert.ok(opState.shiftClosings.some((s) => s.shiftId === 'SHIFT-MIG-01'));
  assert.ok(opState.recipes.some((r) => r.sku === 'PG-001' && r.version === 3));
  assert.ok((await stateStore.getDoc(C.sops, 'SOP-001')) !== null);
});

test('14. Canonical migration flags divergent payloads into pbosMigrationConflicts and skips identical hashes idempotently', async () => {
  resetMigrationStoreForTests();
  const stateStore = createInMemoryPbosAdapter();

  // Seed pre-existing divergent bill on master
  await stateStore.setDoc(C.bills, 'bill-conflict-01', {
    billId: 'bill-conflict-01',
    outletId: 'valayapatty-main',
    grandTotalInr: 500,
    version: 2,
    createdAt: '2026-11-12T10:00:00Z',
  });

  // Seed pre-existing identical inventory doc with stored migration hash
  await stateStore.setDoc(C.inventory, 'inv-same-01', {
    ingredientCode: 'ING-MILK',
    outletId: 'valayapatty-main',
    totalQuantity: 10,
    _pbosMigration: {
      sourceApp: 'pos',
      contentHashSha256: undefined as any,
    },
  });

  const sourceDocs: Record<string, MigrationDocumentRecord[]> = {
    bills: [
      {
        id: 'bill-conflict-01',
        collection: 'bills',
        data: {
          billId: 'bill-conflict-01',
          outletId: 'valayapatty-main',
          grandTotalInr: 450, // DIVERGENT from 500 on master!
          version: 1,
          createdAt: '2026-11-12T10:00:00Z',
        },
      },
    ],
    orders: [],
    inventory: [
      {
        id: 'inv-same-01',
        collection: 'inventory',
        data: {
          ingredientCode: 'ING-MILK',
          outletId: 'valayapatty-main',
          totalQuantity: 10,
        },
      },
    ],
    purchases: [],
    shifts: [],
    menuItems: [],
  };
  // Align inv-same-01 hash on master by clearing custom _pbosMigration so computeDocumentContentHash matches directly
  await stateStore.setDoc(C.inventory, 'inv-same-01', {
    ingredientCode: 'ING-MILK',
    outletId: 'valayapatty-main',
    totalQuantity: 10,
  });

  const adapter: MigrationDataAdapter = {
    async probeTarget() {
      return { accessible: true, collectionsFound: Object.keys(sourceDocs) };
    },
    async readCollection(target, col) {
      if (target.key === 'master') {
        const docs = await stateStore.queryDocs(col);
        return docs.map((d) => ({ id: d.id, collection: col, data: d.data }));
      }
      return [...(sourceDocs[col] || [])];
    },
    async writeCollectionDocs(_m, col, docs) {
      for (const doc of docs) await stateStore.setDoc(col, doc.id, doc.data);
      return docs.length;
    },
    async deleteCollectionDocs(_m, col, ids) {
      for (const id of ids) await stateStore.deleteDoc(col, id);
      return ids.length;
    },
  };

  const run = await executeMigrationRun({
    sourceApp: 'pos',
    mode: 'live',
    adapter,
    stateStore,
  });

  assert.equal(run.conflictCount, 1);
  assert.equal(run.skippedExistingCount, 1);
  assert.equal(run.conflicts[0].docId, 'bill-conflict-01');
  assert.equal(run.conflicts[0].targetCollection, C.bills);
  assert.equal(run.conflicts[0].status, 'unresolved_conflict');

  // Existing master document must NOT have been overwritten
  const masterBill = await stateStore.getDoc<any>(C.bills, 'bill-conflict-01');
  assert.equal(masterBill.grandTotalInr, 500);

  // Conflict stored durably in pbosMigrationConflicts & blocks reconciliation/cutover
  const conflictsInDb = await stateStore.queryDocs<any>(C.migrationConflicts, {
    field: 'runId',
    value: run.runId,
  });
  assert.equal(conflictsInDb.length, 1);

  const rec = await reconcileMigrationRun(run.runId, adapter, stateStore);
  assert.equal(rec.reconciled, false);
  assert.ok(rec.unresolvedConflictsCount === 1);
  await assert.rejects(() =>
    approveMigrationCutover({ runId: run.runId, approvedByUid: 'owner-1', stateStore })
  );
});

test('15. Partial migration failure checkpoints completed batches and resumeFromRunId completes cleanly without duplicates', async () => {
  resetMigrationStoreForTests();
  const stateStore = createInMemoryPbosAdapter();

  const sourceDocs: Record<string, MigrationDocumentRecord[]> = {
    bills: [
      { id: 'bill-r1', collection: 'bills', data: { grandTotalInr: 100, outletId: 'valayapatty-main' } },
      { id: 'bill-r2', collection: 'bills', data: { grandTotalInr: 200, outletId: 'valayapatty-main' } },
    ],
    orders: [
      { id: 'ord-r1', collection: 'orders', data: { status: 'confirmed', outletId: 'valayapatty-main' } },
    ],
    inventory: [],
    purchases: [],
    shifts: [],
    menuItems: [],
  };

  let failOrdersOnce = true;
  const flakyAdapter: MigrationDataAdapter = {
    async probeTarget() {
      return { accessible: true, collectionsFound: Object.keys(sourceDocs) };
    },
    async readCollection(target, col) {
      if (target.key === 'master') {
        const docs = await stateStore.queryDocs(col);
        return docs.map((d) => ({ id: d.id, collection: col, data: d.data }));
      }
      return [...(sourceDocs[col] || [])];
    },
    async writeCollectionDocs(_m, col, docs) {
      if (col === C.orders && failOrdersOnce) {
        failOrdersOnce = false;
        throw new Error('Simulated transient network drop while writing orders');
      }
      for (const doc of docs) await stateStore.setDoc(col, doc.id, doc.data);
      return docs.length;
    },
    async deleteCollectionDocs(_m, col, ids) {
      for (const id of ids) await stateStore.deleteDoc(col, id);
      return ids.length;
    },
  };

  const firstAttempt = await executeMigrationRun({
    sourceApp: 'pos',
    mode: 'live',
    batchSize: 2,
    adapter: flakyAdapter,
    stateStore,
  });
  assert.equal(firstAttempt.status, 'partial_failed');
  assert.equal(firstAttempt.migratedCount, 2); // bills committed cleanly
  assert.ok((await stateStore.getDoc(C.migrationCheckpoints, firstAttempt.runId)) !== null);

  const resumed = await executeMigrationRun({
    sourceApp: 'pos',
    mode: 'live',
    batchSize: 2,
    resumeFromRunId: firstAttempt.runId,
    adapter: flakyAdapter,
    stateStore,
  });
  assert.equal(resumed.status, 'completed');
  assert.equal(resumed.migratedCount, 3); // 2 previously checkpointed + 1 order
  assert.equal((await stateStore.queryDocs(C.bills)).length, 2);
  assert.equal((await stateStore.queryDocs(C.orders)).length, 1);
});

test('16. Migration rollback deletes ONLY newly written docs leaving pre-existing master docs and source DB intact', async () => {
  resetMigrationStoreForTests();
  const stateStore = createInMemoryPbosAdapter();

  await stateStore.setDoc(C.bills, 'preexisting-master-bill', {
    billId: 'preexisting-master-bill',
    outletId: 'valayapatty-main',
    grandTotalInr: 750,
  });

  const sourceBills: MigrationDocumentRecord[] = [
    {
      id: 'migrated-bill-01',
      collection: 'bills',
      data: { grandTotalInr: 320, outletId: 'valayapatty-main' },
    },
  ];

  const adapter: MigrationDataAdapter = {
    async probeTarget() {
      return { accessible: true, collectionsFound: ['bills'] };
    },
    async readCollection(target, col) {
      if (target.key === 'master') {
        const docs = await stateStore.queryDocs(col);
        return docs.map((d) => ({ id: d.id, collection: col, data: d.data }));
      }
      return col === 'bills' ? [...sourceBills] : [];
    },
    async writeCollectionDocs(_m, col, docs) {
      for (const doc of docs) await stateStore.setDoc(col, doc.id, doc.data);
      return docs.length;
    },
    async deleteCollectionDocs(_m, col, ids) {
      let deleted = 0;
      for (const id of ids) {
        await stateStore.deleteDoc(col, id);
        deleted += 1;
      }
      return deleted;
    },
  };

  const run = await executeMigrationRun({ sourceApp: 'pos', mode: 'live', adapter, stateStore });
  assert.equal(run.writtenDocRefs.length, 1);
  assert.equal((await stateStore.queryDocs(C.bills)).length, 2);

  const rb = await rollbackMigrationRun(run.runId, adapter, stateStore);
  assert.equal(rb.run.status, 'rolled_back');
  assert.equal(rb.deletedMasterDocsCount, 1);

  assert.equal(await stateStore.getDoc(C.bills, 'migrated-bill-01'), null);
  assert.notEqual(await stateStore.getDoc(C.bills, 'preexisting-master-bill'), null);
  assert.equal(sourceBills.length, 1);
});
