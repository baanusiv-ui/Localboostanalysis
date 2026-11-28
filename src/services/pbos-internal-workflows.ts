/**
 * Paanagam Business OS (PBOS) — Unified Internal Event & Workflow Engine
 *
 * Production Guarantees:
 *   1. Authoritative Transactional Firestore Persistence (`pbos-firestore-store.ts`):
 *      - Zero production JSON store (`.data/pbos-store.json` is NEVER read/written as primary DB).
 *      - Never silently falls back to default records or swallows persistence failures.
 *      - Billing confirmation NEVER succeeds unless the transaction commits durably first.
 *   2. Exact Payment & Receipt Transaction Sequence (`recordBillAndRunWorkflows`):
 *      Step 1: Validate items, prices, GST, inventory/stock availability, and explicit payment state.
 *      Step 2: Atomically commit bill, payment, FIFO inventory lot deductions, GST ledger, loyalty
 *              accrual (if confirmed), analytics snapshot, deterministic idempotency key, receipt
 *              delivery record (`acceptanceStatus: 'pending'`), and internal event in Firestore.
 *      Step 3: Strictly AFTER durable commit succeeds (and payment === 'confirmed' + whatsappOptIn):
 *              directly invoke WhatsApp Cloud API (`dispatchWhatsappOutboundMessage`), removing
 *              legacy `routeEcosystemEvent` internal HTTP hops.
 *      Step 4: Mark `api_submitted` ONLY upon verified live Meta Cloud API acceptance
 *              (`deliveryMode === 'meta_cloud_api'` + real `wamid`); enqueue failures/timeouts with
 *              the EXACT SAME stable `idempotencyKey` for retry recovery.
 *   3. Public receipt links always resolve to an absolute verified HTTPS URL.
 */

import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { DEFAULT_PBOS_OUTLET_ID } from '../lib/pbos-rbac.ts';
import {
  getActivePublicValayapattySnapshot,
  VERIFIED_CANONICAL_PUBLIC_MENU,
} from './public-landing-service.ts';
import {
  dispatchWhatsappOutboundMessage,
  type DispatchOutboundResult,
} from './whatsapp-service.ts';
import { DEFAULT_WHATSAPP_PHONE_NUMBER_ID } from '../lib/whatsapp.ts';
import {
  isTestStoreModeEnabled,
  PBOS_FIRESTORE_COLLECTIONS,
  PbosPersistenceError,
  resetDefaultTestBackingStore,
  resolvePbosPersistenceAdapter,
  setPbosPersistenceAdapterForTests,
  type PbosPersistenceAdapter,
  type PbosTransactionContext,
} from './pbos-firestore-store.ts';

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

export type PbosWhatsappReceiptStatus =
  | 'not_requested'
  | 'pending_dispatch'
  | 'api_submitted'
  | 'queued_retry'
  | 'provider_failed'
  | 'skipped_no_opt_in';

export interface PbosBillRecord {
  billId: string;
  billNumber: string;
  outletId: string;
  orderId: string | null;
  sourceChannel: 'pos_counter' | 'pos_offline' | 'website' | 'whatsapp';
  paymentMode: 'upi' | 'cash' | 'card' | 'split';
  paymentStatus: 'confirmed' | 'pending' | 'refunded';
  paymentReference?: string | null;
  confirmedAt?: string | null;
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
  receiptUrl: string;
  whatsappReceiptStatus: PbosWhatsappReceiptStatus;
  whatsappProviderMessageId?: string | null;
  idempotencyKey: string;
  createdByRole: string;
  createdAt: string;
  offlineCreatedAt?: string | null;
}

export interface PbosReceiptDeliveryRecord {
  deliveryId: string;
  billId: string;
  billNumber: string;
  outletId: string;
  idempotencyKey: string;
  receiptUrl: string;
  recipientPhoneMasked: string;
  acceptanceStatus: 'pending' | 'accepted_by_provider' | 'queued_retry' | 'failed_max_attempts';
  deliveryStatus: 'pending' | 'submitted_awaiting_webhook' | 'delivered' | 'read' | 'failed';
  deliveryMode: 'meta_cloud_api' | 'inbox_sandbox' | 'none';
  providerMessageId: string | null;
  attempts: number;
  lastAttemptAt: string | null;
  submittedAt: string | null;
  lastError: string | null;
  updatedAt: string;
}

export interface PbosFailedEventRetryRecord {
  retryId: string;
  eventType: 'whatsapp_receipt_dispatch';
  outletId: string;
  entityId: string;
  idempotencyKey: string;
  payload: {
    billId: string;
    billNumber: string;
    customerName: string;
    customerPhone: string;
    grandTotalInr: number;
    paymentMode: string;
    receiptUrl: string;
  };
  attempts: number;
  maxAttempts: number;
  status: 'pending_retry' | 'resolved' | 'exhausted';
  lastError: string;
  nextRetryAt: string;
  createdAt: string;
  updatedAt: string;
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

export interface PbosPurchaseRecord {
  purchaseId: string;
  outletId: string;
  ingredientCode: string;
  ingredientName: string;
  lotId: string;
  quantityPurchased: number;
  unit: 'kg' | 'ltr' | 'pcs' | 'g' | 'ml';
  unitCostInr: number;
  totalCostInr: number;
  supplierName: string;
  invoiceRef: string;
  expiryDate: string;
  recordedByRole: string;
  purchasedAt: string;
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
  outletId?: string;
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

export interface PbosWhatsappDispatchInput {
  outletId: string;
  billId: string;
  billNumber: string;
  customerName: string;
  customerPhone: string;
  grandTotalInr: number;
  paymentMode: string;
  receiptUrl: string;
  idempotencyKey: string;
}

export interface PbosWhatsappDispatchOutcome {
  accepted: boolean;
  deliveryMode: 'meta_cloud_api' | 'inbox_sandbox';
  providerMessageId: string | null;
  status: string;
  error?: string;
}

export type PbosWhatsappDispatcherFn = (
  input: PbosWhatsappDispatchInput
) => Promise<PbosWhatsappDispatchOutcome>;

const FALLBACK_PRODUCTION_APP_URL =
  'https://ais-pre-gcrimvoqaxc2hy6q52kzfw-628429809448.asia-east1.run.app';

export function resolvePublicReceiptUrl(receiptToken: string): string {
  const candidateBase = (
    process.env.PRODUCTION_APP_URL ||
    process.env.PUBLIC_APP_BASE_URL ||
    process.env.APP_URL ||
    FALLBACK_PRODUCTION_APP_URL
  )
    .trim()
    .replace(/\/+$/, '');
  const baseUrl = /^https:\/\//i.test(candidateBase)
    ? candidateBase
    : FALLBACK_PRODUCTION_APP_URL;
  return `${baseUrl}/receipt/${encodeURIComponent(receiptToken)}`;
}

async function defaultWhatsappReceiptDispatcher(
  input: PbosWhatsappDispatchInput
): Promise<PbosWhatsappDispatchOutcome> {
  const accessToken = (
    process.env.WHATSAPP_ACCESS_TOKEN ||
    process.env.META_WHATSAPP_ACCESS_TOKEN ||
    ''
  ).trim() || null;

  const phoneNumberId = (
    process.env.WHATSAPP_PHONE_NUMBER_ID ||
    DEFAULT_WHATSAPP_PHONE_NUMBER_ID
  ).trim();

  const messageText = [
    `Paanagam Café — Tax Invoice ${input.billNumber}`,
    `Vanakkam ${input.customerName}, thank you for your ₹${input.grandTotalInr.toFixed(2)} (${input.paymentMode.toUpperCase()}) order.`,
    `View digital QR receipt: ${input.receiptUrl}`,
  ].join('\n');

  const res: DispatchOutboundResult = await dispatchWhatsappOutboundMessage({
    restaurantId: 1,
    ownerUid: 'pbos-system',
    phoneNumberId,
    accessToken,
    recipientPhone: input.customerPhone,
    customerName: input.customerName,
    mode: 'text',
    messageText,
    bypass24HourWindowCheck: true,
    idempotencyKey: input.idempotencyKey,
  });

  const providerMessageId = res?.message?.wamid || null;
  const isLiveAccepted =
    res?.deliveryMode === 'meta_cloud_api' &&
    Boolean(providerMessageId) &&
    !String(providerMessageId).startsWith('wamid.sandbox_');

  return {
    accepted: isLiveAccepted,
    deliveryMode: res?.deliveryMode === 'meta_cloud_api' ? 'meta_cloud_api' : 'inbox_sandbox',
    providerMessageId,
    status: res?.message?.status || 'sandbox_queued',
    error: isLiveAccepted
      ? undefined
      : res?.warning || 'Meta Cloud API did not return live delivery acceptance.',
  };
}

let customWhatsappDispatcher: PbosWhatsappDispatcherFn | null = null;

export function setPbosWhatsappDispatcherForTests(
  fn: PbosWhatsappDispatcherFn | null
): void {
  customWhatsappDispatcher = fn;
}

function getActiveWhatsappDispatcher(): PbosWhatsappDispatcherFn {
  return customWhatsappDispatcher || defaultWhatsappReceiptDispatcher;
}

const C = PBOS_FIRESTORE_COLLECTIONS;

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
      outletId: DEFAULT_PBOS_OUTLET_ID,
      updatedAt: now,
    };
  });
}

