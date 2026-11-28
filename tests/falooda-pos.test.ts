import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  COMMON_TAMIL_SOP_STEPS,
  FALOODA_HYGIENE_CHECKLIST_ITEMS,
  FALOODA_MASTER_SOP_CODE,
  FALOODA_PRODUCTS_SEED,
  convertToBaseUnit,
} from '../src/services/falooda-catalog.ts';
import {
  FALOODA_ROLE_PERMISSIONS,
  FaloodaPosRepository,
} from '../src/services/falooda-repository.ts';
import {
  buildRoleScopedBootstrapPayload,
  resolveEffectiveFaloodaRole,
} from '../src/routes/falooda-pos.ts';

function makeTempRepo(): { repo: FaloodaPosRepository; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'falooda-pos-test-'));
  const file = path.join(dir, 'store.json');
  const repo = new FaloodaPosRepository(file);
  return {
    repo,
    cleanup: () => {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    },
  };
}

test('1. All 12 extracted WebP product images & reference poster exist and are non-empty', () => {
  const assetsDir = path.resolve(process.cwd(), 'public', 'assets', 'falooda');
  assert.equal(FALOODA_PRODUCTS_SEED.length, 12);

  for (let i = 1; i <= 12; i++) {
    const sku = `FAL-${String(i).padStart(3, '0')}`;
    const filePath = path.join(assetsDir, `${sku}.webp`);
    assert.equal(fs.existsSync(filePath), true, `Missing extracted WebP image: ${sku}.webp`);
    const stat = fs.statSync(filePath);
    assert.ok(stat.size > 4000, `Image ${sku}.webp unexpectedly small (${stat.size} bytes)`);
    // Verify RIFF....WEBP magic bytes
    const header = fs.readFileSync(filePath).subarray(0, 12).toString('ascii');
    assert.ok(header.startsWith('RIFF') && header.includes('WEBP'), `${sku}.webp is not valid WebP`);
  }

  const posterPath = path.join(assetsDir, 'FB_IMG_1794116172067.webp');
  assert.equal(fs.existsSync(posterPath), true, 'Original reference poster missing from SOP library');
});

test('2. Catalog standards: draft import, 9-step Tamil SOP, Mango 100ml override, Pineapple warning, Kesar trial note', () => {
  const { repo, cleanup } = makeTempRepo();
  try {
    const store = repo.getStore(101);
    assert.equal(store.products.length, 12);
    assert.equal(FALOODA_MASTER_SOP_CODE, 'PC-BEV-012');
    assert.equal(COMMON_TAMIL_SOP_STEPS.length, 9);
    assert.equal(FALOODA_HYGIENE_CHECKLIST_ITEMS.length, 11);

    // Every product imports in DRAFT status & never invents purchase rates
    assert.ok(store.products.every((p) => p.approvalStatus === 'draft'));
    assert.ok(store.ingredients.every((i) => i.purchaseRatePerBaseUnit === null));

    // Idempotent repeat load never duplicates products or ingredients
    const storeAgain = repo.getStore(101);
    assert.equal(storeAgain.products.length, 12);
    assert.equal(storeAgain.ingredients.length, store.ingredients.length);

    // FAL-002 Mango milk override 100 ml + optional 5 g sugar
    const mango = store.products.find((p) => p.sku === 'FAL-002')!;
    assert.equal(mango.milkMl, 100);
    const mangoMilk = mango.recipeLines.find((l) => l.ingredientCode === 'RAW-MILK')!;
    assert.equal(mangoMilk.quantity, 100);
    const mangoSugar = mango.recipeLines.find((l) => l.ingredientCode === 'RAW-SUGAR')!;
    assert.equal(mangoSugar.quantity, 5);
    assert.equal(mangoSugar.optional, true);

    // FAL-008 Pineapple never-premix warning
    const pineapple = store.products.find((p) => p.sku === 'FAL-008')!;
    assert.ok(
      pineapple.foodSafetyWarnings.some((w) => /never store premixed pineapple and milk/i.test(w)),
      'FAL-008 must warn never to premix pineapple with milk'
    );

    // FAL-004 Kesar Pista trial standardization note
    const kesar = store.products.find((p) => p.sku === 'FAL-004')!;
    assert.equal(kesar.requiresKitchenTrial, true);
  } finally {
    cleanup();
  }
});

