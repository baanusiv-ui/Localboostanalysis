import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { executeAIRouterJson, shouldUseAIRouterForText } from './airouter-provider.ts';
import type {
  CommunicationPreferenceRecord,
  CustomerRecord,
  LoyaltyAccountRecord,
  LoyaltyRewardRecord,
  LoyaltyTransactionRecord,
} from '../lib/api.ts';
import { routeEcosystemEvent, type RoutingEventEnvelope } from './data-routing-engine.ts';

export interface PosOrderHistorySummary {
  customerId?: number;
  customerPhone?: string;
  orderId: string;
  orderDate: string; // ISO
  totalInr: number;
  items: Array<{ sku?: string; name: string; quantity: number; lineTotalInr: number }>;
}

export interface CustomerPurchaseInsight {
  customerId: number;
  fullName: string;
  tier: LoyaltyAccountRecord['tier'];
  pointsBalance: number;
  lifetimePoints: number;
  visitCount: number;
  visitStreakWeeks: number;
  daysSinceLastVisit: number | null;
  isInactive: boolean;
  isVipQualified: boolean;
  favouriteProducts: Array<{ name: string; orderCount: number; totalQty: number }>;
  preferredDayPart: 'early_morning' | 'midday' | 'evening' | 'mixed';
  totalSpendInr: number;
  whatsappOptIn: boolean;
  doNotContact: boolean;
}

export interface PersonalizedRewardRecommendation {
  recommendationId: string;
  customerId: number;
  customerName: string;
  rewardCategory:
    | 'favourite_item_perk'
    | 'visit_streak_milestone'
    | 'purchase_challenge'
    | 'surprise_vip_reward'
    | 'smart_winback';
  titleEn: string;
  titleTa: string;
  descriptionEn: string;
  descriptionTa: string;
  discountValueInr: number;
  pointsRequired: number;
  validUntilIso: string;
  eligible: boolean;
  consentCleared: boolean;
  withinBudgetCap: boolean;
  ineligibilityReasons: string[];
  recommendedBy: 'gemini_plus_rules' | 'deterministic_rules';
}

export interface LoyaltyUpgradeAnalytics {
  preservedAccountsCount: number;
  preservedTotalPointsBalance: number;
  preservedTransactionsCount: number;
  activeVipCount: number;
  inactiveWinBackCandidatesCount: number;
  totalRewardsIssued: number;
  totalRewardsRedeemed: number;
  redemptionConversionRatePct: number;
  insights: CustomerPurchaseInsight[];
  recommendations: PersonalizedRewardRecommendation[];
}

export interface DeterministicRewardPolicy {
  maxRewardBudgetPerOfferInr: number;
  inactivityThresholdDays: number;
  vipLifetimePointsThreshold: number;
  vipLifetimeSpendThresholdInr: number;
  defaultValidityDays: number;
}

export const DEFAULT_REWARD_POLICY: DeterministicRewardPolicy = {
  maxRewardBudgetPerOfferInr: 150,
  inactivityThresholdDays: 21,
  vipLifetimePointsThreshold: 500,
  vipLifetimeSpendThresholdInr: 3000,
  defaultValidityDays: 14,
};

function computeDayPart(isoDates: string[]): CustomerPurchaseInsight['preferredDayPart'] {
  if (isoDates.length === 0) return 'mixed';
  let morning = 0;
  let midday = 0;
  let evening = 0;
  for (const iso of isoDates) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) continue;
    const hr = d.getHours();
    if (hr >= 5 && hr < 11) morning += 1;
    else if (hr >= 11 && hr < 16) midday += 1;
    else evening += 1;
  }
  const max = Math.max(morning, midday, evening);
  if (max === 0) return 'mixed';
  if (morning === max && morning > midday && morning > evening) return 'early_morning';
  if (midday === max && midday > morning && midday > evening) return 'midday';
  if (evening === max && evening > morning && evening > midday) return 'evening';
  return 'mixed';
}

function computeWeeklyStreak(isoDates: string[]): number {
  const weeks = new Set<string>();
  for (const iso of isoDates) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) continue;
    const weekNum = Math.floor(d.getTime() / (7 * 24 * 60 * 60 * 1000));
    weeks.add(String(weekNum));
  }
  return Math.min(weeks.size, 52);
}

/**
 * Analyzes existing preserved loyalty accounts/transactions alongside on-demand POS purchase
 * history without modifying any existing loyalty balances or ledger entries.
 */
