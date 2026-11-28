import { computeDeterministicMenuEngineering } from './intelligence-engine.ts';

export type FinancialWindowKey = '7d' | '30d' | '90d' | 'ytd';
export type DaypartName = 'Breakfast' | 'Lunch' | 'Snacks' | 'Dinner';

export interface FinancialWaterfallStep {
  id: 'gross_revenue' | 'gst_statutory' | 'ingredients_cogs' | 'kitchen_floor_staff' | 'aggregator_fees';
  label: string;
  sublabel: string;
  amount: number | null;
  pctOfGross: number | null;
  isDeduction: boolean;
  verified: boolean;
  missingReason?: string;
}

export interface DaypartHourlyBucket {
  slot: string;
  hour: number;
  daypart: DaypartName;
  orders: number;
  revenue: number;
  isPeak: boolean;
}

export interface BomIngredientCostDetail {
  ingredientName: string;
  quantityPerPortion: number;
  unit: string;
  prepLossPct: number;
  fifoUnitCost: number | null;
  lineCost: number | null;
  stockStatus: 'verified' | 'missing_lot';
}

export interface FinancialMenuEngineeringRow {
  itemId: string | number;
  itemName: string;
  tamilName?: string;
  recipeCode: string;
  category: string;
  initials: string;
  classification: 'Star' | 'Plowhorse' | 'Puzzle' | 'Dog' | 'Unknown';
  unitsSold: number | null;
  sellingPrice: number | null;
  ingredientCost: number | null;
  foodCostPct: number | null;
  grossRevenue: number | null;
  marginContribution: number | null;
  costSource: 'FIFO_RECIPE_BOM' | 'EXPLICIT_ITEM_COST' | 'UNKNOWN';
  bomSummary: string;
  bomIngredients: BomIngredientCostDetail[];
  strategicAdvice: string;
}

export interface FinancialLedgerRow {
  periodDate: string;
  grossSales: number;
  netSales: number;
  taxAmount: number;
  discountAmount: number;
  orderCount: number;
  avgOrderValue: number;
  dineInOrders: number | null;
  deliveryOrders: number | null;
  takeawayOrders: number | null;
  sourceProvider: string;
  syncedAt: string;
}

export interface PosFinancialSummaryResponse {
  restaurantId: number;
  restaurantName: string;
  currency: 'INR';
  window: FinancialWindowKey;
  windowLabel: string;
  dateRange: { startDate: string; endDate: string; days: number };
  fiscalPeriodLabel: string;
  generatedAt: string;
  posStatus: {
    connected: boolean;
    statusLabel: 'Revenue Pulse' | 'POS Disconnected';
    lastSyncAt: string | null;
    provider: string | null;
    reconciliationPct: number | null;
    mode: 'read_only_get';
  };
  channelAttribution: {
    dineInPct: number | null;
    deliveryPct: number | null;
    takeawayPct: number | null;
    dineInOrders: number | null;
    deliveryOrders: number | null;
    takeawayOrders: number | null;
    totalOrders: number;
    verified: boolean;
  };
  kpis: {
    totalGrossSales: {
      value: number | null;
      netSales: number | null;
      taxAmount: number | null;
      deltaPct: number | null;
      priorGrossSales: number | null;
      verified: boolean;
    };
    foodBeverageCost: {
      pct: number | null;
      totalCogs: number | null;
      targetPct: number;
      variancePct: number | null;
      verified: boolean;
      missingReason: string | null;
    };
    avgTicketSize: {
      value: number | null;
      deltaPct: number | null;
      priorAov: number | null;
      orderCount: number;
      verified: boolean;
    };
    storeContributionMargin: {
      pct: number | null;
      netProfitAmount: number | null;
      ebitdaPct: number | null;
      verified: boolean;
      missingReason: string | null;
    };
  };
  daypartAnalytics: {
    buckets: DaypartHourlyBucket[];
    hasHourlyData: boolean;
    busiestWindow: { label: string; revenue: number; orders: number } | null;
    topCategoryRevenue: { category: string; revenue: number; sharePct: number } | null;
    kotSla: { avgPrepMinutes: number | null; label: string | null; verified: boolean };
  };
  marginWaterfall: {
    windowTag: string;
    steps: FinancialWaterfallStep[];
    ebitda: {
      amount: number | null;
      marginPct: number | null;
      verified: boolean;
      missingSources: string[];
    };
  };
  menuEngineering: {
    starCount: number;
    categories: string[];
    topVelocityShare: {
      count: number;
      sharePct: number | null;
      verified: boolean;
    };
    rows: FinancialMenuEngineeringRow[];
  };
  ledgerRows: FinancialLedgerRow[];
  lastFiscalClose: {
    id: number;
    periodLabel: string;
    window: string;
    closedAt: string;
    closedByUid: string;
    grossSales: number | null;
  } | null;
  dataSourcesStatus: {
    posSalesCount: number;
    productStatsCount: number;
    recipesBomCount: number;
    purchaseLotsCount: number;
    operatingExpensesCount: number;
  };
}

