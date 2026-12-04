import fs from 'fs';
import path from 'path';
import { Type } from '@google/genai';
import {
  getDoc,
  setDoc,
  patchDoc,
  queryCollection,
  nextNumericId,
  saveGeneratedMedia,
} from '../db/firestore-rest.ts';
import {
  AiProviderError,
  OPENROUTER_SUNBURST_MODEL_ID,
  analyseReviews,
  editMediaImage,
  generateStructuredOutput,
  generateMediaImage,
  type AiProviderName,
  type SunburstAspectRatio,
  type SunburstOutputFormat,
  type SunburstQuality,
} from './ai-provider.ts';
import {
  buildPhotorealisticFoodImagePrompt,
  generatePoyoCampaignImage,
  getPoyoProviderStatus,
  pollPoyoTaskById,
  type PoyoModelFamily,
  type PoyoSelectionMode,
} from './poyo-image-provider.ts';
import { getPromptDefinition } from './prompt-registry.ts';
import type {
  Restaurant,
  MenuItem,
  ReviewItem,
  CustomerFeedbackRecord,
  CompetitorItem,
  CampaignItem,
  ContentItem,
  AssetItem,
  Integration,
  PosSalesSummary,
  PosProductStat,
  ContentStudioCampaignStatus,
  MenuIntelligenceBucket,
  DailyCampaignObjective,
  MarketingIntelligenceSnapshot,
  CustomerFeedbackAnalysisRecord,
  CustomerPainPointRecord,
  PainPointIntelligenceSummary,
  MenuIntelligenceItemRecord,
  DailyCampaignRecommendationRecord,
  CampaignPerformanceRecord,
  CampaignLearningSummary,
  ContentStudioWorkspaceResponse,
} from '../lib/api.ts';

// ============================================================================
// Constants & Dimensions
// ============================================================================

export const POSITIVE_FEEDBACK_DIMENSIONS = [
  'Food quality',
  'Taste',
  'Freshness',
  'Portion size',
  'Pricing',
  'Service',
  'Ambience',
  'Cleanliness',
  'Staff behaviour',
  'Customer experience',
] as const;

export const NEGATIVE_FEEDBACK_DIMENSIONS = [
  'Delayed service',
  'High pricing',
  'Poor quality',
  'Portion complaints',
  'Menu unavailability',
  'Hygiene concerns',
  'Staff behaviour',
  'Delivery problems',
  'Customer dissatisfaction',
] as const;

export const MENU_INTELLIGENCE_BUCKETS: MenuIntelligenceBucket[] = [
  'Best Sellers',
  'High Margin',
  'Low Sales',
  'New Items',
  'Frequently Requested',
  'Seasonal Items',
  'Under-promoted Items',
  'Customer Favourites',
];

export const ROTATING_DAILY_OBJECTIVES: DailyCampaignObjective[] = [
  'Increase footfall',
  'Promote best-selling items',
  'Promote under-marketed items',
  'Introduce menu items',
  'Increase repeat visits',
  'Improve customer engagement',
  'Promote combos',
  'Improve awareness',
  'Encourage customer feedback',
  'Promote seasonal offers',
];

// ============================================================================
// Durable Tenant-Isolated Store (Firestore Primary + Pre-Deploy 403 Safety Net)
// ============================================================================

const STUDIO_FALLBACK_FILE = '/tmp/localboost-content-studio-db.json';

interface LocalStudioTenantBucket {
  collections: Record<string, Record<string, any>>;
}

function loadLocalStudioDb(): Record<string, LocalStudioTenantBucket> {
  try {
    if (fs.existsSync(STUDIO_FALLBACK_FILE)) {
      const raw = fs.readFileSync(STUDIO_FALLBACK_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore corrupt local cache
  }
  return {};
}

function saveLocalStudioDb(db: Record<string, LocalStudioTenantBucket>) {
  try {
    fs.mkdirSync(path.dirname(STUDIO_FALLBACK_FILE), { recursive: true });
    fs.writeFileSync(STUDIO_FALLBACK_FILE, JSON.stringify(db, null, 2), 'utf8');
  } catch {
    // ignore fs errors
  }
}

export function clearLocalStudioDbForTest() {
  try {
    if (fs.existsSync(STUDIO_FALLBACK_FILE)) {
      fs.unlinkSync(STUDIO_FALLBACK_FILE);
    }
  } catch {
    // ignore
  }
}

function tenantBucketKey(ownerUid: string, restaurantId: number): string {
  return `${ownerUid}:${restaurantId}`;
}

export async function readStudioCollection<T extends { id: number }>(
  restaurantId: number,
  ownerUid: string,
  collectionId: string,
  idToken?: string
): Promise<T[]> {
  const localDb = loadLocalStudioDb();
  const key = tenantBucketKey(ownerUid, restaurantId);
  const localMap = localDb[key]?.collections?.[collectionId] || {};
  const localItems = Object.values(localMap) as T[];

  if (!idToken || idToken === 'test-token') {
    return localItems;
  }

  try {
    const remoteItems = await queryCollection<T>(
      `restaurants/${restaurantId}`,
      collectionId,
      [{ field: 'ownerUid', op: 'EQUAL', value: ownerUid }],
      idToken
    );
    if (remoteItems.length === 0 && localItems.length > 0) {
      return localItems;
    }
    const mergedById = new Map<number, T>();
    for (const item of localItems) mergedById.set(Number(item.id), item);
    for (const item of remoteItems) mergedById.set(Number(item.id), item);
    return Array.from(mergedById.values());
  } catch {
    return localItems;
  }
}

export async function readStudioDoc<T>(
  restaurantId: number,
  ownerUid: string,
  collectionId: string,
  docId: number | string,
  idToken?: string
): Promise<T | null> {
  const localDb = loadLocalStudioDb();
  const key = tenantBucketKey(ownerUid, restaurantId);
  const localDoc = (localDb[key]?.collections?.[collectionId]?.[String(docId)] as T | undefined) || null;

  if (!idToken || idToken === 'test-token') {
    return localDoc;
  }

  try {
    const remoteDoc = await getDoc<T>(
      `restaurants/${restaurantId}/${collectionId}/${docId}`,
      idToken
    );
    return remoteDoc ?? localDoc;
  } catch {
    return localDoc;
  }
}

export async function writeStudioDoc<T extends Record<string, any>>(
  restaurantId: number,
  ownerUid: string,
  collectionId: string,
  docId: number | string,
  data: T,
  idToken?: string
): Promise<T> {
  const payload = {
    ...data,
    restaurantId,
    ownerUid,
  };

  const localDb = loadLocalStudioDb();
  const key = tenantBucketKey(ownerUid, restaurantId);
  if (!localDb[key]) localDb[key] = { collections: {} };
  if (!localDb[key].collections[collectionId]) localDb[key].collections[collectionId] = {};
  localDb[key].collections[collectionId][String(docId)] = payload;
  saveLocalStudioDb(localDb);

  if (idToken && idToken !== 'test-token') {
    try {
      await setDoc(`restaurants/${restaurantId}/${collectionId}/${docId}`, payload, idToken);
    } catch (err: any) {
      if (err?.status !== 403) {
        throw err;
      }
    }
  }

  return payload;
}

async function recordStudioAiHistory(params: {
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
  agentName: string;
  provider: string;
  model: string;
  fallbackUsed: boolean;
  summary: string;
}) {
  const id = nextNumericId();
  await writeStudioDoc(
    params.restaurantId,
    params.ownerUid,
    'aiAnalysisHistory',
    id,
    {
      id,
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      agentName: params.agentName.slice(0, 120),
      provider: params.provider.slice(0, 60),
      model: params.model.slice(0, 120),
      fallbackUsed: Boolean(params.fallbackUsed),
      summary: params.summary.slice(0, 800),
      createdAt: new Date().toISOString(),
    },
    params.idToken
  );
}

// ============================================================================
// Parsing & Domain Utility Helpers
// ============================================================================

export function parseNumericPrice(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) && raw >= 0 ? raw : null;
  const cleaned = String(raw).replace(/[^0-9.]/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

export function isMenuItemAvailable(
  item: MenuItem,
  overridesMap?: Map<number, { isAvailable?: boolean; isSeasonal?: boolean }>
): boolean {
  const override = overridesMap?.get(Number(item.id));
  if (override && typeof override.isAvailable === 'boolean') {
    return override.isAvailable;
  }
  if (typeof item.isAvailable === 'boolean') {
    return item.isAvailable;
  }
  const anyItem = item as any;
  if (anyItem.available === false || anyItem.status === 'unavailable') {
    return false;
  }
  return true;
}

function normalizeNameKey(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0B80-\u0BFF]+/g, ' ')
    .trim();
}

function findMentionedMenuItemsInText(
  text: string,
  menuItems: MenuItem[]
): MenuItem[] {
  const lower = String(text || '').toLowerCase();
  if (!lower.trim()) return [];
  const matches: MenuItem[] = [];
  for (const item of menuItems) {
    const enKey = String(item.name || '').toLowerCase().trim();
    const taKey = String(item.tamilName || '').trim();
    if ((enKey.length >= 3 && lower.includes(enKey)) || (taKey.length >= 2 && text.includes(taKey))) {
      matches.push(item);
    }
  }
  return matches;
}

// ============================================================================
// 2. MARKETING INTELLIGENCE ENGINE (Connected Data Only — Zero vs Unavailable)
// ============================================================================

export interface ConnectedStudioSourcesInput {
  restaurant: Restaurant;
  integrations: Integration[];
  menuItems: MenuItem[];
  reviews: ReviewItem[];
  reviewAnalyses: Array<Record<string, any>>;
  customerFeedbacks: CustomerFeedbackRecord[];
  customers: Array<Record<string, any>>;
  customerSegments: Array<Record<string, any>>;
  posSalesSummaries: PosSalesSummary[];
  posProductStats: PosProductStat[];
  posRecipesBom: Array<Record<string, any>>;
  posPurchaseLots: Array<Record<string, any>>;
  campaigns: CampaignItem[];
  contentItems: ContentItem[];
  competitors: CompetitorItem[];
  performanceRecords: CampaignPerformanceRecord[];
  painPoints: CustomerPainPointRecord[];
  feedbackAnalysis: CustomerFeedbackAnalysisRecord | null;
  menuOverrides?: Map<number, { isAvailable?: boolean; isSeasonal?: boolean }>;
}

export function buildMarketingIntelligenceSnapshot(
  input: ConnectedStudioSourcesInput
): MarketingIntelligenceSnapshot {
  const activeReviews = (input.reviews || []).filter((r) => !r.sourceDeleted);
  const feedbacks = input.customerFeedbacks || [];
  const customers = (input.customers || []).filter((c) => c.status !== 'erased');
  const posSales = input.posSalesSummaries || [];
  const posProducts = input.posProductStats || [];
  const menuItems = input.menuItems || [];
  const campaigns = input.campaigns || [];
  const competitors = input.competitors || [];
  const perfRecords = input.performanceRecords || [];

  const gbpIntegration = (input.integrations || []).find((i) => i.provider === 'google_business');
  const posIntegration = (input.integrations || []).find((i) => i.provider === 'pos');

  const gbpConnected = gbpIntegration?.status === 'connected' || activeReviews.length > 0;
  const posConnected = posIntegration?.status === 'connected' || posSales.length > 0 || posProducts.length > 0;

  const sources = [
    {
      sourceKey: 'google_reviews',
      label: 'Google Business & Platform Reviews',
      connected: gbpConnected,
      dataAvailable: activeReviews.length > 0,
      recordCount: gbpConnected ? activeReviews.length : null,
      lastUpdatedAt: gbpIntegration?.lastSyncAt || activeReviews[0]?.reviewDate || null,
      detail: gbpConnected
        ? `${activeReviews.length} review record(s) available`
        : 'Google Business reviews integration not connected (data unavailable)',
    },
    {
      sourceKey: 'customer_feedback',
      label: 'Direct Customer Feedback (CRM / QR)',
      connected: true,
      dataAvailable: feedbacks.length > 0,
      recordCount: feedbacks.length,
      lastUpdatedAt: feedbacks[0]?.createdAt || null,
      detail:
        feedbacks.length > 0
          ? `${feedbacks.length} direct guest feedback submission(s)`
          : '0 feedback submissions recorded yet',
    },
    {
      sourceKey: 'crm_customers',
      label: 'CRM Customer Records & Repeat Behaviour',
      connected: true,
      dataAvailable: customers.length > 0,
      recordCount: customers.length,
      lastUpdatedAt: customers[0]?.updatedAt || null,
      detail:
        customers.length > 0
          ? `${customers.length} verified CRM customer profile(s)`
          : '0 CRM customer records imported yet',
    },
    {
      sourceKey: 'pos_sales',
      label: 'Read-Only POS Sales & Product Velocity',
      connected: posConnected,
      dataAvailable: posSales.length > 0 || posProducts.length > 0,
      recordCount: posConnected ? posSales.length + posProducts.length : null,
      lastUpdatedAt: posIntegration?.lastSyncAt || posSales[0]?.syncedAt || null,
      detail: posConnected
        ? `${posSales.length} daily sales summaries, ${posProducts.length} item velocity rows (GET read-only)`
        : 'POS read-only integration not connected (sales data unavailable)',
    },
    {
      sourceKey: 'menu_catalogue',
      label: 'Menu & Product Catalogue',
      connected: true,
      dataAvailable: menuItems.length > 0,
      recordCount: menuItems.length,
      lastUpdatedAt: null,
      detail:
        menuItems.length > 0
          ? `${menuItems.filter((m) => isMenuItemAvailable(m, input.menuOverrides)).length}/${menuItems.length} menu item(s) currently available`
          : '0 menu items configured in catalogue',
    },
    {
      sourceKey: 'campaign_performance',
      label: 'Historical Campaign Performance',
      connected: perfRecords.some((p) => p.metricsAvailable),
      dataAvailable: perfRecords.some((p) => p.metricsAvailable),
      recordCount: perfRecords.length > 0 ? perfRecords.length : campaigns.length > 0 ? 0 : null,
      lastUpdatedAt: perfRecords[0]?.recordedAt || null,
      detail:
        perfRecords.filter((p) => p.metricsAvailable).length > 0
          ? `${perfRecords.filter((p) => p.metricsAvailable).length} verified performance snapshot(s)`
          : campaigns.length > 0
            ? `${campaigns.length} campaign(s) created; platform performance insights not synced yet`
            : 'No historical campaign performance data available yet',
    },
    {
      sourceKey: 'competitors',
      label: 'Competitor Intelligence',
      connected: competitors.length > 0,
      dataAvailable: competitors.length > 0,
      recordCount: competitors.length > 0 ? competitors.length : null,
      lastUpdatedAt: competitors[0]?.lastSnapshotAt || null,
      detail:
        competitors.length > 0
          ? `${competitors.length} local competitor benchmark(s)`
          : 'No competitor benchmarks added (unavailable)',
    },
  ];

  // Overall customer sentiment from real reviews + direct feedback
  const totalFeedbackUnits = activeReviews.length + feedbacks.length;
  let avgRating: number | null = null;
  let positivePct: number | null = null;
  let neutralPct: number | null = null;
  let negativePct: number | null = null;
  let sentimentLabel: MarketingIntelligenceSnapshot['overallSentiment']['label'] = 'Unavailable';

  if (totalFeedbackUnits > 0) {
    const ratings = [
      ...activeReviews.map((r) => Number(r.rating || 0)),
      ...feedbacks.map((f) => Number(f.rating || 0)),
    ].filter((n) => n >= 1 && n <= 5);

    if (ratings.length > 0) {
      avgRating = Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(2));
      const pos = ratings.filter((r) => r >= 4).length;
      const neu = ratings.filter((r) => r === 3).length;
      const neg = ratings.filter((r) => r <= 2).length;
      positivePct = Math.round((pos / ratings.length) * 100);
      neutralPct = Math.round((neu / ratings.length) * 100);
      negativePct = Math.max(0, 100 - positivePct - neutralPct);

      if (positivePct >= 70 && negativePct <= 15) sentimentLabel = 'Positive';
      else if (negativePct >= 40) sentimentLabel = 'Negative';
      else if (positivePct >= 40 && negativePct >= 20) sentimentLabel = 'Mixed';
      else sentimentLabel = 'Neutral';
    }
  }

  // Frequently mentioned menu items across reviews & direct feedback
  const mentionMap = new Map<
    string,
    { menuItemId: number | null; name: string; mentions: number; positiveMentions: number; negativeMentions: number }
  >();
  for (const rev of activeReviews) {
    const matched = findMentionedMenuItemsInText(rev.comment, menuItems);
    const isPos = Number(rev.rating) >= 4 || String(rev.sentiment).toLowerCase() === 'positive';
    const isNeg = Number(rev.rating) <= 2 || String(rev.sentiment).toLowerCase() === 'negative' || rev.complaintFlag;
    for (const m of matched) {
      const key = String(m.id);
      const entry = mentionMap.get(key) || {
        menuItemId: m.id,
        name: m.name,
        mentions: 0,
        positiveMentions: 0,
        negativeMentions: 0,
      };
      entry.mentions += 1;
      if (isPos) entry.positiveMentions += 1;
      if (isNeg) entry.negativeMentions += 1;
      mentionMap.set(key, entry);
    }
  }
  for (const fb of feedbacks) {
    const matched = findMentionedMenuItemsInText(fb.comment, menuItems);
    const isPos = Number(fb.rating) >= 4;
    const isNeg = Number(fb.rating) <= 2;
    for (const m of matched) {
      const key = String(m.id);
      const entry = mentionMap.get(key) || {
        menuItemId: m.id,
        name: m.name,
        mentions: 0,
        positiveMentions: 0,
        negativeMentions: 0,
      };
      entry.mentions += 1;
      if (isPos) entry.positiveMentions += 1;
      if (isNeg) entry.negativeMentions += 1;
      mentionMap.set(key, entry);
    }
  }
  const frequentlyMentionedMenuItems = Array.from(mentionMap.values()).sort(
    (a, b) => b.mentions - a.mentions
  );

  // Repeat customer summary
  const repeatCustomerSummary =
    customers.length > 0
      ? (() => {
          const repeatCount = customers.filter((c) => Number(c.visitsCount || 0) >= 2).length;
          return {
            dataAvailable: true,
            totalCustomers: customers.length,
            repeatCustomers: repeatCount,
            repeatRatePct: Math.round((repeatCount / customers.length) * 100),
          };
        })()
      : posSales.some((s) => s.uniqueCustomers !== null && s.uniqueCustomers !== undefined)
        ? (() => {
            const totalUnique = posSales.reduce((acc, s) => acc + Number(s.uniqueCustomers || 0), 0);
            const totalRepeat = posSales.reduce((acc, s) => acc + Number(s.repeatCustomers || 0), 0);
            return {
              dataAvailable: totalUnique > 0,
              totalCustomers: totalUnique > 0 ? totalUnique : 0,
              repeatCustomers: totalRepeat,
              repeatRatePct: totalUnique > 0 ? Math.round((totalRepeat / totalUnique) * 100) : null,
            };
          })()
        : {
            dataAvailable: false,
            totalCustomers: null,
            repeatCustomers: null,
            repeatRatePct: null,
          };

  // POS Sales summary (strictly read-only actual data)
  const posSalesSummary =
    posSales.length > 0
      ? (() => {
          const totalNetSales = Number(
            posSales.reduce((acc, s) => acc + Number(s.netSales || 0), 0).toFixed(2)
          );
          const totalOrders = posSales.reduce((acc, s) => acc + Number(s.orderCount || 0), 0);
          return {
            dataAvailable: true,
            totalNetSales,
            totalOrders,
            avgOrderValue: totalOrders > 0 ? Number((totalNetSales / totalOrders).toFixed(2)) : 0,
          };
        })()
      : {
          dataAvailable: false,
          totalNetSales: null,
          totalOrders: null,
          avgOrderValue: null,
        };

  // Positive / negative trends, expectations, complaints, preferences, unmet needs, opportunities
  const positiveFeedbackTrends = input.feedbackAnalysis?.positiveThemes?.length
    ? input.feedbackAnalysis.positiveThemes.map(
        (t) => `${t.dimension} (${t.frequency} mention${t.frequency === 1 ? '' : 's'}, ${t.trend}): ${t.summary}`
      )
    : activeReviews
        .filter((r) => Number(r.rating) >= 4 && r.comment.trim())
        .slice(0, 4)
        .map((r) => `${r.authorName} (${r.rating}★): "${r.comment.slice(0, 110)}"`);

  const negativeFeedbackTrends = input.feedbackAnalysis?.negativeThemes?.length
    ? input.feedbackAnalysis.negativeThemes.map(
        (t) => `${t.dimension} [${t.severity.toUpperCase()}] (${t.frequency}x): ${t.summary}`
      )
    : activeReviews
        .filter((r) => Number(r.rating) <= 2 || r.complaintFlag)
        .slice(0, 4)
        .map((r) => `${r.authorName} (${r.rating}★): "${r.comment.slice(0, 110)}"`);

  const emergingComplaints = input.feedbackAnalysis?.recurringComplaints?.length
    ? input.feedbackAnalysis.recurringComplaints
    : input.painPoints.filter((p) => !p.resolved).map((p) => `${p.title} (${p.occurrenceCount}x)`);

  const customerExpectations = input.feedbackAnalysis?.customerIntent?.expects?.length
    ? input.feedbackAnalysis.customerIntent.expects
    : [];

  const customerPreferences = input.feedbackAnalysis?.customerIntent?.appreciates?.length
    ? input.feedbackAnalysis.customerIntent.appreciates
    : frequentlyMentionedMenuItems
        .filter((m) => m.positiveMentions > 0)
        .slice(0, 5)
        .map((m) => `Guests positively mention ${m.name} (${m.positiveMentions} review(s))`);

  const unmetCustomerNeeds = input.feedbackAnalysis?.customerIntent?.purchaseBlockers?.length
    ? input.feedbackAnalysis.customerIntent.purchaseBlockers
    : feedbacks
        .filter((f) => f.resolutionStatus !== 'resolved' && f.rating <= 3)
        .slice(0, 4)
        .map((f) => `${f.category}: ${f.comment.slice(0, 100)}`);

  const marketingOpportunities: string[] = [];
  if (input.feedbackAnalysis?.marketingOpportunities?.length) {
    marketingOpportunities.push(...input.feedbackAnalysis.marketingOpportunities);
  } else {
    const availableCount = menuItems.filter((m) => isMenuItemAvailable(m, input.menuOverrides)).length;
    if (availableCount > 0) {
      const signatureItems = menuItems.filter(
        (m) => m.isSignature && isMenuItemAvailable(m, input.menuOverrides)
      );
      if (signatureItems.length > 0) {
        marketingOpportunities.push(
          `Highlight signature available items (${signatureItems.slice(0, 3).map((s) => s.name).join(', ')}) in Tamil & English daily posts.`
        );
      }
    }
    if (frequentlyMentionedMenuItems.some((m) => m.positiveMentions >= 1 && m.negativeMentions === 0)) {
      const topPraised = frequentlyMentionedMenuItems.find(
        (m) => m.positiveMentions >= 1 && m.negativeMentions === 0
      )!;
      marketingOpportunities.push(
        `Amplify guest-praised dish "${topPraised.name}" (${topPraised.positiveMentions} positive mention(s)) with social proof.`
      );
    }
    if (repeatCustomerSummary.dataAvailable && (repeatCustomerSummary.repeatCustomers ?? 0) > 0) {
      marketingOpportunities.push(
        `Re-engage ${repeatCustomerSummary.repeatCustomers} repeat CRM guest(s) with weekday dine-in storytelling.`
      );
    }
  }

  // Deterministic Marketing Intelligence Score (0-100) grounded in connected data completeness & health
  let score = 0;
  const connectedCount = sources.filter((s) => s.dataAvailable).length;
  score += Math.min(45, connectedCount * 7); // up to 45 pts for verified connected data sources
  if (avgRating !== null) {
    score += Math.min(25, Math.round((avgRating / 5) * 25)); // up to 25 pts for verified rating health
  }
  if (menuItems.some((m) => isMenuItemAvailable(m, input.menuOverrides))) {
    score += 15; // 15 pts for active menu catalogue
  }
  if (input.feedbackAnalysis || input.painPoints.length > 0) {
    score += 15; // 15 pts when AI review/pain-point intelligence has been executed
  }
  const intelligenceScore = Math.max(0, Math.min(100, score));

  return {
    restaurantId: input.restaurant.id,
    generatedAt: new Date().toISOString(),
    intelligenceScore,
    scoreExplanation: `${connectedCount}/${sources.length} marketing data sources active${
      avgRating !== null ? ` · Verified rating ${avgRating}★` : ' · No rating records yet'
    }`,
    sources,
    overallSentiment: {
      dataAvailable: totalFeedbackUnits > 0,
      label: sentimentLabel,
      avgRating,
      totalReviews: activeReviews.length,
      totalFeedbacks: feedbacks.length,
      positivePct,
      neutralPct,
      negativePct,
    },
    positiveFeedbackTrends,
    negativeFeedbackTrends,
    frequentlyMentionedMenuItems,
    customerExpectations,
    emergingComplaints,
    customerPreferences,
    unmetCustomerNeeds,
    marketingOpportunities,
    repeatCustomerSummary,
    posSalesSummary,
  };
}

