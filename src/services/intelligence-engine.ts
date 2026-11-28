export type DataVerificationStatus =
  | 'VERIFIED'
  | 'ESTIMATED'
  | 'INCOMPLETE'
  | 'STALE'
  | 'UNKNOWN';

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export interface PosPaymentSummaryRecord {
  id: number;
  restaurantId: number;
  periodDate: string;
  branchName?: string;
  cashCollected: number;
  upiCollected: number;
  cardCollected: number;
  otherCollected?: number;
  refundsCash: number;
  refundsUpi: number;
  refundsCard?: number;
  cashDrawerExpected?: number | null;
  cashDrawerActual?: number | null;
  upiSettlementExpected?: number | null;
  upiSettlementActual?: number | null;
  dedupeKey: string;
  syncedAt: string;
}

export interface RecipeIngredientLine {
  ingredientId: string;
  ingredientName: string;
  subRecipeId?: string | null;
  qtyPerPortion: number;
  unit: string;
  prepLossPct?: number; // e.g., 5 means 5% trimming/prep loss
}

export interface PosRecipeBomRecord {
  id: number;
  restaurantId: number;
  externalRecipeId: string;
  menuItemId?: number | null;
  itemName: string;
  isSubRecipe: boolean;
  yieldPct: number; // e.g., 92 means 92% usable yield
  portionYieldCount?: number; // for sub-recipes producing N portions
  ingredients: RecipeIngredientLine[];
  dedupeKey: string;
  syncedAt: string;
}

export interface PosPurchaseLotRecord {
  id: number;
  restaurantId: number;
  lotId: string;
  ingredientId: string;
  ingredientName: string;
  branchName?: string;
  purchasedAt: string; // ISO date or datetime for strict FIFO ordering
  quantityPurchased: number;
  remainingQty: number;
  unit: string;
  unitCost: number;
  totalCost: number;
  supplierName?: string;
  expiryDate?: string | null;
  dedupeKey: string;
  syncedAt: string;
}

export interface PosStockMovementRecord {
  id: number;
  restaurantId: number;
  movementDate: string;
  branchName?: string;
  movementType:
    | 'store_balance'
    | 'kitchen_balance'
    | 'transfer'
    | 'production_batch'
    | 'consumption'
    | 'wastage';
  ingredientId: string;
  ingredientName: string;
  quantity: number;
  unit: string;
  fromLocation?: string; // e.g. 'Main Store'
  toLocation?: string; // e.g. 'Kitchen Line'
  expiryDate?: string | null;
  reason?: string;
  dedupeKey: string;
  syncedAt: string;
}

export interface PosOperatingExpenseRecord {
  id: number;
  restaurantId: number;
  expenseDate: string;
  branchName?: string;
  category:
    | 'labour'
    | 'rent'
    | 'electricity'
    | 'lpg_gas'
    | 'maintenance'
    | 'marketing'
    | 'other';
  recurrence: 'daily' | 'recurring' | 'monthly' | 'one_time';
  amount: number;
  description: string;
  vendor?: string;
  dedupeKey: string;
  syncedAt: string;
}

export interface FifoConsumptionResult {
  ingredientId: string;
  ingredientName: string;
  unit: string;
  requestedQty: number;
  consumedQty: number;
  uncoveredQty: number;
  fifoCost: number | null;
  latestLotUnitCost: number | null;
  oldestLotUnitCost: number | null;
  lotBreakdown: Array<{ lotId: string; purchasedAt: string; qtyUsed: number; unitCost: number; cost: number }>;
  remainingStockQty: number;
  remainingStockValue: number;
  costingMethod: 'FIFO';
  status: DataVerificationStatus;
  note: string;
}

export interface RecipeCostingResult {
  recipeId: string;
  itemName: string;
  isSubRecipe: boolean;
  yieldPct: number;
  sellingPrice: number | null;
  fifoCostPerPortion: number | null;
  foodCostPct: number | null;
  contributionMarginPerPortion: number | null;
  costStatus: DataVerificationStatus;
  missingIngredients: string[];
  recommendedSellingPriceAt30PctFoodCost: number | null;
}

export interface DataHealthReport {
  overallStatus: DataVerificationStatus;
  score: number; // 0-100
  confidence: ConfidenceLevel;
  reportingPeriod: string;
  posConnected: boolean;
  posLastSyncAt: string | null;
  isPosStale: boolean;
  staleHours: number | null;
  duplicateRecordsDetected: number;
  domainCoverage: {
    salesSummaries: { count: number; status: DataVerificationStatus };
    productMix: { count: number; status: DataVerificationStatus };
    paymentReconciliation: { count: number; status: DataVerificationStatus };
    recipesBom: { count: number; status: DataVerificationStatus };
    fifoPurchaseLots: { count: number; status: DataVerificationStatus };
    stockAndWastage: { count: number; status: DataVerificationStatus };
    operatingExpenses: { count: number; status: DataVerificationStatus };
    growthAndReputation: { count: number; status: DataVerificationStatus };
  };
  missingSources: string[];
  warnings: string[];
}

export interface KpiCardSnapshot {
  id:
    | 'net_sales'
    | 'orders'
    | 'avg_order_value'
    | 'food_cost_pct'
    | 'gross_contribution'
    | 'operating_expenses'
    | 'net_operating_profit'
    | 'data_health';
  label: string;
  tamilLabel: string;
  valueDisplay: string;
  numericValue: number | null;
  previousPeriodComparison: string;
  trend: 'up' | 'down' | 'flat' | 'unknown';
  status: DataVerificationStatus;
  confidence: ConfidenceLevel;
  dataSource: string;
  reportingPeriod: string;
  explanation: string;
}

export interface AnalysisSectionSnapshot {
  id:
    | 'business_performance'
    | 'financial_health'
    | 'menu_performance'
    | 'food_cost'
    | 'inventory_health'
    | 'expense_analysis'
    | 'growth_opportunities'
    | 'ai_consultant';
  title: string;
  tamilTitle: string;
  currentValue: string;
  previousPeriodComparison: string;
  trend: 'up' | 'down' | 'flat' | 'unknown';
  dataSource: string;
  reportingPeriod: string;
  confidence: ConfidenceLevel;
  status: DataVerificationStatus;
  explanation: string;
  recommendedAction: string;
  details: Record<string, any>;
}

export interface DeterministicMenuEngineeringRow {
  itemId: string | number;
  itemName: string;
  tamilName?: string;
  category: string;
  menuPrice: number | null;
  ingredientCost: number | null;
  costSource: 'FIFO_RECIPE_BOM' | 'EXPLICIT_ITEM_COST' | 'UNKNOWN';
  contributionMargin: number | null;
  unitsSold: number | null;
  salesSource: 'VERIFIED_POS_STATS' | 'UNKNOWN';
  totalRevenue: number | null;
  totalContribution: number | null;
  popularityCategory: 'high' | 'low' | 'unknown';
  profitabilityCategory: 'high' | 'low' | 'unknown';
  matrixClassification: 'Star' | 'Plowhorse' | 'Puzzle' | 'Dog' | 'Unknown';
  dataStatus: DataVerificationStatus;
  strategicAdvice: string;
}

export interface DeterministicMenuEngineeringMatrix {
  restaurantId: number;
  windowDays: number;
  analysisDate: string;
  nextQuarterReviewDate: string;
  totalItemsAnalyzed: number;
  classifiedItemsCount: number;
  unknownItemsCount: number;
  avgContributionMargin: number | null;
  avgPopularityUnits: number | null;
  counts: {
    stars: number;
    plowhorses: number;
    puzzles: number;
    dogs: number;
    unknown: number;
  };
  comboOpportunities: Array<{ pair: string; reason: string; status: DataVerificationStatus }>;
  cannibalisationAlerts: string[];
  items: DeterministicMenuEngineeringRow[];
  fetchedAt: string;
}

export interface UnifiedIntelligenceSuite {
  restaurantId: number;
  restaurantName: string;
  reportingPeriod: string;
  branchFilter: string;
  availableBranches: string[];
  generatedAt: string;
  dataHealth: DataHealthReport;
  kpis: KpiCardSnapshot[];
  sections: AnalysisSectionSnapshot[];
  menuEngineering: DeterministicMenuEngineeringMatrix;
  financialSummary: {
    grossSales: number | null;
    discounts: number | null;
    refunds: number | null;
    netSales: number | null;
    taxAmount: number | null;
    taxMethodology: string;
    fifoPurchasesTotal: number | null;
    purchasesNote: string;
    theoreticalCogs: number | null;
    actualCogs: number | null;
    actualCogsStatus: DataVerificationStatus;
    foodCostPct: number | null;
    theoreticalFoodCostPct: number | null;
    foodCostStatus: DataVerificationStatus;
    grossContribution: number | null;
    grossContributionStatus: DataVerificationStatus;
    operatingExpensesTotal: number | null;
    operatingExpensesStatus: DataVerificationStatus;
    labourCost: number | null;
    utilityExpenses: number | null;
    rentExpense: number | null;
    lpgExpense: number | null;
    electricityExpense: number | null;
    maintenanceExpense: number | null;
    netOperatingProfit: number | null;
    netOperatingProfitStatus: DataVerificationStatus;
    breakEvenRevenue: number | null;
    breakEvenStatus: DataVerificationStatus;
    cashExpected: number | null;
    cashActual: number | null;
    cashVariance: number | null;
    upiExpected: number | null;
    upiActual: number | null;
    upiVariance: number | null;
    reconciliationStatus: DataVerificationStatus;
  };
  foodCostDetail: {
    fifoConsumptions: FifoConsumptionResult[];
    recipeCostings: RecipeCostingResult[];
    wastageQtyTotal: number;
    wastageValuation: number | null;
    wastageStatus: DataVerificationStatus;
    costFluctuationAlerts: Array<{
      ingredientName: string;
      oldestUnitCost: number;
      latestUnitCost: number;
      changePct: number;
    }>;
  };
  inventoryDetail: {
    storeStockUnits: number;
    kitchenStockUnits: number;
    transferUnitsNotCountedAsPurchases: number;
    consumptionUnits: number;
    purchaseLotCount: number;
    stockOutRisks: Array<{ ingredientName: string; remainingQty: number; unit: string; reason: string }>;
    slowMovingItems: Array<{ ingredientName: string; remainingQty: number; unit: string; daysCovered: number | null }>;
    overstockAlerts: Array<{ ingredientName: string; remainingQty: number; unit: string; note: string }>;
    expiryRisks: Array<{ ingredientName: string; lotId?: string; expiryDate: string; remainingQty: number; unit: string }>;
    wastagePatterns: Array<{ reason: string; quantity: number; unit: string; estimatedValue: number | null }>;
  };
  expenseDetail: {
    dailyExpensesTotal: number;
    recurringExpensesTotal: number;
    monthlyExpensesTotal: number;
    byCategory: Array<{ category: string; amount: number; sharePct: number }>;
    unusualSpikes: Array<{
      category: string;
      expenseDate: string;
      amount: number;
      baselineAvg: number;
      ratio: number;
      description: string;
    }>;
  };
  businessDetail: {
    totalOrders: number;
    avgOrderValue: number | null;
    salesGrowthPct: number | null;
    peakHour: string | null;
    hourlyDistribution: Array<{ hour: string; orders: number }>;
    branchComparison: Array<{
      branch: string;
      netSales: number;
      orders: number;
      aov: number;
      expenses: number;
    }>;
    targetVsActual: Array<{
      goalTitle: string;
      metricType: string;
      currentValue: number;
      targetValue: number;
      unit: string;
      status: string;
      progressPct: number;
    }>;
  };
  growthDetail: {
    gbpCompletenessScore: number | null;
    gbpVerified: boolean;
    reviewsCount: number;
    avgRating: number | null;
    negativeReviewCount: number;
    reviewTopics: Array<{ topic: string; count: number }>;
    competitorsCount: number;
    keywordsCount: number;
    repeatCustomerPct: number | null;
    marketingActivitiesCount: number;
    marketingSpendActual: number;
    marketingRoiStatus: DataVerificationStatus;
  };
  // UI-aligned normalized accessors derived strictly from verified calculations
  kpiCards: KpiCardSnapshot[];
  business: {
    netSales: number;
    totalOrders: number;
    avgOrderValue: number | null;
    branchComparison: Array<{
      branchName: string;
      status: DataVerificationStatus;
      netSales: number | null;
      orders: number | null;
      aov: number;
      expenses: number;
    }>;
    targetVsActual: Array<{
      goalTitle: string;
      status: string;
      actual: number;
      target: number;
      unit: string;
      attainmentPct: number;
    }>;
  };
  financial: {
    grossSales: number;
    discountAmount: number;
    refundAmount: number;
    netSales: number;
    netSalesAfterRefunds: number;
    taxAmount: number;
    actualCogs: number | null;
    theoreticalCogs: number | null;
    foodCostPct: number | null;
    cogsStatus: DataVerificationStatus;
    grossContribution: number | null;
    operatingExpenses: number;
    opExStatus: DataVerificationStatus;
    netOperatingProfit: number | null;
    netProfitStatus: DataVerificationStatus;
    breakEvenRevenue: number | null;
    purchasesTotal: number;
    cashCollected: number;
    upiCollected: number;
    cardCollected: number;
    cashVariance: number | null;
    upiVariance: number | null;
    reconciliationStatus: DataVerificationStatus;
  };
  menu: {
    matrix: DeterministicMenuEngineeringMatrix;
    combos: Array<{ pair: string[]; rationale: string }>;
    cannibalisationAlerts: string[];
    salesMixByCategory: Array<{ category: string; units: number; revenue: number; sharePct: number }>;
  };
  foodCost: {
    actualFoodCostPct: number | null;
    theoreticalFoodCostPct: number | null;
    variancePct: number | null;
    wastageValuation: number | null;
    wastageStatus: DataVerificationStatus;
    recipeCostings: RecipeCostingResult[];
    costFluctuationAlerts: Array<{
      ingredientName: string;
      oldestUnitCost: number;
      latestUnitCost: number;
      changePct: number;
      pctChange: number;
    }>;
  };
  inventory: {
    stockSummary: Array<{
      ingredientId: string;
      ingredientName: string;
      unit: string;
      storeStockQty: number;
      kitchenStockQty: number;
      consumedQty: number;
      wastedQty: number;
      purchaseCount: number;
    }>;
    transferEventsCount: number;
    stockOutRisks: Array<{ ingredientName: string; remainingQty: number; unit: string; reason: string }>;
    expiryRisks: Array<{ ingredientName: string; lotId?: string; expiryDate: string; remainingQty: number; unit: string }>;
  };
  expenses: {
    byCategory: Array<{ category: string; amount: number; total: number; sharePct: number }>;
    byRecurrence: Array<{ recurrence: string; total: number }>;
    unusualSpikes: Array<{
      category: string;
      expenseDate: string;
      amount: number;
      baselineAvg: number;
      avgPrior: number;
      ratio: number;
      description: string;
    }>;
  };
  growth: {
    gbpCompletenessScore: number | null;
    totalReviews: number;
    avgRating: number | null;
    sentimentBreakdown: { positive: number; neutral: number; negative: number };
    repeatCustomerPct: number | null;
    trackedKeywordsCount: number;
    marketingRoiStatus: DataVerificationStatus;
    crmCustomersCount?: number;
    consentedReachCount?: number;
    openFeedbacksCount?: number;
    reviewResponseRatePct?: number | null;
  };
}

