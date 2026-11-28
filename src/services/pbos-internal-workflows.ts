/**
 * Paanagam Business OS (PBOS) — Unified Internal Event & Workflow Engine
 *
 * Consolidates POS, Website, SOP, and Intelligence internal business flows inside the
 * single PBOS backend using authorized internal service calls instead of cross-app HTTP hops.
 *
 * Implements all 9 automatic PBOS workflows with idempotency, retry recovery, and offline sync:
 *   1. Confirmed payment        -> automatic authorized WhatsApp receipt
 *   2. New bill                 -> immediate business analytics update
 *   3. Published recipe         -> automatic approved BOM update & affected product cost recalc
 *   4. Inventory change         -> immediate Website product availability update
 *   5. Website order            -> automatic POS order creation
 *   6. POS order confirmation   -> immediate customer order status update
 *   7. Customer purchase        -> evaluate personalized loyalty rewards
 *   8. Customer inactivity      -> generate eligible win-back recommendations
 *   9. New review               -> automatic Gemini / deterministic sentiment analysis
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { DEFAULT_PBOS_OUTLET_ID } from '../lib/pbos-rbac.ts';
import {
  getActivePublicValayapattySnapshot,
  VERIFIED_CANONICAL_PUBLIC_MENU,
} from './public-landing-service.ts';
import { routeEcosystemEvent } from './data-routing-engine.ts';

export type PbosWorkflowKey =
  | 'payment_to_whatsapp_receipt'
  | 'bill_to_analytics'
  | 'recipe_to_bom_costing'
  | 'inventory_to_website_availability'
  | 'website_order_to_pos'
  | 'pos_confirmation_to_customer_status'
  | 'purchase_to_loyalty_rewards'
  | 'inactivity_to_winback'
  | 'review_to_sentiment_analysis';

export interface PbosWorkflowExecutionLog {
  executionId: string;
  workflow: PbosWorkflowKey;
  idempotencyKey: string;
  outletId: string;
  status: 'completed' | 'duplicate_blocked' | 'queued_retry' | 'failed';
  attempts: number;
  summary: string;
  relatedEntityId: string;
  executedAt: string;
  error?: string | null;
}

export interface PbosBillLineItem {
  sku: string;
  name: string;
  tamilName?: string;
  qty: number;
  unitPriceInr: number;
  gstRatePct: number;
  lineSubtotalInr: number;
  lineGstInr: number;
  lineTotalInr: number;
}

export interface PbosBillRecord {
  billId: string;
  billNumber: string;
  outletId: string;
  orderId: string | null;
  sourceChannel: 'pos_counter' | 'pos_offline' | 'website' | 'whatsapp';
  paymentMode: 'upi' | 'cash' | 'card' | 'split';
  paymentStatus: 'confirmed' | 'pending' | 'refunded';
  customerName: string;
  customerPhoneMasked: string;
  customerPhoneHash: string;
  whatsappOptIn: boolean;
  items: PbosBillLineItem[];
  subtotalInr: number;
  gstTotalInr: number;
  grandTotalInr: number;
  receiptToken: string;
  receiptQrPath: string;
  whatsappReceiptStatus: 'not_requested' | 'api_submitted' | 'queued_retry' | 'skipped_no_opt_in';
  idempotencyKey: string;
  createdByRole: string;
  createdAt: string;
  offlineCreatedAt?: string | null;
}

export interface PbosOrderRecord {
  orderId: string;
  orderNumber: string;
  outletId: string;
  sourceChannel: 'website' | 'pos_counter' | 'whatsapp';
  serviceMode: 'takeaway' | 'dine_in' | 'pickup';
  status: 'requested' | 'confirmed' | 'preparing' | 'ready' | 'completed' | 'cancelled';
  customerName: string;
  customerPhoneMasked: string;
  customerPhoneLast4: string;
  trackingToken: string;
  items: Array<{ sku: string; name: string; tamilName?: string; qty: number; unitPriceInr: number }>;
  totalInr: number;
  notes?: string;
  idempotencyKey: string;
  linkedPosOrderId: string;
  statusHistory: Array<{ status: string; at: string; note?: string }>;
  createdAt: string;
  updatedAt: string;
}

export interface PbosInventoryBatch {
  ingredientCode: string;
  ingredientName: string;
  unit: 'kg' | 'ltr' | 'pcs' | 'g' | 'ml';
  outletId: string;
  lots: Array<{
    lotId: string;
    quantity: number;
    unitCostInr: number;
    purchasedAt: string;
    expiryDate: string;
  }>;
  totalQuantity: number;
  reorderThreshold: number;
  affectedSkus: string[];
  updatedAt: string;
}

export interface PbosBomIngredient {
  ingredientCode: string;
  ingredientName: string;
  qtyPerUnit: number;
  unit: 'kg' | 'ltr' | 'pcs' | 'g' | 'ml';
  unitCostInr: number;
}

export interface PbosRecipeRecord {
  recipeId: string;
  sku: string;
  productName: string;
  tamilName: string;
  outletId: string;
  version: number;
  status: 'draft' | 'published';
  prepMinutes: number;
  yieldServings: number;
  sopStepsEn: string[];
  sopStepsTa: string[];
  trainingChecklist: string[];
  approvedImageUrl: string;
  bomIngredients: PbosBomIngredient[];
  calculatedUnitCostInr: number;
  sellingPriceInr: number;
  grossMarginPct: number;
  publishedAt: string;
}

export interface PbosMenuProductCatalogEntry {
  sku: string;
  name: string;
  tamilName: string;
  category: string;
  priceInr: number;
  unitCostInr: number;
  grossMarginPct: number;
  availability: 'in_stock' | 'low_stock' | 'sold_out';
  availableOnWebsite: boolean;
  descriptionEn: string;
  descriptionTa: string;
  isSignature: boolean;
  imageUrl: string;
  recipeId: string | null;
  recipeVersion: number;
  updatedAt: string;
}

export interface PbosLoyaltyCustomerProfile {
  customerKey: string;
  customerName: string;
  phoneMasked: string;
  whatsappOptIn: boolean;
  outletId: string;
  totalOrders: number;
  lifetimeSpendInr: number;
  loyaltyPoints: number;
  tier: 'bronze' | 'silver' | 'gold' | 'heritage_vip';
  activeRewards: Array<{
    rewardCode: string;
    title: string;
    discountInr: number;
    issuedAt: string;
    status: 'active' | 'redeemed';
  }>;
  lastPurchaseAt: string;
}

export interface PbosWinBackRecommendation {
  recommendationId: string;
  customerKey: string;
  customerName: string;
  phoneMasked: string;
  outletId: string;
  inactiveDays: number;
  recommendedOffer: string;
  channel: 'whatsapp' | 'sms_manual';
  eligible: boolean;
  generatedAt: string;
}

export interface PbosReviewSentimentRecord {
  reviewId: string;
  outletId: string;
  source: 'google' | 'website' | 'qr_feedback' | 'whatsapp';
  authorName: string;
  rating: number;
  reviewText: string;
  sentiment: 'positive' | 'neutral' | 'negative';
  sentimentScore: number;
  themes: string[];
  requiresEscalation: boolean;
  suggestedReplyEn: string;
  suggestedReplyTa: string;
  analyzedBy: 'gemini' | 'deterministic_fallback';
  analyzedAt: string;
}

export interface PbosShiftClosingRecord {
  shiftId: string;
  outletId: string;
  closedByRole: string;
  closedByName: string;
  shiftDate: string;
  declaredCashInr: number;
  expectedCashInr: number;
  upiTotalInr: number;
  cardTotalInr: number;
  varianceInr: number;
  billsCount: number;
  closedAt: string;
}

export interface PbosAnalyticsSnapshot {
  outletId: string;
  totalBills: number;
  confirmedRevenueInr: number;
  totalGstInr: number;
  averageTicketInr: number;
  cashSalesInr: number;
  upiSalesInr: number;
  cardSalesInr: number;
  websiteOrdersCount: number;
  posOrdersCount: number;
  topSellingItems: Array<{ sku: string; name: string; qtySold: number; revenueInr: number }>;
  lastUpdatedAt: string;
}

interface PbosStoreState {
  version: number;
  bills: PbosBillRecord[];
  orders: PbosOrderRecord[];
  inventory: PbosInventoryBatch[];
  recipes: PbosRecipeRecord[];
  catalog: PbosMenuProductCatalogEntry[];
  loyaltyCustomers: PbosLoyaltyCustomerProfile[];
  winBackRecommendations: PbosWinBackRecommendation[];
  reviews: PbosReviewSentimentRecord[];
  shiftClosings: PbosShiftClosingRecord[];
  workflowLogs: PbosWorkflowExecutionLog[];
  processedIdempotencyKeys: Record<string, string>;
  analyticsByOutlet: Record<string, PbosAnalyticsSnapshot>;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const PBOS_STORE_FILE = path.join(DATA_DIR, 'pbos-store.json');

function maskPhone(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 4) return '******';
  return `${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

function hashPhone(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  return crypto.createHash('sha256').update(digits || 'anonymous').digest('hex').slice(0, 16);
}

function createInitialCatalog(): PbosMenuProductCatalogEntry[] {
  const now = new Date().toISOString();
  return VERIFIED_CANONICAL_PUBLIC_MENU.map((item, idx) => {
    const sku = `PG-${String(idx + 1).padStart(3, '0')}`;
    const defaultCost = Math.round(item.priceInr * 0.38 * 100) / 100;
    const margin = Math.round(((item.priceInr - defaultCost) / Math.max(1, item.priceInr)) * 1000) / 10;
    return {
      sku,
      name: item.name,
      tamilName: item.tamilName,
      category:
        item.sectionKey === 'coffee_and_traditional_drinks'
          ? 'Coffee & Traditional Drinks'
          : 'Evening Family Snacks',
      priceInr: item.priceInr,
      unitCostInr: defaultCost,
      grossMarginPct: margin,
      availability: item.available ? 'in_stock' : 'sold_out',
      availableOnWebsite: item.available,
      descriptionEn: item.descriptionEn,
      descriptionTa: item.descriptionTa,
      isSignature: item.isSignature,
      imageUrl:
        item.imageUrl || '/src/assets/images/paanagam_filter_coffee_hero_1795826513499.jpg',
      recipeId: `RCP-${sku}`,
      recipeVersion: 1,
      updatedAt: now,
    };
  });
}

function createInitialInventory(catalog: PbosMenuProductCatalogEntry[]): PbosInventoryBatch[] {
  const now = new Date().toISOString();
  const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const nextMonth = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const drinkSkus = catalog
    .filter((c) => c.category === 'Coffee & Traditional Drinks')
    .map((c) => c.sku);
  const snackSkus = catalog
    .filter((c) => c.category !== 'Coffee & Traditional Drinks')
    .map((c) => c.sku);

  return [
    {
      ingredientCode: 'ING-COFFEE-DECOCTION',
      ingredientName: 'Kumbakonam Arabica Coffee Powder (80:20)',
      unit: 'kg',
      outletId: DEFAULT_PBOS_OUTLET_ID,
      lots: [
        {
          lotId: 'LOT-CF-01',
          quantity: 12,
          unitCostInr: 620,
          purchasedAt: now.slice(0, 10),
          expiryDate: nextMonth,
        },
      ],
      totalQuantity: 12,
      reorderThreshold: 3,
      affectedSkus: drinkSkus.slice(0, 2),
      updatedAt: now,
    },
    {
      ingredientCode: 'ING-PALM-JAGGERY',
      ingredientName: 'Karupatti (Natural Palm Jaggery)',
      unit: 'kg',
      outletId: DEFAULT_PBOS_OUTLET_ID,
      lots: [
        {
          lotId: 'LOT-KJ-01',
          quantity: 18,
          unitCostInr: 240,
          purchasedAt: now.slice(0, 10),
          expiryDate: nextMonth,
        },
      ],
      totalQuantity: 18,
      reorderThreshold: 4,
      affectedSkus: drinkSkus,
      updatedAt: now,
    },
    {
      ingredientCode: 'ING-FARM-MILK',
      ingredientName: 'Fresh Farm Cow Milk',
      unit: 'ltr',
      outletId: DEFAULT_PBOS_OUTLET_ID,
      lots: [
        {
          lotId: 'LOT-MK-01',
          quantity: 35,
          unitCostInr: 68,
          purchasedAt: now.slice(0, 10),
          expiryDate: nextWeek,
        },
      ],
      totalQuantity: 35,
      reorderThreshold: 10,
      affectedSkus: drinkSkus.slice(0, 3),
      updatedAt: now,
    },
    {
      ingredientCode: 'ING-SNACK-BATTER',
      ingredientName: 'Fresh Ground Gram Flour & Millet Snack Mix',
      unit: 'kg',
      outletId: DEFAULT_PBOS_OUTLET_ID,
      lots: [
        {
          lotId: 'LOT-SN-01',
          quantity: 15,
          unitCostInr: 145,
          purchasedAt: now.slice(0, 10),
          expiryDate: nextWeek,
        },
      ],
      totalQuantity: 15,
      reorderThreshold: 3,
      affectedSkus: snackSkus,
      updatedAt: now,
    },
  ];
}

function createInitialRecipes(catalog: PbosMenuProductCatalogEntry[]): PbosRecipeRecord[] {
  const now = new Date().toISOString();
  return catalog.slice(0, 4).map((item) => {
    const bom: PbosBomIngredient[] =
      item.category === 'Coffee & Traditional Drinks'
        ? [
            {
              ingredientCode: 'ING-COFFEE-DECOCTION',
              ingredientName: 'Kumbakonam Arabica Coffee Powder (80:20)',
              qtyPerUnit: 0.014,
              unit: 'kg',
              unitCostInr: 620,
            },
            {
              ingredientCode: 'ING-FARM-MILK',
              ingredientName: 'Fresh Farm Cow Milk',
              qtyPerUnit: 0.12,
              unit: 'ltr',
              unitCostInr: 68,
            },
            {
              ingredientCode: 'ING-PALM-JAGGERY',
              ingredientName: 'Karupatti (Natural Palm Jaggery)',
              qtyPerUnit: 0.015,
              unit: 'kg',
              unitCostInr: 240,
            },
          ]
        : [
            {
              ingredientCode: 'ING-SNACK-BATTER',
              ingredientName: 'Fresh Ground Gram Flour & Millet Snack Mix',
              qtyPerUnit: 0.12,
              unit: 'kg',
              unitCostInr: 145,
            },
          ];

    const unitCost =
      Math.round(bom.reduce((sum, b) => sum + b.qtyPerUnit * b.unitCostInr, 0) * 100) / 100;
    const margin =
      Math.round(((item.priceInr - unitCost) / Math.max(1, item.priceInr)) * 1000) / 10;

    return {
      recipeId: item.recipeId || `RCP-${item.sku}`,
      sku: item.sku,
      productName: item.name,
      tamilName: item.tamilName,
      outletId: DEFAULT_PBOS_OUTLET_ID,
      version: 1,
      status: 'published',
      prepMinutes: 4,
      yieldServings: 1,
      sopStepsEn: [
        'Verify clean brass davara-tumbler or serving platter before prep.',
        'Measure exact approved BOM portion using calibrated scoop.',
        'Serve piping hot within 90 seconds of preparation.',
      ],
      sopStepsTa: [
        'சுத்தமான பித்தளை தாவரா-டம்ளர் அல்லது தட்டை பரிசோதிக்கவும்.',
        'அங்கீகரிக்கப்பட்ட BOM அளவை துல்லியமாக அளக்கவும்.',
        'தயாரித்த 90 விநாடிகளுக்குள் சூடாக பரிமாறவும்.',
      ],
      trainingChecklist: [
        'Temperature verification (75°C+ for hot drinks)',
        'Food-grade hygiene gloves & hairnet check',
        'Zero-waste portion control verified',
      ],
      approvedImageUrl: item.imageUrl,
      bomIngredients: bom,
      calculatedUnitCostInr: unitCost,
      sellingPriceInr: item.priceInr,
      grossMarginPct: margin,
      publishedAt: now,
    };
  });
}

function createEmptyAnalytics(outletId: string): PbosAnalyticsSnapshot {
  return {
    outletId,
    totalBills: 0,
    confirmedRevenueInr: 0,
    totalGstInr: 0,
    averageTicketInr: 0,
    cashSalesInr: 0,
    upiSalesInr: 0,
    cardSalesInr: 0,
    websiteOrdersCount: 0,
    posOrdersCount: 0,
    topSellingItems: [],
    lastUpdatedAt: new Date().toISOString(),
  };
}

function buildDefaultState(): PbosStoreState {
  const catalog = createInitialCatalog();
  const inventory = createInitialInventory(catalog);
  const recipes = createInitialRecipes(catalog);
  // Sync recipe unit cost back to catalog
  for (const r of recipes) {
    const prod = catalog.find((c) => c.sku === r.sku);
    if (prod) {
      prod.unitCostInr = r.calculatedUnitCostInr;
      prod.grossMarginPct = r.grossMarginPct;
    }
  }
  return {
    version: 1,
    bills: [],
    orders: [],
    inventory,
    recipes,
    catalog,
    loyaltyCustomers: [],
    winBackRecommendations: [],
    reviews: [],
    shiftClosings: [],
    workflowLogs: [],
    processedIdempotencyKeys: {},
    analyticsByOutlet: {
      [DEFAULT_PBOS_OUTLET_ID]: createEmptyAnalytics(DEFAULT_PBOS_OUTLET_ID),
    },
  };
}

let cachedState: PbosStoreState | null = null;

function loadStore(): PbosStoreState {
  if (cachedState) return cachedState;
  try {
    if (fs.existsSync(PBOS_STORE_FILE)) {
      const raw = fs.readFileSync(PBOS_STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as PbosStoreState;
      if (parsed && Array.isArray(parsed.catalog) && parsed.catalog.length > 0) {
        cachedState = parsed;
        return cachedState;
      }
    }
  } catch {
    // Fall back to fresh initialized state if file is unreadable
  }
  cachedState = buildDefaultState();
  return cachedState;
}

function saveStore(state: PbosStoreState): void {
  cachedState = state;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(PBOS_STORE_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch {
    // Non-fatal in read-only or ephemeral test environments
  }
}

export function resetPbosStoreForTests(): void {
  cachedState = buildDefaultState();
}

function appendWorkflowLog(
  state: PbosStoreState,
  entry: Omit<PbosWorkflowExecutionLog, 'executionId' | 'executedAt'>
): PbosWorkflowExecutionLog {
  const log: PbosWorkflowExecutionLog = {
    executionId: `WF-${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
    executedAt: new Date().toISOString(),
    ...entry,
  };
  state.workflowLogs = [log, ...state.workflowLogs].slice(0, 250);
  return log;
}

function recomputeOutletAnalytics(state: PbosStoreState, outletId: string): PbosAnalyticsSnapshot {
  const outletBills = state.bills.filter(
    (b) => b.outletId === outletId && b.paymentStatus === 'confirmed'
  );
  const outletOrders = state.orders.filter((o) => o.outletId === outletId);

  let revenue = 0;
  let gst = 0;
  let cash = 0;
  let upi = 0;
  let card = 0;
  const itemAgg = new Map<string, { sku: string; name: string; qtySold: number; revenueInr: number }>();

  for (const bill of outletBills) {
    revenue += bill.grandTotalInr;
    gst += bill.gstTotalInr;
    if (bill.paymentMode === 'cash') cash += bill.grandTotalInr;
    else if (bill.paymentMode === 'upi') upi += bill.grandTotalInr;
    else if (bill.paymentMode === 'card') card += bill.grandTotalInr;
    else {
      upi += Math.round((bill.grandTotalInr / 2) * 100) / 100;
      cash += Math.round((bill.grandTotalInr / 2) * 100) / 100;
    }

    for (const line of bill.items) {
      const prev = itemAgg.get(line.sku) || {
        sku: line.sku,
        name: line.name,
        qtySold: 0,
        revenueInr: 0,
      };
      prev.qtySold += line.qty;
      prev.revenueInr = Math.round((prev.revenueInr + line.lineTotalInr) * 100) / 100;
      itemAgg.set(line.sku, prev);
    }
  }

  const snapshot: PbosAnalyticsSnapshot = {
    outletId,
    totalBills: outletBills.length,
    confirmedRevenueInr: Math.round(revenue * 100) / 100,
    totalGstInr: Math.round(gst * 100) / 100,
    averageTicketInr:
      outletBills.length > 0 ? Math.round((revenue / outletBills.length) * 100) / 100 : 0,
    cashSalesInr: Math.round(cash * 100) / 100,
    upiSalesInr: Math.round(upi * 100) / 100,
    cardSalesInr: Math.round(card * 100) / 100,
    websiteOrdersCount: outletOrders.filter((o) => o.sourceChannel === 'website').length,
    posOrdersCount: outletOrders.filter((o) => o.sourceChannel !== 'website').length,
    topSellingItems: Array.from(itemAgg.values())
      .sort((a, b) => b.revenueInr - a.revenueInr)
      .slice(0, 8),
    lastUpdatedAt: new Date().toISOString(),
  };

  state.analyticsByOutlet[outletId] = snapshot;
  return snapshot;
}

function evaluateLoyaltyForPurchase(
  state: PbosStoreState,
  bill: PbosBillRecord
): { profile: PbosLoyaltyCustomerProfile; rewardIssued: boolean } {
  const customerKey = `${bill.outletId}:${bill.customerPhoneHash}`;
  let profile = state.loyaltyCustomers.find((c) => c.customerKey === customerKey);
  const pointsEarned = Math.max(1, Math.floor(bill.grandTotalInr / 25));

  if (!profile) {
    profile = {
      customerKey,
      customerName: bill.customerName,
      phoneMasked: bill.customerPhoneMasked,
      whatsappOptIn: bill.whatsappOptIn,
      outletId: bill.outletId,
      totalOrders: 0,
      lifetimeSpendInr: 0,
      loyaltyPoints: 0,
      tier: 'bronze',
      activeRewards: [],
      lastPurchaseAt: bill.createdAt,
    };
    state.loyaltyCustomers.unshift(profile);
  }

  profile.totalOrders += 1;
  profile.lifetimeSpendInr = Math.round((profile.lifetimeSpendInr + bill.grandTotalInr) * 100) / 100;
  profile.loyaltyPoints += pointsEarned;
  profile.lastPurchaseAt = bill.createdAt;
  profile.whatsappOptIn = profile.whatsappOptIn || bill.whatsappOptIn;

  if (profile.lifetimeSpendInr >= 5000) profile.tier = 'heritage_vip';
  else if (profile.lifetimeSpendInr >= 2000) profile.tier = 'gold';
  else if (profile.lifetimeSpendInr >= 500) profile.tier = 'silver';
  else profile.tier = 'bronze';

  let rewardIssued = false;
  if (profile.loyaltyPoints >= 20 && profile.activeRewards.filter((r) => r.status === 'active').length < 3) {
    const rewardCode = `PG-LOY-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    profile.activeRewards.push({
      rewardCode,
      title: '₹30 Off Traditional Filter Coffee or Karupatti Drink',
      discountInr: 30,
      issuedAt: new Date().toISOString(),
      status: 'active',
    });
    profile.loyaltyPoints -= 20;
    rewardIssued = true;
  }

  return { profile, rewardIssued };
}

/**
 * Workflows #1, #2, #7:
 * Record a POS/Online bill with GST & QR receipt token, immediately update analytics,
 * trigger authorized WhatsApp receipt (when opted-in), and evaluate personalized loyalty rewards.
 */
