import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  canAccessPbosSection,
  canViewRestrictedFinancials,
  hasPbosPermission,
  isInternalStaffRole,
  verifyOutletAccess,
} from '../src/lib/pbos-rbac.ts';
import { canonicalFinanceContext, requirePbosPermission } from '../src/routes/pbos.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import {
  adjustInventoryAndSyncWebsite,
  evaluateInactiveCustomersForWinBack,
  getPbosOperationalState,
  getPrivacyProtectedOrderStatus,
  getPrivacyProtectedReceipt,
  getPublicStorefrontPayload,
  ingestReviewAndAnalyzeSentiment,
  publishRecipeAndRecalculateBom,
  recordBillAndRunWorkflows,
  recordShiftClosing,
  resetPbosStoreForTests,
  seedInactiveCustomerForTest,
  submitPublicWebsiteOrder,
  syncOfflineBillsBatch,
  updatePosOrderStatus,
} from '../src/services/pbos-internal-workflows.ts';
import {
  createInMemoryPbosAdapter,
  setPbosPersistenceAdapterForTests,
} from '../src/services/pbos-firestore-store.ts';
import {
  approveMigrationCutover,
  createSourceBackupSnapshot,
  executeMigrationRun,
  PBOS_MASTER_FIREBASE_TARGET,
  PBOS_SOURCE_FIREBASE_TARGETS,
  reconcileMigrationRun,
  resetMigrationStoreForTests,
  rollbackMigrationRun,
  type FirebaseDbTarget,
  type MigrationDataAdapter,
  type MigrationDocumentRecord,
} from '../src/services/pbos-migration-service.ts';
import { NAV_SECTIONS, PAANAGAM_BRAND_COLORS } from '../src/config/navigation.ts';
import { getAllConfiguredRoutes, ROUTE_REGISTRY } from '../src/config/routeRegistry.ts';

function invokeMiddleware(
  mw: ReturnType<typeof requirePbosPermission>,
  reqOverrides: Partial<AuthRequest> & { headers?: Record<string, string>; query?: any; body?: any }
) {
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
      return this;
    },
  } as any;
  mw(req, res, () => {
    nextCalled = true;
  });
  return { statusCode, body, nextCalled };
}