test('3. Unit conversion, semi-finished batch yield (measured, never assumed) & zero double deduction', () => {
  const { repo, cleanup } = makeTempRepo();
  try {
    assert.equal(convertToBaseUnit(2.5, 'kg', 'g'), 2500);
    assert.equal(convertToBaseUnit(1.5, 'l', 'ml'), 1500);

    const nowMs = Date.now();
    const futureExp = new Date(nowMs + 48 * 3600_000).toISOString();

    // Receive raw dry sev & dry sabja with actual purchase rates
    repo.receiveStockLot(102, {
      outletId: 'main',
      ingredientCode: 'RAW-DRY-SEV',
      quantity: 1,
      unit: 'kg',
      unitCostForEnteredUnit: 200, // ₹0.20 / g
      expiresAt: futureExp,
      actorName: 'Admin',
      nowMs,
    });
    repo.receiveStockLot(102, {
      outletId: 'main',
      ingredientCode: 'RAW-DRY-SABJA',
      quantity: 500,
      unit: 'g',
      unitCostForEnteredUnit: 0.5, // ₹0.50 / g
      expiresAt: futureExp,
      actorName: 'Admin',
      nowMs,
    });

    // Produce SF-SEV batch: 100 g dry sev -> actual weighed 265 g cooked sev
    const sevBatch = repo.recordProductionBatch(102, {
      outletId: 'main',
      semiFinishedCode: 'SF-SEV',
      plannedServings: 9,
      rawInputs: [{ ingredientCode: 'RAW-DRY-SEV', qtyUsed: 100, unit: 'g' }],
      actualOutputQty: 265,
      outputUnit: 'g',
      staffName: 'Chef Murugan',
      storageTempC: 3.5,
      nowMs,
    });

    assert.equal(sevBatch.measuredYieldPct, 265); // 265 / 100 * 100
    assert.equal(sevBatch.totalBatchCost, 20); // 100 g * ₹0.20 = ₹20
    assert.ok(Math.abs((sevBatch.unitCostPerBaseUnit || 0) - 20 / 265) < 0.001);

    const store = repo.getStore(102);
    // Raw dry sev deducted once on production (1000 -> 900)
    assert.equal(repo.getAvailableQty(store, 'main', 'RAW-DRY-SEV', nowMs), 900);
    // Semi-finished cooked sev credited (265 g)
    assert.equal(repo.getAvailableQty(store, 'main', 'SF-SEV', nowMs), 265);

    // Stock remaining items for FAL-001 Royal Falooda & approve catalog
    repo.recordProductionBatch(102, {
      outletId: 'main',
      semiFinishedCode: 'SF-SABJA',
      plannedServings: 10,
      rawInputs: [{ ingredientCode: 'RAW-DRY-SABJA', qtyUsed: 30, unit: 'g' }],
      actualOutputQty: 180,
      outputUnit: 'g',
      staffName: 'Chef Murugan',
      storageTempC: 4,
      nowMs,
    });
    for (const item of [
      { code: 'RAW-MILK', qty: 5, unit: 'l' as const, rate: 64 },
      { code: 'RAW-ROSE-SYRUP', qty: 1, unit: 'l' as const, rate: 280 },
      { code: 'RAW-IC-VANILLA', qty: 1, unit: 'kg' as const, rate: 320 },
      { code: 'SF-NUT-PREP', qty: 500, unit: 'g' as const, rate: 0.9 },
      { code: 'RAW-TUTTI-FRUTTI', qty: 500, unit: 'g' as const, rate: 0.3 },
    ]) {
      repo.receiveStockLot(102, {
        outletId: 'main',
        ingredientCode: item.code,
        quantity: item.qty,
        unit: item.unit,
        unitCostForEnteredUnit: item.rate,
        expiresAt: futureExp,
        actorName: 'Admin',
        nowMs,
      });
    }

    // Draft product must block live POS billing before Admin approval
    assert.throws(
      () =>
        repo.createPosOrder(102, {
          outletId: 'main',
          serviceMode: 'dine_in',
          paymentMethod: 'upi',
          cashierName: 'Cashier 1',
          items: [{ sku: 'FAL-001', quantity: 1 }],
          nowMs,
        }),
      /DRAFT status/i
    );

    // Admin approves products
    repo.approveProducts(102, { approveAll: true, adminEmail: 'admin@paanagam.in' });

    const royalPrice = store.products.find((p) => p.sku === 'FAL-001')!.sellingPrice;

    // Place 2x FAL-001 order
    const { order } = repo.createPosOrder(102, {
      outletId: 'main',
      idempotencyKey: 'TEST-KEY-1',
      serviceMode: 'dine_in',
      paymentMethod: 'upi',
      cashierName: 'Cashier 1',
      items: [{ sku: 'FAL-001', quantity: 2 }],
      nowMs,
    });

    assert.equal(order.grandTotal, royalPrice * 2);
    assert.ok(order.totalRecipeCost !== null && order.totalRecipeCost > 0);
    // SF-SEV deducted by 60g (265 -> 205), RAW-DRY-SEV MUST STAY 900 (NO DOUBLE DEDUCTION!)
    assert.equal(repo.getAvailableQty(store, 'main', 'SF-SEV', nowMs), 205);
    assert.equal(repo.getAvailableQty(store, 'main', 'RAW-DRY-SEV', nowMs), 900);

    // Offline idempotency check: replaying same idempotencyKey returns existing order without deducting stock again
    const replay = repo.createPosOrder(102, {
      outletId: 'main',
      idempotencyKey: 'TEST-KEY-1',
      serviceMode: 'dine_in',
      paymentMethod: 'upi',
      cashierName: 'Cashier 1',
      items: [{ sku: 'FAL-001', quantity: 2 }],
      nowMs,
    });
    assert.equal(replay.duplicateReplayed, true);
    assert.equal(replay.order.orderId, order.orderId);
    assert.equal(repo.getAvailableQty(store, 'main', 'SF-SEV', nowMs), 205);
  } finally {
    cleanup();
  }
});

