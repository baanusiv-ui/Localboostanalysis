import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFinancialUnitEconomicsSummary,
  getIndianFiscalQuarterLabel,
  normalizeFinancialWindow,
} from '../src/services/financial-unit-economics.ts';
import { assertReadOnlyPosMethod } from '../src/routes/native-modules.ts';

test('Financial Unit Economics: Zero Fabrication when POS/BOM/OpEx are unsynced', () => {
  const summary = computeFinancialUnitEconomicsSummary({
    restaurantId: 101,
    restaurantName: 'Paanagam',
    window: '30d',
    now: new Date('2026-11-26T10:00:00Z'),
    posSalesSummaries: [],
    posProductStats: [],
    posRecipesBom: [],
    posPurchaseLots: [],
    posOperatingExpenses: [],
    menuItems: [],
  });

  assert.equal(summary.posStatus.connected, false);
  assert.equal(summary.posStatus.statusLabel, 'POS Disconnected');
  assert.equal(summary.kpis.totalGrossSales.value, null);
  assert.equal(summary.kpis.totalGrossSales.verified, false);
  assert.equal(summary.kpis.foodBeverageCost.pct, null);
  assert.equal(summary.kpis.foodBeverageCost.verified, false);
  assert.equal(summary.kpis.avgTicketSize.value, null);
  assert.equal(summary.kpis.storeContributionMargin.pct, null);
  assert.equal(summary.channelAttribution.verified, false);
  assert.equal(summary.channelAttribution.dineInPct, null);
  assert.equal(summary.daypartAnalytics.hasHourlyData, false);
  assert.equal(summary.marginWaterfall.ebitda.verified, false);
  assert.equal(summary.marginWaterfall.ebitda.amount, null);
});

test('Financial Unit Economics: Full verified POS + FIFO Recipe BOM + Ingredient Breakdown vs Selling Price', () => {
  const now = new Date('2026-11-26T10:00:00Z');
  const summary = computeFinancialUnitEconomicsSummary({
    restaurantId: 101,
    restaurantName: 'Paanagam',
    window: '30d',
    now,
    posIntegration: { status: 'connected', lastSyncAt: '2026-11-26T09:00:00Z', providerName: 'Paanagam POS' },
    posSalesSummaries: [
      {
        periodDate: '2026-11-20',
        grossSales: 50000,
        netSales: 47619,
        taxAmount: 2381,
        orderCount: 100,
        avgOrderValue: 500,
        dineInOrders: 60,
        takeawayOrders: 15,
        hourlyOrders: { '08:00': 15, '13:00': 45, '17:00': 20, '20:00': 20 },
      },
    ],
    posProductStats: [
      {
        externalId: 'SKU-PNG-01',
        itemName: 'Signature Paanagam',
        category: 'Beverages & Paanagam',
        unitsSold: 200,
        revenue: 17000,
        avgUnitPrice: 85,
        periodDate: '2026-11-20',
      },
      {
        externalId: 'SKU-THL-01',
        itemName: 'Banana Leaf Lunch Thali',
        category: 'Lunch Thali',
        unitsSold: 132,
        revenue: 33000,
        avgOrderValue: 250,
        avgUnitPrice: 250,
        periodDate: '2026-11-20',
      },
    ],
    posRecipesBom: [
      {
        itemName: 'Signature Paanagam',
        externalRecipeId: 'BEV-PNG-01',
        yieldPct: 100,
        ingredients: [
          { ingredientName: 'Organic Jaggery', quantityPerPortion: 0.04, unit: 'kg', prepLossPct: 0 },
          { ingredientName: 'Dry Ginger & Cardamom', quantityPerPortion: 0.01, unit: 'kg', prepLossPct: 0 },
        ],
      },
      {
        itemName: 'Banana Leaf Lunch Thali',
        externalRecipeId: 'LCH-THL-01',
        yieldPct: 100,
        ingredients: [
          { ingredientName: 'Ponni Rice & Dal', quantityPerPortion: 0.4, unit: 'kg', prepLossPct: 0 },
        ],
      },
    ],
    posPurchaseLots: [
      { ingredientName: 'Organic Jaggery', unitCost: 200, remainingQty: 25, purchasedAt: '2026-11-01' },
      { ingredientName: 'Dry Ginger & Cardamom', unitCost: 600, remainingQty: 10, purchasedAt: '2026-11-02' },
      { ingredientName: 'Ponni Rice & Dal', unitCost: 150, remainingQty: 100, purchasedAt: '2026-11-03' },
    ],
    posOperatingExpenses: [
      { expenseDate: '2026-11-15', category: 'labour', amount: 8500, description: 'Kitchen & floor staff' },
    ],
    menuItems: [
      { id: 1, name: 'Signature Paanagam', tamilName: 'பானகம்', category: 'Beverages & Paanagam', price: 85 },
      { id: 2, name: 'Banana Leaf Lunch Thali', tamilName: 'வாழை இலை விருந்து', category: 'Lunch Thali', price: 250 },
    ],
  });

  assert.equal(summary.kpis.totalGrossSales.value, 50000);
  assert.equal(summary.channelAttribution.verified, true);
  assert.equal(summary.channelAttribution.dineInPct, 60);
  assert.equal(summary.channelAttribution.takeawayPct, 15);
  assert.equal(summary.channelAttribution.deliveryPct, 25);

  // Check BOM ingredient cost vs selling price breakdown
  const paanagamRow = summary.menuEngineering.rows.find((r) => r.itemName === 'Signature Paanagam');
  assert.ok(paanagamRow, 'Expected Signature Paanagam row in menu engineering');
  assert.equal(paanagamRow.recipeCode, 'BEV-PNG-01');
  assert.equal(paanagamRow.sellingPrice, 85);
  // 0.04 * 200 (8) + 0.01 * 600 (6) = 14
  assert.equal(paanagamRow.ingredientCost, 14);
  assert.equal(paanagamRow.bomIngredients.length, 2);
  assert.equal(paanagamRow.bomIngredients[0].lineCost, 8);
  assert.equal(paanagamRow.bomIngredients[1].lineCost, 6);

  // Check hourly daypart buckets and waterfall
  assert.equal(summary.daypartAnalytics.hasHourlyData, true);
  assert.ok(summary.daypartAnalytics.busiestWindow);
  assert.equal(summary.marginWaterfall.ebitda.verified, true);
  assert.ok(summary.marginWaterfall.ebitda.amount !== null);
});

test('Financial Unit Economics: Window normalizer, Fiscal label, and Read-Only POS guard', () => {
  assert.equal(normalizeFinancialWindow('7D'), '7d');
  assert.equal(normalizeFinancialWindow('90d'), '90d');
  assert.equal(normalizeFinancialWindow('YTD'), 'ytd');
  assert.equal(normalizeFinancialWindow('invalid'), '30d');
  assert.equal(getIndianFiscalQuarterLabel(new Date('2026-11-26T00:00:00Z')), 'FY 2026–27 Q3');
  assert.equal(assertReadOnlyPosMethod('GET'), 'GET');
  assert.throws(() => assertReadOnlyPosMethod('POST'), /strictly READ-ONLY/);
});
