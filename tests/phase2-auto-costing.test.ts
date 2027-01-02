import assert from 'node:assert/strict';
import test from 'node:test';
import { recordedProductEconomics } from '../src/lib/unitEconomics.ts';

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