export interface IntelligenceSuiteInput {
  restaurantId: number;
  restaurantName: string;
  startDate?: string;
  endDate?: string;
  branchFilter?: string;
  branch?: string;
  referenceDate?: Date;
  posConnected?: boolean;
  posLastSyncAt?: string | null;
  integrations?: Array<Record<string, any>>;
  locations?: Array<Record<string, any>>;
  menuItems?: Array<Record<string, any>>;
  salesSummaries?: Array<Record<string, any>>;
  productStats?: Array<Record<string, any>>;
  paymentSummaries?: PosPaymentSummaryRecord[];
  recipesBom?: PosRecipeBomRecord[];
  purchaseLots?: PosPurchaseLotRecord[];
  stockMovements?: PosStockMovementRecord[];
  operatingExpenses?: PosOperatingExpenseRecord[];
  growthGoals?: Array<Record<string, any>>;
  googleProfile?: Record<string, any> | null;
  reviews?: Array<Record<string, any>>;
  competitors?: Array<Record<string, any>>;
  keywords?: Array<Record<string, any>>;
  launchActivities?: Array<Record<string, any>>;
  crmSummary?: {
    totalCustomers: number;
    repeatCustomerRatePct: number | null;
    optedInReach: number;
    outstandingPoints: number;
    openFeedbacksCount: number;
    reviewResponseRatePct: number | null;
  };
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function inDateRange(dateStr: string | undefined | null, startDate?: string, endDate?: string): boolean {
  if (!startDate && !endDate) return true;
  if (!dateStr) return false;
  const d = String(dateStr).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return true;
  if (startDate && d < startDate) return false;
  if (endDate && d > endDate) return false;
  return true;
}

function matchesBranch(recordBranch: string | undefined | null, branchFilter?: string): boolean {
  if (!branchFilter || branchFilter === 'ALL') return true;
  if (!recordBranch) return false;
  return recordBranch.trim().toLowerCase() === branchFilter.trim().toLowerCase();
}

/**
 * STRICT FIFO COSTING ENGINE (Mandatory Financial Rule: Never silently substitute average costing).
 * Consumes purchase lots strictly ordered chronologically (oldest purchasedAt first).
 * If requested consumption exceeds available FIFO lot quantity, returns INCOMPLETE / UNKNOWN for uncovered portion.
 */
export function computeFifoIngredientConsumption(params: {
  ingredientId: string;
  ingredientName: string;
  unit: string;
  requestedQty: number;
  purchaseLots: PosPurchaseLotRecord[];
}): FifoConsumptionResult {
  const { ingredientId, ingredientName, unit, requestedQty, purchaseLots } = params;
  const matchingLots = [...purchaseLots]
    .filter(
      (lot) =>
        lot.ingredientId.trim().toLowerCase() === ingredientId.trim().toLowerCase() ||
        lot.ingredientName.trim().toLowerCase() === ingredientName.trim().toLowerCase()
    )
    .sort((a, b) => String(a.purchasedAt).localeCompare(String(b.purchasedAt)));

  if (matchingLots.length === 0) {
    return {
      ingredientId,
      ingredientName,
      unit,
      requestedQty: round2(requestedQty),
      consumedQty: 0,
      uncoveredQty: round2(requestedQty),
      fifoCost: null,
      latestLotUnitCost: null,
      oldestLotUnitCost: null,
      lotBreakdown: [],
      remainingStockQty: 0,
      remainingStockValue: 0,
      costingMethod: 'FIFO',
      status: 'UNKNOWN',
      note: 'No verified FIFO purchase lots found. Refusing silent average costing.',
    };
  }

  let needed = Math.max(0, requestedQty);
  let consumedQty = 0;
  let totalFifoCost = 0;
  const lotBreakdown: FifoConsumptionResult['lotBreakdown'] = [];
  const mutableRemaining = matchingLots.map((l) => ({
    lot: l,
    avail: Math.max(0, Number(l.remainingQty ?? l.quantityPurchased ?? 0)),
  }));

  for (const entry of mutableRemaining) {
    if (needed <= 0) break;
    if (entry.avail <= 0) continue;
    const take = Math.min(needed, entry.avail);
    const unitCost = Math.max(0, Number(entry.lot.unitCost || 0));
    const cost = take * unitCost;
    entry.avail -= take;
    needed -= take;
    consumedQty += take;
    totalFifoCost += cost;
    lotBreakdown.push({
      lotId: entry.lot.lotId,
      purchasedAt: entry.lot.purchasedAt,
      qtyUsed: round2(take),
      unitCost: round2(unitCost),
      cost: round2(cost),
    });
  }

  const remainingStockQty = round2(mutableRemaining.reduce((acc, e) => acc + e.avail, 0));
  const remainingStockValue = round2(
    mutableRemaining.reduce((acc, e) => acc + e.avail * Math.max(0, Number(e.lot.unitCost || 0)), 0)
  );
  const oldestLotUnitCost = round2(Number(matchingLots[0].unitCost || 0));
  const latestLotUnitCost = round2(Number(matchingLots[matchingLots.length - 1].unitCost || 0));
  const uncoveredQty = round2(Math.max(0, needed));
  const status: DataVerificationStatus = uncoveredQty > 0.0001 ? 'INCOMPLETE' : 'VERIFIED';

  return {
    ingredientId,
    ingredientName,
    unit,
    requestedQty: round2(requestedQty),
    consumedQty: round2(consumedQty),
    uncoveredQty,
    fifoCost: consumedQty > 0 ? round2(totalFifoCost) : uncoveredQty > 0 ? null : 0,
    latestLotUnitCost,
    oldestLotUnitCost,
    lotBreakdown,
    remainingStockQty,
    remainingStockValue,
    costingMethod: 'FIFO',
    status,
    note:
      status === 'VERIFIED'
        ? `FIFO depleted across ${lotBreakdown.length} chronological batch(es).`
        : `FIFO lot coverage incomplete: ${uncoveredQty} ${unit} uncovered by verified purchase batches.`,
  };
}

/**
 * Computes Recipe & Sub-Recipe BOM costing using FIFO ingredient unit costs adjusted for yield and preparation loss.
 */
export function computeRecipeCosting(params: {
  recipe: PosRecipeBomRecord;
  allRecipes: PosRecipeBomRecord[];
  fifoUnitCostByIngredient: Map<string, number>;
  sellingPrice: number | null;
  visitedIds?: Set<string>;
}): RecipeCostingResult {
  const { recipe, allRecipes, fifoUnitCostByIngredient, sellingPrice } = params;
  const visited = new Set(params.visitedIds || []);
  visited.add(recipe.externalRecipeId);

  const missingIngredients: string[] = [];
  let rawCostSum = 0;

  for (const ing of recipe.ingredients || []) {
    const qty = Math.max(0, Number(ing.qtyPerPortion ?? (ing as any).quantityPerPortion ?? 0));
    const prepLossPct = Math.min(80, Math.max(0, Number(ing.prepLossPct || 0)));
    const effectiveFactor = prepLossPct > 0 ? 1 / (1 - prepLossPct / 100) : 1;

    if (ing.subRecipeId && !visited.has(ing.subRecipeId)) {
      const sub = allRecipes.find((r) => r.externalRecipeId === ing.subRecipeId);
      if (!sub) {
        missingIngredients.push(ing.ingredientName || ing.subRecipeId);
        continue;
      }
      const subRes = computeRecipeCosting({
        recipe: sub,
        allRecipes,
        fifoUnitCostByIngredient,
        sellingPrice: null,
        visitedIds: visited,
      });
      if (subRes.fifoCostPerPortion === null) {
        missingIngredients.push(...(subRes.missingIngredients.length > 0 ? subRes.missingIngredients : [sub.itemName]));
      } else {
        const subPortionYield = Math.max(1, Number(sub.portionYieldCount || 1));
        rawCostSum += (subRes.fifoCostPerPortion / subPortionYield) * qty * effectiveFactor;
      }
    } else {
      const ingIdKey = String(ing.ingredientId || '').trim().toLowerCase();
      const ingNameKey = String(ing.ingredientName || '').trim().toLowerCase();
      const unitCost =
        (ingIdKey ? fifoUnitCostByIngredient.get(ingIdKey) : undefined) ??
        (ingNameKey ? fifoUnitCostByIngredient.get(ingNameKey) : undefined);
      if (unitCost === undefined) {
        missingIngredients.push(ing.ingredientName || ing.ingredientId || 'Unknown Ingredient');
      } else {
        rawCostSum += unitCost * qty * effectiveFactor;
      }
    }
  }

  const yieldPct = Math.min(100, Math.max(10, Number(recipe.yieldPct || 100)));
  const costStatus: DataVerificationStatus =
    (recipe.ingredients || []).length === 0
      ? 'UNKNOWN'
      : missingIngredients.length === 0
        ? 'VERIFIED'
        : rawCostSum > 0
          ? 'INCOMPLETE'
          : 'UNKNOWN';

  const fifoCostPerPortion =
    costStatus === 'VERIFIED' ? round2(rawCostSum / (yieldPct / 100)) : null;

  const foodCostPct =
    fifoCostPerPortion !== null && sellingPrice && sellingPrice > 0
      ? round2((fifoCostPerPortion / sellingPrice) * 100)
      : null;

  const contributionMarginPerPortion =
    fifoCostPerPortion !== null && sellingPrice !== null
      ? round2(sellingPrice - fifoCostPerPortion)
      : null;

  const recommendedSellingPriceAt30PctFoodCost =
    fifoCostPerPortion !== null && fifoCostPerPortion > 0
      ? Math.ceil(fifoCostPerPortion / 0.3)
      : null;

  return {
    recipeId: recipe.externalRecipeId,
    itemName: recipe.itemName,
    isSubRecipe: Boolean(recipe.isSubRecipe),
    yieldPct,
    sellingPrice,
    fifoCostPerPortion,
    foodCostPct,
    contributionMarginPerPortion,
    costStatus,
    missingIngredients: Array.from(new Set(missingIngredients)),
    recommendedSellingPriceAt30PctFoodCost,
  };
}

/**
 * Deterministic Menu Engineering 2x2 Matrix (Strict Zero Fabrication).
 * Never invents random units sold and never silently assumes 32% food cost.
 */
export function computeDeterministicMenuEngineering(params: {
  restaurantId: number;
  menuItems: Array<Record<string, any>>;
  productStats: Array<Record<string, any>>;
  recipeCostings?: RecipeCostingResult[];
  recipesBom?: PosRecipeBomRecord[];
  purchaseLots?: PosPurchaseLotRecord[];
  windowDays?: number;
  referenceDate?: Date;
}): DeterministicMenuEngineeringMatrix {
  const ref = params.referenceDate || new Date();
  const windowDays = [30, 60, 90].includes(params.windowDays || 0) ? params.windowDays! : 30;

  let resolvedRecipeCostings = params.recipeCostings || [];
  if (resolvedRecipeCostings.length === 0 && (params.recipesBom?.length || 0) > 0) {
    const fifoUnitCostByIngredient = new Map<string, number>();
    const lotsByIng = new Map<string, PosPurchaseLotRecord[]>();
    for (const lot of params.purchaseLots || []) {
      const k = String(lot.ingredientId || lot.ingredientName || '').trim().toLowerCase();
      if (!k) continue;
      const list = lotsByIng.get(k) || [];
      list.push(lot);
      lotsByIng.set(k, list);
    }
    for (const [k, list] of lotsByIng.entries()) {
      list.sort((a, b) => String(a.purchasedAt).localeCompare(String(b.purchasedAt)));
      const activeLot = list.find((l) => Number(l.remainingQty || 0) > 0) || list[0];
      if (activeLot) {
        fifoUnitCostByIngredient.set(k, Number(activeLot.unitCost || 0));
        const nameKey = String(activeLot.ingredientName || '').trim().toLowerCase();
        if (nameKey) {
          fifoUnitCostByIngredient.set(nameKey, Number(activeLot.unitCost || 0));
        }
      }
    }
    resolvedRecipeCostings = (params.recipesBom || []).map((r) =>
      computeRecipeCosting({
        recipe: r,
        allRecipes: params.recipesBom || [],
        fifoUnitCostByIngredient,
        sellingPrice: null,
      })
    );
  }

  const statsMap = new Map<string, { unitsSold: number; revenue: number }>();
  for (const stat of params.productStats || []) {
    const key = String(stat.itemName || '').trim().toLowerCase();
    if (!key) continue;
    const prev = statsMap.get(key) || { unitsSold: 0, revenue: 0 };
    prev.unitsSold += Number(stat.unitsSold || 0);
    prev.revenue += Number(stat.revenue || 0);
    statsMap.set(key, prev);
  }

  const recipeCostMap = new Map<string, RecipeCostingResult>();
  for (const rc of resolvedRecipeCostings) {
    recipeCostMap.set(rc.itemName.trim().toLowerCase(), rc);
  }

  const intermediate = (params.menuItems || []).map((m, idx) => {
    const itemName = String(m.name || `Menu Item #${idx + 1}`).trim();
    const key = itemName.toLowerCase();
    const stat = statsMap.get(key);
    const salesSource: 'VERIFIED_POS_STATS' | 'UNKNOWN' = stat ? 'VERIFIED_POS_STATS' : 'UNKNOWN';
    const unitsSold = stat ? Math.max(0, Number(stat.unitsSold || 0)) : null;

    const rawPriceStr = String(m.price ?? '').replace(/[^\d.]/g, '');
    const parsedPrice = rawPriceStr ? Number(rawPriceStr) : NaN;
    const menuPrice = Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : null;

    const recipeMatch = recipeCostMap.get(key);
    const explicitCost = Number(m.ingredientCost || 0);

    let ingredientCost: number | null = null;
    let costSource: 'FIFO_RECIPE_BOM' | 'EXPLICIT_ITEM_COST' | 'UNKNOWN' = 'UNKNOWN';
    if (recipeMatch && recipeMatch.fifoCostPerPortion !== null) {
      ingredientCost = recipeMatch.fifoCostPerPortion;
      costSource = 'FIFO_RECIPE_BOM';
    } else if (explicitCost > 0) {
      ingredientCost = round2(explicitCost);
      costSource = 'EXPLICIT_ITEM_COST';
    }

    const contributionMargin =
      menuPrice !== null && ingredientCost !== null ? round2(menuPrice - ingredientCost) : null;
    const totalRevenue =
      stat && stat.revenue > 0
        ? round2(stat.revenue)
        : unitsSold !== null && menuPrice !== null
          ? round2(unitsSold * menuPrice)
          : null;
    const totalContribution =
      unitsSold !== null && contributionMargin !== null
        ? round2(unitsSold * contributionMargin)
        : null;

    const dataStatus: DataVerificationStatus =
      salesSource === 'VERIFIED_POS_STATS' && costSource === 'FIFO_RECIPE_BOM'
        ? 'VERIFIED'
        : salesSource === 'VERIFIED_POS_STATS' && costSource === 'EXPLICIT_ITEM_COST'
          ? 'ESTIMATED'
          : salesSource === 'UNKNOWN' && costSource === 'UNKNOWN'
            ? 'UNKNOWN'
            : 'INCOMPLETE';

    return {
      itemId: m.id || idx + 1,
      itemName,
      tamilName: m.tamilName || '',
      category: String(m.category || 'Uncategorized').trim(),
      menuPrice,
      ingredientCost,
      costSource,
      contributionMargin,
      unitsSold,
      salesSource,
      totalRevenue,
      totalContribution,
      dataStatus,
    };
  });

  const classifiable = intermediate.filter(
    (item) => item.contributionMargin !== null && item.unitsSold !== null
  );

  const avgContributionMargin =
    classifiable.length > 0
      ? round2(
          classifiable.reduce((acc, i) => acc + (i.contributionMargin || 0), 0) /
            classifiable.length
        )
      : null;
  const avgPopularityUnits =
    classifiable.length > 0
      ? Math.round(
          classifiable.reduce((acc, i) => acc + (i.unitsSold || 0), 0) / classifiable.length
        )
      : null;

  let stars = 0;
  let plowhorses = 0;
  let puzzles = 0;
  let dogs = 0;
  let unknown = 0;

  const items: DeterministicMenuEngineeringRow[] = intermediate.map((item) => {
    if (
      item.contributionMargin === null ||
      item.unitsSold === null ||
      avgContributionMargin === null ||
      avgPopularityUnits === null
    ) {
      unknown += 1;
      const missingParts: string[] = [];
      if (item.salesSource === 'UNKNOWN') missingParts.push('POS item sales');
      if (item.costSource === 'UNKNOWN') missingParts.push('FIFO recipe BOM cost');
      return {
        ...item,
        popularityCategory:
          item.unitsSold !== null && avgPopularityUnits !== null
            ? item.unitsSold >= avgPopularityUnits
              ? 'high'
              : 'low'
            : 'unknown',
        profitabilityCategory:
          item.contributionMargin !== null && avgContributionMargin !== null
            ? item.contributionMargin >= avgContributionMargin
              ? 'high'
              : 'low'
            : 'unknown',
        matrixClassification: 'Unknown',
        strategicAdvice: `Data incomplete (${missingParts.join(' & ')} missing). Import verified POS SKU sales and Recipe BOM + FIFO lots before repricing.`,
      };
    }

    const isHighPop = item.unitsSold >= avgPopularityUnits;
    const isHighProfit = item.contributionMargin >= avgContributionMargin;

    let classification: 'Star' | 'Plowhorse' | 'Puzzle' | 'Dog';
    let advice: string;

    if (isHighPop && isHighProfit) {
      classification = 'Star';
      advice = 'High margin & high demand. Feature prominently and keep FIFO recipe consistency locked.';
      stars += 1;
    } else if (isHighPop && !isHighProfit) {
      classification = 'Plowhorse';
      advice = 'High popularity but lower margin. Test portion control, garnish cost trim, or ₹10–₹20 bundle upsell.';
      plowhorses += 1;
    } else if (!isHighPop && isHighProfit) {
      classification = 'Puzzle';
      advice = 'High margin per unit but low volume. Pair with top beverage Stars and train staff to recommend.';
      puzzles += 1;
    } else {
      classification = 'Dog';
      advice = 'Low demand and low contribution margin. Review ingredients or replace with a higher-margin special.';
      dogs += 1;
    }

    return {
      ...item,
      popularityCategory: isHighPop ? 'high' : 'low',
      profitabilityCategory: isHighProfit ? 'high' : 'low',
      matrixClassification: classification,
      strategicAdvice: advice,
    };
  });

  // Detect Combo Opportunities (Star beverage/high-pop paired with Puzzle high-margin dish)
  const highMarginPuzzles = items.filter((i) => i.matrixClassification === 'Puzzle');
  const popularStars = items.filter((i) => i.matrixClassification === 'Star');
  const comboOpportunities: DeterministicMenuEngineeringMatrix['comboOpportunities'] = [];
  if (popularStars.length > 0 && highMarginPuzzles.length > 0) {
    comboOpportunities.push({
      pair: `${popularStars[0].itemName} + ${highMarginPuzzles[0].itemName}`,
      reason: `Pairs highest-demand item (${popularStars[0].unitsSold} sold) with under-ordered high-margin item (₹${highMarginPuzzles[0].contributionMargin} margin).`,
      status: popularStars[0].dataStatus === 'VERIFIED' ? 'VERIFIED' : 'ESTIMATED',
    });
  }

  // Detect Cannibalisation within same category where a lower-margin item outsells a higher-margin sibling > 2x
  const cannibalisationAlerts: string[] = [];
  const byCat = new Map<string, DeterministicMenuEngineeringRow[]>();
  for (const row of items) {
    if (row.unitsSold === null || row.contributionMargin === null) continue;
    const list = byCat.get(row.category) || [];
    list.push(row);
    byCat.set(row.category, list);
  }
  for (const [cat, list] of byCat.entries()) {
    if (list.length < 2) continue;
    const byUnits = [...list].sort((a, b) => (b.unitsSold || 0) - (a.unitsSold || 0));
    const topUnits = byUnits[0];
    const highestMargin = [...list].sort(
      (a, b) => (b.contributionMargin || 0) - (a.contributionMargin || 0)
    )[0];
    if (
      topUnits.itemId !== highestMargin.itemId &&
      (topUnits.unitsSold || 0) >= Math.max(5, (highestMargin.unitsSold || 0) * 2) &&
      (highestMargin.contributionMargin || 0) > (topUnits.contributionMargin || 0)
    ) {
      cannibalisationAlerts.push(
        `In ${cat}, "${topUnits.itemName}" (margin ₹${topUnits.contributionMargin}) outsells higher-margin "${highestMargin.itemName}" (margin ₹${highestMargin.contributionMargin}) by ${topUnits.unitsSold} vs ${highestMargin.unitsSold} units.`
      );
    }
  }

  return {
    restaurantId: params.restaurantId,
    windowDays,
    analysisDate: ref.toISOString().slice(0, 10),
    nextQuarterReviewDate: new Date(ref.getTime() + 90 * 86400000).toISOString().slice(0, 10),
    totalItemsAnalyzed: items.length,
    classifiedItemsCount: classifiable.length,
    unknownItemsCount: unknown,
    avgContributionMargin,
    avgPopularityUnits,
    counts: { stars, plowhorses, puzzles, dogs, unknown },
    comboOpportunities,
    cannibalisationAlerts,
    items,
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Full Step 1-3 Deterministic Intelligence Suite across all 8 LocalBoost domains.
 */
export function runDeterministicIntelligenceSuite(
  input: IntelligenceSuiteInput
): UnifiedIntelligenceSuite {
  const ref = input.referenceDate || new Date();
  const branchFilter = input.branchFilter || input.branch || 'ALL';
  const posInt = (input.integrations || []).find((i) => i.provider === 'pos') || null;
  const resolvedPosConnected =
    typeof input.posConnected === 'boolean' ? input.posConnected : posInt?.status === 'connected';
  const resolvedPosLastSyncAt =
    input.posLastSyncAt !== undefined ? input.posLastSyncAt : (posInt?.lastSyncAt || null);
  const reportingPeriod =
    input.startDate || input.endDate
      ? `${input.startDate || 'Start'} to ${input.endDate || 'Present'}`
      : 'All Imported Periods';

  const locations = input.locations || [];
  const availableBranches = Array.from(
    new Set([
      ...locations.map((l) => String(l.name || '').trim()).filter(Boolean),
      ...(input.salesSummaries || []).map((s) => String(s.branchName || '').trim()).filter(Boolean),
      ...(input.operatingExpenses || []).map((e) => String(e.branchName || '').trim()).filter(Boolean),
    ])
  );

  const salesAll = (input.salesSummaries || []).filter(
    (s) =>
      inDateRange(s.periodDate, input.startDate, input.endDate) &&
      matchesBranch(s.branchName, branchFilter)
  );
  const dailySales = salesAll.filter((s) => s.periodType === 'daily');
  const sales = dailySales.length > 0 ? dailySales : salesAll;

  const productStats = (input.productStats || []).filter((p) =>
    inDateRange(p.periodDate, input.startDate, input.endDate)
  );
  const paymentSummaries = (input.paymentSummaries || []).filter(
    (p) =>
      inDateRange(p.periodDate, input.startDate, input.endDate) &&
      matchesBranch(p.branchName, branchFilter)
  );
  const recipesBom = input.recipesBom || [];
  const purchaseLots = (input.purchaseLots || []).filter(
    (l) =>
      inDateRange(l.purchasedAt, input.startDate, input.endDate) &&
      matchesBranch(l.branchName, branchFilter)
  );
  const allPurchaseLotsForFifo = (input.purchaseLots || []).filter((l) =>
    matchesBranch(l.branchName, branchFilter)
  );
  const stockMovements = (input.stockMovements || []).filter(
    (m) =>
      inDateRange(m.movementDate, input.startDate, input.endDate) &&
      matchesBranch(m.branchName, branchFilter)
  );
  const operatingExpenses = (input.operatingExpenses || []).filter(
    (e) =>
      inDateRange(e.expenseDate, input.startDate, input.endDate) &&
      matchesBranch(e.branchName, branchFilter)
  );

  // Check duplicates across imported records
  const detectDupes = (arr: Array<Record<string, any>>) => {
    const seen = new Set<string>();
    let dupes = 0;
    for (const item of arr) {
      if (!item.dedupeKey) continue;
      const k = String(item.dedupeKey);
      if (seen.has(k)) dupes += 1;
      else seen.add(k);
    }
    return dupes;
  };
  const duplicateRecordsDetected =
    detectDupes(sales) +
    detectDupes(productStats) +
    detectDupes(paymentSummaries) +
    detectDupes(purchaseLots) +
    detectDupes(operatingExpenses);

  // Check POS freshness/staleness (>48h stale threshold)
  let staleHours: number | null = null;
  let isPosStale = false;
  if (resolvedPosLastSyncAt) {
    const parsed = new Date(resolvedPosLastSyncAt).getTime();
    if (!Number.isNaN(parsed)) {
      staleHours = round2(Math.max(0, (ref.getTime() - parsed) / 3600000));
      isPosStale = staleHours > 48;
    }
  } else if (sales.length > 0) {
    const latestDate = [...sales]
      .map((s) => String(s.periodDate || '').slice(0, 10))
      .sort()
      .pop();
    if (latestDate) {
      const parsed = new Date(`${latestDate}T23:59:59Z`).getTime();
      if (!Number.isNaN(parsed)) {
        staleHours = round2(Math.max(0, (ref.getTime() - parsed) / 3600000));
        isPosStale = staleHours > 48;
      }
    }
  } else {
    isPosStale = true;
  }

  // FINANCIAL INTELLIGENCE CALCULATIONS
  const hasSales = sales.length > 0;
  const grossSales = hasSales
    ? round2(sales.reduce((acc, s) => acc + Number(s.grossSales || 0), 0))
    : null;
  const discounts = hasSales
    ? round2(sales.reduce((acc, s) => acc + Number(s.discountAmount ?? s.discounts ?? 0), 0))
    : null;
  const taxAmount = hasSales
    ? round2(sales.reduce((acc, s) => acc + Number(s.taxAmount || 0), 0))
    : null;
  const refundsFromPayments =
    paymentSummaries.length > 0
      ? round2(
          paymentSummaries.reduce(
            (acc, p) =>
              acc +
              Number(p.refundsCash || 0) +
              Number(p.refundsUpi || 0) +
              Number(p.refundsCard || 0),
            0
          )
        )
      : null;
  const refundsFromSales = hasSales
    ? round2(sales.reduce((acc, s) => acc + Number(s.refundAmount ?? s.refunds ?? 0), 0))
    : null;
  const refunds =
    refundsFromPayments !== null
      ? refundsFromPayments
      : refundsFromSales !== null && refundsFromSales > 0
        ? refundsFromSales
        : hasSales
          ? 0
          : null;

  // Net sales reported cleanly (gross - discounts - refunds if netSales matches, or source netSales minus payment refunds if not already deducted)
  const rawNetSales = hasSales
    ? round2(sales.reduce((acc, s) => acc + Number(s.netSales || 0), 0))
    : null;
  const netSales =
    rawNetSales !== null
      ? refundsFromPayments !== null &&
        refundsFromSales === 0 &&
        rawNetSales >= refundsFromPayments
        ? round2(rawNetSales - refundsFromPayments)
        : rawNetSales
      : null;

  const totalOrders = hasSales
    ? Math.round(sales.reduce((acc, s) => acc + Number(s.orderCount || 0), 0))
    : 0;
  const avgOrderValue =
    netSales !== null && totalOrders > 0 ? round2(netSales / totalOrders) : null;

  // CASH & UPI RECONCILIATION
  const hasPayments = paymentSummaries.length > 0;
  const cashExpected = hasPayments
    ? round2(
        paymentSummaries.reduce(
          (acc, p) => acc + Number(p.cashDrawerExpected ?? p.cashCollected ?? 0),
          0
        )
      )
    : null;
  const cashActual =
    hasPayments && paymentSummaries.some((p) => p.cashDrawerActual != null)
      ? round2(
          paymentSummaries.reduce(
            (acc, p) => acc + Number(p.cashDrawerActual ?? p.cashCollected ?? 0),
            0
          )
        )
      : null;
  const cashVariance =
    cashExpected !== null && cashActual !== null ? round2(cashActual - cashExpected) : null;

  const upiExpected = hasPayments
    ? round2(
        paymentSummaries.reduce(
          (acc, p) => acc + Number(p.upiSettlementExpected ?? p.upiCollected ?? 0),
          0
        )
      )
    : null;
  const upiActual =
    hasPayments && paymentSummaries.some((p) => p.upiSettlementActual != null)
      ? round2(
          paymentSummaries.reduce(
            (acc, p) => acc + Number(p.upiSettlementActual ?? p.upiCollected ?? 0),
            0
          )
        )
      : null;
  const upiVariance =
    upiExpected !== null && upiActual !== null ? round2(upiActual - upiExpected) : null;

  const reconciliationStatus: DataVerificationStatus =
    cashVariance !== null && upiVariance !== null
      ? 'VERIFIED'
      : hasPayments
        ? 'INCOMPLETE'
        : 'UNKNOWN';

  // PURCHASES (Tracked separately — NEVER auto-counted as expenses or COGS)
  const fifoPurchasesTotal =
    purchaseLots.length > 0
      ? round2(purchaseLots.reduce((acc, l) => acc + Number(l.totalCost || 0), 0))
      : null;

  // FIFO CONSUMPTION & WASTAGE VALUATION
  const consumptionByIng = new Map<string, { id: string; name: string; unit: string; qty: number }>();
  const wastageMovements = stockMovements.filter((m) => m.movementType === 'wastage');
  const transferMovements = stockMovements.filter((m) => m.movementType === 'transfer');

  for (const m of stockMovements) {
    if (m.movementType === 'consumption' || m.movementType === 'production_batch') {
      const k = m.ingredientId.trim().toLowerCase() || m.ingredientName.trim().toLowerCase();
      const prev = consumptionByIng.get(k) || {
        id: m.ingredientId,
        name: m.ingredientName,
        unit: m.unit,
        qty: 0,
      };
      prev.qty += Math.max(0, Number(m.quantity || 0));
      consumptionByIng.set(k, prev);
    }
  }

  // Also capture FIFO remaining stock & unit cost map from all lots
  const fifoUnitCostByIngredient = new Map<string, number>();
  const lotsByIng = new Map<string, PosPurchaseLotRecord[]>();
  for (const lot of allPurchaseLotsForFifo) {
    const k = lot.ingredientId.trim().toLowerCase();
    const list = lotsByIng.get(k) || [];
    list.push(lot);
    lotsByIng.set(k, list);
  }
  for (const [k, list] of lotsByIng.entries()) {
    list.sort((a, b) => String(a.purchasedAt).localeCompare(String(b.purchasedAt)));
    const activeLot = list.find((l) => Number(l.remainingQty || 0) > 0) || list[0];
    if (activeLot) {
      fifoUnitCostByIngredient.set(k, Number(activeLot.unitCost || 0));
      fifoUnitCostByIngredient.set(activeLot.ingredientName.trim().toLowerCase(), Number(activeLot.unitCost || 0));
    }
  }

  const fifoConsumptions: FifoConsumptionResult[] = [];
  for (const cons of consumptionByIng.values()) {
    fifoConsumptions.push(
      computeFifoIngredientConsumption({
        ingredientId: cons.id,
        ingredientName: cons.name,
        unit: cons.unit,
        requestedQty: cons.qty,
        purchaseLots: allPurchaseLotsForFifo,
      })
    );
  }

  // Add inventory-only purchase lots that didn't have consumption movements yet
  for (const [k, lots] of lotsByIng.entries()) {
    if (!consumptionByIng.has(k)) {
      const first = lots[0];
      fifoConsumptions.push(
        computeFifoIngredientConsumption({
          ingredientId: first.ingredientId,
          ingredientName: first.ingredientName,
          unit: first.unit,
          requestedQty: 0,
          purchaseLots: allPurchaseLotsForFifo,
        })
      );
    }
  }

  const costFluctuationAlerts: UnifiedIntelligenceSuite['foodCostDetail']['costFluctuationAlerts'] = [];
  for (const fc of fifoConsumptions) {
    if (
      fc.oldestLotUnitCost !== null &&
      fc.latestLotUnitCost !== null &&
      fc.oldestLotUnitCost > 0 &&
      fc.latestLotUnitCost !== fc.oldestLotUnitCost
    ) {
      const pct = round2(((fc.latestLotUnitCost - fc.oldestLotUnitCost) / fc.oldestLotUnitCost) * 100);
      if (Math.abs(pct) >= 10) {
        costFluctuationAlerts.push({
          ingredientName: fc.ingredientName,
          oldestUnitCost: fc.oldestLotUnitCost,
          latestUnitCost: fc.latestLotUnitCost,
          changePct: pct,
        });
      }
    }
  }

  // WASTAGE VALUATION (strict FIFO rate)
  let wastageQtyTotal = 0;
  let wastageValuationSum = 0;
  let wastageComplete = wastageMovements.length > 0;
  const wastagePatternsMap = new Map<
    string,
    { reason: string; quantity: number; unit: string; value: number; hasUnknown: boolean }
  >();

  for (const w of wastageMovements) {
    const qty = Math.max(0, Number(w.quantity || 0));
    wastageQtyTotal += qty;
    const rate =
      fifoUnitCostByIngredient.get(w.ingredientId.trim().toLowerCase()) ??
      fifoUnitCostByIngredient.get(w.ingredientName.trim().toLowerCase());
    const val = rate !== undefined ? qty * rate : null;
    if (val === null) wastageComplete = false;
    else wastageValuationSum += val;

    const reason = String(w.reason || 'Prep / Spoilage').trim();
    const cur = wastagePatternsMap.get(reason) || {
      reason,
      quantity: 0,
      unit: w.unit,
      value: 0,
      hasUnknown: false,
    };
    cur.quantity += qty;
    if (val === null) cur.hasUnknown = true;
    else cur.value += val;
    wastagePatternsMap.set(reason, cur);
  }

  const wastageValuation =
    wastageMovements.length === 0
      ? stockMovements.length > 0
        ? 0
        : null
      : wastageComplete
        ? round2(wastageValuationSum)
        : wastageValuationSum > 0
          ? round2(wastageValuationSum)
          : null;
  const wastageStatus: DataVerificationStatus =
    wastageMovements.length === 0
      ? stockMovements.length > 0
        ? 'VERIFIED'
        : 'UNKNOWN'
      : wastageComplete
        ? 'VERIFIED'
        : 'INCOMPLETE';

  // RECIPE COSTING (with Menu Item Price mapping)
  const menuPriceMap = new Map<string, number>();
  for (const m of input.menuItems || []) {
    const p = Number(String(m.price ?? '').replace(/[^\d.]/g, ''));
    if (Number.isFinite(p) && p > 0) {
      menuPriceMap.set(String(m.name || '').trim().toLowerCase(), p);
    }
  }
  const recipeCostings = recipesBom.map((r) =>
    computeRecipeCosting({
      recipe: r,
      allRecipes: recipesBom,
      fifoUnitCostByIngredient,
      sellingPrice: menuPriceMap.get(r.itemName.trim().toLowerCase()) ?? null,
    })
  );

  // ACTUAL VS THEORETICAL COGS (Never infer actual COGS from sales alone!)
  const hasActualConsumption = fifoConsumptions.some((fc) => fc.consumedQty > 0);
  const actualCogsUncovered = fifoConsumptions.some(
    (fc) => fc.consumedQty > 0 && fc.status !== 'VERIFIED'
  );
  const actualCogs = hasActualConsumption
    ? round2(fifoConsumptions.reduce((acc, fc) => acc + Number(fc.fifoCost || 0), 0))
    : null;
  const actualCogsStatus: DataVerificationStatus = !hasActualConsumption
    ? 'UNKNOWN'
    : actualCogsUncovered
      ? 'INCOMPLETE'
      : 'VERIFIED';

  // Theoretical COGS = sum(productStats unitsSold * verified recipe FIFO cost)
  let theoreticalCogsSum = 0;
  let theoreticalCoveredItems = 0;
  let theoreticalTotalItems = productStats.length;
  for (const stat of productStats) {
    const rc = recipeCostings.find(
      (r) => r.itemName.trim().toLowerCase() === String(stat.itemName || '').trim().toLowerCase()
    );
    if (rc && rc.fifoCostPerPortion !== null) {
      theoreticalCogsSum += Number(stat.unitsSold || 0) * rc.fifoCostPerPortion;
      theoreticalCoveredItems += 1;
    }
  }
  const theoreticalCogs =
    theoreticalTotalItems > 0 && theoreticalCoveredItems > 0 ? round2(theoreticalCogsSum) : null;

  const activeCogsForMargin = actualCogs !== null ? actualCogs : theoreticalCogs;
  const foodCostPct =
    activeCogsForMargin !== null && netSales && netSales > 0
      ? round2((activeCogsForMargin / netSales) * 100)
      : null;
  const theoreticalFoodCostPct =
    theoreticalCogs !== null && netSales && netSales > 0
      ? round2((theoreticalCogs / netSales) * 100)
      : null;
  const foodCostStatus: DataVerificationStatus =
    actualCogsStatus === 'VERIFIED' && netSales && netSales > 0
      ? 'VERIFIED'
      : theoreticalCogs !== null && netSales && netSales > 0
        ? theoreticalCoveredItems === theoreticalTotalItems
          ? 'ESTIMATED'
          : 'INCOMPLETE'
        : 'UNKNOWN';

  // OPERATING EXPENSES (Mandatory Rule: No double counting; purchases != operating expenses)
  const hasExpenses = operatingExpenses.length > 0;
  const operatingExpensesTotal = hasExpenses
    ? round2(operatingExpenses.reduce((acc, e) => acc + Math.max(0, Number(e.amount || 0)), 0))
    : null;
  const sumExpCat = (cat: PosOperatingExpenseRecord['category']) =>
    hasExpenses
      ? round2(
          operatingExpenses
            .filter((e) => e.category === cat)
            .reduce((acc, e) => acc + Math.max(0, Number(e.amount || 0)), 0)
        )
      : null;

  const labourCost = sumExpCat('labour');
  const electricityExpense = sumExpCat('electricity');
  const lpgExpense = sumExpCat('lpg_gas');
  const rentExpense = sumExpCat('rent');
  const maintenanceExpense = sumExpCat('maintenance');
  const utilityExpenses =
    electricityExpense !== null && lpgExpense !== null
      ? round2(electricityExpense + lpgExpense)
      : null;

  const expenseCategoriesSet = new Set(operatingExpenses.map((e) => e.category));
  const operatingExpensesStatus: DataVerificationStatus = !hasExpenses
    ? 'UNKNOWN'
    : expenseCategoriesSet.has('labour') && expenseCategoriesSet.has('rent')
      ? 'VERIFIED'
      : 'INCOMPLETE';

  // GROSS CONTRIBUTION & NET OPERATING PROFIT (Mandatory Rule: Never calculate actual profit from incomplete data!)
  const grossContribution =
    netSales !== null && activeCogsForMargin !== null
      ? round2(netSales - activeCogsForMargin)
      : null;
  const grossContributionStatus: DataVerificationStatus =
    actualCogsStatus === 'VERIFIED' && netSales !== null
      ? 'VERIFIED'
      : grossContribution !== null
        ? 'ESTIMATED'
        : 'UNKNOWN';

  const netOperatingProfit =
    netSales !== null &&
    actualCogsStatus === 'VERIFIED' &&
    actualCogs !== null &&
    operatingExpensesStatus === 'VERIFIED' &&
    operatingExpensesTotal !== null
      ? round2(netSales - actualCogs - operatingExpensesTotal)
      : null;
  const netOperatingProfitStatus: DataVerificationStatus =
    netOperatingProfit !== null
      ? 'VERIFIED'
      : netSales !== null || actualCogs !== null || operatingExpensesTotal !== null
        ? 'INCOMPLETE'
        : 'UNKNOWN';

  // BREAK-EVEN ANALYSIS
  const fixedAndOpex = operatingExpensesTotal;
  const contribMarginRatio =
    netSales && netSales > 0 && grossContribution !== null
      ? grossContribution / netSales
      : null;
  const breakEvenRevenue =
    fixedAndOpex !== null && contribMarginRatio !== null && contribMarginRatio > 0
      ? round2(fixedAndOpex / contribMarginRatio)
      : null;
  const breakEvenStatus: DataVerificationStatus =
    breakEvenRevenue !== null && netOperatingProfitStatus === 'VERIFIED'
      ? 'VERIFIED'
      : breakEvenRevenue !== null
        ? 'ESTIMATED'
        : 'UNKNOWN';

  // INVENTORY INTELLIGENCE
  const storeStockUnits = round2(
    stockMovements
      .filter((m) => m.movementType === 'store_balance')
      .reduce((acc, m) => acc + Number(m.quantity || 0), 0)
  );
  const kitchenStockUnits = round2(
    stockMovements
      .filter((m) => m.movementType === 'kitchen_balance')
      .reduce((acc, m) => acc + Number(m.quantity || 0), 0)
  );
  const transferUnits = round2(
    transferMovements.reduce((acc, m) => acc + Number(m.quantity || 0), 0)
  );
  const consumptionUnits = round2(
    fifoConsumptions.reduce((acc, c) => acc + c.consumedQty, 0)
  );

  const stockOutRisks: UnifiedIntelligenceSuite['inventoryDetail']['stockOutRisks'] = [];
  const slowMovingItems: UnifiedIntelligenceSuite['inventoryDetail']['slowMovingItems'] = [];
  const overstockAlerts: UnifiedIntelligenceSuite['inventoryDetail']['overstockAlerts'] = [];
  const expiryRisks: UnifiedIntelligenceSuite['inventoryDetail']['expiryRisks'] = [];

  for (const fc of fifoConsumptions) {
    if (fc.remainingStockQty <= 2 || fc.uncoveredQty > 0) {
      stockOutRisks.push({
        ingredientName: fc.ingredientName,
        remainingQty: fc.remainingStockQty,
        unit: fc.unit,
        reason:
          fc.uncoveredQty > 0
            ? `FIFO shortage of ${fc.uncoveredQty} ${fc.unit}`
            : `Low stock buffer (${fc.remainingStockQty} ${fc.unit} remaining)`,
      });
    } else if (fc.consumedQty === 0 && fc.remainingStockQty > 0) {
      slowMovingItems.push({
        ingredientName: fc.ingredientName,
        remainingQty: fc.remainingStockQty,
        unit: fc.unit,
        daysCovered: null,
      });
    } else if (fc.consumedQty > 0 && fc.remainingStockQty > fc.consumedQty * 4) {
      overstockAlerts.push({
        ingredientName: fc.ingredientName,
        remainingQty: fc.remainingStockQty,
        unit: fc.unit,
        note: `Remaining stock is ${round2(fc.remainingStockQty / fc.consumedQty)}x period consumption`,
      });
    }
  }

  const expiryHorizonIso = new Date(ref.getTime() + 7 * 86400000).toISOString().slice(0, 10);
  for (const lot of allPurchaseLotsForFifo) {
    if (lot.expiryDate && Number(lot.remainingQty || 0) > 0 && lot.expiryDate <= expiryHorizonIso) {
      expiryRisks.push({
        ingredientName: lot.ingredientName,
        lotId: lot.lotId,
        expiryDate: lot.expiryDate,
        remainingQty: lot.remainingQty,
        unit: lot.unit,
      });
    }
  }

  // EXPENSE ANOMALY & RECURRENCE BREAKDOWN
  const dailyExpensesTotal = round2(
    operatingExpenses.filter((e) => e.recurrence === 'daily').reduce((a, e) => a + Number(e.amount || 0), 0)
  );
  const recurringExpensesTotal = round2(
    operatingExpenses.filter((e) => e.recurrence === 'recurring').reduce((a, e) => a + Number(e.amount || 0), 0)
  );
  const monthlyExpensesTotal = round2(
    operatingExpenses.filter((e) => e.recurrence === 'monthly').reduce((a, e) => a + Number(e.amount || 0), 0)
  );

  const expByCategoryMap = new Map<string, number>();
  const expEntriesByCat = new Map<string, PosOperatingExpenseRecord[]>();
  for (const exp of operatingExpenses) {
    expByCategoryMap.set(exp.category, (expByCategoryMap.get(exp.category) || 0) + Number(exp.amount || 0));
    const list = expEntriesByCat.get(exp.category) || [];
    list.push(exp);
    expEntriesByCat.set(exp.category, list);
  }
  const byCategory = Array.from(expByCategoryMap.entries())
    .map(([category, amount]) => ({
      category,
      amount: round2(amount),
      sharePct:
        operatingExpensesTotal && operatingExpensesTotal > 0
          ? round2((amount / operatingExpensesTotal) * 100)
          : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const unusualSpikes: UnifiedIntelligenceSuite['expenseDetail']['unusualSpikes'] = [];
  for (const [category, entries] of expEntriesByCat.entries()) {
    if (entries.length < 3) continue;
    const avg = entries.reduce((a, e) => a + Number(e.amount || 0), 0) / entries.length;
    for (const e of entries) {
      if (avg > 0 && Number(e.amount || 0) >= avg * 2) {
        unusualSpikes.push({
          category,
          expenseDate: e.expenseDate,
          amount: round2(Number(e.amount || 0)),
          baselineAvg: round2(avg),
          ratio: round2(Number(e.amount || 0) / avg),
          description: e.description,
        });
      }
    }
  }

  // BUSINESS PERFORMANCE & BRANCH COMPARISON
  const hourMap = new Map<string, number>();
  for (const s of sales) {
    if (s.hourlyOrders && typeof s.hourlyOrders === 'object') {
      for (const [hr, cnt] of Object.entries(s.hourlyOrders)) {
        hourMap.set(hr, (hourMap.get(hr) || 0) + Number(cnt || 0));
      }
    }
  }
  const hourlyDistribution = Array.from(hourMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([hour, orders]) => ({ hour, orders }));
  const topHourEntry = [...hourlyDistribution].sort((a, b) => b.orders - a.orders)[0];
  const peakHour =
    topHourEntry?.hour ||
    (sales.find((s) => s.peakHour)?.peakHour ? String(sales.find((s) => s.peakHour)!.peakHour) : null);

  const branchBuckets = new Map<string, { netSales: number; orders: number; expenses: number }>();
  for (const s of sales) {
    const bName = String(s.branchName || availableBranches[0] || 'Main Branch').trim();
    const cur = branchBuckets.get(bName) || { netSales: 0, orders: 0, expenses: 0 };
    cur.netSales += Number(s.netSales || 0);
    cur.orders += Number(s.orderCount || 0);
    branchBuckets.set(bName, cur);
  }
  for (const e of operatingExpenses) {
    const bName = String(e.branchName || availableBranches[0] || 'Main Branch').trim();
    const cur = branchBuckets.get(bName) || { netSales: 0, orders: 0, expenses: 0 };
    cur.expenses += Number(e.amount || 0);
    branchBuckets.set(bName, cur);
  }
  const branchComparison = Array.from(branchBuckets.entries()).map(([branch, b]) => ({
    branch,
    netSales: round2(b.netSales),
    orders: Math.round(b.orders),
    aov: b.orders > 0 ? round2(b.netSales / b.orders) : 0,
    expenses: round2(b.expenses),
  }));

  const targetVsActual = (input.growthGoals || []).map((g) => {
    const targetVal = Number(g.targetValue || 0);
    const currentVal = Number(g.currentValue || 0);
    const progressPct = targetVal > 0 ? Math.min(100, Math.round((currentVal / targetVal) * 100)) : 0;
    return {
      goalTitle: String(g.title || ''),
      metricType: String(g.metricType || ''),
      currentValue: currentVal,
      targetValue: targetVal,
      unit: String(g.unit || ''),
      status: String(g.status || 'on_track'),
      progressPct,
    };
  });

  // Sales period-over-period growth
  const sortedSales = [...sales].sort((a, b) =>
    String(a.periodDate || '').localeCompare(String(b.periodDate || ''))
  );
  let salesGrowthPct: number | null = null;
  if (sortedSales.length >= 2) {
    const mid = Math.floor(sortedSales.length / 2);
    const prevHalf = sortedSales.slice(0, mid).reduce((a, s) => a + Number(s.netSales || 0), 0);
    const currHalf = sortedSales.slice(mid).reduce((a, s) => a + Number(s.netSales || 0), 0);
    if (prevHalf > 0) {
      salesGrowthPct = round2(((currHalf - prevHalf) / prevHalf) * 100);
    }
  }

  // MENU ENGINEERING MATRIX (Deterministic FIFO)
  const menuEngineering = computeDeterministicMenuEngineering({
    restaurantId: input.restaurantId,
    menuItems: input.menuItems || [],
    productStats,
    recipeCostings,
    windowDays: 30,
    referenceDate: ref,
  });

  // GROWTH & REPUTATION
  const reviews = input.reviews || [];
  const avgRating =
    reviews.length > 0
      ? round2(reviews.reduce((a, r) => a + Number(r.rating || 0), 0) / reviews.length)
      : null;
  const negativeReviewCount = reviews.filter((r) => r.complaintFlag || Number(r.rating) <= 3).length;
  const topicCounts = new Map<string, number>();
  for (const rev of reviews) {
    for (const t of Array.isArray(rev.topics) ? rev.topics : []) {
      const k = String(t).trim();
      if (k) topicCounts.set(k, (topicCounts.get(k) || 0) + 1);
    }
  }
  const reviewTopics = Array.from(topicCounts.entries())
    .map(([topic, count]) => ({ topic, count }))
    .sort((a, b) => b.count - a.count);

  const totalUniqueGuests = sales.reduce((a, s) => a + Number(s.uniqueCustomers || 0), 0);
  const totalRepeatGuests = sales.reduce((a, s) => a + Number(s.repeatCustomers || 0), 0);
  const repeatCustomerPct =
    totalUniqueGuests > 0
      ? round2((totalRepeatGuests / totalUniqueGuests) * 100)
      : input.crmSummary?.repeatCustomerRatePct ?? null;

  const launchActivities = input.launchActivities || [];
  const marketingSpendActual = round2(
    launchActivities.reduce((a, l) => a + Number(l.actualCost || 0), 0)
  );

  // DATA HEALTH VALIDATION (Step 2)
  const domainCoverage: DataHealthReport['domainCoverage'] = {
    salesSummaries: { count: sales.length, status: sales.length > 0 ? 'VERIFIED' : 'UNKNOWN' },
    productMix: { count: productStats.length, status: productStats.length > 0 ? 'VERIFIED' : 'UNKNOWN' },
    paymentReconciliation: { count: paymentSummaries.length, status: reconciliationStatus },
    recipesBom: {
      count: recipesBom.length,
      status:
        recipesBom.length === 0
          ? 'UNKNOWN'
          : recipeCostings.every((r) => r.costStatus === 'VERIFIED')
            ? 'VERIFIED'
            : 'INCOMPLETE',
    },
    fifoPurchaseLots: {
      count: purchaseLots.length,
      status: purchaseLots.length > 0 ? 'VERIFIED' : 'UNKNOWN',
    },
    stockAndWastage: {
      count: stockMovements.length,
      status: stockMovements.length > 0 ? 'VERIFIED' : 'UNKNOWN',
    },
    operatingExpenses: { count: operatingExpenses.length, status: operatingExpensesStatus },
    growthAndReputation: {
      count: reviews.length + (input.competitors || []).length + (input.keywords || []).length,
      status: reviews.length > 0 ? 'VERIFIED' : 'INCOMPLETE',
    },
  };

  const missingSources: string[] = [];
  if (sales.length === 0) missingSources.push('POS Daily Sales Summaries');
  if (productStats.length === 0) missingSources.push('POS Menu-Item Sales Mix');
  if (paymentSummaries.length === 0) missingSources.push('Cash & UPI Closing Reconciliation');
  if (recipesBom.length === 0) missingSources.push('Recipes & BOM');
  if (purchaseLots.length === 0) missingSources.push('FIFO Purchase Lots');
  if (stockMovements.length === 0) missingSources.push('Stock Movements & Wastage Logs');
  if (operatingExpenses.length === 0) missingSources.push('Operating, Labour & LPG Expenses');

  const warnings: string[] = [];
  if (isPosStale) {
    warnings.push(
      staleHours !== null
        ? `POS data is stale (${Math.round(staleHours)}h since last sync/record).`
        : 'No POS sync timestamp recorded yet.'
    );
  }
  if (actualCogsUncovered) {
    warnings.push('Some consumed ingredients lack FIFO lot quantity; partial COGS marked INCOMPLETE.');
  }
  if (duplicateRecordsDetected > 0) {
    warnings.push(`${duplicateRecordsDetected} duplicate hash key(s) detected in raw dataset.`);
  }

  const domainScores: number[] = Object.values(domainCoverage).map((d) =>
    d.status === 'VERIFIED' ? 12.5 : d.status === 'ESTIMATED' ? 8 : d.status === 'INCOMPLETE' ? 5 : 0
  );
  const score = Math.min(100, Math.round(domainScores.reduce((a, b) => a + b, 0)));
  const overallStatus: DataVerificationStatus =
    score >= 85 && !isPosStale
      ? 'VERIFIED'
      : isPosStale && sales.length > 0
        ? 'STALE'
        : score > 0
          ? 'INCOMPLETE'
          : 'UNKNOWN';
  const overallConfidence: ConfidenceLevel =
    overallStatus === 'VERIFIED' ? 'high' : score >= 45 ? 'medium' : 'low';

  const dataHealth: DataHealthReport = {
    overallStatus,
    score,
    confidence: overallConfidence,
    reportingPeriod,
    posConnected: resolvedPosConnected,
    posLastSyncAt: resolvedPosLastSyncAt || null,
    isPosStale,
    staleHours,
    duplicateRecordsDetected,
    domainCoverage,
    missingSources,
    warnings,
  };

  // TOP 8 KPI CARDS
  const kpis: KpiCardSnapshot[] = [
    {
      id: 'net_sales',
      label: 'Net Sales',
      tamilLabel: 'நிகர விற்பனை',
      valueDisplay: netSales !== null ? `₹${Math.round(netSales).toLocaleString('en-IN')}` : 'UNKNOWN',
      numericValue: netSales,
      previousPeriodComparison:
        salesGrowthPct !== null ? `${salesGrowthPct >= 0 ? '+' : ''}${salesGrowthPct}%` : 'No prior period',
      trend: salesGrowthPct === null ? 'unknown' : salesGrowthPct >= 0 ? 'up' : 'down',
      status: netSales !== null ? (isPosStale ? 'STALE' : 'VERIFIED') : 'UNKNOWN',
      confidence: netSales !== null && !isPosStale ? 'high' : 'low',
      dataSource: 'Paanagam POS Sales Summaries (Read-Only)',
      reportingPeriod,
      explanation:
        netSales !== null
          ? `Gross ₹${Math.round(grossSales || 0).toLocaleString('en-IN')} minus discounts ₹${Math.round(discounts || 0).toLocaleString('en-IN')} & refunds ₹${Math.round(refunds || 0).toLocaleString('en-IN')} (tax ₹${Math.round(taxAmount || 0).toLocaleString('en-IN')} separated).`
          : 'Awaiting POS daily sales summaries.',
    },
    {
      id: 'orders',
      label: 'Orders',
      tamilLabel: 'ஆர்டர்கள்',
      valueDisplay: hasSales ? totalOrders.toLocaleString('en-IN') : 'UNKNOWN',
      numericValue: hasSales ? totalOrders : null,
      previousPeriodComparison: hasSales ? `${sales.length} synced period(s)` : 'No POS batches',
      trend: hasSales ? 'flat' : 'unknown',
      status: hasSales ? (isPosStale ? 'STALE' : 'VERIFIED') : 'UNKNOWN',
      confidence: hasSales ? 'high' : 'low',
      dataSource: 'Paanagam POS Order Summaries',
      reportingPeriod,
      explanation: hasSales
        ? `${totalOrders} verified POS orders across ${reportingPeriod}.`
        : 'Connect or import read-only POS sales summaries.',
    },
    {
      id: 'avg_order_value',
      label: 'Average Order Value',
      tamilLabel: 'சராசரி ஆர்டர் மதிப்பு',
      valueDisplay: avgOrderValue !== null ? `₹${Math.round(avgOrderValue).toLocaleString('en-IN')}` : 'UNKNOWN',
      numericValue: avgOrderValue,
      previousPeriodComparison: peakHour ? `Peak ${peakHour}` : 'No hourly data',
      trend: avgOrderValue !== null ? 'flat' : 'unknown',
      status: avgOrderValue !== null ? 'VERIFIED' : 'UNKNOWN',
      confidence: avgOrderValue !== null ? 'high' : 'low',
      dataSource: 'Paanagam POS Sales / Order Summaries',
      reportingPeriod,
      explanation:
        avgOrderValue !== null
          ? `Net sales divided by ${totalOrders} verified orders.`
          : 'Requires both net sales and order counts.',
    },
    {
      id: 'food_cost_pct',
      label: 'Food Cost %',
      tamilLabel: 'உணவு செலவு %',
      valueDisplay: foodCostPct !== null ? `${foodCostPct}% (${foodCostStatus})` : 'UNKNOWN',
      numericValue: foodCostPct,
      previousPeriodComparison:
        theoreticalFoodCostPct !== null ? `Theoretical ${theoreticalFoodCostPct}%` : 'No BOM/FIFO baseline',
      trend: foodCostPct === null ? 'unknown' : foodCostPct > 35 ? 'up' : 'down',
      status: foodCostStatus,
      confidence: foodCostStatus === 'VERIFIED' ? 'high' : foodCostPct !== null ? 'medium' : 'low',
      dataSource: 'FIFO Purchase Lots & Recipe BOM',
      reportingPeriod,
      explanation:
        foodCostPct !== null
          ? `Calculated strictly using chronological FIFO batches (${actualCogs !== null ? 'Actual FIFO consumption' : 'Theoretical BOM'}).`
          : 'Cannot compute Food Cost % without FIFO purchase lots and recipe/consumption data.',
    },
    {
      id: 'gross_contribution',
      label: 'Gross Contribution',
      tamilLabel: 'மொத்த பங்களிப்பு',
      valueDisplay:
        grossContribution !== null
          ? `₹${Math.round(grossContribution).toLocaleString('en-IN')}${grossContributionStatus !== 'VERIFIED' ? ` (${grossContributionStatus})` : ''}`
          : 'UNKNOWN',
      numericValue: grossContribution,
      previousPeriodComparison:
        activeCogsForMargin !== null
          ? `COGS ₹${Math.round(activeCogsForMargin).toLocaleString('en-IN')}`
          : 'COGS missing',
      trend: grossContribution === null ? 'unknown' : grossContribution > 0 ? 'up' : 'down',
      status: grossContributionStatus,
      confidence: grossContributionStatus === 'VERIFIED' ? 'high' : grossContribution !== null ? 'medium' : 'low',
      dataSource: 'POS Net Sales + FIFO COGS',
      reportingPeriod,
      explanation:
        grossContribution !== null
          ? 'Net revenue minus verified FIFO COGS (never inferred from sales alone).'
          : 'Missing verified FIFO COGS; will not fabricate gross margin.',
    },
    {
      id: 'operating_expenses',
      label: 'Operating Expenses',
      tamilLabel: 'செயல்பாட்டு செலவுகள்',
      valueDisplay:
        operatingExpensesTotal !== null
          ? `₹${Math.round(operatingExpensesTotal).toLocaleString('en-IN')}${operatingExpensesStatus !== 'VERIFIED' ? ` (${operatingExpensesStatus})` : ''}`
          : 'UNKNOWN',
      numericValue: operatingExpensesTotal,
      previousPeriodComparison:
        labourCost !== null ? `Labour ₹${Math.round(labourCost).toLocaleString('en-IN')}` : 'No expense ledger',
      trend: operatingExpensesTotal !== null ? 'flat' : 'unknown',
      status: operatingExpensesStatus,
      confidence: operatingExpensesStatus === 'VERIFIED' ? 'high' : operatingExpensesTotal !== null ? 'medium' : 'low',
      dataSource: 'Operating Expenses, Labour & Utility Feeds',
      reportingPeriod,
      explanation:
        operatingExpensesTotal !== null
          ? 'Accrued operating expenses (purchases & transfers strictly excluded from double counting).'
          : 'No operating expense records imported for this period.',
    },
    {
      id: 'net_operating_profit',
      label: 'Net Operating Profit',
      tamilLabel: 'நிகர செயல்பாட்டு லாபம்',
      valueDisplay:
        netOperatingProfit !== null
          ? `₹${Math.round(netOperatingProfit).toLocaleString('en-IN')}`
          : netOperatingProfitStatus,
      numericValue: netOperatingProfit,
      previousPeriodComparison:
        netOperatingProfit !== null
          ? `Break-even ₹${Math.round(breakEvenRevenue || 0).toLocaleString('en-IN')}`
          : 'Incomplete COGS or OpEx',
      trend: netOperatingProfit === null ? 'unknown' : netOperatingProfit >= 0 ? 'up' : 'down',
      status: netOperatingProfitStatus,
      confidence: netOperatingProfit !== null ? 'high' : 'low',
      dataSource: 'Verified Net Revenue − FIFO COGS − Verified OpEx',
      reportingPeriod,
      explanation:
        netOperatingProfit !== null
          ? 'All profit components verified (Sales, FIFO COGS, and Operating Expenses).'
          : 'Mandatory Integrity Rule: Net Operating Profit is withheld as INCOMPLETE/UNKNOWN until verified FIFO COGS and full Operating Expenses are present.',
    },
    {
      id: 'data_health',
      label: 'Data Health',
      tamilLabel: 'தரவு நம்பகத்தன்மை',
      valueDisplay: `${score}/100 (${overallStatus})`,
      numericValue: score,
      previousPeriodComparison: `${missingSources.length} missing feed(s)`,
      trend: score >= 80 ? 'up' : 'down',
      status: overallStatus,
      confidence: overallConfidence,
      dataSource: 'LocalBoost Step-2 Validator',
      reportingPeriod,
      explanation:
        missingSources.length === 0
          ? 'All 8 operational & POS intelligence domains verified.'
          : `Missing: ${missingSources.slice(0, 3).join(', ')}${missingSources.length > 3 ? ` (+${missingSources.length - 3} more)` : ''}.`,
    },
  ];

  // 8 ANALYSIS SECTIONS
  const sections: AnalysisSectionSnapshot[] = [
    {
      id: 'business_performance',
      title: '1. Business Performance',
      tamilTitle: 'வணிக செயல்திறன்',
      currentValue: netSales !== null ? `₹${Math.round(netSales).toLocaleString('en-IN')} (${totalOrders} orders)` : 'UNKNOWN',
      previousPeriodComparison: salesGrowthPct !== null ? `${salesGrowthPct >= 0 ? '+' : ''}${salesGrowthPct}% period-over-period` : 'Baseline pending',
      trend: salesGrowthPct === null ? 'unknown' : salesGrowthPct >= 0 ? 'up' : 'down',
      dataSource: 'Paanagam POS Sales & Order Summaries',
      reportingPeriod,
      confidence: hasSales ? 'high' : 'low',
      status: hasSales ? (isPosStale ? 'STALE' : 'VERIFIED') : 'UNKNOWN',
      explanation: hasSales
        ? `AOV ₹${Math.round(avgOrderValue || 0)} · Peak demand window: ${peakHour || 'UNKNOWN'}.`
        : 'No POS daily sales records available in this window.',
      recommendedAction: hasSales
        ? `Align staffing and combo upsells around ${peakHour || 'peak evening service'}.`
        : 'Connect or import Paanagam POS sales summaries.',
      details: { totalOrders, avgOrderValue, peakHour, branchComparison },
    },
    {
      id: 'financial_health',
      title: '2. Financial Health',
      tamilTitle: 'நிதி ஆரோக்கியம்',
      currentValue:
        netOperatingProfit !== null
          ? `Net Profit ₹${Math.round(netOperatingProfit).toLocaleString('en-IN')}`
          : grossContribution !== null
            ? `Gross Contribution ₹${Math.round(grossContribution).toLocaleString('en-IN')} (${grossContributionStatus})`
            : netOperatingProfitStatus,
      previousPeriodComparison:
        cashVariance !== null || upiVariance !== null
          ? `Cash Var ₹${cashVariance ?? 0} · UPI Var ₹${upiVariance ?? 0}`
          : 'Cash/UPI closing not imported',
      trend: netOperatingProfit === null ? 'unknown' : netOperatingProfit >= 0 ? 'up' : 'down',
      dataSource: 'POS Sales, Payment Closing, FIFO COGS & Operating Expenses',
      reportingPeriod,
      confidence: netOperatingProfit !== null ? 'high' : grossContribution !== null ? 'medium' : 'low',
      status: netOperatingProfitStatus,
      explanation:
        netOperatingProfit !== null
          ? 'Full P&L verified with tax separated and zero double counting.'
          : 'Net Operating Profit marked INCOMPLETE/UNKNOWN because either verified FIFO COGS or full Operating Expenses are missing.',
      recommendedAction:
        cashVariance !== null && Math.abs(cashVariance) > 100
          ? `Investigate ₹${cashVariance} cash drawer variance immediately.`
          : 'Maintain daily cash/UPI drawer closing and expense batch uploads.',
      details: { breakEvenRevenue, cashVariance, upiVariance, refunds },
    },
    {
      id: 'menu_performance',
      title: '3. Menu Performance',
      tamilTitle: 'மெனு செயல்திறன்',
      currentValue: `${menuEngineering.classifiedItemsCount}/${menuEngineering.totalItemsAnalyzed} Classified (${menuEngineering.counts.stars} Stars)`,
      previousPeriodComparison: `${menuEngineering.counts.unknown} items awaiting BOM/POS stats`,
      trend: menuEngineering.counts.stars > 0 ? 'up' : 'unknown',
      dataSource: 'Menu Catalog + POS Item Sales + Recipe BOM FIFO Costs',
      reportingPeriod,
      confidence: menuEngineering.unknownItemsCount === 0 && menuEngineering.totalItemsAnalyzed > 0 ? 'high' : 'medium',
      status: menuEngineering.unknownItemsCount === 0 && menuEngineering.totalItemsAnalyzed > 0 ? 'VERIFIED' : 'INCOMPLETE',
      explanation: `${menuEngineering.counts.stars} Stars, ${menuEngineering.counts.puzzles} Puzzles, ${menuEngineering.counts.plowhorses} Plowhorses, ${menuEngineering.counts.dogs} Dogs, ${menuEngineering.counts.unknown} Unknown.`,
      recommendedAction:
        menuEngineering.comboOpportunities[0]?.reason ||
        'Link Recipes/BOM and POS SKU sales to classify all menu items accurately.',
      details: { counts: menuEngineering.counts, comboOpportunities: menuEngineering.comboOpportunities },
    },
    {
      id: 'food_cost',
      title: '4. Food Cost',
      tamilTitle: 'உணவு செலவு பகுப்பாய்வு',
      currentValue: foodCostPct !== null ? `${foodCostPct}% (${foodCostStatus})` : 'UNKNOWN',
      previousPeriodComparison: wastageValuation !== null ? `Wastage ₹${wastageValuation}` : 'Wastage valuation pending',
      trend: costFluctuationAlerts.length > 0 ? 'up' : 'flat',
      dataSource: 'FIFO Purchase Lots + Recipes/BOM + Wastage Logs',
      reportingPeriod,
      confidence: foodCostStatus === 'VERIFIED' ? 'high' : 'low',
      status: foodCostStatus,
      explanation:
        costFluctuationAlerts.length > 0
          ? `${costFluctuationAlerts.length} ingredient(s) surged >=10% across FIFO purchase batches.`
          : 'All FIFO batch unit costs and recipe yields tracked without silent averaging.',
      recommendedAction:
        costFluctuationAlerts[0]
          ? `Review supplier pricing for ${costFluctuationAlerts[0].ingredientName} (+${costFluctuationAlerts[0].changePct}%).`
          : 'Log FIFO purchase lots and prep wastage daily to maintain verified Food Cost %.',
      details: { fifoPurchasesTotal, wastageValuation, costFluctuationAlerts },
    },
    {
      id: 'inventory_health',
      title: '5. Inventory Health',
      tamilTitle: 'சரக்கு நிலை',
      currentValue:
        stockMovements.length > 0 || purchaseLots.length > 0
          ? `${purchaseLots.length} FIFO Lots · ${stockOutRisks.length} Stock-out Risk(s)`
          : 'UNKNOWN',
      previousPeriodComparison: `${transferMovements.length} transfers (excluded from purchases)`,
      trend: stockOutRisks.length > 0 ? 'down' : 'flat',
      dataSource: 'Store/Kitchen Stock Movements, Transfers & FIFO Lots',
      reportingPeriod,
      confidence: stockMovements.length > 0 ? 'high' : 'low',
      status: stockMovements.length > 0 ? 'VERIFIED' : 'UNKNOWN',
      explanation: `Store units: ${storeStockUnits} · Kitchen units: ${kitchenStockUnits} · Expiry risks: ${expiryRisks.length}.`,
      recommendedAction:
        stockOutRisks[0]
          ? `Reorder ${stockOutRisks[0].ingredientName} (${stockOutRisks[0].reason}).`
          : 'Keep store-to-kitchen transfers separated from vendor purchase entries.',
      details: { stockOutRisks, slowMovingItems, overstockAlerts, expiryRisks },
    },
    {
      id: 'expense_analysis',
      title: '6. Expense Analysis',
      tamilTitle: 'செலவின பகுப்பாய்வு',
      currentValue:
        operatingExpensesTotal !== null
          ? `₹${Math.round(operatingExpensesTotal).toLocaleString('en-IN')}`
          : 'UNKNOWN',
      previousPeriodComparison: `${unusualSpikes.length} unusual expense spike(s)`,
      trend: unusualSpikes.length > 0 ? 'up' : 'flat',
      dataSource: 'Operating Expenses, Labour, Electricity, LPG & Rent Ledgers',
      reportingPeriod,
      confidence: operatingExpensesStatus === 'VERIFIED' ? 'high' : 'low',
      status: operatingExpensesStatus,
      explanation:
        byCategory.length > 0
          ? `Top cost driver: ${byCategory[0].category} (₹${Math.round(byCategory[0].amount).toLocaleString('en-IN')}, ${byCategory[0].sharePct}%).`
          : 'No operating expense records imported yet.',
      recommendedAction:
        unusualSpikes[0]
          ? `Audit ${unusualSpikes[0].category} spike on ${unusualSpikes[0].expenseDate} (${unusualSpikes[0].ratio}x baseline).`
          : 'Record recurring rent, labour, electricity, and LPG costs monthly.',
      details: { byCategory, unusualSpikes },
    },
    {
      id: 'growth_opportunities',
      title: '7. Growth Opportunities',
      tamilTitle: 'வளர்ச்சி வாய்ப்புகள்',
      currentValue: avgRating !== null ? `${avgRating}★ (${reviews.length} reviews)` : 'Awaiting verified reviews',
      previousPeriodComparison:
        repeatCustomerPct !== null ? `${repeatCustomerPct}% Repeat Guests` : 'Retention cohort pending',
      trend: negativeReviewCount > 0 ? 'down' : 'up',
      dataSource: 'Google Business Profile, Reviews, Local SEO Keywords & Competitors',
      reportingPeriod,
      confidence: reviews.length > 0 ? 'medium' : 'low',
      status: input.googleProfile?.isVerifiedSource ? 'VERIFIED' : 'INCOMPLETE',
      explanation: `${negativeReviewCount} negative/flagged review(s), ${input.keywords?.length || 0} tracked local keywords, ${input.competitors?.length || 0} competitor benchmarks${input.crmSummary ? `, ${input.crmSummary.totalCustomers} CRM guests (${input.crmSummary.optedInReach} opted-in)` : ''}.`,
      recommendedAction:
        negativeReviewCount > 0
          ? 'Draft & approve empathetic owner replies to flagged reviews before publishing.'
          : input.crmSummary && input.crmSummary.openFeedbacksCount > 0
            ? `Resolve ${input.crmSummary.openFeedbacksCount} open private guest feedback item(s) in Restaurant CRM.`
            : 'Publish Tamil + English Google Business highlights around signature items.',
      details: { negativeReviewCount, repeatCustomerPct, reviewTopics, crmSummary: input.crmSummary || null },
    },
    {
      id: 'ai_consultant',
      title: '8. AI Consultant Report',
      tamilTitle: 'AI ஆலோசனை அறிக்கை',
      currentValue: `${missingSources.length === 0 ? 'Ready (Full Data)' : `Data-Gated (${score}/100)`}`,
      previousPeriodComparison: '10 Specialized Agents Coordinated',
      trend: 'flat',
      dataSource: 'Hybrid Multi-Agent Central Intelligence Engine',
      reportingPeriod,
      confidence: overallConfidence,
      status: overallStatus,
      explanation:
        'Coordinates Financial, Food Cost, Menu, Inventory, Purchase, Expense, Forecast, Marketing, Retention, and Consultant agents.',
      recommendedAction: 'Run 10-Agent AI Analysis below to generate your structured Today / This Week / This Month Action Plan.',
      details: { score, missingSources },
    },
  ];

  return {
    restaurantId: input.restaurantId,
    restaurantName: input.restaurantName,
    reportingPeriod,
    branchFilter,
    availableBranches,
    generatedAt: new Date().toISOString(),
    dataHealth,
    kpis,
    sections,
    menuEngineering,
    financialSummary: {
      grossSales,
      discounts,
      refunds,
      netSales,
      taxAmount,
      taxMethodology: 'Source-reported tax excluded from Net Revenue per POS billing methodology',
      fifoPurchasesTotal,
      purchasesNote: 'Vendor FIFO purchase lots are tracked separately from COGS and Operating Expenses.',
      theoreticalCogs,
      actualCogs,
      actualCogsStatus,
      foodCostPct,
      theoreticalFoodCostPct,
      foodCostStatus,
      grossContribution,
      grossContributionStatus,
      operatingExpensesTotal,
      operatingExpensesStatus,
      labourCost,
      utilityExpenses,
      rentExpense,
      lpgExpense,
      electricityExpense,
      maintenanceExpense,
      netOperatingProfit,
      netOperatingProfitStatus,
      breakEvenRevenue,
      breakEvenStatus,
      cashExpected,
      cashActual,
      cashVariance,
      upiExpected,
      upiActual,
      upiVariance,
      reconciliationStatus,
    },
    foodCostDetail: {
      fifoConsumptions,
      recipeCostings,
      wastageQtyTotal: round2(wastageQtyTotal),
      wastageValuation,
      wastageStatus,
      costFluctuationAlerts,
    },
    inventoryDetail: {
      storeStockUnits,
      kitchenStockUnits,
      transferUnitsNotCountedAsPurchases: transferUnits,
      consumptionUnits,
      purchaseLotCount: allPurchaseLotsForFifo.length,
      stockOutRisks,
      slowMovingItems,
      overstockAlerts,
      expiryRisks,
      wastagePatterns: Array.from(wastagePatternsMap.values()).map((w) => ({
        reason: w.reason,
        quantity: round2(w.quantity),
        unit: w.unit,
        estimatedValue: w.hasUnknown && w.value === 0 ? null : round2(w.value),
      })),
    },
    expenseDetail: {
      dailyExpensesTotal,
      recurringExpensesTotal,
      monthlyExpensesTotal,
      byCategory,
      unusualSpikes,
    },
    businessDetail: {
      totalOrders,
      avgOrderValue,
      salesGrowthPct,
      peakHour,
      hourlyDistribution,
      branchComparison,
      targetVsActual,
    },
    growthDetail: {
      gbpCompletenessScore:
        typeof input.googleProfile?.completenessScore === 'number'
          ? input.googleProfile.completenessScore
          : null,
      gbpVerified: Boolean(input.googleProfile?.isVerifiedSource),
      reviewsCount: reviews.length,
      avgRating,
      negativeReviewCount,
      reviewTopics,
      competitorsCount: (input.competitors || []).length,
      keywordsCount: (input.keywords || []).length,
      repeatCustomerPct,
      marketingActivitiesCount: launchActivities.length,
      marketingSpendActual,
      marketingRoiStatus: hasSales && launchActivities.length > 0 ? 'ESTIMATED' : 'UNKNOWN',
    },
    kpiCards: kpis,
    business: {
      netSales: netSales ?? 0,
      totalOrders,
      avgOrderValue,
      branchComparison: branchComparison.map((b) => ({
        branchName: b.branch,
        status: b.orders > 0 ? 'VERIFIED' : 'UNKNOWN',
        netSales: b.orders > 0 ? b.netSales : null,
        orders: b.orders > 0 ? b.orders : null,
        aov: b.aov,
        expenses: b.expenses,
      })),
      targetVsActual: targetVsActual.map((t) => ({
        goalTitle: t.goalTitle,
        status: t.status,
        actual: t.currentValue,
        target: t.targetValue,
        unit: t.unit,
        attainmentPct: t.progressPct,
      })),
    },
    financial: {
      grossSales: grossSales ?? 0,
      discountAmount: discounts ?? 0,
      refundAmount: refunds ?? 0,
      netSales: netSales ?? 0,
      netSalesAfterRefunds: netSales ?? 0,
      taxAmount: taxAmount ?? 0,
      actualCogs,
      theoreticalCogs,
      foodCostPct,
      cogsStatus: actualCogsStatus,
      grossContribution,
      operatingExpenses: operatingExpensesTotal ?? 0,
      opExStatus: operatingExpensesStatus,
      netOperatingProfit,
      netProfitStatus: netOperatingProfitStatus,
      breakEvenRevenue,
      purchasesTotal: fifoPurchasesTotal ?? 0,
      cashCollected: round2(paymentSummaries.reduce((a, p) => a + Number(p.cashCollected || 0), 0)),
      upiCollected: round2(paymentSummaries.reduce((a, p) => a + Number(p.upiCollected || 0), 0)),
      cardCollected: round2(paymentSummaries.reduce((a, p) => a + Number(p.cardCollected || 0), 0)),
      cashVariance,
      upiVariance,
      reconciliationStatus,
    },
    menu: {
      matrix: menuEngineering,
      combos: menuEngineering.comboOpportunities.map((c) => ({
        pair: c.pair.split(' + '),
        rationale: c.reason,
      })),
      cannibalisationAlerts: menuEngineering.cannibalisationAlerts,
      salesMixByCategory: (() => {
        const catMap = new Map<string, { units: number; revenue: number }>();
        let totalRev = 0;
        for (const p of productStats) {
          const cat = String(p.category || 'Uncategorized').trim();
          const cur = catMap.get(cat) || { units: 0, revenue: 0 };
          cur.units += Number(p.unitsSold || 0);
          cur.revenue += Number(p.revenue || 0);
          totalRev += Number(p.revenue || 0);
          catMap.set(cat, cur);
        }
        return Array.from(catMap.entries())
          .map(([category, v]) => ({
            category,
            units: Math.round(v.units),
            revenue: round2(v.revenue),
            sharePct: totalRev > 0 ? round2((v.revenue / totalRev) * 100) : 0,
          }))
          .sort((a, b) => b.revenue - a.revenue);
      })(),
    },
    foodCost: {
      actualFoodCostPct: actualCogs !== null ? foodCostPct : null,
      theoreticalFoodCostPct,
      variancePct:
        actualCogs !== null && foodCostPct !== null && theoreticalFoodCostPct !== null
          ? round2(foodCostPct - theoreticalFoodCostPct)
          : null,
      wastageValuation,
      wastageStatus,
      recipeCostings,
      costFluctuationAlerts: costFluctuationAlerts.map((a) => ({
        ...a,
        pctChange: a.changePct,
      })),
    },
    inventory: {
      stockSummary: (() => {
        const map = new Map<
          string,
          {
            ingredientId: string;
            ingredientName: string;
            unit: string;
            storeStockQty: number;
            kitchenStockQty: number;
            consumedQty: number;
            wastedQty: number;
            purchaseCount: number;
          }
        >();
        const ensure = (id: string, name: string, unit: string) => {
          const k = (id || name).trim().toLowerCase();
          const ex = map.get(k) || {
            ingredientId: id || k,
            ingredientName: name || id,
            unit: unit || 'unit',
            storeStockQty: 0,
            kitchenStockQty: 0,
            consumedQty: 0,
            wastedQty: 0,
            purchaseCount: 0,
          };
          map.set(k, ex);
          return ex;
        };
        for (const lot of allPurchaseLotsForFifo) {
          const item = ensure(lot.ingredientId, lot.ingredientName, lot.unit);
          item.purchaseCount += 1;
        }
        for (const m of stockMovements) {
          const item = ensure(m.ingredientId, m.ingredientName, m.unit);
          const q = Number(m.quantity || 0);
          if (m.movementType === 'store_balance') item.storeStockQty = round2(item.storeStockQty + q);
          if (m.movementType === 'kitchen_balance') item.kitchenStockQty = round2(item.kitchenStockQty + q);
          if (m.movementType === 'consumption' || m.movementType === 'production_batch') {
            item.consumedQty = round2(item.consumedQty + q);
          }
          if (m.movementType === 'wastage') item.wastedQty = round2(item.wastedQty + q);
        }
        return Array.from(map.values());
      })(),
      transferEventsCount: transferMovements.length,
      stockOutRisks,
      expiryRisks,
    },
    expenses: {
      byCategory: byCategory.map((c) => ({ ...c, total: c.amount })),
      byRecurrence: [
        { recurrence: 'daily', total: dailyExpensesTotal },
        { recurrence: 'recurring', total: recurringExpensesTotal },
        { recurrence: 'monthly', total: monthlyExpensesTotal },
        {
          recurrence: 'one_time',
          total: round2(
            operatingExpenses
              .filter((e) => e.recurrence === 'one_time')
              .reduce((a, e) => a + Number(e.amount || 0), 0)
          ),
        },
      ],
      unusualSpikes: unusualSpikes.map((s) => ({ ...s, avgPrior: s.baselineAvg })),
    },
    growth: {
      gbpCompletenessScore:
        typeof input.googleProfile?.completenessScore === 'number'
          ? input.googleProfile.completenessScore
          : null,
      totalReviews: reviews.length,
      avgRating,
      sentimentBreakdown: {
        positive: reviews.filter((r) => Number(r.rating) >= 4).length,
        neutral: reviews.filter((r) => Number(r.rating) === 3).length,
        negative: negativeReviewCount,
      },
      repeatCustomerPct,
      trackedKeywordsCount: (input.keywords || []).length,
      marketingRoiStatus: hasSales && launchActivities.length > 0 ? 'ESTIMATED' : 'UNKNOWN',
      crmCustomersCount: input.crmSummary?.totalCustomers ?? 0,
      consentedReachCount: input.crmSummary?.optedInReach ?? 0,
      openFeedbacksCount: input.crmSummary?.openFeedbacksCount ?? 0,
      reviewResponseRatePct: input.crmSummary?.reviewResponseRatePct ?? null,
    },
  };
}

/**
 * Documented Read-Only API Contracts for Paanagam POS (7 existing + 10 newly designed contracts).
 * LocalBoost NEVER writes to Paanagam's internal database — all contracts are strictly HTTP GET read-only.
 */
export function getPaanagamPosApiContracts() {
  const existingDocumentedResources = [
    { id: 'menu', method: 'GET', path: '/api/v1/catalog', description: 'Menu items, categories, and selling prices' },
    { id: 'daily_sales', method: 'GET', path: '/api/v1/sales/daily', description: 'Daily gross, discounts, tax, and net sales' },
    { id: 'menu_item_sales', method: 'GET', path: '/api/v1/sales/items', description: 'Menu-item units sold and revenue' },
    { id: 'order_summaries', method: 'GET', path: '/api/v1/orders/summary', description: 'Dine-in, takeaway, hourly order velocity' },
    { id: 'payment_summaries', method: 'GET', path: '/api/v1/payments/summary', description: 'Cash, UPI, card collections & refunds' },
    { id: 'inventory_summaries', method: 'GET', path: '/api/v1/inventory/summary', description: 'Current ingredient balances' },
    { id: 'pos_sync_status', method: 'GET', path: '/api/v1/sync/status', description: 'Last sync timestamp and outlet health' },
  ];

  const extendedOperationalContracts = [
    {
      id: 'recipes_bom',
      method: 'GET',
      path: '/api/v1/readonly/recipes-bom',
      requiredFields: ['externalRecipeId', 'itemName', 'isSubRecipe', 'yieldPct', 'ingredients[{ingredientId,ingredientName,qtyPerPortion,unit,prepLossPct}]'],
      purpose: 'Recipe, sub-recipe, and yield/prep loss calculation',
    },
    {
      id: 'production_batches',
      method: 'GET',
      path: '/api/v1/readonly/production-batches',
      requiredFields: ['movementDate', 'ingredientId', 'ingredientName', 'quantity', 'unit'],
      purpose: 'Track kitchen batch consumption linked to FIFO lots',
    },
    {
      id: 'fifo_purchase_lots',
      method: 'GET',
      path: '/api/v1/readonly/purchase-lots',
      requiredFields: ['lotId', 'ingredientId', 'ingredientName', 'purchasedAt', 'quantityPurchased', 'remainingQty', 'unit', 'unitCost', 'totalCost'],
      purpose: 'Chronological FIFO ingredient costing & expiry tracking',
    },
    {
      id: 'stock_movements',
      method: 'GET',
      path: '/api/v1/readonly/stock-movements',
      requiredFields: ['movementDate', 'movementType', 'ingredientId', 'ingredientName', 'quantity', 'unit'],
      purpose: 'Store vs kitchen consumption & inventory velocity',
    },
    {
      id: 'stock_transfers',
      method: 'GET',
      path: '/api/v1/readonly/stock-transfers',
      requiredFields: ['movementDate', 'ingredientId', 'quantity', 'unit', 'fromLocation', 'toLocation'],
      purpose: 'Internal transfers (strictly excluded from purchases/COGS)',
    },
    {
      id: 'wastage',
      method: 'GET',
      path: '/api/v1/readonly/wastage',
      requiredFields: ['movementDate', 'ingredientId', 'ingredientName', 'quantity', 'unit', 'reason'],
      purpose: 'Separate wastage valuation using FIFO batch rates',
    },
    {
      id: 'operating_expenses',
      method: 'GET',
      path: '/api/v1/readonly/expenses',
      requiredFields: ['expenseDate', 'category', 'recurrence', 'amount', 'description'],
      purpose: 'Rent, maintenance & overhead expenses without double counting',
    },
    {
      id: 'labour_cost_aggregates',
      method: 'GET',
      path: '/api/v1/readonly/labour-costs',
      requiredFields: ['expenseDate', 'amount', 'recurrence'],
      purpose: 'Aggregated payroll without exposing employee PINs or PII',
    },
    {
      id: 'lpg_consumption',
      method: 'GET',
      path: '/api/v1/readonly/lpg-consumption',
      requiredFields: ['expenseDate', 'amount', 'description'],
      purpose: 'Kitchen LPG/gas utility expense & anomaly monitoring',
    },
    {
      id: 'cash_closing',
      method: 'GET',
      path: '/api/v1/readonly/cash-closing',
      requiredFields: ['periodDate', 'cashCollected', 'upiCollected', 'refundsCash', 'refundsUpi', 'cashDrawerExpected', 'cashDrawerActual', 'upiSettlementExpected', 'upiSettlementActual'],
      purpose: 'Daily cash drawer and UPI settlement variance reconciliation',
    },
  ];

  return {
    systemOfRecord: 'Paanagam POS',
    accessMode: 'STRICT_READ_ONLY_HTTP_GET',
    securityPolicy: [
      'Strictly HTTP GET read-only against Paanagam POS endpoints (POST/PUT/PATCH/DELETE blocked).',
      'Zero direct access to Paanagam internal POS database; zero employee PINs or customer card tokens stored.',
      'SHA-256 payload deduplication prevents double counting purchases, expenses, and closings.',
    ],
    existingDocumentedResources,
    extendedOperationalContracts,
    documentedExistingResources: existingDocumentedResources.map((r) => ({
      resource: r.id,
      method: r.method,
      path: r.path,
      status: 'DOCUMENTED_ACTIVE',
      purpose: r.description,
    })),
    additionalOperationalContracts: extendedOperationalContracts.map((c) => ({
      resource: c.id,
      method: c.method,
      path: c.path,
      requiredQueryParams: ['restaurantId', 'startDate', 'endDate', 'branch?'],
      responseSchema: Object.fromEntries(c.requiredFields.map((f) => [f, 'string | number'])),
      accountingRule: c.purpose,
    })),
  };
}
