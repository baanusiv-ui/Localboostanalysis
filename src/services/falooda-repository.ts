import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  DEFAULT_TARGET_FOOD_COST_PCT,
  FALOODA_ADDONS_SEED,
  FALOODA_HYGIENE_CHECKLIST_ITEMS,
  FALOODA_INGREDIENTS_SEED,
  FALOODA_MASTER_SOP_CODE,
  FALOODA_PRODUCTS_SEED,
  convertToBaseUnit,
  type FaloodaAddonDef,
  type FaloodaApprovalStatus,
  type FaloodaIngredientDef,
  type FaloodaOrderStatus,
  type FaloodaProductDef,
  type FaloodaRecipeLine,
  type FaloodaServiceMode,
  type FaloodaStaffRole,
  type FaloodaUnit,
} from './falooda-catalog.ts';

export interface FaloodaOutlet {
  id: string;
  name: string;
  city: string;
  gstRatePct: number;
  isDefault: boolean;
}

export interface FaloodaProductRecord extends FaloodaProductDef {
  approvalStatus: FaloodaApprovalStatus;
  approvedBy: string | null;
  approvedAt: string | null;
  recipeVersion: number;
  outletPriceOverrides: Record<string, number>;
  updatedAt: string;
}

export interface FaloodaRecipeVersionSnapshot {
  id: string;
  sku: string;
  version: number;
  sellingPrice: number;
  recipeLines: FaloodaRecipeLine[];
  approvedBy: string | null;
  changedBy: string;
  changeNote: string;
  createdAt: string;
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
  unitCostPerBaseUnit: number | null; // FIFO purchase or measured batch unit cost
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
  measuredYieldPct: number; // actualOutputQty / totalRawInputQty * 100 (measured, never assumed)
  productionLossQty: number;
  preparedAt: string;
  expiresAt: string;
  staffName: string;
  storageTempC: number;
  totalBatchCost: number | null;
  unitCostPerBaseUnit: number | null;
  notes: string;
}

export interface FaloodaInventoryLedgerEntry {
  ledgerId: string;
  outletId: string;
  timestamp: string;
  type:
    | 'purchase_in'
    | 'batch_raw_deduct'
    | 'batch_sf_produce'
    | 'sale_deduct'
    | 'wastage'
    | 'reconciliation'
    | 'refund_restock'
    | 'substitution';
  ingredientCode: string;
  lotId: string | null;
  qtyDelta: number; // positive for additions, negative for deductions
  unit: 'g' | 'ml' | 'pcs';
  unitCost: number | null;
  totalCost: number | null;
  referenceId: string;
  actorName: string;
  note: string;
}