// ============================================================================
// 3. REVIEW & CUSTOMER FEEDBACK AI ANALYSIS ENGINE
// ============================================================================

export async function runContentStudioReviewFeedbackAnalysis(params: {
  restaurant: Restaurant;
  ownerUid: string;
  idToken?: string;
  reviews: ReviewItem[];
  customerFeedbacks: CustomerFeedbackRecord[];
  menuItems: MenuItem[];
}): Promise<CustomerFeedbackAnalysisRecord> {
  const activeReviews = (params.reviews || []).filter((r) => !r.sourceDeleted);
  const feedbacks = params.customerFeedbacks || [];

  if (activeReviews.length === 0 && feedbacks.length === 0) {
    throw new AiProviderError({
      message:
        'Cannot run AI Review & Feedback Analysis: 0 reviews and 0 customer feedback records exist in this workspace. Sync Google Business reviews or log real guest feedback first.',
      code: 'INVALID_INPUT',
    });
  }

  const validSupportIds = new Set<number>([
    ...activeReviews.map((r) => Number(r.id)),
    ...feedbacks.map((f) => Number(f.id)),
  ]);

  const promptDef = getPromptDefinition('cs_review_intelligence_agent');
  const reviewPayload = activeReviews.slice(0, 60).map((r) => ({
    id: r.id,
    rating: r.rating,
    source: r.source,
    date: r.reviewDate,
    comment: r.comment.slice(0, 400),
  }));
  const feedbackPayload = feedbacks.slice(0, 60).map((f) => ({
    id: f.id,
    rating: f.rating,
    category: f.category,
    resolutionStatus: f.resolutionStatus,
    comment: f.comment.slice(0, 400),
  }));

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      overallSentiment: { type: Type.STRING },
      executiveSummary: { type: Type.STRING },
      positiveThemes: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            dimension: { type: Type.STRING },
            frequency: { type: Type.INTEGER },
            trend: { type: Type.STRING },
            summary: { type: Type.STRING },
            supportingIds: { type: Type.ARRAY, items: { type: Type.INTEGER } },
          },
          required: ['dimension', 'frequency', 'trend', 'summary', 'supportingIds'],
        },
      },
      negativeThemes: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            dimension: { type: Type.STRING },
            frequency: { type: Type.INTEGER },
            severity: { type: Type.STRING },
            trend: { type: Type.STRING },
            summary: { type: Type.STRING },
            supportingIds: { type: Type.ARRAY, items: { type: Type.INTEGER } },
          },
          required: ['dimension', 'frequency', 'severity', 'trend', 'summary', 'supportingIds'],
        },
      },
      customerIntent: {
        type: Type.OBJECT,
        properties: {
          appreciates: { type: Type.ARRAY, items: { type: Type.STRING } },
          expects: { type: Type.ARRAY, items: { type: Type.STRING } },
          dislikes: { type: Type.ARRAY, items: { type: Type.STRING } },
          repeatVisitDrivers: { type: Type.ARRAY, items: { type: Type.STRING } },
          purchaseBlockers: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['appreciates', 'expects', 'dislikes', 'repeatVisitDrivers', 'purchaseBlockers'],
      },
      recurringComplaints: { type: Type.ARRAY, items: { type: Type.STRING } },
      businessImprovements: { type: Type.ARRAY, items: { type: Type.STRING } },
      marketingOpportunities: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
    required: [
      'overallSentiment',
      'executiveSummary',
      'positiveThemes',
      'negativeThemes',
      'customerIntent',
      'recurringComplaints',
      'businessImprovements',
      'marketingOpportunities',
    ],
  };

  const aiRes = await analyseReviews<any>({
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    moduleId: 'content_studio',
    agentName: promptDef?.agentName || 'Content Studio Review Intelligence Agent',
    promptId: 'cs_review_intelligence_agent',
    promptVersion: promptDef?.version || 'v1.0.0',
    systemPrompt:
      promptDef?.systemInstructions ||
      'Analyse supplied restaurant reviews and customer feedback strictly without inventing facts.',
    userPrompt: [
      `Restaurant: ${params.restaurant.name}`,
      `Positive dimensions taxonomy: ${POSITIVE_FEEDBACK_DIMENSIONS.join(', ')}`,
      `Negative dimensions taxonomy: ${NEGATIVE_FEEDBACK_DIMENSIONS.join(', ')}`,
      `Menu Catalogue Names: ${params.menuItems.map((m) => `${m.name} (${m.tamilName || ''})`).join(', ') || 'None'}`,
      `Reviews (${reviewPayload.length}): ${JSON.stringify(reviewPayload)}`,
      `Direct Customer Feedback (${feedbackPayload.length}): ${JSON.stringify(feedbackPayload)}`,
      `Return valid JSON strictly grounded in these records. Every supportingIds entry must match an actual review or feedback id above.`,
    ].join('\n'),
    responseSchema,
    validate: (raw: any) => {
      if (!raw || typeof raw !== 'object' || !raw.executiveSummary || !raw.customerIntent) {
        throw new Error('Invalid Review & Feedback AI schema.');
      }
      const cleanPos = Array.isArray(raw.positiveThemes)
        ? raw.positiveThemes.map((t: any) => ({
            dimension: String(t.dimension || 'Customer experience').slice(0, 80),
            frequency: Math.max(1, Number(t.frequency || 1)),
            trend: (['rising', 'stable', 'declining'].includes(String(t.trend))
              ? t.trend
              : 'stable') as 'rising' | 'stable' | 'declining',
            summary: String(t.summary || '').slice(0, 300),
            supportingIds: Array.isArray(t.supportingIds)
              ? t.supportingIds.map(Number).filter((id: number) => validSupportIds.has(id))
              : [],
          }))
        : [];
      const cleanNeg = Array.isArray(raw.negativeThemes)
        ? raw.negativeThemes.map((t: any) => ({
            dimension: String(t.dimension || 'Customer dissatisfaction').slice(0, 80),
            frequency: Math.max(1, Number(t.frequency || 1)),
            severity: (['low', 'medium', 'high', 'critical'].includes(String(t.severity))
              ? t.severity
              : 'medium') as 'low' | 'medium' | 'high' | 'critical',
            trend: (['rising', 'stable', 'declining'].includes(String(t.trend))
              ? t.trend
              : 'stable') as 'rising' | 'stable' | 'declining',
            summary: String(t.summary || '').slice(0, 300),
            supportingIds: Array.isArray(t.supportingIds)
              ? t.supportingIds.map(Number).filter((id: number) => validSupportIds.has(id))
              : [],
          }))
        : [];

      const sentimentRaw = String(raw.overallSentiment || 'Mixed');
      const overallSentiment: CustomerFeedbackAnalysisRecord['overallSentiment'] =
        sentimentRaw === 'Positive' ||
        sentimentRaw === 'Mixed' ||
        sentimentRaw === 'Neutral' ||
        sentimentRaw === 'Negative'
          ? sentimentRaw
          : 'Mixed';

      return {
        overallSentiment,
        executiveSummary: String(raw.executiveSummary).slice(0, 800),
        positiveThemes: cleanPos,
        negativeThemes: cleanNeg,
        customerIntent: {
          appreciates: Array.isArray(raw.customerIntent.appreciates)
            ? raw.customerIntent.appreciates.map((s: any) => String(s).slice(0, 200)).slice(0, 8)
            : [],
          expects: Array.isArray(raw.customerIntent.expects)
            ? raw.customerIntent.expects.map((s: any) => String(s).slice(0, 200)).slice(0, 8)
            : [],
          dislikes: Array.isArray(raw.customerIntent.dislikes)
            ? raw.customerIntent.dislikes.map((s: any) => String(s).slice(0, 200)).slice(0, 8)
            : [],
          repeatVisitDrivers: Array.isArray(raw.customerIntent.repeatVisitDrivers)
            ? raw.customerIntent.repeatVisitDrivers.map((s: any) => String(s).slice(0, 200)).slice(0, 8)
            : [],
          purchaseBlockers: Array.isArray(raw.customerIntent.purchaseBlockers)
            ? raw.customerIntent.purchaseBlockers.map((s: any) => String(s).slice(0, 200)).slice(0, 8)
            : [],
        },
        recurringComplaints: Array.isArray(raw.recurringComplaints)
          ? raw.recurringComplaints.map((s: any) => String(s).slice(0, 220)).slice(0, 8)
          : [],
        businessImprovements: Array.isArray(raw.businessImprovements)
          ? raw.businessImprovements.map((s: any) => String(s).slice(0, 220)).slice(0, 8)
          : [],
        marketingOpportunities: Array.isArray(raw.marketingOpportunities)
          ? raw.marketingOpportunities.map((s: any) => String(s).slice(0, 220)).slice(0, 8)
          : [],
      };
    },
  });

  const id = nextNumericId();
  const record: CustomerFeedbackAnalysisRecord = {
    id,
    restaurantId: params.restaurant.id,
    ...aiRes.response,
    reviewsAnalysedCount: activeReviews.length,
    feedbacksAnalysedCount: feedbacks.length,
    provider: aiRes.provider,
    model: aiRes.model,
    fallbackUsed: aiRes.fallbackStatus.fallbackTriggered,
    analysedAt: new Date().toISOString(),
  };

  await writeStudioDoc(
    params.restaurant.id,
    params.ownerUid,
    'customerFeedbackAnalyses',
    id,
    record,
    params.idToken
  );

  await recordStudioAiHistory({
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    agentName: 'Content Studio Review Intelligence Agent',
    provider: aiRes.provider,
    model: aiRes.model,
    fallbackUsed: aiRes.fallbackStatus.fallbackTriggered,
    summary: `Analysed ${activeReviews.length} review(s) and ${feedbacks.length} feedback item(s). Sentiment: ${record.overallSentiment}.`,
  });

  return record;
}

// ============================================================================
// 4. CUSTOMER PAIN POINT INTELLIGENCE & ANTI-DECEPTION GUARD
// ============================================================================

export function defaultBlockedClaimsForCategory(category: string, title = ''): string[] {
  const combined = `${category} ${title}`.toLowerCase();
  const blocked: string[] = [];
  if (
    combined.includes('wait') ||
    combined.includes('delay') ||
    combined.includes('slow') ||
    combined.includes('service') ||
    combined.includes('queue')
  ) {
    blocked.push(
      'fastest service',
      'zero wait',
      'no waiting time',
      'instant service',
      'served in minutes',
      'quickest delivery'
    );
  }
  if (combined.includes('price') || combined.includes('pricing') || combined.includes('expensive') || combined.includes('cost')) {
    blocked.push('cheapest in town', 'lowest prices guaranteed', 'unbeatable budget prices');
  }
  if (combined.includes('portion') || combined.includes('quantity')) {
    blocked.push('unlimited portions', 'biggest portions in town');
  }
  if (combined.includes('hygiene') || combined.includes('clean')) {
    blocked.push('100% spotless award-winning hygiene');
  }
  if (combined.includes('delivery') || combined.includes('cold') || combined.includes('packaging')) {
    blocked.push('lightning fast delivery', 'guaranteed piping hot delivery');
  }
  return blocked;
}

export function validateCampaignAgainstPainPoints(params: {
  textFields: string[];
  painPoints: CustomerPainPointRecord[];
  offerDetails?: string;
}): { passed: boolean; violations: string[] } {
  const combinedText = params.textFields.join(' \n ').toLowerCase();
  const violations: string[] = [];

  for (const pp of params.painPoints.filter((p) => !p.resolved)) {
    const blockedPhrases = Array.from(
      new Set([
        ...(pp.blockedClaims || []),
        ...defaultBlockedClaimsForCategory(pp.category, pp.title),
      ])
    );
    for (const phrase of blockedPhrases) {
      const normalizedPhrase = String(phrase || '').toLowerCase().trim();
      if (normalizedPhrase.length >= 4 && combinedText.includes(normalizedPhrase)) {
        violations.push(
          `Blocked deceptive claim "${phrase}" because unresolved customer pain point "${pp.title}" (${pp.category}) requires operational improvement first.`
        );
      }
    }
  }

  // Unsupported discount guard: if offerDetails is blank, block fabricated % off / freebie claims
  const hasExplicitOffer = Boolean(params.offerDetails && params.offerDetails.trim().length > 0);
  if (!hasExplicitOffer) {
    const discountRegex = /\b(\d{1,2}\s*%\s*off|flat\s*₹?\s*\d+\s*off|buy\s*1\s*get\s*1|bogo|free\s+dessert|free\s+drink|இலவசம்)\b/i;
    const match = combinedText.match(discountRegex);
    if (match) {
      violations.push(
        `Unsupported promotional discount "${match[0]}" detected when no offerDetails were approved.`
      );
    }
  }

  return {
    passed: violations.length === 0,
    violations,
  };
}