export async function recordBillAndRunWorkflows(params: {
  outletId?: string;
  orderId?: string | null;
  sourceChannel?: 'pos_counter' | 'pos_offline' | 'website' | 'whatsapp';
  paymentMode: 'upi' | 'cash' | 'card' | 'split';
  paymentStatus?: 'confirmed' | 'pending';
  customerName?: string;
  customerPhone?: string;
  whatsappOptIn?: boolean;
  items: Array<{ sku: string; qty: number; unitPriceInr?: number; gstRatePct?: number }>;
  idempotencyKey?: string;
  createdByRole?: string;
  offlineCreatedAt?: string | null;
}): Promise<{
  duplicate: boolean;
  bill: PbosBillRecord;
  analytics: PbosAnalyticsSnapshot;
  loyaltyProfile: PbosLoyaltyCustomerProfile | null;
  rewardIssued: boolean;
  workflowsTriggered: PbosWorkflowExecutionLog[];
}> {
  const state = loadStore();
  const outletId = params.outletId || DEFAULT_PBOS_OUTLET_ID;
  const idempotencyKey =
    (params.idempotencyKey || '').trim() ||
    `bill:${outletId}:${Date.now()}:${crypto.randomBytes(4).toString('hex')}`;

  // Strict duplicate prevention
  const existingBillId = state.processedIdempotencyKeys[idempotencyKey];
  if (existingBillId) {
    const existingBill = state.bills.find((b) => b.billId === existingBillId);
    if (existingBill) {
      const dupLog = appendWorkflowLog(state, {
        workflow: 'bill_to_analytics',
        idempotencyKey,
        outletId,
        status: 'duplicate_blocked',
        attempts: 1,
        summary: `Duplicate bill suppressed for idempotencyKey=${idempotencyKey}`,
        relatedEntityId: existingBill.billId,
      });
      saveStore(state);
      return {
        duplicate: true,
        bill: existingBill,
        analytics: state.analyticsByOutlet[outletId] || recomputeOutletAnalytics(state, outletId),
        loyaltyProfile:
          state.loyaltyCustomers.find(
            (c) => c.customerKey === `${outletId}:${existingBill.customerPhoneHash}`
          ) || null,
        rewardIssued: false,
        workflowsTriggered: [dupLog],
      };
    }
  }

  if (!Array.isArray(params.items) || params.items.length === 0) {
    throw new Error('At least one bill line item is required.');
  }

  const lines: PbosBillLineItem[] = params.items.map((item) => {
    const qty = Math.max(1, Math.min(500, Math.floor(Number(item.qty || 1))));
    const catalogItem = state.catalog.find((c) => c.sku === item.sku);
    const unitPrice = Number.isFinite(Number(item.unitPriceInr))
      ? Math.max(0, Number(item.unitPriceInr))
      : catalogItem?.priceInr || 40;
    const gstRatePct = Number.isFinite(Number(item.gstRatePct))
      ? Math.max(0, Math.min(28, Number(item.gstRatePct)))
      : 5;
    const lineSubtotalInr = Math.round(unitPrice * qty * 100) / 100;
    const lineGstInr = Math.round(((lineSubtotalInr * gstRatePct) / 100) * 100) / 100;
    return {
      sku: item.sku,
      name: catalogItem?.name || item.sku,
      tamilName: catalogItem?.tamilName,
      qty,
      unitPriceInr: unitPrice,
      gstRatePct,
      lineSubtotalInr,
      lineGstInr,
      lineTotalInr: Math.round((lineSubtotalInr + lineGstInr) * 100) / 100,
    };
  });

  const subtotalInr = Math.round(lines.reduce((s, l) => s + l.lineSubtotalInr, 0) * 100) / 100;
  const gstTotalInr = Math.round(lines.reduce((s, l) => s + l.lineGstInr, 0) * 100) / 100;
  const grandTotalInr = Math.round((subtotalInr + gstTotalInr) * 100) / 100;
  const billId = `BILL-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const billNumber = `PG/${new Date().getFullYear()}/${String(state.bills.length + 1001)}`;
  const receiptToken = crypto.randomBytes(12).toString('hex');
  const paymentStatus = params.paymentStatus || 'confirmed';
  const whatsappOptIn = Boolean(params.whatsappOptIn);

  const bill: PbosBillRecord = {
    billId,
    billNumber,
    outletId,
    orderId: params.orderId || null,
    sourceChannel: params.sourceChannel || 'pos_counter',
    paymentMode: params.paymentMode,
    paymentStatus,
    customerName: String(params.customerName || 'Walk-in Guest').trim().slice(0, 120),
    customerPhoneMasked: maskPhone(params.customerPhone || ''),
    customerPhoneHash: hashPhone(params.customerPhone || ''),
    whatsappOptIn,
    items: lines,
    subtotalInr,
    gstTotalInr,
    grandTotalInr,
    receiptToken,
    receiptQrPath: `/receipt/${receiptToken}`,
    whatsappReceiptStatus: 'not_requested',
    idempotencyKey,
    createdByRole: params.createdByRole || 'cashier',
    createdAt: new Date().toISOString(),
    offlineCreatedAt: params.offlineCreatedAt || null,
  };

  state.bills.unshift(bill);
  state.processedIdempotencyKeys[idempotencyKey] = billId;

  const workflowsTriggered: PbosWorkflowExecutionLog[] = [];

  // Workflow #2: New bill -> Immediate Business Analytics update
  const analytics = recomputeOutletAnalytics(state, outletId);
  workflowsTriggered.push(
    appendWorkflowLog(state, {
      workflow: 'bill_to_analytics',
      idempotencyKey: `${idempotencyKey}:analytics`,
      outletId,
      status: 'completed',
      attempts: 1,
      summary: `Analytics updated immediately: ${analytics.totalBills} bills, ₹${analytics.confirmedRevenueInr.toFixed(2)} confirmed revenue.`,
      relatedEntityId: billId,
    })
  );

  // Workflow #1: Confirmed payment -> Automatic authorized WhatsApp receipt
  if (paymentStatus === 'confirmed') {
    if (whatsappOptIn && params.customerPhone) {
      try {
        await routeEcosystemEvent({
          authenticatedOrigin: 'pos',
          rawEnvelope: {
            eventId: `pbos-rcpt-${billId}`,
            eventType: 'payment.confirmed',
            originApp: 'pos',
            destinationApp: 'intelligence',
            outletId,
            timestamp: bill.createdAt,
            schemaVersion: '2026.1',
            idempotencyKey: `${idempotencyKey}:wa_receipt`,
            payload: {
              invoiceId: bill.billNumber,
              orderId: bill.orderId || bill.billId,
              customerPhone: params.customerPhone,
              customerConsent: true,
              amountInr: bill.grandTotalInr,
              receiptUrl: bill.receiptQrPath,
              paymentMode: bill.paymentMode,
            },
          },
        });
        bill.whatsappReceiptStatus = 'api_submitted';
        workflowsTriggered.push(
          appendWorkflowLog(state, {
            workflow: 'payment_to_whatsapp_receipt',
            idempotencyKey: `${idempotencyKey}:wa_receipt`,
            outletId,
            status: 'completed',
            attempts: 1,
            summary: `Authorized WhatsApp receipt routed for ${bill.billNumber} (${bill.customerPhoneMasked}).`,
            relatedEntityId: billId,
          })
        );
      } catch (err: any) {
        bill.whatsappReceiptStatus = 'queued_retry';
        workflowsTriggered.push(
          appendWorkflowLog(state, {
            workflow: 'payment_to_whatsapp_receipt',
            idempotencyKey: `${idempotencyKey}:wa_receipt`,
            outletId,
            status: 'queued_retry',
            attempts: 1,
            summary: `WhatsApp receipt queued for retry (${bill.billNumber}).`,
            relatedEntityId: billId,
            error: String(err?.message || 'Provider unavailable'),
          })
        );
      }
    } else {
      bill.whatsappReceiptStatus = 'skipped_no_opt_in';
      workflowsTriggered.push(
        appendWorkflowLog(state, {
          workflow: 'payment_to_whatsapp_receipt',
          idempotencyKey: `${idempotencyKey}:wa_receipt`,
          outletId,
          status: 'completed',
          attempts: 1,
          summary: `WhatsApp receipt skipped (customer consent/phone not provided); QR receipt active at ${bill.receiptQrPath}.`,
          relatedEntityId: billId,
        })
      );
    }
  }

  // Workflow #7: Customer purchase -> Evaluate personalized loyalty rewards
  let loyaltyProfile: PbosLoyaltyCustomerProfile | null = null;
  let rewardIssued = false;
  if (paymentStatus === 'confirmed' && params.customerPhone) {
    const evalResult = evaluateLoyaltyForPurchase(state, bill);
    loyaltyProfile = evalResult.profile;
    rewardIssued = evalResult.rewardIssued;
    workflowsTriggered.push(
      appendWorkflowLog(state, {
        workflow: 'purchase_to_loyalty_rewards',
        idempotencyKey: `${idempotencyKey}:loyalty`,
        outletId,
        status: 'completed',
        attempts: 1,
        summary: rewardIssued
          ? `Loyalty evaluated (${loyaltyProfile.tier}): new ₹30 reward voucher issued to ${loyaltyProfile.phoneMasked}.`
          : `Loyalty evaluated (${loyaltyProfile.tier}): ${loyaltyProfile.loyaltyPoints} pts balance.`,
        relatedEntityId: loyaltyProfile.customerKey,
      })
    );
  }

  saveStore(state);
  return {
    duplicate: false,
    bill,
    analytics,
    loyaltyProfile,
    rewardIssued,
    workflowsTriggered,
  };
}

/**
 * Offline POS Sync Recovery: replays offline-queued bills without duplicates or data loss.
 */
export async function syncOfflineBillsBatch(params: {
  outletId?: string;
  createdByRole?: string;
  offlineBills: Array<{
    idempotencyKey: string;
    offlineCreatedAt: string;
    paymentMode: 'upi' | 'cash' | 'card' | 'split';
    customerName?: string;
    customerPhone?: string;
    whatsappOptIn?: boolean;
    items: Array<{ sku: string; qty: number; unitPriceInr?: number; gstRatePct?: number }>;
  }>;
}): Promise<{
  syncedCount: number;
  duplicateSkippedCount: number;
  bills: PbosBillRecord[];
}> {
  let syncedCount = 0;
  let duplicateSkippedCount = 0;
  const bills: PbosBillRecord[] = [];

  for (const offlineBill of params.offlineBills) {
    const res = await recordBillAndRunWorkflows({
      outletId: params.outletId || DEFAULT_PBOS_OUTLET_ID,
      sourceChannel: 'pos_offline',
      paymentMode: offlineBill.paymentMode,
      paymentStatus: 'confirmed',
      customerName: offlineBill.customerName,
      customerPhone: offlineBill.customerPhone,
      whatsappOptIn: offlineBill.whatsappOptIn,
      items: offlineBill.items,
      idempotencyKey: offlineBill.idempotencyKey,
      createdByRole: params.createdByRole || 'cashier',
      offlineCreatedAt: offlineBill.offlineCreatedAt,
    });
    if (res.duplicate) duplicateSkippedCount += 1;
    else syncedCount += 1;
    bills.push(res.bill);
  }

  return { syncedCount, duplicateSkippedCount, bills };
}

/**
 * Workflow #3:
 * Published recipe -> automatically update approved BOM and recalculate affected product costs.
 */
export function publishRecipeAndRecalculateBom(params: {
  outletId?: string;
  sku: string;
  productName?: string;
  tamilName?: string;
  prepMinutes?: number;
  sopStepsEn?: string[];
  sopStepsTa?: string[];
  trainingChecklist?: string[];
  approvedImageUrl?: string;
  bomIngredients: PbosBomIngredient[];
}): {
  recipe: PbosRecipeRecord;
  updatedProduct: PbosMenuProductCatalogEntry | null;
  workflowLog: PbosWorkflowExecutionLog;
} {
  const state = loadStore();
  const outletId = params.outletId || DEFAULT_PBOS_OUTLET_ID;
  const now = new Date().toISOString();

  if (!Array.isArray(params.bomIngredients) || params.bomIngredients.length === 0) {
    throw new Error('Published recipe must include at least one BOM ingredient.');
  }

  const calculatedUnitCostInr =
    Math.round(
      params.bomIngredients.reduce(
        (sum, ing) => sum + Math.max(0, Number(ing.qtyPerUnit)) * Math.max(0, Number(ing.unitCostInr)),
        0
      ) * 100
    ) / 100;

  let product = state.catalog.find((c) => c.sku === params.sku) || null;
  const sellingPriceInr = product?.priceInr || 60;
  const grossMarginPct =
    Math.round(((sellingPriceInr - calculatedUnitCostInr) / Math.max(1, sellingPriceInr)) * 1000) / 10;

  let recipe = state.recipes.find((r) => r.sku === params.sku && r.outletId === outletId);
  if (recipe) {
    recipe.version += 1;
    recipe.status = 'published';
    recipe.bomIngredients = params.bomIngredients;
    recipe.calculatedUnitCostInr = calculatedUnitCostInr;
    recipe.sellingPriceInr = sellingPriceInr;
    recipe.grossMarginPct = grossMarginPct;
    if (params.prepMinutes) recipe.prepMinutes = params.prepMinutes;
    if (params.sopStepsEn?.length) recipe.sopStepsEn = params.sopStepsEn;
    if (params.sopStepsTa?.length) recipe.sopStepsTa = params.sopStepsTa;
    if (params.trainingChecklist?.length) recipe.trainingChecklist = params.trainingChecklist;
    if (params.approvedImageUrl) recipe.approvedImageUrl = params.approvedImageUrl;
    recipe.publishedAt = now;
  } else {
    recipe = {
      recipeId: `RCP-${params.sku}`,
      sku: params.sku,
      productName: params.productName || product?.name || params.sku,
      tamilName: params.tamilName || product?.tamilName || params.sku,
      outletId,
      version: 1,
      status: 'published',
      prepMinutes: params.prepMinutes || 5,
      yieldServings: 1,
      sopStepsEn: params.sopStepsEn || ['Prepare according to approved PBOS SOP standard.'],
      sopStepsTa: params.sopStepsTa || ['அங்கீகரிக்கப்பட்ட PBOS SOP தரத்தின்படி தயாரிக்கவும்.'],
      trainingChecklist: params.trainingChecklist || ['Hygiene & portion accuracy verified'],
      approvedImageUrl:
        params.approvedImageUrl ||
        product?.imageUrl ||
        '/src/assets/images/paanagam_filter_coffee_hero_1795826513499.jpg',
      bomIngredients: params.bomIngredients,
      calculatedUnitCostInr,
      sellingPriceInr,
      grossMarginPct,
      publishedAt: now,
    };
    state.recipes.unshift(recipe);
  }

  if (product) {
    product.unitCostInr = calculatedUnitCostInr;
    product.grossMarginPct = grossMarginPct;
    product.recipeId = recipe.recipeId;
    product.recipeVersion = recipe.version;
    product.updatedAt = now;
  }

  const workflowLog = appendWorkflowLog(state, {
    workflow: 'recipe_to_bom_costing',
    idempotencyKey: `recipe:${recipe.recipeId}:v${recipe.version}`,
    outletId,
    status: 'completed',
    attempts: 1,
    summary: `Published ${recipe.productName} v${recipe.version}; recalculated unit cost ₹${calculatedUnitCostInr.toFixed(2)} (margin ${grossMarginPct}%).`,
    relatedEntityId: recipe.recipeId,
  });

  saveStore(state);
  return { recipe, updatedProduct: product, workflowLog };
}

/**
 * Workflow #4:
 * Inventory change (FIFO lot purchase or deduction) -> immediate Website product availability update.
 */
export function adjustInventoryAndSyncWebsite(params: {
  outletId?: string;
  ingredientCode: string;
  quantityDelta: number;
  unitCostInr?: number;
  expiryDate?: string;
  lotId?: string;
}): {
  inventoryBatch: PbosInventoryBatch;
  updatedProducts: PbosMenuProductCatalogEntry[];
  workflowLog: PbosWorkflowExecutionLog;
} {
  const state = loadStore();
  const outletId = params.outletId || DEFAULT_PBOS_OUTLET_ID;
  const now = new Date().toISOString();

  const batch = state.inventory.find(
    (b) => b.ingredientCode === params.ingredientCode && b.outletId === outletId
  );
  if (!batch) {
    throw new Error(`Inventory ingredient '${params.ingredientCode}' not found for outlet '${outletId}'.`);
  }

  const delta = Number(params.quantityDelta || 0);
  if (delta > 0) {
    batch.lots.push({
      lotId: params.lotId || `LOT-${Date.now().toString().slice(-5)}`,
      quantity: delta,
      unitCostInr: Number(params.unitCostInr || batch.lots[0]?.unitCostInr || 100),
      purchasedAt: now.slice(0, 10),
      expiryDate: params.expiryDate || new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    });
  } else if (delta < 0) {
    // FIFO deduction: oldest expiry first
    let remainingToDeduct = Math.abs(delta);
    batch.lots.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
    for (const lot of batch.lots) {
      if (remainingToDeduct <= 0) break;
      const take = Math.min(lot.quantity, remainingToDeduct);
      lot.quantity = Math.round((lot.quantity - take) * 1000) / 1000;
      remainingToDeduct = Math.round((remainingToDeduct - take) * 1000) / 1000;
    }
    batch.lots = batch.lots.filter((l) => l.quantity > 0);
  }

  batch.totalQuantity =
    Math.round(batch.lots.reduce((sum, l) => sum + l.quantity, 0) * 1000) / 1000;
  batch.updatedAt = now;

  const nextAvailability: 'in_stock' | 'low_stock' | 'sold_out' =
    batch.totalQuantity <= 0
      ? 'sold_out'
      : batch.totalQuantity <= batch.reorderThreshold
        ? 'low_stock'
        : 'in_stock';

  const updatedProducts: PbosMenuProductCatalogEntry[] = [];
  for (const sku of batch.affectedSkus) {
    const product = state.catalog.find((c) => c.sku === sku);
    if (product) {
      product.availability = nextAvailability;
      product.availableOnWebsite = nextAvailability !== 'sold_out';
      product.updatedAt = now;
      updatedProducts.push(product);
    }
  }

  const workflowLog = appendWorkflowLog(state, {
    workflow: 'inventory_to_website_availability',
    idempotencyKey: `inv:${batch.ingredientCode}:${batch.totalQuantity}:${Date.now()}`,
    outletId,
    status: 'completed',
    attempts: 1,
    summary: `Inventory ${batch.ingredientName} updated to ${batch.totalQuantity} ${batch.unit}; Website availability synced (${nextAvailability}) for ${updatedProducts.length} menu item(s).`,
    relatedEntityId: batch.ingredientCode,
  });

  saveStore(state);
  return { inventoryBatch: batch, updatedProducts, workflowLog };
}

/**
 * Workflow #5:
 * Website order -> automatically create linked POS order in the live POS/KDS queue.
 */
export function submitPublicWebsiteOrder(params: {
  outletId?: string;
  customerName: string;
  customerPhone: string;
  serviceMode?: 'takeaway' | 'dine_in' | 'pickup';
  notes?: string;
  items: Array<{ sku: string; qty: number }>;
  idempotencyKey?: string;
}): {
  duplicate: boolean;
  order: PbosOrderRecord;
  workflowLog: PbosWorkflowExecutionLog;
} {
  const state = loadStore();
  const outletId = params.outletId || DEFAULT_PBOS_OUTLET_ID;
  const idempotencyKey =
    (params.idempotencyKey || '').trim() ||
    `weborder:${outletId}:${Date.now()}:${crypto.randomBytes(4).toString('hex')}`;

  const existingOrderId = state.processedIdempotencyKeys[idempotencyKey];
  if (existingOrderId) {
    const existing = state.orders.find((o) => o.orderId === existingOrderId);
    if (existing) {
      const dupLog = appendWorkflowLog(state, {
        workflow: 'website_order_to_pos',
        idempotencyKey,
        outletId,
        status: 'duplicate_blocked',
        attempts: 1,
        summary: `Duplicate website order blocked (${existing.orderNumber}).`,
        relatedEntityId: existing.orderId,
      });
      saveStore(state);
      return { duplicate: true, order: existing, workflowLog: dupLog };
    }
  }

  const cleanName = String(params.customerName || '').trim().slice(0, 100);
  const phoneDigits = String(params.customerPhone || '').replace(/\D/g, '');
  if (!cleanName || phoneDigits.length < 8) {
    throw new Error('Customer name and a valid mobile number are required.');
  }
  if (!Array.isArray(params.items) || params.items.length === 0) {
    throw new Error('Order must contain at least one available menu item.');
  }

  const resolvedItems = params.items.map((reqItem) => {
    const prod = state.catalog.find((c) => c.sku === reqItem.sku);
    if (!prod) {
      throw new Error(`Menu item '${reqItem.sku}' does not exist.`);
    }
    if (!prod.availableOnWebsite || prod.availability === 'sold_out') {
      throw new Error(`'${prod.name}' is currently sold out on the live menu.`);
    }
    const qty = Math.max(1, Math.min(50, Math.floor(Number(reqItem.qty || 1))));
    return {
      sku: prod.sku,
      name: prod.name,
      tamilName: prod.tamilName,
      qty,
      unitPriceInr: prod.priceInr,
    };
  });

  const totalInr =
    Math.round(resolvedItems.reduce((sum, i) => sum + i.unitPriceInr * i.qty, 0) * 100) / 100;
  const now = new Date().toISOString();
  const orderId = `ORD-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const orderNumber = `WEB-${String(state.orders.length + 501)}`;
  const linkedPosOrderId = `POS-${orderNumber}`;
  const trackingToken = crypto.randomBytes(8).toString('hex');

  const order: PbosOrderRecord = {
    orderId,
    orderNumber,
    outletId,
    sourceChannel: 'website',
    serviceMode: params.serviceMode || 'pickup',
    status: 'requested',
    customerName: cleanName,
    customerPhoneMasked: maskPhone(phoneDigits),
    customerPhoneLast4: phoneDigits.slice(-4),
    trackingToken,
    items: resolvedItems,
    totalInr,
    notes: String(params.notes || '').trim().slice(0, 300) || undefined,
    idempotencyKey,
    linkedPosOrderId,
    statusHistory: [{ status: 'requested', at: now, note: 'Submitted from Paanagam Website and queued in POS.' }],
    createdAt: now,
    updatedAt: now,
  };

  state.orders.unshift(order);
  state.processedIdempotencyKeys[idempotencyKey] = orderId;
  recomputeOutletAnalytics(state, outletId);

  const workflowLog = appendWorkflowLog(state, {
    workflow: 'website_order_to_pos',
    idempotencyKey,
    outletId,
    status: 'completed',
    attempts: 1,
    summary: `Website order ${order.orderNumber} (₹${order.totalInr}) automatically created in POS queue as ${linkedPosOrderId}.`,
    relatedEntityId: orderId,
  });

  saveStore(state);
  return { duplicate: false, order, workflowLog };
}

