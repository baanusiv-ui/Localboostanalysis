import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertIngredientUnit,
  evaluateRecipeCostingAlerts,
  buildPosReviewExport,
} from '../src/lib/unitEconomics.ts';

test('convertIngredientUnit converts compatible metric units and rejects incompatible ones', () => {
  assert.equal(convertIngredientUnit(500, 'g', 'kg'), 0.5);
  assert.equal(convertIngredientUnit(2, 'kg', 'g'), 2000);
  assert.equal(convertIngredientUnit(250, 'ml', 'l'), 0.25);
  assert.equal(convertIngredientUnit(1.5, 'l', 'ml'), 1500);
  assert.equal(convertIngredientUnit(10, 'g', 'ml'), null);
  assert.equal(convertIngredientUnit(-5, 'g', 'kg'), null);
});

test('evaluateRecipeCostingAlerts detects missing cost, incomplete recipe, and FIFO vs current cost increase', () => {
  const alerts = evaluateRecipeCostingAlerts({
    lines: [{ name: 'Milk', amount: '200', unit: 'ml', purchaseAmount: '1000', purchaseCost: '0' }],
    approvedRecipeCount: 0,
    unverifiedIngredientCount: 2,
    historicalFifoPerServingPaise: 1000,
    estimatedCurrentPerServingPaise: 1250,
    costIncreaseThresholdPct: 10,
  });
  assert.deepEqual(
    alerts.map((a) => a.kind),
    ['missing_cost', 'incomplete_recipe', 'cost_increase']
  );
});

test('buildPosReviewExport produces read-only recommendation with autoMutatePos=false', () => {
  const payload = buildPosReviewExport({
    productId: 'prod_1',
    productName: 'Rose Milk',
    recommendedSellingPricePaise: 8000,
    estimatedCostPerServingPaise: 2400,
    historicalFifoPerServingPaise: 2200,
    foodCostPercent: 30,
  });
  assert.equal(payload.readOnlyRecommendation, true);
  assert.equal(payload.autoMutatePos, false);
  assert.equal(payload.estimatedCostPerServingPaise, 2400);
  assert.equal(payload.historicalFifoPerServingPaise, 2200);
});