export async function runPainPointIntelligence(params: {
  restaurant: Restaurant;
  ownerUid: string;
  idToken?: string;
  reviews: ReviewItem[];
  customerFeedbacks: CustomerFeedbackRecord[];
  customerSegments: Array<Record<string, any>>;
  menuItems: MenuItem[];
}): Promise<PainPointIntelligenceSummary> {
  const activeReviews = (params.reviews || []).filter((r) => !r.sourceDeleted);
  const feedbacks = params.customerFeedbacks || [];

  if (activeReviews.length === 0 && feedbacks.length === 0) {
    throw new AiProviderError({
      message:
        'Cannot run Customer Pain Point Intelligence: 0 reviews and 0 guest feedback records exist. Connect Google Business reviews or collect guest feedback first.',
      code: 'INVALID_INPUT',
    });
  }

  const validReviewIds = new Set<number>(activeReviews.map((r) => Number(r.id)));
  const validFeedbackIds = new Set<number>(feedbacks.map((f) => Number(f.id)));
  const promptDef = getPromptDefinition('cs_pain_point_agent');

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      topPainPoints: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            category: { type: Type.STRING },
            description: { type: Type.STRING },
            supportingReviewIds: { type: Type.ARRAY, items: { type: Type.INTEGER } },
            supportingFeedbackIds: { type: Type.ARRAY, items: { type: Type.INTEGER } },
            evidenceQuotes: { type: Type.ARRAY, items: { type: Type.STRING } },
            occurrenceCount: { type: Type.INTEGER },
            affectedSegment: { type: Type.STRING },
            businessImpact: { type: Type.STRING },
            severity: { type: Type.STRING },
            operationalImprovement: { type: Type.STRING },
            promotionalOpportunity: { type: Type.STRING },
            suggestedCampaignMessage: { type: Type.STRING },
            blockedClaims: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: [
            'title',
            'category',
            'description',
            'supportingReviewIds',
            'supportingFeedbackIds',
            'evidenceQuotes',
            'occurrenceCount',
            'affectedSegment',
            'businessImpact',
            'severity',
            'operationalImprovement',
            'promotionalOpportunity',
            'suggestedCampaignMessage',
            'blockedClaims',
          ],
        },
      },
      topExpectations: { type: Type.ARRAY, items: { type: Type.STRING } },
      topPreferences: { type: Type.ARRAY, items: { type: Type.STRING } },
      topPurchaseMotivations: { type: Type.ARRAY, items: { type: Type.STRING } },
      frequentlyRequestedItems: { type: Type.ARRAY, items: { type: Type.STRING } },
      dissatisfiedProducts: { type: Type.ARRAY, items: { type: Type.STRING } },
      priceSensitivitySummary: { type: Type.STRING },
      serviceConcernsSummary: { type: Type.STRING },
    },
    required: [
      'topPainPoints',
      'topExpectations',
      'topPreferences',
      'topPurchaseMotivations',
      'frequentlyRequestedItems',
      'dissatisfiedProducts',
      'priceSensitivitySummary',
      'serviceConcernsSummary',
    ],
  };

  const aiRes = await generateStructuredOutput<any>({
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    moduleId: 'content_studio',
    agentName: promptDef?.agentName || 'Content Studio Customer Pain Point Agent',
    promptId: 'cs_pain_point_agent',
    promptVersion: promptDef?.version || 'v1.0.0',
    systemPrompt:
      promptDef?.systemInstructions ||
      'Extract traceable customer pain points separating operational fixes from honest marketing angles.',
    userPrompt: [
      `Restaurant: ${params.restaurant.name}`,
      `CRM Segments: ${params.customerSegments.map((s) => `${s.name} (${s.memberCount ?? 0} members)`).join(', ') || 'General Guests'}`,
      `Menu Items: ${params.menuItems.map((m) => m.name).join(', ') || 'None'}`,
      `Reviews: ${JSON.stringify(
        activeReviews.slice(0, 60).map((r) => ({
          id: r.id,
          rating: r.rating,
          author: r.authorName,
          comment: r.comment.slice(0, 350),
        }))
      )}`,
      `Direct Feedbacks: ${JSON.stringify(
        feedbacks.slice(0, 60).map((f) => ({
          id: f.id,
          rating: f.rating,
          category: f.category,
          resolutionStatus: f.resolutionStatus,
          comment: f.comment.slice(0, 350),
        }))
      )}`,
      `Identify up to Top 5 pain points, Top 5 expectations, Top 5 preferences, and Top 5 purchase motivations strictly evidenced in these records. Separate operationalImprovement from promotionalOpportunity and list blockedClaims that marketing must never make while unresolved.`,
    ].join('\n'),
    responseSchema,
    validate: (raw: any) => {
      if (!raw || typeof raw !== 'object' || !Array.isArray(raw.topPainPoints)) {
        throw new Error('Invalid Pain Point Intelligence schema.');
      }
      return raw;
    },
  });

  const nowIso = new Date().toISOString();
  const savedPainPoints: CustomerPainPointRecord[] = [];

  for (const rawPp of (aiRes.response.topPainPoints || []).slice(0, 5)) {
    const revIds = Array.isArray(rawPp.supportingReviewIds)
      ? rawPp.supportingReviewIds.map(Number).filter((id: number) => validReviewIds.has(id))
      : [];
    const fbIds = Array.isArray(rawPp.supportingFeedbackIds)
      ? rawPp.supportingFeedbackIds.map(Number).filter((id: number) => validFeedbackIds.has(id))
      : [];
    const category = String(rawPp.category || 'Service').slice(0, 80);
    const title = String(rawPp.title || 'Customer pain point').slice(0, 160);
    const blocked = Array.from(
      new Set([
        ...(Array.isArray(rawPp.blockedClaims)
          ? rawPp.blockedClaims.map((s: any) => String(s).toLowerCase().trim()).filter(Boolean)
          : []),
        ...defaultBlockedClaimsForCategory(category, title),
      ])
    ).slice(0, 12);

    const id = nextNumericId();
    const record: CustomerPainPointRecord = {
      id,
      restaurantId: params.restaurant.id,
      title,
      category,
      description: String(rawPp.description || '').slice(0, 500),
      supportingReviewIds: revIds,
      supportingFeedbackIds: fbIds,
      evidenceQuotes: Array.isArray(rawPp.evidenceQuotes)
        ? rawPp.evidenceQuotes.map((q: any) => String(q).slice(0, 260)).slice(0, 5)
        : [],
      occurrenceCount: Math.max(1, Number(rawPp.occurrenceCount || revIds.length + fbIds.length || 1)),
      affectedSegment: String(rawPp.affectedSegment || 'Dine-in & Repeat Guests').slice(0, 140),
      businessImpact: String(rawPp.businessImpact || '').slice(0, 300),
      severity: (['low', 'medium', 'high', 'critical'].includes(String(rawPp.severity))
        ? rawPp.severity
        : 'medium') as 'low' | 'medium' | 'high' | 'critical',
      operationalImprovement: String(rawPp.operationalImprovement || '').slice(0, 350),
      promotionalOpportunity: String(rawPp.promotionalOpportunity || '').slice(0, 350),
      suggestedCampaignMessage: String(rawPp.suggestedCampaignMessage || '').slice(0, 350),
      blockedClaims: blocked,
      resolved: false,
      analysedAt: nowIso,
    };

    await writeStudioDoc(
      params.restaurant.id,
      params.ownerUid,
      'customerPainPoints',
      id,
      record,
      params.idToken
    );
    savedPainPoints.push(record);
  }

  const summaryDoc: PainPointIntelligenceSummary & { id: number } = {
    id: 1,
    painPoints: savedPainPoints,
    topExpectations: Array.isArray(aiRes.response.topExpectations)
      ? aiRes.response.topExpectations.map((s: any) => String(s).slice(0, 200)).slice(0, 5)
      : [],
    topPreferences: Array.isArray(aiRes.response.topPreferences)
      ? aiRes.response.topPreferences.map((s: any) => String(s).slice(0, 200)).slice(0, 5)
      : [],
    topPurchaseMotivations: Array.isArray(aiRes.response.topPurchaseMotivations)
      ? aiRes.response.topPurchaseMotivations.map((s: any) => String(s).slice(0, 200)).slice(0, 5)
      : [],
    frequentlyRequestedItems: Array.isArray(aiRes.response.frequentlyRequestedItems)
      ? aiRes.response.frequentlyRequestedItems.map((s: any) => String(s).slice(0, 140)).slice(0, 8)
      : [],
    dissatisfiedProducts: Array.isArray(aiRes.response.dissatisfiedProducts)
      ? aiRes.response.dissatisfiedProducts.map((s: any) => String(s).slice(0, 140)).slice(0, 8)
      : [],
    priceSensitivitySummary: aiRes.response.priceSensitivitySummary
      ? String(aiRes.response.priceSensitivitySummary).slice(0, 400)
      : null,
    serviceConcernsSummary: aiRes.response.serviceConcernsSummary
      ? String(aiRes.response.serviceConcernsSummary).slice(0, 400)
      : null,
    lastAnalysedAt: nowIso,
  };

  await writeStudioDoc(
    params.restaurant.id,
    params.ownerUid,
    'painPointSummary',
    1,
    summaryDoc,
    params.idToken
  );

  await recordStudioAiHistory({
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    agentName: 'Content Studio Customer Pain Point Agent',
    provider: aiRes.provider,
    model: aiRes.model,
    fallbackUsed: aiRes.fallbackStatus.fallbackTriggered,
    summary: `Identified ${savedPainPoints.length} traceable customer pain point(s) with operational vs marketing guardrails.`,
  });

  return summaryDoc;
}

// ============================================================================
// 5. MENU INTELLIGENCE ENGINE (8 Classifications + Availability Guard)
// ============================================================================

export function computeMenuIntelligence(params: {
  restaurantId: number;
  menuItems: MenuItem[];
  posProductStats: PosProductStat[];
  posRecipesBom: Array<Record<string, any>>;
  posPurchaseLots: Array<Record<string, any>>;
  reviews: ReviewItem[];
  customerFeedbacks: CustomerFeedbackRecord[];
  dailyCampaignHistory: DailyCampaignRecommendationRecord[];
  campaigns: CampaignItem[];
  cooldownDays: number;
  menuOverrides?: Map<number, { isAvailable?: boolean; isSeasonal?: boolean }>;
  aiAnglesMap?: Map<number, { recommendedAngle: string; bestChannel: string }>;
  referenceDate?: Date;
}): {
  items: MenuIntelligenceItemRecord[];
  bucketCounts: Record<MenuIntelligenceBucket, number>;
} {
  const now = params.referenceDate || new Date();
  const cooldownMs = Math.max(1, params.cooldownDays) * 86_400_000;
  const thirtyDaysAgoMs = now.getTime() - 30 * 86_400_000;

  // Build verified ingredient FIFO unit cost lookup from posPurchaseLots
  const ingredientCostById = new Map<string, number>();
  const sortedLots = [...(params.posPurchaseLots || [])].sort((a, b) =>
    String(a.purchasedAt || '').localeCompare(String(b.purchasedAt || ''))
  );
  for (const lot of sortedLots) {
    const ingKey = String(lot.ingredientId || lot.ingredientName || '').toLowerCase().trim();
    const unitCost = Number(lot.unitCost ?? 0);
    if (ingKey && unitCost > 0 && !ingredientCostById.has(ingKey)) {
      ingredientCostById.set(ingKey, unitCost);
    }
  }

  // Aggregate read-only POS product stats by normalized item name
  const hasAnyPosStats = (params.posProductStats || []).length > 0;
  const salesByItemKey = new Map<
    string,
    { qty: number; revenue: number; firstHalfQty: number; secondHalfQty: number; dates: string[] }
  >();
  const sortedStats = [...(params.posProductStats || [])].sort((a, b) =>
    String(a.periodDate || '').localeCompare(String(b.periodDate || ''))
  );
  const midIdx = Math.floor(sortedStats.length / 2);
  sortedStats.forEach((stat, idx) => {
    const key = normalizeNameKey(stat.itemName);
    if (!key) return;
    const cur = salesByItemKey.get(key) || {
      qty: 0,
      revenue: 0,
      firstHalfQty: 0,
      secondHalfQty: 0,
      dates: [],
    };
    const u = Number(stat.unitsSold || 0);
    cur.qty += u;
    cur.revenue += Number(stat.revenue || 0);
    if (idx < midIdx) cur.firstHalfQty += u;
    else cur.secondHalfQty += u;
    cur.dates.push(stat.periodDate);
    salesByItemKey.set(key, cur);
  });

  const allKnownQtys = Array.from(salesByItemKey.values()).map((v) => v.qty);
  const avgQty =
    allKnownQtys.length > 0
      ? allKnownQtys.reduce((a, b) => a + b, 0) / allKnownQtys.length
      : 0;

  // Count recent promotions per menu item across dailyCampaignHistory + campaigns
  const promoStatsByItemId = new Map<
    number,
    { count30d: number; lastPromotedAt: string | null }
  >();
  for (const rec of params.dailyCampaignHistory || []) {
    if (rec.status === 'Rejected' || rec.status === 'Failed') continue;
    const itemId = Number(rec.selectedMenuItemId);
    const ts = new Date(rec.campaignDate || rec.createdAt).getTime();
    const cur = promoStatsByItemId.get(itemId) || { count30d: 0, lastPromotedAt: null };
    if (!Number.isNaN(ts) && ts >= thirtyDaysAgoMs) {
      cur.count30d += 1;
    }
    const iso = rec.campaignDate || rec.createdAt;
    if (!cur.lastPromotedAt || iso > cur.lastPromotedAt) {
      cur.lastPromotedAt = iso;
    }
    promoStatsByItemId.set(itemId, cur);
  }
  for (const camp of params.campaigns || []) {
    const matchedItem = (params.menuItems || []).find(
      (m) => normalizeNameKey(m.name) === normalizeNameKey(camp.menuItem)
    );
    if (!matchedItem) continue;
    const cur = promoStatsByItemId.get(matchedItem.id) || { count30d: 0, lastPromotedAt: null };
    const ts = new Date(camp.campaignDate || '').getTime();
    if (!Number.isNaN(ts) && ts >= thirtyDaysAgoMs) {
      cur.count30d += 1;
    }
    if (camp.campaignDate && (!cur.lastPromotedAt || camp.campaignDate > cur.lastPromotedAt)) {
      cur.lastPromotedAt = camp.campaignDate;
    }
    promoStatsByItemId.set(matchedItem.id, cur);
  }

  const activeReviews = (params.reviews || []).filter((r) => !r.sourceDeleted);
  const feedbacks = params.customerFeedbacks || [];

  const computedPreMargins = (params.menuItems || []).map((item) => {
    const available = isMenuItemAvailable(item, params.menuOverrides);
    const override = params.menuOverrides?.get(Number(item.id));
    const seasonalFlag =
      typeof override?.isSeasonal === 'boolean'
        ? override.isSeasonal
        : typeof item.isSeasonal === 'boolean'
          ? item.isSeasonal
          : /seasonal|summer|festival|pongal|diwali|mango|special/i.test(
              `${item.category} ${item.description}`
            );

    const sellingPrice = parseNumericPrice(item.price);
    const itemKey = normalizeNameKey(item.name);
    const salesRow = salesByItemKey.get(itemKey);
    const salesQuantity = hasAnyPosStats ? (salesRow ? salesRow.qty : 0) : null;
    const salesRevenue = hasAnyPosStats
      ? salesRow
        ? Number(salesRow.revenue.toFixed(2))
        : 0
      : null;

    let salesTrend: MenuIntelligenceItemRecord['salesTrend'] = 'unavailable';
    if (hasAnyPosStats && salesRow && salesRow.dates.length >= 2) {
      if (salesRow.secondHalfQty > salesRow.firstHalfQty * 1.1) salesTrend = 'rising';
      else if (salesRow.secondHalfQty < salesRow.firstHalfQty * 0.9) salesTrend = 'declining';
      else salesTrend = 'stable';
    } else if (hasAnyPosStats) {
      salesTrend = 'stable';
    }

    // Verified BOM cost calculation (never fabricate margin when BOM is missing)
    const recipe = (params.posRecipesBom || []).find(
      (r) =>
        Number(r.menuItemId) === Number(item.id) ||
        normalizeNameKey(String(r.itemName || '')) === itemKey
    );
    let verifiedCost: number | null = null;
    if (recipe && Array.isArray(recipe.ingredients) && recipe.ingredients.length > 0) {
      let sum = 0;
      let allResolved = true;
      for (const ing of recipe.ingredients as any[]) {
        const qty = Number(ing.quantity ?? ing.qty ?? 0);
        const directUnitCost = Number(ing.unitCost ?? 0);
        const lotCost =
          ingredientCostById.get(String(ing.ingredientId || '').toLowerCase().trim()) ??
          ingredientCostById.get(String(ing.ingredientName || '').toLowerCase().trim());
        const resolvedUnitCost = directUnitCost > 0 ? directUnitCost : lotCost;
        if (qty > 0 && resolvedUnitCost && resolvedUnitCost > 0) {
          sum += qty * resolvedUnitCost;
        } else {
          allResolved = false;
        }
      }
      const portions = Math.max(1, Number(recipe.portionYieldCount || 1));
      if (allResolved && sum > 0) {
        verifiedCost = Number((sum / portions).toFixed(2));
      }
    }

    const marginVerified = sellingPrice !== null && verifiedCost !== null && sellingPrice > 0;
    const grossMarginAmount = marginVerified
      ? Number((sellingPrice! - verifiedCost!).toFixed(2))
      : null;
    const grossMarginPct =
      marginVerified && sellingPrice! > 0
        ? Number((((sellingPrice! - verifiedCost!) / sellingPrice!) * 100).toFixed(1))
        : null;

    // Review & feedback mentions for this dish
    let reviewMentions = 0;
    let positiveMentions = 0;
    let negativeMentions = 0;
    let requestMentions = 0;

    for (const rev of activeReviews) {
      const matched = findMentionedMenuItemsInText(rev.comment, [item]);
      if (matched.length > 0) {
        reviewMentions += 1;
        if (Number(rev.rating) >= 4 || String(rev.sentiment).toLowerCase() === 'positive') {
          positiveMentions += 1;
        } else if (Number(rev.rating) <= 2 || rev.complaintFlag) {
          negativeMentions += 1;
        }
        if (/bring back|wish|more|combo|request|love|must try|recommend/i.test(rev.comment)) {
          requestMentions += 1;
        }
      }
    }
    for (const fb of feedbacks) {
      const matched = findMentionedMenuItemsInText(fb.comment, [item]);
      if (matched.length > 0) {
        reviewMentions += 1;
        if (Number(fb.rating) >= 4) positiveMentions += 1;
        else if (Number(fb.rating) <= 2) negativeMentions += 1;
        if (/request|want|combo|add|please/i.test(fb.comment)) requestMentions += 1;
      }
    }

    return {
      item,
      available,
      seasonalFlag,
      sellingPrice,
      salesQuantity,
      salesRevenue,
      salesTrend,
      marginVerified,
      grossMarginAmount,
      grossMarginPct,
      reviewMentions,
      positiveMentions,
      negativeMentions,
      requestMentions,
    };
  });

  const verifiedMargins = computedPreMargins
    .filter((m) => m.marginVerified && m.grossMarginPct !== null)
    .map((m) => m.grossMarginPct!);
  const avgMarginPct =
    verifiedMargins.length > 0
      ? verifiedMargins.reduce((a, b) => a + b, 0) / verifiedMargins.length
      : 55;

  const bucketCounts: Record<MenuIntelligenceBucket, number> = {
    'Best Sellers': 0,
    'High Margin': 0,
    'Low Sales': 0,
    'New Items': 0,
    'Frequently Requested': 0,
    'Seasonal Items': 0,
    'Under-promoted Items': 0,
    'Customer Favourites': 0,
  };

  const items: MenuIntelligenceItemRecord[] = computedPreMargins.map((entry) => {
    const { item } = entry;
    const promoStats = promoStatsByItemId.get(item.id) || { count30d: 0, lastPromotedAt: null };
    const lastPromotedMs = promoStats.lastPromotedAt
      ? new Date(promoStats.lastPromotedAt).getTime()
      : null;
    const inCooldown =
      lastPromotedMs !== null && !Number.isNaN(lastPromotedMs)
        ? now.getTime() - lastPromotedMs < cooldownMs
        : false;

    const buckets: MenuIntelligenceBucket[] = [];

    if (entry.salesQuantity !== null && avgQty > 0 && entry.salesQuantity >= avgQty * 1.15) {
      buckets.push('Best Sellers');
    }
    if (entry.marginVerified && entry.grossMarginPct !== null && entry.grossMarginPct >= avgMarginPct) {
      buckets.push('High Margin');
    }
    if (entry.salesQuantity !== null && avgQty > 0 && entry.salesQuantity <= avgQty * 0.65) {
      buckets.push('Low Sales');
    }

    const createdMs = item.createdAt ? new Date(item.createdAt).getTime() : NaN;
    const isNewByDate = !Number.isNaN(createdMs) && now.getTime() - createdMs <= 21 * 86_400_000;
    if (isNewByDate || (entry.salesQuantity === 0 && promoStats.count30d === 0 && entry.reviewMentions === 0)) {
      buckets.push('New Items');
    }
    if (entry.requestMentions >= 1 || entry.reviewMentions >= 2) {
      buckets.push('Frequently Requested');
    }
    if (entry.seasonalFlag) {
      buckets.push('Seasonal Items');
    }
    if (
      promoStats.count30d === 0 &&
      entry.available &&
      (item.isSignature || entry.positiveMentions > 0 || (entry.grossMarginPct ?? 0) >= avgMarginPct || buckets.length === 0)
    ) {
      buckets.push('Under-promoted Items');
    }
    if (
      (entry.positiveMentions >= 1 && entry.negativeMentions === 0) ||
      (item.isSignature && entry.negativeMentions === 0)
    ) {
      buckets.push('Customer Favourites');
    }

    for (const b of buckets) {
      bucketCounts[b] = (bucketCounts[b] || 0) + 1;
    }

    const popularityScore = Math.min(
      100,
      Math.round(
        (entry.salesQuantity !== null && avgQty > 0
          ? Math.min(55, (entry.salesQuantity / avgQty) * 35)
          : item.isSignature
            ? 30
            : 15) +
          Math.min(35, entry.positiveMentions * 12) -
          Math.min(25, entry.negativeMentions * 12) +
          (item.isSignature ? 10 : 0)
      )
    );

    const aiAngle = params.aiAnglesMap?.get(item.id);
    const defaultAngle = !entry.available
      ? 'Excluded from marketing while unavailable'
      : buckets.includes('Best Sellers')
        ? `Social proof spotlight on guest-favourite ${item.name}`
        : buckets.includes('High Margin')
          ? `Chef craft & flavour storytelling for ${item.name}`
          : buckets.includes('Seasonal Items')
            ? `Timely seasonal craving highlight for ${item.name}`
            : `Freshly prepared ${item.category || 'house'} highlight for ${item.name}`;

    const feedbackSummary =
      entry.reviewMentions > 0
        ? `${entry.reviewMentions} mention(s): ${entry.positiveMentions} positive, ${entry.negativeMentions} negative`
        : '0 direct dish mentions in reviews yet';

    return {
      id: item.id,
      restaurantId: params.restaurantId,
      menuItemId: item.id,
      name: item.name,
      tamilName: item.tamilName || '',
      category: item.category || 'General',
      sellingPrice: entry.sellingPrice,
      priceDisplay: item.price || (entry.sellingPrice !== null ? `₹${entry.sellingPrice}` : 'Price not set'),
      isAvailable: entry.available,
      isSeasonal: entry.seasonalFlag,
      isSignature: Boolean(item.isSignature),
      salesQuantity: entry.salesQuantity,
      salesRevenue: entry.salesRevenue,
      salesDataAvailable: hasAnyPosStats,
      salesTrend: entry.salesTrend,
      grossMarginAmount: entry.grossMarginAmount,
      grossMarginPct: entry.grossMarginPct,
      marginVerified: entry.marginVerified,
      reviewMentions: entry.reviewMentions,
      positiveMentions: entry.positiveMentions,
      negativeMentions: entry.negativeMentions,
      customerFeedbackSummary: feedbackSummary,
      popularityScore: Math.max(0, popularityScore),
      buckets,
      promotionCount30d: promoStats.count30d,
      lastPromotedAt: promoStats.lastPromotedAt,
      inCooldown,
      recommendedAngle: aiAngle?.recommendedAngle || defaultAngle,
      bestChannel: aiAngle?.bestChannel || (item.isSignature ? 'Instagram' : 'WhatsApp'),
      eligibleForPromotion: entry.available && entry.negativeMentions <= entry.positiveMentions + 1,
      updatedAt: now.toISOString(),
    };
  });

  return { items, bucketCounts };
}