/**
 * Workflow #6:
 * POS order confirmation / status update -> immediate customer order status update.
 */
export function updatePosOrderStatus(params: {
  orderId: string;
  nextStatus: 'confirmed' | 'preparing' | 'ready' | 'completed' | 'cancelled';
  note?: string;
}): {
  order: PbosOrderRecord;
  workflowLog: PbosWorkflowExecutionLog;
} {
  const state = loadStore();
  const order = state.orders.find((o) => o.orderId === params.orderId);
  if (!order) {
    throw new Error(`Order '${params.orderId}' not found.`);
  }
  const now = new Date().toISOString();
  order.status = params.nextStatus;
  order.updatedAt = now;
  order.statusHistory.push({
    status: params.nextStatus,
    at: now,
    note: params.note || `Updated to ${params.nextStatus} in PBOS POS/KDS.`,
  });

  const workflowLog = appendWorkflowLog(state, {
    workflow: 'pos_confirmation_to_customer_status',
    idempotencyKey: `order-status:${order.orderId}:${params.nextStatus}:${now}`,
    outletId: order.outletId,
    status: 'completed',
    attempts: 1,
    summary: `POS status for ${order.orderNumber} updated to '${params.nextStatus}'; customer live tracking updated immediately.`,
    relatedEntityId: order.orderId,
  });

  saveStore(state);
  return { order, workflowLog };
}