test('1. PBOS 7-role RBAC & outlet isolation block cashiers from finance and customers from all internal records', () => {
  // Cashiers can bill & confirm orders, but NEVER access financial dashboards or restricted cash balances
  assert.equal(hasPbosPermission('cashier', 'billing:create'), true);
  assert.equal(hasPbosPermission('cashier', 'orders:confirm'), true);
  assert.equal(hasPbosPermission('cashier', 'staff_operations:shift_close'), true);
  assert.equal(hasPbosPermission('cashier', 'finance:read'), false);
  assert.equal(hasPbosPermission('cashier', 'finance:cash_balances'), false);
  assert.equal(canViewRestrictedFinancials('cashier'), false);
  assert.equal(canAccessPbosSection('cashier', 'finance'), false);
  assert.equal(canAccessPbosSection('cashier', 'billing'), true);

  // Express backend enforcement returns 403 for Cashier on finance routes
  const financeMw = requirePbosPermission('finance:read');
  const cashierRes = invokeMiddleware(financeMw, { memberRole: 'cashier' });
  assert.equal(cashierRes.nextCalled, false);
  assert.equal(cashierRes.statusCode, 403);

  // Customers NEVER access internal business records
  assert.equal(isInternalStaffRole('customer'), false);
  const ordersMw = requirePbosPermission('orders:read');
  const customerRes = invokeMiddleware(ordersMw, { memberRole: 'customer' });
  assert.equal(customerRes.nextCalled, false);
  assert.equal(customerRes.statusCode, 403);
  assert.equal(customerRes.body?.code, 'CUSTOMER_INTERNAL_ACCESS_DENIED');

  // Kitchen staff can read orders/recipes/inventory but cannot access finance or marketing
  assert.equal(canAccessPbosSection('kitchen_staff', 'orders'), true);
  assert.equal(canAccessPbosSection('kitchen_staff', 'recipes_sop'), true);
  assert.equal(canAccessPbosSection('kitchen_staff', 'inventory_purchases'), true);
  assert.equal(canAccessPbosSection('kitchen_staff', 'finance'), false);
  assert.equal(canAccessPbosSection('kitchen_staff', 'marketing'), false);

  // Marketing staff can manage website/marketing/whatsapp/seo_geo/loyalty but NEVER finance
  assert.equal(canAccessPbosSection('marketing_staff', 'website_management'), true);
  assert.equal(canAccessPbosSection('marketing_staff', 'marketing'), true);
  assert.equal(canAccessPbosSection('marketing_staff', 'seo_geo'), true);
  assert.equal(canAccessPbosSection('marketing_staff', 'finance'), false);

  // Owner & Administrator have full access including finance & migration
  const ownerRes = invokeMiddleware(financeMw, { memberRole: 'owner', organisationId: 101, authorizedOutletIds: ['valayapatty-main'], query: { outletId: 'valayapatty-main' } });
  assert.equal(ownerRes.nextCalled, true);
  const adminRes = invokeMiddleware(requirePbosPermission('migration:manage'), {
    memberRole: 'administrator', organisationId: 101, authorizedOutletIds: ['valayapatty-main'], query: { outletId: 'valayapatty-main' },
  });
  assert.equal(adminRes.nextCalled, true);

  // Outlet-level isolation blocks unauthorized outlet access for outlet-scoped staff
  const deniedOutlet = verifyOutletAccess({
    role: 'cashier',
    requestedOutletId: 'salem-branch-2',
    assignedOutletIds: ['valayapatty-main'],
  });
  assert.equal(deniedOutlet.allowed, false);
  const allowedOwnerOutlet = verifyOutletAccess({
    role: 'owner',
    requestedOutletId: 'salem-branch-2',
    assignedOutletIds: ['valayapatty-main'],
  });
  assert.equal(allowedOwnerOutlet.allowed, false);
  assert.equal(verifyOutletAccess({ role: 'owner', requestedOutletId: 'salem-branch-2', authorizedOutletIds: ['salem-branch-2'] }).allowed, true);
});