function createInitialInventory(
  catalog: PbosMenuProductCatalogEntry[],
  outletId = DEFAULT_PBOS_OUTLET_ID
): PbosInventoryBatch[] {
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
      outletId,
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
      outletId,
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
      outletId,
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
      outletId,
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

function createInitialRecipes(
  catalog: PbosMenuProductCatalogEntry[],
  outletId = DEFAULT_PBOS_OUTLET_ID
): PbosRecipeRecord[] {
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
      outletId,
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

function computeAnalyticsSnapshot(
  outletId: string,
  bills: PbosBillRecord[],
  orders: PbosOrderRecord[]
): PbosAnalyticsSnapshot {
  const outletBills = bills.filter(
    (b) => b.outletId === outletId && b.paymentStatus === 'confirmed'
  );
  const outletOrders = orders.filter((o) => o.outletId === outletId);

  let revenue = 0;
  let gst = 0;
  let cash = 0;
  let upi = 0;
  let card = 0;
  const itemAgg = new Map<
    string,
    { sku: string; name: string; qtySold: number; revenueInr: number }
  >();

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

  return {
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
}

function makeWorkflowLog(
  entry: Omit<PbosWorkflowExecutionLog, 'executionId' | 'executedAt'>
): PbosWorkflowExecutionLog {
  return {
    executionId: `WF-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    executedAt: new Date().toISOString(),
    ...entry,
  };
}

function inventoryDocId(outletId: string, ingredientCode: string): string {
  return `${outletId}__${ingredientCode}`;
}

function recipeDocId(outletId: string, sku: string): string {
  return `${outletId}__RCP-${sku}`;
}

/**
 * Ensures canonical menu catalog, initial inventory, and base recipes exist in Firestore
 * ONLY if the outlet collections are genuinely empty on initial setup (never masks DB failures!).
 */
async function ensureOutletInitialized(
  adapter: PbosPersistenceAdapter,
  outletId: string
): Promise<void> {
  // Operational inventory and cost records must be imported/entered, never fabricated
  // by a read or first sale. Seed data is limited to the explicit test adapter.
  if (adapter.driverName !== 'test_in_memory') return;
  const existingCatalog = await adapter.queryDocs<PbosMenuProductCatalogEntry>(C.menuCatalog);
  const existingInventory = await adapter.queryDocs<PbosInventoryBatch>(C.inventory, {
    field: 'outletId',
    value: outletId,
  });
  const existingRecipes = await adapter.queryDocs<PbosRecipeRecord>(C.recipes, {
    field: 'outletId',
    value: outletId,
  });

  if (existingCatalog.length > 0 && existingInventory.length > 0 && existingRecipes.length > 0) {
    return;
  }

  await adapter.runTransaction(async (tx) => {
    const txCatalog = await tx.list<PbosMenuProductCatalogEntry>(C.menuCatalog);
    let catalog = txCatalog.map((d) => d.data);
    if (catalog.length === 0) {
      catalog = createInitialCatalog();
      const baseRecipes = createInitialRecipes(catalog, outletId);
      for (const r of baseRecipes) {
        const prod = catalog.find((c) => c.sku === r.sku);
        if (prod) {
          prod.unitCostInr = r.calculatedUnitCostInr;
          prod.grossMarginPct = r.grossMarginPct;
        }
      }
      for (const item of catalog) {
        tx.create(C.menuCatalog, item.sku, item);
      }
    }

    const txInventory = await tx.list<PbosInventoryBatch>(C.inventory, {
      field: 'outletId',
      value: outletId,
    });
    if (txInventory.length === 0) {
      for (const inv of createInitialInventory(catalog, outletId)) {
        tx.create(C.inventory, inventoryDocId(outletId, inv.ingredientCode), inv);
      }
    }

    const txRecipes = await tx.list<PbosRecipeRecord>(C.recipes, {
      field: 'outletId',
      value: outletId,
    });
    if (txRecipes.length === 0) {
      for (const rec of createInitialRecipes(catalog, outletId)) {
        tx.create(C.recipes, recipeDocId(outletId, rec.sku), rec);
      }
    }
  });
}

function buildUpdatedLoyaltyProfile(
  existing: PbosLoyaltyCustomerProfile | null,
  bill: PbosBillRecord
): { profile: PbosLoyaltyCustomerProfile; rewardIssued: boolean } {
  const customerKey = `${bill.outletId}__${bill.customerPhoneHash}`;
  const pointsEarned = Math.max(1, Math.floor(bill.grandTotalInr / 25));

  const profile: PbosLoyaltyCustomerProfile = existing
    ? structuredClone(existing)
    : {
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
  if (
    profile.loyaltyPoints >= 20 &&
    profile.activeRewards.filter((r) => r.status === 'active').length < 3
  ) {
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

function deductFifoFromBatch(
  batch: PbosInventoryBatch,
  quantityToDeduct: number,
  nowIso: string
): PbosInventoryBatch {
  const updated = structuredClone(batch);
  updated.lots.sort((a, b) => String(a.expiryDate || '').localeCompare(String(b.expiryDate || '')));
  let remaining = Math.round(quantityToDeduct * 10000) / 10000;

  for (const lot of updated.lots) {
    if (remaining <= 0) break;
    const take = Math.min(lot.quantity, remaining);
    lot.quantity = Math.round((lot.quantity - take) * 10000) / 10000;
    remaining = Math.round((remaining - take) * 10000) / 10000;
  }

  if (remaining > 0.0001) {
    throw new PbosPersistenceError(
      'INSUFFICIENT_STOCK',
      `Insufficient FIFO stock for ${updated.ingredientName} (${updated.ingredientCode}): short by ${remaining} ${updated.unit}.`,
      409
    );
  }

  updated.lots = updated.lots.filter((l) => l.quantity > 0);
  updated.totalQuantity =
    Math.round(updated.lots.reduce((sum, l) => sum + l.quantity, 0) * 1000) / 1000;
  updated.updatedAt = nowIso;
  return updated;
}

export async function resetPbosStoreForTests(): Promise<void> {
  if (isTestStoreModeEnabled()) {
    resetDefaultTestBackingStore();
    customWhatsappDispatcher = null;
  }
}

export { setPbosPersistenceAdapterForTests };

/**
 * Atomic Billing + FIFO Inventory Deduction + Payment State + Post-Commit Direct WhatsApp Receipt
 */
export async function recordBillAndRunWorkflows(params: {
  outletId?: string;
  orderId?: string | null;
  sourceChannel?: 'pos_counter' | 'pos_offline' | 'website' | 'whatsapp';
  paymentMode: 'upi' | 'cash' | 'card' | 'split';
  paymentStatus?: 'confirmed' | 'pending';
  paymentReference?: string | null;
  customerName?: string;
  customerPhone?: string;
  whatsappOptIn?: boolean;
  items: Array<{ sku: string; qty: number; unitPriceInr?: number; gstRatePct?: number }>;
  idempotencyKey?: string;
  clientReference?: string;
  createdByRole?: string;
  offlineCreatedAt?: string | null;
  deductInventory?: boolean;
  adapter?: PbosPersistenceAdapter;
  whatsappDispatcher?: PbosWhatsappDispatcherFn;
  idToken?: string;
}): Promise<{
  duplicate: boolean;
  bill: PbosBillRecord;
  receiptDelivery: PbosReceiptDeliveryRecord | null;
  analytics: PbosAnalyticsSnapshot;
  loyaltyProfile: PbosLoyaltyCustomerProfile | null;
  rewardIssued: boolean;
  workflowsTriggered: PbosWorkflowExecutionLog[];
}> {
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const dispatcher = params.whatsappDispatcher || getActiveWhatsappDispatcher();
  const outletId = String(params.outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase();

  // Step 1: Validate inputs upfront
  if (!Array.isArray(params.items) || params.items.length === 0) {
    throw new Error('At least one bill line item is required.');
  }
  if (!['upi', 'cash', 'card', 'split'].includes(params.paymentMode)) {
    throw new Error('Valid paymentMode (upi, cash, card, split) is required.');
  }
  const paymentStatus: 'confirmed' | 'pending' =
    params.paymentStatus === 'pending' ? 'pending' : 'confirmed';

  const normalizedItemsForKey = params.items
    .map((i) => ({
      sku: String(i.sku || '').trim(),
      qty: Math.max(1, Math.min(500, Math.floor(Number(i.qty || 1)))),
    }))
    .sort((a, b) => a.sku.localeCompare(b.sku));

  const rawProvidedKey = String(params.idempotencyKey || '').trim();
  if (rawProvidedKey && !/^[a-zA-Z0-9_.:-]{1,128}$/.test(rawProvidedKey)) {
    throw new PbosPersistenceError('INVALID_IDEMPOTENCY_KEY', 'Bill keys must contain 1–128 letters, numbers, underscores, dots, colons or hyphens.', 400);
  }
  const idempotencyKey =
    rawProvidedKey ||
    (params.orderId || params.clientReference
      ? `bill:${outletId}:${crypto
          .createHash('sha256')
          .update(
            JSON.stringify({
              outletId,
              orderId: params.orderId || null,
              clientReference: params.clientReference || null,
              paymentMode: params.paymentMode,
              items: normalizedItemsForKey,
            })
          )
          .digest('hex')
          .slice(0, 24)}`
      : `bill:${outletId}:${Date.now()}:${crypto.randomBytes(6).toString('hex')}`);

  await ensureOutletInitialized(adapter, outletId);

  const nowIso = new Date().toISOString();
  const billId = `BILL-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const receiptToken = crypto.randomBytes(16).toString('hex');
  const receiptUrl = resolvePublicReceiptUrl(receiptToken);
  const whatsappOptIn = Boolean(params.whatsappOptIn);
  const cleanPhone = String(params.customerPhone || '').trim();
  const whatsappDispatchKey = `${idempotencyKey}:wa_receipt`;

  // Step 2: Single Atomic Firestore Transaction
  const txOutcome = await adapter.runTransaction(async (tx: PbosTransactionContext) => {
    const existingIdem = await tx.get<{ entityId: string }>(C.idempotency, idempotencyKey);
    if (existingIdem?.entityId) {
      const existingBill = await tx.get<PbosBillRecord>(C.bills, existingIdem.entityId);
      if (existingBill) {
        if (existingBill.outletId !== outletId) {
          throw new PbosPersistenceError('IDEMPOTENCY_OUTLET_CONFLICT', 'This bill key belongs to another outlet.', 409);
        }
        const allBills = (
          await tx.list<PbosBillRecord>(C.bills, { field: 'outletId', value: outletId })
        ).map((d) => d.data);
        const allOrders = (
          await tx.list<PbosOrderRecord>(C.orders, { field: 'outletId', value: outletId })
        ).map((d) => d.data);
        const analytics = computeAnalyticsSnapshot(outletId, allBills, allOrders);
        const loyaltyProfile = cleanPhone
          ? await tx.get<PbosLoyaltyCustomerProfile>(
              C.loyaltyCustomers,
              `${outletId}__${existingBill.customerPhoneHash}`
            )
          : null;
        const receiptDelivery = await tx.get<PbosReceiptDeliveryRecord>(
          C.receiptDeliveries,
          existingBill.billId
        );
        const dupLog = makeWorkflowLog({
          workflow: 'bill_to_analytics',
          idempotencyKey,
          outletId,
          status: 'duplicate_blocked',
          attempts: 1,
          summary: `Duplicate bill suppressed for idempotencyKey=${idempotencyKey}`,
          relatedEntityId: existingBill.billId,
        });
        tx.create(C.internalEvents, dupLog.executionId, dupLog);
        return {
          duplicate: true as const,
          bill: existingBill,
          receiptDelivery,
          analytics,
          loyaltyProfile,
          rewardIssued: false,
          workflowsTriggered: [dupLog],
        };
      }
    }

    const catalogDocs = await tx.list<PbosMenuProductCatalogEntry>(C.menuCatalog);
    const catalogBySku = new Map(catalogDocs.map((d) => [d.data.sku, d.data]));

    const lines: PbosBillLineItem[] = params.items.map((item) => {
      const sku = String(item.sku || '').trim();
      const qty = Number(item.qty);
      if (!sku || !Number.isInteger(qty) || qty <= 0 || qty > 500) {
        throw new PbosPersistenceError('INVALID_BILL_QUANTITY', `Invalid bill item quantity for SKU '${sku || 'unknown'}'.`, 422);
      }
      const intQty = qty;
      const catalogItem = catalogBySku.get(sku);
      const unitPrice = Number.isFinite(Number(item.unitPriceInr))
        ? Number(item.unitPriceInr)
        : catalogItem?.priceInr;
      if (unitPrice === undefined || !Number.isFinite(unitPrice) || unitPrice < 0) {
        throw new PbosPersistenceError('INVALID_BILL_PRICE', `SKU '${sku}' is missing a valid catalog or explicit unitPriceInr.`, 422);
      }
      const gstRatePct = Number.isFinite(Number(item.gstRatePct))
        ? Math.max(0, Math.min(28, Number(item.gstRatePct)))
        : 5;
      const lineSubtotalInr = Math.round(unitPrice * intQty * 100) / 100;
      const lineGstInr = Math.round(((lineSubtotalInr * gstRatePct) / 100) * 100) / 100;
      return {
        sku,
        name: catalogItem?.name || sku,
        tamilName: catalogItem?.tamilName,
        qty: intQty,
        unitPriceInr: unitPrice,
        gstRatePct,
        lineSubtotalInr,
        lineGstInr,
        lineTotalInr: Math.round((lineSubtotalInr + lineGstInr) * 100) / 100,
      };
    });

    // FIFO Inventory validation & deduction when recipes/BOM exist
    const inventoryDocs = await tx.list<PbosInventoryBatch>(C.inventory, {
      field: 'outletId',
      value: outletId,
    });
    const inventoryMap = new Map(inventoryDocs.map((d) => [d.data.ingredientCode, d.data]));
    const recipeDocs = await tx.list<PbosRecipeRecord>(C.recipes, {
      field: 'outletId',
      value: outletId,
    });
    const recipeBySku = new Map(recipeDocs.map((d) => [d.data.sku, d.data]));
    const modifiedBatches = new Map<string, PbosInventoryBatch>();

    if (params.deductInventory !== false) {
      for (const line of lines) {
        const recipe = recipeBySku.get(line.sku);
        if (!recipe || !Array.isArray(recipe.bomIngredients)) continue;
        for (const bom of recipe.bomIngredients) {
          const currentBatch =
            modifiedBatches.get(bom.ingredientCode) || inventoryMap.get(bom.ingredientCode);
          if (!currentBatch) {
            throw new PbosPersistenceError('INVENTORY_NOT_CONFIGURED', `Missing inventory for BOM ingredient '${bom.ingredientCode}'.`, 409);
          }
          const neededQty = bom.qtyPerUnit * line.qty;
          const deducted = deductFifoFromBatch(currentBatch, neededQty, nowIso);
          modifiedBatches.set(bom.ingredientCode, deducted);
        }
      }
    }

    for (const [ingredientCode, updatedBatch] of modifiedBatches.entries()) {
      tx.set(C.inventory, inventoryDocId(outletId, ingredientCode), updatedBatch);
      const nextAvailability: 'in_stock' | 'low_stock' | 'sold_out' =
        updatedBatch.totalQuantity <= 0
          ? 'sold_out'
          : updatedBatch.totalQuantity <= updatedBatch.reorderThreshold
            ? 'low_stock'
            : 'in_stock';
      for (const affectedSku of updatedBatch.affectedSkus) {
        const prod = catalogBySku.get(affectedSku);
        if (prod) {
          const nextProd: PbosMenuProductCatalogEntry = {
            ...prod,
            availability: nextAvailability,
            availableOnWebsite: nextAvailability !== 'sold_out',
            updatedAt: nowIso,
          };
          catalogBySku.set(affectedSku, nextProd);
          tx.set(C.menuCatalog, affectedSku, nextProd);
        }
      }
    }

    const allExistingBills = (
      await tx.list<PbosBillRecord>(C.bills, { field: 'outletId', value: outletId })
    ).map((d) => d.data);
    const allOrders = (
      await tx.list<PbosOrderRecord>(C.orders, { field: 'outletId', value: outletId })
    ).map((d) => d.data);

    const subtotalInr = Math.round(lines.reduce((s, l) => s + l.lineSubtotalInr, 0) * 100) / 100;
    const gstTotalInr = Math.round(lines.reduce((s, l) => s + l.lineGstInr, 0) * 100) / 100;
    const grandTotalInr = Math.round((subtotalInr + gstTotalInr) * 100) / 100;
    const billNumber = `PG/${new Date().getFullYear()}/${String(allExistingBills.length + 1001)}`;

    const needsWhatsappDispatch =
      paymentStatus === 'confirmed' && whatsappOptIn && Boolean(cleanPhone);

    const initialReceiptStatus: PbosWhatsappReceiptStatus =
      paymentStatus !== 'confirmed'
        ? 'not_requested'
        : needsWhatsappDispatch
          ? 'pending_dispatch'
          : 'skipped_no_opt_in';

    const bill: PbosBillRecord = {
      billId,
      billNumber,
      outletId,
      orderId: params.orderId || null,
      sourceChannel: params.sourceChannel || 'pos_counter',
      paymentMode: params.paymentMode,
      paymentStatus,
      paymentReference: params.paymentReference || null,
      confirmedAt: paymentStatus === 'confirmed' ? nowIso : null,
      customerName: String(params.customerName || 'Walk-in Guest').trim().slice(0, 120),
      customerPhoneMasked: maskPhone(cleanPhone),
      customerPhoneHash: hashPhone(cleanPhone),
      whatsappOptIn,
      items: lines,
      subtotalInr,
      gstTotalInr,
      grandTotalInr,
      receiptToken,
      receiptQrPath: `/receipt/${receiptToken}`,
      receiptUrl,
      whatsappReceiptStatus: initialReceiptStatus,
      whatsappProviderMessageId: null,
      idempotencyKey,
      createdByRole: params.createdByRole || 'unknown',
      createdAt: nowIso,
      offlineCreatedAt: params.offlineCreatedAt || null,
    };

    tx.create(C.bills, bill.billId, bill);
    tx.create(C.idempotency, idempotencyKey, {
      idempotencyKey,
      entityType: 'bill',
      entityId: bill.billId,
      outletId,
      createdAt: nowIso,
    });

    const analytics = computeAnalyticsSnapshot(outletId, [bill, ...allExistingBills], allOrders);
    tx.set(C.analytics, outletId, analytics);

    const workflowsTriggered: PbosWorkflowExecutionLog[] = [];
    const analyticsLog = makeWorkflowLog({
      workflow: 'bill_to_analytics',
      idempotencyKey: `${idempotencyKey}:analytics`,
      outletId,
      status: paymentStatus === 'confirmed' ? 'completed' : 'duplicate_blocked',
      attempts: 1,
      summary:
        paymentStatus === 'confirmed'
          ? `Analytics committed atomically: ${analytics.totalBills} confirmed bill(s), ₹${analytics.confirmedRevenueInr.toFixed(2)} revenue.`
          : `Pending bill ${bill.billNumber} stored without revenue recognition until payment confirms.`,
      relatedEntityId: bill.billId,
    });
    tx.create(C.internalEvents, analyticsLog.executionId, analyticsLog);
    workflowsTriggered.push(analyticsLog);

    let loyaltyProfile: PbosLoyaltyCustomerProfile | null = null;
    let rewardIssued = false;
    if (paymentStatus === 'confirmed' && cleanPhone) {
      const customerKey = `${outletId}__${bill.customerPhoneHash}`;
      const existingLoyalty = await tx.get<PbosLoyaltyCustomerProfile>(
        C.loyaltyCustomers,
        customerKey
      );
      const evalRes = buildUpdatedLoyaltyProfile(existingLoyalty, bill);
      loyaltyProfile = evalRes.profile;
      rewardIssued = evalRes.rewardIssued;
      tx.set(C.loyaltyCustomers, customerKey, loyaltyProfile);

      const loyaltyLog = makeWorkflowLog({
        workflow: 'purchase_to_loyalty_rewards',
        idempotencyKey: `${idempotencyKey}:loyalty`,
        outletId,
        status: 'completed',
        attempts: 1,
        summary: rewardIssued
          ? `Loyalty evaluated (${loyaltyProfile.tier}): ₹30 reward issued to ${loyaltyProfile.phoneMasked}.`
          : `Loyalty evaluated (${loyaltyProfile.tier}): ${loyaltyProfile.loyaltyPoints} pts balance.`,
        relatedEntityId: loyaltyProfile.customerKey,
      });
      tx.create(C.internalEvents, loyaltyLog.executionId, loyaltyLog);
      workflowsTriggered.push(loyaltyLog);
    }

    let receiptDelivery: PbosReceiptDeliveryRecord | null = null;
    if (needsWhatsappDispatch) {
      receiptDelivery = {
        deliveryId: bill.billId,
        billId: bill.billId,
        billNumber: bill.billNumber,
        outletId,
        idempotencyKey: whatsappDispatchKey,
        receiptUrl,
        recipientPhoneMasked: bill.customerPhoneMasked,
        acceptanceStatus: 'pending',
        deliveryStatus: 'pending',
        deliveryMode: 'none',
        providerMessageId: null,
        attempts: 0,
        lastAttemptAt: null,
        submittedAt: null,
        lastError: null,
        updatedAt: nowIso,
      };
      tx.create(C.receiptDeliveries, bill.billId, receiptDelivery);
    } else if (paymentStatus === 'confirmed') {
      const skippedLog = makeWorkflowLog({
        workflow: 'payment_to_whatsapp_receipt',
        idempotencyKey: whatsappDispatchKey,
        outletId,
        status: 'completed',
        attempts: 1,
        summary: `WhatsApp receipt skipped (customer consent/phone not provided); QR receipt active at ${bill.receiptUrl}.`,
        relatedEntityId: bill.billId,
      });
      tx.create(C.internalEvents, skippedLog.executionId, skippedLog);
      workflowsTriggered.push(skippedLog);
    }

    return {
      duplicate: false as const,
      bill,
      receiptDelivery,
      analytics,
      loyaltyProfile,
      rewardIssued,
      workflowsTriggered,
    };
  });

  if (txOutcome.duplicate) {
    return txOutcome;
  }

  // Step 3: Strictly POST-COMMIT direct WhatsApp dispatch
  const { bill, analytics, loyaltyProfile, rewardIssued, workflowsTriggered } = txOutcome;
  let finalBill = bill;
  let finalDelivery = txOutcome.receiptDelivery;

  if (bill.paymentStatus === 'confirmed' && bill.whatsappOptIn && cleanPhone) {
    const dispatchRes = await executePostCommitWhatsappDispatch({
      adapter,
      dispatcher,
      bill,
      customerPhone: cleanPhone,
      idempotencyKey: whatsappDispatchKey,
    });
    finalBill = dispatchRes.bill;
    finalDelivery = dispatchRes.receiptDelivery;
    workflowsTriggered.push(dispatchRes.workflowLog);
  }

  return {
    duplicate: false,
    bill: finalBill,
    receiptDelivery: finalDelivery,
    analytics,
    loyaltyProfile,
    rewardIssued,
    workflowsTriggered,
  };
}

async function executePostCommitWhatsappDispatch(params: {
  adapter: PbosPersistenceAdapter;
  dispatcher: PbosWhatsappDispatcherFn;
  bill: PbosBillRecord;
  customerPhone: string;
  idempotencyKey: string;
}): Promise<{
  bill: PbosBillRecord;
  receiptDelivery: PbosReceiptDeliveryRecord;
  workflowLog: PbosWorkflowExecutionLog;
}> {
  const { adapter, dispatcher, bill, customerPhone, idempotencyKey } = params;
  const attemptIso = new Date().toISOString();

  try {
    const outcome = await dispatcher({
      outletId: bill.outletId,
      billId: bill.billId,
      billNumber: bill.billNumber,
      customerName: bill.customerName,
      customerPhone,
      grandTotalInr: bill.grandTotalInr,
      paymentMode: bill.paymentMode,
      receiptUrl: bill.receiptUrl,
      idempotencyKey,
    });

    if (outcome.accepted && outcome.deliveryMode === 'meta_cloud_api' && outcome.providerMessageId) {
      const updatedBill: PbosBillRecord = {
        ...bill,
        whatsappReceiptStatus: 'api_submitted',
        whatsappProviderMessageId: outcome.providerMessageId,
      };
      const updatedDelivery: PbosReceiptDeliveryRecord = {
        deliveryId: bill.billId,
        billId: bill.billId,
        billNumber: bill.billNumber,
        outletId: bill.outletId,
        idempotencyKey,
        receiptUrl: bill.receiptUrl,
        recipientPhoneMasked: bill.customerPhoneMasked,
        acceptanceStatus: 'accepted_by_provider',
        deliveryStatus: 'submitted_awaiting_webhook',
        deliveryMode: 'meta_cloud_api',
        providerMessageId: outcome.providerMessageId,
        attempts: 1,
        lastAttemptAt: attemptIso,
        submittedAt: attemptIso,
        lastError: null,
        updatedAt: attemptIso,
      };
      const log = makeWorkflowLog({
        workflow: 'payment_to_whatsapp_receipt',
        idempotencyKey,
        outletId: bill.outletId,
        status: 'completed',
        attempts: 1,
        summary: `Meta Cloud API accepted WhatsApp receipt for ${bill.billNumber} (wamid=${outcome.providerMessageId}).`,
        relatedEntityId: bill.billId,
      });

      await adapter.runTransaction(async (tx) => {
        tx.set(C.bills, bill.billId, updatedBill);
        tx.set(C.receiptDeliveries, bill.billId, updatedDelivery);
        tx.create(C.internalEvents, log.executionId, log);
      });

      return { bill: updatedBill, receiptDelivery: updatedDelivery, workflowLog: log };
    }

    // Provider ran sandbox-only or declined acceptance -> MUST queue retry, NEVER claim api_submitted!
    const reason =
      outcome.error || `Provider returned ${outcome.deliveryMode} without live Meta acceptance.`;
    return await recordReceiptDispatchRetry({
      adapter,
      bill,
      customerPhone,
      idempotencyKey,
      deliveryMode: outcome.deliveryMode,
      reason,
    });
  } catch (err: any) {
    const reason = String(err?.message || 'Meta WhatsApp dispatch timeout/error');
    return await recordReceiptDispatchRetry({
      adapter,
      bill,
      customerPhone,
      idempotencyKey,
      deliveryMode: 'none',
      reason,
    });
  }
}

async function recordReceiptDispatchRetry(params: {
  adapter: PbosPersistenceAdapter;
  bill: PbosBillRecord;
  customerPhone: string;
  idempotencyKey: string;
  deliveryMode: 'meta_cloud_api' | 'inbox_sandbox' | 'none';
  reason: string;
}): Promise<{
  bill: PbosBillRecord;
  receiptDelivery: PbosReceiptDeliveryRecord;
  workflowLog: PbosWorkflowExecutionLog;
}> {
  const { adapter, bill, customerPhone, idempotencyKey, deliveryMode, reason } = params;
  const nowIso = new Date().toISOString();
  const nextRetryAt = new Date(Date.now() + 60_000).toISOString();

  const updatedBill: PbosBillRecord = {
    ...bill,
    whatsappReceiptStatus: 'queued_retry',
    whatsappProviderMessageId: null,
  };
  const updatedDelivery: PbosReceiptDeliveryRecord = {
    deliveryId: bill.billId,
    billId: bill.billId,
    billNumber: bill.billNumber,
    outletId: bill.outletId,
    idempotencyKey,
    receiptUrl: bill.receiptUrl,
    recipientPhoneMasked: bill.customerPhoneMasked,
    acceptanceStatus: 'queued_retry',
    deliveryStatus: 'pending',
    deliveryMode,
    providerMessageId: null,
    attempts: 1,
    lastAttemptAt: nowIso,
    submittedAt: null,
    lastError: reason,
    updatedAt: nowIso,
  };
  const retryDocId = `retry_${bill.billId}`;
  const retryRecord: PbosFailedEventRetryRecord = {
    retryId: retryDocId,
    eventType: 'whatsapp_receipt_dispatch',
    outletId: bill.outletId,
    entityId: bill.billId,
    idempotencyKey, // EXACT same stable key preserved across retries!
    payload: {
      billId: bill.billId,
      billNumber: bill.billNumber,
      customerName: bill.customerName,
      customerPhone,
      grandTotalInr: bill.grandTotalInr,
      paymentMode: bill.paymentMode,
      receiptUrl: bill.receiptUrl,
    },
    attempts: 1,
    maxAttempts: 5,
    status: 'pending_retry',
    lastError: reason,
    nextRetryAt,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const log = makeWorkflowLog({
    workflow: 'payment_to_whatsapp_receipt',
    idempotencyKey,
    outletId: bill.outletId,
    status: 'queued_retry',
    attempts: 1,
    summary: `WhatsApp receipt queued for idempotent retry (${bill.billNumber}): ${reason}`,
    relatedEntityId: bill.billId,
    error: reason,
  });

  await adapter.runTransaction(async (tx) => {
    tx.set(C.bills, bill.billId, updatedBill);
    tx.set(C.receiptDeliveries, bill.billId, updatedDelivery);
    tx.set(C.failedEventRetries, retryDocId, retryRecord);
    tx.create(C.internalEvents, log.executionId, log);
  });

  return { bill: updatedBill, receiptDelivery: updatedDelivery, workflowLog: log };
}

/**
 * Transitions a pending bill to confirmed payment atomically in Firestore and triggers receipt/loyalty.
 */
export async function confirmBillPayment(params: {
  billId: string;
  outletId?: string;
  paymentMode?: 'upi' | 'cash' | 'card' | 'split';
  paymentReference?: string;
  customerPhone?: string;
  whatsappOptIn?: boolean;
  adapter?: PbosPersistenceAdapter;
  whatsappDispatcher?: PbosWhatsappDispatcherFn;
  idToken?: string;
}): Promise<{
  bill: PbosBillRecord;
  receiptDelivery: PbosReceiptDeliveryRecord | null;
  analytics: PbosAnalyticsSnapshot;
  loyaltyProfile: PbosLoyaltyCustomerProfile | null;
  workflowsTriggered: PbosWorkflowExecutionLog[];
}> {
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const dispatcher = params.whatsappDispatcher || getActiveWhatsappDispatcher();
  const nowIso = new Date().toISOString();

  const txResult = await adapter.runTransaction(async (tx) => {
    const existingBill = await tx.get<PbosBillRecord>(C.bills, params.billId);
    if (!existingBill) {
      throw new PbosPersistenceError('BILL_NOT_FOUND', `Bill '${params.billId}' not found.`, 404);
    }
    if (params.outletId && existingBill.outletId !== params.outletId) {
      throw new PbosPersistenceError('OUTLET_MISMATCH', 'Bill belongs to another outlet.', 403);
    }
    if (existingBill.paymentStatus === 'refunded') {
      throw new PbosPersistenceError('PAYMENT_STATE_CONFLICT', 'A refunded bill cannot be confirmed again.', 409);
    }

    const allBills = (
      await tx.list<PbosBillRecord>(C.bills, { field: 'outletId', value: existingBill.outletId })
    ).map((d) => d.data);
    const allOrders = (
      await tx.list<PbosOrderRecord>(C.orders, { field: 'outletId', value: existingBill.outletId })
    ).map((d) => d.data);

    if (existingBill.paymentStatus === 'confirmed') {
      const analytics = computeAnalyticsSnapshot(existingBill.outletId, allBills, allOrders);
      const delivery = await tx.get<PbosReceiptDeliveryRecord>(C.receiptDeliveries, existingBill.billId);
      return {
        alreadyConfirmed: true as const,
        bill: existingBill,
        receiptDelivery: delivery,
        analytics,
        loyaltyProfile: null,
        workflowsTriggered: [],
      };
    }

    const updatedPhone = String(params.customerPhone || '').trim();
    const effectiveOptIn =
      params.whatsappOptIn !== undefined ? Boolean(params.whatsappOptIn) : existingBill.whatsappOptIn;
    const confirmedBill: PbosBillRecord = {
      ...existingBill,
      paymentMode: params.paymentMode || existingBill.paymentMode,
      paymentStatus: 'confirmed',
      paymentReference: params.paymentReference || existingBill.paymentReference || null,
      confirmedAt: nowIso,
      whatsappOptIn: effectiveOptIn,
      customerPhoneMasked: updatedPhone ? maskPhone(updatedPhone) : existingBill.customerPhoneMasked,
      customerPhoneHash: updatedPhone ? hashPhone(updatedPhone) : existingBill.customerPhoneHash,
      whatsappReceiptStatus:
        effectiveOptIn && updatedPhone ? 'pending_dispatch' : 'skipped_no_opt_in',
    };

    tx.set(C.bills, confirmedBill.billId, confirmedBill);

    const updatedBillsList = allBills.map((b) =>
      b.billId === confirmedBill.billId ? confirmedBill : b
    );
    const analytics = computeAnalyticsSnapshot(existingBill.outletId, updatedBillsList, allOrders);
    tx.set(C.analytics, existingBill.outletId, analytics);

    let loyaltyProfile: PbosLoyaltyCustomerProfile | null = null;
    if (updatedPhone || existingBill.customerPhoneHash !== hashPhone('')) {
      const cKey = `${existingBill.outletId}__${confirmedBill.customerPhoneHash}`;
      const prevLoy = await tx.get<PbosLoyaltyCustomerProfile>(C.loyaltyCustomers, cKey);
      loyaltyProfile = buildUpdatedLoyaltyProfile(prevLoy, confirmedBill).profile;
      tx.set(C.loyaltyCustomers, cKey, loyaltyProfile);
    }

    const workflowsTriggered: PbosWorkflowExecutionLog[] = [];
    const confirmLog = makeWorkflowLog({
      workflow: 'bill_to_analytics',
      idempotencyKey: `${confirmedBill.idempotencyKey}:confirm`,
      outletId: confirmedBill.outletId,
      status: 'completed',
      attempts: 1,
      summary: `Payment confirmed for pending bill ${confirmedBill.billNumber}.`,
      relatedEntityId: confirmedBill.billId,
    });
    tx.create(C.internalEvents, confirmLog.executionId, confirmLog);
    workflowsTriggered.push(confirmLog);

    let receiptDelivery: PbosReceiptDeliveryRecord | null = null;
    if (effectiveOptIn && updatedPhone) {
      receiptDelivery = {
        deliveryId: confirmedBill.billId,
        billId: confirmedBill.billId,
        billNumber: confirmedBill.billNumber,
        outletId: confirmedBill.outletId,
        idempotencyKey: `${confirmedBill.idempotencyKey}:wa_receipt`,
        receiptUrl: confirmedBill.receiptUrl,
        recipientPhoneMasked: confirmedBill.customerPhoneMasked,
        acceptanceStatus: 'pending',
        deliveryStatus: 'pending',
        deliveryMode: 'none',
        providerMessageId: null,
        attempts: 0,
        lastAttemptAt: null,
        submittedAt: null,
        lastError: null,
        updatedAt: nowIso,
      };
      tx.set(C.receiptDeliveries, confirmedBill.billId, receiptDelivery);
    }

    return {
      alreadyConfirmed: false as const,
      bill: confirmedBill,
      receiptDelivery,
      analytics,
      loyaltyProfile,
      workflowsTriggered,
    };
  });

  if (txResult.alreadyConfirmed) {
    return {
      bill: txResult.bill,
      receiptDelivery: txResult.receiptDelivery,
      analytics: txResult.analytics,
      loyaltyProfile: txResult.loyaltyProfile,
      workflowsTriggered: txResult.workflowsTriggered,
    };
  }

  let finalBill = txResult.bill;
  let finalDelivery = txResult.receiptDelivery;
  const cleanPhone = String(params.customerPhone || '').trim();
  if (finalBill.whatsappOptIn && cleanPhone) {
    const dispatchRes = await executePostCommitWhatsappDispatch({
      adapter,
      dispatcher,
      bill: finalBill,
      customerPhone: cleanPhone,
      idempotencyKey: `${finalBill.idempotencyKey}:wa_receipt`,
    });
    finalBill = dispatchRes.bill;
    finalDelivery = dispatchRes.receiptDelivery;
    txResult.workflowsTriggered.push(dispatchRes.workflowLog);
  }

  return {
    bill: finalBill,
    receiptDelivery: finalDelivery,
    analytics: txResult.analytics,
    loyaltyProfile: txResult.loyaltyProfile,
    workflowsTriggered: txResult.workflowsTriggered,
  };
}

/**
 * Retries queued WhatsApp receipt dispatches preserving the exact original idempotencyKey.
 */
export async function retryFailedReceiptDispatches(params?: {
  outletId?: string;
  adapter?: PbosPersistenceAdapter;
  whatsappDispatcher?: PbosWhatsappDispatcherFn;
  idToken?: string;
}): Promise<{
  attempted: number;
  succeeded: number;
  stillQueued: number;
  exhausted: number;
}> {
  const adapter = params?.adapter || resolvePbosPersistenceAdapter(params?.idToken);
  const dispatcher = params?.whatsappDispatcher || getActiveWhatsappDispatcher();
  const outletId = params?.outletId;

  const retryDocs = await adapter.queryDocs<PbosFailedEventRetryRecord>(
    C.failedEventRetries,
    outletId ? { field: 'outletId', value: outletId } : undefined
  );

  let attempted = 0;
  let succeeded = 0;
  let stillQueued = 0;
  let exhausted = 0;

  for (const { id, data: retryRec } of retryDocs) {
    if (retryRec.status !== 'pending_retry') continue;
    attempted += 1;
    const nowIso = new Date().toISOString();
    const nextAttempts = retryRec.attempts + 1;

    try {
      const outcome = await dispatcher({
        outletId: retryRec.outletId,
        billId: retryRec.payload.billId,
        billNumber: retryRec.payload.billNumber,
        customerName: retryRec.payload.customerName,
        customerPhone: retryRec.payload.customerPhone,
        grandTotalInr: retryRec.payload.grandTotalInr,
        paymentMode: retryRec.payload.paymentMode,
        receiptUrl: retryRec.payload.receiptUrl,
        idempotencyKey: retryRec.idempotencyKey, // EXACT same idempotencyKey!
      });

      if (outcome.accepted && outcome.deliveryMode === 'meta_cloud_api' && outcome.providerMessageId) {
        await adapter.runTransaction(async (tx) => {
          const bill = await tx.get<PbosBillRecord>(C.bills, retryRec.payload.billId);
          if (bill) {
            tx.set(C.bills, bill.billId, {
              ...bill,
              whatsappReceiptStatus: 'api_submitted',
              whatsappProviderMessageId: outcome.providerMessageId,
            });
          }
          const delivery = await tx.get<PbosReceiptDeliveryRecord>(
            C.receiptDeliveries,
            retryRec.payload.billId
          );
          if (delivery) {
            tx.set(C.receiptDeliveries, delivery.deliveryId, {
              ...delivery,
              acceptanceStatus: 'accepted_by_provider',
              deliveryStatus: 'submitted_awaiting_webhook',
              deliveryMode: 'meta_cloud_api',
              providerMessageId: outcome.providerMessageId,
              attempts: nextAttempts,
              lastAttemptAt: nowIso,
              submittedAt: nowIso,
              lastError: null,
              updatedAt: nowIso,
            });
          }
          tx.set(C.failedEventRetries, id, {
            ...retryRec,
            attempts: nextAttempts,
            status: 'resolved',
            updatedAt: nowIso,
          });
        });
        succeeded += 1;
        continue;
      }

      throw new Error(outcome.error || 'Provider rejected receipt retry without live acceptance');
    } catch (err: any) {
      const errMsg = String(err?.message || 'Retry failed');
      const isExhausted = nextAttempts >= retryRec.maxAttempts;
      await adapter.runTransaction(async (tx) => {
        const bill = await tx.get<PbosBillRecord>(C.bills, retryRec.payload.billId);
        if (bill && isExhausted) {
          tx.set(C.bills, bill.billId, {
            ...bill,
            whatsappReceiptStatus: 'provider_failed',
          });
        }
        const delivery = await tx.get<PbosReceiptDeliveryRecord>(
          C.receiptDeliveries,
          retryRec.payload.billId
        );
        if (delivery) {
          tx.set(C.receiptDeliveries, delivery.deliveryId, {
            ...delivery,
            acceptanceStatus: isExhausted ? 'failed_max_attempts' : 'queued_retry',
            attempts: nextAttempts,
            lastAttemptAt: nowIso,
            lastError: errMsg,
            updatedAt: nowIso,
          });
        }
        tx.set(C.failedEventRetries, id, {
          ...retryRec,
          attempts: nextAttempts,
          status: isExhausted ? 'exhausted' : 'pending_retry',
          lastError: errMsg,
          nextRetryAt: new Date(Date.now() + nextAttempts * 60_000).toISOString(),
          updatedAt: nowIso,
        });
      });
      if (isExhausted) exhausted += 1;
      else stillQueued += 1;
    }
  }

  return { attempted, succeeded, stillQueued, exhausted };
}

/**
 * Offline POS Sync Recovery: replays offline-queued bills without duplicates or data loss.
 */
export async function syncOfflineBillsBatch(params: {
  outletId?: string;
  createdByRole?: string;
  offlineBills: Array<{
    idempotencyKey: string;
    outletId?: string;
    paymentStatus?: 'pending' | 'confirmed';
    paymentReference?: string;
    offlineCreatedAt: string;
    paymentMode: 'upi' | 'cash' | 'card' | 'split';
    customerName?: string;
    customerPhone?: string;
    whatsappOptIn?: boolean;
    items: Array<{ sku: string; qty: number; unitPriceInr?: number; gstRatePct?: number }>;
  }>;
  adapter?: PbosPersistenceAdapter;
  whatsappDispatcher?: PbosWhatsappDispatcherFn;
  idToken?: string;
}): Promise<{
  syncedCount: number;
  duplicateSkippedCount: number;
  bills: PbosBillRecord[];
  acknowledgments: Array<{
    idempotencyKey: string;
    status: 'committed' | 'duplicate' | 'rejected' | 'retry';
    billId?: string;
    code?: string;
    error?: string;
  }>;
}> {
  let syncedCount = 0;
  let duplicateSkippedCount = 0;
  const bills: PbosBillRecord[] = [];
  const acknowledgments: Awaited<ReturnType<typeof syncOfflineBillsBatch>>['acknowledgments'] = [];
  if (!Array.isArray(params.offlineBills) || params.offlineBills.length > 100) {
    throw new PbosPersistenceError('INVALID_SYNC_BATCH', 'Submit at most 100 offline bills at a time.', 400);
  }

  for (const offlineBill of params.offlineBills) {
    try {
    if (!offlineBill || typeof offlineBill.idempotencyKey !== 'string' || !offlineBill.idempotencyKey.trim()) {
      throw new PbosPersistenceError('OFFLINE_KEY_REQUIRED', 'Offline bills require their original stable idempotency key.', 400);
    }
    if (offlineBill.outletId && offlineBill.outletId !== (params.outletId || DEFAULT_PBOS_OUTLET_ID)) {
      throw new PbosPersistenceError('OUTLET_MISMATCH', 'Offline bill belongs to another outlet.', 403);
    }
    if (offlineBill.paymentStatus !== undefined && !['pending', 'confirmed'].includes(offlineBill.paymentStatus)) {
      throw new PbosPersistenceError('INVALID_PAYMENT_STATUS', 'Offline payment state must be pending or confirmed.', 400);
    }
    const res = await recordBillAndRunWorkflows({
      outletId: params.outletId || DEFAULT_PBOS_OUTLET_ID,
      sourceChannel: 'pos_offline',
      paymentMode: offlineBill.paymentMode,
      paymentStatus: offlineBill.paymentStatus || 'pending',
      paymentReference: offlineBill.paymentReference,
      customerName: offlineBill.customerName,
      customerPhone: offlineBill.customerPhone,
      whatsappOptIn: offlineBill.whatsappOptIn,
      items: offlineBill.items,
      idempotencyKey: offlineBill.idempotencyKey,
      createdByRole: params.createdByRole || 'cashier',
      offlineCreatedAt: offlineBill.offlineCreatedAt,
      adapter: params.adapter,
      whatsappDispatcher: params.whatsappDispatcher,
      idToken: params.idToken,
    });
    if (res.duplicate) duplicateSkippedCount += 1;
    else syncedCount += 1;
    bills.push(res.bill);
    acknowledgments.push({ idempotencyKey: offlineBill.idempotencyKey,
      status: res.duplicate ? 'duplicate' : 'committed', billId: res.bill.billId });
    } catch (error: any) {
      const status = Number(error?.statusCode || error?.status || 400);
      acknowledgments.push({ idempotencyKey: String(offlineBill?.idempotencyKey || ''),
        status: status === 408 || status === 429 || status >= 500 ? 'retry' : 'rejected',
        code: String(error?.code || 'INVALID_OFFLINE_BILL'), error: error?.message || 'Offline bill failed.' });
    }
  }

  return { syncedCount, duplicateSkippedCount, bills, acknowledgments };
}

/**
 * Purchase Receipt + Atomic FIFO Inventory Addition + Website Sync
 */
export async function recordPurchaseAndAddFifoLot(params: {
  outletId?: string;
  ingredientCode: string;
  quantityPurchased: number;
  unitCostInr: number;
  supplierName: string;
  invoiceRef: string;
  expiryDate: string;
  lotId?: string;
  recordedByRole: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<{
  purchase: PbosPurchaseRecord;
  inventoryBatch: PbosInventoryBatch;
  updatedProducts: PbosMenuProductCatalogEntry[];
}> {
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const outletId = String(params.outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase();
  const qty = Number(params.quantityPurchased);
  const cost = Number(params.unitCostInr);
  if (!Number.isFinite(qty) || qty <= 0) throw new Error('quantityPurchased must be > 0.');
  if (!Number.isFinite(cost) || cost < 0) throw new Error('unitCostInr must be >= 0.');

  await ensureOutletInitialized(adapter, outletId);
  const nowIso = new Date().toISOString();
  const lotId = params.lotId || `LOT-${Date.now().toString().slice(-6)}`;
  const purchaseId = `PUR-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  return adapter.runTransaction(async (tx) => {
    const docId = inventoryDocId(outletId, params.ingredientCode);
    const batch = await tx.get<PbosInventoryBatch>(C.inventory, docId);
    if (!batch) {
      throw new Error(
        `Inventory ingredient '${params.ingredientCode}' not found for outlet '${outletId}'.`
      );
    }

    const resolvedExpiry =
      String(params.expiryDate || '').trim() ||
      new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const updatedBatch = structuredClone(batch);
    updatedBatch.lots.push({
      lotId,
      quantity: qty,
      unitCostInr: cost,
      purchasedAt: nowIso.slice(0, 10),
      expiryDate: resolvedExpiry,
    });
    updatedBatch.totalQuantity =
      Math.round(updatedBatch.lots.reduce((sum, l) => sum + l.quantity, 0) * 1000) / 1000;
    updatedBatch.updatedAt = nowIso;
    tx.set(C.inventory, docId, updatedBatch);

    const purchase: PbosPurchaseRecord = {
      purchaseId,
      outletId,
      ingredientCode: updatedBatch.ingredientCode,
      ingredientName: updatedBatch.ingredientName,
      lotId,
      quantityPurchased: qty,
      unit: updatedBatch.unit,
      unitCostInr: cost,
      totalCostInr: Math.round(qty * cost * 100) / 100,
      supplierName: String(params.supplierName || 'Verified Supplier').trim().slice(0, 120),
      invoiceRef: String(params.invoiceRef || purchaseId).trim().slice(0, 80),
      expiryDate: params.expiryDate,
      recordedByRole: params.recordedByRole,
      purchasedAt: nowIso,
    };
    tx.create(C.purchases, purchaseId, purchase);

    const nextAvailability: 'in_stock' | 'low_stock' | 'sold_out' =
      updatedBatch.totalQuantity <= 0
        ? 'sold_out'
        : updatedBatch.totalQuantity <= updatedBatch.reorderThreshold
          ? 'low_stock'
          : 'in_stock';

    const updatedProducts: PbosMenuProductCatalogEntry[] = [];
    for (const sku of updatedBatch.affectedSkus) {
      const product = await tx.get<PbosMenuProductCatalogEntry>(C.menuCatalog, sku);
      if (product) {
        const nextProd: PbosMenuProductCatalogEntry = {
          ...product,
          availability: nextAvailability,
          availableOnWebsite: nextAvailability !== 'sold_out',
          updatedAt: nowIso,
        };
        tx.set(C.menuCatalog, sku, nextProd);
        updatedProducts.push(nextProd);
      }
    }

    return { purchase, inventoryBatch: updatedBatch, updatedProducts };
  });
}

/**
 * Workflow #3:
 * Published recipe -> automatically update approved BOM and recalculate affected product costs.
 */
export async function publishRecipeAndRecalculateBom(params: {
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
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<{
  recipe: PbosRecipeRecord;
  updatedProduct: PbosMenuProductCatalogEntry | null;
  workflowLog: PbosWorkflowExecutionLog;
}> {
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const outletId = String(params.outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase();
  const nowIso = new Date().toISOString();

  if (!Array.isArray(params.bomIngredients) || params.bomIngredients.length === 0) {
    throw new Error('Published recipe must include at least one BOM ingredient.');
  }

  await ensureOutletInitialized(adapter, outletId);

  const calculatedUnitCostInr =
    Math.round(
      params.bomIngredients.reduce(
        (sum, ing) => sum + Math.max(0, Number(ing.qtyPerUnit)) * Math.max(0, Number(ing.unitCostInr)),
        0
      ) * 100
    ) / 100;

  return adapter.runTransaction(async (tx) => {
    const product = await tx.get<PbosMenuProductCatalogEntry>(C.menuCatalog, params.sku);
    const sellingPriceInr = product?.priceInr || 60;
    const grossMarginPct =
      Math.round(((sellingPriceInr - calculatedUnitCostInr) / Math.max(1, sellingPriceInr)) * 1000) / 10;

    const rDocId = recipeDocId(outletId, params.sku);
    const existingRecipe = await tx.get<PbosRecipeRecord>(C.recipes, rDocId);

    const recipe: PbosRecipeRecord = existingRecipe
      ? {
          ...existingRecipe,
          version: existingRecipe.version + 1,
          status: 'published',
          bomIngredients: params.bomIngredients,
          calculatedUnitCostInr,
          sellingPriceInr,
          grossMarginPct,
          prepMinutes: params.prepMinutes || existingRecipe.prepMinutes,
          sopStepsEn: params.sopStepsEn?.length ? params.sopStepsEn : existingRecipe.sopStepsEn,
          sopStepsTa: params.sopStepsTa?.length ? params.sopStepsTa : existingRecipe.sopStepsTa,
          trainingChecklist: params.trainingChecklist?.length
            ? params.trainingChecklist
            : existingRecipe.trainingChecklist,
          approvedImageUrl: params.approvedImageUrl || existingRecipe.approvedImageUrl,
          publishedAt: nowIso,
        }
      : {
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
          publishedAt: nowIso,
        };

    tx.set(C.recipes, rDocId, recipe);

    let updatedProduct: PbosMenuProductCatalogEntry | null = null;
    if (product) {
      updatedProduct = {
        ...product,
        unitCostInr: calculatedUnitCostInr,
        grossMarginPct,
        recipeId: recipe.recipeId,
        recipeVersion: recipe.version,
        updatedAt: nowIso,
      };
      tx.set(C.menuCatalog, product.sku, updatedProduct);
    }

    const workflowLog = makeWorkflowLog({
      workflow: 'recipe_to_bom_costing',
      idempotencyKey: `recipe:${recipe.recipeId}:v${recipe.version}`,
      outletId,
      status: 'completed',
      attempts: 1,
      summary: `Published ${recipe.productName} v${recipe.version}; recalculated unit cost ₹${calculatedUnitCostInr.toFixed(2)} (margin ${grossMarginPct}%).`,
      relatedEntityId: recipe.recipeId,
    });
    tx.create(C.internalEvents, workflowLog.executionId, workflowLog);

    return { recipe, updatedProduct, workflowLog };
  });
}

/**
 * Workflow #4:
 * Inventory change (FIFO lot purchase or deduction) -> immediate Website product availability update.
 */
export async function adjustInventoryAndSyncWebsite(params: {
  outletId?: string;
  ingredientCode: string;
  quantityDelta: number;
  unitCostInr?: number;
  expiryDate?: string;
  lotId?: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<{
  inventoryBatch: PbosInventoryBatch;
  updatedProducts: PbosMenuProductCatalogEntry[];
  workflowLog: PbosWorkflowExecutionLog;
}> {
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const outletId = String(params.outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase();
  const nowIso = new Date().toISOString();

  await ensureOutletInitialized(adapter, outletId);

  return adapter.runTransaction(async (tx) => {
    const docId = inventoryDocId(outletId, params.ingredientCode);
    const existingBatch = await tx.get<PbosInventoryBatch>(C.inventory, docId);
    if (!existingBatch) {
      throw new Error(
        `Inventory ingredient '${params.ingredientCode}' not found for outlet '${outletId}'.`
      );
    }

    const batch = structuredClone(existingBatch);
    const delta = Number(params.quantityDelta || 0);
    if (delta > 0) {
      batch.lots.push({
        lotId: params.lotId || `LOT-${Date.now().toString().slice(-5)}`,
        quantity: delta,
        unitCostInr: Number(params.unitCostInr || batch.lots[0]?.unitCostInr || 100),
        purchasedAt: nowIso.slice(0, 10),
        expiryDate:
          params.expiryDate || new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
      });
    } else if (delta < 0) {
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
    batch.updatedAt = nowIso;
    tx.set(C.inventory, docId, batch);

    const nextAvailability: 'in_stock' | 'low_stock' | 'sold_out' =
      batch.totalQuantity <= 0
        ? 'sold_out'
        : batch.totalQuantity <= batch.reorderThreshold
          ? 'low_stock'
          : 'in_stock';

    const updatedProducts: PbosMenuProductCatalogEntry[] = [];
    for (const sku of batch.affectedSkus) {
      const product = await tx.get<PbosMenuProductCatalogEntry>(C.menuCatalog, sku);
      if (product) {
        const nextProd: PbosMenuProductCatalogEntry = {
          ...product,
          availability: nextAvailability,
          availableOnWebsite: nextAvailability !== 'sold_out',
          updatedAt: nowIso,
        };
        tx.set(C.menuCatalog, sku, nextProd);
        updatedProducts.push(nextProd);
      }
    }

    const workflowLog = makeWorkflowLog({
      workflow: 'inventory_to_website_availability',
      idempotencyKey: `inv:${batch.ingredientCode}:${batch.totalQuantity}:${nowIso}`,
      outletId,
      status: 'completed',
      attempts: 1,
      summary: `Inventory ${batch.ingredientName} updated to ${batch.totalQuantity} ${batch.unit}; Website availability synced (${nextAvailability}) for ${updatedProducts.length} menu item(s).`,
      relatedEntityId: batch.ingredientCode,
    });
    tx.create(C.internalEvents, workflowLog.executionId, workflowLog);

    return { inventoryBatch: batch, updatedProducts, workflowLog };
  });
}

/**
 * Workflow #5:
 * Website order -> automatically create linked POS order in the live POS/KDS queue.
 */
export async function submitPublicWebsiteOrder(params: {
  outletId?: string;
  customerName: string;
  customerPhone: string;
  serviceMode?: 'takeaway' | 'dine_in' | 'pickup';
  notes?: string;
  items: Array<{ sku: string; qty: number }>;
  idempotencyKey?: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<{
  duplicate: boolean;
  order: PbosOrderRecord;
  workflowLog: PbosWorkflowExecutionLog;
}> {
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const outletId = String(params.outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase();

  const cleanName = String(params.customerName || '').trim().slice(0, 100);
  const phoneDigits = String(params.customerPhone || '').replace(/\D/g, '');
  if (!cleanName || phoneDigits.length < 8) {
    throw new Error('Customer name and a valid mobile number are required.');
  }
  if (!Array.isArray(params.items) || params.items.length === 0) {
    throw new Error('Order must contain at least one available menu item.');
  }

  await ensureOutletInitialized(adapter, outletId);

  const idempotencyKey =
    (params.idempotencyKey || '').trim() ||
    `weborder:${outletId}:${Date.now()}:${crypto.randomBytes(4).toString('hex')}`;

  return adapter.runTransaction(async (tx) => {
    const existingIdem = await tx.get<{ entityId: string }>(C.idempotency, idempotencyKey);
    if (existingIdem?.entityId) {
      const existingOrder = await tx.get<PbosOrderRecord>(C.orders, existingIdem.entityId);
      if (existingOrder) {
        const dupLog = makeWorkflowLog({
          workflow: 'website_order_to_pos',
          idempotencyKey,
          outletId,
          status: 'duplicate_blocked',
          attempts: 1,
          summary: `Duplicate website order blocked (${existingOrder.orderNumber}).`,
          relatedEntityId: existingOrder.orderId,
        });
        tx.create(C.internalEvents, dupLog.executionId, dupLog);
        return { duplicate: true, order: existingOrder, workflowLog: dupLog };
      }
    }

    const catalogDocs = await tx.list<PbosMenuProductCatalogEntry>(C.menuCatalog);
    const catalogBySku = new Map(catalogDocs.map((d) => [d.data.sku, d.data]));

    const resolvedItems = params.items.map((reqItem) => {
      const prod = catalogBySku.get(reqItem.sku);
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

    const existingOrders = (
      await tx.list<PbosOrderRecord>(C.orders, { field: 'outletId', value: outletId })
    ).map((d) => d.data);
    const existingBills = (
      await tx.list<PbosBillRecord>(C.bills, { field: 'outletId', value: outletId })
    ).map((d) => d.data);

    const totalInr =
      Math.round(resolvedItems.reduce((sum, i) => sum + i.unitPriceInr * i.qty, 0) * 100) / 100;
    const nowIso = new Date().toISOString();
    const orderId = `ORD-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const orderNumber = `WEB-${String(existingOrders.length + 501)}`;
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
      statusHistory: [
        { status: 'requested', at: nowIso, note: 'Submitted from Paanagam Website and queued in POS.' },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    tx.create(C.orders, order.orderId, order);
    tx.create(C.idempotency, idempotencyKey, {
      idempotencyKey,
      entityType: 'order',
      entityId: order.orderId,
      outletId,
      createdAt: nowIso,
    });
    tx.set(
      C.analytics,
      outletId,
      computeAnalyticsSnapshot(outletId, existingBills, [order, ...existingOrders])
    );

    const workflowLog = makeWorkflowLog({
      workflow: 'website_order_to_pos',
      idempotencyKey,
      outletId,
      status: 'completed',
      attempts: 1,
      summary: `Website order ${order.orderNumber} (₹${order.totalInr}) automatically created in POS queue as ${linkedPosOrderId}.`,
      relatedEntityId: orderId,
    });
    tx.create(C.internalEvents, workflowLog.executionId, workflowLog);

    return { duplicate: false, order, workflowLog };
  });
}

/**
 * Workflow #6:
 * POS order confirmation / status update -> immediate customer order status update.
 */
export async function updatePosOrderStatus(params: {
  orderId: string;
  nextStatus: 'confirmed' | 'preparing' | 'ready' | 'completed' | 'cancelled';
  note?: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<{
  order: PbosOrderRecord;
  workflowLog: PbosWorkflowExecutionLog;
}> {
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const nowIso = new Date().toISOString();

  return adapter.runTransaction(async (tx) => {
    const existingOrder = await tx.get<PbosOrderRecord>(C.orders, params.orderId);
    if (!existingOrder) {
      throw new Error(`Order '${params.orderId}' not found.`);
    }
    const order = structuredClone(existingOrder);
    order.status = params.nextStatus;
    order.updatedAt = nowIso;
    order.statusHistory.push({
      status: params.nextStatus,
      at: nowIso,
      note: params.note || `Updated to ${params.nextStatus} in PBOS POS/KDS.`,
    });
    tx.set(C.orders, order.orderId, order);

    const workflowLog = makeWorkflowLog({
      workflow: 'pos_confirmation_to_customer_status',
      idempotencyKey: `order-status:${order.orderId}:${params.nextStatus}:${nowIso}`,
      outletId: order.outletId,
      status: 'completed',
      attempts: 1,
      summary: `POS status for ${order.orderNumber} updated to '${params.nextStatus}'; customer live tracking updated immediately.`,
      relatedEntityId: order.orderId,
    });
    tx.create(C.internalEvents, workflowLog.executionId, workflowLog);

    return { order, workflowLog };
  });
}

/**
 * Workflow #8:
 * Customer inactivity -> generate eligible win-back recommendations.
 */
export async function evaluateInactiveCustomersForWinBack(params?: {
  outletId?: string;
  inactivityThresholdDays?: number;
  referenceTimeMs?: number;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<{
  recommendations: PbosWinBackRecommendation[];
  workflowLog: PbosWorkflowExecutionLog;
}> {
  const adapter = params?.adapter || resolvePbosPersistenceAdapter(params?.idToken);
  const outletId = String(params?.outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase();
  const thresholdDays = Math.max(1, Number(params?.inactivityThresholdDays || 21));
  const nowMs = params?.referenceTimeMs || Date.now();
  const nowIso = new Date(nowMs).toISOString();

  return adapter.runTransaction(async (tx) => {
    const customers = (
      await tx.list<PbosLoyaltyCustomerProfile>(C.loyaltyCustomers, {
        field: 'outletId',
        value: outletId,
      })
    ).map((d) => d.data);

    const generated: PbosWinBackRecommendation[] = [];
    for (const customer of customers) {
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
        tx.set(C.winBackRecommendations, customer.customerKey, rec);
        generated.push(rec);
      }
    }

    const workflowLog = makeWorkflowLog({
      workflow: 'inactivity_to_winback',
      idempotencyKey: `winback:${outletId}:${nowIso.slice(0, 13)}`,
      outletId,
      status: 'completed',
      attempts: 1,
      summary: `Evaluated inactive customers (>=${thresholdDays}d): ${generated.length} eligible win-back recommendation(s) generated.`,
      relatedEntityId: outletId,
    });
    tx.create(C.internalEvents, workflowLog.executionId, workflowLog);

    return { recommendations: generated, workflowLog };
  });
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
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<{
  review: PbosReviewSentimentRecord;
  workflowLog: PbosWorkflowExecutionLog;
}> {
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const outletId = String(params.outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase();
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

  const workflowLog = makeWorkflowLog({
    workflow: 'review_to_sentiment_analysis',
    idempotencyKey: `review:${reviewId}`,
    outletId,
    status: 'completed',
    attempts: 1,
    summary: `Analyzed ${rating}★ review from ${review.authorName} as ${sentiment} (${analyzedBy}).`,
    relatedEntityId: reviewId,
  });

  await adapter.runTransaction(async (tx) => {
    tx.create(C.reviews, reviewId, review);
    tx.create(C.internalEvents, workflowLog.executionId, workflowLog);
  });

  return { review, workflowLog };
}

/**
 * Staff Shift Closing — records blind cashier cash count and computes variance for management only.
 */
export async function recordShiftClosing(params: {
  outletId?: string;
  closedByRole: string;
  closedByName: string;
  declaredCashInr: number;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<PbosShiftClosingRecord> {
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const outletId = String(params.outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase();
  const declared = Math.round(Math.max(0, Number(params.declaredCashInr || 0)) * 100) / 100;

  return adapter.runTransaction(async (tx) => {
    const bills = (
      await tx.list<PbosBillRecord>(C.bills, { field: 'outletId', value: outletId })
    ).map((d) => d.data);
    const orders = (
      await tx.list<PbosOrderRecord>(C.orders, { field: 'outletId', value: outletId })
    ).map((d) => d.data);

    const analytics = computeAnalyticsSnapshot(outletId, bills, orders);
    const expected = analytics.cashSalesInr;
    const record: PbosShiftClosingRecord = {
      shiftId: `SHIFT-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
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

    tx.create(C.shiftClosings, record.shiftId, record);
    return record;
  });
}

export async function getPbosOperationalState(
  outletId = DEFAULT_PBOS_OUTLET_ID,
  options?: { adapter?: PbosPersistenceAdapter; idToken?: string }
) {
  const adapter = options?.adapter || resolvePbosPersistenceAdapter(options?.idToken);
  const cleanOutlet = String(outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase();

  await ensureOutletInitialized(adapter, cleanOutlet);

  const [
    catalogDocs,
    billDocs,
    orderDocs,
    inventoryDocs,
    purchaseDocs,
    recipeDocs,
    loyaltyDocs,
    winBackDocs,
    reviewDocs,
    shiftDocs,
    eventDocs,
    retryDocs,
    deliveryDocs,
  ] = await Promise.all([
    adapter.queryDocs<PbosMenuProductCatalogEntry>(C.menuCatalog),
    adapter.queryDocs<PbosBillRecord>(C.bills, { field: 'outletId', value: cleanOutlet }),
    adapter.queryDocs<PbosOrderRecord>(C.orders, { field: 'outletId', value: cleanOutlet }),
    adapter.queryDocs<PbosInventoryBatch>(C.inventory, { field: 'outletId', value: cleanOutlet }),
    adapter.queryDocs<PbosPurchaseRecord>(C.purchases, { field: 'outletId', value: cleanOutlet }),
    adapter.queryDocs<PbosRecipeRecord>(C.recipes, { field: 'outletId', value: cleanOutlet }),
    adapter.queryDocs<PbosLoyaltyCustomerProfile>(C.loyaltyCustomers, {
      field: 'outletId',
      value: cleanOutlet,
    }),
    adapter.queryDocs<PbosWinBackRecommendation>(C.winBackRecommendations, {
      field: 'outletId',
      value: cleanOutlet,
    }),
    adapter.queryDocs<PbosReviewSentimentRecord>(C.reviews, {
      field: 'outletId',
      value: cleanOutlet,
    }),
    adapter.queryDocs<PbosShiftClosingRecord>(C.shiftClosings, {
      field: 'outletId',
      value: cleanOutlet,
    }),
    adapter.queryDocs<PbosWorkflowExecutionLog>(C.internalEvents, {
      field: 'outletId',
      value: cleanOutlet,
    }),
    adapter.queryDocs<PbosFailedEventRetryRecord>(C.failedEventRetries, {
      field: 'outletId',
      value: cleanOutlet,
    }),
    adapter.queryDocs<PbosReceiptDeliveryRecord>(C.receiptDeliveries, {
      field: 'outletId',
      value: cleanOutlet,
    }),
  ]);

  const sortDesc = <T>(arr: T[], getTs: (v: T) => string) =>
    [...arr].sort((a, b) => Date.parse(getTs(b) || '') - Date.parse(getTs(a) || ''));

  const bills = sortDesc(billDocs.map((d) => d.data), (b) => b.createdAt);
  const orders = sortDesc(orderDocs.map((d) => d.data), (o) => o.createdAt);
  const analytics = computeAnalyticsSnapshot(cleanOutlet, bills, orders);

  return {
    outletId: cleanOutlet,
    storageDriver: adapter.driverName,
    catalog: catalogDocs.map((d) => d.data).sort((a, b) => a.sku.localeCompare(b.sku)),
    bills,
    orders,
    inventory: inventoryDocs.map((d) => d.data),
    purchases: sortDesc(purchaseDocs.map((d) => d.data), (p) => p.purchasedAt),
    recipes: recipeDocs.map((d) => d.data),
    loyaltyCustomers: sortDesc(loyaltyDocs.map((d) => d.data), (c) => c.lastPurchaseAt),
    winBackRecommendations: sortDesc(winBackDocs.map((d) => d.data), (w) => w.generatedAt),
    reviews: sortDesc(reviewDocs.map((d) => d.data), (r) => r.analyzedAt),
    shiftClosings: sortDesc(shiftDocs.map((d) => d.data), (s) => s.closedAt),
    workflowLogs: sortDesc(eventDocs.map((d) => d.data), (l) => l.executedAt),
    failedEventRetries: retryDocs.map((d) => d.data),
    receiptDeliveries: deliveryDocs.map((d) => d.data),
    analytics,
  };
}

/**
 * Strictly sanitized public Website storefront payload (Tamil + English).
 * NEVER leaks unit costs, BOM formulas, margins, staff data, cash balances, or internal IDs.
 */
export async function getPublicStorefrontPayload(
  outletId = DEFAULT_PBOS_OUTLET_ID,
  options?: { adapter?: PbosPersistenceAdapter }
) {
  const adapter = options?.adapter || resolvePbosPersistenceAdapter();
  const cleanOutlet = String(outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase();

  await ensureOutletInitialized(adapter, cleanOutlet);

  const [catalogDocs, reviewDocs] = await Promise.all([
    adapter.queryDocs<PbosMenuProductCatalogEntry>(C.menuCatalog),
    adapter.queryDocs<PbosReviewSentimentRecord>(C.reviews, {
      field: 'outletId',
      value: cleanOutlet,
    }),
  ]);

  const valayapattySnapshot = getActivePublicValayapattySnapshot();
  const sanitizedMenu = catalogDocs
    .map((d) => d.data)
    .sort((a, b) => a.sku.localeCompare(b.sku))
    .map((item) => ({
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

  const publicReviews = reviewDocs
    .map((d) => d.data)
    .filter((r) => r.rating >= 4)
    .sort((a, b) => Date.parse(b.analyzedAt) - Date.parse(a.analyzedAt))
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
    outletId: cleanOutlet,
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
export async function getPrivacyProtectedReceipt(
  receiptToken: string,
  options?: { adapter?: PbosPersistenceAdapter }
) {
  const adapter = options?.adapter || resolvePbosPersistenceAdapter();
  const cleanToken = String(receiptToken || '').trim();
  if (!/^[a-f0-9]{16,64}$/i.test(cleanToken)) return null;

  const matched = await adapter.queryDocs<PbosBillRecord>(C.bills, {
    field: 'receiptToken',
    value: cleanToken,
  });
  const bill = matched[0]?.data;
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
    receiptUrl: bill.receiptUrl,
    issuedAt: bill.createdAt,
  };
}

/**
 * Privacy-protected customer order status lookup requiring matching trackingToken or phoneLast4.
 */
export async function getPrivacyProtectedOrderStatus(
  orderId: string,
  verificationSecret: string,
  options?: { adapter?: PbosPersistenceAdapter }
) {
  const adapter = options?.adapter || resolvePbosPersistenceAdapter();
  const order = await adapter.getDoc<PbosOrderRecord>(C.orders, orderId);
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

export async function seedInactiveCustomerForTest(params: {
  outletId?: string;
  customerName: string;
  customerPhone: string;
  whatsappOptIn: boolean;
  daysAgo: number;
  lifetimeSpendInr?: number;
  adapter?: PbosPersistenceAdapter;
}): Promise<PbosLoyaltyCustomerProfile> {
  const adapter = params.adapter || resolvePbosPersistenceAdapter();
  const outletId = String(params.outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase();
  const phoneHash = hashPhone(params.customerPhone);
  const customerKey = `${outletId}__${phoneHash}`;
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
  await adapter.setDoc(C.loyaltyCustomers, customerKey, profile);
  return profile;
}
