import { validateCounterTenders } from './pbos-commercial-pricing.ts';
import { authorizeCreditExposure } from './pbos-credit-authorization.ts';
import type { FinanceContext } from './pbos-finance-scope.ts';
import { quantityToScaled, scaledToQuantity, calculateBatchCostPaise, calculateRemainingBatchValue, requirePaise, safeInteger, sumPaise, calculateExactGst, splitGstPaise } from './pbos-exact-money.ts';
import { cashierShiftKey, normalizeCanonicalShift } from './pbos-shift-accounting.ts';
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
import type { Product, Sale, PaymentSplit } from '../domain/pos/types/domain.ts';
import { validateSplitPayments } from '../domain/pos/engines/posEngine.ts';
import { convertUnitQty } from '../domain/pos/engines/unitConversionEngine.ts';
import { buildJournalEntriesForSale } from '../domain/pos/engines/accountingEngine.ts';
import { priceCommercialCheckout, scopedCatalog, type CommercialCheckout } from './pbos-commercial-pricing.ts';
import { stageReceiptIntent, dispatchReceiptIntent, type ReceiptIntent } from './pbos-receipt-outbox.ts';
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
  | 'inventory_reorder_trigger'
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
  | 'acceptance_uncertain'
  | 'not_requested'
  | 'pending_dispatch'
  | 'api_submitted'
  | 'queued_retry'
  | 'provider_failed'
  | 'skipped_no_opt_in';