test('2. PBOS Internal Workflows #1, #2, #7 & Offline POS Sync with strict duplicate prevention', async () => {
  setPbosPersistenceAdapterForTests(createInMemoryPbosAdapter());
  await resetPbosStoreForTests();
  try {

  const first = await recordBillAndRunWorkflows({
    outletId: 'valayapatty-main',
    paymentMode: 'upi',
    paymentStatus: 'confirmed',
    customerName: 'Arun Kumar',
    customerPhone: '+919876543210',
    whatsappOptIn: true,
    items: [{ sku: 'PG-001', qty: 10 }],
    idempotencyKey: 'bill-key-001',
    createdByRole: 'cashier',
  });

  assert.equal(first.duplicate, false);
  assert.ok(first.bill.billNumber.startsWith('PG/'));
  assert.ok(first.bill.receiptToken.length >= 16);
  // Workflow #2: Analytics updated immediately
  assert.equal(first.analytics.totalBills, 1);
  assert.ok(first.analytics.confirmedRevenueInr > 0);
  assert.ok(first.analytics.totalGstInr > 0);
  // Workflow #1 & #7 logged
  assert.ok(first.workflowsTriggered.some((w) => w.workflow === 'payment_to_whatsapp_receipt'));
  assert.ok(first.workflowsTriggered.some((w) => w.workflow === 'bill_to_analytics'));
  assert.ok(first.workflowsTriggered.some((w) => w.workflow === 'purchase_to_loyalty_rewards'));
  assert.ok(first.loyaltyProfile && first.loyaltyProfile.totalOrders === 1);

  // Privacy-protected QR receipt accessible by token, masks phone, strips internal costs
  const receipt = await getPrivacyProtectedReceipt(first.bill.receiptToken);
  assert.ok(receipt);
  assert.equal(receipt.billNumber, first.bill.billNumber);
  assert.ok(receipt.customerPhoneMasked.endsWith('3210'));
  assert.ok(!receipt.customerPhoneMasked.includes('987654'));

  // Duplicate submission with same idempotencyKey is safely blocked
  const dup = await recordBillAndRunWorkflows({
    outletId: 'valayapatty-main',
    paymentMode: 'upi',
    paymentStatus: 'confirmed',
    customerName: 'Arun Kumar',
    customerPhone: '+919876543210',
    whatsappOptIn: true,
    items: [{ sku: 'PG-001', qty: 10 }],
    idempotencyKey: 'bill-key-001',
    createdByRole: 'cashier',
  });
  assert.equal(dup.duplicate, true);
  assert.equal(dup.analytics.totalBills, 1);

  // Offline POS recovery syncs new bills and skips already-synced bills without data loss
  const offlineSync = await syncOfflineBillsBatch({
    outletId: 'valayapatty-main',
    createdByRole: 'cashier',
    offlineBills: [
      {
        idempotencyKey: 'bill-key-001', // duplicate of already synced
        offlineCreatedAt: new Date().toISOString(),
        paymentMode: 'cash',
        items: [{ sku: 'PG-001', qty: 1 }],
      },
      {
        idempotencyKey: 'offline-bill-002',
        paymentStatus: 'confirmed', // Explicit verified payment; missing states now remain pending.
        offlineCreatedAt: new Date().toISOString(),
        paymentMode: 'cash',
        customerName: 'Kavitha',
        items: [{ sku: 'PG-002', qty: 2 }],
      },
    ],
  });
  assert.equal(offlineSync.syncedCount, 1);
  assert.equal(offlineSync.duplicateSkippedCount, 1);
  assert.equal((await getPbosOperationalState('valayapatty-main')).analytics.totalBills, 2);

  // Shift closing records blind cashier submission + variance
  const shift = await recordShiftClosing({
    outletId: 'valayapatty-main',
    closedByRole: 'cashier',
    closedByName: 'Counter Staff',
    declaredCashInr: 100,
  });
  assert.ok(shift.shiftId.startsWith('SHIFT-'));
  } finally {
    setPbosPersistenceAdapterForTests(null);
  }
});

