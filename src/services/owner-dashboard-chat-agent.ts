import { GoogleGenAI, Type } from '@google/genai';
import { getDoc, queryCollection } from '../db/firestore-rest.ts';
import { executeAIRouterJson, shouldUseAIRouterForText } from './airouter-provider.ts';

/**
 * STRICT READ-ONLY FIRESTORE + SERVER-SIDE GEMINI OWNER DASHBOARD CHAT AGENT
 *
 * Security & Data Guarantees:
 * 1. Imports ONLY `getDoc` and `queryCollection` from `../db/firestore-rest.ts` (never `setDoc`, `patchDoc`, or `deleteDoc`).
 * 2. Calls Gemini exclusively from the server side using `process.env.GEMINI_API_KEY` (`@google/genai`).
 * 3. Answers ONLY from real Firestore records. When a collection has 0 documents, explicitly reports it as missing.
 * 4. Replies in both Tamil and English (short and simple), followed by 1–3 practical suggestions
 *    (cut costs, restock, or fix problems from negative reviews).
 */

export type DashboardAgentCollectionCategory =
  | 'sales_and_orders'
  | 'costs_expenses_profit'
  | 'stock_and_inventory'
  | 'meta_review_sentiment'
  | 'gmb_review_sentiment';

export interface DiscoveredCollectionStatus {
  collectionName: string;
  firestorePath: string;
  category: DashboardAgentCollectionCategory;
  categoryLabel: string;
  documentCount: number;
  hasData: boolean;
  description: string;
}

export interface DashboardAgentSuggestion {
  category: 'cut_costs' | 'restock' | 'fix_negative_reviews';
  titleTamil: string;
  titleEnglish: string;
  actionTamil: string;
  actionEnglish: string;
  evidence: string;
}

export interface DashboardAgentChatTurnInput {
  role: 'user' | 'assistant';
  text: string;
}

export interface DashboardAgentSnapshot {
  restaurantId: number;
  restaurantName: string;
  generatedAt: string;
  readOnlyEnforced: true;
  collectionsFound: DiscoveredCollectionStatus[];
  salesAndOrders: {
    hasData: boolean;
    summaryDaysCount: number;
    totalGrossSalesInr: number;
    totalNetSalesInr: number;
    totalOrders: number;
    avgOrderValueInr: number;
    dineInOrders: number;
    takeawayOrders: number;
    latestPeriodDate: string | null;
    paymentCollectedInr: {
      cash: number;
      upi: number;
      card: number;
      refunds: number;
    };
    posOrderEventsCount: number;
    topProducts: Array<{
      itemName: string;
      category: string;
      unitsSold: number;
      revenueInr: number;
    }>;
  };
  costsExpensesAndProfit: {
    hasData: boolean;
    totalOperatingExpensesInr: number;
    expensesByCategory: Record<string, number>;
    estimatedIngredientPurchaseCostInr: number;
    recipesBomCount: number;
    purchaseLotsCount: number;
    estimatedNetOperatingProfitInr: number | null;
    estimatedNetMarginPct: number | null;
    latestIntelligenceHealth: string | null;
  };
  stockAndInventory: {
    hasData: boolean;
    totalPurchaseLots: number;
    totalStockMovements: number;
    lowStockOrDepletedLots: Array<{
      ingredientName: string;
      remainingQty: number;
      quantityPurchased: number;
      unit: string;
      unitCostInr: number;
      expiryDate: string | null;
    }>;
    wastageEventsCount: number;
    wastageItems: Array<{
      ingredientName: string;
      quantity: number;
      unit: string;
      reason: string;
      movementDate: string;
    }>;
  };
  metaReviewSentiment: {
    hasData: boolean;
    totalMetaReviews: number;
    avgRating: number | null;
    sentimentCounts: {
      positive: number;
      neutral: number;
      negative: number;
    };
    topComplaints: string[];
    topPraises: string[];
    recentMetaReviews: Array<{
      source: string;
      authorName: string;
      rating: number;
      sentiment: string;
      comment: string;
      mainTopic: string | null;
      suggestedOwnerAction: string | null;
    }>;
  };
  gmbReviewSentiment: {
    hasData: boolean;
    profileConnected: boolean;
    placeName: string | null;
    completenessScore: number | null;
    totalGmbReviews: number;
    avgRating: number | null;
    sentimentCounts: {
      positive: number;
      neutral: number;
      negative: number;
    };
    topComplaints: string[];
    topPraises: string[];
    recentGmbReviews: Array<{
      source: string;
      authorName: string;
      rating: number;
      sentiment: string;
      comment: string;
      mainTopic: string | null;
      suggestedOwnerAction: string | null;
    }>;
  };
}

export interface DashboardAgentChatResponse {
  answerTamil: string;
  answerEnglish: string;
  missingDataNotes: string[];
  citedMetrics: string[];
  suggestions: DashboardAgentSuggestion[];
  collectionsFound: DiscoveredCollectionStatus[];
  modelUsed: string;
  readOnlyEnforced: true;
  generatedAt: string;
}

const GEMINI_DASHBOARD_AGENT_MODEL =
  (process.env.GEMINI_MODEL || 'gemini-4-hydrogen').trim() || 'gemini-4-hydrogen';

function createServerGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function classifyReviewChannel(rawSource: unknown): 'meta' | 'gmb' | 'other' {
  const s = String(rawSource || '')
    .trim()
    .toLowerCase();
  if (
    s.includes('facebook') ||
    s.includes('instagram') ||
    s.includes('meta') ||
    s === 'fb' ||
    s === 'ig'
  ) {
    return 'meta';
  }
  if (
    s.includes('google') ||
    s.includes('gmb') ||
    s.includes('gbp') ||
    s.includes('maps')
  ) {
    return 'gmb';
  }
  return 'other';
}