export async function enrichMenuIntelligenceWithAi(params: {
  restaurant: Restaurant;
  ownerUid: string;
  idToken?: string;
  classifiedItems: MenuIntelligenceItemRecord[];
}): Promise<{
  portfolioSummary: string;
  comboOpportunities: Array<{ items: string[]; rationale: string; targetSegment: string }>;
  itemAngles: Array<{ menuItemId: number; recommendedAngle: string; bestChannel: string }>;
  provider: string;
  model: string;
  fallbackUsed: boolean;
}> {
  const availableItems = params.classifiedItems.filter((i) => i.isAvailable);
  if (availableItems.length === 0) {
    throw new AiProviderError({
      message: 'Cannot run AI Menu Intelligence: 0 available menu items in catalogue.',
      code: 'INVALID_INPUT',
    });
  }

  const promptDef = getPromptDefinition('cs_menu_intelligence_agent');
  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      portfolioSummary: { type: Type.STRING },
      comboOpportunities: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            items: { type: Type.ARRAY, items: { type: Type.STRING } },
            rationale: { type: Type.STRING },
            targetSegment: { type: Type.STRING },
          },
          required: ['items', 'rationale', 'targetSegment'],
        },
      },
      itemAngles: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            menuItemId: { type: Type.INTEGER },
            recommendedAngle: { type: Type.STRING },
            bestChannel: { type: Type.STRING },
          },
          required: ['menuItemId', 'recommendedAngle', 'bestChannel'],
        },
      },
    },
    required: ['portfolioSummary', 'comboOpportunities', 'itemAngles'],
  };

  const aiRes = await generateStructuredOutput<any>({
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    moduleId: 'content_studio',
    agentName: promptDef?.agentName || 'Content Studio Menu Intelligence Agent',
    promptId: 'cs_menu_intelligence_agent',
    promptVersion: promptDef?.version || 'v1.0.0',
    systemPrompt:
      promptDef?.systemInstructions ||
      'Recommend factual marketing angles and combos for available restaurant menu items.',
    userPrompt: [
      `Restaurant: ${params.restaurant.name}`,
      `Available Classified Menu Items: ${JSON.stringify(
        availableItems.slice(0, 40).map((i) => ({
          menuItemId: i.menuItemId,
          name: i.name,
          tamilName: i.tamilName,
          category: i.category,
          price: i.priceDisplay,
          salesQuantity: i.salesQuantity,
          grossMarginPct: i.grossMarginPct,
          buckets: i.buckets,
          positiveMentions: i.positiveMentions,
          promotionCount30d: i.promotionCount30d,
        }))
      )}`,
      `Provide portfolioSummary, up to 4 comboOpportunities using ONLY available menu items above, and itemAngles per menuItemId.`,
    ].join('\n'),
    responseSchema,
    validate: (raw: any) => {
      if (!raw || typeof raw !== 'object' || !raw.portfolioSummary) {
        throw new Error('Invalid Menu Intelligence AI schema.');
      }
      return {
        portfolioSummary: String(raw.portfolioSummary).slice(0, 600),
        comboOpportunities: Array.isArray(raw.comboOpportunities)
          ? raw.comboOpportunities.slice(0, 5).map((c: any) => ({
              items: Array.isArray(c.items) ? c.items.map((x: any) => String(x).slice(0, 120)) : [],
              rationale: String(c.rationale || '').slice(0, 260),
              targetSegment: String(c.targetSegment || 'Dine-in Guests').slice(0, 120),
            }))
          : [],
        itemAngles: Array.isArray(raw.itemAngles)
          ? raw.itemAngles.map((a: any) => ({
              menuItemId: Number(a.menuItemId),
              recommendedAngle: String(a.recommendedAngle || '').slice(0, 220),
              bestChannel: String(a.bestChannel || 'Instagram').slice(0, 60),
            }))
          : [],
      };
    },
  });

  await writeStudioDoc(
    params.restaurant.id,
    params.ownerUid,
    'menuIntelligenceMeta',
    1,
    {
      id: 1,
      ...aiRes.response,
      provider: aiRes.provider,
      model: aiRes.model,
      fallbackUsed: aiRes.fallbackStatus.fallbackTriggered,
      analysedAt: new Date().toISOString(),
    },
    params.idToken
  );

  await recordStudioAiHistory({
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    agentName: 'Content Studio Menu Intelligence Agent',
    provider: aiRes.provider,
    model: aiRes.model,
    fallbackUsed: aiRes.fallbackStatus.fallbackTriggered,
    summary: `Enriched ${availableItems.length} available menu item(s) and generated ${aiRes.response.comboOpportunities.length} combo recommendation(s).`,
  });

  return {
    ...aiRes.response,
    provider: aiRes.provider,
    model: aiRes.model,
    fallbackUsed: aiRes.fallbackStatus.fallbackTriggered,
  };
}

// ============================================================================
// 6. DAILY RANDOM CAMPAIGN GENERATOR (Weighted Random + Cooldown + Tamil-First)
// ============================================================================

export interface WeightedCandidateSelection {
  selectedItem: MenuIntelligenceItemRecord;
  objective: DailyCampaignObjective;
  selectionReason: string;
  targetSegment: string;
  customerInsight: string;
  painPointOrOpportunity: string;
  cooldownRelaxed: boolean;
}

export function selectWeightedRandomCampaignCandidate(params: {
  menuIntelligenceItems: MenuIntelligenceItemRecord[];
  dailyCampaignHistory: DailyCampaignRecommendationRecord[];
  painPoints: CustomerPainPointRecord[];
  customerSegments: Array<Record<string, any>>;
  learningBoosts?: Record<number, number>;
  preferredMenuItemId?: number | null;
  preferredObjective?: DailyCampaignObjective | string | null;
  cooldownDays: number;
  rng?: () => number; // deterministic injection hook for unit tests
}): WeightedCandidateSelection {
  const rng = params.rng || Math.random;
  const availablePool = params.menuIntelligenceItems.filter((item) => item.isAvailable);

  if (availablePool.length === 0) {
    const err: any = new Error(
      'Cannot generate Daily Campaign: 0 available menu items exist in the restaurant catalogue. Add or mark menu items as available first.'
    );
    err.status = 409;
    err.code = 'MENU_ITEM_UNAVAILABLE';
    throw err;
  }

  // If user explicitly selected a menu item, verify it is available
  let chosenItem: MenuIntelligenceItemRecord | null = null;
  let cooldownRelaxed = false;

  if (params.preferredMenuItemId) {
    const exact = params.menuIntelligenceItems.find(
      (i) => Number(i.menuItemId) === Number(params.preferredMenuItemId)
    );
    if (!exact) {
      const err: any = new Error('Selected menu item was not found in this restaurant catalogue.');
      err.status = 404;
      throw err;
    }
    if (!exact.isAvailable) {
      const err: any = new Error(
        `Menu item "${exact.name}" is marked unavailable and cannot be promoted in campaigns.`
      );
      err.status = 409;
      err.code = 'MENU_ITEM_UNAVAILABLE';
      throw err;
    }
    chosenItem = exact;
  }

  // Rotate objective avoiding the last 3 used objectives when possible
  const recentObjectives = new Set(
    (params.dailyCampaignHistory || [])
      .slice(0, 3)
      .map((c) => String(c.objective))
  );

  let objective: DailyCampaignObjective;
  if (
    params.preferredObjective &&
    ROTATING_DAILY_OBJECTIVES.includes(params.preferredObjective as DailyCampaignObjective)
  ) {
    objective = params.preferredObjective as DailyCampaignObjective;
  } else {
    const freshObjectives = ROTATING_DAILY_OBJECTIVES.filter((o) => !recentObjectives.has(o));
    const pool = freshObjectives.length > 0 ? freshObjectives : ROTATING_DAILY_OBJECTIVES;
    objective = pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
  }

  if (!chosenItem) {
    // Filter out items in cooldown & items with severe negative dish complaints
    const nonCooldownPool = availablePool.filter(
      (i) => !i.inCooldown && i.eligibleForPromotion
    );
    const eligiblePool =
      nonCooldownPool.length > 0
        ? nonCooldownPool
        : availablePool.filter((i) => !i.inCooldown);

    const activePool = eligiblePool.length > 0 ? eligiblePool : availablePool;
    if (eligiblePool.length === 0) {
      cooldownRelaxed = true;
    }

    // Compute intelligent selection weights aligned with objective + menu intelligence + historical performance
    const weighted = activePool.map((item) => {
      let weight = 10; // base weight
      if (item.isSignature) weight += 12;
      if (item.buckets.includes('Customer Favourites')) weight += 15;
      if (item.buckets.includes('High Margin')) weight += 16;
      if (item.buckets.includes('Under-promoted Items')) weight += 14;

      if (objective === 'Promote best-selling items' && item.buckets.includes('Best Sellers')) {
        weight += 30;
      } else if (
        objective === 'Promote under-marketed items' &&
        (item.buckets.includes('Under-promoted Items') || item.buckets.includes('Low Sales'))
      ) {
        weight += 30;
      } else if (objective === 'Introduce menu items' && item.buckets.includes('New Items')) {
        weight += 30;
      } else if (objective === 'Promote seasonal offers' && item.buckets.includes('Seasonal Items')) {
        weight += 30;
      }

      const perfBoost = Number(params.learningBoosts?.[item.menuItemId] || 0);
      weight += Math.max(-5, Math.min(25, perfBoost));

      return { item, weight: Math.max(1, weight) };
    });

    const totalWeight = weighted.reduce((acc, w) => acc + w.weight, 0);
    let pick = rng() * totalWeight;
    chosenItem = weighted[weighted.length - 1].item;
    for (const entry of weighted) {
      pick -= entry.weight;
      if (pick <= 0) {
        chosenItem = entry.item;
        break;
      }
    }
  }

  // Pick honest target segment from verified CRM segments
  const topSegments = (params.customerSegments || []).filter((s) => s.name);
  let targetSegment = 'Local Dine-In & Takeaway Guests';
  if (topSegments.length > 0) {
    if (objective === 'Increase repeat visits') {
      const repeatSeg = topSegments.find((s) => /repeat|loyal|regular|vip/i.test(String(s.name)));
      targetSegment = repeatSeg ? String(repeatSeg.name) : String(topSegments[0].name);
    } else {
      targetSegment = String(topSegments[0].name);
    }
  }

  const activePainPoint = params.painPoints.find((p) => !p.resolved) || null;
  const painPointOrOpportunity = activePainPoint
    ? `Honest opportunity aligned with "${activePainPoint.title}": ${activePainPoint.promotionalOpportunity}`
    : chosenItem.buckets.length > 0
      ? `Menu intelligence opportunity (${chosenItem.buckets.slice(0, 2).join(', ')}) for ${chosenItem.name}`
      : `Daily freshness & craft spotlight for ${chosenItem.name}`;

  const customerInsight =
    chosenItem.positiveMentions > 0
      ? `${chosenItem.positiveMentions} positive guest mention(s) highlight ${chosenItem.name}.`
      : chosenItem.salesDataAvailable && (chosenItem.salesQuantity ?? 0) > 0
        ? `Verified POS sales show ${chosenItem.salesQuantity} unit(s) sold (${chosenItem.salesTrend} trend).`
        : `${chosenItem.name} is an available ${chosenItem.category} item ready for fresh audience discovery.`;

  const reasonParts = [
    `Selected via weighted random engine for objective "${objective}"`,
    chosenItem.buckets.length > 0 ? `classified under [${chosenItem.buckets.join(', ')}]` : null,
    cooldownRelaxed
      ? `(all available items were promoted within ${params.cooldownDays}d cooldown; selected highest-fit available item)`
      : `(passed ${params.cooldownDays}-day anti-repetition cooldown)`,
  ].filter(Boolean);

  return {
    selectedItem: chosenItem,
    objective,
    selectionReason: reasonParts.join(' — '),
    targetSegment,
    customerInsight,
    painPointOrOpportunity,
    cooldownRelaxed,
  };
}