test('3. PBOS Internal Workflows #3, #4, #5, #6, #8, #9 execute end-to-end and strip internal data from Website', async () => {
  setPbosPersistenceAdapterForTests(createInMemoryPbosAdapter());
  await resetPbosStoreForTests();
  try {

  // Workflow #3: Publish recipe -> auto BOM update & affected product cost recalculation
  const rcpRes = await publishRecipeAndRecalculateBom({
    outletId: 'valayapatty-main',
    sku: 'PG-001',
    bomIngredients: [
      {
        ingredientCode: 'ING-COFFEE-DECOCTION',
        ingredientName: 'Arabica Coffee Powder',
        qtyPerUnit: 0.02,
        unit: 'kg',
        unitCostInr: 700,
      },
      {
        ingredientCode: 'ING-FARM-MILK',
        ingredientName: 'Farm Milk',
        qtyPerUnit: 0.15,
        unit: 'ltr',
        unitCostInr: 70,
      },
    ],
  });
  assert.equal(rcpRes.recipe.version, 2);
  assert.equal(rcpRes.recipe.calculatedUnitCostInr, 24.5);
  assert.equal(rcpRes.updatedProduct?.unitCostInr, 24.5);
  assert.equal(rcpRes.workflowLog.workflow, 'recipe_to_bom_costing');

  // Workflow #4: Inventory depletion -> immediate Website sold_out availability sync
  const invDeplete = await adjustInventoryAndSyncWebsite({
    outletId: 'valayapatty-main',
    ingredientCode: 'ING-COFFEE-DECOCTION',
    quantityDelta: -999,
  });
  assert.equal(invDeplete.inventoryBatch.totalQuantity, 0);
  assert.equal(invDeplete.workflowLog.workflow, 'inventory_to_website_availability');
  const soldOutItem = (await getPublicStorefrontPayload('valayapatty-main')).menu.find(
    (m) => m.sku === 'PG-001'
  );
  assert.equal(soldOutItem?.availability, 'sold_out');
  assert.equal(soldOutItem?.availableOnWebsite, false);
  // Public storefront NEVER exposes unitCostInr or grossMarginPct
  assert.equal('unitCostInr' in (soldOutItem as any), false);
  assert.equal('grossMarginPct' in (soldOutItem as any), false);

  // Ordering sold-out item from Website is blocked
  await assert.rejects(
    () =>
      submitPublicWebsiteOrder({
        outletId: 'valayapatty-main',
        customerName: 'Meena',
        customerPhone: '9876543210',
        items: [{ sku: 'PG-001', qty: 1 }],
      }),
    /sold out/i
  );

  // Restock restores live Website availability immediately
  await adjustInventoryAndSyncWebsite({
    outletId: 'valayapatty-main',
    ingredientCode: 'ING-COFFEE-DECOCTION',
    quantityDelta: 10,
  });
  assert.equal(
    (await getPublicStorefrontPayload('valayapatty-main')).menu.find((m) => m.sku === 'PG-001')
      ?.availableOnWebsite,
    true
  );

  // Workflow #5: Website order -> automatic POS order creation
  const webOrder = await submitPublicWebsiteOrder({
    outletId: 'valayapatty-main',
    customerName: 'Meena Sundaram',
    customerPhone: '9876501234',
    serviceMode: 'pickup',
    items: [{ sku: 'PG-001', qty: 2 }],
    idempotencyKey: 'web-ord-1',
  });
  assert.equal(webOrder.duplicate, false);
  assert.ok(webOrder.order.linkedPosOrderId.startsWith('POS-WEB-'));
  assert.equal(webOrder.workflowLog.workflow, 'website_order_to_pos');

  // Workflow #6: POS order confirmation -> immediate customer order status update
  const confirmed = await updatePosOrderStatus({
    orderId: webOrder.order.orderId,
    nextStatus: 'confirmed',
  });
  assert.equal(confirmed.order.status, 'confirmed');
  assert.equal(confirmed.workflowLog.workflow, 'pos_confirmation_to_customer_status');

  // Customer privacy-protected order status reflects confirmed immediately & rejects wrong token
  assert.equal(await getPrivacyProtectedOrderStatus(webOrder.order.orderId, 'wrong-token'), null);
  const customerView = await getPrivacyProtectedOrderStatus(
    webOrder.order.orderId,
    webOrder.order.trackingToken
  );
  assert.equal(customerView?.status, 'confirmed');

  // Workflow #8: Customer inactivity -> eligible win-back recommendations
  await seedInactiveCustomerForTest({
    outletId: 'valayapatty-main',
    customerName: 'Lakshmi',
    customerPhone: '9123456789',
    whatsappOptIn: true,
    daysAgo: 35,
  });
  const winBack = await evaluateInactiveCustomersForWinBack({
    outletId: 'valayapatty-main',
    inactivityThresholdDays: 21,
  });
  assert.equal(winBack.recommendations.length, 1);
  assert.equal(winBack.recommendations[0].channel, 'whatsapp');
  assert.equal(winBack.workflowLog.workflow, 'inactivity_to_winback');

  // Workflow #9: New review -> automatic sentiment analysis & escalation detection
  const rev = await ingestReviewAndAnalyzeSentiment({
    outletId: 'valayapatty-main',
    source: 'google',
    authorName: 'Suresh',
    rating: 2,
    reviewText: 'Filter coffee tasted great but waiting time was slow and cold.',
    useGemini: false,
  });
  assert.equal(rev.review.sentiment, 'negative');
  assert.equal(rev.review.requiresEscalation, true);
  assert.equal(rev.workflowLog.workflow, 'review_to_sentiment_analysis');
  } finally {
    setPbosPersistenceAdapterForTests(null);
  }
});

