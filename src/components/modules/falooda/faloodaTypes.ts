export type FaloodaStaffRole = 'admin' | 'manager' | 'cashier' | 'kitchen_staff';
export type FaloodaServiceMode = 'dine_in' | 'takeaway';
export type FaloodaOrderStatus =
  | 'NEW'
  | 'PREPARING'
  | 'READY'
  | 'SERVED'
  | 'CANCELLED'
  | 'REFUNDED';

export interface FaloodaPermissions {
  canApproveCatalog: boolean;
  canEditPricingAndRates: boolean;
  canViewCostingAndProfit: boolean;
  canViewRevenueAndReports: boolean;
  canBillAndUpdateOrders: boolean;
  canManageProductionAndInventory: boolean;
  canVerifySopAndQa: boolean;
  canViewRecipesAndSop: boolean;
  canSubmitHygieneAndQaPhoto: boolean;
  canRefundOrCancel: boolean;
}

export interface FaloodaOutlet {
  id: string;
  name: string;
  city: string;
  gstRatePct: number;
  isDefault: boolean;
}

export interface FaloodaRecipeLine {
  ingredientCode: string;
  quantity: number;
  unit: 'g' | 'ml' | 'pcs';
  optional?: boolean;
  optionalNote?: string;
  isTopping?: boolean;
  trialWeightNote?: string;
}

export interface FaloodaProduct {
  sku: string;
  childSopCode: string;
  name: string;
  tamilName: string;
  category: string;
  tamilCategory: string;
  sellingPrice: number;
  imagePath: string;
  referencePosterPath: string;
  servingSizeLabel: string;
  prepTimeMinutesMin: number;
  prepTimeMinutesMax: number;
  sopSummaryEn: string;
  sopStepsEn: string[];
  garnishingEn: string;
  garnishingTa: string;
  allergens: string[];
  foodSafetyWarnings: string[];
  milkMl: number;
  usesCommonBase: boolean;
  requiresKitchenTrial: boolean;
  recipeLines: FaloodaRecipeLine[];
  approvalStatus: 'draft' | 'approved';
  approvedBy: string | null;
  approvedAt: string | null;
  recipeVersion: number;
  outletPriceOverrides: Record<string, number>;
  updatedAt: string;
}

export interface FaloodaIngredient {
  code: string;
  name: string;
  tamilName: string;
  kind: 'raw' | 'semi_finished' | 'packaging';
  baseUnit: 'g' | 'ml' | 'pcs';
  displayUnit: 'g' | 'kg' | 'ml' | 'l' | 'pcs' | 'strands';
  minStockQty: number;
  defaultShelfLifeHours: number;
  storageTempRule: string;
  allergens: string[];
  purchaseRatePerBaseUnit: number | null;
  supplierName: string;
  availableQty: number;
  rawInputIngredients?: Array<{
    ingredientCode: string;
    suggestedRawQtyPerServing: number;
    unit: 'g' | 'ml' | 'pcs';
  }>;
}

export interface FaloodaAddon {
  code: string;
  name: string;
  tamilName: string;
  priceDelta: number;
  ingredientCode: string | null;
  quantity: number;
  unit: 'g' | 'ml' | 'pcs';
  suppressesOptionalSugar?: boolean;
}

export interface FaloodaCostingRow {
  sku: string;
  name: string;
  tamilName: string;
  approvalStatus: 'draft' | 'approved';
  sellingPriceGross: number;
  netSellingPriceExclTax: number | null;
  ingredientCostPerServing: number | null;
  toppingCostPerServing: number | null;
  packagingCostPerServing: number | null;
  allocatedOverheadPerServing: number | null;
  totalRecipeCost: number | null;
  grossProfit: number | null;
  foodCostPct: number | null;
  contributionMarginPct: number | null;
  suggestedSellingPrice: number | null;
  targetFoodCostPct: number | null;
  missingRateIngredients: string[];
  maxServingsAvailable: number;
  blockingIngredients: string[];
  inStock: boolean;
}

export interface FaloodaStockLot {
  lotId: string;
  outletId: string;
  ingredientCode: string;
  batchCode: string;
  source: 'purchase' | 'production' | 'reconciliation';
  receivedAt: string;
  expiresAt: string;
  initialQty: number;
  remainingQty: number;
  unitCostPerBaseUnit: number | null;
  supplierName: string;
  storageTempC?: number | null;
  staffName?: string;
}

export interface FaloodaProductionBatch {
  batchId: string;
  outletId: string;
  semiFinishedCode: string;
  semiFinishedName: string;
  plannedServings: number;
  rawInputs: Array<{
    ingredientCode: string;
    ingredientName: string;
    qtyUsed: number;
    unit: 'g' | 'ml' | 'pcs';
    fifoCost: number | null;
  }>;
  totalRawInputQty: number;
  actualOutputQty: number;
  outputUnit: 'g' | 'ml' | 'pcs';
  measuredYieldPct: number;
  productionLossQty: number;
  preparedAt: string;
  expiresAt: string;
  staffName: string;
  storageTempC: number;
  totalBatchCost: number | null;
  unitCostPerBaseUnit: number | null;
  notes: string;
}