const AGGREGATOR_COMMISSION_RATE = 0.18;
const TARGET_FOOD_COST_PCT = 30.0;

const HOURLY_SLOTS: Array<{ slot: string; hour: number; minHour: number; maxHour: number; daypart: DaypartName }> = [
  { slot: '8 AM', hour: 8, minHour: 6, maxHour: 9, daypart: 'Breakfast' },
  { slot: '10 AM', hour: 10, minHour: 10, maxHour: 11, daypart: 'Breakfast' },
  { slot: '12 PM', hour: 12, minHour: 12, maxHour: 12, daypart: 'Lunch' },
  { slot: '1:30 PM', hour: 13, minHour: 13, maxHour: 14, daypart: 'Lunch' },
  { slot: '3 PM', hour: 15, minHour: 15, maxHour: 15, daypart: 'Lunch' },
  { slot: '5 PM', hour: 17, minHour: 16, maxHour: 17, daypart: 'Snacks' },
  { slot: '7 PM', hour: 19, minHour: 18, maxHour: 19, daypart: 'Dinner' },
  { slot: '8:30 PM', hour: 20, minHour: 20, maxHour: 21, daypart: 'Dinner' },
  { slot: '11 PM', hour: 23, minHour: 22, maxHour: 23, daypart: 'Dinner' },
];

export function normalizeFinancialWindow(raw?: unknown): FinancialWindowKey {
  const val = String(raw || '30d').trim().toLowerCase();
  if (val === '7d' || val === '30d' || val === '90d' || val === 'ytd') return val;
  return '30d';
}