test('4. Firebase consolidation migration engine backs up, migrates idempotently, reconciles, gates cutover, and rolls back without touching sources', async () => {
  setPbosPersistenceAdapterForTests(createInMemoryPbosAdapter());
  resetMigrationStoreForTests();
  try {

  assert.equal(PBOS_MASTER_FIREBASE_TARGET.projectId, 'gen-lang-client-0958063085');
  assert.equal(
    PBOS_MASTER_FIREBASE_TARGET.databaseId,
    'ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7'
  );
  assert.equal(PBOS_SOURCE_FIREBASE_TARGETS.pos.projectId, 'cryptic-form-279508');
  assert.equal(PBOS_SOURCE_FIREBASE_TARGETS.website.projectId, 'gen-lang-client-0158762190');
  assert.equal(PBOS_SOURCE_FIREBASE_TARGETS.sop.projectId, 'gen-lang-client-0812588564');

  // In-memory mock adapter proving deterministic backup, migration, reconciliation & rollback
  const sourceDb: Record<string, MigrationDocumentRecord[]> = {
    bills: [
      {
        id: 'bill-orig-01',
        collection: 'bills',
        data: { grandTotalInr: 250, createdAt: '2026-11-01T10:00:00Z', outletId: 'valayapatty-main' },
      },
      {
        id: 'bill-orig-02',
        collection: 'bills',
        data: { grandTotalInr: 175.5, createdAt: '2026-11-02T11:00:00Z', outletId: 'valayapatty-main' },
      },
    ],
    inventory: [
      {
        id: 'inv-01',
        collection: 'inventory',
        data: { totalQuantity: 25, ingredientCode: 'ING-COFFEE' },
      },
    ],
    orders: [],
    shifts: [],
    menuItems: [],
  };
  const masterDb: Record<string, MigrationDocumentRecord[]> = {};

  const mockAdapter: MigrationDataAdapter = {
    async probeTarget() {
      return { accessible: true, collectionsFound: Object.keys(sourceDb) };
    },
    async readCollection(target: FirebaseDbTarget, col: string) {
      if (target.key === 'master') return [...(masterDb[col] || [])];
      return [...(sourceDb[col] || [])];
    },
    async writeCollectionDocs(_master, col, docs) {
      masterDb[col] = [...(masterDb[col] || []), ...docs];
      return docs.length;
    },
    async deleteCollectionDocs(_master, col, ids) {
      const idSet = new Set(ids);
      const before = (masterDb[col] || []).length;
      masterDb[col] = (masterDb[col] || []).filter((d) => !idSet.has(d.id));
      return before - masterDb[col].length;
    },
  };

  // Backup snapshot preserves all docs + SHA-256 checksum
  const backup = await createSourceBackupSnapshot('pos', mockAdapter);
  assert.equal(backup.totalDocuments, 3);
  assert.equal(backup.checksumSha256.length, 64);

  // Dry-run does NOT write to master
  const dryRun = await executeMigrationRun({ sourceApp: 'pos', mode: 'dry_run', adapter: mockAdapter });
  assert.equal(dryRun.migratedCount, 3);
  assert.equal(dryRun.writtenDocRefs.length, 0);
  await assert.rejects(() =>
    approveMigrationCutover({ runId: dryRun.runId, approvedByUid: 'owner-1' })
  );

  // Live run preserves original doc IDs & timestamps into canonical PBOS collections
  const liveRun = await executeMigrationRun({ sourceApp: 'pos', mode: 'live', adapter: mockAdapter });
  assert.equal(liveRun.status, 'completed');
  assert.equal(liveRun.migratedCount, 3);
  assert.equal(liveRun.writtenDocRefs.length, 3);
  assert.equal(masterDb['pbosBills'][0].id, 'bill-orig-01');
  assert.equal(masterDb['pbosBills'][0].data.createdAt, '2026-11-01T10:00:00Z');

  // Re-running live migration is idempotent (skips existing IDs)
  const repeatRun = await executeMigrationRun({ sourceApp: 'pos', mode: 'live', adapter: mockAdapter });
  assert.equal(repeatRun.migratedCount, 0);
  assert.equal(repeatRun.skippedExistingCount, 3);

  // Reconciliation verifies exact record counts, financial totals, and inventory balances
  const rec = await reconcileMigrationRun(liveRun.runId, mockAdapter);
  assert.equal(rec.reconciled, true);
  assert.equal(rec.sourceDocCount, 3);
  assert.equal(rec.masterDocCount, 3);
  assert.equal(rec.sourceFinancialTotalInr, 425.5);
  assert.equal(rec.masterFinancialTotalInr, 425.5);
  assert.equal(rec.sourceInventoryUnitsTotal, 25);
  assert.equal(rec.masterInventoryUnitsTotal, 25);

  // Cutover succeeds ONLY after reconciliation passes
  const cutover = await approveMigrationCutover({ runId: liveRun.runId, approvedByUid: 'owner-1' });
  assert.equal(cutover.status, 'cutover_approved');

  // Rollback removes migrated master docs while keeping source DB intact
  const rb = await rollbackMigrationRun(liveRun.runId, mockAdapter);
  assert.equal(rb.deletedMasterDocsCount, 3);
  assert.equal(sourceDb.bills.length, 2, 'Source database must NEVER be modified or deleted');
  } finally {
    setPbosPersistenceAdapterForTests(null);
  }
});