function normalizeSentimentBucket(
  rawSentiment: unknown,
  rating: number
): 'positive' | 'neutral' | 'negative' {
  const s = String(rawSentiment || '')
    .trim()
    .toLowerCase();
  if (s === 'positive') return 'positive';
  if (s === 'negative') return 'negative';
  if (s === 'neutral') return 'neutral';
  if (rating >= 4) return 'positive';
  if (rating <= 2) return 'negative';
  return 'neutral';
}

/**
 * Fetches all 5 requested dashboard domains using strictly read-only Firestore queries.
 * Zero write/update/delete calls exist in this module.
 */
export async function loadReadOnlyOwnerDashboardSnapshot(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
}): Promise<DashboardAgentSnapshot> {
  const { restaurantId, ownerUid, idToken } = params;
  const rParent = `restaurants/${restaurantId}`;
  const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: ownerUid }];

  const [
    restaurantDoc,
    posSalesSummaries,
    posProductStats,
    posPaymentSummaries,
    customerEvents,
    posOperatingExpenses,
    posRecipesBom,
    posPurchaseLots,
    intelligenceReports,
    posStockMovements,
    reviews,
    reviewAnalyses,
    customerFeedbackAnalyses,
    customerPainPoints,
    googleProfiles,
  ] = await Promise.all([
    getDoc<Record<string, any>>(rParent, idToken).catch(() => null),
    queryCollection<Record<string, any>>(rParent, 'posSalesSummaries', ownerFilter, idToken).catch(() => []),
    queryCollection<Record<string, any>>(rParent, 'posProductStats', ownerFilter, idToken).catch(() => []),
    queryCollection<Record<string, any>>(rParent, 'posPaymentSummaries', ownerFilter, idToken).catch(() => []),
    queryCollection<Record<string, any>>(rParent, 'customerEvents', ownerFilter, idToken).catch(() => []),
    queryCollection<Record<string, any>>(rParent, 'posOperatingExpenses', ownerFilter, idToken).catch(() => []),
    queryCollection<Record<string, any>>(rParent, 'posRecipesBom', ownerFilter, idToken).catch(() => []),
    queryCollection<Record<string, any>>(rParent, 'posPurchaseLots', ownerFilter, idToken).catch(() => []),
    queryCollection<Record<string, any>>(rParent, 'intelligenceReports', ownerFilter, idToken).catch(() => []),
    queryCollection<Record<string, any>>(rParent, 'posStockMovements', ownerFilter, idToken).catch(() => []),
    queryCollection<Record<string, any>>(rParent, 'reviews', ownerFilter, idToken).catch(() => []),
    queryCollection<Record<string, any>>(rParent, 'reviewAnalyses', ownerFilter, idToken).catch(() => []),
    queryCollection<Record<string, any>>(rParent, 'customerFeedbackAnalyses', ownerFilter, idToken).catch(() => []),
    queryCollection<Record<string, any>>(rParent, 'customerPainPoints', ownerFilter, idToken).catch(() => []),
    queryCollection<Record<string, any>>(rParent, 'googleProfiles', ownerFilter, idToken).catch(() => []),
  ]);

  const metaReviewsRaw = reviews.filter((r) => classifyReviewChannel(r.source) === 'meta');
  const gmbReviewsRaw = reviews.filter((r) => classifyReviewChannel(r.source) === 'gmb');

  const analysisByReviewId = new Map<number, Record<string, any>>();
  for (const a of reviewAnalyses) {
    const revId = Number(a.reviewId);
    if (Number.isFinite(revId) && revId > 0) {
      analysisByReviewId.set(revId, a);
    }
  }

  const metaAnalysesCount = metaReviewsRaw.filter((r) =>
    analysisByReviewId.has(Number(r.id))
  ).length;
  const gmbAnalysesCount = gmbReviewsRaw.filter((r) =>
    analysisByReviewId.has(Number(r.id))
  ).length;

  const collectionsFound: DiscoveredCollectionStatus[] = [
    // 1. Sales and Orders
    {
      collectionName: 'posSalesSummaries',
      firestorePath: `restaurants/${restaurantId}/posSalesSummaries`,
      category: 'sales_and_orders',
      categoryLabel: 'Sales & Orders',
      documentCount: posSalesSummaries.length,
      hasData: posSalesSummaries.length > 0,
      description: 'Daily/weekly/monthly POS gross sales, net sales, order count, AOV, dine-in & takeaway volume',
    },
    {
      collectionName: 'posProductStats',
      firestorePath: `restaurants/${restaurantId}/posProductStats`,
      category: 'sales_and_orders',
      categoryLabel: 'Sales & Orders',
      documentCount: posProductStats.length,
      hasData: posProductStats.length > 0,
      description: 'Item-level units sold, product revenue, and average unit selling price',
    },
    {
      collectionName: 'posPaymentSummaries',
      firestorePath: `restaurants/${restaurantId}/posPaymentSummaries`,
      category: 'sales_and_orders',
      categoryLabel: 'Sales & Orders',
      documentCount: posPaymentSummaries.length,
      hasData: posPaymentSummaries.length > 0,
      description: 'Cash, UPI, card collections, refunds, and drawer reconciliation',
    },
    {
      collectionName: 'customerEvents',
      firestorePath: `restaurants/${restaurantId}/customerEvents`,
      category: 'sales_and_orders',
      categoryLabel: 'Sales & Orders',
      documentCount: customerEvents.length,
      hasData: customerEvents.length > 0,
      description: 'Individual POS order transactions and customer visit events',
    },
    // 2. Costs, Expenses & Profit
    {
      collectionName: 'posOperatingExpenses',
      firestorePath: `restaurants/${restaurantId}/posOperatingExpenses`,
      category: 'costs_expenses_profit',
      categoryLabel: 'Costs, Expenses & Profit',
      documentCount: posOperatingExpenses.length,
      hasData: posOperatingExpenses.length > 0,
      description: 'Operating expenses across labour, rent, electricity, LPG gas, maintenance, and marketing',
    },
    {
      collectionName: 'posRecipesBom',
      firestorePath: `restaurants/${restaurantId}/posRecipesBom`,
      category: 'costs_expenses_profit',
      categoryLabel: 'Costs, Expenses & Profit',
      documentCount: posRecipesBom.length,
      hasData: posRecipesBom.length > 0,
      description: 'Standardized recipe Bill of Materials (BOM) and portion yields for food cost calculation',
    },
    {
      collectionName: 'intelligenceReports',
      firestorePath: `restaurants/${restaurantId}/intelligenceReports`,
      category: 'costs_expenses_profit',
      categoryLabel: 'Costs, Expenses & Profit',
      documentCount: intelligenceReports.length,
      hasData: intelligenceReports.length > 0,
      description: 'Reconciled 10-agent financial & unit-economics intelligence reports',
    },
    // 3. Stock and Inventory
    {
      collectionName: 'posPurchaseLots',
      firestorePath: `restaurants/${restaurantId}/posPurchaseLots`,
      category: 'stock_and_inventory',
      categoryLabel: 'Stock & Inventory',
      documentCount: posPurchaseLots.length,
      hasData: posPurchaseLots.length > 0,
      description: 'FIFO ingredient purchase lots, unit costs, remaining stock quantities, and expiry dates',
    },
    {
      collectionName: 'posStockMovements',
      firestorePath: `restaurants/${restaurantId}/posStockMovements`,
      category: 'stock_and_inventory',
      categoryLabel: 'Stock & Inventory',
      documentCount: posStockMovements.length,
      hasData: posStockMovements.length > 0,
      description: 'Store & kitchen stock balances, batch consumption, transfers, and wastage records',
    },
    // 4. Meta Review Sentiment Analysis
    {
      collectionName: 'reviews (Meta: Facebook & Instagram)',
      firestorePath: `restaurants/${restaurantId}/reviews`,
      category: 'meta_review_sentiment',
      categoryLabel: 'Meta Review Sentiment',
      documentCount: metaReviewsRaw.length,
      hasData: metaReviewsRaw.length > 0,
      description: 'Facebook & Instagram customer reviews, ratings, comments, and sentiment tags',
    },
    {
      collectionName: 'reviewAnalyses + customerFeedbackAnalyses (Meta)',
      firestorePath: `restaurants/${restaurantId}/reviewAnalyses`,
      category: 'meta_review_sentiment',
      categoryLabel: 'Meta Review Sentiment',
      documentCount: metaAnalysesCount + customerFeedbackAnalyses.length + customerPainPoints.length,
      hasData: metaAnalysesCount + customerFeedbackAnalyses.length + customerPainPoints.length > 0,
      description: 'AI review sentiment scores, complaint topics, pain points, and operational improvement actions',
    },
    // 5. Google Business Profile (GMB) Review Sentiment Analysis
    {
      collectionName: 'reviews (GMB: Google Business Profile)',
      firestorePath: `restaurants/${restaurantId}/reviews`,
      category: 'gmb_review_sentiment',
      categoryLabel: 'GMB Review Sentiment',
      documentCount: gmbReviewsRaw.length,
      hasData: gmbReviewsRaw.length > 0,
      description: 'Google Business Profile customer reviews, star ratings, and sentiment tags',
    },
    {
      collectionName: 'reviewAnalyses + googleProfiles (GMB)',
      firestorePath: `restaurants/${restaurantId}/googleProfiles`,
      category: 'gmb_review_sentiment',
      categoryLabel: 'GMB Review Sentiment',
      documentCount: gmbAnalysesCount + googleProfiles.length,
      hasData: gmbAnalysesCount + googleProfiles.length > 0,
      description: 'GMB review sentiment analyses, complaint flags, and audited Google profile metrics',
    },
  ];

  // 1. Aggregate Sales & Orders
  const sortedSales = [...posSalesSummaries].sort((a, b) =>
    String(a.periodDate || '').localeCompare(String(b.periodDate || ''))
  );
  const totalGrossSalesInr = Number(
    sortedSales.reduce((acc, row) => acc + Number(row.grossSales || 0), 0).toFixed(2)
  );
  const totalNetSalesInr = Number(
    sortedSales.reduce((acc, row) => acc + Number(row.netSales || 0), 0).toFixed(2)
  );
  const totalOrders = sortedSales.reduce((acc, row) => acc + Number(row.orderCount || 0), 0);
  const avgOrderValueInr =
    totalOrders > 0 ? Number((totalNetSalesInr / totalOrders).toFixed(2)) : 0;
  const dineInOrders = sortedSales.reduce((acc, row) => acc + Number(row.dineInOrders || 0), 0);
  const takeawayOrders = sortedSales.reduce(
    (acc, row) => acc + Number(row.takeawayOrders || 0),
    0
  );
  const latestPeriodDate =
    sortedSales.length > 0 ? String(sortedSales[sortedSales.length - 1].periodDate || '') : null;

  const cashCollected = Number(
    posPaymentSummaries.reduce((acc, p) => acc + Number(p.cashCollected || 0), 0).toFixed(2)
  );
  const upiCollected = Number(
    posPaymentSummaries.reduce((acc, p) => acc + Number(p.upiCollected || 0), 0).toFixed(2)
  );
  const cardCollected = Number(
    posPaymentSummaries.reduce((acc, p) => acc + Number(p.cardCollected || 0), 0).toFixed(2)
  );
  const refundsTotal = Number(
    posPaymentSummaries
      .reduce(
        (acc, p) =>
          acc +
          Number(p.refundsCash || 0) +
          Number(p.refundsUpi || 0) +
          Number(p.refundsCard || 0),
        0
      )
      .toFixed(2)
  );

  // Aggregate product stats by itemName
  const prodMap = new Map<
    string,
    { itemName: string; category: string; unitsSold: number; revenueInr: number }
  >();
  for (const stat of posProductStats) {
    const name = String(stat.itemName || 'Unknown Item').trim();
    const existing = prodMap.get(name) || {
      itemName: name,
      category: String(stat.category || 'General'),
      unitsSold: 0,
      revenueInr: 0,
    };
    existing.unitsSold += Number(stat.unitsSold || 0);
    existing.revenueInr = Number((existing.revenueInr + Number(stat.revenue || 0)).toFixed(2));
    prodMap.set(name, existing);
  }
  const topProducts = Array.from(prodMap.values())
    .sort((a, b) => b.revenueInr - a.revenueInr)
    .slice(0, 8);

  // 2. Aggregate Costs, Expenses & Profit
  const expensesByCategory: Record<string, number> = {};
  let totalOperatingExpensesInr = 0;
  for (const exp of posOperatingExpenses) {
    const cat = String(exp.category || 'other');
    const amt = Number(exp.amount || 0);
    expensesByCategory[cat] = Number(((expensesByCategory[cat] || 0) + amt).toFixed(2));
    totalOperatingExpensesInr = Number((totalOperatingExpensesInr + amt).toFixed(2));
  }

  let estimatedIngredientPurchaseCostInr = 0;
  for (const lot of posPurchaseLots) {
    const totalCost = Number(lot.totalCost || Number(lot.quantityPurchased || 0) * Number(lot.unitCost || 0));
    const consumedRatio =
      Number(lot.quantityPurchased || 0) > 0
        ? Math.max(
            0,
            Math.min(
              1,
              (Number(lot.quantityPurchased || 0) - Number(lot.remainingQty || 0)) /
                Number(lot.quantityPurchased || 1)
            )
          )
        : 0;
    estimatedIngredientPurchaseCostInr = Number(
      (estimatedIngredientPurchaseCostInr + totalCost * consumedRatio).toFixed(2)
    );
  }

  const hasFinancialData =
    posSalesSummaries.length > 0 ||
    posOperatingExpenses.length > 0 ||
    posPurchaseLots.length > 0;
  const estimatedNetOperatingProfitInr =
    posSalesSummaries.length > 0
      ? Number(
          (
            totalNetSalesInr -
            totalOperatingExpensesInr -
            estimatedIngredientPurchaseCostInr
          ).toFixed(2)
        )
      : null;
  const estimatedNetMarginPct =
    estimatedNetOperatingProfitInr !== null && totalNetSalesInr > 0
      ? Number(((estimatedNetOperatingProfitInr / totalNetSalesInr) * 100).toFixed(1))
      : null;

  // 3. Aggregate Stock & Inventory
  const lowStockOrDepletedLots = posPurchaseLots
    .filter((lot) => {
      const purchased = Number(lot.quantityPurchased || 0);
      const remaining = Number(lot.remainingQty ?? 0);
      return remaining <= 0 || (purchased > 0 && remaining / purchased <= 0.35);
    })
    .map((lot) => ({
      ingredientName: String(lot.ingredientName || lot.ingredientId || 'Ingredient'),
      remainingQty: Number(lot.remainingQty ?? 0),
      quantityPurchased: Number(lot.quantityPurchased || 0),
      unit: String(lot.unit || 'unit'),
      unitCostInr: Number(lot.unitCost || 0),
      expiryDate: lot.expiryDate ? String(lot.expiryDate) : null,
    }))
    .slice(0, 12);

  const wastageMovements = posStockMovements.filter(
    (m) => String(m.movementType || '').toLowerCase() === 'wastage'
  );
  const wastageItems = wastageMovements.slice(0, 10).map((m) => ({
    ingredientName: String(m.ingredientName || m.ingredientId || 'Ingredient'),
    quantity: Number(m.quantity || 0),
    unit: String(m.unit || 'unit'),
    reason: String(m.reason || 'Unspecified wastage'),
    movementDate: String(m.movementDate || ''),
  }));

  // Helper to summarize review sentiment for a channel
  const summarizeChannelReviews = (channelReviews: Record<string, any>[]) => {
    const sentimentCounts = { positive: 0, neutral: 0, negative: 0 };
    const complaints: string[] = [];
    const praises: string[] = [];

    const recent = [...channelReviews]
      .sort((a, b) =>
        String(b.reviewDate || b.createdAt || '').localeCompare(
          String(a.reviewDate || a.createdAt || '')
        )
      )
      .map((r) => {
        const analysis = analysisByReviewId.get(Number(r.id));
        const rating = Number(r.rating || 0);
        const bucket = normalizeSentimentBucket(analysis?.sentiment || r.sentiment, rating);
        sentimentCounts[bucket] += 1;

        const complaintText = String(
          analysis?.customerComplaint || (bucket === 'negative' ? r.comment : '') || ''
        ).trim();
        if (complaintText && complaints.length < 6) {
          complaints.push(complaintText.slice(0, 180));
        }

        const praiseText = String(
          analysis?.positiveFeedback || (bucket === 'positive' ? r.comment : '') || ''
        ).trim();
        if (praiseText && praises.length < 5) {
          praises.push(praiseText.slice(0, 180));
        }

        return {
          source: String(r.source || 'review'),
          authorName: String(r.authorName || 'Guest'),
          rating,
          sentiment: bucket,
          comment: String(r.comment || '').slice(0, 220),
          mainTopic: analysis?.mainTopic ? String(analysis.mainTopic) : null,
          suggestedOwnerAction: analysis?.suggestedOwnerAction
            ? String(analysis.suggestedOwnerAction)
            : null,
        };
      });

    const avgRating =
      channelReviews.length > 0
        ? Number(
            (
              channelReviews.reduce((acc, r) => acc + Number(r.rating || 0), 0) /
              channelReviews.length
            ).toFixed(2)
          )
        : null;

    return {
      avgRating,
      sentimentCounts,
      topComplaints: complaints,
      topPraises: praises,
      recent: recent.slice(0, 6),
    };
  };

  const metaSummary = summarizeChannelReviews(metaReviewsRaw);
  const gmbSummary = summarizeChannelReviews(gmbReviewsRaw);
  const gProfile = googleProfiles[0] || null;

  return {
    restaurantId,
    restaurantName: String(restaurantDoc?.name || 'Paanagam (பானகம்)'),
    generatedAt: new Date().toISOString(),
    readOnlyEnforced: true,
    collectionsFound,
    salesAndOrders: {
      hasData:
        posSalesSummaries.length > 0 ||
        posProductStats.length > 0 ||
        posPaymentSummaries.length > 0 ||
        customerEvents.length > 0,
      summaryDaysCount: posSalesSummaries.length,
      totalGrossSalesInr,
      totalNetSalesInr,
      totalOrders,
      avgOrderValueInr,
      dineInOrders,
      takeawayOrders,
      latestPeriodDate,
      paymentCollectedInr: {
        cash: cashCollected,
        upi: upiCollected,
        card: cardCollected,
        refunds: refundsTotal,
      },
      posOrderEventsCount: customerEvents.length,
      topProducts,
    },
    costsExpensesAndProfit: {
      hasData: hasFinancialData,
      totalOperatingExpensesInr,
      expensesByCategory,
      estimatedIngredientPurchaseCostInr,
      recipesBomCount: posRecipesBom.length,
      purchaseLotsCount: posPurchaseLots.length,
      estimatedNetOperatingProfitInr,
      estimatedNetMarginPct,
      latestIntelligenceHealth: intelligenceReports[0]?.dataHealthStatus
        ? String(intelligenceReports[0].dataHealthStatus)
        : null,
    },
    stockAndInventory: {
      hasData: posPurchaseLots.length > 0 || posStockMovements.length > 0,
      totalPurchaseLots: posPurchaseLots.length,
      totalStockMovements: posStockMovements.length,
      lowStockOrDepletedLots,
      wastageEventsCount: wastageMovements.length,
      wastageItems,
    },
    metaReviewSentiment: {
      hasData: metaReviewsRaw.length > 0,
      totalMetaReviews: metaReviewsRaw.length,
      avgRating: metaSummary.avgRating,
      sentimentCounts: metaSummary.sentimentCounts,
      topComplaints: metaSummary.topComplaints,
      topPraises: metaSummary.topPraises,
      recentMetaReviews: metaSummary.recent,
    },
    gmbReviewSentiment: {
      hasData: gmbReviewsRaw.length > 0 || Boolean(gProfile),
      profileConnected: Boolean(gProfile?.isVerifiedSource),
      placeName: gProfile?.placeName ? String(gProfile.placeName) : null,
      completenessScore:
        typeof gProfile?.completenessScore === 'number' ? gProfile.completenessScore : null,
      totalGmbReviews: gmbReviewsRaw.length,
      avgRating: gmbSummary.avgRating,
      sentimentCounts: gmbSummary.sentimentCounts,
      topComplaints: gmbSummary.topComplaints,
      topPraises: gmbSummary.topPraises,
      recentGmbReviews: gmbSummary.recent,
    },
  };
}

