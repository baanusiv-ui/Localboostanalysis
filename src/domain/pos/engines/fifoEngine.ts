import { FIFOAllocation, PurchaseBatch, Recipe } from '../types/domain';

export function consumeIngredientFIFO(
  batches: PurchaseBatch[],
  branchId: string,
  ingredientId: string,
  qtyNeeded: number,
  referenceId: string,
  useFefo = false
): {
  updatedBatches: PurchaseBatch[];
  allocations: FIFOAllocation[];
  totalCostPaise: number;
  shortfallQty: number;
} {
  if (!Number.isFinite(qtyNeeded) || qtyNeeded <= 0) throw new Error('Consumption quantity must be positive and finite');
  const scoped = batches.filter(b => b.branchId === branchId && b.ingredientId === ingredientId);
  if (new Set(scoped.map(b => b.id)).size !== scoped.length) throw new Error('Duplicate inventory batch ID');
  if (scoped.some(b => !Number.isFinite(b.remainingQty) || b.remainingQty < 0 || !Number.isSafeInteger(b.unitCostPaise) || b.unitCostPaise < 0)) throw new Error('Invalid inventory batch quantity or cost');
  const candidates = scoped
    .filter((b) => b.branchId === branchId && b.ingredientId === ingredientId && b.remainingQty > 0)
    .sort((a, b) => {
      if (useFefo) {
        const expiry = (v?: string | null) => { const t = v ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : Infinity; };
        const x=expiry(a.expiryDate), y=expiry(b.expiryDate);
        if(x!==y) return x<y?-1:1;
      }
      return (Date.parse(a.receivedAt)-Date.parse(b.receivedAt)) || a.id.localeCompare(b.id);
    });

  let remainingToTake = qtyNeeded;
  const allocations: FIFOAllocation[] = [];
  const consumedMap = new Map<string, number>();
  let totalCostPaise = 0;

  for (const batch of candidates) {
    if (remainingToTake <= 0) break;
    const take = Math.min(batch.remainingQty, remainingToTake);
    const costPaise = Math.round(take * batch.unitCostPaise);
    consumedMap.set(batch.id, take);
    totalCostPaise += costPaise;
    remainingToTake -= take;
    allocations.push({
      id: `fifo_${[branchId, ingredientId, referenceId, batch.id].map(encodeURIComponent).join(':')}`,
      batchId: batch.id,
      ingredientId,
      qtyUsed: take,
      unitCostPaise: batch.unitCostPaise,
      totalCostPaise: costPaise,
      referenceId,
      createdAt: new Date().toISOString(),
    });
  }

  const updatedBatches = batches.map((b) => {
    const used = b.branchId === branchId && b.ingredientId === ingredientId ? consumedMap.get(b.id) : undefined;
    if (!used) return b;
    return { ...b, remainingQty: Math.max(0, b.remainingQty - used) };
  });

  return {
    updatedBatches,
    allocations,
    totalCostPaise,
    shortfallQty: Math.max(0, remainingToTake),
  };
}

export function getIngredientUnitCostFIFO(
  batches: PurchaseBatch[],
  branchId: string,
  ingredientId: string
): number {
  const active = batches
    .filter((b) => b.branchId === branchId && b.ingredientId === ingredientId && b.remainingQty > 0)
    .sort((a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime());

  if (active.length > 0) {
    return active[0].unitCostPaise;
  }
  const historical = batches
    .filter((b) => b.branchId === branchId && b.ingredientId === ingredientId && Number.isSafeInteger(b.unitCostPaise) && b.unitCostPaise >= 0 && Number.isFinite(Date.parse(b.receivedAt)))
    .sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt) || a.id.localeCompare(b.id));
  return historical[0]?.unitCostPaise ?? 0;
}

export function calculateRecipeCostBreakdown(
  recipe: Recipe,
  batches: PurchaseBatch[],
  branchId: string,
  netSellingPricePaise: number
): {
  ingredientCostPerPortionPaise: number;
  packagingCostPaise: number;
  directCostPerPortionPaise: number;
  energyAllocationPaise: number;
  foodCostPercent: number;
  contributionMarginPaise: number;
  breakEvenSellingPricePaise: number;
} {
  if (!Number.isFinite(recipe.yieldPortions) || recipe.yieldPortions <= 0) throw new Error('Recipe yield must be positive and finite');
  let batchIngredientCost = 0;
  for (const line of recipe.ingredients) {
    if (!Number.isFinite(line.qtyPerBatch) || line.qtyPerBatch <= 0) throw new Error('Recipe ingredient quantity must be positive and finite');
    if ([line.prepLossPercent, line.cookLossPercent].some(v => !Number.isFinite(v) || v < 0 || v >= 100)) throw new Error('Recipe loss must be between zero and less than 100 percent');
    const yieldFactor =
      (1 - line.prepLossPercent / 100) * (1 - line.cookLossPercent / 100);
    const effectiveQty = yieldFactor > 0 ? line.qtyPerBatch / yieldFactor : line.qtyPerBatch;
    const unitCost = getIngredientUnitCostFIFO(batches, branchId, line.ingredientId);
    batchIngredientCost += Math.round(effectiveQty * unitCost);
  }

  const portions = recipe.yieldPortions;
  const ingredientCostPerPortionPaise = Math.round(batchIngredientCost / portions);
  const directCostPerPortionPaise =
    ingredientCostPerPortionPaise + recipe.packagingCostPaise;
  const foodCostPercent =
    netSellingPricePaise > 0
      ? Number(((ingredientCostPerPortionPaise / netSellingPricePaise) * 100).toFixed(1))
      : 0;
  const contributionMarginPaise = netSellingPricePaise - directCostPerPortionPaise;
  const breakEvenSellingPricePaise =
    directCostPerPortionPaise + recipe.energyAllocationPaise;

  return {
    ingredientCostPerPortionPaise,
    packagingCostPaise: recipe.packagingCostPaise,
    directCostPerPortionPaise,
    energyAllocationPaise: recipe.energyAllocationPaise,
    foodCostPercent,
    contributionMarginPaise,
    breakEvenSellingPricePaise,
  };
}