export function getIndianFiscalQuarterLabel(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1; // 1..12
  // Indian FY starts April 1
  const fyStartYear = month >= 4 ? year : year - 1;
  const fyEndShort = String((fyStartYear + 1) % 100).padStart(2, '0');
  let quarter = 'Q1';
  if (month >= 4 && month <= 6) quarter = 'Q1';
  else if (month >= 7 && month <= 9) quarter = 'Q2';
  else if (month >= 10 && month <= 12) quarter = 'Q3';
  else quarter = 'Q4';
  return `FY ${fyStartYear}–${fyEndShort} ${quarter}`;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function parseIsoDate(dateStr?: string | null): string | null {
  if (!dateStr) return null;
  const trimmed = String(dateStr).trim();
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function buildInitials(name: string): string {
  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return 'MN';
}

function parseHourKey(rawKey: string): number | null {
  const cleaned = String(rawKey).trim().toUpperCase();
  const direct = Number(cleaned);
  if (Number.isFinite(direct) && direct >= 0 && direct <= 23) return Math.floor(direct);
  const hhmm = cleaned.match(/^(\d{1,2}):\d{2}/);
  if (hhmm) {
    let h = Number(hhmm[1]);
    if (cleaned.includes('PM') && h < 12) h += 12;
    if (cleaned.includes('AM') && h === 12) h = 0;
    if (h >= 0 && h <= 23) return h;
  }
  const ampm = cleaned.match(/^(\d{1,2})\s*(AM|PM)$/);
  if (ampm) {
    let h = Number(ampm[1]);
    if (ampm[2] === 'PM' && h < 12) h += 12;
    if (ampm[2] === 'AM' && h === 12) h = 0;
    if (h >= 0 && h <= 23) return h;
  }
  return null;
}

function buildWindowDates(window: FinancialWindowKey, now: Date) {
  const endDate = now.toISOString().slice(0, 10);
  if (window === 'ytd') {
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth() + 1;
    const fyStartYear = month >= 4 ? year : year - 1;
    const start = new Date(Date.UTC(fyStartYear, 3, 1));
    const days = Math.max(1, Math.floor((now.getTime() - start.getTime()) / 86400000) + 1);
    const priorEnd = new Date(start.getTime() - 86400000);
    const priorStart = new Date(priorEnd.getTime() - (days - 1) * 86400000);
    return {
      startDate: start.toISOString().slice(0, 10),
      endDate,
      priorStartDate: priorStart.toISOString().slice(0, 10),
      priorEndDate: priorEnd.toISOString().slice(0, 10),
      days,
      windowLabel: 'YTD',
      windowTag: 'YTD RECONCILED',
    };
  }
  const days = window === '7d' ? 7 : window === '90d' ? 90 : 30;
  const start = new Date(now.getTime() - (days - 1) * 86400000);
  const priorEnd = new Date(start.getTime() - 86400000);
  const priorStart = new Date(priorEnd.getTime() - (days - 1) * 86400000);
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate,
    priorStartDate: priorStart.toISOString().slice(0, 10),
    priorEndDate: priorEnd.toISOString().slice(0, 10),
    days,
    windowLabel: window === '7d' ? '7D' : window === '90d' ? '90D' : '30D Window',
    windowTag: window === '7d' ? '7D RECONCILED' : window === '90d' ? '90D RECONCILED' : '30D RECONCILED',
  };
}

function buildFifoUnitCostMap(purchaseLots: any[]): Map<string, number> {
  // Oldest active lot (FIFO) or weighted average of remaining quantity
  const grouped = new Map<string, Array<{ purchasedAt: string; unitCost: number; qty: number }>>();
  for (const lot of purchaseLots) {
    const key = normalizeKey(String(lot?.ingredientName || ''));
    const unitCost = Number(lot?.unitCost);
    if (!key || !Number.isFinite(unitCost) || unitCost <= 0) continue;
    const qty = Math.max(0, Number(lot?.remainingQty ?? lot?.receivedQty ?? 1));
    const list = grouped.get(key) || [];
    list.push({
      purchasedAt: String(lot?.purchasedAt || '1970-01-01'),
      unitCost,
      qty: qty > 0 ? qty : 1,
    });
    grouped.set(key, list);
  }
  const result = new Map<string, number>();
  for (const [key, lots] of grouped.entries()) {
    lots.sort((a, b) => a.purchasedAt.localeCompare(b.purchasedAt));
    const totalQty = lots.reduce((sum, l) => sum + l.qty, 0);
    const weighted = totalQty > 0 ? lots.reduce((sum, l) => sum + l.unitCost * l.qty, 0) / totalQty : lots[0].unitCost;
    result.set(key, round2(weighted));
  }
  return result;
}

export function computeFinancialUnitEconomicsSummary(params: {
  restaurantId: number;
  restaurantName: string;
  window?: FinancialWindowKey | string;
  now?: Date;
  posIntegration?: any | null;
  posSalesSummaries: any[];
  posProductStats: any[];
  posRecipesBom: any[];
  posPurchaseLots: any[];
  posOperatingExpenses: any[];
  posPaymentSummaries?: any[];
  menuItems: any[];
  auditLogs?: any[];
  avgPrepMinutes?: number | null;
}): PosFinancialSummaryResponse {
  const now = params.now || new Date();
  const windowKey = normalizeFinancialWindow(params.window);
  const { startDate, endDate, priorStartDate, priorEndDate, days, windowLabel, windowTag } = buildWindowDates(
    windowKey,
    now
  );

  const allSales = Array.isArray(params.posSalesSummaries) ? params.posSalesSummaries : [];
  const allProducts = Array.isArray(params.posProductStats) ? params.posProductStats : [];
  const allRecipes = Array.isArray(params.posRecipesBom) ? params.posRecipesBom : [];
  const allLots = Array.isArray(params.posPurchaseLots) ? params.posPurchaseLots : [];
  const allExpenses = Array.isArray(params.posOperatingExpenses) ? params.posOperatingExpenses : [];
  const allPayments = Array.isArray(params.posPaymentSummaries) ? params.posPaymentSummaries : [];
  const menuItems = Array.isArray(params.menuItems) ? params.menuItems : [];

  const inCurrentWindow = allSales.filter((s) => {
    const d = parseIsoDate(s?.periodDate);
    return d !== null && d >= startDate && d <= endDate;
  });

  const inPriorWindow = allSales.filter((s) => {
    const d = parseIsoDate(s?.periodDate);
    return d !== null && d >= priorStartDate && d <= priorEndDate;
  });

  const productsInWindow = allProducts.filter((p) => {
    const d = parseIsoDate(p?.periodDate);
    return d !== null && d >= startDate && d <= endDate;
  });

  const expensesInWindow = allExpenses.filter((e) => {
    const d = parseIsoDate(e?.expenseDate);
    return d !== null && d >= startDate && d <= endDate;
  });

  const paymentsInWindow = allPayments.filter((p) => {
    const d = parseIsoDate(p?.periodDate);
    return d !== null && d >= startDate && d <= endDate;
  });

  // POS connectivity & reconciliation status
  const posConnected = Boolean(
    params.posIntegration?.status === 'connected' ||
      params.posIntegration?.lastSyncAt ||
      allSales.length > 0
  );

  let reconciliationPct: number | null = null;
  if (paymentsInWindow.length > 0 && inCurrentWindow.length > 0) {
    const grossSum = inCurrentWindow.reduce((sum, s) => sum + Math.max(0, Number(s?.grossSales || 0)), 0);
    const collectedSum = paymentsInWindow.reduce(
      (sum, p) =>
        sum +
        Math.max(0, Number(p?.cashCollected || 0)) +
        Math.max(0, Number(p?.upiCollected || 0)) +
        Math.max(0, Number(p?.cardCollected || 0)) +
        Math.max(0, Number(p?.otherCollected || 0)),
      0
    );
    if (grossSum > 0 && collectedSum > 0) {
      reconciliationPct = round2(Math.min(100, (1 - Math.abs(grossSum - collectedSum) / grossSum) * 100));
    }
  }

  // Current & Prior period sales aggregates
  const hasSales = inCurrentWindow.length > 0;
  const grossSales = hasSales
    ? round2(inCurrentWindow.reduce((sum, s) => sum + Math.max(0, Number(s?.grossSales || 0)), 0))
    : null;
  const netSalesRaw = hasSales
    ? round2(
        inCurrentWindow.reduce((sum, s) => {
          const n = Number(s?.netSales);
          const g = Number(s?.grossSales || 0);
          return sum + Math.max(0, Number.isFinite(n) && n > 0 ? n : g);
        }, 0)
      )
    : null;
  const explicitTaxSum = hasSales
    ? round2(inCurrentWindow.reduce((sum, s) => sum + Math.max(0, Number(s?.taxAmount || 0)), 0))
    : 0;
  const inferredTax =
    hasSales && grossSales !== null && netSalesRaw !== null && grossSales > netSalesRaw
      ? round2(grossSales - netSalesRaw)
      : 0;
  const taxAmount = hasSales ? (explicitTaxSum > 0 ? explicitTaxSum : inferredTax > 0 ? inferredTax : null) : null;
  const orderCount = hasSales
    ? inCurrentWindow.reduce((sum, s) => sum + Math.max(0, Math.round(Number(s?.orderCount || 0))), 0)
    : 0;
  const avgTicketSize = hasSales && orderCount > 0 && grossSales !== null ? round2(grossSales / orderCount) : null;

  const hasPriorSales = inPriorWindow.length > 0;
  const priorGrossSales = hasPriorSales
    ? round2(inPriorWindow.reduce((sum, s) => sum + Math.max(0, Number(s?.grossSales || 0)), 0))
    : null;
  const priorOrders = hasPriorSales
    ? inPriorWindow.reduce((sum, s) => sum + Math.max(0, Math.round(Number(s?.orderCount || 0))), 0)
    : 0;
  const priorAov =
    hasPriorSales && priorOrders > 0 && priorGrossSales !== null ? round2(priorGrossSales / priorOrders) : null;

  const grossDeltaPct =
    grossSales !== null && priorGrossSales !== null && priorGrossSales > 0
      ? round2(((grossSales - priorGrossSales) / priorGrossSales) * 100)
      : null;
  const aovDeltaPct =
    avgTicketSize !== null && priorAov !== null && priorAov > 0
      ? round2(((avgTicketSize - priorAov) / priorAov) * 100)
      : null;

  // Channel Attribution (zero fabrication: only when dineInOrders or takeawayOrders are reported)
  const channelRows = inCurrentWindow.filter(
    (s) =>
      (s?.dineInOrders !== null && s?.dineInOrders !== undefined) ||
      (s?.takeawayOrders !== null && s?.takeawayOrders !== undefined)
  );
  let channelAttribution: PosFinancialSummaryResponse['channelAttribution'] = {
    dineInPct: null,
    deliveryPct: null,
    takeawayPct: null,
    dineInOrders: null,
    deliveryOrders: null,
    takeawayOrders: null,
    totalOrders: orderCount,
    verified: false,
  };
  if (channelRows.length > 0) {
    const chTotal = channelRows.reduce((sum, s) => sum + Math.max(0, Math.round(Number(s?.orderCount || 0))), 0);
    const dineIn = channelRows.reduce((sum, s) => sum + Math.max(0, Math.round(Number(s?.dineInOrders || 0))), 0);
    const takeaway = channelRows.reduce((sum, s) => sum + Math.max(0, Math.round(Number(s?.takeawayOrders || 0))), 0);
    const delivery = Math.max(0, chTotal - dineIn - takeaway);
    if (chTotal > 0) {
      channelAttribution = {
        dineInPct: round2((dineIn / chTotal) * 100),
        deliveryPct: round2((delivery / chTotal) * 100),
        takeawayPct: round2((takeaway / chTotal) * 100),
        dineInOrders: dineIn,
        deliveryOrders: delivery,
        takeawayOrders: takeaway,
        totalOrders: chTotal,
        verified: true,
      };
    }
  }

  // Deterministic Menu Engineering Matrix + BOM FIFO Ingredient Detail
  const deterministicMatrix = computeDeterministicMenuEngineering({
    restaurantId: params.restaurantId,
    menuItems,
    productStats: productsInWindow,
    recipesBom: allRecipes,
    purchaseLots: allLots,
    windowDays: days,
  });

  const fifoUnitCostMap = buildFifoUnitCostMap(allLots);
  const recipeByNormName = new Map<string, any>();
  for (const r of allRecipes) {
    const norm = normalizeKey(String(r?.itemName || ''));
    if (norm) recipeByNormName.set(norm, r);
  }
  const menuByNormName = new Map<string, any>();
  for (const m of menuItems) {
    const norm = normalizeKey(String(m?.name || m?.itemName || ''));
    if (norm) menuByNormName.set(norm, m);
  }

  const menuRows: FinancialMenuEngineeringRow[] = deterministicMatrix.items.map((item) => {
    const norm = normalizeKey(item.itemName);
    const recipe = recipeByNormName.get(norm);
    const menuMatch = menuByNormName.get(norm);
    const bomIngredients: BomIngredientCostDetail[] = Array.isArray(recipe?.ingredients)
      ? recipe.ingredients.map((ing: any) => {
          const ingName = String(ing?.ingredientName || 'Ingredient');
          const qty = Math.max(0, Number(ing?.qtyPerPortion ?? ing?.quantityPerPortion ?? 0));
          const prepLossPct = Math.max(0, Math.min(95, Number(ing?.prepLossPct || 0)));
          const fifoUnitCost = fifoUnitCostMap.get(normalizeKey(ingName)) ?? null;
          const effectiveQty = qty / Math.max(0.05, 1 - prepLossPct / 100);
          const lineCost = fifoUnitCost !== null ? round2(effectiveQty * fifoUnitCost) : null;
          return {
            ingredientName: ingName,
            quantityPerPortion: qty,
            unit: String(ing?.unit || 'unit'),
            prepLossPct,
            fifoUnitCost,
            lineCost,
            stockStatus: fifoUnitCost !== null ? 'verified' : 'missing_lot',
          };
        })
      : [];

    const foodCostPct =
      item.menuPrice !== null && item.menuPrice > 0 && item.ingredientCost !== null
        ? round2((item.ingredientCost / item.menuPrice) * 100)
        : null;

    const recipeCode = String(
      recipe?.externalRecipeId ||
        menuMatch?.sku ||
        (typeof item.itemId === 'string' && item.itemId ? item.itemId : `SKU-${item.itemId}`)
    );

    const bomSummary =
      bomIngredients.length > 0
        ? `${bomIngredients
            .slice(0, 3)
            .map((b) => b.ingredientName)
            .join(', ')}${bomIngredients.length > 3 ? ` +${bomIngredients.length - 3}` : ''} · Yield ${Number(recipe?.yieldPct ?? 100)}%`
        : 'No POS BOM recipe linked';

    return {
      itemId: item.itemId,
      itemName: item.itemName,
      tamilName: item.tamilName || menuMatch?.tamilName || undefined,
      recipeCode,
      category: item.category || 'Uncategorized',
      initials: buildInitials(item.itemName),
      classification: item.matrixClassification,
      unitsSold: item.unitsSold,
      sellingPrice: item.menuPrice !== null ? round2(item.menuPrice) : null,
      ingredientCost: item.ingredientCost !== null ? round2(item.ingredientCost) : null,
      foodCostPct,
      grossRevenue: item.totalRevenue !== null ? round2(item.totalRevenue) : null,
      marginContribution: item.totalContribution !== null ? round2(item.totalContribution) : null,
      costSource: item.costSource,
      bomSummary,
      bomIngredients,
      strategicAdvice: item.strategicAdvice,
    };
  });

  // Sort menu rows by margin contribution desc, then gross revenue desc
  menuRows.sort(
    (a, b) =>
      (b.marginContribution ?? -1) - (a.marginContribution ?? -1) ||
      (b.grossRevenue ?? -1) - (a.grossRevenue ?? -1)
  );

  // Verified COGS across window from items with verified unit costs & units sold
  const verifiedCostRows = menuRows.filter(
    (r) => r.unitsSold !== null && r.unitsSold > 0 && r.ingredientCost !== null && r.grossRevenue !== null
  );
  const verifiedTotalCogs =
    verifiedCostRows.length > 0
      ? round2(verifiedCostRows.reduce((sum, r) => sum + (r.unitsSold || 0) * (r.ingredientCost || 0), 0))
      : null;
  const verifiedCogsRevenueBase =
    verifiedCostRows.length > 0
      ? round2(verifiedCostRows.reduce((sum, r) => sum + (r.grossRevenue || 0), 0))
      : 0;
  const foodCostPctOverall =
    verifiedTotalCogs !== null && grossSales !== null && grossSales > 0
      ? round2((verifiedTotalCogs / grossSales) * 100)
      : verifiedTotalCogs !== null && verifiedCogsRevenueBase > 0
      ? round2((verifiedTotalCogs / verifiedCogsRevenueBase) * 100)
      : null;

  // Operating expenses in window
  const labourExpenses = expensesInWindow.filter((e) => String(e?.category || '').toLowerCase() === 'labour');
  const kitchenFloorStaffAmount =
    labourExpenses.length > 0
      ? round2(labourExpenses.reduce((sum, e) => sum + Math.max(0, Number(e?.amount || 0)), 0))
      : null;
  const otherOpExAmount =
    expensesInWindow.length > 0
      ? round2(
          expensesInWindow
            .filter((e) => String(e?.category || '').toLowerCase() !== 'labour')
            .reduce((sum, e) => sum + Math.max(0, Number(e?.amount || 0)), 0)
        )
      : 0;

  // Aggregator (Swiggy/Zomato) 18% fee strictly on verified delivery revenue
  const deliveryRevenue =
    grossSales !== null && channelAttribution.verified && channelAttribution.deliveryPct !== null
      ? round2(grossSales * (channelAttribution.deliveryPct / 100))
      : null;
  const aggregatorFeeAmount =
    deliveryRevenue !== null ? round2(deliveryRevenue * AGGREGATOR_COMMISSION_RATE) : null;

  // Margin Waterfall & EBITDA (zero fabrication!)
  const missingEbitdaSources: string[] = [];
  if (grossSales === null || grossSales <= 0) missingEbitdaSources.push('POS Sales Summaries');
  if (verifiedTotalCogs === null) missingEbitdaSources.push('FIFO Recipe BOM & Purchase Lots');
  if (kitchenFloorStaffAmount === null) missingEbitdaSources.push('Operating Expenses (Staff/Labour)');

  const canComputeEbitda =
    grossSales !== null &&
    grossSales > 0 &&
    verifiedTotalCogs !== null &&
    kitchenFloorStaffAmount !== null;

  const netBaseForEbitda = netSalesRaw !== null ? netSalesRaw : grossSales ?? 0;
  const ebitdaAmount = canComputeEbitda
    ? round2(
        netBaseForEbitda -
          verifiedTotalCogs -
          kitchenFloorStaffAmount -
          otherOpExAmount -
          (aggregatorFeeAmount ?? 0)
      )
    : null;
  const ebitdaPct =
    ebitdaAmount !== null && grossSales !== null && grossSales > 0
      ? round2((ebitdaAmount / grossSales) * 100)
      : null;

  const pctOfGross = (amt: number | null): number | null => {
    if (amt === null || grossSales === null || grossSales <= 0) return null;
    return round2((amt / grossSales) * 100);
  };

  const waterfallSteps: FinancialWaterfallStep[] = [
    {
      id: 'gross_revenue',
      label: 'Gross Revenue',
      sublabel: hasSales ? `${orderCount.toLocaleString('en-IN')} reconciled orders` : 'Unverified / Sync POS',
      amount: grossSales,
      pctOfGross: grossSales !== null && grossSales > 0 ? 100 : null,
      isDeduction: false,
      verified: grossSales !== null && grossSales > 0,
      missingReason: grossSales === null ? 'Sync read-only POS sales summaries' : undefined,
    },
    {
      id: 'gst_statutory',
      label: 'GST & Statutory',
      sublabel: taxAmount !== null ? 'Verified POS tax collected' : 'Unverified / Sync POS',
      amount: taxAmount,
      pctOfGross: pctOfGross(taxAmount),
      isDeduction: true,
      verified: taxAmount !== null,
      missingReason: taxAmount === null ? 'POS taxAmount not synced for this window' : undefined,
    },
    {
      id: 'ingredients_cogs',
      label: 'Ingredients & COGS',
      sublabel:
        verifiedTotalCogs !== null
          ? `FIFO BOM cost (${verifiedCostRows.length} items)`
          : 'Unverified / Sync BOM & Lots',
      amount: verifiedTotalCogs,
      pctOfGross: pctOfGross(verifiedTotalCogs),
      isDeduction: true,
      verified: verifiedTotalCogs !== null,
      missingReason: verifiedTotalCogs === null ? 'Import POS Recipe BOM & FIFO Purchase Lots' : undefined,
    },
    {
      id: 'kitchen_floor_staff',
      label: 'Kitchen & Floor Staff',
      sublabel:
        kitchenFloorStaffAmount !== null
          ? `${labourExpenses.length} verified payroll entries`
          : 'Unverified / Sync OpEx',
      amount: kitchenFloorStaffAmount,
      pctOfGross: pctOfGross(kitchenFloorStaffAmount),
      isDeduction: true,
      verified: kitchenFloorStaffAmount !== null,
      missingReason: kitchenFloorStaffAmount === null ? 'Import POS Operating Expenses (labour)' : undefined,
    },
    {
      id: 'aggregator_fees',
      label: 'Swiggy/Zomato Fees',
      sublabel:
        aggregatorFeeAmount !== null
          ? `18% on ₹${Math.round(deliveryRevenue || 0).toLocaleString('en-IN')} delivery`
          : 'Unverified / Sync Delivery Channel',
      amount: aggregatorFeeAmount,
      pctOfGross: pctOfGross(aggregatorFeeAmount),
      isDeduction: true,
      verified: aggregatorFeeAmount !== null,
      missingReason: aggregatorFeeAmount === null ? 'Delivery channel order split not reported by POS' : undefined,
    },
  ];

  // Daypart Hourly Sales Volume (strictly from real hourlyOrders * verified AOV)
  const slotTotals = HOURLY_SLOTS.map((s) => ({
    slot: s.slot,
    hour: s.hour,
    minHour: s.minHour,
    maxHour: s.maxHour,
    daypart: s.daypart,
    orders: 0,
    revenue: 0,
  }));
  let hasHourlyData = false;

  for (const summary of inCurrentWindow) {
    const hourlyMap = summary?.hourlyOrders;
    if (!hourlyMap || typeof hourlyMap !== 'object') continue;
    const summaryAov =
      Number(summary?.avgOrderValue) > 0
        ? Number(summary.avgOrderValue)
        : Number(summary?.orderCount) > 0 && Number(summary?.grossSales) > 0
        ? Number(summary.grossSales) / Number(summary.orderCount)
        : avgTicketSize || 0;

    for (const [rawKey, rawOrders] of Object.entries(hourlyMap)) {
      const orders = Math.max(0, Number(rawOrders || 0));
      if (orders <= 0) continue;
      const hour = parseHourKey(rawKey);
      if (hour === null) continue;
      hasHourlyData = true;
      const target =
        slotTotals.find((b) => hour >= b.minHour && hour <= b.maxHour) ||
        slotTotals[slotTotals.length - 1];
      target.orders += orders;
      target.revenue = round2(target.revenue + orders * summaryAov);
    }
  }

  const maxBucketRevenue = Math.max(0, ...slotTotals.map((b) => b.revenue));
  const sortedByRev = [...slotTotals].filter((b) => b.revenue > 0).sort((a, b) => b.revenue - a.revenue);
  const peakSlotNames = new Set(sortedByRev.slice(0, 2).map((b) => b.slot));

  const daypartBuckets: DaypartHourlyBucket[] = slotTotals.map((b) => ({
    slot: b.slot,
    hour: b.hour,
    daypart: b.daypart,
    orders: Math.round(b.orders),
    revenue: round2(b.revenue),
    isPeak: hasHourlyData && maxBucketRevenue > 0 && peakSlotNames.has(b.slot),
  }));

  const busiest = sortedByRev[0] || null;
  const busiestWindow = busiest
    ? {
        label: `${busiest.slot} (${busiest.daypart})`,
        revenue: round2(busiest.revenue),
        orders: Math.round(busiest.orders),
      }
    : null;

  // Top Category Revenue strictly from posProductStats in window
  const categoryRevenueMap = new Map<string, number>();
  let totalProdRevenue = 0;
  for (const p of productsInWindow) {
    const cat = String(p?.category || 'Uncategorized').trim() || 'Uncategorized';
    const rev = Math.max(0, Number(p?.revenue || 0));
    if (rev <= 0) continue;
    categoryRevenueMap.set(cat, (categoryRevenueMap.get(cat) || 0) + rev);
    totalProdRevenue += rev;
  }
  let topCategoryRevenue: { category: string; revenue: number; sharePct: number } | null = null;
  if (categoryRevenueMap.size > 0 && totalProdRevenue > 0) {
    const sortedCats = [...categoryRevenueMap.entries()].sort((a, b) => b[1] - a[1]);
    topCategoryRevenue = {
      category: sortedCats[0][0],
      revenue: round2(sortedCats[0][1]),
      sharePct: round2((sortedCats[0][1] / totalProdRevenue) * 100),
    };
  }

  // Top velocity items share of total verified margin contribution
  const positiveMarginRows = menuRows.filter((r) => r.marginContribution !== null && r.marginContribution > 0);
  const totalMarginPool = positiveMarginRows.reduce((sum, r) => sum + (r.marginContribution || 0), 0);
  const topSliceCount = Math.min(4, positiveMarginRows.length);
  const topSliceSum = positiveMarginRows
    .slice(0, topSliceCount)
    .reduce((sum, r) => sum + (r.marginContribution || 0), 0);

  // Categories list
  const distinctCategories = Array.from(new Set(menuRows.map((r) => r.category).filter(Boolean))).sort();

  // Reconciled Ledger rows
  const ledgerRows: FinancialLedgerRow[] = [...inCurrentWindow]
    .sort((a, b) => String(b?.periodDate || '').localeCompare(String(a?.periodDate || '')))
    .map((s) => {
      const ord = Math.max(0, Math.round(Number(s?.orderCount || 0)));
      const dineIn =
        s?.dineInOrders !== null && s?.dineInOrders !== undefined
          ? Math.max(0, Math.round(Number(s.dineInOrders)))
          : null;
      const takeaway =
        s?.takeawayOrders !== null && s?.takeawayOrders !== undefined
          ? Math.max(0, Math.round(Number(s.takeawayOrders)))
          : null;
      const delivery =
        dineIn !== null || takeaway !== null
          ? Math.max(0, ord - (dineIn ?? 0) - (takeaway ?? 0))
          : null;
      const g = round2(Math.max(0, Number(s?.grossSales || 0)));
      const n = round2(Math.max(0, Number(s?.netSales || g)));
      return {
        periodDate: String(s?.periodDate || ''),
        grossSales: g,
        netSales: n,
        taxAmount: round2(Math.max(0, Number(s?.taxAmount ?? Math.max(0, g - n)))),
        discountAmount: round2(Math.max(0, Number(s?.discountAmount || 0))),
        orderCount: ord,
        avgOrderValue: ord > 0 ? round2(g / ord) : round2(Math.max(0, Number(s?.avgOrderValue || 0))),
        dineInOrders: dineIn,
        deliveryOrders: delivery,
        takeawayOrders: takeaway,
        sourceProvider: String(s?.sourceProvider || 'Paanagam POS'),
        syncedAt: String(s?.syncedAt || ''),
      };
    });

  // Latest fiscal period close from org auditLogs
  const fiscalCloseLogs = (Array.isArray(params.auditLogs) ? params.auditLogs : [])
    .filter((log) => log?.action === 'financial.fiscal_period_closed' && Number(log?.restaurantId) === params.restaurantId)
    .sort((a, b) => String(b?.createdAt || '').localeCompare(String(a?.createdAt || '')));
  const latestClose = fiscalCloseLogs[0]
    ? {
        id: Number(fiscalCloseLogs[0].id || 0),
        periodLabel: String(fiscalCloseLogs[0]?.metadata?.fiscalPeriodLabel || getIndianFiscalQuarterLabel(now)),
        window: String(fiscalCloseLogs[0]?.metadata?.window || '30d'),
        closedAt: String(fiscalCloseLogs[0].createdAt || ''),
        closedByUid: String(fiscalCloseLogs[0].actorUid || fiscalCloseLogs[0].ownerUid || ''),
        grossSales:
          typeof fiscalCloseLogs[0]?.metadata?.grossSales === 'number'
            ? fiscalCloseLogs[0].metadata.grossSales
            : null,
      }
    : null;

  const avgPrep =
    typeof params.avgPrepMinutes === 'number' && Number.isFinite(params.avgPrepMinutes) && params.avgPrepMinutes > 0
      ? round2(params.avgPrepMinutes)
      : null;

  return {
    restaurantId: params.restaurantId,
    restaurantName: params.restaurantName,
    currency: 'INR',
    window: windowKey,
    windowLabel,
    dateRange: { startDate, endDate, days },
    fiscalPeriodLabel: getIndianFiscalQuarterLabel(now),
    generatedAt: now.toISOString(),
    posStatus: {
      connected: posConnected,
      statusLabel: posConnected ? 'Revenue Pulse' : 'POS Disconnected',
      lastSyncAt: params.posIntegration?.lastSyncAt || allSales[0]?.syncedAt || null,
      provider: params.posIntegration?.providerName || allSales[0]?.sourceProvider || null,
      reconciliationPct,
      mode: 'read_only_get',
    },
    channelAttribution,
    kpis: {
      totalGrossSales: {
        value: grossSales,
        netSales: netSalesRaw,
        taxAmount,
        deltaPct: grossDeltaPct,
        priorGrossSales,
        verified: grossSales !== null && grossSales > 0,
      },
      foodBeverageCost: {
        pct: foodCostPctOverall,
        totalCogs: verifiedTotalCogs,
        targetPct: TARGET_FOOD_COST_PCT,
        variancePct:
          foodCostPctOverall !== null ? round2(foodCostPctOverall - TARGET_FOOD_COST_PCT) : null,
        verified: foodCostPctOverall !== null,
        missingReason:
          foodCostPctOverall === null ? 'Sync POS Recipe BOM & FIFO Purchase Lots' : null,
      },
      avgTicketSize: {
        value: avgTicketSize,
        deltaPct: aovDeltaPct,
        priorAov,
        orderCount,
        verified: avgTicketSize !== null,
      },
      storeContributionMargin: {
        pct: ebitdaPct,
        netProfitAmount: ebitdaAmount,
        ebitdaPct,
        verified: canComputeEbitda,
        missingReason:
          !canComputeEbitda && missingEbitdaSources.length > 0
            ? `Missing: ${missingEbitdaSources.join(', ')}`
            : null,
      },
    },
    daypartAnalytics: {
      buckets: daypartBuckets,
      hasHourlyData,
      busiestWindow,
      topCategoryRevenue,
      kotSla: {
        avgPrepMinutes: avgPrep,
        label: avgPrep !== null ? `${avgPrep.toFixed(1)} mins avg` : null,
        verified: avgPrep !== null,
      },
    },
    marginWaterfall: {
      windowTag,
      steps: waterfallSteps,
      ebitda: {
        amount: ebitdaAmount,
        marginPct: ebitdaPct,
        verified: canComputeEbitda,
        missingSources: missingEbitdaSources,
      },
    },
    menuEngineering: {
      starCount: deterministicMatrix.counts.stars,
      categories: distinctCategories,
      topVelocityShare: {
        count: topSliceCount,
        sharePct:
          topSliceCount > 0 && totalMarginPool > 0
            ? round2((topSliceSum / totalMarginPool) * 100)
            : null,
        verified: topSliceCount > 0 && totalMarginPool > 0,
      },
      rows: menuRows,
    },
    ledgerRows,
    lastFiscalClose: latestClose,
    dataSourcesStatus: {
      posSalesCount: inCurrentWindow.length,
      productStatsCount: productsInWindow.length,
      recipesBomCount: allRecipes.length,
      purchaseLotsCount: allLots.length,
      operatingExpensesCount: expensesInWindow.length,
    },
  };
}