/**
 * Deterministic fallback builder used ONLY if the Gemini response JSON cannot be parsed,
 * ensuring the owner always gets an accurate real-data answer without invented numbers.
 */
function buildDeterministicFallbackReply(
  snapshot: DashboardAgentSnapshot
): Omit<DashboardAgentChatResponse, 'collectionsFound' | 'modelUsed' | 'readOnlyEnforced' | 'generatedAt'> {
  const missing: string[] = [];
  if (!snapshot.salesAndOrders.hasData) missing.push('Sales & orders (posSalesSummaries / posProductStats) has no records yet.');
  if (!snapshot.costsExpensesAndProfit.hasData) missing.push('Costs & expenses (posOperatingExpenses / posRecipesBom) has no records yet.');
  if (!snapshot.stockAndInventory.hasData) missing.push('Stock & inventory (posPurchaseLots / posStockMovements) has no records yet.');
  if (!snapshot.metaReviewSentiment.hasData) missing.push('Meta reviews (Facebook/Instagram) has 0 synced reviews in Firestore.');
  if (snapshot.gmbReviewSentiment.totalGmbReviews === 0) missing.push('Google Business Profile (GMB) has 0 synced reviews in Firestore.');

  const s = snapshot.salesAndOrders;
  const c = snapshot.costsExpensesAndProfit;
  const st = snapshot.stockAndInventory;
  const meta = snapshot.metaReviewSentiment;
  const gmb = snapshot.gmbReviewSentiment;

  const answerEnglish = [
    s.hasData
      ? `Sales & Orders: ₹${s.totalNetSalesInr.toLocaleString('en-IN')} net sales (₹${s.totalGrossSalesInr.toLocaleString('en-IN')} gross) across ${s.totalOrders} orders (AOV ₹${s.avgOrderValueInr}).`
      : 'Sales & Orders: No POS sales records found in Firestore.',
    c.hasData
      ? `Costs & Profit: Operating expenses ₹${c.totalOperatingExpensesInr.toLocaleString('en-IN')}, consumed ingredient cost ₹${c.estimatedIngredientPurchaseCostInr.toLocaleString('en-IN')}${
          c.estimatedNetOperatingProfitInr !== null
            ? `, estimated net operating profit ₹${c.estimatedNetOperatingProfitInr.toLocaleString('en-IN')} (${c.estimatedNetMarginPct}% margin).`
            : '.'
        }`
      : 'Costs & Profit: No expense or BOM cost records found in Firestore.',
    st.hasData
      ? `Stock & Inventory: ${st.totalPurchaseLots} purchase lots, ${st.lowStockOrDepletedLots.length} low/depleted lots, and ${st.wastageEventsCount} wastage events.`
      : 'Stock & Inventory: No stock lots or movements found in Firestore.',
    `Reviews: Meta has ${meta.totalMetaReviews} reviews (${meta.sentimentCounts.positive} positive, ${meta.sentimentCounts.negative} negative); GMB has ${gmb.totalGmbReviews} reviews (${gmb.sentimentCounts.positive} positive, ${gmb.sentimentCounts.negative} negative).`,
  ].join(' ');

  const answerTamil = [
    s.hasData
      ? `விற்பனை & ஆர்டர்கள்: மொத்தம் ${s.totalOrders} ஆர்டர்களில் நிகர விற்பனை ₹${s.totalNetSalesInr.toLocaleString('en-IN')} (மொத்த விற்பனை ₹${s.totalGrossSalesInr.toLocaleString('en-IN')}, சராசரி ஆர்டர் ₹${s.avgOrderValueInr}).`
      : 'விற்பனை & ஆர்டர்கள்: Firestore தரவுத்தளத்தில் விற்பனை தரவு எதுவும் இல்லை.',
    c.hasData
      ? `செலவுகள் & லாபம்: இயக்கச் செலவுகள் ₹${c.totalOperatingExpensesInr.toLocaleString('en-IN')}, மூலப்பொருள் செலவு ₹${c.estimatedIngredientPurchaseCostInr.toLocaleString('en-IN')}${
          c.estimatedNetOperatingProfitInr !== null
            ? `, நிகர லாபம் ₹${c.estimatedNetOperatingProfitInr.toLocaleString('en-IN')} (${c.estimatedNetMarginPct}%).`
            : '.'
        }`
      : 'செலவுகள் & லாபம்: செலவு தரவு எதுவும் இல்லை.',
    st.hasData
      ? `இருப்பு (Stock): ${st.totalPurchaseLots} கொள்முதல் லாட்கள், ${st.lowStockOrDepletedLots.length} குறைந்த இருப்பு பொருட்கள், ${st.wastageEventsCount} வீணான (wastage) பதிவுகள் உள்ளன.`
      : 'இருப்பு (Stock): இருப்பு தரவு எதுவும் இல்லை.',
    `விமர்சனங்கள்: Meta-வில் ${meta.totalMetaReviews} விமர்சனங்கள் (${meta.sentimentCounts.negative} எதிர்மறை), GMB-ல் ${gmb.totalGmbReviews} விமர்சனங்கள் (${gmb.sentimentCounts.negative} எதிர்மறை) உள்ளன.`,
  ].join(' ');

  const suggestions: DashboardAgentSuggestion[] = [
    {
      category: 'cut_costs',
      titleTamil: 'செலவு மற்றும் வீணாவதைக் குறைக்கவும்',
      titleEnglish: 'Control operating expenses & ingredient wastage',
      actionTamil:
        st.wastageEventsCount > 0
          ? `${st.wastageEventsCount} வீணான (wastage) பதிவுகளை ஆய்வு செய்து சமையலறை அளவீட்டை கட்டுப்படுத்தவும்.`
          : `மொத்த இயக்கச் செலவு ₹${c.totalOperatingExpensesInr.toLocaleString('en-IN')} என்பதை வாரந்தோறும் ஆய்வு செய்யவும்.`,
      actionEnglish:
        st.wastageEventsCount > 0
          ? `Audit the ${st.wastageEventsCount} recorded wastage movements and tighten kitchen portion control.`
          : `Review operating expenses (₹${c.totalOperatingExpensesInr.toLocaleString('en-IN')}) against daily revenue.`,
      evidence: `OpEx: ₹${c.totalOperatingExpensesInr.toLocaleString('en-IN')}, Wastage events: ${st.wastageEventsCount}`,
    },
    {
      category: 'restock',
      titleTamil: 'குறைந்த இருப்பு பொருட்களை நிரப்பவும்',
      titleEnglish: 'Restock low or depleted inventory lots',
      actionTamil:
        st.lowStockOrDepletedLots.length > 0
          ? `${st.lowStockOrDepletedLots
              .slice(0, 3)
              .map((l) => l.ingredientName)
              .join(', ')} ஆகிய பொருட்களை உடனடியாக கொள்முதல் செய்யவும்.`
          : 'அனைத்து கொள்முதல் லாட்களின் காலாவதி தேதிகளை சரிபார்க்கவும்.',
      actionEnglish:
        st.lowStockOrDepletedLots.length > 0
          ? `Reorder ${st.lowStockOrDepletedLots
              .slice(0, 3)
              .map((l) => `${l.ingredientName} (${l.remainingQty} ${l.unit} left)`)
              .join(', ')} immediately.`
          : 'Inspect FIFO purchase lots for upcoming expiry dates before next prep cycle.',
      evidence: `${st.lowStockOrDepletedLots.length} low/depleted lots out of ${st.totalPurchaseLots} purchase lots`,
    },
    {
      category: 'fix_negative_reviews',
      titleTamil: 'எதிர்மறை விமர்சன சிக்கல்களைத் தீர்க்கவும்',
      titleEnglish: 'Resolve issues raised in negative Meta & GMB reviews',
      actionTamil:
        meta.sentimentCounts.negative + gmb.sentimentCounts.negative > 0
          ? `Meta (${meta.sentimentCounts.negative}) மற்றும் GMB (${gmb.sentimentCounts.negative}) எதிர்மறை விமர்சனங்களுக்கு உடனடியாக பதில் அளித்து சேவை நேரத்தை மேம்படுத்தவும்.`
          : 'புதிய வாடிக்கையாளர் விமர்சனங்களை தொடர்ந்து கண்காணிக்கவும்.',
      actionEnglish:
        meta.sentimentCounts.negative + gmb.sentimentCounts.negative > 0
          ? `Address the ${meta.sentimentCounts.negative} Meta and ${gmb.sentimentCounts.negative} GMB negative reviews and fix reported service/delivery pain points.`
          : 'Maintain fast reply SLA across Meta and Google Business Profile reviews.',
      evidence: `Meta negative: ${meta.sentimentCounts.negative}, GMB negative: ${gmb.sentimentCounts.negative}`,
    },
  ];

  return {
    answerTamil,
    answerEnglish,
    missingDataNotes: missing,
    citedMetrics: [
      `Net Sales: ₹${s.totalNetSalesInr.toLocaleString('en-IN')} (${s.totalOrders} orders)`,
      `OpEx: ₹${c.totalOperatingExpensesInr.toLocaleString('en-IN')}`,
      `Low Stock Lots: ${st.lowStockOrDepletedLots.length}/${st.totalPurchaseLots}`,
      `Meta Reviews: ${meta.totalMetaReviews} | GMB Reviews: ${gmb.totalGmbReviews}`,
    ],
    suggestions,
  };
}