export interface FaloodaSubstitutionRecord {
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

export interface FaloodaHygieneLog {
  id: string;
  outletId: string;
  dateKey: string;
  shift: 'opening' | 'closing';
  staffName: string;
  submittedAt: string;
  managerVerifiedBy: string | null;
  managerVerifiedAt: string | null;
  entries: Array<{
    code: string;
    checked: boolean;
    tempReadingC?: number | null;
    compliant: boolean;
    note?: string;
  }>;
  allCompliant: boolean;
}

export interface FaloodaOrderItem {
  sku: string;
  name: string;
  tamilName: string;
  quantity: number;
  unitSellingPrice: number;
  addons: Array<{
    code: string;
    name: string;
    priceDelta: number;
  }>;
  includeOptionalSugar: boolean;
  lineSubtotal: number;
  estimatedRecipeCost: number | null;
  recipeVersion: number;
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
  items: FaloodaOrderItem[];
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

export interface FaloodaVisualInspectionRecord {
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

export interface FaloodaCostingBreakdown {
  sku: string;
  name: string;
  tamilName: string;
  approvalStatus: FaloodaApprovalStatus;
  sellingPriceGross: number;
  netSellingPriceExclTax: number;
  ingredientCostPerServing: number | null;
  toppingCostPerServing: number | null;
  packagingCostPerServing: number | null;
  allocatedOverheadPerServing: number;
  totalRecipeCost: number | null;
  grossProfit: number | null;
  foodCostPct: number | null;
  contributionMarginPct: number | null;
  suggestedSellingPrice: number | null;
  targetFoodCostPct: number;
  missingRateIngredients: string[];
  maxServingsAvailable: number;
  blockingIngredients: string[];
  inStock: boolean;
}

export interface FaloodaStoreConfig {
  targetFoodCostPct: number;
  allocatedOverheadPerServing: number;
  defaultGstPct: number;
  sameDayExpiryHours: number;
  allowValidatedExtendedShelfLife: boolean;
  validatedShelfLifeOverridesHours: Record<string, number>;
}

export interface RestaurantFaloodaStore {
  schemaVersion: number;
  config: FaloodaStoreConfig;
  outlets: FaloodaOutlet[];
  products: FaloodaProductRecord[];
  recipeHistory: FaloodaRecipeVersionSnapshot[];
  ingredients: FaloodaIngredientDef[];
  addons: FaloodaAddonDef[];
  stockLots: FaloodaStockLot[];
  productionBatches: FaloodaProductionBatch[];
  inventoryLedger: FaloodaInventoryLedgerEntry[];
  substitutions: FaloodaSubstitutionRecord[];
  sopSignoffs: FaloodaSopSignoff[];
  hygieneLogs: FaloodaHygieneLog[];
  orders: FaloodaOrder[];
  visualInspections: FaloodaVisualInspectionRecord[];
  nextOrderSeq: number;
  nextBatchSeq: number;
  migratedAt: string;
}

interface RootFaloodaStoreFile {
  version: number;
  restaurants: Record<string, RestaurantFaloodaStore>;
}

const DEFAULT_STORE_PATH = path.resolve(process.cwd(), 'data', 'falooda-pos-store.json');

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function createInitialRestaurantFaloodaStore(nowIso = new Date().toISOString()): RestaurantFaloodaStore {
  const defaultOutlet: FaloodaOutlet = {
    id: 'main',
    name: 'Paanagam Flagship Outlet',
    city: 'Namakkal',
    gstRatePct: 5,
    isDefault: true,
  };

  const products: FaloodaProductRecord[] = FALOODA_PRODUCTS_SEED.map((p) => ({
    ...p,
    recipeLines: p.recipeLines.map((l) => ({ ...l })),
    approvalStatus: 'draft', // Section 16: Import all new products, recipes & prices in draft status
    approvedBy: null,
    approvedAt: null,
    recipeVersion: 1,
    outletPriceOverrides: {},
    updatedAt: nowIso,
  }));

  const recipeHistory: FaloodaRecipeVersionSnapshot[] = products.map((p) => ({
    id: `rv-${p.sku}-v1`,
    sku: p.sku,
    version: 1,
    sellingPrice: p.sellingPrice,
    recipeLines: p.recipeLines.map((l) => ({ ...l })),
    approvedBy: null,
    changedBy: 'system_migration',
    changeNote: 'Initial PBOS Falooda commercial draft import (PC-BEV-012)',
    createdAt: nowIso,
  }));

  return {
    schemaVersion: 1,
    config: {
      targetFoodCostPct: DEFAULT_TARGET_FOOD_COST_PCT,
      allocatedOverheadPerServing: 0,
      defaultGstPct: 5,
      sameDayExpiryHours: 12,
      allowValidatedExtendedShelfLife: false,
      validatedShelfLifeOverridesHours: {},
    },
    outlets: [defaultOutlet],
    products,
    recipeHistory,
    ingredients: FALOODA_INGREDIENTS_SEED.map((i) => ({
      ...i,
      rawInputIngredients: i.rawInputIngredients?.map((r) => ({ ...r })),
    })),
    addons: FALOODA_ADDONS_SEED.map((a) => ({ ...a })),
    stockLots: [],
    productionBatches: [],
    inventoryLedger: [],
    substitutions: [],
    sopSignoffs: [],
    hygieneLogs: [],
    orders: [],
    visualInspections: [],
    nextOrderSeq: 1000,
    nextBatchSeq: 100,
    migratedAt: nowIso,
  };
}

/** RBAC policy matrix enforced on backend and mirrored on frontend */
export const FALOODA_ROLE_PERMISSIONS: Record<
  FaloodaStaffRole,
  {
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
> = {
  admin: {
    canApproveCatalog: true,
    canEditPricingAndRates: true,
    canViewCostingAndProfit: true,
    canViewRevenueAndReports: true,
    canBillAndUpdateOrders: true,
    canManageProductionAndInventory: true,
    canVerifySopAndQa: true,
    canViewRecipesAndSop: true,
    canSubmitHygieneAndQaPhoto: true,
    canRefundOrCancel: true,
  },
  manager: {
    canApproveCatalog: false,
    canEditPricingAndRates: false,
    canViewCostingAndProfit: true,
    canViewRevenueAndReports: true,
    canBillAndUpdateOrders: true,
    canManageProductionAndInventory: true,
    canVerifySopAndQa: true,
    canViewRecipesAndSop: true,
    canSubmitHygieneAndQaPhoto: true,
    canRefundOrCancel: true,
  },
  cashier: {
    canApproveCatalog: false,
    canEditPricingAndRates: false,
    canViewCostingAndProfit: false,
    canViewRevenueAndReports: false,
    canBillAndUpdateOrders: true,
    canManageProductionAndInventory: false,
    canVerifySopAndQa: false,
    canViewRecipesAndSop: false,
    canSubmitHygieneAndQaPhoto: false,
    canRefundOrCancel: false,
  },
  kitchen_staff: {
    canApproveCatalog: false,
    canEditPricingAndRates: false,
    canViewCostingAndProfit: false,
    canViewRevenueAndReports: false,
    canBillAndUpdateOrders: false, // Kitchen staff updates KOT status only via dedicated KOT permission
    canManageProductionAndInventory: true,
    canVerifySopAndQa: false,
    canViewRecipesAndSop: true,
    canSubmitHygieneAndQaPhoto: true,
    canRefundOrCancel: false,
  },
};

export class FaloodaPosRepository {
  private storePath: string;
  private cache: RootFaloodaStoreFile | null = null;

  constructor(storePath?: string) {
    this.storePath = storePath || DEFAULT_STORE_PATH;
  }

  private loadRoot(): RootFaloodaStoreFile {
    if (this.cache) return this.cache;
    try {
      if (fs.existsSync(this.storePath)) {
        const raw = fs.readFileSync(this.storePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.restaurants) {
          this.cache = parsed as RootFaloodaStoreFile;
          return this.cache;
        }
      }
    } catch (err: any) {
      console.warn('[FaloodaPosRepo] Failed to load store file, initializing clean store:', err?.message || err);
    }
    this.cache = { version: 1, restaurants: {} };
    return this.cache;
  }

  private persist(): void {
    if (!this.cache) return;
    try {
      const dir = path.dirname(this.storePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tmp = `${this.storePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.cache, null, 2), 'utf8');
      fs.renameSync(tmp, this.storePath);
    } catch (err: any) {
      console.warn('[FaloodaPosRepo] Persist failed:', err?.message || err);
    }
  }

  /** Backward-compatible idempotent migration: ensures all 12 SKUs & ingredients exist with zero duplicates */
  public getStore(restaurantId: number): RestaurantFaloodaStore {
    const root = this.loadRoot();
    const key = String(restaurantId);
    let bucket = root.restaurants[key];
    let dirty = false;

    if (!bucket) {
      bucket = createInitialRestaurantFaloodaStore();
      root.restaurants[key] = bucket;
      dirty = true;
    } else {
      // Idempotent additive migration: insert any missing SKUs or ingredients without overwriting existing data
      const existingSkus = new Set(bucket.products.map((p) => p.sku));
      const nowIso = new Date().toISOString();
      for (const seedProd of FALOODA_PRODUCTS_SEED) {
        if (!existingSkus.has(seedProd.sku)) {
          bucket.products.push({
            ...seedProd,
            recipeLines: seedProd.recipeLines.map((l) => ({ ...l })),
            approvalStatus: 'draft',
            approvedBy: null,
            approvedAt: null,
            recipeVersion: 1,
            outletPriceOverrides: {},
            updatedAt: nowIso,
          });
          dirty = true;
        }
      }
      const existingIngs = new Set(bucket.ingredients.map((i) => i.code));
      for (const seedIng of FALOODA_INGREDIENTS_SEED) {
        if (!existingIngs.has(seedIng.code)) {
          bucket.ingredients.push({
            ...seedIng,
            rawInputIngredients: seedIng.rawInputIngredients?.map((r) => ({ ...r })),
          });
          dirty = true;
        }
      }
      const existingAddons = new Set((bucket.addons || []).map((a) => a.code));
      if (!bucket.addons) bucket.addons = [];
      for (const seedAddon of FALOODA_ADDONS_SEED) {
        if (!existingAddons.has(seedAddon.code)) {
          bucket.addons.push({ ...seedAddon });
          dirty = true;
        }
      }
    }

    if (dirty) this.persist();
    return bucket;
  }

  public addOutlet(
    restaurantId: number,
    input: { id?: string; name: string; city: string; gstRatePct?: number }
  ): FaloodaOutlet {
    const store = this.getStore(restaurantId);
    const slug =
      (input.id || input.name)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || `outlet-${Date.now()}`;
    const existing = store.outlets.find((o) => o.id === slug);
    if (existing) return existing;

    const outlet: FaloodaOutlet = {
      id: slug,
      name: input.name.trim(),
      city: input.city.trim() || 'Namakkal',
      gstRatePct: Number.isFinite(Number(input.gstRatePct)) ? Number(input.gstRatePct) : 5,
      isDefault: false,
    };
    store.outlets.push(outlet);
    this.persist();
    return outlet;
  }

  public updateConfig(
    restaurantId: number,
    patch: Partial<FaloodaStoreConfig>
  ): FaloodaStoreConfig {
    const store = this.getStore(restaurantId);
    if (typeof patch.targetFoodCostPct === 'number' && patch.targetFoodCostPct >= 10 && patch.targetFoodCostPct <= 80) {
      store.config.targetFoodCostPct = round2(patch.targetFoodCostPct);
    }
    if (typeof patch.allocatedOverheadPerServing === 'number' && patch.allocatedOverheadPerServing >= 0) {
      store.config.allocatedOverheadPerServing = round2(patch.allocatedOverheadPerServing);
    }
    if (typeof patch.defaultGstPct === 'number' && patch.defaultGstPct >= 0 && patch.defaultGstPct <= 28) {
      store.config.defaultGstPct = round2(patch.defaultGstPct);
    }
    if (typeof patch.sameDayExpiryHours === 'number' && patch.sameDayExpiryHours >= 1 && patch.sameDayExpiryHours <= 72) {
      store.config.sameDayExpiryHours = Math.round(patch.sameDayExpiryHours);
    }
    if (typeof patch.allowValidatedExtendedShelfLife === 'boolean') {
      store.config.allowValidatedExtendedShelfLife = patch.allowValidatedExtendedShelfLife;
    }
    if (patch.validatedShelfLifeOverridesHours && typeof patch.validatedShelfLifeOverridesHours === 'object') {
      store.config.validatedShelfLifeOverridesHours = {
        ...store.config.validatedShelfLifeOverridesHours,
        ...patch.validatedShelfLifeOverridesHours,
      };
    }
    this.persist();
    return store.config;
  }

  /** Admin approval of draft product(s), recipes & prices before live POS activation */
  public approveProducts(
    restaurantId: number,
    params: { skus?: string[]; approveAll?: boolean; adminEmail: string }
  ): FaloodaProductRecord[] {
    const store = this.getStore(restaurantId);
    const nowIso = new Date().toISOString();
    const targetSet = params.approveAll
      ? new Set(store.products.map((p) => p.sku))
      : new Set(params.skus || []);

    const updated: FaloodaProductRecord[] = [];
    for (const p of store.products) {
      if (targetSet.has(p.sku)) {
        p.approvalStatus = 'approved';
        p.approvedBy = params.adminEmail;
        p.approvedAt = nowIso;
        p.updatedAt = nowIso;
        updated.push(p);
      }
    }
    this.persist();
    return updated;
  }

  /** Admin update selling price / outlet price override / recipe lines (creates immutable version snapshot) */
  public updateProductRecipeOrPrice(
    restaurantId: number,
    sku: string,
    patch: {
      sellingPrice?: number;
      outletId?: string;
      outletSellingPrice?: number | null;
      recipeLines?: FaloodaRecipeLine[];
      imagePath?: string;
      changedBy: string;
      changeNote?: string;
    }
  ): FaloodaProductRecord {
    const store = this.getStore(restaurantId);
    const prod = store.products.find((p) => p.sku === sku);
    if (!prod) throw new Error(`Product SKU ${sku} not found.`);

    const nowIso = new Date().toISOString();
    let bumpedVersion = false;

    if (typeof patch.sellingPrice === 'number' && patch.sellingPrice > 0) {
      prod.sellingPrice = round2(patch.sellingPrice);
      bumpedVersion = true;
    }
    if (patch.outletId) {
      if (patch.outletSellingPrice === null) {
        delete prod.outletPriceOverrides[patch.outletId];
      } else if (typeof patch.outletSellingPrice === 'number' && patch.outletSellingPrice > 0) {
        prod.outletPriceOverrides[patch.outletId] = round2(patch.outletSellingPrice);
      }
    }
    if (Array.isArray(patch.recipeLines) && patch.recipeLines.length > 0) {
      prod.recipeLines = patch.recipeLines.map((l) => ({ ...l }));
      bumpedVersion = true;
    }
    if (typeof patch.imagePath === 'string' && patch.imagePath.trim()) {
      prod.imagePath = patch.imagePath.trim();
    }

    if (bumpedVersion) {
      prod.recipeVersion += 1;
      store.recipeHistory.push({
        id: `rv-${prod.sku}-v${prod.recipeVersion}-${Date.now()}`,
        sku: prod.sku,
        version: prod.recipeVersion,
        sellingPrice: prod.sellingPrice,
        recipeLines: prod.recipeLines.map((l) => ({ ...l })),
        approvedBy: prod.approvedBy,
        changedBy: patch.changedBy,
        changeNote: patch.changeNote || 'Admin recipe/price update',
        createdAt: nowIso,
      });
    }
    prod.updatedAt = nowIso;
    this.persist();
    return prod;
  }

  /** Admin updates supplier purchase rate (never invented automatically) */
  public updateIngredientPurchaseRate(
    restaurantId: number,
    ingredientCode: string,
    params: {
      purchaseRatePerUnit: number;
      rateUnit: FaloodaUnit;
      supplierName?: string;
      minStockQty?: number;
    }
  ): FaloodaIngredientDef {
    const store = this.getStore(restaurantId);
    const ing = store.ingredients.find((i) => i.code === ingredientCode);
    if (!ing) throw new Error(`Ingredient ${ingredientCode} not found.`);

    if (!Number.isFinite(params.purchaseRatePerUnit) || params.purchaseRatePerUnit < 0) {
      throw new Error('Purchase rate must be a non-negative number.');
    }

    // Convert e.g. ₹65 per 1 l -> ₹0.065 per 1 ml; ₹600 per 1 kg -> ₹0.60 per 1 g
    const divisor = convertToBaseUnit(1, params.rateUnit, ing.baseUnit);
    ing.purchaseRatePerBaseUnit = divisor > 0 ? round4(params.purchaseRatePerUnit / divisor) : round4(params.purchaseRatePerUnit);
    if (typeof params.supplierName === 'string') {
      ing.supplierName = params.supplierName.trim();
    }
    if (typeof params.minStockQty === 'number' && params.minStockQty >= 0) {
      ing.minStockQty = round2(params.minStockQty);
    }

    this.persist();
    return ing;
  }

  /** Get active non-expired lots sorted by FEFO (earliest expiry first), plus FIFO oldest-first helper */
  public getActiveNonExpiredLots(
    store: RestaurantFaloodaStore,
    outletId: string,
    ingredientCode: string,
    nowMs = Date.now()
  ): FaloodaStockLot[] {
    return store.stockLots
      .filter(
        (lot) =>
          lot.outletId === outletId &&
          lot.ingredientCode === ingredientCode &&
          lot.remainingQty > 0.0001 &&
          Date.parse(lot.expiresAt) > nowMs
      )
      .sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt));
  }

  public getExpiredBlockedLots(
    store: RestaurantFaloodaStore,
    outletId: string,
    nowMs = Date.now()
  ): FaloodaStockLot[] {
    return store.stockLots.filter(
      (lot) =>
        lot.outletId === outletId &&
        lot.remainingQty > 0.0001 &&
        Date.parse(lot.expiresAt) <= nowMs
    );
  }

  public getAvailableQty(
    store: RestaurantFaloodaStore,
    outletId: string,
    ingredientCode: string,
    nowMs = Date.now()
  ): number {
    const active = this.getActiveNonExpiredLots(store, outletId, ingredientCode, nowMs);
    return round4(active.reduce((sum, lot) => sum + lot.remainingQty, 0));
  }

  /** FIFO valuation unit cost from earliest-received non-expired lots, falling back to configured supplier purchase rate */
  public getEffectiveFifoUnitCost(
    store: RestaurantFaloodaStore,
    outletId: string,
    ingredientCode: string,
    nowMs = Date.now()
  ): number | null {
    const fifoLots = store.stockLots
      .filter(
        (lot) =>
          lot.outletId === outletId &&
          lot.ingredientCode === ingredientCode &&
          lot.remainingQty > 0.0001 &&
          Date.parse(lot.expiresAt) > nowMs &&
          typeof lot.unitCostPerBaseUnit === 'number'
      )
      .sort((a, b) => Date.parse(a.receivedAt) - Date.parse(b.receivedAt));

    if (fifoLots.length > 0) {
      return fifoLots[0].unitCostPerBaseUnit;
    }

    // For semi-finished items, use latest measured batch unit cost if available
    const latestBatch = [...store.productionBatches]
      .filter(
        (b) =>
          b.outletId === outletId &&
          b.semiFinishedCode === ingredientCode &&
          typeof b.unitCostPerBaseUnit === 'number'
      )
      .sort((a, b) => Date.parse(b.preparedAt) - Date.parse(a.preparedAt))[0];
    if (latestBatch && typeof latestBatch.unitCostPerBaseUnit === 'number') {
      return latestBatch.unitCostPerBaseUnit;
    }

    const ing = store.ingredients.find((i) => i.code === ingredientCode);
    return ing?.purchaseRatePerBaseUnit ?? null;
  }

  /** Receive a raw or packaging purchase lot with supplier rate & expiry date */
  public receiveStockLot(
    restaurantId: number,
    params: {
      outletId: string;
      ingredientCode: string;
      quantity: number;
      unit: FaloodaUnit;
      unitCostForEnteredUnit: number | null; // e.g. ₹65 per L or ₹0.065 per ml
      expiresAt: string;
      supplierName?: string;
      batchCode?: string;
      storageTempC?: number | null;
      actorName: string;
      nowMs?: number;
    }
  ): FaloodaStockLot {
    const store = this.getStore(restaurantId);
    const ing = store.ingredients.find((i) => i.code === params.ingredientCode);
    if (!ing) throw new Error(`Unknown ingredient ${params.ingredientCode}.`);

    const baseQty = round4(convertToBaseUnit(params.quantity, params.unit, ing.baseUnit));
    if (baseQty <= 0) throw new Error('Stock quantity must be greater than zero.');

    const divisor = convertToBaseUnit(1, params.unit, ing.baseUnit);
    const unitCostBase =
      params.unitCostForEnteredUnit !== null &&
      Number.isFinite(params.unitCostForEnteredUnit) &&
      params.unitCostForEnteredUnit >= 0
        ? round4(params.unitCostForEnteredUnit / (divisor || 1))
        : ing.purchaseRatePerBaseUnit;

    if (unitCostBase !== null) {
      ing.purchaseRatePerBaseUnit = unitCostBase;
    }
    if (params.supplierName?.trim()) {
      ing.supplierName = params.supplierName.trim();
    }

    const nowIso = new Date(params.nowMs ?? Date.now()).toISOString();
    const expMs = Date.parse(params.expiresAt);
    const expiresIso = Number.isFinite(expMs)
      ? new Date(expMs).toISOString()
      : new Date((params.nowMs ?? Date.now()) + ing.defaultShelfLifeHours * 3600_000).toISOString();

    const lot: FaloodaStockLot = {
      lotId: `LOT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      outletId: params.outletId || 'main',
      ingredientCode: ing.code,
      batchCode: params.batchCode?.trim() || `PO-${nowIso.slice(0, 10)}`,
      source: 'purchase',
      receivedAt: nowIso,
      expiresAt: expiresIso,
      initialQty: baseQty,
      remainingQty: baseQty,
      unitCostPerBaseUnit: unitCostBase,
      supplierName: params.supplierName?.trim() || ing.supplierName || 'Local Supplier',
      storageTempC: params.storageTempC ?? null,
      staffName: params.actorName,
    };

    store.stockLots.push(lot);
    store.inventoryLedger.unshift({
      ledgerId: `LED-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      outletId: lot.outletId,
      timestamp: nowIso,
      type: 'purchase_in',
      ingredientCode: ing.code,
      lotId: lot.lotId,
      qtyDelta: baseQty,
      unit: ing.baseUnit,
      unitCost: unitCostBase,
      totalCost: unitCostBase !== null ? round2(unitCostBase * baseQty) : null,
      referenceId: lot.batchCode,
      actorName: params.actorName,
      note: `Received ${params.quantity} ${params.unit} (${lot.supplierName})`,
    });

    this.persist();
    return lot;
  }

  /**
   * Physical FEFO deduction (earliest expiry first, blocking expired lots) + FIFO cost valuation.
   * Returns total FIFO cost across deducted lots.
   */
  private deductStockFefoWithFifoCost(
    store: RestaurantFaloodaStore,
    params: {
      outletId: string;
      ingredientCode: string;
      qtyBase: number;
      ledgerType: FaloodaInventoryLedgerEntry['type'];
      referenceId: string;
      actorName: string;
      note: string;
      nowMs: number;
    }
  ): { deductedQty: number; fifoCost: number | null; lotsUsed: Array<{ lotId: string; qty: number }> } {
    const ing = store.ingredients.find((i) => i.code === params.ingredientCode);
    if (!ing) throw new Error(`Unknown ingredient ${params.ingredientCode}.`);

    const required = round4(params.qtyBase);
    if (required <= 0) return { deductedQty: 0, fifoCost: 0, lotsUsed: [] };

    const fefoLots = this.getActiveNonExpiredLots(store, params.outletId, params.ingredientCode, params.nowMs);
    const totalAvail = round4(fefoLots.reduce((sum, l) => sum + l.remainingQty, 0));

    if (totalAvail + 0.0001 < required) {
      const expiredCount = this.getExpiredBlockedLots(store, params.outletId, params.nowMs).filter(
        (l) => l.ingredientCode === params.ingredientCode
      ).length;
      throw new Error(
        `Insufficient non-expired stock for ${ing.name} (${ing.code}): need ${required} ${ing.baseUnit}, available ${totalAvail} ${ing.baseUnit}${
          expiredCount > 0 ? ` (${expiredCount} expired batch(es) blocked)` : ''
        }.`
      );
    }

    // FIFO costing order (oldest received non-expired lots)
    const fifoCostLots = [...fefoLots].sort(
      (a, b) => Date.parse(a.receivedAt) - Date.parse(b.receivedAt)
    );
    let fifoRemaining = required;
    let fifoCostSum = 0;
    let fifoHasAllCosts = true;
    for (const fl of fifoCostLots) {
      if (fifoRemaining <= 0.0001) break;
      const take = Math.min(fl.remainingQty, fifoRemaining);
      if (typeof fl.unitCostPerBaseUnit === 'number') {
        fifoCostSum += take * fl.unitCostPerBaseUnit;
      } else if (typeof ing.purchaseRatePerBaseUnit === 'number') {
        fifoCostSum += take * ing.purchaseRatePerBaseUnit;
      } else {
        fifoHasAllCosts = false;
      }
      fifoRemaining = round4(fifoRemaining - take);
    }

    // Physical FEFO stock deduction (earliest expiring non-expired lots first)
    let remainingToDeduct = required;
    const nowIso = new Date(params.nowMs).toISOString();
    const lotsUsed: Array<{ lotId: string; qty: number }> = [];

    for (const lot of fefoLots) {
      if (remainingToDeduct <= 0.0001) break;
      const take = round4(Math.min(lot.remainingQty, remainingToDeduct));
      lot.remainingQty = round4(Math.max(0, lot.remainingQty - take));
      remainingToDeduct = round4(Math.max(0, remainingToDeduct - take));
      lotsUsed.push({ lotId: lot.lotId, qty: take });

      store.inventoryLedger.unshift({
        ledgerId: `LED-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        outletId: params.outletId,
        timestamp: nowIso,
        type: params.ledgerType,
        ingredientCode: ing.code,
        lotId: lot.lotId,
        qtyDelta: -take,
        unit: ing.baseUnit,
        unitCost: lot.unitCostPerBaseUnit,
        totalCost: lot.unitCostPerBaseUnit !== null ? round2(-take * lot.unitCostPerBaseUnit) : null,
        referenceId: params.referenceId,
        actorName: params.actorName,
        note: params.note,
      });
    }

    return {
      deductedQty: required,
      fifoCost: fifoHasAllCosts ? round4(fifoCostSum) : null,
      lotsUsed,
    };
  }

  /**
   * Record Semi-Finished Batch Production:
   * - Deducts RAW materials via FEFO/FIFO
   * - Credits SEMI-FINISHED stock lot with actual measured output & actual unit cost
   * - Computes measured yield % and production loss (never assumes fixed raw-to-cooked ratio!)
   */
  public recordProductionBatch(
    restaurantId: number,
    params: {
      outletId: string;
      semiFinishedCode: string;
      plannedServings: number;
      rawInputs: Array<{ ingredientCode: string; qtyUsed: number; unit: FaloodaUnit }>;
      actualOutputQty: number;
      outputUnit: FaloodaUnit;
      staffName: string;
      storageTempC: number;
      expiresAt?: string;
      notes?: string;
      nowMs?: number;
    }
  ): FaloodaProductionBatch {
    const store = this.getStore(restaurantId);
    const sfIng = store.ingredients.find(
      (i) => i.code === params.semiFinishedCode && i.kind === 'semi_finished'
    );
    if (!sfIng) throw new Error(`Semi-finished item ${params.semiFinishedCode} not found.`);

    const nowMs = params.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const outletId = params.outletId || 'main';
    const actualOutBase = round4(convertToBaseUnit(params.actualOutputQty, params.outputUnit, sfIng.baseUnit));
    if (actualOutBase <= 0) {
      throw new Error('Actual measured batch output quantity must be greater than zero.');
    }

    if (!Array.isArray(params.rawInputs) || params.rawInputs.length === 0) {
      throw new Error('At least one raw ingredient input is required for batch production.');
    }

    // Validate availability of ALL raw inputs first before mutating stock (atomic)
    const preparedRawInputs = params.rawInputs.map((inp) => {
      const rawIng = store.ingredients.find((i) => i.code === inp.ingredientCode);
      if (!rawIng) throw new Error(`Raw ingredient ${inp.ingredientCode} not found.`);
      const qtyBase = round4(convertToBaseUnit(inp.qtyUsed, inp.unit, rawIng.baseUnit));
      if (qtyBase <= 0) throw new Error(`Raw input quantity for ${rawIng.name} must be > 0.`);
      const avail = this.getAvailableQty(store, outletId, rawIng.code, nowMs);
      if (avail + 0.0001 < qtyBase) {
        throw new Error(
          `Insufficient non-expired raw stock for ${rawIng.name}: need ${qtyBase} ${rawIng.baseUnit}, available ${avail} ${rawIng.baseUnit}.`
        );
      }
      return { rawIng, qtyBase };
    });

    store.nextBatchSeq += 1;
    const batchId = `BCH-${sfIng.code.replace('SF-', '')}-${store.nextBatchSeq}`;

    let totalBatchCostSum = 0;
    let allRawCosted = true;
    let totalRawInputQty = 0;
    const recordedInputs: FaloodaProductionBatch['rawInputs'] = [];

    for (const { rawIng, qtyBase } of preparedRawInputs) {
      const deducted = this.deductStockFefoWithFifoCost(store, {
        outletId,
        ingredientCode: rawIng.code,
        qtyBase,
        ledgerType: 'batch_raw_deduct',
        referenceId: batchId,
        actorName: params.staffName,
        note: `Batch production ${batchId} for ${sfIng.name}`,
        nowMs,
      });
      totalRawInputQty = round4(totalRawInputQty + qtyBase);
      if (deducted.fifoCost === null) {
        allRawCosted = false;
      } else {
        totalBatchCostSum += deducted.fifoCost;
      }
      recordedInputs.push({
        ingredientCode: rawIng.code,
        ingredientName: rawIng.name,
        qtyUsed: qtyBase,
        unit: rawIng.baseUnit,
        fifoCost: deducted.fifoCost !== null ? round2(deducted.fifoCost) : null,
      });
    }

    // Measured yield % & production loss from ACTUAL output vs raw input (never assumed)
    const measuredYieldPct =
      totalRawInputQty > 0 ? round2((actualOutBase / totalRawInputQty) * 100) : 0;
    const productionLossQty = round4(Math.max(0, totalRawInputQty - actualOutBase));
    const totalBatchCost = allRawCosted ? round2(totalBatchCostSum) : null;
    const unitCostPerBaseUnit =
      totalBatchCost !== null && actualOutBase > 0
        ? round4(totalBatchCost / actualOutBase)
        : null;

    // Shelf life: default same-day disposal unless validated override is enabled
    const configuredHours =
      store.config.allowValidatedExtendedShelfLife &&
      store.config.validatedShelfLifeOverridesHours[sfIng.code]
        ? store.config.validatedShelfLifeOverridesHours[sfIng.code]
        : Math.min(sfIng.defaultShelfLifeHours, store.config.sameDayExpiryHours);

    const parsedExp = params.expiresAt ? Date.parse(params.expiresAt) : NaN;
    const expiresIso = Number.isFinite(parsedExp)
      ? new Date(parsedExp).toISOString()
      : new Date(nowMs + configuredHours * 3600_000).toISOString();

    const batch: FaloodaProductionBatch = {
      batchId,
      outletId,
      semiFinishedCode: sfIng.code,
      semiFinishedName: sfIng.name,
      plannedServings: Math.max(1, Math.round(params.plannedServings || 1)),
      rawInputs: recordedInputs,
      totalRawInputQty,
      actualOutputQty: actualOutBase,
      outputUnit: sfIng.baseUnit,
      measuredYieldPct,
      productionLossQty,
      preparedAt: nowIso,
      expiresAt: expiresIso,
      staffName: params.staffName,
      storageTempC: Number(params.storageTempC),
      totalBatchCost,
      unitCostPerBaseUnit,
      notes: params.notes?.trim() || '',
    };

    // Credit semi-finished stock lot (deducted during sales -> zero double deduction!)
    const sfLot: FaloodaStockLot = {
      lotId: `LOT-${batchId}`,
      outletId,
      ingredientCode: sfIng.code,
      batchCode: batchId,
      source: 'production',
      receivedAt: nowIso,
      expiresAt: expiresIso,
      initialQty: actualOutBase,
      remainingQty: actualOutBase,
      unitCostPerBaseUnit,
      supplierName: `Kitchen Batch (${params.staffName})`,
      storageTempC: batch.storageTempC,
      staffName: params.staffName,
    };

    store.productionBatches.unshift(batch);
    store.stockLots.push(sfLot);
    store.inventoryLedger.unshift({
      ledgerId: `LED-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      outletId,
      timestamp: nowIso,
      type: 'batch_sf_produce',
      ingredientCode: sfIng.code,
      lotId: sfLot.lotId,
      qtyDelta: actualOutBase,
      unit: sfIng.baseUnit,
      unitCost: unitCostPerBaseUnit,
      totalCost: totalBatchCost,
      referenceId: batchId,
      actorName: params.staffName,
      note: `Produced ${actualOutBase} ${sfIng.baseUnit} (Measured Yield ${measuredYieldPct}%, Storage ${batch.storageTempC}°C)`,
    });

    this.persist();
    return batch;
  }

  /** Record Wastage (deducts from expired or active lot and records immutable ledger entry) */
  public recordWastage(
    restaurantId: number,
    params: {
      outletId: string;
      ingredientCode: string;
      quantity: number;
      unit: FaloodaUnit;
      reason: string;
      lotId?: string;
      actorName: string;
      nowMs?: number;
    }
  ): FaloodaInventoryLedgerEntry {
    const store = this.getStore(restaurantId);
    const ing = store.ingredients.find((i) => i.code === params.ingredientCode);
    if (!ing) throw new Error(`Unknown ingredient ${params.ingredientCode}.`);

    const nowMs = params.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const outletId = params.outletId || 'main';
    const qtyBase = round4(convertToBaseUnit(params.quantity, params.unit, ing.baseUnit));
    if (qtyBase <= 0) throw new Error('Wastage quantity must be > 0.');

    // Deduct from specific lot (including expired lots being disposed!) or earliest expiring lot
    let remaining = qtyBase;
    const candidateLots = params.lotId
      ? store.stockLots.filter((l) => l.lotId === params.lotId && l.remainingQty > 0)
      : store.stockLots
          .filter((l) => l.outletId === outletId && l.ingredientCode === ing.code && l.remainingQty > 0)
          .sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt));

    let costSum = 0;
    let hasCost = true;
    for (const lot of candidateLots) {
      if (remaining <= 0.0001) break;
      const take = round4(Math.min(lot.remainingQty, remaining));
      lot.remainingQty = round4(Math.max(0, lot.remainingQty - take));
      remaining = round4(Math.max(0, remaining - take));
      if (typeof lot.unitCostPerBaseUnit === 'number') {
        costSum += take * lot.unitCostPerBaseUnit;
      } else if (typeof ing.purchaseRatePerBaseUnit === 'number') {
        costSum += take * ing.purchaseRatePerBaseUnit;
      } else {
        hasCost = false;
      }
    }

    const entry: FaloodaInventoryLedgerEntry = {
      ledgerId: `WST-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      outletId,
      timestamp: nowIso,
      type: 'wastage',
      ingredientCode: ing.code,
      lotId: params.lotId || candidateLots[0]?.lotId || null,
      qtyDelta: -qtyBase,
      unit: ing.baseUnit,
      unitCost: ing.purchaseRatePerBaseUnit,
      totalCost: hasCost ? round2(-costSum) : null,
      referenceId: `WASTE-${nowIso.slice(0, 10)}`,
      actorName: params.actorName,
      note: params.reason.trim() || 'Kitchen wastage / same-day disposal',
    };

    store.inventoryLedger.unshift(entry);
    this.persist();
    return entry;
  }

  /** Stock Reconciliation: adjust physical counted quantity vs system non-expired quantity */
  public reconcileStock(
    restaurantId: number,
    params: {
      outletId: string;
      ingredientCode: string;
      physicalCountQty: number;
      unit: FaloodaUnit;
      actorName: string;
      note?: string;
      nowMs?: number;
    }
  ): { previousQty: number; physicalQty: number; varianceQty: number } {
    const store = this.getStore(restaurantId);
    const ing = store.ingredients.find((i) => i.code === params.ingredientCode);
    if (!ing) throw new Error(`Unknown ingredient ${params.ingredientCode}.`);

    const nowMs = params.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const outletId = params.outletId || 'main';
    const targetBase = round4(convertToBaseUnit(params.physicalCountQty, params.unit, ing.baseUnit));
    const currentBase = this.getAvailableQty(store, outletId, ing.code, nowMs);
    const variance = round4(targetBase - currentBase);

    if (Math.abs(variance) <= 0.0001) {
      return { previousQty: currentBase, physicalQty: targetBase, varianceQty: 0 };
    }

    if (variance > 0) {
      const lot: FaloodaStockLot = {
        lotId: `REC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        outletId,
        ingredientCode: ing.code,
        batchCode: `RECON-${nowIso.slice(0, 10)}`,
        source: 'reconciliation',
        receivedAt: nowIso,
        expiresAt: new Date(nowMs + ing.defaultShelfLifeHours * 3600_000).toISOString(),
        initialQty: variance,
        remainingQty: variance,
        unitCostPerBaseUnit: ing.purchaseRatePerBaseUnit,
        supplierName: 'Stock Reconciliation',
        staffName: params.actorName,
      };
      store.stockLots.push(lot);
      store.inventoryLedger.unshift({
        ledgerId: `LED-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        outletId,
        timestamp: nowIso,
        type: 'reconciliation',
        ingredientCode: ing.code,
        lotId: lot.lotId,
        qtyDelta: variance,
        unit: ing.baseUnit,
        unitCost: ing.purchaseRatePerBaseUnit,
        totalCost: ing.purchaseRatePerBaseUnit !== null ? round2(variance * ing.purchaseRatePerBaseUnit) : null,
        referenceId: lot.batchCode,
        actorName: params.actorName,
        note: params.note?.trim() || `Physical count surplus (+${variance} ${ing.baseUnit})`,
      });
    } else {
      this.deductStockFefoWithFifoCost(store, {
        outletId,
        ingredientCode: ing.code,
        qtyBase: Math.abs(variance),
        ledgerType: 'reconciliation',
        referenceId: `RECON-${nowIso.slice(0, 10)}`,
        actorName: params.actorName,
        note: params.note?.trim() || `Physical count shortage (${variance} ${ing.baseUnit})`,
        nowMs,
      });
    }

    this.persist();
    return { previousQty: currentBase, physicalQty: targetBase, varianceQty: variance };
  }

  /** Ingredient Substitution workflow with Manager/Admin approval */
  public requestSubstitution(
    restaurantId: number,
    params: {
      outletId: string;
      sku: string;
      originalIngredientCode: string;
      substituteIngredientCode: string;
      ratio: number;
      reason: string;
      requestedBy: string;
    }
  ): FaloodaSubstitutionRecord {
    const store = this.getStore(restaurantId);
    const rec: FaloodaSubstitutionRecord = {
      id: `SUB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      outletId: params.outletId || 'main',
      sku: params.sku,
      originalIngredientCode: params.originalIngredientCode,
      substituteIngredientCode: params.substituteIngredientCode,
      ratio: params.ratio > 0 ? round4(params.ratio) : 1,
      reason: params.reason.trim(),
      status: 'pending',
      requestedBy: params.requestedBy,
      approvedBy: null,
      createdAt: new Date().toISOString(),
      decidedAt: null,
    };
    store.substitutions.unshift(rec);
    this.persist();
    return rec;
  }

  public decideSubstitution(
    restaurantId: number,
    substitutionId: string,
    decision: 'approved' | 'rejected',
    decidedBy: string
  ): FaloodaSubstitutionRecord {
    const store = this.getStore(restaurantId);
    const rec = store.substitutions.find((s) => s.id === substitutionId);
    if (!rec) throw new Error('Substitution request not found.');
    rec.status = decision;
    rec.approvedBy = decidedBy;
    rec.decidedAt = new Date().toISOString();
    this.persist();
    return rec;
  }

  /** Compute live recipe-based availability + automatic food costing for a SKU in an outlet */
  public computeProductCostingAndAvailability(
    store: RestaurantFaloodaStore,
    product: FaloodaProductRecord,
    outletId: string,
    serviceMode: FaloodaServiceMode = 'dine_in',
    nowMs = Date.now()
  ): FaloodaCostingBreakdown {
    const outlet = store.outlets.find((o) => o.id === outletId) || store.outlets[0];
    const gstPct = outlet?.gstRatePct ?? store.config.defaultGstPct;
    const sellingPriceGross =
      product.outletPriceOverrides[outletId] ?? product.sellingPrice;
    const netSellingPriceExclTax = round2(sellingPriceGross / (1 + gstPct / 100));

    let baseIngCost = 0;
    let toppingCost = 0;
    let hasAllRates = true;
    const missingRates: string[] = [];
    let maxServings = Number.POSITIVE_INFINITY;
    const blockingIngredients: string[] = [];

    // Check active approved substitutions for this SKU & outlet
    const approvedSubs = store.substitutions.filter(
      (s) => s.outletId === outletId && s.sku === product.sku && s.status === 'approved'
    );

    for (const line of product.recipeLines) {
      // Optional ingredients do not block availability when out of stock
      const activeSub = approvedSubs.find((s) => s.originalIngredientCode === line.ingredientCode);
      const effectiveCode = activeSub ? activeSub.substituteIngredientCode : line.ingredientCode;
      const effectiveQty = activeSub ? round4(line.quantity * activeSub.ratio) : line.quantity;

      const ing = store.ingredients.find((i) => i.code === effectiveCode);
      const unitCost = this.getEffectiveFifoUnitCost(store, outletId, effectiveCode, nowMs);

      if (unitCost === null) {
        hasAllRates = false;
        missingRates.push(ing ? `${ing.name} (${ing.code})` : effectiveCode);
      } else {
        const lineCost = unitCost * effectiveQty;
        if (line.isTopping) toppingCost += lineCost;
        else baseIngCost += lineCost;
      }

      if (!line.optional) {
        const avail = this.getAvailableQty(store, outletId, effectiveCode, nowMs);
        const possible = effectiveQty > 0 ? Math.floor(avail / effectiveQty) : 0;
        if (possible < maxServings) {
          maxServings = possible;
        }
        if (possible <= 0) {
          blockingIngredients.push(ing ? ing.name : effectiveCode);
        }
      }
    }

    // Packaging cost (included on Takeaway orders, or optionally inspected)
    let packagingCost: number | null = 0;
    if (serviceMode === 'takeaway') {
      const pkgCost = this.getEffectiveFifoUnitCost(store, outletId, 'PKG-FALOODA-CUP', nowMs);
      if (pkgCost === null) {
        packagingCost = null;
        hasAllRates = false;
        missingRates.push('Takeaway Cup Set (PKG-FALOODA-CUP)');
      } else {
        packagingCost = round2(pkgCost);
      }
      const pkgAvail = this.getAvailableQty(store, outletId, 'PKG-FALOODA-CUP', nowMs);
      const pkgPossible = Math.floor(pkgAvail);
      if (pkgPossible < maxServings) maxServings = pkgPossible;
      if (pkgPossible <= 0) blockingIngredients.push('Takeaway Cup Set');
    }

    const allocatedOverhead = round2(store.config.allocatedOverheadPerServing || 0);
    const totalRecipeCost = hasAllRates
      ? round2(baseIngCost + toppingCost + (packagingCost || 0) + allocatedOverhead)
      : null;

    const grossProfit =
      totalRecipeCost !== null ? round2(netSellingPriceExclTax - totalRecipeCost) : null;
    const foodCostPct =
      totalRecipeCost !== null && netSellingPriceExclTax > 0
        ? round2((totalRecipeCost / netSellingPriceExclTax) * 100)
        : null;
    const contributionMarginPct =
      grossProfit !== null && netSellingPriceExclTax > 0
        ? round2((grossProfit / netSellingPriceExclTax) * 100)
        : null;
    const targetPct = store.config.targetFoodCostPct || DEFAULT_TARGET_FOOD_COST_PCT;
    const suggestedSellingPrice =
      totalRecipeCost !== null && targetPct > 0
        ? Math.ceil((totalRecipeCost / (targetPct / 100)) * (1 + gstPct / 100))
        : null;

    const resolvedMaxServings = Number.isFinite(maxServings) ? Math.max(0, maxServings) : 0;

    return {
      sku: product.sku,
      name: product.name,
      tamilName: product.tamilName,
      approvalStatus: product.approvalStatus,
      sellingPriceGross,
      netSellingPriceExclTax,
      ingredientCostPerServing: hasAllRates ? round2(baseIngCost) : null,
      toppingCostPerServing: hasAllRates ? round2(toppingCost) : null,
      packagingCostPerServing: packagingCost,
      allocatedOverheadPerServing: allocatedOverhead,
      totalRecipeCost,
      grossProfit,
      foodCostPct,
      contributionMarginPct,
      suggestedSellingPrice,
      targetFoodCostPct: targetPct,
      missingRateIngredients: Array.from(new Set(missingRates)),
      maxServingsAvailable: resolvedMaxServings,
      blockingIngredients: Array.from(new Set(blockingIngredients)),
      inStock: resolvedMaxServings > 0,
    };
  }

  /**
   * Create POS Order with:
   * - Idempotency protection (safe offline queue replay across Android/Windows)
   * - Atomic multi-line stock verification (concurrent billing protection)
   * - Optional ingredient logic (e.g. FAL-002 sugar skipped if No Added Sugar / not selected)
   * - Add-on separate price + inventory consumption
   * - Takeaway packaging deduction
   * - Semi-finished + direct topping deduction (NO raw double deduction!)
   */
  public createPosOrder(
    restaurantId: number,
    params: {
      outletId: string;
      idempotencyKey?: string;
      serviceMode: FaloodaServiceMode;
      paymentMethod: 'cash' | 'upi' | 'card';
      customerName?: string;
      customerPhone?: string;
      cashierName: string;
      offlineCreatedAt?: string | null;
      deviceId?: string | null;
      allowDraftInTest?: boolean;
      nowMs?: number;
      items: Array<{
        sku: string;
        quantity: number;
        addonCodes?: string[];
        includeOptionalSugar?: boolean;
      }>;
    }
  ): { order: FaloodaOrder; duplicateReplayed: boolean } {
    const store = this.getStore(restaurantId);
    const outletId = params.outletId || 'main';
    const idempotencyKey =
      params.idempotencyKey?.trim() || `ORD-${crypto.randomBytes(6).toString('hex')}`;

    // 1. Idempotency check (prevents duplicate sync on offline recovery / retries)
    const existingOrder = store.orders.find((o) => o.idempotencyKey === idempotencyKey);
    if (existingOrder) {
      return { order: existingOrder, duplicateReplayed: true };
    }

    if (!Array.isArray(params.items) || params.items.length === 0) {
      throw new Error('Order must contain at least one Falooda item.');
    }

    const nowMs = params.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const outlet = store.outlets.find((o) => o.id === outletId) || store.outlets[0];
    const taxPct = outlet?.gstRatePct ?? store.config.defaultGstPct;

    // 2. Aggregate ALL required stock across all items + add-ons + takeaway packaging BEFORE deducting (atomic!)
    const requiredByIngredient = new Map<string, number>();
    const addReq = (code: string, qty: number) => {
      if (qty <= 0) return;
      requiredByIngredient.set(code, round4((requiredByIngredient.get(code) || 0) + qty));
    };

    const approvedSubs = store.substitutions.filter(
      (s) => s.outletId === outletId && s.status === 'approved'
    );

    const preparedItems: Array<{
      product: FaloodaProductRecord;
      quantity: number;
      addons: FaloodaAddonDef[];
      includeOptionalSugar: boolean;
      unitSellingPrice: number;
      lineSubtotal: number;
      ingredientConsumption: Array<{ code: string; qty: number }>;
    }> = [];

    for (const reqItem of params.items) {
      const prod = store.products.find((p) => p.sku === reqItem.sku);
      if (!prod) throw new Error(`Product ${reqItem.sku} not found.`);
      if (!params.allowDraftInTest && prod.approvalStatus !== 'approved') {
        throw new Error(
          `${prod.name} (${prod.sku}) is still in DRAFT status. Administrator approval is required before live POS billing.`
        );
      }

      const qty = Math.max(1, Math.round(reqItem.quantity || 1));
      const selectedAddons = (reqItem.addonCodes || [])
        .map((code) => store.addons.find((a) => a.code === code))
        .filter((a): a is FaloodaAddonDef => Boolean(a));

      const noSugarRequested = selectedAddons.some((a) => a.suppressesOptionalSugar);
      const includeOptionalSugar = noSugarRequested
        ? false
        : Boolean(reqItem.includeOptionalSugar);

      const lineConsumption: Array<{ code: string; qty: number }> = [];

      // Recipe lines (deducts semi-finished items directly; optional ingredients deducted ONLY when selected!)
      for (const rl of prod.recipeLines) {
        if (rl.optional && !includeOptionalSugar) {
          continue;
        }
        const sub = approvedSubs.find(
          (s) => s.sku === prod.sku && s.originalIngredientCode === rl.ingredientCode
        );
        const effCode = sub ? sub.substituteIngredientCode : rl.ingredientCode;
        const effQty = round4((sub ? rl.quantity * sub.ratio : rl.quantity) * qty);
        lineConsumption.push({ code: effCode, qty: effQty });
        addReq(effCode, effQty);
      }

      // Add-on inventory consumption
      let addonPriceTotal = 0;
      for (const addon of selectedAddons) {
        addonPriceTotal += addon.priceDelta;
        if (addon.ingredientCode && addon.quantity > 0) {
          const addonQty = round4(addon.quantity * qty);
          lineConsumption.push({ code: addon.ingredientCode, qty: addonQty });
          addReq(addon.ingredientCode, addonQty);
        }
      }

      // Takeaway packaging deduction
      if (params.serviceMode === 'takeaway') {
        lineConsumption.push({ code: 'PKG-FALOODA-CUP', qty });
        addReq('PKG-FALOODA-CUP', qty);
      }

      const unitPrice = prod.outletPriceOverrides[outletId] ?? prod.sellingPrice;
      const lineSubtotal = round2((unitPrice + addonPriceTotal) * qty);

      preparedItems.push({
        product: prod,
        quantity: qty,
        addons: selectedAddons,
        includeOptionalSugar,
        unitSellingPrice: unitPrice,
        lineSubtotal,
        ingredientConsumption: lineConsumption,
      });
    }

    // Atomic pre-check: ensure ALL aggregated non-expired stock is available before mutating any lot
    for (const [ingCode, totalNeed] of requiredByIngredient.entries()) {
      const avail = this.getAvailableQty(store, outletId, ingCode, nowMs);
      if (avail + 0.0001 < totalNeed) {
        const ing = store.ingredients.find((i) => i.code === ingCode);
        const expiredBlocked = this.getExpiredBlockedLots(store, outletId, nowMs).filter(
          (l) => l.ingredientCode === ingCode
        ).length;
        throw new Error(
          `Cannot complete order: insufficient non-expired stock for ${ing?.name || ingCode} (need ${totalNeed} ${
            ing?.baseUnit || ''
          }, available ${avail}${expiredBlocked > 0 ? `, ${expiredBlocked} expired lot(s) blocked` : ''}).`
        );
      }
    }

    store.nextOrderSeq += 1;
    const orderId = `FAL-ORD-${store.nextOrderSeq}`;
    const kotNumber = `KOT-${store.nextOrderSeq}`;

    // Execute deductions per line item & compute exact FIFO recipe costs
    const orderItems: FaloodaOrderItem[] = [];
    let grandRecipeCost = 0;
    let allItemsCosted = true;

    for (const item of preparedItems) {
      let itemCostSum = 0;
      let itemHasAllCosts = true;

      for (const c of item.ingredientConsumption) {
        const res = this.deductStockFefoWithFifoCost(store, {
          outletId,
          ingredientCode: c.code,
          qtyBase: c.qty,
          ledgerType: 'sale_deduct',
          referenceId: orderId,
          actorName: params.cashierName,
          note: `${kotNumber} · ${item.quantity}x ${item.product.sku} (${params.serviceMode})`,
          nowMs,
        });
        if (res.fifoCost === null) {
          itemHasAllCosts = false;
          allItemsCosted = false;
        } else {
          itemCostSum += res.fifoCost;
        }
      }

      const overhead = (store.config.allocatedOverheadPerServing || 0) * item.quantity;
      const lineCost = itemHasAllCosts ? round2(itemCostSum + overhead) : null;
      if (lineCost !== null) grandRecipeCost += lineCost;

      orderItems.push({
        sku: item.product.sku,
        name: item.product.name,
        tamilName: item.product.tamilName,
        quantity: item.quantity,
        unitSellingPrice: item.unitSellingPrice,
        addons: item.addons.map((a) => ({
          code: a.code,
          name: a.name,
          priceDelta: a.priceDelta,
        })),
        includeOptionalSugar: item.includeOptionalSugar,
        lineSubtotal: item.lineSubtotal,
        estimatedRecipeCost: lineCost,
        recipeVersion: item.product.recipeVersion,
      });
    }

    // GST inclusive pricing (Indian café standard: sellingPrice is menu price inclusive of GST)
    const grandTotal = round2(orderItems.reduce((sum, i) => sum + i.lineSubtotal, 0));
    const subtotal = round2(grandTotal / (1 + taxPct / 100));
    const taxAmount = round2(grandTotal - subtotal);
    const totalRecipeCost = allItemsCosted ? round2(grandRecipeCost) : null;
    const grossProfit = totalRecipeCost !== null ? round2(subtotal - totalRecipeCost) : null;

    const order: FaloodaOrder = {
      orderId,
      kotNumber,
      idempotencyKey,
      outletId,
      serviceMode: params.serviceMode,
      paymentMethod: params.paymentMethod,
      customerName: params.customerName?.trim() || 'Walk-in Guest',
      customerPhone: params.customerPhone?.trim() || '',
      cashierName: params.cashierName,
      status: 'NEW',
      items: orderItems,
      subtotal,
      taxPct,
      taxAmount,
      grandTotal,
      totalRecipeCost,
      grossProfit,
      createdAt: nowIso,
      preparingAt: null,
      readyAt: null,
      servedAt: null,
      prepDurationSeconds: null,
      cancelledOrRefundedAt: null,
      cancellationReason: null,
      stockRestoredOnCancel: false,
      offlineCreatedAt: params.offlineCreatedAt || null,
      deviceId: params.deviceId || null,
    };

    store.orders.unshift(order);
    this.persist();
    return { order, duplicateReplayed: false };
  }

  /** Advance KOT preparation lifecycle: NEW -> PREPARING -> READY -> SERVED */
  public updateOrderStatus(
    restaurantId: number,
    orderId: string,
    nextStatus: 'PREPARING' | 'READY' | 'SERVED',
    nowMs = Date.now()
  ): FaloodaOrder {
    const store = this.getStore(restaurantId);
    const order = store.orders.find((o) => o.orderId === orderId);
    if (!order) throw new Error(`Order ${orderId} not found.`);
    if (order.status === 'CANCELLED' || order.status === 'REFUNDED') {
      throw new Error(`Order ${orderId} is already ${order.status}.`);
    }

    const nowIso = new Date(nowMs).toISOString();
    order.status = nextStatus;
    if (nextStatus === 'PREPARING' && !order.preparingAt) {
      order.preparingAt = nowIso;
    }
    if (nextStatus === 'READY') {
      if (!order.preparingAt) order.preparingAt = order.createdAt;
      order.readyAt = nowIso;
      order.prepDurationSeconds = Math.max(
        1,
        Math.round((nowMs - Date.parse(order.preparingAt)) / 1000)
      );
    }
    if (nextStatus === 'SERVED') {
      order.servedAt = nowIso;
      if (!order.prepDurationSeconds) {
        const startMs = Date.parse(order.preparingAt || order.createdAt);
        order.prepDurationSeconds = Math.max(1, Math.round((nowMs - startMs) / 1000));
      }
    }

    this.persist();
    return order;
  }

  /**
   * Cancel or Refund order:
   * - If still NEW (not yet assembled), safely restores deducted stock back to outlet lots.
   * - If already PREPARING / READY / SERVED, NEVER resells leftover assembled Falooda -> logs food safety wastage instead!
   */
  public cancelOrRefundOrder(
    restaurantId: number,
    orderId: string,
    params: {
      mode: 'CANCELLED' | 'REFUNDED';
      reason: string;
      actorName: string;
      nowMs?: number;
    }
  ): FaloodaOrder {
    const store = this.getStore(restaurantId);
    const order = store.orders.find((o) => o.orderId === orderId);
    if (!order) throw new Error(`Order ${orderId} not found.`);
    if (order.status === 'CANCELLED' || order.status === 'REFUNDED') {
      return order;
    }

    const nowMs = params.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const wasNotYetPrepared = order.status === 'NEW';

    const saleLedgerEntries = store.inventoryLedger.filter(
      (e) => e.referenceId === order.orderId && e.type === 'sale_deduct'
    );

    if (wasNotYetPrepared) {
      // Restore unopened/unassembled stock back to original lots
      for (const entry of saleLedgerEntries) {
        const restoreQty = round4(Math.abs(entry.qtyDelta));
        const lot = store.stockLots.find((l) => l.lotId === entry.lotId);
        if (lot) {
          lot.remainingQty = round4(lot.remainingQty + restoreQty);
        }
        store.inventoryLedger.unshift({
          ledgerId: `RST-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          outletId: order.outletId,
          timestamp: nowIso,
          type: 'refund_restock',
          ingredientCode: entry.ingredientCode,
          lotId: entry.lotId,
          qtyDelta: restoreQty,
          unit: entry.unit,
          unitCost: entry.unitCost,
          totalCost: entry.totalCost !== null ? round2(Math.abs(entry.totalCost)) : null,
          referenceId: order.orderId,
          actorName: params.actorName,
          note: `Stock restored on pre-prep ${params.mode.toLowerCase()}: ${params.reason}`,
        });
      }
      order.stockRestoredOnCancel = true;
    } else {
      // Never resell leftover assembled Falooda -> record explicit wastage audit note
      store.inventoryLedger.unshift({
        ledgerId: `WST-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        outletId: order.outletId,
        timestamp: nowIso,
        type: 'wastage',
        ingredientCode: 'SF-SEV',
        lotId: null,
        qtyDelta: 0,
        unit: 'g',
        unitCost: null,
        totalCost: order.totalRecipeCost !== null ? round2(-order.totalRecipeCost) : null,
        referenceId: order.orderId,
        actorName: params.actorName,
        note: `Assembled Falooda disposed (never resold) after ${params.mode}: ${params.reason}`,
      });
      order.stockRestoredOnCancel = false;
    }

    order.status = params.mode;
    order.cancelledOrRefundedAt = nowIso;
    order.cancellationReason = params.reason.trim() || `${params.mode} by ${params.actorName}`;
    this.persist();
    return order;
  }

  /** SOP Staff Confirmation & Manager Verification */
  public recordSopSignoff(
    restaurantId: number,
    params: {
      outletId: string;
      sku: string;
      staffName: string;
      prepSecondsMeasured?: number | null;
      notes?: string;
    }
  ): FaloodaSopSignoff {
    const store = this.getStore(restaurantId);
    const prod = store.products.find((p) => p.sku === params.sku);
    if (!prod) throw new Error(`Product ${params.sku} not found.`);

    const signoff: FaloodaSopSignoff = {
      id: `SOP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      outletId: params.outletId || 'main',
      sku: prod.sku,
      childSopCode: prod.childSopCode,
      staffName: params.staffName.trim(),
      staffConfirmedAt: new Date().toISOString(),
      managerName: null,
      managerVerifiedAt: null,
      prepSecondsMeasured: params.prepSecondsMeasured ?? null,
      notes: params.notes?.trim() || '',
    };
    store.sopSignoffs.unshift(signoff);
    this.persist();
    return signoff;
  }

  public verifySopSignoff(
    restaurantId: number,
    signoffId: string,
    managerName: string
  ): FaloodaSopSignoff {
    const store = this.getStore(restaurantId);
    const rec = store.sopSignoffs.find((s) => s.id === signoffId);
    if (!rec) throw new Error('SOP sign-off record not found.');
    rec.managerName = managerName.trim();
    rec.managerVerifiedAt = new Date().toISOString();
    this.persist();
    return rec;
  }

  /** Hygiene Opening/Closing Checklist Submission */
  public submitHygieneChecklist(
    restaurantId: number,
    params: {
      outletId: string;
      shift: 'opening' | 'closing';
      staffName: string;
      entries: Array<{ code: string; checked: boolean; tempReadingC?: number | null; note?: string }>;
    }
  ): FaloodaHygieneLog {
    const store = this.getStore(restaurantId);
    const nowIso = new Date().toISOString();

    const evaluatedEntries = params.entries.map((e) => {
      const def = FALOODA_HYGIENE_CHECKLIST_ITEMS.find((i) => i.code === e.code);
      let tempOk = true;
      if (def?.requiresTempReading && typeof e.tempReadingC === 'number') {
        if (typeof def.minTempC === 'number' && e.tempReadingC < def.minTempC) tempOk = false;
        if (typeof def.maxTempC === 'number' && e.tempReadingC > def.maxTempC) tempOk = false;
      } else if (def?.requiresTempReading) {
        tempOk = false;
      }
      return {
        code: e.code,
        checked: Boolean(e.checked),
        tempReadingC: e.tempReadingC ?? null,
        compliant: Boolean(e.checked) && tempOk,
        note: e.note?.trim() || '',
      };
    });

    const log: FaloodaHygieneLog = {
      id: `HYG-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      outletId: params.outletId || 'main',
      dateKey: nowIso.slice(0, 10),
      shift: params.shift,
      staffName: params.staffName.trim(),
      submittedAt: nowIso,
      managerVerifiedBy: null,
      managerVerifiedAt: null,
      entries: evaluatedEntries,
      allCompliant: evaluatedEntries.length > 0 && evaluatedEntries.every((e) => e.compliant),
    };

    store.hygieneLogs.unshift(log);
    this.persist();
    return log;
  }

  public saveVisualInspection(
    restaurantId: number,
    record: Omit<FaloodaVisualInspectionRecord, 'id' | 'managerDecision' | 'managerName' | 'managerNote' | 'decidedAt'>
  ): FaloodaVisualInspectionRecord {
    const store = this.getStore(restaurantId);
    const full: FaloodaVisualInspectionRecord = {
      ...record,
      id: `QA-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      managerDecision: 'pending',
      managerName: null,
      managerNote: '',
      decidedAt: null,
    };
    store.visualInspections.unshift(full);
    this.persist();
    return full;
  }

  public decideVisualInspection(
    restaurantId: number,
    inspectionId: string,
    params: { decision: 'approved' | 'rejected'; managerName: string; note?: string }
  ): FaloodaVisualInspectionRecord {
    const store = this.getStore(restaurantId);
    const rec = store.visualInspections.find((v) => v.id === inspectionId);
    if (!rec) throw new Error('Visual inspection record not found.');
    rec.managerDecision = params.decision;
    rec.managerName = params.managerName.trim();
    rec.managerNote = params.note?.trim() || '';
    rec.decidedAt = new Date().toISOString();
    this.persist();
    return rec;
  }

  /** Build Performance Reports, Purchase Plan, Expiring Batches & Actual vs Expected Consumption */
  public buildPerformanceReport(
    restaurantId: number,
    outletId: string,
    nowMs = Date.now()
  ) {
    const store = this.getStore(restaurantId);
    const validOrders = store.orders.filter(
      (o) =>
        (outletId === 'all' || o.outletId === outletId) &&
        o.status !== 'CANCELLED' &&
        o.status !== 'REFUNDED'
    );

    const bySku = new Map<
      string,
      {
        sku: string;
        name: string;
        tamilName: string;
        qtySold: number;
        grossRevenue: number;
        netRevenue: number;
        recipeCost: number;
        hasAllCosts: boolean;
      }
    >();

    for (const p of store.products) {
      bySku.set(p.sku, {
        sku: p.sku,
        name: p.name,
        tamilName: p.tamilName,
        qtySold: 0,
        grossRevenue: 0,
        netRevenue: 0,
        recipeCost: 0,
        hasAllCosts: true,
      });
    }

    let totalQty = 0;
    let totalGrossRevenue = 0;
    let totalNetRevenue = 0;
    let totalRecipeCost = 0;
    let allOrdersCosted = true;
    const prepDurations: number[] = [];

    for (const o of validOrders) {
      totalGrossRevenue += o.grandTotal;
      totalNetRevenue += o.subtotal;
      if (o.totalRecipeCost !== null) {
        totalRecipeCost += o.totalRecipeCost;
      } else {
        allOrdersCosted = false;
      }
      if (typeof o.prepDurationSeconds === 'number' && o.prepDurationSeconds > 0) {
        prepDurations.push(o.prepDurationSeconds);
      }
      const taxFactor = 1 + (o.taxPct || 5) / 100;
      for (const item of o.items) {
        totalQty += item.quantity;
        const row = bySku.get(item.sku);
        if (row) {
          row.qtySold += item.quantity;
          row.grossRevenue = round2(row.grossRevenue + item.lineSubtotal);
          row.netRevenue = round2(row.netRevenue + item.lineSubtotal / taxFactor);
          if (item.estimatedRecipeCost !== null) {
            row.recipeCost = round2(row.recipeCost + item.estimatedRecipeCost);
          } else {
            row.hasAllCosts = false;
          }
        }
      }
    }

    const wastageEntries = store.inventoryLedger.filter(
      (e) => (outletId === 'all' || e.outletId === outletId) && e.type === 'wastage'
    );
    const wastageCost = round2(
      wastageEntries.reduce((sum, e) => sum + Math.abs(e.totalCost || 0), 0)
    );

    const activeOutletId = outletId === 'all' ? store.outlets[0]?.id || 'main' : outletId;
    const soonThresholdMs = nowMs + 24 * 3600_000;
    const expiringSoonLots = store.stockLots.filter(
      (l) =>
        (outletId === 'all' || l.outletId === outletId) &&
        l.remainingQty > 0.0001 &&
        Date.parse(l.expiresAt) > nowMs &&
        Date.parse(l.expiresAt) <= soonThresholdMs
    );
    const expiredLots = store.stockLots.filter(
      (l) =>
        (outletId === 'all' || l.outletId === outletId) &&
        l.remainingQty > 0.0001 &&
        Date.parse(l.expiresAt) <= nowMs
    );

    // Minimum stock alerts & Purchase plan
    const lowStockAlerts = store.ingredients
      .map((ing) => {
        const available = this.getAvailableQty(store, activeOutletId, ing.code, nowMs);
        const deficit = round2(Math.max(0, ing.minStockQty - available));
        const recommendedOrderQty = deficit > 0 ? round2(deficit + ing.minStockQty * 0.5) : 0;
        return {
          ingredientCode: ing.code,
          name: ing.name,
          kind: ing.kind,
          baseUnit: ing.baseUnit,
          availableQty: available,
          minStockQty: ing.minStockQty,
          deficit,
          recommendedOrderQty,
          estimatedPurchaseCost:
            ing.purchaseRatePerBaseUnit !== null && recommendedOrderQty > 0
              ? round2(ing.purchaseRatePerBaseUnit * recommendedOrderQty)
              : null,
          supplierName: ing.supplierName,
        };
      })
      .filter((a) => a.deficit > 0);

    // Actual vs Expected Consumption (from sales + wastage/reconciliation variances)
    const consumptionByIng = new Map<
      string,
      { expectedSoldQty: number; actualDeductedQty: number; wastageQty: number; unit: string; name: string }
    >();
    for (const e of store.inventoryLedger) {
      if (outletId !== 'all' && e.outletId !== outletId) continue;
      if (e.type !== 'sale_deduct' && e.type !== 'wastage' && e.type !== 'reconciliation') continue;
      const ing = store.ingredients.find((i) => i.code === e.ingredientCode);
      const cur = consumptionByIng.get(e.ingredientCode) || {
        expectedSoldQty: 0,
        actualDeductedQty: 0,
        wastageQty: 0,
        unit: e.unit,
        name: ing?.name || e.ingredientCode,
      };
      if (e.type === 'sale_deduct') {
        cur.expectedSoldQty = round2(cur.expectedSoldQty + Math.abs(e.qtyDelta));
        cur.actualDeductedQty = round2(cur.actualDeductedQty + Math.abs(e.qtyDelta));
      } else if (e.type === 'wastage') {
        cur.wastageQty = round2(cur.wastageQty + Math.abs(e.qtyDelta));
        cur.actualDeductedQty = round2(cur.actualDeductedQty + Math.abs(e.qtyDelta));
      } else if (e.type === 'reconciliation' && e.qtyDelta < 0) {
        cur.actualDeductedQty = round2(cur.actualDeductedQty + Math.abs(e.qtyDelta));
      }
      consumptionByIng.set(e.ingredientCode, cur);
    }

    const sopScoped = store.sopSignoffs.filter((s) => outletId === 'all' || s.outletId === outletId);
    const sopVerified = sopScoped.filter((s) => Boolean(s.managerVerifiedAt)).length;
    const hygScoped = store.hygieneLogs.filter((h) => outletId === 'all' || h.outletId === outletId);
    const hygCompliant = hygScoped.filter((h) => h.allCompliant).length;

    const outletPerformance = store.outlets.map((o) => {
      const oOrders = store.orders.filter(
        (ord) => ord.outletId === o.id && ord.status !== 'CANCELLED' && ord.status !== 'REFUNDED'
      );
      const rev = round2(oOrders.reduce((s, ord) => s + ord.grandTotal, 0));
      const qty = oOrders.reduce(
        (s, ord) => s + ord.items.reduce((is, it) => is + it.quantity, 0),
        0
      );
      return {
        outletId: o.id,
        outletName: o.name,
        city: o.city,
        ordersCount: oOrders.length,
        unitsSold: qty,
        grossRevenue: rev,
      };
    });

    const totalGrossProfit =
      allOrdersCosted && validOrders.length > 0
        ? round2(totalNetRevenue - totalRecipeCost)
        : null;
    const overallFoodCostPct =
      allOrdersCosted && totalNetRevenue > 0
        ? round2((totalRecipeCost / totalNetRevenue) * 100)
        : null;

    return {
      masterSopCode: FALOODA_MASTER_SOP_CODE,
      summary: {
        ordersCount: validOrders.length,
        totalUnitsSold: totalQty,
        totalGrossRevenue: round2(totalGrossRevenue),
        totalNetRevenue: round2(totalNetRevenue),
        totalRecipeCost: allOrdersCosted && validOrders.length > 0 ? round2(totalRecipeCost) : null,
        totalGrossProfit,
        overallFoodCostPct,
        wastageEntriesCount: wastageEntries.length,
        wastageCost,
        expiringSoonCount: expiringSoonLots.length,
        expiredBlockedCount: expiredLots.length,
        sopSignoffsTotal: sopScoped.length,
        sopManagerVerifiedCount: sopVerified,
        sopCompliancePct:
          sopScoped.length > 0 ? Math.round((sopVerified / sopScoped.length) * 100) : null,
        hygieneLogsTotal: hygScoped.length,
        hygieneCompliancePct:
          hygScoped.length > 0 ? Math.round((hygCompliant / hygScoped.length) * 100) : null,
        avgPrepTimeSeconds:
          prepDurations.length > 0
            ? Math.round(prepDurations.reduce((a, b) => a + b, 0) / prepDurations.length)
            : null,
      },
      skuPerformance: Array.from(bySku.values()).map((r) => ({
        ...r,
        grossProfit: r.hasAllCosts && r.qtySold > 0 ? round2(r.netRevenue - r.recipeCost) : null,
        foodCostPct:
          r.hasAllCosts && r.netRevenue > 0 ? round2((r.recipeCost / r.netRevenue) * 100) : null,
      })),
      lowStockAlerts,
      expiringSoonLots,
      expiredLots,
      actualVsExpectedConsumption: Array.from(consumptionByIng.entries()).map(([code, v]) => ({
        ingredientCode: code,
        ...v,
        varianceQty: round2(v.actualDeductedQty - v.expectedSoldQty),
      })),
      outletPerformance,
    };
  }
}

export const faloodaPosRepo = new FaloodaPosRepository();