test('5. PBOS 14-section navigation, Warm Ivory / Dark Walnut palette, and public storefront route are wired', () => {
  assert.equal(NAV_SECTIONS.length, 14);
  assert.deepEqual(
    NAV_SECTIONS.map((s) => s.label),
    [
      'Executive Dashboard',
      'Billing',
      'Orders',
      'Inventory and Purchases',
      'Finance',
      'Recipes and SOP',
      'Staff and Operations',
      'Website Management',
      'Customers and Loyalty',
      'Marketing',
      'WhatsApp and Communications',
      'SEO and GEO',
      'Automations',
      'Settings',
    ]
  );

  assert.equal(PAANAGAM_BRAND_COLORS.warmIvory, '#FFF8E7');
  assert.equal(PAANAGAM_BRAND_COLORS.darkWalnut, '#3E2723');
  assert.equal(PAANAGAM_BRAND_COLORS.intelligence, '#D97706');
  assert.equal(PAANAGAM_BRAND_COLORS.pos, '#3478C9');
  assert.equal(PAANAGAM_BRAND_COLORS.website, '#26966C');
  assert.equal(PAANAGAM_BRAND_COLORS.sop, '#8B65C6');

  const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.ok(appSource.includes("pathname === '/web'"));
  assert.ok(appSource.includes('<PublicWebsitePage'));
  assert.ok(appSource.includes('Paanagam Business OS'));

  for (const route of getAllConfiguredRoutes()) {
    assert.ok(ROUTE_REGISTRY[route.routeId], `Missing registry entry for ${route.routeId}`);
    assert.ok(
      appSource.includes(`case '${route.routeId}':`),
      `Missing App.tsx switch handler for ${route.routeId}`
    );
  }
});

test('Canonical finance routes fail closed and use verified scope only', () => {
  const prior=process.env.PBOS_CANONICAL_FINANCE_ENABLED;
  try {
    delete process.env.PBOS_CANONICAL_FINANCE_ENABLED;
    const req={organisationId:101,outletId:'valayapatty-main',memberRole:'owner',user:{uid:'verified-owner'},body:{organisationId:999,outletId:'other'}} as unknown as AuthRequest;
    assert.throws(()=>canonicalFinanceContext(req), /not enabled/);
    process.env.PBOS_CANONICAL_FINANCE_ENABLED='1';
    assert.throws(()=>canonicalFinanceContext({...req,organisationId:undefined} as unknown as AuthRequest), /Verified finance scope/);
    const c=canonicalFinanceContext(req);
    assert.equal(c.orgId,101);
    assert.equal(c.outletId,'valayapatty-main');
    assert.equal(c.uid,'verified-owner');
    assert.equal(invokeMiddleware(requirePbosPermission('finance:reconcile'),{memberRole:'cashier',organisationId:101,assignedOutletIds:['valayapatty-main'],authorizedOutletIds:['valayapatty-main']}).statusCode,403);
  } finally {
    if(prior===undefined)delete process.env.PBOS_CANONICAL_FINANCE_ENABLED;
    else process.env.PBOS_CANONICAL_FINANCE_ENABLED=prior;
  }
});