export async function buildPersonalizedLoyaltyUpgrade(params: {
  customers: CustomerRecord[];
  loyaltyAccounts: LoyaltyAccountRecord[];
  loyaltyTransactions: LoyaltyTransactionRecord[];
  loyaltyRewards: LoyaltyRewardRecord[];
  preferences: CommunicationPreferenceRecord[];
  posOrdersOnDemand: PosOrderHistorySummary[];
  policy?: Partial<DeterministicRewardPolicy>;
  useGeminiCopy?: boolean;
}): Promise<LoyaltyUpgradeAnalytics> {
  const policy: DeterministicRewardPolicy = { ...DEFAULT_REWARD_POLICY, ...(params.policy || {}) };
  const nowMs = Date.now();

  const acctByCust = new Map<number, LoyaltyAccountRecord>();
  for (const a of params.loyaltyAccounts) acctByCust.set(Number(a.customerId), a);

  const prefByCust = new Map<number, CommunicationPreferenceRecord>();
  for (const p of params.preferences) prefByCust.set(Number(p.customerId), p);

  const insights: CustomerPurchaseInsight[] = [];
  const recommendations: PersonalizedRewardRecommendation[] = [];

  for (const customer of params.customers) {
    const cid = Number(customer.id);
    const acct = acctByCust.get(cid);
    const pref = prefByCust.get(cid);
    const normPhone = String(customer.normalizedPhone || customer.phone || '').replace(/\D/g, '');

    const matchingOrders = params.posOrdersOnDemand.filter(
      (o) =>
        (o.customerId !== undefined && Number(o.customerId) === cid) ||
        (normPhone && o.customerPhone && o.customerPhone.replace(/\D/g, '') === normPhone)
    );

    const itemCounts = new Map<string, { name: string; orderCount: number; totalQty: number }>();
    let totalSpendInr = 0;
    const orderDates: string[] = [];

    for (const order of matchingOrders) {
      totalSpendInr += Number(order.totalInr || 0);
      if (order.orderDate) orderDates.push(order.orderDate);
      for (const item of order.items || []) {
        const key = item.name.trim().toLowerCase();
        const prev = itemCounts.get(key) || { name: item.name.trim(), orderCount: 0, totalQty: 0 };
        prev.orderCount += 1;
        prev.totalQty += Number(item.quantity || 1);
        itemCounts.set(key, prev);
      }
    }

    const sortedDates = [...orderDates].sort((a, b) => b.localeCompare(a));
    const lastOrderMs = sortedDates[0] ? Date.parse(sortedDates[0]) : customer.lastVisitAt ? Date.parse(customer.lastVisitAt) : NaN;
    const daysSinceLastVisit = Number.isNaN(lastOrderMs)
      ? null
      : Math.max(0, Math.floor((nowMs - lastOrderMs) / (24 * 60 * 60 * 1000)));

    const pointsBalance = Number(acct?.pointsBalance ?? 0);
    const lifetimePoints = Number(acct?.lifetimeEarned ?? 0);
    const isInactive = daysSinceLastVisit !== null && daysSinceLastVisit >= policy.inactivityThresholdDays;
    const isVipQualified =
      acct?.tier === 'vip' ||
      acct?.tier === 'gold' ||
      lifetimePoints >= policy.vipLifetimePointsThreshold ||
      totalSpendInr >= policy.vipLifetimeSpendThresholdInr;

    const favouriteProducts = Array.from(itemCounts.values())
      .sort((a, b) => b.totalQty - a.totalQty)
      .slice(0, 3);

    const whatsappOptIn = Boolean(pref?.whatsappOptIn);
    const doNotContact = Boolean(pref?.doNotContact);

    const insight: CustomerPurchaseInsight = {
      customerId: cid,
      fullName: customer.fullName,
      tier: acct?.tier || 'bronze',
      pointsBalance,
      lifetimePoints,
      visitCount: Math.max(matchingOrders.length, Number(customer.visitsCount || 0)),
      visitStreakWeeks: computeWeeklyStreak(orderDates),
      daysSinceLastVisit,
      isInactive,
      isVipQualified,
      favouriteProducts,
      preferredDayPart: computeDayPart(orderDates),
      totalSpendInr: Number(totalSpendInr.toFixed(2)),
      whatsappOptIn,
      doNotContact,
    };
    insights.push(insight);

    // Deterministic reward selection
    const topFav = favouriteProducts[0]?.name || 'Filter Coffee';
    const validUntilIso = new Date(nowMs + policy.defaultValidityDays * 24 * 60 * 60 * 1000).toISOString();
    let rewardCategory: PersonalizedRewardRecommendation['rewardCategory'] = 'purchase_challenge';
    let discountValueInr = 25;
    let pointsRequired = 0;
    let titleEn = `Complete 3 visits for ₹25 off ${topFav}`;
    let titleTa = `3 வருகைகளுக்கு ${topFav} ₹25 தள்ளுபடி`;
    let descriptionEn = `Personalized visit challenge tailored for ${customer.fullName}.`;
    let descriptionTa = `${customer.fullName} அவர்களுக்கான தனிப்பயன் வருகை சலுகை.`;

    if (isInactive) {
      rewardCategory = 'smart_winback';
      discountValueInr = 40;
      titleEn = `We miss you! ₹40 off your favourite ${topFav}`;
      titleTa = `மீண்டும் வருக! உங்களுக்குப் பிடித்த ${topFav} ₹40 தள்ளுபடி`;
      descriptionEn = `Welcome-back perk triggered after ${daysSinceLastVisit} days away from Paanagam Café.`;
      descriptionTa = `${daysSinceLastVisit} நாட்களுக்குப் பிறகு பானகம் கஃபேவுக்கு திரும்பும் சிறப்பு சலுகை.`;
    } else if (isVipQualified) {
      rewardCategory = 'surprise_vip_reward';
      discountValueInr = 75;
      titleEn = `VIP Surprise: Complimentary ${topFav} & Snack Pairing (₹75 value)`;
      titleTa = `VIP சிறப்பு பரிசு: ${topFav} மற்றும் சிற்றுண்டி (₹75 மதிப்பு)`;
      descriptionEn = `Exclusive VIP appreciation reward for loyal Paanagam Café patron.`;
      descriptionTa = `பானகம் சிறப்பு வாடிக்கையாளருக்கான பாராட்டு பரிசு.`;
    } else if (insight.visitStreakWeeks >= 3) {
      rewardCategory = 'visit_streak_milestone';
      discountValueInr = 50;
      titleEn = `${insight.visitStreakWeeks}-Week Streak Reward: ₹50 Off`;
      titleTa = `${insight.visitStreakWeeks}-வார தொடர் வருகை பரிசு: ₹50 தள்ளுபடி`;
      descriptionEn = `Rewarding your consistent weekly visits to Paanagam Café.`;
      descriptionTa = `உங்கள் தொடர்ச்சியான வாராந்திர வருகைக்கான பரிசு.`;
    } else if (favouriteProducts.length > 0) {
      rewardCategory = 'favourite_item_perk';
      discountValueInr = 30;
      pointsRequired = Math.min(pointsBalance, 50);
      titleEn = `Favourite Perk: ₹30 off ${topFav}`;
      titleTa = `பிடித்த பானம் சலுகை: ${topFav} ₹30 தள்ளுபடி`;
      descriptionEn = `Unlocked based on your favourite Paanagam Café order.`;
      descriptionTa = `உங்கள் விருப்பமான பானகம் ஆர்டருக்கான சிறப்பு சலுகை.`;
    }

    const ineligibilityReasons: string[] = [];
    const consentCleared = whatsappOptIn && !doNotContact;
    if (!consentCleared) ineligibilityReasons.push('Customer WhatsApp/marketing opt-in consent is not active.');
    const withinBudgetCap = discountValueInr <= policy.maxRewardBudgetPerOfferInr;
    if (!withinBudgetCap) ineligibilityReasons.push(`Exceeds max budget cap of ₹${policy.maxRewardBudgetPerOfferInr}.`);
    if (pointsRequired > pointsBalance) ineligibilityReasons.push('Insufficient loyalty points balance.');

    recommendations.push({
      recommendationId: `rec_${cid}_${rewardCategory}`,
      customerId: cid,
      customerName: customer.fullName,
      rewardCategory,
      titleEn,
      titleTa,
      descriptionEn,
      descriptionTa,
      discountValueInr,
      pointsRequired,
      validUntilIso,
      eligible: ineligibilityReasons.length === 0,
      consentCleared,
      withinBudgetCap,
      ineligibilityReasons,
      recommendedBy: 'deterministic_rules',
    });
  }

  // Optional AI bilingual copy enrichment (strictly cannot alter discountValueInr, eligibility, or consent)
  const useAIRouter = shouldUseAIRouterForText();
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (params.useGeminiCopy && (useAIRouter || apiKey) && recommendations.length > 0) {
    try {
      const sample = recommendations.slice(0, 5).map((r) => ({
        recommendationId: r.recommendationId,
        rewardCategory: r.rewardCategory,
        discountValueInr: r.discountValueInr,
        titleEn: r.titleEn,
      }));
      const prompt = `Polish the warm South Indian café bilingual copy (keep exact INR amounts unchanged) for these Paanagam Café loyalty perks. Return JSON array [{ "recommendationId", "titleEn", "titleTa", "descriptionEn", "descriptionTa" }]: ${JSON.stringify(sample)}`;
      let polished: any;
      if (useAIRouter) {
        const routerRes = await executeAIRouterJson<any>({
          systemPrompt:
            'You are a bilingual Tamil and English hospitality copy editor. Return a JSON array of objects with keys: recommendationId, titleEn, titleTa, descriptionEn, descriptionTa.',
          userPrompt: prompt,
          temperature: 0.3,
          maxTokens: 900,
        });
        polished = Array.isArray(routerRes.parsed)
          ? routerRes.parsed
          : Array.isArray(routerRes.parsed?.items)
            ? routerRes.parsed.items
            : [];
      } else {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        const res = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: { responseMimeType: 'application/json' },
        });
        polished = JSON.parse(String(res.text || '[]'));
      }
      if (Array.isArray(polished)) {
        for (const p of polished) {
          const target = recommendations.find((r) => r.recommendationId === p.recommendationId);
          if (target && p.titleEn && p.titleTa) {
            target.titleEn = String(p.titleEn).slice(0, 140);
            target.titleTa = String(p.titleTa).slice(0, 160);
            if (p.descriptionEn) target.descriptionEn = String(p.descriptionEn).slice(0, 240);
            if (p.descriptionTa) target.descriptionTa = String(p.descriptionTa).slice(0, 240);
            target.recommendedBy = 'gemini_plus_rules';
          }
        }
      }
    } catch {
      // Keep deterministic bilingual copy intact
    }
  }

  const redeemedTxCount = params.loyaltyTransactions.filter((t) => t.txType === 'redeem').length;
  const totalRewardsIssued = params.loyaltyRewards.length;
  const conversionPct =
    totalRewardsIssued > 0 ? Number(((redeemedTxCount / Math.max(totalRewardsIssued, redeemedTxCount)) * 100).toFixed(1)) : 0;

  return {
    preservedAccountsCount: params.loyaltyAccounts.length,
    preservedTotalPointsBalance: params.loyaltyAccounts.reduce((s, a) => s + Number(a.pointsBalance || 0), 0),
    preservedTransactionsCount: params.loyaltyTransactions.length,
    activeVipCount: insights.filter((i) => i.isVipQualified).length,
    inactiveWinBackCandidatesCount: insights.filter((i) => i.isInactive).length,
    totalRewardsIssued,
    totalRewardsRedeemed: redeemedTxCount,
    redemptionConversionRatePct: conversionPct,
    insights,
    recommendations,
  };
}