export async function generateDailyRandomCampaign(params: {
  restaurant: Restaurant;
  ownerUid: string;
  idToken?: string;
  campaignDate?: string;
  cooldownDays?: number;
  preferredMenuItemId?: number | null;
  preferredObjective?: string | null;
  offerDetails?: string;
  preferredCaptionProvider?: 'auto' | AiProviderName;
  autoGeneratePoyoImage?: boolean;
  poyoSelectionMode?: PoyoSelectionMode;
  poyoModelFamily?: PoyoModelFamily | null;
  menuIntelligenceItems: MenuIntelligenceItemRecord[];
  dailyCampaignHistory: DailyCampaignRecommendationRecord[];
  painPoints: CustomerPainPointRecord[];
  customerSegments: Array<Record<string, any>>;
  learningBoosts?: Record<number, number>;
  rng?: () => number;
}): Promise<DailyCampaignRecommendationRecord> {
  const cooldownDays = Math.max(1, Math.min(60, Number(params.cooldownDays || 7)));
  const campaignDate =
    params.campaignDate && /^\d{4}-\d{2}-\d{2}$/.test(params.campaignDate)
      ? params.campaignDate
      : new Date().toISOString().slice(0, 10);
  const offerDetails = String(params.offerDetails || '').trim().slice(0, 300);

  const selection = selectWeightedRandomCampaignCandidate({
    menuIntelligenceItems: params.menuIntelligenceItems,
    dailyCampaignHistory: params.dailyCampaignHistory,
    painPoints: params.painPoints,
    customerSegments: params.customerSegments,
    learningBoosts: params.learningBoosts,
    preferredMenuItemId: params.preferredMenuItemId,
    preferredObjective: params.preferredObjective,
    cooldownDays,
    rng: params.rng,
  });

  // Collect blocked claims from unresolved pain points
  const blockedClaims = Array.from(
    new Set(
      params.painPoints
        .filter((p) => !p.resolved)
        .flatMap((p) => [
          ...(p.blockedClaims || []),
          ...defaultBlockedClaimsForCategory(p.category, p.title),
        ])
    )
  );

  // Collect recent angles & headlines from cooldown window to prevent repetition
  const recentAnglesToAvoid = (params.dailyCampaignHistory || [])
    .slice(0, 10)
    .map((h) => `${h.marketingAngle} | ${h.headline}`)
    .filter(Boolean);

  const promptDef = getPromptDefinition('cs_daily_campaign_content_agent');
  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      marketingAngle: { type: Type.STRING },
      headline: { type: Type.STRING },
      tamilCaption: { type: Type.STRING },
      englishCaption: { type: Type.STRING },
      hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
      cta: { type: Type.STRING },
      visualStyle: { type: Type.STRING },
      imagePrompt: { type: Type.STRING },
      videoPrompt: { type: Type.STRING },
      recommendedChannels: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
    required: [
      'marketingAngle',
      'headline',
      'tamilCaption',
      'englishCaption',
      'hashtags',
      'cta',
      'visualStyle',
      'imagePrompt',
      'videoPrompt',
      'recommendedChannels',
    ],
  };

  const aiRes = await generateStructuredOutput<any>({
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    moduleId: 'content_studio',
    agentName: promptDef?.agentName || 'Daily Campaign & Bilingual Copy Agent',
    promptId: 'cs_daily_campaign_content_agent',
    promptVersion: promptDef?.version || 'v1.0.0',
    preferredProvider: params.preferredCaptionProvider || 'auto',
    systemPrompt:
      promptDef?.systemInstructions ||
      'Generate ONE punchy Tamil-first primary caption and ONE English translation for a restaurant campaign without deceptive claims.',
    userPrompt: [
      `Restaurant Name: ${params.restaurant.name}`,
      `Brand Voice: ${params.restaurant.brandVoice || 'Warm South Indian hospitality'}`,
      `Service Area: ${params.restaurant.serviceArea || 'Local neighbourhood'}`,
      `Campaign Date: ${campaignDate}`,
      `Campaign Objective: ${selection.objective}`,
      `Target Customer Segment: ${selection.targetSegment}`,
      `Selected Available Menu Item: ${selection.selectedItem.name} (Tamil: ${selection.selectedItem.tamilName || selection.selectedItem.name}, Category: ${selection.selectedItem.category}, Price: ${selection.selectedItem.priceDisplay})`,
      `Selection Reason: ${selection.selectionReason}`,
      `Customer Insight: ${selection.customerInsight}`,
      `Pain Point / Opportunity Context: ${selection.painPointOrOpportunity}`,
      `Approved Offer Details: ${offerDetails || 'NONE — do NOT mention any discount, percentage off, or freebie.'}`,
      `BLOCKED DECEPTIVE CLAIMS (NEVER USE): ${blockedClaims.join(', ') || 'None'}`,
      `RECENT ANGLES TO AVOID REPEATING: ${recentAnglesToAvoid.join(' ; ') || 'None'}`,
      `Generate Tamil caption FIRST (tamilCaption in natural Tamil script) and English caption SECOND (englishCaption). Include photography imagePrompt (zero text overlay) and short-form videoPrompt.`,
    ].join('\n'),
    responseSchema,
    validate: (raw: any) => {
      if (
        !raw ||
        typeof raw !== 'object' ||
        !String(raw.tamilCaption || '').trim() ||
        !String(raw.englishCaption || '').trim() ||
        !String(raw.headline || '').trim()
      ) {
        throw new Error('Daily campaign AI response missing required Tamil/English captions or headline.');
      }

      const guardCheck = validateCampaignAgainstPainPoints({
        textFields: [
          String(raw.marketingAngle || ''),
          String(raw.headline || ''),
          String(raw.tamilCaption || ''),
          String(raw.englishCaption || ''),
          String(raw.cta || ''),
        ],
        painPoints: params.painPoints,
        offerDetails,
      });

      if (!guardCheck.passed) {
        throw new Error(`Operational Honesty / Offer Guard blocked AI output: ${guardCheck.violations.join(' ')}`);
      }

      return {
        marketingAngle: String(raw.marketingAngle || '').slice(0, 240),
        headline: String(raw.headline || '').slice(0, 200),
        tamilCaption: String(raw.tamilCaption || '').slice(0, 2200),
        englishCaption: String(raw.englishCaption || '').slice(0, 2200),
        hashtags: Array.isArray(raw.hashtags)
          ? raw.hashtags
              .map((h: any) => {
                const s = String(h).trim();
                return s.startsWith('#') ? s : `#${s}`;
              })
              .slice(0, 15)
          : [],
        cta: String(raw.cta || '').slice(0, 240),
        visualStyle: String(raw.visualStyle || 'Natural warm South Indian culinary photography').slice(0, 240),
        imagePrompt: String(raw.imagePrompt || '').slice(0, 1500),
        videoPrompt: String(raw.videoPrompt || '').slice(0, 1500),
        recommendedChannels: Array.isArray(raw.recommendedChannels)
          ? raw.recommendedChannels.map((c: any) => String(c).slice(0, 50)).slice(0, 4)
          : ['Instagram', 'WhatsApp', 'Google Business'],
      };
    },
  });

  const nowIso = new Date().toISOString();
  const dailyId = nextNumericId();
  const campaignId = nextNumericId();
  const contentItemId = nextNumericId();

  // Build structured photorealistic food photography prompt reflecting campaign topic, dish, brand identity, mood, composition, lighting, background, and camera perspective
  const structuredPromptResult = buildPhotorealisticFoodImagePrompt({
    restaurantName: params.restaurant.name,
    brandIdentity: params.restaurant.brandVoice || 'Warm South Indian hospitality',
    campaignTopic: `${selection.objective} — ${aiRes.response.marketingAngle}`,
    menuItemName: selection.selectedItem.name,
    menuItemTamilName: selection.selectedItem.tamilName,
    menuItemCategory: selection.selectedItem.category,
    desiredMood: aiRes.response.visualStyle,
    baseImagePrompt: aiRes.response.imagePrompt,
  });

  const enrichedImagePrompt = structuredPromptResult.prompt;
  const combinedBilingualCaption = `${aiRes.response.tamilCaption}\n\n${aiRes.response.englishCaption}`;

  // Sync into existing Firestore `campaigns` and `contentItems` collections using strict deployed schema keys
  if (params.idToken && params.idToken !== 'test-token') {
    await setDoc(
      `restaurants/${params.restaurant.id}/campaigns/${campaignId}`,
      {
        id: campaignId,
        restaurantId: params.restaurant.id,
        ownerUid: params.ownerUid,
        title: aiRes.response.headline.slice(0, 190),
        objective: String(selection.objective).slice(0, 450),
        menuItem: selection.selectedItem.name.slice(0, 190),
        offerDetails: offerDetails.slice(0, 450),
        targetAudience: selection.targetSegment.slice(0, 280),
        language: 'bilingual',
        tone: (params.restaurant.brandVoice || 'Warm Hospitality').slice(0, 75),
        platform: (aiRes.response.recommendedChannels[0] || 'Instagram').toLowerCase().replace(/\s+/g, '_').slice(0, 55),
        campaignDate,
        status: 'planned',
        createdAt: nowIso,
      },
      params.idToken
    );

    await setDoc(
      `restaurants/${params.restaurant.id}/contentItems/${contentItemId}`,
      {
        id: contentItemId,
        restaurantId: params.restaurant.id,
        ownerUid: params.ownerUid,
        campaignId,
        title: aiRes.response.headline.slice(0, 230),
        platform: (aiRes.response.recommendedChannels[0] || 'Instagram').toLowerCase().replace(/\s+/g, '_').slice(0, 55),
        language: 'bilingual',
        caption: combinedBilingualCaption.slice(0, 4900),
        hashtags: aiRes.response.hashtags,
        cta: aiRes.response.cta.slice(0, 490),
        imageConcept: aiRes.response.visualStyle.slice(0, 1900),
        imagePrompt: aiRes.response.imagePrompt.slice(0, 3900),
        videoBrief: {
          script: aiRes.response.videoPrompt.slice(0, 1200),
          voiceoverLanguage: 'ta',
          scenes: [],
        },
        selectedAssetId: null,
        version: 1,
        approvalStatus: 'draft',
        approvedVersion: null,
        approvedByUid: null,
        approvedByEmail: null,
        approvedAt: null,
        rejectionReason: null,
        destinationAccount: '',
        publishIdempotencyKey: null,
        publishedPostUrl: null,
        publishResult: null,
        publishedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      params.idToken
    );
  }

  const record: DailyCampaignRecommendationRecord = {
    id: dailyId,
    restaurantId: params.restaurant.id,
    campaignId,
    contentItemId,
    campaignDate,
    objective: selection.objective,
    targetSegment: selection.targetSegment,
    customerInsight: selection.customerInsight,
    painPointOrOpportunity: selection.painPointOrOpportunity,
    selectedMenuItemId: selection.selectedItem.menuItemId,
    selectedMenuItemName: selection.selectedItem.name,
    selectedMenuItemTamilName: selection.selectedItem.tamilName,
    selectedMenuItemPrice: selection.selectedItem.priceDisplay,
    selectionReason: selection.selectionReason,
    marketingAngle: aiRes.response.marketingAngle,
    headline: aiRes.response.headline,
    tamilCaption: aiRes.response.tamilCaption,
    englishCaption: aiRes.response.englishCaption,
    hashtags: aiRes.response.hashtags,
    cta: aiRes.response.cta,
    offerDetails,
    visualStyle: aiRes.response.visualStyle,
    imagePrompt: enrichedImagePrompt,
    videoPrompt: aiRes.response.videoPrompt,
    recommendedChannels: aiRes.response.recommendedChannels,
    selectedImageAssetId: null,
    selectedVideoBrief: null,
    strategyPlan: null,
    status: 'Content Generated',
    version: 1,
    approvedVersion: null,
    approvedByEmail: null,
    approvedAt: null,
    rejectionReason: null,
    scheduledAt: null,
    publishedAt: null,
    publishedPostUrl: null,
    publishChannel: null,
    publishNote: null,
    antiDeceptionPassed: true,
    cooldownDaysApplied: cooldownDays,
    requestedCaptionProvider: params.preferredCaptionProvider || 'auto',
    provider: aiRes.provider,
    model: aiRes.model,
    fallbackUsed: aiRes.fallbackStatus.fallbackTriggered,
    poyoImageMeta: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await writeStudioDoc(
    params.restaurant.id,
    params.ownerUid,
    'dailyCampaignRecommendations',
    dailyId,
    record,
    params.idToken
  );

  let finalRecord = record;
  if (params.autoGeneratePoyoImage && getPoyoProviderStatus().configured) {
    try {
      const imgGen = await runStudioImageGeneration({
        restaurant: params.restaurant,
        ownerUid: params.ownerUid,
        idToken: params.idToken,
        dailyCampaign: record,
        visualPreset: 'Product-focused food visual',
        customPrompt: enrichedImagePrompt,
        aspectRatio: '1:1',
        imageProvider: 'poyo',
        selectionMode: params.poyoSelectionMode || 'automatic',
        preferredModelFamily: params.poyoModelFamily || null,
        rng: params.rng,
      });
      if (imgGen.updatedCampaign) {
        finalRecord = imgGen.updatedCampaign;
      }
    } catch {
      // Keep generated campaign even if optional auto-image step fails
    }
  }

  await recordStudioAiHistory({
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    agentName: 'Daily Campaign & Bilingual Copy Agent',
    provider: aiRes.provider,
    model: aiRes.model,
    fallbackUsed: aiRes.fallbackStatus.fallbackTriggered,
    summary: `Generated Daily Random Campaign "${record.headline}" for ${record.selectedMenuItemName} (${record.objective}).`,
  });

  return finalRecord;
}

// ============================================================================
// 7. SEPARATE AI CONTENT WORKFLOWS: STRATEGY, SOCIAL CAPTION, IMAGE, VIDEO
// ============================================================================

export async function runCampaignStrategyAgent(params: {
  restaurant: Restaurant;
  ownerUid: string;
  idToken?: string;
  dailyCampaign: DailyCampaignRecommendationRecord;
  painPoints: CustomerPainPointRecord[];
  customerSegments: Array<Record<string, any>>;
  learningSummary: CampaignLearningSummary | null;
}): Promise<DailyCampaignRecommendationRecord> {
  const promptDef = getPromptDefinition('cs_campaign_strategist_agent');
  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      strategyTitle: { type: Type.STRING },
      positioningStatement: { type: Type.STRING },
      messagingPillars: { type: Type.ARRAY, items: { type: Type.STRING } },
      channelPlan: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            channel: { type: Type.STRING },
            format: { type: Type.STRING },
            postingWindow: { type: Type.STRING },
            rationale: { type: Type.STRING },
          },
          required: ['channel', 'format', 'postingWindow', 'rationale'],
        },
      },
      operationalGuardrails: { type: Type.ARRAY, items: { type: Type.STRING } },
      kpiTargets: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
    required: [
      'strategyTitle',
      'positioningStatement',
      'messagingPillars',
      'channelPlan',
      'operationalGuardrails',
      'kpiTargets',
    ],
  };

  const aiRes = await generateStructuredOutput<any>({
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    moduleId: 'content_studio',
    agentName: promptDef?.agentName || 'Content Studio Campaign Strategist Agent',
    promptId: 'cs_campaign_strategist_agent',
    promptVersion: promptDef?.version || 'v1.0.0',
    systemPrompt:
      promptDef?.systemInstructions ||
      'Design a data-grounded multi-channel restaurant campaign strategy.',
    userPrompt: [
      `Restaurant: ${params.restaurant.name}`,
      `Campaign Objective: ${params.dailyCampaign.objective}`,
      `Menu Item: ${params.dailyCampaign.selectedMenuItemName} (${params.dailyCampaign.selectedMenuItemPrice})`,
      `Target Segment: ${params.dailyCampaign.targetSegment}`,
      `Active Unresolved Pain Points: ${params.painPoints.filter((p) => !p.resolved).map((p) => `${p.title} (Blocked claims: ${p.blockedClaims.join(', ')})`).join(' | ') || 'None'}`,
      `Historical Learning Insights: ${params.learningSummary?.learningSummary || 'No synced campaign performance insights yet'}`,
      `Create an execution-ready multi-channel strategy for Instagram, Facebook, WhatsApp, and Google Business.`,
    ].join('\n'),
    responseSchema,
    validate: (raw: any) => {
      if (!raw || typeof raw !== 'object' || !raw.strategyTitle) {
        throw new Error('Invalid Campaign Strategy schema.');
      }
      return {
        strategyTitle: String(raw.strategyTitle).slice(0, 200),
        positioningStatement: String(raw.positioningStatement || '').slice(0, 400),
        messagingPillars: Array.isArray(raw.messagingPillars)
          ? raw.messagingPillars.map((s: any) => String(s).slice(0, 220)).slice(0, 6)
          : [],
        channelPlan: Array.isArray(raw.channelPlan)
          ? raw.channelPlan.slice(0, 5).map((c: any) => ({
              channel: String(c.channel || 'Instagram').slice(0, 60),
              format: String(c.format || 'Feed Post').slice(0, 80),
              postingWindow: String(c.postingWindow || '6:00 PM - 8:00 PM').slice(0, 80),
              rationale: String(c.rationale || '').slice(0, 240),
            }))
          : [],
        operationalGuardrails: Array.isArray(raw.operationalGuardrails)
          ? raw.operationalGuardrails.map((s: any) => String(s).slice(0, 220)).slice(0, 6)
          : [],
        kpiTargets: Array.isArray(raw.kpiTargets)
          ? raw.kpiTargets.map((s: any) => String(s).slice(0, 180)).slice(0, 5)
          : [],
      };
    },
  });

  const updated: DailyCampaignRecommendationRecord = {
    ...params.dailyCampaign,
    strategyPlan: aiRes.response,
    updatedAt: new Date().toISOString(),
  };

  await writeStudioDoc(
    params.restaurant.id,
    params.ownerUid,
    'dailyCampaignRecommendations',
    updated.id,
    updated,
    params.idToken
  );

  return updated;
}