/**
 * Answers the owner's question using server-side Gemini (`@google/genai`) grounded strictly
 * in the read-only Firestore snapshot.
 */
export async function answerOwnerDashboardQuestionWithGemini(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
  question: string;
  history?: DashboardAgentChatTurnInput[];
}): Promise<DashboardAgentChatResponse> {
  const cleanQuestion = String(params.question || '').trim().slice(0, 1200);
  if (!cleanQuestion) {
    throw new Error('Question is required.');
  }

  const snapshot = await loadReadOnlyOwnerDashboardSnapshot({
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
  });

  const recentHistory = Array.isArray(params.history)
    ? params.history
        .slice(-6)
        .map((h) => `${h.role === 'user' ? 'Owner' : 'Agent'}: ${String(h.text || '').slice(0, 400)}`)
        .join('\n')
    : '';

  const systemInstruction = [
    `You are the Read-Only Owner Dashboard AI Chat Agent for ${snapshot.restaurantName}.`,
    `You ONLY serve the authenticated restaurant owner.`,
    `STRICT RULES:`,
    `1. READ-ONLY & REAL DATA ONLY: Answer ONLY from the VERIFIED FIRESTORE SNAPSHOT JSON provided below. NEVER invent, extrapolate, or guess numbers.`,
    `2. MISSING DATA HONESTY: If any requested metric or collection has 0 documents or hasData=false, explicitly state in both Tamil and English that the data is missing in Firestore.`,
    `3. BILINGUAL SHORT & SIMPLE: Provide a short, simple, clear reply in Tamil (answerTamil) AND in English (answerEnglish). Use exact ₹ figures and counts from the snapshot.`,
    `4. 1 TO 3 PRACTICAL SUGGESTIONS: After every answer, provide 1 to 3 practical suggestions in the suggestions array. Each suggestion must have category in ["cut_costs", "restock", "fix_negative_reviews"], short Tamil & English titles and actions, and cite real evidence from the snapshot.`,
  ].join('\n');

  const userPrompt = [
    recentHistory ? `RECENT CONVERSATION:\n${recentHistory}\n` : '',
    `OWNER QUESTION: ${cleanQuestion}`,
    ``,
    `VERIFIED READ-ONLY FIRESTORE SNAPSHOT (JSON):`,
    JSON.stringify({
      restaurantName: snapshot.restaurantName,
      collectionsFound: snapshot.collectionsFound.map((c) => ({
        collectionName: c.collectionName,
        category: c.categoryLabel,
        documentCount: c.documentCount,
        hasData: c.hasData,
      })),
      salesAndOrders: snapshot.salesAndOrders,
      costsExpensesAndProfit: snapshot.costsExpensesAndProfit,
      stockAndInventory: snapshot.stockAndInventory,
      metaReviewSentiment: snapshot.metaReviewSentiment,
      gmbReviewSentiment: snapshot.gmbReviewSentiment,
    }),
  ].join('\n');

  let parsed: any = null;
  let modelUsed = GEMINI_DASHBOARD_AGENT_MODEL;

  if (shouldUseAIRouterForText()) {
    try {
      const routerRes = await executeAIRouterJson<any>({
        systemPrompt:
          `${systemInstruction}\n` +
          `Return strictly valid JSON with keys: answerTamil (string), answerEnglish (string), missingDataNotes (string[]), citedMetrics (string[]), suggestions (array of {category: "cut_costs"|"restock"|"fix_negative_reviews", titleTamil, titleEnglish, actionTamil, actionEnglish, evidence}).`,
        userPrompt,
        temperature: 0.25,
        maxTokens: 1400,
      });
      parsed = routerRes.parsed;
      modelUsed = `airouter/${routerRes.model}`;
    } catch {
      const fallback = buildDeterministicFallbackReply(snapshot);
      return {
        ...fallback,
        collectionsFound: snapshot.collectionsFound,
        modelUsed: 'deterministic-fallback',
        readOnlyEnforced: true,
        generatedAt: new Date().toISOString(),
      };
    }
  } else {
    const ai = createServerGeminiClient();
    const response = await ai.models.generateContent({
      model: GEMINI_DASHBOARD_AGENT_MODEL,
      contents: userPrompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            answerTamil: {
              type: Type.STRING,
              description:
                'Short, simple answer in Tamil using only real numbers from the snapshot. State clearly if data is missing.',
            },
            answerEnglish: {
              type: Type.STRING,
              description:
                'Short, simple answer in English using only real numbers from the snapshot. State clearly if data is missing.',
            },
            missingDataNotes: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'List any missing or empty data sources relevant to the question.',
            },
            citedMetrics: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Exact real metrics from the Firestore snapshot cited in this answer.',
            },
            suggestions: {
              type: Type.ARRAY,
              description:
                '1 to 3 practical suggestions to cut costs, restock inventory, or fix problems from negative reviews.',
              items: {
                type: Type.OBJECT,
                properties: {
                  category: {
                    type: Type.STRING,
                    description: 'Must be cut_costs, restock, or fix_negative_reviews',
                  },
                  titleTamil: { type: Type.STRING },
                  titleEnglish: { type: Type.STRING },
                  actionTamil: { type: Type.STRING },
                  actionEnglish: { type: Type.STRING },
                  evidence: { type: Type.STRING },
                },
                required: [
                  'category',
                  'titleTamil',
                  'titleEnglish',
                  'actionTamil',
                  'actionEnglish',
                  'evidence',
                ],
              },
            },
          },
          required: [
            'answerTamil',
            'answerEnglish',
            'missingDataNotes',
            'citedMetrics',
            'suggestions',
          ],
        },
      },
    });

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      const fallback = buildDeterministicFallbackReply(snapshot);
      return {
        ...fallback,
        collectionsFound: snapshot.collectionsFound,
        modelUsed: GEMINI_DASHBOARD_AGENT_MODEL,
        readOnlyEnforced: true,
        generatedAt: new Date().toISOString(),
      };
    }
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  }

  if (!parsed) {
    const fallback = buildDeterministicFallbackReply(snapshot);
    return {
      ...fallback,
      collectionsFound: snapshot.collectionsFound,
      modelUsed,
      readOnlyEnforced: true,
      generatedAt: new Date().toISOString(),
    };
  }

  try {
    const fallback = buildDeterministicFallbackReply(snapshot);

    const rawSuggestions = Array.isArray(parsed.suggestions) ? parsed.suggestions : [];
    const normalizedSuggestions: DashboardAgentSuggestion[] = rawSuggestions
      .slice(0, 3)
      .map((s: any): DashboardAgentSuggestion => {
        const rawCat = String(s?.category || '')
          .trim()
          .toLowerCase();
        const category: DashboardAgentSuggestion['category'] =
          rawCat === 'restock'
            ? 'restock'
            : rawCat === 'fix_negative_reviews'
              ? 'fix_negative_reviews'
              : 'cut_costs';
        return {
          category,
          titleTamil: String(s?.titleTamil || 'பரிந்துரை').trim(),
          titleEnglish: String(s?.titleEnglish || 'Suggestion').trim(),
          actionTamil: String(s?.actionTamil || '').trim(),
          actionEnglish: String(s?.actionEnglish || '').trim(),
          evidence: String(s?.evidence || 'Verified Firestore data').trim(),
        };
      })
      .filter((s: DashboardAgentSuggestion) => Boolean(s.actionTamil || s.actionEnglish));

    return {
      answerTamil: String(parsed.answerTamil || fallback.answerTamil).trim(),
      answerEnglish: String(parsed.answerEnglish || fallback.answerEnglish).trim(),
      missingDataNotes: Array.isArray(parsed.missingDataNotes)
        ? parsed.missingDataNotes.map((n: unknown) => String(n)).filter(Boolean)
        : fallback.missingDataNotes,
      citedMetrics: Array.isArray(parsed.citedMetrics)
        ? parsed.citedMetrics.map((m: unknown) => String(m)).filter(Boolean).slice(0, 6)
        : fallback.citedMetrics,
      suggestions:
        normalizedSuggestions.length > 0 ? normalizedSuggestions : fallback.suggestions,
      collectionsFound: snapshot.collectionsFound,
      modelUsed,
      readOnlyEnforced: true,
      generatedAt: new Date().toISOString(),
    };
  } catch {
    const fallback = buildDeterministicFallbackReply(snapshot);
    return {
      ...fallback,
      collectionsFound: snapshot.collectionsFound,
      modelUsed,
      readOnlyEnforced: true,
      generatedAt: new Date().toISOString(),
    };
  }
}