export interface FaloodaOrder {
  orderId: string;
  kotNumber: string;
  idempotencyKey: string;
  outletId: string;
  serviceMode: FaloodaServiceMode;
  paymentMethod: 'cash' | 'upi' | 'card';
  customerName: string;
  customerPhone: string;
  cashierName: string;
  status: FaloodaOrderStatus;
  items: Array<{
    sku: string;
    name: string;
    tamilName: string;
    quantity: number;
    unitSellingPrice: number;
    addons: Array<{ code: string; name: string; priceDelta: number }>;
    includeOptionalSugar: boolean;
    lineSubtotal: number;
    estimatedRecipeCost: number | null;
    recipeVersion: number;
  }>;
  subtotal: number;
  taxPct: number;
  taxAmount: number;
  grandTotal: number;
  totalRecipeCost: number | null;
  grossProfit: number | null;
  createdAt: string;
  preparingAt: string | null;
  readyAt: string | null;
  servedAt: string | null;
  prepDurationSeconds: number | null;
  cancelledOrRefundedAt: string | null;
  cancellationReason: string | null;
  stockRestoredOnCancel: boolean;
  offlineCreatedAt: string | null;
  deviceId: string | null;
}

export interface FaloodaSopSignoff {
  id: string;
  outletId: string;
  sku: string;
  childSopCode: string;
  staffName: string;
  staffConfirmedAt: string;
  managerName: string | null;
  managerVerifiedAt: string | null;
  prepSecondsMeasured: number | null;
  notes: string;
}

export interface FaloodaHygieneItem {
  code: string;
  shift: 'opening' | 'closing' | 'both';
  titleEn: string;
  titleTa: string;
  targetSpec: string;
  requiresTempReading?: boolean;
  minTempC?: number;
  maxTempC?: number;
}

export interface FaloodaHygieneLog {
  id: string;
  outletId: string;
  dateKey: string;
  shift: 'opening' | 'closing';
  staffName: string;
  submittedAt: string;
  entries: Array<{
    code: string;
    checked: boolean;
    tempReadingC?: number | null;
    compliant: boolean;
    note?: string;
  }>;
  allCompliant: boolean;
}

export interface FaloodaVisualInspection {
  id: string;
  outletId: string;
  sku: string;
  productName: string;
  staffName: string;
  capturedAt: string;
  aiRecommendation: 'PASS' | 'REVIEW' | 'RETAKE';
  glassAppearance: string;
  layering: string;
  flavourColour: string;
  iceCreamPlacement: string;
  garnishing: string;
  visibleDefects: string[];
  summary: string;
  modelUsed: string;
  managerDecision: 'pending' | 'approved' | 'rejected';
  managerName: string | null;
  managerNote: string;
  decidedAt: string | null;
}

export interface FaloodaSubstitution {
  id: string;
  outletId: string;
  sku: string;
  originalIngredientCode: string;
  substituteIngredientCode: string;
  ratio: number;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  requestedBy: string;
  approvedBy: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface FaloodaBootstrapPayload {
  staffRole: FaloodaStaffRole;
  permissions: FaloodaPermissions;
  masterSopCode: string;
  referencePosterPath: string;
  brandLogoPath: string;
  commonTamilSopSteps: string[];
  hygieneChecklistItems: FaloodaHygieneItem[];
  activeOutletId: string;
  outlets: FaloodaOutlet[];
  config: {
    targetFoodCostPct?: number;
    allocatedOverheadPerServing?: number;
    defaultGstPct: number;
    sameDayExpiryHours: number;
    allowValidatedExtendedShelfLife?: boolean;
  };
  products: FaloodaProduct[];
  recipeHistory: Array<{
    id: string;
    sku: string;
    version: number;
    sellingPrice: number;
    changedBy: string;
    changeNote: string;
    createdAt: string;
  }>;
  addons: FaloodaAddon[];
  ingredients: FaloodaIngredient[];
  costings: FaloodaCostingRow[];
  stockLots: FaloodaStockLot[];
  productionBatches: FaloodaProductionBatch[];
  inventoryLedger: Array<{
    ledgerId: string;
    timestamp: string;
    type: string;
    ingredientCode: string;
    qtyDelta: number;
    unit: string;
    unitCost: number | null;
    totalCost: number | null;
    referenceId: string;
    actorName: string;
    note: string;
  }>;
  substitutions: FaloodaSubstitution[];
  sopSignoffs: FaloodaSopSignoff[];
  hygieneLogs: FaloodaHygieneLog[];
  visualInspections: FaloodaVisualInspection[];
  orders: FaloodaOrder[];
  report: any | null;
}

export interface FaloodaBusinessAiAnalysis {
  isAiPrediction: true;
  generatedAt: string;
  modelUsed: string;
  disclaimer: string;
  executiveSummary: string;
  dailySalesForecast: string;
  batchProductionPlan: string[];
  purchasePlanningAlerts: string[];
  expiryRiskAlerts: string[];
  wastageAnalysis: string;
  foodCostAndMarginAlerts: string[];
  bestSellingFlavours: string[];
  seasonalDemandOutlook: string;
  promotionalCombos: Array<{
    title: string;
    detail: string;
    targetSegment: string;
  }>;
}
