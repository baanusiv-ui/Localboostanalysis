export type StockAlertStatus = 'out_of_stock' | 'low_stock' | 'healthy';

export interface FifoBatch {
  receivedDate: string;
  remainingUnits: number;
  unitCostPaise: number;
}

export interface IngredientStockInput {
  ingredientId: string;
  canonicalName: string;
  unit: string;
  closingStockUnits: number;
  reorderLevelUnits: number;
  targetStockUnits: number;
  avgDailyUsageUnits: number;
  wastageUnits: number;
  consumedUnits: number;
}

export interface IngredientInventorySummary {
  ingredientId: string;
  canonicalName: string;
  unit: string;
  alertStatus: StockAlertStatus;
  stockCoverageDays: number | null;
  recommendedReorderUnits: number;
  wastagePercent: number | null;
  yieldPercent: number | null;
}

export function classifyStockAlert(
  closingStockUnits: number,
  reorderLevelUnits: number,
): StockAlertStatus {
  if (closingStockUnits <= 0) return 'out_of_stock';
  if (closingStockUnits <= reorderLevelUnits) return 'low_stock';
  return 'healthy';
}

export function computeFifoValuationPaise(batches: readonly FifoBatch[]): number {
  let totalPaise = 0;
  for (const batch of batches) {
    if (batch.remainingUnits <= 0) continue;
    if (!Number.isSafeInteger(batch.unitCostPaise) || batch.unitCostPaise < 0) {
      throw new Error('FIFO batch unitCostPaise must be a non-negative safe integer.');
    }
    totalPaise += Math.round(batch.remainingUnits * batch.unitCostPaise);
  }
  if (!Number.isSafeInteger(totalPaise)) {
    throw new Error('FIFO valuation overflowed safe integer range.');
  }
  return totalPaise;
}

export function analyzeIngredientInventory(
  input: IngredientStockInput,
): IngredientInventorySummary {
  const alertStatus = classifyStockAlert(input.closingStockUnits, input.reorderLevelUnits);
  const stockCoverageDays =
    input.avgDailyUsageUnits > 0
      ? Math.round((input.closingStockUnits / input.avgDailyUsageUnits) * 10) / 10
      : null;

  const recommendedReorderUnits =
    alertStatus === 'healthy'
      ? 0
      : Math.max(0, Math.round((input.targetStockUnits - input.closingStockUnits) * 100) / 100);

  const totalHandled = input.consumedUnits + input.wastageUnits;
  const wastagePercent =
    totalHandled > 0 ? Math.round((input.wastageUnits / totalHandled) * 10000) / 100 : null;
  const yieldPercent =
    totalHandled > 0 ? Math.round((input.consumedUnits / totalHandled) * 10000) / 100 : null;

  return {
    ingredientId: input.ingredientId,
    canonicalName: input.canonicalName,
    unit: input.unit,
    alertStatus,
    stockCoverageDays,
    recommendedReorderUnits,
    wastagePercent,
    yieldPercent,
  };
}

export function computeRecipeCostPaise(
  items: ReadonlyArray<{ quantityUnits: number; unitCostPaise: number }>,
): number {
  let total = 0;
  for (const item of items) {
    if (!Number.isSafeInteger(item.unitCostPaise) || item.unitCostPaise < 0) {
      throw new Error('Ingredient unitCostPaise must be a non-negative safe integer.');
    }
    total += Math.round(item.quantityUnits * item.unitCostPaise);
  }
  if (!Number.isSafeInteger(total)) {
    throw new Error('Recipe cost overflowed safe integer range.');
  }
  return total;
}