/**
 * Automatically syncs an eligible loyalty reward to POS and Website via the stateless routing engine.
 */
export async function syncEligibleRewardAcrossEcosystem(params: {
  rewardCode: string;
  customerId: number;
  recommendation: PersonalizedRewardRecommendation;
}): Promise<{ posSynced: boolean; websiteSynced: boolean; blockedReason: string | null }> {
  if (!params.recommendation.eligible || !params.recommendation.consentCleared || !params.recommendation.withinBudgetCap) {
    return {
      posSynced: false,
      websiteSynced: false,
      blockedReason:
        params.recommendation.ineligibilityReasons.join('; ') || 'Reward failed deterministic eligibility rules.',
    };
  }

  const nowIso = new Date().toISOString();
  const basePayload = {
    rewardCode: params.rewardCode,
    customerId: params.customerId,
    category: params.recommendation.rewardCategory,
    titleEn: params.recommendation.titleEn,
    titleTa: params.recommendation.titleTa,
    discountValueInr: params.recommendation.discountValueInr,
    pointsRequired: params.recommendation.pointsRequired,
    validUntilIso: params.recommendation.validUntilIso,
    singleUse: true,
  };

  const posEnvelope: RoutingEventEnvelope = {
    eventId: `evt_rwd_pos_${crypto.randomBytes(5).toString('hex')}`,
    eventType: 'reward.issued',
    originApp: 'intelligence',
    destinationApp: 'pos',
    timestamp: nowIso,
    schemaVersion: '2.0',
    idempotencyKey: `reward-pos:${params.rewardCode}`,
    payload: basePayload,
  };

  const webEnvelope: RoutingEventEnvelope = {
    eventId: `evt_rwd_web_${crypto.randomBytes(5).toString('hex')}`,
    eventType: 'reward.issued',
    originApp: 'intelligence',
    destinationApp: 'website',
    timestamp: nowIso,
    schemaVersion: '2.0',
    idempotencyKey: `reward-web:${params.rewardCode}`,
    payload: basePayload,
  };

  const [posRes, webRes] = await Promise.all([
    routeEcosystemEvent({ rawEnvelope: posEnvelope, authenticatedOrigin: 'intelligence' }),
    routeEcosystemEvent({ rawEnvelope: webEnvelope, authenticatedOrigin: 'intelligence' }),
  ]);

  return {
    posSynced: posRes.ok,
    websiteSynced: webRes.ok,
    blockedReason: null,
  };
}