export async function runStudioSocialCaptionAgent(params: {
  restaurant: Restaurant;
  ownerUid: string;
  idToken?: string;
  menuItem: MenuIntelligenceItemRecord;
  channel: 'Instagram' | 'Facebook' | 'WhatsApp' | 'Google Business' | string;
  objective: string;
  tone?: string;
  offerDetails?: string;
  preferredProvider?: 'auto' | AiProviderName;
  includeAlternatives?: boolean;
  painPoints: CustomerPainPointRecord[];
}): Promise<{
  headline: string;
  tamilCaption: string;
  englishCaption: string;
  hashtags: string[];
  cta: string;
  imagePrompt: string;
  alternatives: Array<{ headline: string; tamilCaption: string; englishCaption: string }>;
  requestedProvider: 'auto' | AiProviderName;
  provider: string;
  model: string;
  fallbackUsed: boolean;
}> {
  if (!params.menuItem.isAvailable) {
    const err: any = new Error(
      `Menu item "${params.menuItem.name}" is unavailable and cannot be promoted.`
    );
    err.status = 409;
    err.code = 'MENU_ITEM_UNAVAILABLE';
    throw err;
  }

  const offerDetails = String(params.offerDetails || '').trim().slice(0, 300);
  const includeAlternatives = Boolean(params.includeAlternatives);
  const requestedProvider: 'auto' | AiProviderName =
    params.preferredProvider === 'openrouter' ||
    params.preferredProvider === 'gemini' ||
    params.preferredProvider === 'openai'
      ? params.preferredProvider
      : 'auto';

  const blockedClaims = Array.from(
    new Set(
      params.painPoints
        .filter((p) => !p.resolved)
        .flatMap((p) => [
          ...(p.blockedClaims || []),
          ...defaultBlockedClaimsForCategory(p.category, p.title),
        ])
    )
  );

  const responseSchema: Record<string, unknown> = {
    type: Type.OBJECT,
    properties: {
      headline: { type: Type.STRING },
      tamilCaption: { type: Type.STRING },
      englishCaption: { type: Type.STRING },
      hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
      cta: { type: Type.STRING },
      ...(includeAlternatives
        ? {
            alternatives: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  headline: { type: Type.STRING },
                  tamilCaption: { type: Type.STRING },
                  englishCaption: { type: Type.STRING },
                },
                required: ['headline', 'tamilCaption', 'englishCaption'],
              },
            },
          }
        : {}),
    },
    required: ['headline', 'tamilCaption', 'englishCaption', 'hashtags', 'cta'],
  };

  const aiRes = await generateStructuredOutput<any>({
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    moduleId: 'content_studio',
    agentName: 'AI Caption Studio Agent',
    promptId: 'cs_daily_campaign_content_agent',
    promptVersion: 'v1.1.0',
    preferredProvider: requestedProvider,
    systemPrompt: [
      'You are the Paanagam Intelligence Caption Studio Punchy Caption Specialist for Tamil Nadu restaurants.',
      'Generate ONE primary caption package with a strong opening hook, short punchy emotionally engaging conversational Tamil (tamilCaption FIRST), clear CTA, local hashtags, and ONE English translation (englishCaption SECOND).',
      'Sell the dining experience, aroma, and craving rather than merely listing ingredients.',
      includeAlternatives
        ? 'The user explicitly requested alternative options: include up to 2 alternative hooks in "alternatives".'
        : 'Generate ONLY the single primary caption package. Do not generate multiple captions.',
      'Never invent discounts unless provided in Approved Offer Details, and never violate Blocked Claims.',
    ].join(' '),
    userPrompt: [
      `Restaurant: ${params.restaurant.name}`,
      `Channel: ${params.channel}`,
      `Tone: ${params.tone || params.restaurant.brandVoice || 'Warm & Appetising'}`,
      `Objective: ${params.objective}`,
      `Menu Item: ${params.menuItem.name} (Tamil: ${params.menuItem.tamilName || params.menuItem.name}, Price: ${params.menuItem.priceDisplay})`,
      `Approved Offer Details: ${offerDetails || 'NONE — zero discounts'}`,
      `Blocked Deceptive Claims: ${blockedClaims.join(', ') || 'None'}`,
    ].join('\n'),
    responseSchema,
    validate: (raw: any) => {
      if (!raw?.tamilCaption || !raw?.englishCaption) {
        throw new Error('Caption Studio response missing Tamil or English caption.');
      }
      const check = validateCampaignAgainstPainPoints({
        textFields: [
          String(raw.headline || ''),
          String(raw.tamilCaption),
          String(raw.englishCaption),
          String(raw.cta || ''),
        ],
        painPoints: params.painPoints,
        offerDetails,
      });
      if (!check.passed) {
        throw new Error(check.violations.join(' '));
      }
      const alternatives =
        includeAlternatives && Array.isArray(raw.alternatives)
          ? raw.alternatives.slice(0, 2).map((alt: any) => ({
              headline: String(alt?.headline || '').slice(0, 200),
              tamilCaption: String(alt?.tamilCaption || '').slice(0, 2200),
              englishCaption: String(alt?.englishCaption || '').slice(0, 2200),
            }))
          : [];
      return {
        headline: String(raw.headline || params.menuItem.name).slice(0, 200),
        tamilCaption: String(raw.tamilCaption).slice(0, 2200),
        englishCaption: String(raw.englishCaption).slice(0, 2200),
        hashtags: Array.isArray(raw.hashtags)
          ? raw.hashtags.map((h: any) => (String(h).startsWith('#') ? String(h) : `#${h}`)).slice(0, 15)
          : [],
        cta: String(raw.cta || '').slice(0, 240),
        alternatives,
      };
    },
  });

  const autoImagePrompt = buildPhotorealisticFoodImagePrompt({
    restaurantName: params.restaurant.name,
    brandIdentity: params.restaurant.brandVoice || 'Warm South Indian hospitality',
    campaignTopic: `${params.objective} — ${aiRes.response.headline}`,
    menuItemName: params.menuItem.name,
    menuItemTamilName: params.menuItem.tamilName,
    menuItemCategory: params.menuItem.category,
    marketingFormat: `${params.channel} social campaign visual`,
  });

  return {
    ...aiRes.response,
    imagePrompt: autoImagePrompt.prompt,
    requestedProvider,
    provider: aiRes.provider,
    model: aiRes.model,
    fallbackUsed: aiRes.fallbackStatus.fallbackTriggered,
  };
}

function mapAspectRatioForPoyo(
  ratio?: SunburstAspectRatio
): '1:1' | '4:3' | '16:9' | '3:4' | '9:16' {
  if (ratio === '4:3' || ratio === '3:2') return '4:3';
  if (ratio === '16:9') return '16:9';
  if (ratio === '3:4' || ratio === '2:3') return '3:4';
  if (ratio === '9:16') return '9:16';
  return '1:1';
}

export async function runStudioImageGeneration(params: {
  restaurant: Restaurant;
  ownerUid: string;
  idToken?: string;
  dailyCampaign: DailyCampaignRecommendationRecord | null;
  visualPreset:
    | 'Product-focused food visual'
    | 'Restaurant lifestyle visual'
    | 'Promotional poster concept'
    | 'Menu photography concept'
    | string;
  customPrompt?: string;
  aspectRatio?: SunburstAspectRatio;
  imageProvider?: 'openrouter' | 'poyo' | 'gemini';
  imageModel?: string;
  quality?: SunburstQuality;
  outputFormat?: SunburstOutputFormat;
  referenceImages?: string[];
  selectionMode?: PoyoSelectionMode;
  preferredModelFamily?: PoyoModelFamily | null;
  previousModelFamily?: PoyoModelFamily | null;
  switchModelOnRegenerate?: boolean;
  rng?: () => number;
  pollTimeoutMs?: number;
  pollIntervalMs?: number;
}): Promise<{
  asset: AssetItem;
  updatedCampaign: DailyCampaignRecommendationRecord | null;
  poyoTask?: {
    poyoTaskId: string;
    modelFamily: PoyoModelFamily;
    modelDisplayName: 'Nano Banana' | 'FLUX';
    modelId: string;
    selectionMode: PoyoSelectionMode;
    selectionReason: string;
    status: 'submitting' | 'not_started' | 'processing' | 'completed' | 'failed';
    outputUrl: string | null;
    generationTimeMs: number;
  };
}> {
  const cleanRefs = Array.isArray(params.referenceImages)
    ? params.referenceImages.map((s) => String(s || '').trim()).filter(Boolean)
    : [];
  // Reference editing automatically routes to OpenRouter Sunburst unless caller picked explicit non-PoYo engine; default stays PoYo when omitted for backward compatibility
  const targetProvider = params.imageProvider || (cleanRefs.length > 0 ? 'openrouter' : 'poyo');
  const requestedAspectRatio: SunburstAspectRatio = params.aspectRatio || '1:1';

  const structuredPrompt = buildPhotorealisticFoodImagePrompt({
    restaurantName: params.restaurant.name,
    brandIdentity: params.restaurant.brandVoice || 'Warm South Indian hospitality',
    campaignTopic:
      params.dailyCampaign?.marketingAngle ||
      params.dailyCampaign?.objective ||
      params.visualPreset ||
      'Signature Dish Spotlight',
    menuItemName: params.dailyCampaign?.selectedMenuItemName || 'Authentic South Indian Dish',
    menuItemTamilName: params.dailyCampaign?.selectedMenuItemTamilName,
    desiredMood: params.dailyCampaign?.visualStyle || 'Warm, inviting, freshly prepared',
    marketingFormat: `${params.visualPreset || 'Product-focused food visual'} (${requestedAspectRatio})`,
    baseImagePrompt: (params.customPrompt || params.dailyCampaign?.imagePrompt || '').trim(),
  });

  const fullPrompt = structuredPrompt.prompt;

  // Dedicated PoYo Image Intelligence Path (Nano Banana / FLUX) — Never substitute Gemini when PoYo is selected!
  if (targetProvider === 'poyo') {
    const poyoRes = await generatePoyoCampaignImage({
      restaurantId: params.restaurant.id,
      ownerUid: params.ownerUid,
      idToken: params.idToken,
      prompt: fullPrompt,
      negativePrompt: structuredPrompt.negativePrompt,
      aspectRatio: mapAspectRatioForPoyo(requestedAspectRatio),
      selectionMode: params.selectionMode || 'automatic',
      preferredModelFamily: params.preferredModelFamily ?? null,
      previousModelFamily:
        params.previousModelFamily ??
        params.dailyCampaign?.poyoImageMeta?.modelFamily ??
        null,
      switchModelOnRegenerate: params.switchModelOnRegenerate,
      campaignStyleHint: params.dailyCampaign?.visualStyle || params.visualPreset,
      rng: params.rng,
      pollTimeoutMs: params.pollTimeoutMs,
      pollIntervalMs: params.pollIntervalMs,
    });

    const isVerifiedComplete =
      poyoRes.status === 'completed' && Boolean(poyoRes.outputUrl && poyoRes.outputUrl.trim());
    const mediaUrl = isVerifiedComplete
      ? poyoRes.outputUrl!.startsWith('data:image/')
        ? saveGeneratedMedia(poyoRes.outputUrl!)
        : poyoRes.outputUrl!
      : '';

    const assetId = nextNumericId();
    const createdAt = new Date().toISOString();

    const assetDoc: AssetItem & { ownerUid: string } = {
      id: assetId,
      restaurantId: params.restaurant.id,
      ownerUid: params.ownerUid,
      campaignId: params.dailyCampaign?.campaignId ?? null,
      contentItemId: params.dailyCampaign?.contentItemId ?? null,
      type: 'image',
      promptUsed: fullPrompt.slice(0, 3900),
      provider: `poyo:${poyoRes.modelId}`.slice(0, 95),
      dataUrl: mediaUrl,
      // Never mark accepted/completed until PoYo confirms completion
      acceptanceStatus: isVerifiedComplete ? 'accepted' : 'pending',
      poyoTaskId: poyoRes.poyoTaskId,
      modelFamily: poyoRes.modelFamily,
      modelDisplayName: poyoRes.modelDisplayName,
      modelId: poyoRes.modelId,
      selectionMode: poyoRes.selectionMode,
      selectionReason: poyoRes.selectionReason,
      aspectRatio: mapAspectRatioForPoyo(requestedAspectRatio),
      generationStatus: isVerifiedComplete ? 'completed' : 'processing',
      generationTimeMs: poyoRes.generationTimeMs,
      errorMessage: null,
      createdAt,
    };

    await writeStudioDoc(params.restaurant.id, params.ownerUid, 'assets', assetId, assetDoc, params.idToken);
    if (params.idToken && params.idToken !== 'test-token') {
      await setDoc(
        `restaurants/${params.restaurant.id}/assets/${assetId}`,
        assetDoc,
        params.idToken
      ).catch(() => null);
      if (isVerifiedComplete && params.dailyCampaign?.contentItemId) {
        await patchDoc(
          `restaurants/${params.restaurant.id}/contentItems/${params.dailyCampaign.contentItemId}`,
          { selectedAssetId: assetId, updatedAt: createdAt },
          params.idToken
        ).catch(() => null);
      }
    }

    const poyoTaskMeta = {
      poyoTaskId: poyoRes.poyoTaskId,
      modelFamily: poyoRes.modelFamily,
      modelDisplayName: poyoRes.modelDisplayName,
      modelId: poyoRes.modelId,
      selectionMode: poyoRes.selectionMode,
      selectionReason: poyoRes.selectionReason,
      status: (isVerifiedComplete ? 'completed' : 'processing') as
        | 'submitting'
        | 'not_started'
        | 'processing'
        | 'completed'
        | 'failed',
      outputUrl: isVerifiedComplete ? mediaUrl : null,
      generationTimeMs: poyoRes.generationTimeMs,
    };

    let updatedCampaign: DailyCampaignRecommendationRecord | null = null;
    if (params.dailyCampaign) {
      updatedCampaign = {
        ...params.dailyCampaign,
        selectedImageAssetId: isVerifiedComplete ? assetId : params.dailyCampaign.selectedImageAssetId,
        poyoImageMeta: poyoTaskMeta,
        updatedAt: createdAt,
      };
      await writeStudioDoc(
        params.restaurant.id,
        params.ownerUid,
        'dailyCampaignRecommendations',
        updatedCampaign.id,
        updatedCampaign,
        params.idToken
      );
    }

    return {
      asset: assetDoc,
      updatedCampaign,
      poyoTask: poyoTaskMeta,
    };
  }

  // OpenRouter GPT Image 2.6 Sunburst OR Explicit Gemini Image Provider Path
  const startMs = Date.now();
  const isSunburstEdit = targetProvider === 'openrouter' && cleanRefs.length > 0;
  const mediaRes = isSunburstEdit
    ? await editMediaImage({
        restaurantId: params.restaurant.id,
        ownerUid: params.ownerUid,
        idToken: params.idToken,
        prompt: fullPrompt,
        referenceImages: cleanRefs,
        model: params.imageModel || OPENROUTER_SUNBURST_MODEL_ID,
        quality: params.quality || 'high',
        aspectRatio: requestedAspectRatio,
        outputFormat: params.outputFormat || 'png',
      })
    : await generateMediaImage({
        restaurantId: params.restaurant.id,
        ownerUid: params.ownerUid,
        idToken: params.idToken,
        prompt: fullPrompt,
        negativePrompt: structuredPrompt.negativePrompt,
        provider: targetProvider === 'gemini' ? 'gemini' : 'openrouter',
        model:
          targetProvider === 'openrouter'
            ? params.imageModel || OPENROUTER_SUNBURST_MODEL_ID
            : params.imageModel,
        quality: params.quality || 'high',
        aspectRatio: requestedAspectRatio,
        outputFormat: params.outputFormat || 'png',
        referenceImages: cleanRefs,
      });

  if (
    !mediaRes.dataUrl ||
    (!mediaRes.dataUrl.startsWith('data:image/') &&
      !mediaRes.dataUrl.startsWith('/api/media/') &&
      !mediaRes.dataUrl.startsWith('http://') &&
      !mediaRes.dataUrl.startsWith('https://'))
  ) {
    throw new AiProviderError({
      message: 'Image provider did not return a valid image payload.',
      code: 'INVALID_RESPONSE',
      provider: mediaRes.provider,
    });
  }

  const generationTimeMs = Date.now() - startMs;
  const mediaUrl = mediaRes.dataUrl.startsWith('data:image/')
    ? saveGeneratedMedia(mediaRes.dataUrl)
    : mediaRes.dataUrl;
  const assetId = nextNumericId();
  const createdAt = new Date().toISOString();
  const isSunburst = mediaRes.provider === 'openrouter' || mediaRes.model.includes('sunburst');

  const assetDoc: AssetItem & { ownerUid: string } = {
    id: assetId,
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    campaignId: params.dailyCampaign?.campaignId ?? null,
    contentItemId: params.dailyCampaign?.contentItemId ?? null,
    type: 'image',
    promptUsed: fullPrompt.slice(0, 3900),
    provider: `${mediaRes.provider}:${mediaRes.model}`.slice(0, 95),
    dataUrl: mediaUrl,
    acceptanceStatus: 'accepted',
    modelFamily: isSunburst ? 'gpt_image_2_6_sunburst' : null,
    modelDisplayName: isSunburst ? 'GPT Image 2.6 Sunburst' : `Google Gemini (${mediaRes.model})`,
    modelId: mediaRes.model,
    selectionMode: 'manual',
    selectionReason:
      cleanRefs.length > 0
        ? `Image edited with GPT Image 2.6 Sunburst using ${cleanRefs.length} reference image(s).`
        : isSunburst
          ? `Generated via OpenRouter GPT Image 2.6 Sunburst (${mediaRes.quality}, ${mediaRes.aspectRatio}, ${mediaRes.outputFormat}).`
          : `Generated via Gemini Image (${mediaRes.model}).`,
    aspectRatio: mediaRes.aspectRatio,
    quality: mediaRes.quality,
    outputFormat: mediaRes.outputFormat,
    referenceImageCount: mediaRes.referenceImageCount,
    estimatedCostUsd: mediaRes.estimatedCostUsd,
    generationTimeMs,
    generationStatus: 'completed',
    errorMessage: null,
    createdAt,
  };

  await writeStudioDoc(params.restaurant.id, params.ownerUid, 'assets', assetId, assetDoc, params.idToken);
  if (params.idToken && params.idToken !== 'test-token') {
    await setDoc(
      `restaurants/${params.restaurant.id}/assets/${assetId}`,
      assetDoc,
      params.idToken
    ).catch(() => null);
    if (params.dailyCampaign?.contentItemId) {
      await patchDoc(
        `restaurants/${params.restaurant.id}/contentItems/${params.dailyCampaign.contentItemId}`,
        { selectedAssetId: assetId, updatedAt: createdAt },
        params.idToken
      ).catch(() => null);
    }
  }

  let updatedCampaign: DailyCampaignRecommendationRecord | null = null;
  if (params.dailyCampaign) {
    updatedCampaign = {
      ...params.dailyCampaign,
      selectedImageAssetId: assetId,
      updatedAt: createdAt,
    };
    await writeStudioDoc(
      params.restaurant.id,
      params.ownerUid,
      'dailyCampaignRecommendations',
      updatedCampaign.id,
      updatedCampaign,
      params.idToken
    );
  }

  return { asset: assetDoc, updatedCampaign };
}