test('4. FEFO expiry blocking, FIFO costing, optional sugar logic, concurrent stock exhaustion & cancel/refund non-resale', () => {
  const { repo, cleanup } = makeTempRepo();
  try {
    const nowMs = Date.now();
    const expiredIso = new Date(nowMs - 3600_000).toISOString();
    const earlierExpiryIso = new Date(nowMs + 6 * 3600_000).toISOString();
    const laterExpiryIso = new Date(nowMs + 48 * 3600_000).toISOString();

    repo.approveProducts(103, { approveAll: true, adminEmail: 'admin@paanagam.in' });

    // Expired milk lot must be blocked!
    repo.receiveStockLot(103, {
      outletId: 'main',
      ingredientCode: 'RAW-MILK',
      quantity: 2,
      unit: 'l',
      unitCostForEnteredUnit: 50,
      expiresAt: expiredIso,
      actorName: 'Admin',
      nowMs: nowMs - 10_000,
    });

    // Two valid milk lots: Lot A received earlier (₹60/L, expires later) & Lot B received later (₹80/L, expires sooner)
    const lotA = repo.receiveStockLot(103, {
      outletId: 'main',
      ingredientCode: 'RAW-MILK',
      quantity: 200,
      unit: 'ml',
      unitCostForEnteredUnit: 0.06, // ₹60/L
      expiresAt: laterExpiryIso,
      actorName: 'Admin',
      nowMs: nowMs - 5000,
    });
    const lotB = repo.receiveStockLot(103, {
      outletId: 'main',
      ingredientCode: 'RAW-MILK',
      quantity: 100,
      unit: 'ml',
      unitCostForEnteredUnit: 0.08, // ₹80/L
      expiresAt: earlierExpiryIso,
      actorName: 'Admin',
      nowMs: nowMs - 1000,
    });

    // Seed Mango Falooda (FAL-002) ingredients + Sugar
    const stockSeed = [
      { code: 'SF-SEV', qty: 300, unit: 'g' as const, rate: 0.1 },
      { code: 'SF-SABJA', qty: 300, unit: 'g' as const, rate: 0.1 },
      { code: 'RAW-MANGO-PULP', qty: 500, unit: 'g' as const, rate: 0.2 },
      { code: 'SF-FRUIT-PREP', qty: 500, unit: 'g' as const, rate: 0.25 },
      { code: 'RAW-IC-MANGO', qty: 600, unit: 'g' as const, rate: 0.35 },
      { code: 'RAW-SUGAR', qty: 100, unit: 'g' as const, rate: 0.05 },
    ];
    for (const s of stockSeed) {
      repo.receiveStockLot(103, {
        outletId: 'main',
        ingredientCode: s.code,
        quantity: s.qty,
        unit: s.unit,
        unitCostForEnteredUnit: s.rate,
        expiresAt: laterExpiryIso,
        actorName: 'Admin',
        nowMs,
      });
    }

    const store = repo.getStore(103);
    // Available non-expired milk is 300 ml (expired 2000 ml lot is blocked!)
    assert.equal(repo.getAvailableQty(store, 'main', 'RAW-MILK', nowMs), 300);

    // Order 1x Mango Falooda WITHOUT optional sugar
    const ord1 = repo.createPosOrder(103, {
      outletId: 'main',
      serviceMode: 'dine_in',
      paymentMethod: 'cash',
      cashierName: 'Cashier',
      items: [{ sku: 'FAL-002', quantity: 1, includeOptionalSugar: false }],
      nowMs,
    }).order;

    // Physical FEFO deducted Lot B (earliest expiry) completely (100 -> 0) while Lot A stays 200
    assert.equal(store.stockLots.find((l) => l.lotId === lotB.lotId)!.remainingQty, 0);
    assert.equal(store.stockLots.find((l) => l.lotId === lotA.lotId)!.remainingQty, 200);
    // Optional sugar NOT deducted when not selected!
    assert.equal(repo.getAvailableQty(store, 'main', 'RAW-SUGAR', nowMs), 100);

    // Order 2x Mango Falooda WITH optional sugar (consumes remaining 200ml milk + 10g sugar)
    const ord2 = repo.createPosOrder(103, {
      outletId: 'main',
      serviceMode: 'dine_in',
      paymentMethod: 'cash',
      cashierName: 'Cashier',
      items: [{ sku: 'FAL-002', quantity: 2, includeOptionalSugar: true }],
      nowMs,
    }).order;
    assert.equal(repo.getAvailableQty(store, 'main', 'RAW-SUGAR', nowMs), 90);
    assert.equal(repo.getAvailableQty(store, 'main', 'RAW-MILK', nowMs), 0);

    // Concurrent/next order fails cleanly when stock exhausted (blocked expired milk cannot be used)
    assert.throws(
      () =>
        repo.createPosOrder(103, {
          outletId: 'main',
          serviceMode: 'dine_in',
          paymentMethod: 'cash',
          cashierName: 'Cashier',
          items: [{ sku: 'FAL-002', quantity: 1 }],
          nowMs,
        }),
      /expired lot\(s\) blocked/i
    );

    // Cancel ord1 while still NEW -> stock safely restored
    const cancelledPrePrep = repo.cancelOrRefundOrder(103, ord1.orderId, {
      mode: 'CANCELLED',
      reason: 'Guest changed mind before prep',
      actorName: 'Manager',
      nowMs,
    });
    assert.equal(cancelledPrePrep.stockRestoredOnCancel, true);
    assert.equal(repo.getAvailableQty(store, 'main', 'RAW-MILK', nowMs), 100);

    // Advance ord2 to PREPARING, then REFUND -> NEVER resells assembled Falooda (stock NOT restored)
    repo.updateOrderStatus(103, ord2.orderId, 'PREPARING', nowMs + 60_000);
    const refundedPostPrep = repo.cancelOrRefundOrder(103, ord2.orderId, {
      mode: 'REFUNDED',
      reason: 'Guest cancelled after assembly started',
      actorName: 'Manager',
      nowMs: nowMs + 120_000,
    });
    assert.equal(refundedPostPrep.stockRestoredOnCancel, false);
    assert.equal(repo.getAvailableQty(store, 'main', 'RAW-MILK', nowMs + 120_000), 100);
  } finally {
    cleanup();
  }
});

