import { describe, expect, it } from 'vitest';
import {
  analyzeIngredientInventory,
  computeFifoValuationPaise,
  computeRecipeCostPaise,
} from '../../shared/inventory/inventoryEngine.js';

describe('Inventory & Master Ingredient Engine', () => {
  it('classifies low-stock, out-of-stock, coverage days, reorder, and wastage/yield', () => {
    const low = analyzeIngredientInventory({
      ingredientId: 'ing-coffee-beans',
      canonicalName: 'Filter Coffee Powder',
      unit: 'kg',
      closingStockUnits: 4,
      reorderLevelUnits: 5,
      targetStockUnits: 20,
      avgDailyUsageUnits: 2,
      wastageUnits: 1,
      consumedUnits: 19,
    });

    expect(low.alertStatus).toBe('low_stock');
    expect(low.stockCoverageDays).toBe(2);
    expect(low.recommendedReorderUnits).toBe(16);
    expect(low.wastagePercent).toBe(5);
    expect(low.yieldPercent).toBe(95);

    const oos = analyzeIngredientInventory({
      ingredientId: 'ing-milk',
      canonicalName: 'Fresh Milk',
      unit: 'L',
      closingStockUnits: 0,
      reorderLevelUnits: 10,
      targetStockUnits: 40,
      avgDailyUsageUnits: 0,
      wastageUnits: 0,
      consumedUnits: 0,
    });
    expect(oos.alertStatus).toBe('out_of_stock');
    expect(oos.stockCoverageDays).toBeNull();
  });

  it('computes FIFO valuation and recipe costing in integer paise', () => {
    const fifo = computeFifoValuationPaise([
      { receivedDate: '2026-12-25', remainingUnits: 5, unitCostPaise: 40000 },
      { receivedDate: '2026-12-26', remainingUnits: 10, unitCostPaise: 42000 },
    ]);
    expect(fifo).toBe(620000);

    const recipeCost = computeRecipeCostPaise([
      { quantityUnits: 0.02, unitCostPaise: 40000 },
      { quantityUnits: 0.15, unitCostPaise: 6000 },
    ]);
    expect(recipeCost).toBe(1700);
  });
});