/**
 * Workflow #8:
 * Customer inactivity -> generate eligible win-back recommendations.
 */
export function evaluateInactiveCustomersForWinBack(params?: {
  outletId?: string;
  inactivityThresholdDays?: number;
  referenceTimeMs?: number;
}): {
  recommendations: PbosWinBackRecommendation[];
  workflowLog: PbosWorkflowExecutionLog;
} {
  const state = loadStore();
  const outletId = params?.outletId || DEFAULT_PBOS_OUTLET_ID;
  const thresholdDays = Math.max(1, Number(params?.inactivityThresholdDays || 21));
  const nowMs = params?.referenceTimeMs || Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const generated: PbosWinBackRecommendation[] = [];
  for (const customer of state.loyaltyCustomers.filter((c) => c.outletId === outletId)) {
    const lastMs = Date.parse(customer.lastPurchaseAt);
    if (Number.isNaN(lastMs)) continue;
    const inactiveDays = Math.floor((nowMs - lastMs) / 86400000);
    if (inactiveDays >= thresholdDays) {
      const rec: PbosWinBackRecommendation = {
        recommendationId: `WB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        customerKey: customer.customerKey,
        customerName: customer.customerName,
        phoneMasked: customer.phoneMasked,
        outletId,
        inactiveDays,
        recommendedOffer:
          customer.tier === 'gold' || customer.tier === 'heritage_vip'
            ? 'Complimentary Karupatti Sukku Coffee with evening family snack combo'
            : '15% Welcome-Back Reward on Paanagam Signature Filter Coffee',
        channel: customer.whatsappOptIn ? 'whatsapp' : 'sms_manual',
        eligible: true,
        generatedAt: nowIso,
      };
      generated.push(rec);
    }
  }

  state.winBackRecommendations = [
    ...generated,
    ...state.winBackRecommendations.filter(
      (existing) => !generated.some((g) => g.customerKey === existing.customerKey)
    ),
  ].slice(0, 100);

  const workflowLog = appendWorkflowLog(state, {
    workflow: 'inactivity_to_winback',
    idempotencyKey: `winback:${outletId}:${nowIso.slice(0, 13)}`,
    outletId,
    status: 'completed',
    attempts: 1,
    summary: `Evaluated inactive customers (>=${thresholdDays}d): ${generated.length} eligible win-back recommendation(s) generated.`,
    relatedEntityId: outletId,
  });

  saveStore(state);
  return { recommendations: generated, workflowLog };
}

/**
 * Workflow #9:
 * New customer review -> automatic Gemini sentiment analysis (with deterministic fallback).
 */
export async function ingestReviewAndAnalyzeSentiment(params: {
  outletId?: string;
  source?: 'google' | 'website' | 'qr_feedback' | 'whatsapp';
  authorName: string;
  rating: number;
  reviewText: string;
  useGemini?: boolean;
}): Promise<{
  review: PbosReviewSentimentRecord;
  workflowLog: PbosWorkflowExecutionLog;
}> {
  const state = loadStore();
  const outletId = params.outletId || DEFAULT_PBOS_OUTLET_ID;
  const rating = Math.max(1, Math.min(5, Math.round(Number(params.rating || 5))));
  const text = String(params.reviewText || '').trim().slice(0, 1500);
  const lower = text.toLowerCase();

  let sentiment: 'positive' | 'neutral' | 'negative' =
    rating >= 4 ? 'positive' : rating === 3 ? 'neutral' : 'negative';
  let sentimentScore = rating >= 4 ? 0.85 : rating === 3 ? 0.5 : 0.18;
  const themes: string[] = [];
  if (/coffee|filter|karupatti|paanagam|drink|taste|fresh|delicious/.test(lower)) themes.push('taste_quality');
  if (/slow|wait|delay|late|cold/.test(lower)) themes.push('service_speed');
  if (/clean|hygiene|ambience|family|warm/.test(lower)) themes.push('ambience_hygiene');
  if (/price|expensive|value|affordable/.test(lower)) themes.push('value_pricing');
  if (themes.length === 0) themes.push('general_experience');

  let analyzedBy: 'gemini' | 'deterministic_fallback' = 'deterministic_fallback';
  let suggestedReplyEn =
    sentiment === 'positive'
      ? `Thank you ${params.authorName}! We are delighted you enjoyed Paanagam Café and look forward to welcoming you again.`
      : `Thank you for your feedback, ${params.authorName}. Our manager is reviewing your experience immediately to make this right.`;
  let suggestedReplyTa =
    sentiment === 'positive'
      ? `மிக்க நன்றி ${params.authorName}! பானகம் கஃபே சுவையை நீங்கள் ரசித்ததில் மகிழ்ச்சி. மீண்டும் வருக!`
      : `உங்கள் கருத்திற்கு நன்றி ${params.authorName}. எங்கள் மேலாளர் உடனடியாக இதனை கவனித்து சரிசெய்வார்.`;

  if (params.useGemini !== false && process.env.GEMINI_API_KEY) {
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const resp = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: `Analyze this café review JSON ONLY with keys sentiment (positive|neutral|negative), sentimentScore (0..1), themes (string[]), suggestedReplyEn (string), suggestedReplyTa (string). Rating: ${rating}/5. Review: "${text}"`,
      });
      const rawText = resp.text || '';
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (['positive', 'neutral', 'negative'].includes(parsed.sentiment)) {
          sentiment = parsed.sentiment;
        }
        if (typeof parsed.sentimentScore === 'number') {
          sentimentScore = Math.max(0, Math.min(1, parsed.sentimentScore));
        }
        if (typeof parsed.suggestedReplyEn === 'string' && parsed.suggestedReplyEn.trim()) {
          suggestedReplyEn = parsed.suggestedReplyEn.trim().slice(0, 400);
        }
        if (typeof parsed.suggestedReplyTa === 'string' && parsed.suggestedReplyTa.trim()) {
          suggestedReplyTa = parsed.suggestedReplyTa.trim().slice(0, 400);
        }
        analyzedBy = 'gemini';
      }
    } catch {
      // Keep deterministic analysis when Gemini is unreachable/unconfigured
    }
  }

  const reviewId = `REV-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const review: PbosReviewSentimentRecord = {
    reviewId,
    outletId,
    source: params.source || 'google',
    authorName: String(params.authorName || 'Guest').trim().slice(0, 100),
    rating,
    reviewText: text,
    sentiment,
    sentimentScore,
    themes,
    requiresEscalation: sentiment === 'negative' || rating <= 2,
    suggestedReplyEn,
    suggestedReplyTa,
    analyzedBy,
    analyzedAt: new Date().toISOString(),
  };

  state.reviews.unshift(review);

  const workflowLog = appendWorkflowLog(state, {
    workflow: 'review_to_sentiment_analysis',
    idempotencyKey: `review:${reviewId}`,
    outletId,
    status: 'completed',
    attempts: 1,
    summary: `Analyzed ${rating}★ review from ${review.authorName} as ${sentiment} (${analyzedBy}).`,
    relatedEntityId: reviewId,
  });

  saveStore(state);
  return { review, workflowLog };
}

/**
 * Staff Shift Closing — records blind cashier cash count and computes variance for management only.
 */
export function recordShiftClosing(params: {
  outletId?: string;
  closedByRole: string;
  closedByName: string;
  declaredCashInr: number;
}): PbosShiftClosingRecord {
  const state = loadStore();
  const outletId = params.outletId || DEFAULT_PBOS_OUTLET_ID;
  const analytics = state.analyticsByOutlet[outletId] || recomputeOutletAnalytics(state, outletId);
  const declared = Math.round(Math.max(0, Number(params.declaredCashInr || 0)) * 100) / 100;
  const expected = analytics.cashSalesInr;
  const record: PbosShiftClosingRecord = {
    shiftId: `SHIFT-${Date.now().toString().slice(-6)}`,
    outletId,
    closedByRole: params.closedByRole,
    closedByName: String(params.closedByName || 'Staff').trim().slice(0, 100),
    shiftDate: new Date().toISOString().slice(0, 10),
    declaredCashInr: declared,
    expectedCashInr: expected,
    upiTotalInr: analytics.upiSalesInr,
    cardTotalInr: analytics.cardSalesInr,
    varianceInr: Math.round((declared - expected) * 100) / 100,
    billsCount: analytics.totalBills,
    closedAt: new Date().toISOString(),
  };
  state.shiftClosings.unshift(record);
  saveStore(state);
  return record;
}

export function getPbosOperationalState(outletId = DEFAULT_PBOS_OUTLET_ID) {
  const state = loadStore();
  const analytics = state.analyticsByOutlet[outletId] || recomputeOutletAnalytics(state, outletId);
  return {
    outletId,
    catalog: state.catalog,
    bills: state.bills.filter((b) => b.outletId === outletId),
    orders: state.orders.filter((o) => o.outletId === outletId),
    inventory: state.inventory.filter((i) => i.outletId === outletId),
    recipes: state.recipes.filter((r) => r.outletId === outletId),
    loyaltyCustomers: state.loyaltyCustomers.filter((c) => c.outletId === outletId),
    winBackRecommendations: state.winBackRecommendations.filter((w) => w.outletId === outletId),
    reviews: state.reviews.filter((r) => r.outletId === outletId),
    shiftClosings: state.shiftClosings.filter((s) => s.outletId === outletId),
    workflowLogs: state.workflowLogs.filter((l) => l.outletId === outletId),
    analytics,
  };
}

/**
 * Strictly sanitized public Website storefront payload (Tamil + English).
 * NEVER leaks unit costs, BOM formulas, margins, staff data, cash balances, or internal IDs.
 */
export function getPublicStorefrontPayload(outletId = DEFAULT_PBOS_OUTLET_ID) {
  const state = loadStore();
  const valayapattySnapshot = getActivePublicValayapattySnapshot();
  const sanitizedMenu = state.catalog.map((item) => ({
    sku: item.sku,
    name: item.name,
    tamilName: item.tamilName,
    category: item.category,
    priceInr: item.priceInr,
    availability: item.availability,
    availableOnWebsite: item.availableOnWebsite,
    descriptionEn: item.descriptionEn,
    descriptionTa: item.descriptionTa,
    isSignature: item.isSignature,
    imageUrl: item.imageUrl,
  }));

  const publicReviews = state.reviews
    .filter((r) => r.outletId === outletId && r.rating >= 4)
    .slice(0, 6)
    .map((r) => ({
      reviewId: r.reviewId,
      authorName: r.authorName,
      rating: r.rating,
      reviewText: r.reviewText,
      analyzedAt: r.analyzedAt,
    }));

  return {
    ok: true,
    outletId,
    brand: {
      nameEn: 'Paanagam Café',
      nameTa: 'பானகம் கஃபே',
      taglineEn: 'Traditional Tamil Filter Coffee, Karupatti Drinks & Family Evening Snacks',
      taglineTa: 'பாரம்பரிய தமிழ் ஃபில்டர் காபி, கருப்பட்டி பானங்கள் & மாலை குடும்ப சிற்றுண்டிகள்',
      addressEn: valayapattySnapshot.profile.fullAddress,
      addressTa: valayapattySnapshot.profile.tamilAddress,
      phone: valayapattySnapshot.profile.phone,
      whatsappUrl: valayapattySnapshot.profile.whatsappUrl,
      openingHoursEn: valayapattySnapshot.profile.openingHoursDisplay,
      openingHoursTa: 'தினமும் காலை 6:00 மணி – இரவு 10:00 மணி',
      googleMapsDirectionsUrl: valayapattySnapshot.profile.googleMapsDirectionsUrl,
    },
    menu: sanitizedMenu,
    offers: [
      {
        id: 'OFFER-MORNING-COMBO',
        titleEn: 'Morning Heritage Coffee + Karupatti Panagam Duo',
        titleTa: 'காலை பாரம்பரிய ஃபில்டர் காபி + கருப்பட்டி பானகம் இணை',
        badgeEn: 'Save ₹15',
        badgeTa: '₹15 சேமிப்பு',
      },
      {
        id: 'OFFER-LOYALTY-MEMBER',
        titleEn: 'Earn 1 Heritage Point per ₹25 — Redeem ₹30 at 20 Points',
        titleTa: '₹25-க்கு 1 பாரம்பரிய புள்ளி — 20 புள்ளிகளில் ₹30 தள்ளுபடி',
        badgeEn: 'Loyalty Rewards',
        badgeTa: 'விசுவாச வெகுமதி',
      },
    ],
    gallery: [
      {
        url: '/src/assets/images/paanagam_filter_coffee_hero_1795826513499.jpg',
        captionEn: 'Fresh Brass Davara Filter Coffee',
        captionTa: 'பித்தளை தாவரா ஃபில்டர் காபி',
      },
      {
        url: '/src/assets/images/paanagam_heritage_beverages_1795826515194.jpg',
        captionEn: 'Traditional Karupatti & Paanagam Drinks',
        captionTa: 'பாரம்பரிய கருப்பட்டி & பானகம் பானங்கள்',
      },
      {
        url: '/src/assets/images/paanagam_evening_snacks_1795826516995.jpg',
        captionEn: 'Warm Evening Family Snacks',
        captionTa: 'சூடான மாலை குடும்ப சிற்றுண்டிகள்',
      },
    ],
    reviews: publicReviews,
    faqs: valayapattySnapshot.faqs,
    internalDataStripped: true,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Privacy-protected customer QR receipt lookup by unguessable receiptToken.
 */
export function getPrivacyProtectedReceipt(receiptToken: string) {
  const state = loadStore();
  const cleanToken = String(receiptToken || '').trim();
  if (!/^[a-f0-9]{16,64}$/i.test(cleanToken)) return null;
  const bill = state.bills.find((b) => b.receiptToken === cleanToken);
  if (!bill) return null;

  return {
    billNumber: bill.billNumber,
    outletId: bill.outletId,
    paymentMode: bill.paymentMode,
    paymentStatus: bill.paymentStatus,
    customerName: bill.customerName,
    customerPhoneMasked: bill.customerPhoneMasked,
    items: bill.items.map((l) => ({
      name: l.name,
      tamilName: l.tamilName,
      qty: l.qty,
      unitPriceInr: l.unitPriceInr,
      gstRatePct: l.gstRatePct,
      lineTotalInr: l.lineTotalInr,
    })),
    subtotalInr: bill.subtotalInr,
    gstTotalInr: bill.gstTotalInr,
    grandTotalInr: bill.grandTotalInr,
    issuedAt: bill.createdAt,
  };
}

/**
 * Privacy-protected customer order status lookup requiring matching trackingToken or phoneLast4.
 */
export function getPrivacyProtectedOrderStatus(
  orderId: string,
  verificationSecret: string
) {
  const state = loadStore();
  const order = state.orders.find((o) => o.orderId === orderId);
  if (!order) return null;
  const clean = String(verificationSecret || '').trim();
  const matchesToken = clean && clean === order.trackingToken;
  const matchesLast4 = clean && clean === order.customerPhoneLast4;
  if (!matchesToken && !matchesLast4) return null;

  return {
    orderId: order.orderId,
    orderNumber: order.orderNumber,
    status: order.status,
    serviceMode: order.serviceMode,
    customerName: order.customerName,
    customerPhoneMasked: order.customerPhoneMasked,
    items: order.items,
    totalInr: order.totalInr,
    statusHistory: order.statusHistory,
    updatedAt: order.updatedAt,
  };
}

export function seedInactiveCustomerForTest(params: {
  outletId?: string;
  customerName: string;
  customerPhone: string;
  whatsappOptIn: boolean;
  daysAgo: number;
  lifetimeSpendInr?: number;
}): PbosLoyaltyCustomerProfile {
  const state = loadStore();
  const outletId = params.outletId || DEFAULT_PBOS_OUTLET_ID;
  const phoneHash = hashPhone(params.customerPhone);
  const customerKey = `${outletId}:${phoneHash}`;
  const lastPurchaseAt = new Date(Date.now() - params.daysAgo * 86400000).toISOString();
  const profile: PbosLoyaltyCustomerProfile = {
    customerKey,
    customerName: params.customerName,
    phoneMasked: maskPhone(params.customerPhone),
    whatsappOptIn: params.whatsappOptIn,
    outletId,
    totalOrders: 4,
    lifetimeSpendInr: params.lifetimeSpendInr || 1200,
    loyaltyPoints: 12,
    tier: 'silver',
    activeRewards: [],
    lastPurchaseAt,
  };
  state.loyaltyCustomers = [
    profile,
    ...state.loyaltyCustomers.filter((c) => c.customerKey !== customerKey),
  ];
  saveStore(state);
  return profile;
}