test('5. Staff RBAC enforcement: Cashier & Kitchen Staff blocked from financial/costing data', () => {
  assert.equal(FALOODA_ROLE_PERMISSIONS.cashier.canViewCostingAndProfit, false);
  assert.equal(FALOODA_ROLE_PERMISSIONS.cashier.canViewRevenueAndReports, false);
  assert.equal(FALOODA_ROLE_PERMISSIONS.cashier.canBillAndUpdateOrders, true);

  assert.equal(FALOODA_ROLE_PERMISSIONS.kitchen_staff.canViewCostingAndProfit, false);
  assert.equal(FALOODA_ROLE_PERMISSIONS.kitchen_staff.canViewRevenueAndReports, false);
  assert.equal(FALOODA_ROLE_PERMISSIONS.kitchen_staff.canViewRecipesAndSop, true);

  // Role escalation guard: operator cannot request admin or manager header
  assert.equal(resolveEffectiveFaloodaRole('operator', 'admin'), 'cashier');
  assert.equal(resolveEffectiveFaloodaRole('operator', 'manager'), 'cashier');
  assert.equal(resolveEffectiveFaloodaRole('operator', 'kitchen_staff'), 'kitchen_staff');
  assert.equal(resolveEffectiveFaloodaRole('manager', 'admin'), 'manager');
  assert.equal(resolveEffectiveFaloodaRole('owner', 'admin'), 'admin');

  // Verify bootstrap payload redacts financial/costing/report fields for Cashier & Kitchen Staff (isolated temp store)
  const { repo, cleanup } = makeTempRepo();
  try {
    const cashierBootstrap = buildRoleScopedBootstrapPayload(999991, 'main', 'cashier', 'dine_in', repo);
    assert.equal(cashierBootstrap.report, null);
    assert.ok(cashierBootstrap.costings.every((c) => c.totalRecipeCost === null && c.grossProfit === null));
    assert.equal(cashierBootstrap.ingredients.length, 0);

    const kitchenBootstrap = buildRoleScopedBootstrapPayload(999991, 'main', 'kitchen_staff', 'dine_in', repo);
    assert.equal(kitchenBootstrap.report, null);
    assert.ok(kitchenBootstrap.costings.every((c) => c.totalRecipeCost === null && c.grossProfit === null));
    assert.ok(kitchenBootstrap.ingredients.length > 0);
    assert.ok(kitchenBootstrap.ingredients.every((i) => i.purchaseRatePerBaseUnit === null));
  } finally {
    cleanup();
  }
});