export interface PbosBillRecord {
  orgId?: number;
  costingStatus?: 'complete' | 'incomplete';
  cashAudit?: {receivedPaise:number;appliedPaise:number;changePaise:number};
  commercialSale?: Sale;
  creditAuthorization?: { customerId:string; status:'APPROVED'; journalId:string; policyId:string; approvedBy:string };
  outstandingPaise?: number;
  inventoryAllocations?: Array<{ consumedValuePaise?: number; remainingValuePaise?: number; ingredientCode: string; lotId: string; quantity: number; unitCostInr: number; purchasedAt: string; expiryDate: string }>;
  billId: string;
  billNumber: string;
  outletId: string;
  orderId: string | null;
  sourceChannel: 'pos_counter' | 'pos_offline' | 'website' | 'whatsapp' | 'falooda_pos';
  paymentMode: 'upi' | 'cash' | 'card' | 'split';
  paymentStatus: 'confirmed' | 'pending' | 'refunded' | 'cancelled';
  cancelledAt?: string;
  heldBillId?: string;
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
  acceptanceStatus: 'pending' | 'accepted_by_provider' | 'queued_retry' | 'failed_max_attempts' | 'acceptance_uncertain';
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
  status: 'pending_retry' | 'resolved' | 'exhausted' | 'awaiting_reconciliation';
  lastError: string;
  nextRetryAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface PbosOrderRecord {
  linkedBillId?: string;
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
  quarantinedQuantity?: number;
  rotationPolicy?: 'FIFO' | 'FEFO';
  ingredientCode: string;
  ingredientName: string;
  unit: 'kg' | 'ltr' | 'pcs' | 'g' | 'ml';
  outletId: string;
  lots: Array<{
    lotId: string;
    remainingValuePaise?: number;
    quantity: number;
    unitCostInr: number;
    purchasedAt: string;
    expiryDate: string;
  }>;
  totalQuantity: number;
  reorderThreshold: number;
  safetyThreshold?: number;
  affectedSkus: string[];
  updatedAt: string;
}

export interface PbosProcurementAlertRecord {
  alertId: string;
  outletId: string;
  ingredientCode: string;
  ingredientName: string;
  unit: 'kg' | 'ltr' | 'pcs' | 'g' | 'ml';
  currentQuantity: number;
  reorderThreshold: number;
  safetyThreshold: number;
  suggestedReorderQty: number;
  notifyRole: 'procurement_manager';
  affectedSkus: string[];
  status: 'active' | 'acknowledged' | 'resolved';
  triggerSource: 'pos_sale' | 'manual_adjustment' | 'purchase_lot' | 'sync_check';
  triggeredAt: string;
  updatedAt: string;
  acknowledgedByUid?: string | null;
  acknowledgedAt?: string | null;
  resolvedAt?: string | null;
}

export function calculateSafetyThreshold(
  batch: Pick<PbosInventoryBatch, 'reorderThreshold' | 'safetyThreshold'>
): number {
  if (
    typeof batch.safetyThreshold === 'number' &&
    Number.isFinite(batch.safetyThreshold) &&
    batch.safetyThreshold > 0
  ) {
    return Math.round(batch.safetyThreshold * 100) / 100;
  }
  const base = Math.max(0, Number(batch.reorderThreshold || 0));
  return Math.max(base, Math.round(base * 1.25 * 100) / 100);
}

async function syncProcurementReorderAlertTx(
  tx: PbosTransactionContext,
  params: {
    outletId: string;
    batch: PbosInventoryBatch;
    triggerSource: PbosProcurementAlertRecord['triggerSource'];
    nowIso: string;
  }
): Promise<PbosProcurementAlertRecord | null> {
  const { outletId, batch, triggerSource, nowIso } = params;
  const safetyThreshold = calculateSafetyThreshold(batch);
  const alertId = `${outletId}__${batch.ingredientCode}`;
  const existing = await tx.get<PbosProcurementAlertRecord>(C.procurementAlerts, alertId);

  if (batch.totalQuantity <= safetyThreshold) {
    const suggestedReorderQty = Math.max(
      1,
      Math.round((safetyThreshold * 2 - batch.totalQuantity) * 100) / 100
    );
    const shouldReopen =
      !existing || existing.status === 'resolved' || batch.totalQuantity < existing.currentQuantity;
    const nextStatus: PbosProcurementAlertRecord['status'] = shouldReopen
      ? 'active'
      : existing.status;

    const record: PbosProcurementAlertRecord = {
      alertId,
      outletId,
      ingredientCode: batch.ingredientCode,
      ingredientName: batch.ingredientName,
      unit: batch.unit,
      currentQuantity: batch.totalQuantity,
      reorderThreshold: batch.reorderThreshold,
      safetyThreshold,
      suggestedReorderQty,
      notifyRole: 'procurement_manager',
      affectedSkus: batch.affectedSkus || [],
      status: nextStatus,
      triggerSource,
      triggeredAt: shouldReopen ? nowIso : existing.triggeredAt,
      updatedAt: nowIso,
      acknowledgedByUid: shouldReopen ? null : existing?.acknowledgedByUid ?? null,
      acknowledgedAt: shouldReopen ? null : existing?.acknowledgedAt ?? null,
      resolvedAt: null,
    };
    tx.set(C.procurementAlerts, alertId, record);

    if (shouldReopen) {
      const reorderLog = makeWorkflowLog({
        workflow: 'inventory_reorder_trigger',
        idempotencyKey: `reorder:${alertId}:${batch.totalQuantity}:${nowIso}`,
        outletId,
        status: 'completed',
        attempts: 1,
        summary: `Procurement alert created for manager review: ${batch.ingredientName} (${batch.totalQuantity} ${batch.unit}) dropped below safety threshold (${safetyThreshold} ${batch.unit}). Suggested reorder: ${suggestedReorderQty} ${batch.unit}.`,
        relatedEntityId: alertId,
      });
      tx.create(C.internalEvents, reorderLog.executionId, reorderLog);
    }
    return record;
  }

  if (existing && existing.status !== 'resolved') {
    const resolved: PbosProcurementAlertRecord = {
      ...existing,
      currentQuantity: batch.totalQuantity,
      safetyThreshold,
      status: 'resolved',
      resolvedAt: nowIso,
      updatedAt: nowIso,
    };
    tx.set(C.procurementAlerts, alertId, resolved);
    return resolved;
  }

  return existing || null;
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
  sizeVariantMultipliers?: Partial<Record<'SMALL' | 'REGULAR' | 'LARGE', number>>;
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
  commercialProduct?: Product;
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
    requireReceiptSafety: true,
    forceSandbox: isTestStoreModeEnabled(),
    restaurantId: 1,
    ownerUid: 'pbos-system',
    phoneNumberId,
    accessToken,
    recipientPhone: input.customerPhone,
    customerName: input.customerName,
    mode: 'text',
    messageText,
    bypass24HourWindowCheck: false,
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

export function computeAnalyticsSnapshot(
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
    if (bill.commercialSale) {
      for (const tender of bill.commercialSale.paymentSplits) {
        if (tender.method === 'CASH') cash += tender.amountPaise / 100;
        else if (tender.method === 'UPI' || tender.method === 'ONLINE') upi += tender.amountPaise / 100;
        else if (tender.method === 'CARD') card += tender.amountPaise / 100;
      }
    }
    else if (bill.paymentMode === 'cash') cash += bill.grandTotalInr;
    else if (bill.paymentMode === 'upi') upi += bill.grandTotalInr;
    else if (bill.paymentMode === 'card') card += bill.grandTotalInr;
    // Legacy split bills without tender evidence remain unallocated; never invent a 50/50 split.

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
async function getOutletCatalogRecord(tx: PbosTransactionContext, outletId: string, sku: string) {
  const id = `${outletId}__${sku}`;
  const scoped = await tx.get<PbosMenuProductCatalogEntry>(C.menuCatalog, id);
  if (scoped?.outletId === outletId) return { id, product: scoped };
  if (outletId !== DEFAULT_PBOS_OUTLET_ID) return null;
  const legacy = await tx.get<PbosMenuProductCatalogEntry>(C.menuCatalog, sku);
  return legacy && (!legacy.outletId || legacy.outletId === outletId) ? { id: sku, product: legacy } : null;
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
  updated.lots.sort((a, b) => (updated.rotationPolicy === 'FEFO'
    ? String(a.expiryDate || '9999').localeCompare(String(b.expiryDate || '9999')) : 0)
    || String(a.purchasedAt).localeCompare(String(b.purchasedAt)) || a.lotId.localeCompare(b.lotId));
  let remaining = quantityToScaled(quantityToDeduct);

  for (const lot of updated.lots) {
    if (lot.expiryDate && lot.expiryDate.slice(0, 10) < nowIso.slice(0, 10)) continue;
    if (remaining <= 0n) break;
    const available = quantityToScaled(lot.quantity);
    const take = available < remaining ? available : remaining;
    const beforeValue = lot.remainingValuePaise ?? calculateBatchCostPaise(lot.quantity,lot.unitCostInr);
    lot.remainingValuePaise = calculateRemainingBatchValue(available-take,available,beforeValue);
    lot.quantity = scaledToQuantity(available-take);
    remaining -= take;
  }

  if (remaining > 0n) {
    throw new PbosPersistenceError(
      'INSUFFICIENT_STOCK',
      `Insufficient FIFO stock for ${updated.ingredientName} (${updated.ingredientCode}): short by ${scaledToQuantity(remaining)} ${updated.unit}.`,
      409
    );
  }

  updated.lots = updated.lots.filter((l) => l.quantity > 0);
  updated.totalQuantity =
    scaledToQuantity(updated.lots.filter((lot) => !lot.expiryDate || lot.expiryDate.slice(0,10) >= nowIso.slice(0,10)).reduce((sum,l)=>sum+quantityToScaled(l.quantity),0n));
  updated.quarantinedQuantity = updated.lots.filter((lot) => lot.expiryDate && lot.expiryDate.slice(0,10) < nowIso.slice(0,10)).reduce((sum,lot) => sum + lot.quantity, 0);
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
  /** Internal verified finance context only; never bind from request JSON. */
  authorizedCredit?: { context:FinanceContext; customerId:string };
  orderId?: string | null;
  sourceChannel?: 'pos_counter' | 'pos_offline' | 'website' | 'whatsapp' | 'falooda_pos';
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
  commercial?: CommercialCheckout;
  createdByUid?: string;
  orgId?: number;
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

  // Transport channel is deliberately excluded: an online capture can be recovered offline.
  const canonicalJson=(value:unknown):string=>JSON.stringify(value,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
  const checkoutFingerprint=crypto.createHash('sha256').update(canonicalJson({
    outletId,orgId:params.orgId??null,actor:params.createdByUid??null,orderId:params.orderId??null,
    paymentMode:params.paymentMode,paymentStatus,paymentReference:params.paymentReference??null,
    items:params.items,commercial:params.commercial??null,deductInventory:params.deductInventory!==false,
    customerPhone:String(params.customerPhone||'').trim(),whatsappOptIn:Boolean(params.whatsappOptIn)
  })).digest('hex');
  const credit = params.authorizedCredit;
  if (params.authorizedCredit !== undefined) throw new PbosPersistenceError('INVALID_CREDIT_CHECKOUT','Paanagam counter sales require immediate payment; credit checkout is disabled.',422);
  if (credit && (!params.commercial || params.commercial.tenders.length !== 0 || params.paymentStatus !== 'pending' || !rawProvidedKey || params.sourceChannel !== 'pos_counter' || params.orderId || params.deductInventory === false || credit.context.orgId !== params.orgId || credit.context.outletId !== outletId || credit.context.uid !== params.createdByUid)) {
    throw new PbosPersistenceError('INVALID_CREDIT_CHECKOUT','Internal credit checkout requires scoped unpaid counter invoice and explicit key.',422);
  }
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
    const existingIdem = await tx.get<{ entityId: string; checkoutFingerprint?:string }>(C.idempotency, idempotencyKey);
    if (existingIdem?.entityId) {
      const existingBill = await tx.get<PbosBillRecord>(C.bills, existingIdem.entityId);
      if (existingBill) {
        if (existingBill.outletId !== outletId || (params.orgId !== undefined && existingBill.orgId !== params.orgId)) {
          throw new PbosPersistenceError('IDEMPOTENCY_OUTLET_CONFLICT', 'This bill key belongs to another outlet.', 409);
        }
        if(existingIdem.checkoutFingerprint&&existingIdem.checkoutFingerprint!==checkoutFingerprint)throw new PbosPersistenceError('CHECKOUT_REPLAY_CONFLICT','Original checkout differs; retain for reconciliation.',409);
        if(params.commercial?.cashReceivedPaise!==undefined&&existingBill.cashAudit?.receivedPaise!==params.commercial.cashReceivedPaise)throw new PbosPersistenceError('CASH_AUDIT_REPLAY_CONFLICT','Bill key has a different cash received amount.',409);
        if (Boolean(existingBill.creditAuthorization) !== Boolean(credit) || (credit && existingBill.creditAuthorization?.customerId !== credit.customerId)) throw new PbosPersistenceError('CREDIT_IDEMPOTENCY_CONFLICT','Bill key has different credit authorization.',409);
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

    // Both workflows also write the shift below: a query alone does not protect against new sale phantoms.
    const shiftKey = cashierShiftKey(outletId, params.createdByUid || '', params.orgId || 0);
    const cashierShiftPointer = params.createdByUid ? await tx.get<{ shiftId: string }>(C.activeShifts, shiftKey) : null;
    const shiftRequirement = params.createdByUid ? await tx.get<{ shiftRequired: boolean }>(C.posSettings,
      `${shiftKey}__shiftRequired`) : null;
    const rawShift = cashierShiftPointer ? await tx.get<any>(C.shifts, cashierShiftPointer.shiftId) : null;
    const activeShift = rawShift && normalizeCanonicalShift(rawShift);
    if (cashierShiftPointer && (!activeShift || (params.orgId !== undefined && activeShift.orgId !== params.orgId) || activeShift.outletId !== outletId || activeShift.cashierUid !== params.createdByUid || activeShift.status !== 'OPEN')) {
      throw new PbosPersistenceError('SHIFT_STATE_CONFLICT', 'Active cashier shift requires reconciliation before checkout.', 409);
    }
    if (params.commercial && shiftRequirement?.shiftRequired && !cashierShiftPointer) {
      throw new PbosPersistenceError('OPEN_SHIFT_REQUIRED', 'Your shift is closed. Have an authorized manager open the next shift before collecting payment.', 409);
    }
    if (params.orgId !== undefined && params.sourceChannel === 'pos_offline') {
      if (!activeShift) throw new PbosPersistenceError('OFFLINE_SHIFT_REQUIRED', 'Verified active shift required for queued capture.', 409);
      if (!params.offlineCreatedAt || !Number.isFinite(Date.parse(params.offlineCreatedAt)) || Date.parse(params.offlineCreatedAt) < Date.parse(activeShift.openedAt) || Date.parse(params.offlineCreatedAt) > Date.parse(nowIso)) {
        throw new PbosPersistenceError('OFFLINE_SHIFT_MISMATCH', 'Capture outside active shift; reconcile manually.', 409);
      }
    }
    const catalogDocs = await tx.list<PbosMenuProductCatalogEntry>(C.menuCatalog);
    const pricingCatalog = scopedCatalog(catalogDocs.map((d) => d.data), outletId);
    const catalogIdBySku = new Map(catalogDocs.filter((d) => pricingCatalog.includes(d.data)).map((d) => [d.data.sku, d.id]));
    const catalogBySku = new Map(pricingCatalog.map((item) => [item.sku, item]));
    const commercial = params.commercial ? priceCommercialCheckout(pricingCatalog, params.commercial, paymentStatus === 'confirmed') : null;
    const creditApproval = credit && commercial ? await authorizeCreditExposure(tx,credit.context,credit.customerId,commercial.totals.totalPaise) : null;
    if (params.commercial?.heldBillId) {
      const held = await tx.get<any>(C.heldBills, params.commercial.heldBillId);
      if (!held || held.outletId !== outletId || held.orgId !== params.orgId || held.status !== 'held') {
        throw new PbosPersistenceError('HELD_BILL_CONFLICT', 'Held bill is unavailable or was already checked out.', 409);
      }
      tx.set(C.heldBills, params.commercial.heldBillId, { ...held, status: 'billed', billId, updatedAt: nowIso });
    }
    const linkedOrder = params.orderId ? await tx.get<PbosOrderRecord>(C.orders, params.orderId) : null;
    if (params.orderId && (!linkedOrder || linkedOrder.outletId !== outletId)) throw new PbosPersistenceError('ORDER_SCOPE_CONFLICT', 'Order does not belong to this outlet.', 404);
    if (linkedOrder?.linkedBillId) throw new PbosPersistenceError('ORDER_ALREADY_BILLED', 'This order already has a canonical bill.', 409);

    const lines: PbosBillLineItem[] = commercial ? commercial.totals.items.map((item, index) => ({
      sku: params.commercial!.lines[index].sku, name: item.name, tamilName: item.tamilName, qty: item.qty,
      unitPriceInr: (item.unitPricePaise + item.modifierTotalPaise) / 100, gstRatePct: item.taxRatePercent,
      lineSubtotalInr: (item.lineTotalPaise - item.taxPaise) / 100,
      lineGstInr: item.taxPaise / 100, lineTotalInr: item.lineTotalPaise / 100,
    })) : params.items.map((item) => {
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
      if (unitPrice === undefined || !Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 100_000) {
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
    const allocations: NonNullable<PbosBillRecord['inventoryAllocations']> = [];
    const lineCosts = new Map<number, number>();

    if (params.deductInventory !== false) {
      for (const [lineIndex, line] of lines.entries()) {
        const recipe = recipeBySku.get(line.sku);
        if (recipe && recipe.status !== 'published') throw new PbosPersistenceError('RECIPE_NOT_PUBLISHED', 'Draft recipes cannot change active billing.', 409);
        const choice = commercial?.lines[lineIndex];
        const multiplier = choice ? recipe?.sizeVariantMultipliers?.[choice.sizeVariant] ?? 1 : 1;
        if (!Number.isFinite(multiplier) || multiplier <= 0) throw new PbosPersistenceError('INVALID_BOM_MULTIPLIER', 'Invalid recipe size multiplier.', 422);
        const ingredients = (recipe?.bomIngredients || []).map((bom) => ({ ...bom, qtyPerUnit: bom.qtyPerUnit * multiplier }));
        for (const modifier of choice?.selectedModifiers || []) for (const rule of choice!.product.modifierBomRules?.filter((r) => r.modifierId === modifier.id) || []) {
          ingredients.push({ ingredientCode: rule.ingredientId, ingredientName: rule.ingredientId, qtyPerUnit: rule.qty,
            unit: (rule.unit === 'l' ? 'ltr' : rule.unit === 'nos' ? 'pcs' : rule.unit) as PbosBomIngredient['unit'], unitCostInr: 0 });
        }
        for (const bom of ingredients) {
          if (!Number.isFinite(bom.qtyPerUnit) || bom.qtyPerUnit <= 0) throw new PbosPersistenceError('INVALID_BOM_QUANTITY', 'BOM quantity must be positive and finite.', 422);
          const currentBatch =
            modifiedBatches.get(bom.ingredientCode) || inventoryMap.get(bom.ingredientCode);
          if (!currentBatch) {
            throw new PbosPersistenceError('INVENTORY_NOT_CONFIGURED', `Missing inventory for BOM ingredient '${bom.ingredientCode}'.`, 409);
          }
          let neededQty: number;
          try { neededQty = convertUnitQty({ qty: bom.qtyPerUnit * line.qty,
            fromUnit: bom.unit === 'ltr' ? 'l' : bom.unit, toUnit: currentBatch.unit === 'ltr' ? 'l' : currentBatch.unit }); }
          catch (error: any) { throw new PbosPersistenceError('INVALID_BOM_UNIT', error.message, 422); }
          const deducted = deductFifoFromBatch(currentBatch, neededQty, nowIso);
          for (const lot of currentBatch.lots) {
            const remaining = deducted.lots.find((next) => next.lotId === lot.lotId)?.quantity || 0;
            const quantity = scaledToQuantity(quantityToScaled(lot.quantity)-quantityToScaled(remaining));
            if (quantity > 0) {
              const beforeValue = lot.remainingValuePaise ?? calculateBatchCostPaise(lot.quantity,lot.unitCostInr);
              const afterValue = deducted.lots.find(next=>next.lotId===lot.lotId)?.remainingValuePaise ?? 0;
              const consumedValuePaise = safeInteger(requirePaise(beforeValue)-requirePaise(afterValue));
              allocations.push({ ingredientCode: bom.ingredientCode, ...lot, quantity, consumedValuePaise });
              lineCosts.set(lineIndex, sumPaise([lineCosts.get(lineIndex) || 0,consumedValuePaise]));
            }
          }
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
          tx.set(C.menuCatalog, catalogIdBySku.get(affectedSku) || affectedSku, nextProd);
        }
      }
      await syncProcurementReorderAlertTx(tx, {
        outletId,
        batch: updatedBatch,
        triggerSource: 'pos_sale',
        nowIso,
      });
    }

    const allExistingBills = (
      await tx.list<PbosBillRecord>(C.bills, { field: 'outletId', value: outletId })
    ).map((d) => d.data);
    const allOrders = (
      await tx.list<PbosOrderRecord>(C.orders, { field: 'outletId', value: outletId })
    ).map((d) => d.data);

    const subtotalInr = commercial ? (commercial.totals.subtotalPaise - commercial.totals.discountPaise) / 100 : Math.round(lines.reduce((s, l) => s + l.lineSubtotalInr, 0) * 100) / 100;
    const gstTotalInr = commercial ? commercial.totals.taxPaise / 100 : Math.round(lines.reduce((s, l) => s + l.lineGstInr, 0) * 100) / 100;
    const grandTotalInr = commercial ? commercial.totals.totalPaise / 100 : Math.round((subtotalInr + gstTotalInr) * 100) / 100;
    const counterId = `${outletId}__${new Date().getUTCFullYear()}`;
    const counter = await tx.get<{ next: number }>(C.receiptCounters, counterId);
    const sequence = Math.max(counter?.next || 1001, allExistingBills.length + 1001);
    tx.set(C.receiptCounters, counterId, { outletId, next: sequence + 1, updatedAt: nowIso });
    const dateParts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date()).split('/');
    const billNumber = commercial ? `PNG-${dateParts[0]}${dateParts[1]}-${dateParts[2]}-${outletId}-${String(sequence).padStart(4, '0')}`
      : `PG/${new Date().getUTCFullYear()}/${sequence}`;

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
      ...(params.orgId !== undefined ? {orgId:params.orgId}:{}),
      orderId: params.orderId || (commercial ? `ORD-${billId}` : null),
      sourceChannel: params.sourceChannel || 'pos_counter',
      paymentMode: params.paymentMode,
      paymentStatus,
      ...(creditApproval && commercial ? {creditAuthorization:{customerId:creditApproval.customerId,status:'APPROVED' as const,journalId:`je_sale_${billId}`,policyId:creditApproval.policyId,approvedBy:creditApproval.approvedBy},outstandingPaise:commercial.totals.totalPaise}:{}),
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
      inventoryAllocations: allocations,
      ...(commercial?.cashAudit?{cashAudit:commercial.cashAudit}:{}),
      ...(params.commercial?.heldBillId ? {heldBillId:params.commercial.heldBillId}:{}),
      costingStatus: lines.every((line) => recipeBySku.get(line.sku)?.status === 'published' && recipeBySku.get(line.sku)!.bomIngredients.length > 0) ? 'complete' : 'incomplete',
    };
    if (commercial) {
      const sale: Sale = {
        id: billId, txId: idempotencyKey, billNumber, branchId: outletId, shiftId: cashierShiftPointer?.shiftId || '',
        cashierUid: params.createdByUid || '', cashierName: activeShift?.cashierName || params.createdByUid || params.createdByRole || '',
        orderType: params.commercial!.orderType, tableNumber: params.commercial!.tableNumber || '',
        ...commercial.totals, cogsPaise: sumPaise(allocations.map(lot=>lot.consumedValuePaise ?? calculateBatchCostPaise(lot.quantity,lot.unitCostInr))), paymentMethod: commercial.payment.paymentMethod,
        paymentSplits: commercial.tenders, paymentStatus: paymentStatus === 'confirmed' ? 'PAID' : 'CREDIT',
        kdsStatus: 'NEW', createdAt: nowIso,
      };
      bill.commercialSale = sale;
      if (activeShift && cashierShiftPointer) {
        tx.set(C.shifts, cashierShiftPointer.shiftId, { ...activeShift, ledgerRevision: (activeShift.ledgerRevision || 0) + 1, lastBillId: billId });
      }
      sale.items = sale.items.map((item, index) => ({ ...item, fifoCostPaise: lineCosts.get(index) || 0 }));
      if (paymentStatus === 'confirmed' || creditApproval) {
        for (const entry of buildJournalEntriesForSale(sale)) {
          tx.create(C.journalEntries, entry.id, { ...entry, date: nowIso, outletId, ...(params.orgId !== undefined ? { orgId: params.orgId } : {}) });
        }
        tx.create(C.gstRegisters, billId, { outletId, ...(params.orgId !== undefined ? { orgId: params.orgId } : {}), billId, billNumber, netPaise: sale.totalPaise - sale.taxPaise,
          taxPaise: sale.taxPaise, ...splitGstPaise(sale.taxPaise), totalPaise: sale.totalPaise, createdAt: nowIso, kind: 'invoice' });
      }
    }
    if (commercial && !params.orderId) {
      const orderId = bill.orderId!;
      const order: PbosOrderRecord = { orderId, orderNumber: `KOT-${billNumber}`, outletId, sourceChannel: 'pos_counter',
        serviceMode: params.commercial!.orderType === 'DINE_IN' ? 'dine_in' : 'takeaway', status: paymentStatus === 'confirmed' || creditApproval ? 'confirmed' : 'requested',
        customerName: bill.customerName, customerPhoneMasked: bill.customerPhoneMasked, customerPhoneLast4: cleanPhone.replace(/\D/g,'').slice(-4),
        trackingToken: crypto.randomBytes(16).toString('hex'), linkedBillId: billId, items: lines.map((line, index) => ({ sku: line.sku,
          name: line.name + (commercial.totals.items[index].modifierNames.length ? ` + ${commercial.totals.items[index].modifierNames.join(', ')}` : ''),
          tamilName: line.tamilName, qty: line.qty, unitPriceInr: line.unitPriceInr })), totalInr: grandTotalInr,
        idempotencyKey: `${idempotencyKey}:order`, linkedPosOrderId: orderId,
        statusHistory: [{ status: paymentStatus === 'confirmed' ? 'confirmed' : 'requested', at: nowIso }], createdAt: nowIso, updatedAt: nowIso };
      tx.create(C.orders, orderId, order); allOrders.push(order);
    }
    if (linkedOrder) tx.set(C.orders, linkedOrder.orderId, { ...linkedOrder, linkedBillId: billId, updatedAt: nowIso });

    tx.create(C.bills, bill.billId, bill);
    if (allocations.length) tx.create(C.stockMovements, `sale_${billId}`, { outletId, billId, kind: 'sale_consumption',
      allocations, recordedByUid: params.createdByUid || '', createdAt: nowIso });
    tx.create(C.idempotency, idempotencyKey, {
      idempotencyKey,
      entityType: 'bill',
      checkoutFingerprint,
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
      stageReceiptIntent(tx, bill, cleanPhone);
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
  adapter: PbosPersistenceAdapter; dispatcher: PbosWhatsappDispatcherFn; bill: PbosBillRecord;
  customerPhone: string; idempotencyKey: string;
}): Promise<{ bill: PbosBillRecord; receiptDelivery: PbosReceiptDeliveryRecord; workflowLog: PbosWorkflowExecutionLog }> {
  const outcome = await dispatchReceiptIntent(params.adapter, params.dispatcher, params.bill.billId);
  const bill = await params.adapter.getDoc<PbosBillRecord>(C.bills, params.bill.billId);
  const delivery = await params.adapter.getDoc<PbosReceiptDeliveryRecord>(C.receiptDeliveries, params.bill.billId);
  if (!bill || !delivery) throw new PbosPersistenceError('RECEIPT_STATE_MISSING', 'Durable receipt state is unavailable.');
  const log = makeWorkflowLog({ workflow: 'payment_to_whatsapp_receipt', outletId: bill.outletId,
    idempotencyKey: params.idempotencyKey, relatedEntityId: bill.billId,
    status: outcome.intent?.state === 'provider_accepted' ? 'completed' : 'queued_retry',
    attempts: outcome.intent?.attempts || 0, summary: 'Receipt state: ' + (outcome.intent?.state || 'pending') });
  await params.adapter.setDoc(C.internalEvents, log.executionId, log);
  return { bill, receiptDelivery: delivery, workflowLog: log };
}

/**
 * Transitions a pending bill to confirmed payment atomically in Firestore and triggers receipt/loyalty.
 */
export async function confirmBillPayment(params: {
  orgId?: number;
  tenders?: PaymentSplit[];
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
    if (params.orgId !== undefined && existingBill.orgId !== params.orgId) throw new PbosPersistenceError('ORGANISATION_SCOPE_DENIED', 'Bill does not belong to the verified organisation.', 403);
    // Posted credit invoices must settle receivables, never repost sale revenue/GST.
    const creditState = existingBill as PbosBillRecord & { creditAuthorization?: unknown; outstandingPaise?: number };
    if (creditState.creditAuthorization || creditState.outstandingPaise !== undefined ||
        ['credit','partial'].includes(String(existingBill.paymentStatus))) {
      throw new PbosPersistenceError('CREDIT_SETTLEMENT_REQUIRED', 'Credit invoices require the receivable settlement workflow.', 409);
    }
    if (!['pending','confirmed'].includes(existingBill.paymentStatus)) {
      throw new PbosPersistenceError('PAYMENT_STATE_CONFLICT', 'Only pending or already confirmed bills may be confirmed.', 409);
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
    if (existingBill.commercialSale) {
      const sale = existingBill.commercialSale;
      const tenders = params.tenders || sale.paymentSplits;
      let validation: ReturnType<typeof validateCounterTenders>;
      try { validation=validateCounterTenders(sale.totalPaise,tenders,true); }
      catch { throw new PbosPersistenceError('INVALID_PAYMENT_TENDERS','Verified applied tenders must match the pending bill total.',422); }
      confirmedBill.commercialSale = { ...sale, paymentSplits: tenders, paymentMethod: validation.paymentMethod, paymentStatus: 'PAID' };
      for (const entry of buildJournalEntriesForSale(confirmedBill.commercialSale)) tx.create(C.journalEntries, entry.id, { ...entry, date: nowIso, outletId: existingBill.outletId, ...(existingBill.orgId !== undefined ? { orgId: existingBill.orgId } : {}) });
      tx.create(C.gstRegisters, sale.id, { outletId: existingBill.outletId, ...(existingBill.orgId !== undefined ? { orgId: existingBill.orgId } : {}), billId: sale.id, billNumber: sale.billNumber,
        netPaise: sale.totalPaise - sale.taxPaise, taxPaise: sale.taxPaise, ...splitGstPaise(sale.taxPaise), totalPaise: sale.totalPaise, kind: 'invoice', createdAt: nowIso });
    }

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
      stageReceiptIntent(tx, confirmedBill, updatedPhone);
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
  outletId?: string; adapter?: PbosPersistenceAdapter; whatsappDispatcher?: PbosWhatsappDispatcherFn; idToken?: string;
}): Promise<{ attempted: number; succeeded: number; stillQueued: number; exhausted: number }> {
  const adapter = params?.adapter || resolvePbosPersistenceAdapter(params?.idToken);
  const dispatcher = params?.whatsappDispatcher || getActiveWhatsappDispatcher();
  // Recover pre-outbox retry records without discarding them or blindly resending
  // a historical timeout that may already have reached the provider.
  const legacyRetries = await adapter.queryDocs<PbosFailedEventRetryRecord>(C.failedEventRetries,
    params?.outletId ? { field: 'outletId', value: params.outletId } : undefined);
  for (const { data: legacy } of legacyRetries) if (legacy.status === 'pending_retry') {
    await adapter.runTransaction(async (tx) => {
      if (await tx.get(C.receiptIntents, legacy.entityId)) return;
      const bill = await tx.get<PbosBillRecord>(C.bills, legacy.entityId);
      const delivery = await tx.get<PbosReceiptDeliveryRecord>(C.receiptDeliveries, legacy.entityId);
      if (!bill || bill.outletId !== legacy.outletId || bill.paymentStatus !== 'confirmed' || !bill.whatsappOptIn) return;
      stageReceiptIntent(tx, bill, legacy.payload.customerPhone, {
        state: delivery?.providerMessageId ? 'provider_accepted' : delivery?.deliveryMode === 'inbox_sandbox' ? 'retry_required' : 'acceptance_uncertain',
        providerMessageId: delivery?.providerMessageId,
      });
    });
  }
  const intents = await adapter.queryDocs<ReceiptIntent>(C.receiptIntents,
    params?.outletId ? { field: 'outletId', value: params.outletId } : undefined);
  let attempted = 0, succeeded = 0, stillQueued = 0, exhausted = 0;
  for (const { id } of intents) {
    const result = await dispatchReceiptIntent(adapter, dispatcher, id);
    if (result.attempted) attempted++;
    if (result.attempted && result.intent?.state === 'provider_accepted') succeeded++;
    else if (result.intent?.state === 'permanently_failed') exhausted++;
    else if (result.intent && ['pending', 'retry_required', 'dispatching', 'acceptance_uncertain'].includes(result.intent.state)) stillQueued++;
  }
  return { attempted, succeeded, stillQueued, exhausted };
}

export async function requestBillReceipt(params: { adapter: PbosPersistenceAdapter; outletId: string; billId: string;
  customerPhone: string; consent: boolean; recordedByUid: string; whatsappDispatcher?: PbosWhatsappDispatcherFn }) {
  const phone = String(params.customerPhone || '').replace(/[^\d+]/g, '');
  if (!params.consent || !/^\+?\d{10,15}$/.test(phone)) throw new PbosPersistenceError('RECEIPT_CONSENT_REQUIRED', 'Valid phone and explicit customer receipt consent are required.', 422);
  const bill = await params.adapter.runTransaction(async (tx) => {
    const current = await tx.get<PbosBillRecord>(C.bills, params.billId);
    const existing = await tx.get<ReceiptIntent>(C.receiptIntents, params.billId);
    if (!current || current.outletId !== params.outletId || current.paymentStatus !== 'confirmed') throw new PbosPersistenceError('BILL_NOT_FOUND', 'Paid bill not found for this outlet.', 404);
    if (existing) {
      if (hashPhone(phone) !== hashPhone(existing.payload.customerPhone)) throw new PbosPersistenceError('RECEIPT_RECIPIENT_CONFLICT', 'Receipt already requested for another recipient.', 409);
      return current;
    }
    const updated = { ...current, whatsappOptIn: true, customerPhoneHash: hashPhone(phone), customerPhoneMasked: maskPhone(phone), whatsappReceiptStatus: 'pending_dispatch' as const };
    stageReceiptIntent(tx, updated, phone);
    tx.set(C.bills, current.billId, updated);
    tx.create(C.internalEvents, `receipt_consent_${current.billId}`, { outletId: params.outletId, billId: current.billId,
      eventType: 'receipt_consent_recorded', executionId: `receipt_consent_${current.billId}`, workflow: 'payment_to_whatsapp_receipt',
      idempotencyKey: `${current.idempotencyKey}:consent`, relatedEntityId: current.billId, status: 'completed', attempts: 1,
      summary: 'Explicit receipt consent recorded.', executedAt: new Date().toISOString(),
      recordedByUid: params.recordedByUid, phoneHash: hashPhone(phone), createdAt: new Date().toISOString() });
    tx.set(C.receiptDeliveries, current.billId, { deliveryId: current.billId, billId: current.billId, billNumber: current.billNumber,
      outletId: current.outletId, idempotencyKey: `${current.idempotencyKey}:wa_receipt`, receiptUrl: current.receiptUrl,
      recipientPhoneMasked: updated.customerPhoneMasked, acceptanceStatus: 'pending', deliveryStatus: 'pending', deliveryMode: 'none',
      providerMessageId: null, attempts: 0, lastAttemptAt: null, submittedAt: null, lastError: null, updatedAt: new Date().toISOString() });
    return updated;
  });
  return executePostCommitWhatsappDispatch({ adapter: params.adapter, dispatcher: params.whatsappDispatcher || getActiveWhatsappDispatcher(), bill,
    customerPhone: phone, idempotencyKey: `${bill.idempotencyKey}:wa_receipt` });
}

export function startPbosReceiptRecoveryWorker(intervalMs = 30_000): () => void {
  if (isTestStoreModeEnabled()) return () => {};
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const { withDistributedLease } = await import('../lib/distributed-lease.ts');
      await withDistributedLease(
        { leaseKey: 'scheduler_pbos_receipt_recovery', ttlMs: 25_000 },
        async () => {
          await retryFailedReceiptDispatches();
        }
      );
    } catch (error: any) {
      console.error('[PBOS receipt recovery]', error.code || 'RECOVERY_FAILED');
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => void tick(), intervalMs); timer.unref(); void tick();
  return () => clearInterval(timer);
}

/**
 * Offline POS Sync Recovery: replays offline-queued bills without duplicates or data loss.
 */
export async function syncOfflineBillsBatch(params: {
  orgId?: number;
  createdByUid?: string;
  outletId?: string;
  createdByRole?: string;
  offlineBills: Array<{
    actorUid?: string;
    orgId?: number;
    idempotencyKey: string;
    outletId?: string;
    paymentStatus?: 'pending' | 'confirmed';
    paymentReference?: string;
    commercial?: CommercialCheckout;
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
    if (params.orgId !== undefined && (!Number.isSafeInteger(params.orgId) || params.orgId <= 0 || offlineBill.orgId !== params.orgId || !params.createdByUid || offlineBill.actorUid !== params.createdByUid || offlineBill.outletId !== params.outletId)) throw new PbosPersistenceError('OFFLINE_SCOPE_UNVERIFIED','Capture requires matching original tenant, outlet and actor; retain for reconciliation.',403);
    if (offlineBill.outletId && offlineBill.outletId !== (params.outletId || DEFAULT_PBOS_OUTLET_ID)) {
      throw new PbosPersistenceError('OUTLET_MISMATCH', 'Offline bill belongs to another outlet.', 403);
    }
    if (offlineBill.actorUid && offlineBill.actorUid !== params.createdByUid) throw new PbosPersistenceError('OFFLINE_ACTOR_MISMATCH', 'Recover this encrypted capture under its original user.', 403);
    if (offlineBill.paymentStatus !== undefined && !['pending', 'confirmed'].includes(offlineBill.paymentStatus)) {
      throw new PbosPersistenceError('INVALID_PAYMENT_STATUS', 'Offline payment state must be pending or confirmed.', 400);
    }
    const res = await recordBillAndRunWorkflows({
      outletId: params.outletId || DEFAULT_PBOS_OUTLET_ID,
      sourceChannel: 'pos_offline',
      orgId: params.orgId,
      paymentMode: offlineBill.paymentMode,
      paymentStatus: offlineBill.paymentStatus || 'pending',
      paymentReference: offlineBill.paymentReference,
      commercial: offlineBill.commercial,
      customerName: offlineBill.customerName,
      customerPhone: offlineBill.customerPhone,
      whatsappOptIn: offlineBill.whatsappOptIn,
      items: offlineBill.items,
      idempotencyKey: offlineBill.idempotencyKey,
      createdByRole: params.createdByRole || 'cashier',
      createdByUid: params.createdByUid,
      offlineCreatedAt: offlineBill.offlineCreatedAt,
      adapter: params.adapter,
      whatsappDispatcher: params.whatsappDispatcher,
      idToken: params.idToken,
    });
    if(offlineBill.paymentStatus==='confirmed'&&(res.bill.paymentStatus!=='confirmed'||(offlineBill.commercial&&res.bill.commercialSale?.paymentStatus!=='PAID')))throw new PbosPersistenceError('OFFLINE_PAYMENT_STATE_CONFLICT','Original bill is not a confirmed sale; retain capture for reconciliation.',409);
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
  inputGstRatePct?: number;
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
      remainingValuePaise: calculateBatchCostPaise(qty,cost),
      unitCostInr: cost,
      purchasedAt: nowIso.slice(0, 10),
      expiryDate: resolvedExpiry,
    });
    updatedBatch.totalQuantity =
      Math.round(updatedBatch.lots.reduce((sum, l) => sum + l.quantity, 0) * 1000) / 1000;
    updatedBatch.updatedAt = nowIso;
    tx.set(C.inventory, docId, updatedBatch);

    const inputGst = calculateExactGst(calculateBatchCostPaise(qty,cost),params.inputGstRatePct ?? 0,false);
    const purchase: PbosPurchaseRecord & { inputGst: typeof inputGst } = {
      inputGst,
      purchaseId,
      outletId,
      ingredientCode: updatedBatch.ingredientCode,
      ingredientName: updatedBatch.ingredientName,
      lotId,
      quantityPurchased: qty,
      unit: updatedBatch.unit,
      unitCostInr: cost,
      totalCostInr: inputGst.taxablePaise / 100,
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
      const catalogRecord = await getOutletCatalogRecord(tx, outletId, sku);
      const product = catalogRecord?.product;
      if (product) {
        const nextProd: PbosMenuProductCatalogEntry = {
          ...product,
          availability: nextAvailability,
          availableOnWebsite: nextAvailability !== 'sold_out',
          updatedAt: nowIso,
        };
        tx.set(C.menuCatalog, catalogRecord!.id, nextProd);
        updatedProducts.push(nextProd);
      }
    }

    const procurementAlert = await syncProcurementReorderAlertTx(tx, {
      outletId,
      batch: updatedBatch,
      triggerSource: 'purchase_lot',
      nowIso,
    });

    return { purchase, inventoryBatch: updatedBatch, updatedProducts, procurementAlert };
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

  const calculatedUnitCostInr = sumPaise(params.bomIngredients.map(ing=>calculateBatchCostPaise(ing.qtyPerUnit,ing.unitCostInr))) / 100;

  return adapter.runTransaction(async (tx) => {
    const catalogRecord = await getOutletCatalogRecord(tx, outletId, params.sku);
    const product = catalogRecord?.product;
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
      tx.set(C.menuCatalog, catalogRecord!.id, updatedProduct);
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
  procurementAlert: PbosProcurementAlertRecord | null;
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
      const catalogRecord = await getOutletCatalogRecord(tx, outletId, sku);
      const product = catalogRecord?.product;
      if (product) {
        const nextProd: PbosMenuProductCatalogEntry = {
          ...product,
          availability: nextAvailability,
          availableOnWebsite: nextAvailability !== 'sold_out',
          updatedAt: nowIso,
        };
        tx.set(C.menuCatalog, catalogRecord!.id, nextProd);
        updatedProducts.push(nextProd);
      }
    }

    const procurementAlert = await syncProcurementReorderAlertTx(tx, {
      outletId,
      batch,
      triggerSource: 'manual_adjustment',
      nowIso,
    });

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

    return { inventoryBatch: batch, updatedProducts, procurementAlert, workflowLog };
  });
}

export async function acknowledgeProcurementAlert(params: {
  outletId?: string;
  alertId: string;
  actorUid: string;
  adapter?: PbosPersistenceAdapter;
  idToken?: string;
}): Promise<PbosProcurementAlertRecord> {
  const adapter = params.adapter || resolvePbosPersistenceAdapter(params.idToken);
  const outletId = String(params.outletId || DEFAULT_PBOS_OUTLET_ID).trim().toLowerCase();
  const alertId = String(params.alertId || '').trim();
  const nowIso = new Date().toISOString();

  return adapter.runTransaction(async (tx) => {
    const existing = await tx.get<PbosProcurementAlertRecord>(C.procurementAlerts, alertId);
    if (!existing || existing.outletId !== outletId) {
      throw new PbosPersistenceError(
        'PROCUREMENT_ALERT_NOT_FOUND',
        `Procurement alert '${alertId}' not found for outlet '${outletId}'.`,
        404
      );
    }
    const updated: PbosProcurementAlertRecord = {
      ...existing,
      status: existing.status === 'resolved' ? 'resolved' : 'acknowledged',
      acknowledgedByUid: params.actorUid,
      acknowledgedAt: nowIso,
      updatedAt: nowIso,
    };
    tx.set(C.procurementAlerts, alertId, updated);
    return updated;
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
  sourceChannel?: 'website' | 'whatsapp';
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
  const sourceChannel: 'website' | 'whatsapp' = params.sourceChannel === 'whatsapp' ? 'whatsapp' : 'website';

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
    `${sourceChannel === 'whatsapp' ? 'waorder' : 'weborder'}:${outletId}:${Date.now()}:${crypto.randomBytes(4).toString('hex')}`;

  return adapter.runTransaction(async (tx) => {
    const existingIdem = await tx.get<{ entityId: string }>(C.idempotency, idempotencyKey);
    if (existingIdem?.entityId) {
      const existingOrder = await tx.get<PbosOrderRecord>(C.orders, existingIdem.entityId);
      if (existingOrder) {
        if (existingOrder.outletId !== outletId || existingOrder.sourceChannel !== sourceChannel) {
          throw new PbosPersistenceError('ORDER_SCOPE_MISMATCH', 'Order idempotency key is already in use.', 409);
        }
        const dupLog = makeWorkflowLog({
          workflow: 'website_order_to_pos',
          idempotencyKey,
          outletId,
          status: 'duplicate_blocked',
          attempts: 1,
          summary: `Duplicate ${sourceChannel} order blocked (${existingOrder.orderNumber}).`,
          relatedEntityId: existingOrder.orderId,
        });
        tx.create(C.internalEvents, dupLog.executionId, dupLog);
        return { duplicate: true, order: existingOrder, workflowLog: dupLog };
      }
    }

    const catalogDocs = await tx.list<PbosMenuProductCatalogEntry>(C.menuCatalog);
    const catalogBySku = new Map(scopedCatalog(catalogDocs.map((d) => d.data), outletId).map((item) => [item.sku, item]));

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
    const prefix = sourceChannel === 'whatsapp' ? 'WA' : 'WEB';
    const orderNumber = `${prefix}-${String(existingOrders.length + 501)}`;
    const linkedPosOrderId = `POS-${orderNumber}`;
    const trackingToken = crypto.randomBytes(8).toString('hex');

    const order: PbosOrderRecord = {
      orderId,
      orderNumber,
      outletId,
      sourceChannel,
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
        {
          status: 'requested',
          at: nowIso,
          note:
            sourceChannel === 'whatsapp'
              ? 'Extracted via WhatsApp Order Intelligence and queued as pending POS order.'
              : 'Submitted from Paanagam Website and queued in POS.',
        },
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
      summary: `${sourceChannel === 'whatsapp' ? 'WhatsApp' : 'Website'} order ${order.orderNumber} (₹${order.totalInr}) automatically created in POS queue as ${linkedPosOrderId}.`,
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
  outletId?: string;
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
    if (params.outletId && params.outletId !== existingOrder.outletId) throw new PbosPersistenceError('OUTLET_MISMATCH', 'Order belongs to another outlet.', 403);
    const order = structuredClone(existingOrder);
    order.status = params.nextStatus;
    order.updatedAt = nowIso;
    order.statusHistory.push({
      status: params.nextStatus,
      at: nowIso,
      note: params.note || `Updated to ${params.nextStatus} in PBOS POS/KDS.`,
    });
    tx.set(C.orders, order.orderId, order);
    const linkedBills = await tx.list<PbosBillRecord>(C.bills, { field: 'orderId', value: order.orderId });
    for (const { id, data: bill } of linkedBills) if (bill.outletId === order.outletId && bill.commercialSale) {
      const kdsStatus = params.nextStatus === 'preparing' ? 'PREPARING' : params.nextStatus === 'ready' ? 'READY' : params.nextStatus === 'completed' ? 'SERVED' : params.nextStatus === 'cancelled' ? 'CANCELLED' : 'NEW';
      tx.set(C.bills, id, { ...bill, commercialSale: { ...bill.commercialSale, kdsStatus,
        ...(kdsStatus === 'CANCELLED' ? { preparationStateAtCancel: bill.commercialSale.kdsStatus } : {}) } });
    }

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
    procurementAlertDocs,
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
    adapter.queryDocs<PbosProcurementAlertRecord>(C.procurementAlerts, {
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
    catalog: scopedCatalog(catalogDocs.map((d) => d.data), cleanOutlet).sort((a, b) => a.sku.localeCompare(b.sku)),
    bills,
    orders,
    inventory: inventoryDocs.map((d) => ({
      ...d.data,
      safetyThreshold: calculateSafetyThreshold(d.data),
    })),
    procurementAlerts: sortDesc(procurementAlertDocs.map((d) => d.data), (a) => a.triggeredAt),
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
  const sanitizedMenu = scopedCatalog(catalogDocs.map((d) => d.data), cleanOutlet)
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

/** Internal counter cancellation. Only unpaid, unprepared bills may release reserved stock. */
export async function cancelPendingCounterBill(adapter:PbosPersistenceAdapter,scope:{orgId:number;outletId:string;uid:string},billId:string){
 return adapter.runTransaction(async tx=>{
  const fail=(message:string):never=>{throw new PbosPersistenceError('PENDING_CANCEL_CONFLICT',message,409);};
  const bill=await tx.get<PbosBillRecord>(C.bills,billId);
  if(!bill||bill.orgId!==scope.orgId||bill.outletId!==scope.outletId||bill.sourceChannel!=='pos_counter')return fail('Scoped counter bill required.');
  if(bill.paymentStatus==='cancelled')return bill;
  const sale=bill.commercialSale;
  if(bill.paymentStatus!=='pending'||bill.creditAuthorization||!sale||sale.kdsStatus!=='NEW'||sale.paymentSplits.length||bill.paymentReference)return fail('Only unpaid and unprepared counter bills may be cancelled.');
  if(await tx.get(C.gstRegisters,billId)||await tx.get(C.journalEntries,'je_sale_'+billId))return fail('Posted sale requires reconciliation.');
  const order=bill.orderId?await tx.get<PbosOrderRecord>(C.orders,bill.orderId):null;
  if(!order||order.outletId!==scope.outletId||order.linkedBillId!==billId||order.status!=='requested')return fail('Order is not an unprepared pending order.');
  const held=bill.heldBillId?await tx.get<any>(C.heldBills,bill.heldBillId):null;
  if(bill.heldBillId&&(!held||held.outletId!==scope.outletId||held.orgId!==scope.orgId||held.billId!==billId||held.status!=='billed'))return fail('Held bill requires reconciliation.');
  const now=new Date().toISOString();
  const batches=new Map<string,PbosInventoryBatch>();
  for(const allocation of bill.inventoryAllocations||[]){
   const id=inventoryDocId(scope.outletId,allocation.ingredientCode);
   const existing=batches.get(id)||await tx.get<PbosInventoryBatch>(C.inventory,id);
   if(!existing||existing.outletId!==scope.outletId||existing.ingredientCode!==allocation.ingredientCode||!Number.isFinite(allocation.quantity)||allocation.quantity<=0||!Number.isSafeInteger(allocation.consumedValuePaise)||allocation.consumedValuePaise!<0)return fail('Original stock allocation requires reconciliation.');
   const batch=structuredClone(existing);
   const lot=batch.lots.find(l=>l.lotId===allocation.lotId);
   if(lot){
    if(lot.unitCostInr!==allocation.unitCostInr||lot.expiryDate!==allocation.expiryDate||lot.purchasedAt!==allocation.purchasedAt)return fail('Original lot metadata differs.');
    lot.remainingValuePaise=sumPaise([lot.remainingValuePaise??calculateBatchCostPaise(lot.quantity,lot.unitCostInr),allocation.consumedValuePaise!]);
    lot.quantity=scaledToQuantity(quantityToScaled(lot.quantity)+quantityToScaled(allocation.quantity));
   }else{
    const {ingredientCode,consumedValuePaise,...original}=allocation;
    batch.lots.push({...original,remainingValuePaise:consumedValuePaise});
   }
   batch.totalQuantity=batch.lots.filter(l=>!l.expiryDate||l.expiryDate.slice(0,10)>=now.slice(0,10)).reduce((sum,l)=>sum+l.quantity,0);
   batch.updatedAt=now;batches.set(id,batch);
  }
  const cancelled:PbosBillRecord={...bill,paymentStatus:'cancelled',cancelledAt:now,commercialSale:{...sale,kdsStatus:'CANCELLED'}};
  const allBills=(await tx.list<PbosBillRecord>(C.bills,{field:'outletId',value:scope.outletId})).map(r=>r.data);
  const allOrders=(await tx.list<PbosOrderRecord>(C.orders,{field:'outletId',value:scope.outletId})).map(r=>r.data);
  const cancelledOrder:PbosOrderRecord={...order,status:'cancelled',updatedAt:now,statusHistory:[...order.statusHistory,{status:'cancelled',at:now}]};
  const shift=sale.shiftId?await tx.get<any>(C.shifts,sale.shiftId):null;
  if(sale.shiftId&&(!shift||shift.orgId!==scope.orgId||shift.outletId!==scope.outletId||shift.status!=='OPEN'))return fail('Original drawer requires reconciliation.');
  const inventoryRows=await tx.list<PbosInventoryBatch>(C.inventory,{field:'outletId',value:scope.outletId});
  const catalogRows=await tx.list<PbosMenuProductCatalogEntry>(C.menuCatalog);
  const affected=new Set([...batches.values()].flatMap(b=>b.affectedSkus));
  const scoped=scopedCatalog(catalogRows.map(r=>r.data),scope.outletId);
  for(const row of catalogRows){
   if(!scoped.includes(row.data)||!affected.has(row.data.sku))continue;
   const dependencies=inventoryRows.map(r=>batches.get(r.id)||r.data).filter(b=>b.affectedSkus.includes(row.data.sku));
   if(!dependencies.length)continue;
   const availability=dependencies.some(b=>b.totalQuantity<=0)?'sold_out':dependencies.some(b=>b.totalQuantity<=b.reorderThreshold)?'low_stock':'in_stock';
   tx.set(C.menuCatalog,row.id,{...row.data,availability,availableOnWebsite:availability!=='sold_out',updatedAt:now});
  }
  for(const [id,batch] of batches)tx.set(C.inventory,id,batch);
  if(shift)tx.set(C.shifts,sale.shiftId,{...shift,ledgerRevision:(shift.ledgerRevision||0)+1});
  tx.set(C.analytics,scope.outletId,computeAnalyticsSnapshot(scope.outletId,allBills.map(b=>b.billId===billId?cancelled:b),allOrders.map(o=>o.orderId===order.orderId?cancelledOrder:o)));
  if(held)tx.set(C.heldBills,bill.heldBillId!,{...held,status:'held',billId:null,updatedAt:now});
  tx.set(C.orders,order.orderId,cancelledOrder);
  tx.set(C.bills,billId,cancelled);
  tx.create(C.stockMovements,'pending_cancel_'+billId,{outletId:scope.outletId,orgId:scope.orgId,billId,kind:'pending_reservation_release',allocations:bill.inventoryAllocations||[],recordedByUid:scope.uid,createdAt:now});
  return cancelled;
 });
}
