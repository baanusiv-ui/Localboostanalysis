import assert from 'node:assert/strict';
import test from 'node:test';
import { recordedProductEconomics, calculateRecipeVarianceAndBreakEven, calculateWeightedCafeBreakEven } from '../src/lib/unitEconomics.ts';

test('recordedProductEconomics computes FIFO unit cost, 3x suggested price, contribution, food cost % and break-even', () => {
  // 10 filter coffees sold for ₹400.00 (40000p), FIFO cost ₹120.00 (12000p) -> ₹40 price, ₹12 cost, ₹36 suggested (3x), ₹28 contribution, 30% food cost
  const res = recordedProductEconomics(
    {
      productId: 'filter-coffee-90ml',
      grossUnitsSold: 10,
      postedLineTotalPaise: 40000,
      costedUnits: 10,
      recordedFifoCostPaise: 12000,
    },
    100000 // ₹1,000 fixed cost -> ceil(100000 / 2800) = 36 units
  );
  assert.equal(res.avgSellingPricePaise, 4000);
  assert.equal(res.fifoCostPerUnitPaise, 1200);
  assert.equal(res.suggestedPricePaise, 3600);
  assert.equal(res.contributionPerUnitPaise, 2800);
  assert.equal(res.foodCostPct, 30);
  assert.equal(res.breakEvenUnits, 36);
});

test('recordedProductEconomics fails closed on partial/missing FIFO costing and non-positive contribution', () => {
  const partial = recordedProductEconomics(
    { productId: 'tea', grossUnitsSold: 10, postedLineTotalPaise: 20000, costedUnits: 8, recordedFifoCostPaise: null },
    50000
  );
  assert.equal(partial.avgSellingPricePaise, 2000);
  assert.equal(partial.fifoCostPerUnitPaise, null);
  assert.equal(partial.suggestedPricePaise, null);
  assert.equal(partial.contributionPerUnitPaise, null);
  assert.equal(partial.foodCostPct, null);
  assert.equal(partial.breakEvenUnits, null);

  const lossItem = recordedProductEconomics(
    { productId: 'promo-snack', grossUnitsSold: 5, postedLineTotalPaise: 5000, costedUnits: 5, recordedFifoCostPaise: 7500 },
    50000
  );
  assert.equal(lossItem.contributionPerUnitPaise, -500);
  assert.equal(lossItem.breakEvenUnits, null);
});

test('calculateRecipeVarianceAndBreakEven computes variance, full variable cost, refund-adjusted margin, 3x price and break-even', () => {
  const res = calculateRecipeVarianceAndBreakEven({
    recipeCostPerUnitPaise: 1000, // ₹10 recipe cost
    fifoCostPerUnitPaise: 1200, // ₹12 actual FIFO -> +₹2 (+20%) variance
    packagingPaise: 200,
    energyPaise: 100,
    waterPaise: 50,
    otherVariablePaise: 50, // total overhead ₹4 -> full variable cost ₹16
    refundAdjustedNetRevenuePaise: 36000, // 9 net units @ ₹40
    refundAdjustedUnits: 9,
    fixedCostPaise: 120000, // ₹1,200 fixed / ₹24 contribution = 50 units
  });
  assert.equal(res.costVariancePaise, 200);
  assert.equal(res.costVariancePct, 20);
  assert.equal(res.variableOverheadPaise, 400);
  assert.equal(res.fullVariableCostPerUnitPaise, 1600);
  assert.equal(res.suggestedPricePaise, 3600); // 1200 * 3
  assert.equal(res.avgNetPricePaise, 4000);
  assert.equal(res.refundAdjustedContributionPerUnitPaise, 2400);
  assert.equal(res.breakEvenUnits, 50);

  // Missing overhead -> fullVariableCost, contribution & breakEven stay null
  const missingOverhead = calculateRecipeVarianceAndBreakEven({
    recipeCostPerUnitPaise: 1000, fifoCostPerUnitPaise: 1200,
    packagingPaise: 200, energyPaise: null, waterPaise: 50, otherVariablePaise: 50,
    refundAdjustedNetRevenuePaise: 36000, refundAdjustedUnits: 9, fixedCostPaise: 120000,
  });
  assert.equal(missingOverhead.variableOverheadPaise, null);
  assert.equal(missingOverhead.fullVariableCostPerUnitPaise, null);
  assert.equal(missingOverhead.refundAdjustedContributionPerUnitPaise, null);
  assert.equal(missingOverhead.breakEvenUnits, null);
});

test('approved Ginger Tea ₹17 and Filter Coffee ₹20 stay unchanged and weighted café break-even calculates cleanly', () => {
  const gingerTea = recordedProductEconomics({
    productId: 'ginger-tea',
    grossUnitsSold: 60,
    postedLineTotalPaise: 60 * 1700, // ₹17 approved selling price
    costedUnits: 60,
    recordedFifoCostPaise: 60 * 500, // ₹5 cost -> ₹15 suggested (3x), ₹12 contribution
  });
  const filterCoffee = recordedProductEconomics({
    productId: 'filter-coffee',
    grossUnitsSold: 40,
    postedLineTotalPaise: 40 * 2000, // ₹20 approved selling price
    costedUnits: 40,
    recordedFifoCostPaise: 40 * 600, // ₹6 cost -> ₹18 suggested (3x), ₹14 contribution
  });
  assert.equal(gingerTea.avgSellingPricePaise, 1700);
  assert.equal(gingerTea.suggestedPricePaise, 1500);
  assert.equal(filterCoffee.avgSellingPricePaise, 2000);
  assert.equal(filterCoffee.suggestedPricePaise, 1800);

  // Weighted contribution: (60*1200 + 40*1400) / 100 = 1280 paise (₹12.80)
  // Fixed cost ₹1,280 (128000p) -> exact 100 units
  const cafe = calculateWeightedCafeBreakEven(
    [
      { units: 60, contributionPerUnitPaise: gingerTea.contributionPerUnitPaise },
      { units: 40, contributionPerUnitPaise: filterCoffee.contributionPerUnitPaise },
    ],
    128000
  );
  assert.equal(cafe.totalUnits, 100);
  assert.equal(cafe.weightedContributionPaise, 1280);
  assert.equal(cafe.breakEvenUnits, 100);
});