export async function refreshStudioPoyoAssetStatus(params: {
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
  assetId: number;
  dailyCampaignId?: number | null;
}): Promise<{
  asset: AssetItem;
  updatedCampaign: DailyCampaignRecommendationRecord | null;
}> {
  const existingAsset =
    (await readStudioDoc<AssetItem & { ownerUid?: string }>(
      params.restaurantId,
      params.ownerUid,
      'assets',
      params.assetId,
      params.idToken
    )) ||
    (params.idToken && params.idToken !== 'test-token'
      ? await getDoc<AssetItem & { ownerUid?: string }>(
          `restaurants/${params.restaurantId}/assets/${params.assetId}`,
          params.idToken
        ).catch(() => null)
      : null);

  if (!existingAsset) {
    const err: any = new Error('Generated image asset record not found.');
    err.status = 404;
    throw err;
  }

  if (!existingAsset.poyoTaskId) {
    return { asset: existingAsset, updatedCampaign: null };
  }

  const polled = await pollPoyoTaskById({
    taskId: existingAsset.poyoTaskId,
    submittedAt: existingAsset.createdAt,
  });

  const isCompleted = polled.status === 'completed' && Boolean(polled.outputUrl);
  const mediaUrl = isCompleted
    ? polled.outputUrl!.startsWith('data:image/')
      ? saveGeneratedMedia(polled.outputUrl!)
      : polled.outputUrl!
    : existingAsset.dataUrl || '';

  const updatedAsset: AssetItem & { ownerUid: string } = {
    ...existingAsset,
    ownerUid: existingAsset.ownerUid || params.ownerUid,
    dataUrl: mediaUrl,
    acceptanceStatus: isCompleted ? 'accepted' : polled.status === 'failed' ? 'rejected' : 'pending',
    generationStatus: isCompleted ? 'completed' : polled.status,
    generationTimeMs: polled.generationTimeMs ?? existingAsset.generationTimeMs ?? null,
    errorMessage: polled.errorMessage || null,
  };

  await writeStudioDoc(
    params.restaurantId,
    params.ownerUid,
    'assets',
    updatedAsset.id,
    updatedAsset,
    params.idToken
  );
  if (params.idToken && params.idToken !== 'test-token') {
    await setDoc(
      `restaurants/${params.restaurantId}/assets/${updatedAsset.id}`,
      updatedAsset,
      params.idToken
    ).catch(() => null);
  }

  let updatedCampaign: DailyCampaignRecommendationRecord | null = null;
  if (params.dailyCampaignId) {
    const existingCampaign = await readStudioDoc<DailyCampaignRecommendationRecord>(
      params.restaurantId,
      params.ownerUid,
      'dailyCampaignRecommendations',
      params.dailyCampaignId,
      params.idToken
    );
    if (existingCampaign) {
      updatedCampaign = {
        ...existingCampaign,
        selectedImageAssetId: isCompleted ? updatedAsset.id : existingCampaign.selectedImageAssetId,
        poyoImageMeta: existingCampaign.poyoImageMeta
          ? {
              ...existingCampaign.poyoImageMeta,
              status: isCompleted ? 'completed' : polled.status,
              outputUrl: isCompleted ? mediaUrl : null,
              generationTimeMs:
                polled.generationTimeMs ?? existingCampaign.poyoImageMeta.generationTimeMs,
            }
          : null,
        updatedAt: new Date().toISOString(),
      };
      await writeStudioDoc(
        params.restaurantId,
        params.ownerUid,
        'dailyCampaignRecommendations',
        updatedCampaign.id,
        updatedCampaign,
        params.idToken
      );
    }
  }

  return { asset: updatedAsset, updatedCampaign };
}

export async function runStudioVideoGeneration(params: {
  restaurant: Restaurant;
  ownerUid: string;
  idToken?: string;
  dailyCampaign: DailyCampaignRecommendationRecord | null;
  videoType:
    | 'Short-form Reels'
    | 'Product promotion'
    | 'Food preparation visuals'
    | 'Customer experience storytelling'
    | 'Promotional script'
    | string;
  voiceoverLanguage?: 'ta' | 'en' | 'bilingual';
  topic?: string;
}): Promise<{
  videoBrief: NonNullable<DailyCampaignRecommendationRecord['selectedVideoBrief']>;
  provider: string;
  model: string;
  fallbackUsed: boolean;
  updatedCampaign: DailyCampaignRecommendationRecord | null;
}> {
  const topic =
    (params.topic || params.dailyCampaign?.videoPrompt || params.dailyCampaign?.selectedMenuItemName || '').trim();
  if (!topic) {
    throw new AiProviderError({
      message: 'Video topic or active campaign item is required to generate a video script & storyboard.',
      code: 'INVALID_INPUT',
    });
  }

  const voiceoverLanguage = params.voiceoverLanguage || 'ta';
  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      script: { type: Type.STRING },
      voiceoverLanguage: { type: Type.STRING },
      scenes: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            sceneNumber: { type: Type.INTEGER },
            visual: { type: Type.STRING },
            overlayText: { type: Type.STRING },
            durationSec: { type: Type.INTEGER },
          },
          required: ['sceneNumber', 'visual', 'overlayText', 'durationSec'],
        },
      },
    },
    required: ['script', 'voiceoverLanguage', 'scenes'],
  };

  const aiRes = await generateStructuredOutput<any>({
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    moduleId: 'content_studio',
    agentName: 'Content Studio Video Generation Agent',
    promptId: 'content_video_brief',
    promptVersion: 'v1.1.0',
    systemPrompt: [
      'You are the Paanagam Intelligence Short-Form Restaurant Video Director.',
      'Create a 15-20 second production-ready vertical video script and 4-scene shot-by-shot storyboard.',
      'Write Tamil voiceover/overlays naturally when voiceoverLanguage is ta or bilingual. Never fabricate discounts.',
    ].join(' '),
    userPrompt: [
      `Restaurant: ${params.restaurant.name}`,
      `Video Format: ${params.videoType}`,
      `Voiceover Language: ${voiceoverLanguage} (Tamil first if bilingual)`,
      `Dish / Topic: ${topic}`,
      `Campaign Headline: ${params.dailyCampaign?.headline || topic}`,
    ].join('\n'),
    responseSchema,
    validate: (raw: any) => {
      if (!raw?.script || !Array.isArray(raw?.scenes) || raw.scenes.length === 0) {
        throw new Error('Video generation agent returned an incomplete storyboard.');
      }
      return {
        videoType: params.videoType,
        script: String(raw.script).slice(0, 2000),
        voiceoverLanguage,
        renderProviderStatus:
          'AI Voiceover Script & 4-Scene Production Storyboard Generated (Direct MP4 render provider not configured; ready for Reels/Shorts shoot)',
        scenes: raw.scenes.slice(0, 6).map((s: any, idx: number) => ({
          sceneNumber: Number(s.sceneNumber || idx + 1),
          visual: String(s.visual || '').slice(0, 300),
          overlayText: String(s.overlayText || '').slice(0, 140),
          durationSec: Math.max(2, Math.min(10, Number(s.durationSec || 4))),
        })),
      };
    },
  });

  let updatedCampaign: DailyCampaignRecommendationRecord | null = null;
  if (params.dailyCampaign) {
    const nowIso = new Date().toISOString();
    updatedCampaign = {
      ...params.dailyCampaign,
      selectedVideoBrief: aiRes.response,
      updatedAt: nowIso,
    };
    await writeStudioDoc(
      params.restaurant.id,
      params.ownerUid,
      'dailyCampaignRecommendations',
      updatedCampaign.id,
      updatedCampaign,
      params.idToken
    );
    if (params.idToken && params.idToken !== 'test-token' && updatedCampaign.contentItemId) {
      await patchDoc(
        `restaurants/${params.restaurant.id}/contentItems/${updatedCampaign.contentItemId}`,
        {
          videoBrief: {
            script: aiRes.response.script,
            voiceoverLanguage: aiRes.response.voiceoverLanguage,
            scenes: aiRes.response.scenes,
          },
          updatedAt: nowIso,
        },
        params.idToken
      ).catch(() => null);
    }
  }

  return {
    videoBrief: aiRes.response,
    provider: aiRes.provider,
    model: aiRes.model,
    fallbackUsed: aiRes.fallbackStatus.fallbackTriggered,
    updatedCampaign,
  };
}

// ============================================================================
// 8. END-TO-END CAMPAIGN LIFECYCLE & STRICT OWNER APPROVAL GATE
// ============================================================================

export async function updateDailyCampaignDraft(params: {
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
  existing: DailyCampaignRecommendationRecord;
  patch: {
    headline?: string;
    tamilCaption?: string;
    englishCaption?: string;
    hashtags?: string[];
    cta?: string;
    offerDetails?: string;
    imagePrompt?: string;
    videoPrompt?: string;
    selectedMenuItem?: MenuIntelligenceItemRecord;
    recommendedChannels?: string[];
  };
  painPoints: CustomerPainPointRecord[];
}): Promise<DailyCampaignRecommendationRecord> {
  if (params.patch.selectedMenuItem && !params.patch.selectedMenuItem.isAvailable) {
    const err: any = new Error(
      `Menu item "${params.patch.selectedMenuItem.name}" is unavailable and cannot be selected for promotion.`
    );
    err.status = 409;
    err.code = 'MENU_ITEM_UNAVAILABLE';
    throw err;
  }

  const nextHeadline =
    params.patch.headline !== undefined ? String(params.patch.headline).slice(0, 200) : params.existing.headline;
  const nextTamil =
    params.patch.tamilCaption !== undefined
      ? String(params.patch.tamilCaption).slice(0, 2200)
      : params.existing.tamilCaption;
  const nextEnglish =
    params.patch.englishCaption !== undefined
      ? String(params.patch.englishCaption).slice(0, 2200)
      : params.existing.englishCaption;
  const nextCta =
    params.patch.cta !== undefined ? String(params.patch.cta).slice(0, 240) : params.existing.cta;
  const nextOffer =
    params.patch.offerDetails !== undefined
      ? String(params.patch.offerDetails).slice(0, 300)
      : params.existing.offerDetails;

  const guard = validateCampaignAgainstPainPoints({
    textFields: [nextHeadline, nextTamil, nextEnglish, nextCta],
    painPoints: params.painPoints,
    offerDetails: nextOffer,
  });
  if (!guard.passed) {
    const err: any = new Error(guard.violations.join(' '));
    err.status = 422;
    throw err;
  }

  // Editing an approved/scheduled campaign MUST invalidate prior approval
  const nextVersion = params.existing.version + 1;
  const wasApprovedOrScheduled =
    params.existing.status === 'Approved' ||
    params.existing.status === 'Scheduled' ||
    params.existing.approvedVersion !== null;

  const nextStatus: ContentStudioCampaignStatus = wasApprovedOrScheduled
    ? 'Content Generated'
    : params.existing.status === 'Published'
      ? 'Published'
      : 'Content Generated';

  const nowIso = new Date().toISOString();
  const updated: DailyCampaignRecommendationRecord = {
    ...params.existing,
    headline: nextHeadline,
    tamilCaption: nextTamil,
    englishCaption: nextEnglish,
    hashtags: params.patch.hashtags ?? params.existing.hashtags,
    cta: nextCta,
    offerDetails: nextOffer,
    imagePrompt:
      params.patch.imagePrompt !== undefined
        ? String(params.patch.imagePrompt).slice(0, 1500)
        : params.existing.imagePrompt,
    videoPrompt:
      params.patch.videoPrompt !== undefined
        ? String(params.patch.videoPrompt).slice(0, 1500)
        : params.existing.videoPrompt,
    selectedMenuItemId: params.patch.selectedMenuItem?.menuItemId ?? params.existing.selectedMenuItemId,
    selectedMenuItemName: params.patch.selectedMenuItem?.name ?? params.existing.selectedMenuItemName,
    selectedMenuItemTamilName:
      params.patch.selectedMenuItem?.tamilName ?? params.existing.selectedMenuItemTamilName,
    selectedMenuItemPrice:
      params.patch.selectedMenuItem?.priceDisplay ?? params.existing.selectedMenuItemPrice,
    recommendedChannels: params.patch.recommendedChannels ?? params.existing.recommendedChannels,
    version: nextVersion,
    status: nextStatus,
    approvedVersion: wasApprovedOrScheduled ? null : params.existing.approvedVersion,
    approvedByEmail: wasApprovedOrScheduled ? null : params.existing.approvedByEmail,
    approvedAt: wasApprovedOrScheduled ? null : params.existing.approvedAt,
    scheduledAt: wasApprovedOrScheduled ? null : params.existing.scheduledAt,
    updatedAt: nowIso,
  };

  await writeStudioDoc(
    params.restaurantId,
    params.ownerUid,
    'dailyCampaignRecommendations',
    updated.id,
    updated,
    params.idToken
  );

  if (params.idToken && params.idToken !== 'test-token' && updated.contentItemId) {
    await patchDoc(
      `restaurants/${params.restaurantId}/contentItems/${updated.contentItemId}`,
      {
        title: updated.headline.slice(0, 230),
        caption: `${updated.tamilCaption}\n\n${updated.englishCaption}`.slice(0, 4900),
        hashtags: updated.hashtags,
        cta: updated.cta.slice(0, 490),
        imagePrompt: updated.imagePrompt.slice(0, 3900),
        version: nextVersion,
        approvalStatus: 'draft',
        approvedVersion: null,
        approvedByUid: null,
        approvedByEmail: null,
        approvedAt: null,
        updatedAt: nowIso,
      },
      params.idToken
    ).catch(() => null);
  }

  return updated;
}

export async function transitionStudioCampaignWorkflow(params: {
  restaurantId: number;
  ownerUid: string;
  actorUid: string;
  actorEmail: string;
  actorRole: 'owner' | 'manager' | 'operator' | string;
  idToken?: string;
  campaign: DailyCampaignRecommendationRecord;
  action: 'submit_approval' | 'approve' | 'reject' | 'schedule' | 'publish';
  rejectionReason?: string;
  scheduledAt?: string;
  publishChannel?: string;
  integrations?: Integration[];
  externalPublisher?: (args: {
    channel: string;
    campaign: DailyCampaignRecommendationRecord;
  }) => Promise<{ publishedPostUrl: string; providerPostId: string }>;
}): Promise<DailyCampaignRecommendationRecord> {
  const nowIso = new Date().toISOString();
  const c = params.campaign;

  if (params.action === 'submit_approval') {
    const next: DailyCampaignRecommendationRecord = {
      ...c,
      status: 'Awaiting Approval',
      rejectionReason: null,
      updatedAt: nowIso,
    };
    await writeStudioDoc(params.restaurantId, params.ownerUid, 'dailyCampaignRecommendations', c.id, next, params.idToken);
    if (params.idToken && params.idToken !== 'test-token' && c.contentItemId) {
      await patchDoc(
        `restaurants/${params.restaurantId}/contentItems/${c.contentItemId}`,
        { approvalStatus: 'pending_approval', updatedAt: nowIso },
        params.idToken
      ).catch(() => null);
    }
    return next;
  }

  if (params.action === 'approve' || params.action === 'reject') {
    if (params.actorRole !== 'owner' && params.actorRole !== 'manager') {
      const err: any = new Error('Explicit Owner or Manager role is required to approve or reject campaigns.');
      err.status = 403;
      throw err;
    }

    if (params.action === 'approve') {
      const next: DailyCampaignRecommendationRecord = {
        ...c,
        status: 'Approved',
        approvedVersion: c.version,
        approvedByEmail: params.actorEmail,
        approvedAt: nowIso,
        rejectionReason: null,
        updatedAt: nowIso,
      };
      await writeStudioDoc(params.restaurantId, params.ownerUid, 'dailyCampaignRecommendations', c.id, next, params.idToken);
      if (params.idToken && params.idToken !== 'test-token' && c.contentItemId) {
        await patchDoc(
          `restaurants/${params.restaurantId}/contentItems/${c.contentItemId}`,
          {
            approvalStatus: 'approved',
            approvedVersion: c.version,
            approvedByUid: params.actorUid,
            approvedByEmail: params.actorEmail,
            approvedAt: nowIso,
            rejectionReason: null,
            updatedAt: nowIso,
          },
          params.idToken
        ).catch(() => null);
        const evId = nextNumericId();
        await setDoc(
          `restaurants/${params.restaurantId}/approvalEvents/${evId}`,
          {
            id: evId,
            restaurantId: params.restaurantId,
            ownerUid: params.ownerUid,
            contentItemId: c.contentItemId,
            contentVersion: c.version,
            action: 'approved',
            actorUid: params.actorUid,
            actorEmail: params.actorEmail,
            details: `Approved Content Studio campaign v${c.version}: ${c.headline}`.slice(0, 900),
            createdAt: nowIso,
          },
          params.idToken
        ).catch(() => null);
      }
      return next;
    } else {
      const reason = String(params.rejectionReason || 'Revision requested by reviewer').slice(0, 500);
      const next: DailyCampaignRecommendationRecord = {
        ...c,
        status: 'Rejected',
        approvedVersion: null,
        approvedByEmail: null,
        approvedAt: null,
        rejectionReason: reason,
        scheduledAt: null,
        updatedAt: nowIso,
      };
      await writeStudioDoc(params.restaurantId, params.ownerUid, 'dailyCampaignRecommendations', c.id, next, params.idToken);
      if (params.idToken && params.idToken !== 'test-token' && c.contentItemId) {
        await patchDoc(
          `restaurants/${params.restaurantId}/contentItems/${c.contentItemId}`,
          {
            approvalStatus: 'rejected',
            rejectionReason: reason,
            updatedAt: nowIso,
          },
          params.idToken
        ).catch(() => null);
      }
      return next;
    }
  }

  // Both 'schedule' and 'publish' STRICTLY require explicit approval of the current version!
  const isCurrentVersionApproved =
    (c.status === 'Approved' || c.status === 'Scheduled') && c.approvedVersion === c.version;
  if (!isCurrentVersionApproved) {
    const err: any = new Error(
      `Publishing & scheduling blocked: Campaign version v${c.version} has not received explicit Owner/Manager approval (current status: ${c.status}).`
    );
    err.status = 403;
    err.code = 'APPROVAL_REQUIRED';
    throw err;
  }

  if (params.action === 'schedule') {
    if (!params.scheduledAt || Number.isNaN(new Date(params.scheduledAt).getTime())) {
      const err: any = new Error('A valid future ISO scheduledAt timestamp is required.');
      err.status = 400;
      throw err;
    }
    const next: DailyCampaignRecommendationRecord = {
      ...c,
      status: 'Scheduled',
      scheduledAt: new Date(params.scheduledAt).toISOString(),
      publishChannel: params.publishChannel || c.recommendedChannels[0] || 'Instagram',
      updatedAt: nowIso,
    };
    await writeStudioDoc(params.restaurantId, params.ownerUid, 'dailyCampaignRecommendations', c.id, next, params.idToken);
    return next;
  }

  // Action === 'publish' — NEVER fabricate fake social.localboost.app URLs!
  const targetChannel = params.publishChannel || c.publishChannel || c.recommendedChannels[0] || 'Instagram';
  const providerKey = targetChannel.toLowerCase().replace(/\s+/g, '_');

  if (params.externalPublisher) {
    try {
      const pubRes = await params.externalPublisher({ channel: targetChannel, campaign: c });
      const next: DailyCampaignRecommendationRecord = {
        ...c,
        status: 'Published',
        publishedAt: nowIso,
        publishChannel: targetChannel,
        publishedPostUrl: pubRes.publishedPostUrl,
        publishNote: `Published via verified ${targetChannel} adapter (ID: ${pubRes.providerPostId})`,
        updatedAt: nowIso,
      };
      await writeStudioDoc(params.restaurantId, params.ownerUid, 'dailyCampaignRecommendations', c.id, next, params.idToken);
      return next;
    } catch (pubErr: any) {
      const failed: DailyCampaignRecommendationRecord = {
        ...c,
        status: 'Failed',
        publishChannel: targetChannel,
        publishNote: String(pubErr?.message || 'External channel publish failed').slice(0, 400),
        updatedAt: nowIso,
      };
      await writeStudioDoc(params.restaurantId, params.ownerUid, 'dailyCampaignRecommendations', c.id, failed, params.idToken);
      throw pubErr;
    }
  }

  const matchingIntegration = (params.integrations || []).find(
    (i) => i.provider === providerKey && i.status === 'connected' && i.metadata?.hasVaultToken
  );

  if (!matchingIntegration) {
    const failed: DailyCampaignRecommendationRecord = {
      ...c,
      status: 'Failed',
      publishChannel: targetChannel,
      publishNote: `Direct ${targetChannel} publishing API token is not connected in Integrations Vault. Campaign remains approved for manual copy/export without fabricating live URLs.`,
      updatedAt: nowIso,
    };
    await writeStudioDoc(params.restaurantId, params.ownerUid, 'dailyCampaignRecommendations', c.id, failed, params.idToken);
    const err: any = new Error(failed.publishNote!);
    err.status = 422;
    err.code = 'CHANNEL_NOT_CONNECTED';
    throw err;
  }

  const err: any = new Error(
    `Live ${targetChannel} post dispatch requires an active Graph/GBP publishing scope token. Paanagam Intelligence refuses to fabricate simulated post URLs.`
  );
  err.status = 422;
  err.code = 'LIVE_PUBLISH_SCOPE_REQUIRED';
  throw err;
}

// ============================================================================
// 9. CAMPAIGN PERFORMANCE TRACKING & LEARNING LOOP (Honest Attribution)
// ============================================================================

export async function recordCampaignPerformanceMetrics(params: {
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
  dailyCampaign: DailyCampaignRecommendationRecord | null;
  channel: string;
  reach?: number | null;
  impressions?: number | null;
  engagement?: number | null;
  shares?: number | null;
  saves?: number | null;
  clicks?: number | null;
  profileVisits?: number | null;
  leads?: number | null;
  conversions?: number | null;
  verifiedAttribution?: boolean;
  attributionNote?: string;
}): Promise<CampaignPerformanceRecord> {
  const toNullableInt = (v: unknown): number | null => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
  };

  const reach = toNullableInt(params.reach);
  const impressions = toNullableInt(params.impressions);
  const engagement = toNullableInt(params.engagement);
  const shares = toNullableInt(params.shares);
  const saves = toNullableInt(params.saves);
  const clicks = toNullableInt(params.clicks);
  const profileVisits = toNullableInt(params.profileVisits);
  const leads = toNullableInt(params.leads);
  const verifiedAttribution = Boolean(params.verifiedAttribution);
  // Never attribute unverified conversions when verifiedAttribution is false
  const conversions = verifiedAttribution ? toNullableInt(params.conversions) : null;

  const metricsAvailable = [
    reach,
    impressions,
    engagement,
    shares,
    saves,
    clicks,
    profileVisits,
    leads,
    conversions,
  ].some((m) => m !== null);

  const id = nextNumericId();
  const record: CampaignPerformanceRecord = {
    id,
    restaurantId: params.restaurantId,
    dailyCampaignId: params.dailyCampaign?.id ?? null,
    campaignId: params.dailyCampaign?.campaignId ?? null,
    contentItemId: params.dailyCampaign?.contentItemId ?? null,
    menuItemId: params.dailyCampaign?.selectedMenuItemId ?? null,
    menuItemName: params.dailyCampaign?.selectedMenuItemName || 'General Brand Post',
    marketingAngle: params.dailyCampaign?.marketingAngle || 'General',
    channel: params.channel || 'Instagram',
    targetSegment: params.dailyCampaign?.targetSegment || 'Local Guests',
    metricsAvailable,
    reach,
    impressions,
    engagement,
    shares,
    saves,
    clicks,
    profileVisits,
    leads,
    conversions,
    verifiedAttribution,
    attributionNote: verifiedAttribution
      ? String(params.attributionNote || 'Verified via tracked redemption/UTM code').slice(0, 300)
      : 'Platform engagement metrics only — POS sales attribution not claimed without verified redemption tracking.',
    recordedAt: new Date().toISOString(),
  };

  await writeStudioDoc(
    params.restaurantId,
    params.ownerUid,
    'campaignPerformance',
    id,
    record,
    params.idToken
  );

  return record;
}

export function computeDeterministicItemPerformanceBoosts(
  records: CampaignPerformanceRecord[]
): Record<number, number> {
  const boosts: Record<number, number> = {};
  const valid = (records || []).filter((r) => r.metricsAvailable && r.menuItemId);
  if (valid.length === 0) return boosts;

  const scoresByItem = new Map<number, number[]>();
  for (const rec of valid) {
    const itemId = Number(rec.menuItemId);
    const engScore =
      Number(rec.engagement || 0) * 2 +
      Number(rec.saves || 0) * 4 +
      Number(rec.shares || 0) * 4 +
      Number(rec.clicks || 0) * 3 +
      Number(rec.leads || 0) * 6 +
      (rec.verifiedAttribution ? Number(rec.conversions || 0) * 10 : 0);
    const arr = scoresByItem.get(itemId) || [];
    arr.push(engScore);
    scoresByItem.set(itemId, arr);
  }

  const allMeans = Array.from(scoresByItem.values()).map(
    (arr) => arr.reduce((a, b) => a + b, 0) / arr.length
  );
  const globalMean =
    allMeans.length > 0 ? allMeans.reduce((a, b) => a + b, 0) / allMeans.length : 1;

  for (const [itemId, arr] of scoresByItem.entries()) {
    const itemMean = arr.reduce((a, b) => a + b, 0) / arr.length;
    if (globalMean > 0) {
      const ratio = itemMean / globalMean;
      boosts[itemId] = Math.max(-5, Math.min(25, Math.round((ratio - 1) * 15)));
    }
  }
  return boosts;
}

export async function runPerformanceOptimisationAgent(params: {
  restaurant: Restaurant;
  ownerUid: string;
  idToken?: string;
  performanceRecords: CampaignPerformanceRecord[];
  dailyCampaignHistory: DailyCampaignRecommendationRecord[];
}): Promise<CampaignLearningSummary> {
  const validPerf = (params.performanceRecords || []).filter((p) => p.metricsAvailable);
  if (validPerf.length === 0) {
    throw new AiProviderError({
      message:
        'Cannot run AI Performance Optimisation: 0 verified campaign performance records exist yet. Sync or record actual channel metrics first.',
      code: 'INVALID_INPUT',
    });
  }

  const itemPerformanceBoosts = computeDeterministicItemPerformanceBoosts(validPerf);
  const promptDef = getPromptDefinition('cs_performance_optimisation_agent');

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      learningSummary: { type: Type.STRING },
      bestPerformingMenuItems: { type: Type.ARRAY, items: { type: Type.STRING } },
      bestCampaignAngles: { type: Type.ARRAY, items: { type: Type.STRING } },
      bestCaptionStyles: { type: Type.ARRAY, items: { type: Type.STRING } },
      bestChannels: { type: Type.ARRAY, items: { type: Type.STRING } },
      responsiveSegments: { type: Type.ARRAY, items: { type: Type.STRING } },
      nextRecommendations: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
    required: [
      'learningSummary',
      'bestPerformingMenuItems',
      'bestCampaignAngles',
      'bestCaptionStyles',
      'bestChannels',
      'responsiveSegments',
      'nextRecommendations',
    ],
  };

  const aiRes = await generateStructuredOutput<any>({
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    moduleId: 'content_studio',
    agentName: promptDef?.agentName || 'Campaign Performance Optimisation Agent',
    promptId: 'cs_performance_optimisation_agent',
    promptVersion: promptDef?.version || 'v1.0.0',
    systemPrompt:
      promptDef?.systemInstructions ||
      'Analyse verified campaign performance metrics to guide future campaign selection.',
    userPrompt: [
      `Restaurant: ${params.restaurant.name}`,
      `Verified Campaign Performance Records: ${JSON.stringify(validPerf.slice(0, 40))}`,
      `Analyse actual channel performance to guide future daily campaign selection. Never claim unverified POS sales attribution when verifiedAttribution is false.`,
    ].join('\n'),
    responseSchema,
    validate: (raw: any) => {
      if (!raw || typeof raw !== 'object' || !raw.learningSummary) {
        throw new Error('Invalid Performance Optimisation AI schema.');
      }
      return {
        learningSummary: String(raw.learningSummary).slice(0, 700),
        bestPerformingMenuItems: Array.isArray(raw.bestPerformingMenuItems)
          ? raw.bestPerformingMenuItems.map((s: any) => String(s).slice(0, 140)).slice(0, 5)
          : [],
        bestCampaignAngles: Array.isArray(raw.bestCampaignAngles)
          ? raw.bestCampaignAngles.map((s: any) => String(s).slice(0, 180)).slice(0, 5)
          : [],
        bestCaptionStyles: Array.isArray(raw.bestCaptionStyles)
          ? raw.bestCaptionStyles.map((s: any) => String(s).slice(0, 180)).slice(0, 5)
          : [],
        bestChannels: Array.isArray(raw.bestChannels)
          ? raw.bestChannels.map((s: any) => String(s).slice(0, 80)).slice(0, 4)
          : [],
        responsiveSegments: Array.isArray(raw.responsiveSegments)
          ? raw.responsiveSegments.map((s: any) => String(s).slice(0, 140)).slice(0, 5)
          : [],
        nextRecommendations: Array.isArray(raw.nextRecommendations)
          ? raw.nextRecommendations.map((s: any) => String(s).slice(0, 220)).slice(0, 5)
          : [],
      };
    },
  });

  const summary: CampaignLearningSummary & { id: number } = {
    id: 1,
    analysedAt: new Date().toISOString(),
    ...aiRes.response,
    itemPerformanceBoosts,
  };

  await writeStudioDoc(
    params.restaurant.id,
    params.ownerUid,
    'campaignLearningSummary',
    1,
    summary,
    params.idToken
  );

  await recordStudioAiHistory({
    restaurantId: params.restaurant.id,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    agentName: 'Campaign Performance Optimisation Agent',
    provider: aiRes.provider,
    model: aiRes.model,
    fallbackUsed: aiRes.fallbackStatus.fallbackTriggered,
    summary: `Optimised future campaign selection weights across ${validPerf.length} performance record(s).`,
  });

  return summary;
}

// ============================================================================
// 10. COMPLETE WORKSPACE ASSEMBLER FOR CONTENT STUDIO
// ============================================================================

export async function assembleContentStudioWorkspace(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
}): Promise<ContentStudioWorkspaceResponse> {
  const { restaurantId, ownerUid, idToken } = params;
  const rParent = `restaurants/${restaurantId}`;
  const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: ownerUid }];

  const [
    restaurant,
    integrations,
    menuItems,
    reviews,
    reviewAnalyses,
    customerFeedbacks,
    customers,
    customerSegments,
    posSalesSummaries,
    posProductStats,
    posRecipesBom,
    posPurchaseLots,
    campaigns,
    contentItems,
    competitors,
    feedbackAnalyses,
    painPoints,
    painPointSummaryDoc,
    menuMetaDoc,
    menuOverridesRaw,
    dailyCampaignsRaw,
    performanceRaw,
    learningDoc,
    aiHistoryRaw,
    studioSettingsDoc,
  ] = await Promise.all([
    getDoc<Restaurant>(`restaurants/${restaurantId}`, idToken),
    queryCollection<Integration>(rParent, 'integrations', ownerFilter, idToken).catch(() => []),
    queryCollection<MenuItem>(rParent, 'menuItems', ownerFilter, idToken).catch(() => []),
    queryCollection<ReviewItem>(rParent, 'reviews', ownerFilter, idToken).catch(() => []),
    queryCollection<any>(rParent, 'reviewAnalyses', ownerFilter, idToken).catch(() => []),
    queryCollection<CustomerFeedbackRecord>(rParent, 'customerFeedbacks', ownerFilter, idToken).catch(() => []),
    queryCollection<any>(rParent, 'customers', ownerFilter, idToken).catch(() => []),
    queryCollection<any>(rParent, 'customerSegments', ownerFilter, idToken).catch(() => []),
    queryCollection<PosSalesSummary>(rParent, 'posSalesSummaries', ownerFilter, idToken).catch(() => []),
    queryCollection<PosProductStat>(rParent, 'posProductStats', ownerFilter, idToken).catch(() => []),
    queryCollection<any>(rParent, 'posRecipesBom', ownerFilter, idToken).catch(() => []),
    queryCollection<any>(rParent, 'posPurchaseLots', ownerFilter, idToken).catch(() => []),
    queryCollection<CampaignItem>(rParent, 'campaigns', ownerFilter, idToken).catch(() => []),
    queryCollection<ContentItem>(rParent, 'contentItems', ownerFilter, idToken).catch(() => []),
    queryCollection<CompetitorItem>(rParent, 'competitors', ownerFilter, idToken).catch(() => []),
    readStudioCollection<CustomerFeedbackAnalysisRecord>(restaurantId, ownerUid, 'customerFeedbackAnalyses', idToken),
    readStudioCollection<CustomerPainPointRecord>(restaurantId, ownerUid, 'customerPainPoints', idToken),
    readStudioDoc<PainPointIntelligenceSummary>(restaurantId, ownerUid, 'painPointSummary', 1, idToken),
    readStudioDoc<any>(restaurantId, ownerUid, 'menuIntelligenceMeta', 1, idToken),
    readStudioCollection<{ id: number; menuItemId: number; isAvailable?: boolean; isSeasonal?: boolean }>(
      restaurantId,
      ownerUid,
      'menuAvailabilityOverrides',
      idToken
    ),
    readStudioCollection<DailyCampaignRecommendationRecord>(
      restaurantId,
      ownerUid,
      'dailyCampaignRecommendations',
      idToken
    ),
    readStudioCollection<CampaignPerformanceRecord>(restaurantId, ownerUid, 'campaignPerformance', idToken),
    readStudioDoc<CampaignLearningSummary>(restaurantId, ownerUid, 'campaignLearningSummary', 1, idToken),
    readStudioCollection<any>(restaurantId, ownerUid, 'aiAnalysisHistory', idToken),
    readStudioDoc<{ cooldownDays?: number }>(restaurantId, ownerUid, 'contentStudioSettings', 1, idToken),
  ]);

  if (!restaurant) {
    const err: any = new Error('Restaurant workspace not found.');
    err.status = 404;
    throw err;
  }

  const cooldownDays = Math.max(1, Math.min(60, Number(studioSettingsDoc?.cooldownDays || 7)));

  const menuOverrides = new Map<number, { isAvailable?: boolean; isSeasonal?: boolean }>();
  for (const ov of menuOverridesRaw) {
    menuOverrides.set(Number(ov.menuItemId || ov.id), {
      isAvailable: ov.isAvailable,
      isSeasonal: ov.isSeasonal,
    });
  }

  const aiAnglesMap = new Map<number, { recommendedAngle: string; bestChannel: string }>();
  if (Array.isArray(menuMetaDoc?.itemAngles)) {
    for (const ang of menuMetaDoc.itemAngles) {
      aiAnglesMap.set(Number(ang.menuItemId), {
        recommendedAngle: ang.recommendedAngle,
        bestChannel: ang.bestChannel,
      });
    }
  }

  const sortedDailyHistory = [...dailyCampaignsRaw].sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
  const sortedFeedbackAnalyses = [...feedbackAnalyses].sort((a, b) =>
    String(b.analysedAt || '').localeCompare(String(a.analysedAt || ''))
  );
  const latestFeedbackAnalysis = sortedFeedbackAnalyses[0] || null;
  const sortedPainPoints = [...painPoints].sort((a, b) => b.occurrenceCount - a.occurrenceCount);
  const sortedPerf = [...performanceRaw].sort((a, b) =>
    String(b.recordedAt || '').localeCompare(String(a.recordedAt || ''))
  );

  const menuIntel = computeMenuIntelligence({
    restaurantId,
    menuItems,
    posProductStats,
    posRecipesBom,
    posPurchaseLots,
    reviews,
    customerFeedbacks,
    dailyCampaignHistory: sortedDailyHistory,
    campaigns,
    cooldownDays,
    menuOverrides,
    aiAnglesMap,
  });

  const marketingIntelligence = buildMarketingIntelligenceSnapshot({
    restaurant,
    integrations,
    menuItems,
    reviews,
    reviewAnalyses,
    customerFeedbacks,
    customers,
    customerSegments,
    posSalesSummaries,
    posProductStats,
    posRecipesBom,
    posPurchaseLots,
    campaigns,
    contentItems,
    competitors,
    performanceRecords: sortedPerf,
    painPoints: sortedPainPoints,
    feedbackAnalysis: latestFeedbackAnalysis,
    menuOverrides,
  });

  const todayDate = new Date().toISOString().slice(0, 10);
  const todaysCampaign =
    sortedDailyHistory.find((c) => c.campaignDate === todayDate && c.status !== 'Rejected') ||
    sortedDailyHistory[0] ||
    null;

  return {
    restaurantId,
    cooldownDays,
    marketingIntelligence,
    latestFeedbackAnalysis,
    painPointIntelligence: {
      painPoints: sortedPainPoints,
      topExpectations: painPointSummaryDoc?.topExpectations || [],
      topPreferences: painPointSummaryDoc?.topPreferences || [],
      topPurchaseMotivations: painPointSummaryDoc?.topPurchaseMotivations || [],
      frequentlyRequestedItems: painPointSummaryDoc?.frequentlyRequestedItems || [],
      dissatisfiedProducts: painPointSummaryDoc?.dissatisfiedProducts || [],
      priceSensitivitySummary: painPointSummaryDoc?.priceSensitivitySummary || null,
      serviceConcernsSummary: painPointSummaryDoc?.serviceConcernsSummary || null,
      lastAnalysedAt: painPointSummaryDoc?.lastAnalysedAt || sortedPainPoints[0]?.analysedAt || null,
    },
    menuIntelligence: {
      items: menuIntel.items,
      bucketCounts: menuIntel.bucketCounts,
      portfolioSummary: menuMetaDoc?.portfolioSummary || null,
      comboOpportunities: Array.isArray(menuMetaDoc?.comboOpportunities)
        ? menuMetaDoc.comboOpportunities
        : [],
    },
    todaysCampaign,
    dailyCampaignHistory: sortedDailyHistory,
    performanceRecords: sortedPerf,
    learningSummary: learningDoc || null,
    aiAnalysisHistory: [...aiHistoryRaw]
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, 30),
    videoRenderCapability: {
      scriptAndStoryboardAvailable: true,
      directVideoFileRenderAvailable: false,
      disclosure:
        'AI Short-Form Video Script, Tamil/English Voiceover & 4-Scene Production Storyboard are live via Gemini/OpenAI. Direct MP4 video rendering is not connected.',
    },
    poyoImageIntelligence: getPoyoProviderStatus(),
  };
}
