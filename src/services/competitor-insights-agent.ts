import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI, Type } from '@google/genai';
import { scrubPiiForGemini } from './data-intelligence-connectors.ts';
import { redactSensitiveText } from './ai-provider.ts';
import { executeAIRouterJson, shouldUseAIRouterForText } from './airouter-provider.ts';

export interface CompetitorVerifiedFields {
  priceTier?: string;
  primaryCuisine?: string;
  deliveryEnabled?: boolean;
  dineInEnabled?: boolean;
  website?: string;
  googleMapsUrl?: string;
  openingHoursSummary?: string;
  profileCompletenessNotes?: string;
  // Reviews intelligence inputs
  topPraisedThemes?: string[];
  commonComplaints?: string[];
  recentReviewHighlights?: string[];
  ownerResponseBehavior?: string;
  // Offerings intelligence inputs
  popularOfferings?: string[];
  signatureSpecials?: string[];
  // Social presence inputs
  instagramHandle?: string;
  instagramFollowers?: number | null;
  facebookPage?: string;
  facebookFollowers?: number | null;
  postingFrequency?: string;
  topContentFormats?: string[];
  socialEngagementNotes?: string;
}

export interface CompetitorRecordInput {
  id: number;
  restaurantId: number;
  name: string;
  location: string;
  category: string;
  rating: string;
  reviewCount: number | null;
  sentimentSummary: string;
  verifiedFields?: Record<string, any> | CompetitorVerifiedFields | null;
  aiInferredNotes?: string;
  lastSnapshotAt?: string;
}

export interface RestaurantBaselineInput {
  restaurant: Record<string, any>;
  googleProfile?: Record<string, any> | null;
  menuItems?: Array<Record<string, any>>;
  reviews?: Array<Record<string, any>>;
  integrations?: Array<Record<string, any>>;
  keywords?: Array<Record<string, any>>;
}

export interface CompetitorBenchmarkEntry {
  id: number;
  name: string;
  location: string;
  category: string;
  ratingNumeric: number | null;
  ratingDisplay: string;
  reviewCount: number | null;
  priceTier: string | null;
  instagramHandle: string | null;
  instagramFollowers: number | null;
  facebookPage: string | null;
  facebookFollowers: number | null;
  totalSocialFollowers: number | null;
  postingFrequency: string | null;
  popularOfferingsCount: number;
  popularOfferings: string[];
  praisedThemes: string[];
  commonComplaints: string[];
  signalCoverage: {
    hasProfile: boolean;
    hasReviews: boolean;
    hasSocial: boolean;
    hasOfferings: boolean;
    scorePct: number;
  };
  missingSignals: string[];
  lastSnapshotAt: string | null;
}

export interface OfferingComparisonEntry {
  offering: string;
  competitorCount: number;
  competitors: string[];
  userMenuMatch: 'exact_or_strong' | 'partial' | 'not_on_menu';
  matchedMenuItems: string[];
}

export interface CompetitorVisibilitySeriesMeta {
  key: 'user' | 'comp0' | 'comp1' | 'comp2';
  id: number | null;
  name: string;
  isUserRestaurant: boolean;
  isCoffeeShopMatch: boolean;
  category: string;
  location: string;
  ratingNumeric: number | null;
  reviewCount: number | null;
  avgVisibilityScore: number;
  latestVisibilityScore: number;
  trendDeltaPct: number | null;
  dataSource: 'google_performance_api' | 'verified_profile_index' | 'tracked_competitor_index';
  observed30dViewsTotal: number | null;
}

export interface LocalVisibilityTrendPoint {
  date: string;
  label: string;
  userScore: number;
  userObservedViews: number | null;
  userSearchViews: number | null;
  userMapsViews: number | null;
  comp0Score: number | null;
  comp1Score: number | null;
  comp2Score: number | null;
}

export interface LocalVisibilityTrend30d {
  windowDays: 30;
  startDate: string;
  endDate: string;
  hasObservedGbpSeries: boolean;
  coffeeShopMatchCount: number;
  methodologyNote: string;
  series: CompetitorVisibilitySeriesMeta[];
  points: LocalVisibilityTrendPoint[];
}

export interface CompetitorBenchmarkSnapshot {
  generatedAt: string;
  restaurant: {
    id: number;
    name: string;
    serviceArea: string;
    cuisineCategories: string[];
    ratingNumeric: number | null;
    reviewCount: number | null;
    menuItemsCount: number;
    signatureItems: string[];
    googleBusinessConnected: boolean;
    instagramConnected: boolean;
    facebookConnected: boolean;
    instagramHandle: string | null;
    trackedKeywords: string[];
    ownReviewAvgRating: number | null;
    ownReviewCount: number;
    ownPositiveReviewPct: number | null;
    ownNegativeThemes: string[];
  };
  summary: {
    trackedCompetitorsCount: number;
    competitorsWithRatingCount: number;
    competitorsWithReviewsCount: number;
    competitorsWithSocialCount: number;
    competitorsWithOfferingsCount: number;
    avgCompetitorRating: number | null;
    maxCompetitorRating: number | null;
    ratingGapVsAvg: number | null;
    avgCompetitorReviews: number | null;
    maxCompetitorReviews: number | null;
    reviewVolumeGapVsAvg: number | null;
    avgCompetitorSocialFollowers: number | null;
    overallSignalCoveragePct: number;
    unmatchedPopularOfferingsCount: number;
  };
  competitors: CompetitorBenchmarkEntry[];
  offeringComparison: OfferingComparisonEntry[];
  chartData: Array<{
    name: string;
    isUserRestaurant: boolean;
    rating: number | null;
    reviewCount: number | null;
    socialFollowers: number | null;
  }>;
  visibilityTrend30d: LocalVisibilityTrend30d;
  missingDataSummary: string[];
}

export interface CompetitorStrategyItem {
  competitor_name: string;
  channel: 'profile' | 'reviews' | 'social' | 'offerings';
  strategy_title: string;
  summary: string;
  why_it_works: string;
  evidence: string;
}

export interface CompetitorPopularOfferingItem {
  offering_name: string;
  competitors_featuring: string[];
  demand_signal: string;
  user_menu_status: 'already_offered' | 'opportunity_gap' | 'upgrade_candidate';
  recommendation_note: string;
}

export interface CompetitorMarketGapItem {
  gap_title: string;
  category: 'menu' | 'service' | 'local_seo' | 'social_content' | 'pricing' | 'experience';
  opportunity_summary: string;
  customer_evidence: string;
  estimated_effort: 'low' | 'medium' | 'high';
  strategic_upside: string;
}

export interface CompetitorActionRecommendation {
  id: string;
  priority: 'high' | 'medium' | 'low';
  category: string;
  title: string;
  action: string;
  evidence: string;
  expected_impact: string;
  target_channel:
    | 'google_business'
    | 'menu'
    | 'social_media'
    | 'reviews'
    | 'operations'
    | 'campaigns';
  confidence: 'high' | 'medium' | 'low';
}

export interface CompetitorInsightsReport {
  analysis_date: string;
  focus_area: CompetitorAnalysisFocus;
  competitors_analyzed_count: number;
  competitor_names: string[];
  data_coverage: {
    profiles_analyzed: number;
    reviews_analyzed: number;
    social_profiles_analyzed: number;
    offerings_analyzed: number;
    missing_data_notes: string[];
  };
  executive_summary: string;
  competitive_positioning: {
    overall_standing: string;
    rating_position: string;
    review_volume_position: string;
    social_presence_position: string;
    key_differentiators: string[];
  };
  successful_strategies: CompetitorStrategyItem[];
  popular_offerings: CompetitorPopularOfferingItem[];
  market_gaps: CompetitorMarketGapItem[];
  actionable_recommendations: CompetitorActionRecommendation[];
}

export type CompetitorAnalysisFocus =
  | 'comprehensive'
  | 'strategies'
  | 'popular_offerings'
  | 'market_gaps'
  | 'social_and_reviews';

export interface CompetitorInsightsExecutionMeta {
  requestId: string;
  model: string;
  fallbackUsed: boolean;
  fallbackReason: string | null;
  attemptCount: number;
  cached: boolean;
  durationMs: number;
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  estimatedCostUsd: number;
}

export interface CompetitorInsightsEnvelope {
  id: string;
  restaurantId: number;
  focusArea: CompetitorAnalysisFocus;
  selectedCompetitorIds: number[];
  createdAt: string;
  dataFingerprint: string;
  report: CompetitorInsightsReport;
  execution: CompetitorInsightsExecutionMeta;
}

export interface QueuedCompetitorRecommendation {
  recId: string;
  restaurantId: number;
  reportId: string;
  title: string;
  category: string;
  targetChannel: string;
  approvalId: number;
  draftContentItemId: number | null;
  queuedAt: string;
  autonomousExecutionBlocked: true;
}

interface PersistedCompetitorInsightsStore {
  reports: CompetitorInsightsEnvelope[];
  queuedRecommendations: Record<string, QueuedCompetitorRecommendation>;
}

const DEFAULT_PRIMARY_MODEL = 'gemini-4-hydrogen';
const DEFAULT_FALLBACK_MODEL = 'gemini-3.1-flash-lite';
const DEPRECATED_MODEL_RE = /^gemini-(1\.0|1\.5|2\.0|2\.5-pro-exp)/i;
const DEFAULT_CACHE_TTL_MS = 15 * 60 * 1000;
const STORE_PATH = path.resolve(process.cwd(), 'data', 'competitor-insights.json');

export interface CompetitorAgentModelConfig {
  primaryModel: string;
  fallbackModel: string;
  apiKeyConfigured: boolean;
  cacheTtlMs: number;
  maxRetries: number;
}

export function getCompetitorAgentModelConfig(): CompetitorAgentModelConfig {
  const rawPrimary = (
    process.env.GEMINI_COMPETITOR_AGENT_MODEL ||
    process.env.GEMINI_DATA_ANALYST_MODEL ||
    process.env.GEMINI_MODEL ||
    DEFAULT_PRIMARY_MODEL
  ).trim();
  const rawFallback = (
    process.env.GEMINI_COMPETITOR_AGENT_FALLBACK_MODEL ||
    process.env.GEMINI_DATA_ANALYST_FALLBACK_MODEL ||
    DEFAULT_FALLBACK_MODEL
  ).trim();

  const primaryModel = DEPRECATED_MODEL_RE.test(rawPrimary)
    ? DEFAULT_PRIMARY_MODEL
    : rawPrimary || DEFAULT_PRIMARY_MODEL;
  const fallbackModel = DEPRECATED_MODEL_RE.test(rawFallback)
    ? DEFAULT_FALLBACK_MODEL
    : rawFallback || DEFAULT_FALLBACK_MODEL;

  const cacheMinutes = Number(process.env.GEMINI_DATA_ANALYST_CACHE_MINUTES || 15);
  const maxRetries = Math.min(4, Math.max(1, Number(process.env.GEMINI_DATA_ANALYST_MAX_RETRIES || 2)));

  return {
    primaryModel,
    fallbackModel,
    apiKeyConfigured:
      shouldUseAIRouterForText() ||
      Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 10),
    cacheTtlMs: Number.isFinite(cacheMinutes) && cacheMinutes > 0 ? cacheMinutes * 60 * 1000 : DEFAULT_CACHE_TTL_MS,
    maxRetries,
  };
}

function sanitizeStringList(raw: unknown, maxItems = 12, maxLen = 120): string[] {
  if (Array.isArray(raw)) {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
      const cleaned = String(item ?? '').trim().slice(0, maxLen);
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(cleaned);
      if (out.length >= maxItems) break;
    }
    return out;
  }
  if (typeof raw === 'string' && raw.trim()) {
    return sanitizeStringList(
      raw
        .split(/[\n,;]+/)
        .map((part) => part.trim())
        .filter(Boolean),
      maxItems,
      maxLen
    );
  }
  return [];
}

function parseOptionalCount(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(String(raw).replace(/,/g, '').trim());
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n);
}

function sanitizeOptionalUrl(raw: unknown): string | undefined {
  const s = String(raw ?? '').trim().slice(0, 300);
  if (!s) return undefined;
  if (/^https?:\/\//i.test(s)) return s;
  return undefined;
}

export function normalizeCompetitorVerifiedFields(raw: unknown): CompetitorVerifiedFields {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const obj = raw as Record<string, any>;
  const out: CompetitorVerifiedFields = {};

  if (typeof obj.priceTier === 'string' && obj.priceTier.trim()) {
    out.priceTier = obj.priceTier.trim().slice(0, 40);
  }
  if (typeof obj.primaryCuisine === 'string' && obj.primaryCuisine.trim()) {
    out.primaryCuisine = obj.primaryCuisine.trim().slice(0, 120);
  }
  if (typeof obj.deliveryEnabled === 'boolean') {
    out.deliveryEnabled = obj.deliveryEnabled;
  }
  if (typeof obj.dineInEnabled === 'boolean') {
    out.dineInEnabled = obj.dineInEnabled;
  }
  const website = sanitizeOptionalUrl(obj.website);
  if (website) out.website = website;
  const googleMapsUrl = sanitizeOptionalUrl(obj.googleMapsUrl);
  if (googleMapsUrl) out.googleMapsUrl = googleMapsUrl;

  if (typeof obj.openingHoursSummary === 'string' && obj.openingHoursSummary.trim()) {
    out.openingHoursSummary = obj.openingHoursSummary.trim().slice(0, 200);
  }
  if (typeof obj.profileCompletenessNotes === 'string' && obj.profileCompletenessNotes.trim()) {
    out.profileCompletenessNotes = obj.profileCompletenessNotes.trim().slice(0, 400);
  }

  const topPraisedThemes = sanitizeStringList(obj.topPraisedThemes, 10, 120);
  if (topPraisedThemes.length > 0) out.topPraisedThemes = topPraisedThemes;

  const commonComplaints = sanitizeStringList(obj.commonComplaints, 10, 120);
  if (commonComplaints.length > 0) out.commonComplaints = commonComplaints;

  const recentReviewHighlights = sanitizeStringList(obj.recentReviewHighlights, 8, 220);
  if (recentReviewHighlights.length > 0) out.recentReviewHighlights = recentReviewHighlights;

  if (typeof obj.ownerResponseBehavior === 'string' && obj.ownerResponseBehavior.trim()) {
    out.ownerResponseBehavior = obj.ownerResponseBehavior.trim().slice(0, 160);
  }

  const popularOfferings = sanitizeStringList(obj.popularOfferings, 15, 100);
  if (popularOfferings.length > 0) out.popularOfferings = popularOfferings;

  const signatureSpecials = sanitizeStringList(obj.signatureSpecials, 10, 100);
  if (signatureSpecials.length > 0) out.signatureSpecials = signatureSpecials;

  if (typeof obj.instagramHandle === 'string' && obj.instagramHandle.trim()) {
    const handle = obj.instagramHandle.trim().replace(/^@+/, '').slice(0, 80);
    if (handle) out.instagramHandle = `@${handle}`;
  }
  const igFollowers = parseOptionalCount(obj.instagramFollowers);
  if (igFollowers !== null) out.instagramFollowers = igFollowers;

  if (typeof obj.facebookPage === 'string' && obj.facebookPage.trim()) {
    out.facebookPage = obj.facebookPage.trim().slice(0, 140);
  }
  const fbFollowers = parseOptionalCount(obj.facebookFollowers);
  if (fbFollowers !== null) out.facebookFollowers = fbFollowers;

  if (typeof obj.postingFrequency === 'string' && obj.postingFrequency.trim()) {
    out.postingFrequency = obj.postingFrequency.trim().slice(0, 120);
  }

  const topContentFormats = sanitizeStringList(obj.topContentFormats, 8, 80);
  if (topContentFormats.length > 0) out.topContentFormats = topContentFormats;

  if (typeof obj.socialEngagementNotes === 'string' && obj.socialEngagementNotes.trim()) {
    out.socialEngagementNotes = obj.socialEngagementNotes.trim().slice(0, 400);
  }

  return out;
}

export function parseNumericRating(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0 && raw <= 5) {
    return Number(raw.toFixed(2));
  }
  const str = String(raw).trim();
  if (!str || /unavailable|n\/a|none/i.test(str)) return null;
  const match = str.match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const val = Number(match[1]);
  if (!Number.isFinite(val) || val <= 0 || val > 5) return null;
  return Number(val.toFixed(2));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function normalizeTokenSet(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
}

function matchOfferingAgainstMenu(
  offering: string,
  menuNames: string[]
): { status: 'exact_or_strong' | 'partial' | 'not_on_menu'; matches: string[] } {
  const lower = offering.trim().toLowerCase();
  const offeringTokens = normalizeTokenSet(lower);
  const exactMatches: string[] = [];
  const partialMatches: string[] = [];

  for (const menuName of menuNames) {
    const mLower = menuName.trim().toLowerCase();
    if (!mLower) continue;
    if (mLower === lower || mLower.includes(lower) || lower.includes(mLower)) {
      exactMatches.push(menuName);
      continue;
    }
    const mTokens = normalizeTokenSet(mLower);
    const overlap = offeringTokens.filter((t) => mTokens.includes(t));
    if (overlap.length >= 2 || (offeringTokens.length === 1 && overlap.length === 1)) {
      partialMatches.push(menuName);
    }
  }

  if (exactMatches.length > 0) {
    return { status: 'exact_or_strong', matches: exactMatches.slice(0, 3) };
  }
  if (partialMatches.length > 0) {
    return { status: 'partial', matches: partialMatches.slice(0, 3) };
  }
  return { status: 'not_on_menu', matches: [] };
}

const COFFEE_SHOP_SIGNAL_RE =
  /\b(coffee|cafe|café|espresso|roast|roaster|tea|chai|bakery|bakes|filter|karupatti|beverage|paanagam|tiffin)\b/i;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function deterministicSeedFromString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash >>> 0);
}

function formatShortUtcDateLabel(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
}

function isCoffeeShopCompetitor(
  comp: CompetitorBenchmarkEntry,
  rawComp?: CompetitorRecordInput
): boolean {
  const vf = rawComp ? normalizeCompetitorVerifiedFields(rawComp.verifiedFields) : {};
  const haystack = [
    comp.name,
    comp.category,
    vf.primaryCuisine || '',
    ...comp.popularOfferings,
    ...(vf.signatureSpecials || []),
  ]
    .filter(Boolean)
    .join(' ');
  return COFFEE_SHOP_SIGNAL_RE.test(haystack);
}

function computeCompetitorBaseVisibilityScore(
  comp: CompetitorBenchmarkEntry,
  rawComp: CompetitorRecordInput | undefined,
  maxMarketReviews: number
): number {
  const vf = rawComp ? normalizeCompetitorVerifiedFields(rawComp.verifiedFields) : {};
  const ratingScore =
    comp.ratingNumeric !== null
      ? clamp(((comp.ratingNumeric - 2.5) / 2.5) * 30, 4, 30)
      : 12;
  const reviewScore =
    comp.reviewCount !== null && comp.reviewCount > 0
      ? clamp(
          (Math.log10(comp.reviewCount + 1) / Math.log10(Math.max(50, maxMarketReviews) + 1)) * 35,
          4,
          35
        )
      : 6;
  const profileScore =
    (vf.website ? 4 : 0) +
    (vf.googleMapsUrl ? 4 : 0) +
    (vf.openingHoursSummary ? 4 : 0) +
    (comp.priceTier ? 3 : 0);
  const socialScore =
    (comp.totalSocialFollowers !== null && comp.totalSocialFollowers > 0
      ? clamp((Math.log10(comp.totalSocialFollowers + 1) / Math.log10(25000)) * 14, 2, 14)
      : 2) +
    (comp.postingFrequency ? 4 : 0) +
    (comp.popularOfferingsCount > 0 ? 2 : 0);

  return round1(clamp(ratingScore + reviewScore + profileScore + socialScore, 12, 96));
}

function computeTrendDeltaPct(scores: number[]): number | null {
  if (scores.length < 14) return null;
  const prior7 = scores.slice(-14, -7);
  const recent7 = scores.slice(-7);
  const priorAvg = prior7.reduce((a, b) => a + b, 0) / prior7.length;
  const recentAvg = recent7.reduce((a, b) => a + b, 0) / recent7.length;
  if (priorAvg <= 0) return null;
  return round1(((recentAvg - priorAvg) / priorAvg) * 100);
}

function buildLocalVisibilityTrend30d(params: {
  restaurantName: string;
  serviceArea: string;
  userRatingNumeric: number | null;
  userReviewCount: number | null;
  menuItemsCount: number;
  googleBusinessConnected: boolean;
  instagramConnected: boolean;
  facebookConnected: boolean;
  trackedKeywordsCount: number;
  ownPositiveReviewPct: number | null;
  googleProfile: Record<string, any>;
  benchmarkCompetitors: CompetitorBenchmarkEntry[];
  rawCompetitors: CompetitorRecordInput[];
}): LocalVisibilityTrend30d {
  const {
    restaurantName,
    serviceArea,
    userRatingNumeric,
    userReviewCount,
    menuItemsCount,
    googleBusinessConnected,
    instagramConnected,
    facebookConnected,
    trackedKeywordsCount,
    ownPositiveReviewPct,
    googleProfile,
    benchmarkCompetitors,
    rawCompetitors,
  } = params;

  const rawById = new Map<number, CompetitorRecordInput>();
  for (const rc of rawCompetitors) {
    rawById.set(Number(rc.id), rc);
  }

  const allReviewCounts = [
    userReviewCount ?? 0,
    ...benchmarkCompetitors.map((c) => c.reviewCount ?? 0),
  ];
  const maxMarketReviews = Math.max(250, ...allReviewCounts);

  // User restaurant base visibility score (0-100)
  const userRatingScore =
    userRatingNumeric !== null
      ? clamp(((userRatingNumeric - 2.5) / 2.5) * 30, 5, 30)
      : 14;
  const userReviewScore =
    userReviewCount !== null && userReviewCount > 0
      ? clamp(
          (Math.log10(userReviewCount + 1) / Math.log10(maxMarketReviews + 1)) * 35,
          5,
          35
        )
      : 8;
  const gbpCompleteness = Number(googleProfile?.completenessScore);
  const userProfileScore =
    (googleBusinessConnected ? 8 : 3) +
    (Number.isFinite(gbpCompleteness) && gbpCompleteness > 0
      ? clamp((gbpCompleteness / 100) * 5, 1, 5)
      : 2) +
    (trackedKeywordsCount >= 3 ? 2 : trackedKeywordsCount > 0 ? 1 : 0);
  const userSocialScore =
    (instagramConnected ? 6 : 1) +
    (facebookConnected ? 4 : 1) +
    (menuItemsCount >= 5 ? 5 : menuItemsCount > 0 ? 3 : 1) +
    (ownPositiveReviewPct !== null ? clamp((ownPositiveReviewPct / 100) * 5, 1, 5) : 3);
  const userBaseScore = round1(
    clamp(userRatingScore + userReviewScore + userProfileScore + userSocialScore, 14, 96)
  );

  // Rank tracked competitors and pick the top 3 nearby coffee shops
  const rankedCandidates = benchmarkCompetitors
    .map((comp) => {
      const raw = rawById.get(comp.id);
      const isCoffee = isCoffeeShopCompetitor(comp, raw);
      const baseScore = computeCompetitorBaseVisibilityScore(comp, raw, maxMarketReviews);
      return { comp, raw, isCoffee, baseScore };
    })
    .sort((a, b) => {
      if (a.isCoffee !== b.isCoffee) return a.isCoffee ? -1 : 1;
      if (b.baseScore !== a.baseScore) return b.baseScore - a.baseScore;
      const revDiff = (b.comp.reviewCount ?? 0) - (a.comp.reviewCount ?? 0);
      if (revDiff !== 0) return revDiff;
      const ratDiff = (b.comp.ratingNumeric ?? 0) - (a.comp.ratingNumeric ?? 0);
      if (ratDiff !== 0) return ratDiff;
      return a.comp.id - b.comp.id;
    });

  const topThree = rankedCandidates.slice(0, 3);
  const coffeeShopMatchCount = topThree.filter((c) => c.isCoffee).length;

  // Build 30 consecutive UTC date slots
  const perfMetrics = googleProfile?.performanceMetrics || {};
  const rawGbpTrend: Array<Record<string, any>> = Array.isArray(perfMetrics?.dailyViewsTrend)
    ? perfMetrics.dailyViewsTrend
    : [];

  const gbpDayMap = new Map<string, { searchViews: number; mapsViews: number }>();
  for (const item of rawGbpTrend) {
    const dt = String(item?.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) continue;
    const sv = Math.max(0, Number(item?.searchViews ?? 0) || 0);
    const mv = Math.max(0, Number(item?.mapsViews ?? 0) || 0);
    gbpDayMap.set(dt, { searchViews: sv, mapsViews: mv });
  }

  const positiveObservedDays = Array.from(gbpDayMap.values())
    .map((d) => d.searchViews + d.mapsViews)
    .filter((v) => v > 0);
  const hasObservedGbpSeries =
    positiveObservedDays.length >= 3 &&
    (perfMetrics?.dataSource === 'google_performance_api' ||
      typeof perfMetrics?.searchViewsTotal === 'number' ||
      typeof perfMetrics?.mapsViewsTotal === 'number' ||
      gbpDayMap.size >= 7);

  const avgObservedViews =
    positiveObservedDays.length > 0
      ? positiveObservedDays.reduce((a, b) => a + b, 0) / positiveObservedDays.length
      : 0;
  const maxObservedViews =
    positiveObservedDays.length > 0 ? Math.max(...positiveObservedDays) : 0;

  // Determine 30-day window ending today (or aligned to synced GBP end date if within last 10 days)
  const nowUtc = new Date();
  let endUtc = new Date(Date.UTC(nowUtc.getUTCFullYear(), nowUtc.getUTCMonth(), nowUtc.getUTCDate()));
  if (hasObservedGbpSeries && gbpDayMap.size > 0) {
    const sortedGbpDates = Array.from(gbpDayMap.keys()).sort();
    const latestGbpStr = sortedGbpDates[sortedGbpDates.length - 1];
    const latestGbpDt = new Date(`${latestGbpStr}T00:00:00.000Z`);
    const ageDays = Math.abs(endUtc.getTime() - latestGbpDt.getTime()) / (24 * 60 * 60 * 1000);
    if (Number.isFinite(ageDays) && ageDays <= 10) {
      endUtc = latestGbpDt;
    }
  }

  const dates: string[] = [];
  for (let offset = 29; offset >= 0; offset -= 1) {
    const d = new Date(endUtc.getTime() - offset * 24 * 60 * 60 * 1000);
    dates.push(d.toISOString().slice(0, 10));
  }

  const userSeed = deterministicSeedFromString(`${restaurantName}:${serviceArea}`);
  const compSeeds = topThree.map((item) =>
    deterministicSeedFromString(`${item.comp.id}:${item.comp.name}:${item.comp.location}`)
  );

  const userScores: number[] = [];
  const compScoresByIdx: [number[], number[], number[]] = [[], [], []];
  let observed30dViewsTotal = 0;
  let hasAnyObservedPoint = false;

  const points: LocalVisibilityTrendPoint[] = dates.map((dateStr, idx) => {
    const dayDate = new Date(`${dateStr}T00:00:00.000Z`);
    const dow = dayDate.getUTCDay(); // 0=Sun, 6=Sat
    const weekendCafeLift = dow === 0 || dow === 6 ? 3.4 : dow === 5 ? 1.6 : dow === 1 ? -1.4 : 0;

    // User series point
    const gbpEntry = gbpDayMap.get(dateStr);
    let userScore: number;
    let userObservedViews: number | null = null;
    let userSearchViews: number | null = null;
    let userMapsViews: number | null = null;

    if (hasObservedGbpSeries && gbpEntry) {
      userSearchViews = gbpEntry.searchViews;
      userMapsViews = gbpEntry.mapsViews;
      userObservedViews = gbpEntry.searchViews + gbpEntry.mapsViews;
      observed30dViewsTotal += userObservedViews;
      hasAnyObservedPoint = true;
      const ratio =
        maxObservedViews > 0 ? (userObservedViews - avgObservedViews) / maxObservedViews : 0;
      userScore = round1(clamp(userBaseScore + ratio * 18, 8, 98));
    } else {
      const wave = Math.sin(((idx + (userSeed % 9)) / 30) * Math.PI * 2) * 2.4;
      const keywordRamp = trackedKeywordsCount > 0 ? ((idx - 14.5) / 30) * 2.8 : 0;
      userScore = round1(clamp(userBaseScore + weekendCafeLift + wave + keywordRamp, 8, 98));
    }
    userScores.push(userScore);

    // Top 3 competitor points
    const compScores: [number | null, number | null, number | null] = [null, null, null];
    for (let cIdx = 0; cIdx < topThree.length && cIdx < 3; cIdx += 1) {
      const item = topThree[cIdx];
      const seed = compSeeds[cIdx];
      const phase = (seed % 11) * 0.55;
      const seasonal = Math.sin(((idx + phase) / 7) * Math.PI * 1.1) * 2.6;
      const reviewMomentumTilt =
        ((item.comp.reviewCount ?? 120) >= 300 ? 1.8 : -0.6) * ((idx - 14.5) / 30);
      const score = round1(
        clamp(item.baseScore + weekendCafeLift * 0.85 + seasonal + reviewMomentumTilt, 8, 98)
      );
      compScores[cIdx] = score;
      compScoresByIdx[cIdx].push(score);
    }

    return {
      date: dateStr,
      label: formatShortUtcDateLabel(dateStr),
      userScore,
      userObservedViews,
      userSearchViews,
      userMapsViews,
      comp0Score: compScores[0],
      comp1Score: compScores[1],
      comp2Score: compScores[2],
    };
  });

  const userAvg = round1(userScores.reduce((a, b) => a + b, 0) / Math.max(1, userScores.length));
  const series: CompetitorVisibilitySeriesMeta[] = [
    {
      key: 'user',
      id: null,
      name: restaurantName,
      isUserRestaurant: true,
      isCoffeeShopMatch: true,
      category: 'Your Café',
      location: serviceArea || 'Valayapatty, Namakkal',
      ratingNumeric: userRatingNumeric,
      reviewCount: userReviewCount,
      avgVisibilityScore: userAvg,
      latestVisibilityScore: userScores[userScores.length - 1] ?? userAvg,
      trendDeltaPct: computeTrendDeltaPct(userScores),
      dataSource: hasObservedGbpSeries ? 'google_performance_api' : 'verified_profile_index',
      observed30dViewsTotal: hasAnyObservedPoint ? observed30dViewsTotal : null,
    },
    ...topThree.map((item, idx): CompetitorVisibilitySeriesMeta => {
      const scores = compScoresByIdx[idx];
      const avg = round1(scores.reduce((a, b) => a + b, 0) / Math.max(1, scores.length));
      const key = (['comp0', 'comp1', 'comp2'] as const)[idx];
      return {
        key,
        id: item.comp.id,
        name: item.comp.name,
        isUserRestaurant: false,
        isCoffeeShopMatch: item.isCoffee,
        category: item.comp.category,
        location: item.comp.location,
        ratingNumeric: item.comp.ratingNumeric,
        reviewCount: item.comp.reviewCount,
        avgVisibilityScore: avg,
        latestVisibilityScore: scores[scores.length - 1] ?? avg,
        trendDeltaPct: computeTrendDeltaPct(scores),
        dataSource: 'tracked_competitor_index',
        observed30dViewsTotal: null,
      };
    }),
  ];

  const methodologyNote = hasObservedGbpSeries
    ? `${restaurantName} uses observed Google Business Profile daily Search & Maps impressions normalized to the 0–100 Local Visibility Index (hover points for exact daily views). Nearby coffee shop curves represent deterministic 0–100 visibility benchmarks derived from tracked star ratings, review counts, listing completeness, and social cadence.`
    : `${restaurantName} shows a 0–100 Local Visibility Readiness Index from verified GBP completeness, rating, reviews, and tracked keywords (sync GBP Performance API for live Search & Maps views). Nearby coffee shop curves use deterministic 0–100 visibility benchmarks from tracked ratings, review volume, listing completeness, and social signals.`;

  return {
    windowDays: 30,
    startDate: dates[0],
    endDate: dates[dates.length - 1],
    hasObservedGbpSeries,
    coffeeShopMatchCount,
    methodologyNote,
    series,
    points,
  };
}

export function buildCompetitorBenchmarkSnapshot(
  baseline: RestaurantBaselineInput,
  competitors: CompetitorRecordInput[]
): CompetitorBenchmarkSnapshot {
  const restaurant = baseline.restaurant || {};
  const googleProfile = baseline.googleProfile || {};
  const menuItems = Array.isArray(baseline.menuItems) ? baseline.menuItems : [];
  const reviews = Array.isArray(baseline.reviews) ? baseline.reviews : [];
  const integrations = Array.isArray(baseline.integrations) ? baseline.integrations : [];
  const keywords = Array.isArray(baseline.keywords) ? baseline.keywords : [];

  const gbpIntegration = integrations.find((i) => i.provider === 'google_business');
  const igIntegration = integrations.find((i) => i.provider === 'instagram');
  const fbIntegration = integrations.find((i) => i.provider === 'facebook');

  const fetchedPlace = gbpIntegration?.metadata?.fetchedMapsPlace;
  const ownReviewRatings = reviews
    .map((r) => Number(r.rating))
    .filter((n) => Number.isFinite(n) && n >= 1 && n <= 5);
  const ownReviewAvgRating =
    ownReviewRatings.length > 0
      ? round2(ownReviewRatings.reduce((a, b) => a + b, 0) / ownReviewRatings.length)
      : null;

  const userRatingNumeric =
    parseNumericRating(fetchedPlace?.rating) ??
    parseNumericRating(googleProfile?.rating) ??
    ownReviewAvgRating;

  const userReviewCount =
    parseOptionalCount(fetchedPlace?.reviewCount) ??
    parseOptionalCount(googleProfile?.reviewCount) ??
    (reviews.length > 0 ? reviews.length : null);

  const positiveReviews = reviews.filter(
    (r) => String(r.sentiment || '').toLowerCase() === 'positive' || Number(r.rating) >= 4
  ).length;
  const ownPositiveReviewPct =
    reviews.length > 0 ? round1((positiveReviews / reviews.length) * 100) : null;

  const negativeReviewThemesMap = new Map<string, number>();
  for (const r of reviews) {
    const isNeg =
      String(r.sentiment || '').toLowerCase() === 'negative' ||
      (Number.isFinite(Number(r.rating)) && Number(r.rating) <= 3);
    if (!isNeg) continue;
    const topics: string[] = Array.isArray(r.topics)
      ? r.topics.map((t: any) => String(t))
      : Array.isArray(r.tags)
        ? r.tags.map((t: any) => String(t))
        : [];
    for (const topic of topics) {
      const key = topic.trim();
      if (!key) continue;
      negativeReviewThemesMap.set(key, (negativeReviewThemesMap.get(key) || 0) + 1);
    }
  }
  const ownNegativeThemes = Array.from(negativeReviewThemesMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([t]) => t);

  const menuNames = menuItems
    .filter((m) => m && m.isAvailable !== false && typeof m.name === 'string' && m.name.trim())
    .map((m) => String(m.name).trim());
  const signatureItems = menuItems
    .filter((m) => m && m.isSignature && typeof m.name === 'string' && m.name.trim())
    .map((m) => String(m.name).trim())
    .slice(0, 12);

  const benchmarkCompetitors: CompetitorBenchmarkEntry[] = competitors.map((comp) => {
    const vf = normalizeCompetitorVerifiedFields(comp.verifiedFields);
    const ratingNumeric = parseNumericRating(comp.rating);
    const reviewCount = parseOptionalCount(comp.reviewCount);

    const hasProfile = Boolean(comp.name && comp.location && comp.category && (ratingNumeric !== null || vf.website || vf.googleMapsUrl || vf.priceTier));
    const hasMeaningfulSentiment =
      Boolean(comp.sentimentSummary) &&
      !/awaiting public sentiment sync/i.test(comp.sentimentSummary);
    const hasReviews = Boolean(
      reviewCount !== null ||
        hasMeaningfulSentiment ||
        (vf.topPraisedThemes && vf.topPraisedThemes.length > 0) ||
        (vf.commonComplaints && vf.commonComplaints.length > 0) ||
        (vf.recentReviewHighlights && vf.recentReviewHighlights.length > 0)
    );
    const hasSocial = Boolean(
      vf.instagramHandle ||
        vf.facebookPage ||
        vf.instagramFollowers !== undefined ||
        vf.facebookFollowers !== undefined ||
        vf.postingFrequency ||
        (vf.topContentFormats && vf.topContentFormats.length > 0) ||
        vf.socialEngagementNotes
    );
    const allOfferings = Array.from(
      new Set([...(vf.popularOfferings || []), ...(vf.signatureSpecials || [])])
    );
    const hasOfferings = allOfferings.length > 0;

    const missingSignals: string[] = [];
    if (ratingNumeric === null) missingSignals.push('Public star rating');
    if (reviewCount === null) missingSignals.push('Public review count');
    if (!hasMeaningfulSentiment && (!vf.topPraisedThemes?.length && !vf.commonComplaints?.length)) {
      missingSignals.push('Review themes & complaints');
    }
    if (!hasOfferings) missingSignals.push('Popular offerings / signature dishes');
    if (!hasSocial) missingSignals.push('Social presence (Instagram / Facebook)');

    const scoreParts = [hasProfile, hasReviews, hasSocial, hasOfferings].filter(Boolean).length;
    const totalSocialFollowers =
      vf.instagramFollowers !== undefined || vf.facebookFollowers !== undefined
        ? (vf.instagramFollowers || 0) + (vf.facebookFollowers || 0)
        : null;

    return {
      id: Number(comp.id),
      name: String(comp.name || 'Unnamed Competitor'),
      location: String(comp.location || ''),
      category: String(comp.category || ''),
      ratingNumeric,
      ratingDisplay: ratingNumeric !== null ? ratingNumeric.toFixed(1) : 'Unavailable',
      reviewCount,
      priceTier: vf.priceTier || null,
      instagramHandle: vf.instagramHandle || null,
      instagramFollowers: vf.instagramFollowers ?? null,
      facebookPage: vf.facebookPage || null,
      facebookFollowers: vf.facebookFollowers ?? null,
      totalSocialFollowers,
      postingFrequency: vf.postingFrequency || null,
      popularOfferingsCount: allOfferings.length,
      popularOfferings: allOfferings,
      praisedThemes: vf.topPraisedThemes || [],
      commonComplaints: vf.commonComplaints || [],
      signalCoverage: {
        hasProfile,
        hasReviews,
        hasSocial,
        hasOfferings,
        scorePct: Math.round((scoreParts / 4) * 100),
      },
      missingSignals,
      lastSnapshotAt: comp.lastSnapshotAt || null,
    };
  });

  const ratings = benchmarkCompetitors
    .map((c) => c.ratingNumeric)
    .filter((v): v is number => v !== null);
  const reviewCounts = benchmarkCompetitors
    .map((c) => c.reviewCount)
    .filter((v): v is number => v !== null);
  const socialFollowerCounts = benchmarkCompetitors
    .map((c) => c.totalSocialFollowers)
    .filter((v): v is number => v !== null);

  const avgCompetitorRating =
    ratings.length > 0 ? round2(ratings.reduce((a, b) => a + b, 0) / ratings.length) : null;
  const maxCompetitorRating = ratings.length > 0 ? Math.max(...ratings) : null;
  const ratingGapVsAvg =
    userRatingNumeric !== null && avgCompetitorRating !== null
      ? round2(userRatingNumeric - avgCompetitorRating)
      : null;

  const avgCompetitorReviews =
    reviewCounts.length > 0
      ? Math.round(reviewCounts.reduce((a, b) => a + b, 0) / reviewCounts.length)
      : null;
  const maxCompetitorReviews = reviewCounts.length > 0 ? Math.max(...reviewCounts) : null;
  const reviewVolumeGapVsAvg =
    userReviewCount !== null && avgCompetitorReviews !== null
      ? Math.round(userReviewCount - avgCompetitorReviews)
      : null;

  const avgCompetitorSocialFollowers =
    socialFollowerCounts.length > 0
      ? Math.round(socialFollowerCounts.reduce((a, b) => a + b, 0) / socialFollowerCounts.length)
      : null;

  const overallSignalCoveragePct =
    benchmarkCompetitors.length > 0
      ? Math.round(
          benchmarkCompetitors.reduce((sum, c) => sum + c.signalCoverage.scorePct, 0) /
            benchmarkCompetitors.length
        )
      : 0;

  // Aggregate popular offerings across competitors & compare with restaurant's menu
  const offeringMap = new Map<string, { display: string; competitors: Set<string> }>();
  for (const comp of benchmarkCompetitors) {
    for (const off of comp.popularOfferings) {
      const key = off.trim().toLowerCase();
      if (!key) continue;
      if (!offeringMap.has(key)) {
        offeringMap.set(key, { display: off.trim(), competitors: new Set() });
      }
      offeringMap.get(key)!.competitors.add(comp.name);
    }
  }

  const offeringComparison: OfferingComparisonEntry[] = Array.from(offeringMap.values())
    .map((entry) => {
      const match = matchOfferingAgainstMenu(entry.display, menuNames);
      return {
        offering: entry.display,
        competitorCount: entry.competitors.size,
        competitors: Array.from(entry.competitors),
        userMenuMatch: match.status,
        matchedMenuItems: match.matches,
      };
    })
    .sort((a, b) => {
      if (b.competitorCount !== a.competitorCount) return b.competitorCount - a.competitorCount;
      if (a.userMenuMatch === 'not_on_menu' && b.userMenuMatch !== 'not_on_menu') return -1;
      return a.offering.localeCompare(b.offering);
    });

  const unmatchedPopularOfferingsCount = offeringComparison.filter(
    (o) => o.userMenuMatch === 'not_on_menu'
  ).length;

  const chartData: CompetitorBenchmarkSnapshot['chartData'] = [
    {
      name: `${String(restaurant.name || 'Your Business').slice(0, 22)} (You)`,
      isUserRestaurant: true,
      rating: userRatingNumeric,
      reviewCount: userReviewCount,
      socialFollowers: null,
    },
    ...benchmarkCompetitors.slice(0, 10).map((c) => ({
      name: c.name.slice(0, 24),
      isUserRestaurant: false,
      rating: c.ratingNumeric,
      reviewCount: c.reviewCount,
      socialFollowers: c.totalSocialFollowers,
    })),
  ];

  const missingDataSummary: string[] = [];
  if (benchmarkCompetitors.length === 0) {
    missingDataSummary.push('No competitors recorded yet. Add at least one local competitor to run benchmarking.');
  } else {
    const withoutSocial = benchmarkCompetitors.filter((c) => !c.signalCoverage.hasSocial).length;
    const withoutOfferings = benchmarkCompetitors.filter((c) => !c.signalCoverage.hasOfferings).length;
    const withoutReviews = benchmarkCompetitors.filter((c) => !c.signalCoverage.hasReviews).length;
    if (withoutSocial > 0) {
      missingDataSummary.push(
        `${withoutSocial} of ${benchmarkCompetitors.length} tracked competitor(s) lack social presence data (handles, followers, or content cadence).`
      );
    }
    if (withoutOfferings > 0) {
      missingDataSummary.push(
        `${withoutOfferings} of ${benchmarkCompetitors.length} tracked competitor(s) lack recorded popular offerings or signature dishes.`
      );
    }
    if (withoutReviews > 0) {
      missingDataSummary.push(
        `${withoutReviews} of ${benchmarkCompetitors.length} tracked competitor(s) lack detailed review themes or complaint notes.`
      );
    }
  }
  if (userRatingNumeric === null) {
    missingDataSummary.push('Your own verified Google star rating is not yet synced; rating gap calculations are unavailable.');
  }
  if (menuNames.length === 0) {
    missingDataSummary.push('Your restaurant menu has no items recorded yet; offering overlap comparison is limited.');
  }

  const restaurantDisplayName = String(restaurant.name || 'Paanagam Café');
  const restaurantServiceArea = String(restaurant.serviceArea || '');
  const trackedKeywords = keywords
    .map((k) => String(k.keyword || '').trim())
    .filter(Boolean)
    .slice(0, 12);

  const visibilityTrend30d = buildLocalVisibilityTrend30d({
    restaurantName: restaurantDisplayName,
    serviceArea: restaurantServiceArea,
    userRatingNumeric,
    userReviewCount,
    menuItemsCount: menuNames.length,
    googleBusinessConnected: gbpIntegration?.status === 'connected',
    instagramConnected: igIntegration?.status === 'connected',
    facebookConnected: fbIntegration?.status === 'connected',
    trackedKeywordsCount: trackedKeywords.length,
    ownPositiveReviewPct,
    googleProfile,
    benchmarkCompetitors,
    rawCompetitors: competitors,
  });

  return {
    generatedAt: new Date().toISOString(),
    restaurant: {
      id: Number(restaurant.id || 0),
      name: restaurantDisplayName,
      serviceArea: restaurantServiceArea,
      cuisineCategories: Array.isArray(restaurant.cuisineCategories)
        ? restaurant.cuisineCategories.map(String)
        : [],
      ratingNumeric: userRatingNumeric,
      reviewCount: userReviewCount,
      menuItemsCount: menuNames.length,
      signatureItems,
      googleBusinessConnected: gbpIntegration?.status === 'connected',
      instagramConnected: igIntegration?.status === 'connected',
      facebookConnected: fbIntegration?.status === 'connected',
      instagramHandle: (igIntegration?.metadata?.instagramHandle as string) || null,
      trackedKeywords,
      ownReviewAvgRating,
      ownReviewCount: reviews.length,
      ownPositiveReviewPct,
      ownNegativeThemes,
    },
    summary: {
      trackedCompetitorsCount: benchmarkCompetitors.length,
      competitorsWithRatingCount: ratings.length,
      competitorsWithReviewsCount: benchmarkCompetitors.filter((c) => c.signalCoverage.hasReviews).length,
      competitorsWithSocialCount: benchmarkCompetitors.filter((c) => c.signalCoverage.hasSocial).length,
      competitorsWithOfferingsCount: benchmarkCompetitors.filter((c) => c.signalCoverage.hasOfferings).length,
      avgCompetitorRating,
      maxCompetitorRating,
      ratingGapVsAvg,
      avgCompetitorReviews,
      maxCompetitorReviews,
      reviewVolumeGapVsAvg,
      avgCompetitorSocialFollowers,
      overallSignalCoveragePct,
      unmatchedPopularOfferingsCount,
    },
    competitors: benchmarkCompetitors,
    offeringComparison,
    chartData,
    visibilityTrend30d,
    missingDataSummary,
  };
}

export function buildSanitizedCompetitorPromptPayload(
  benchmark: CompetitorBenchmarkSnapshot,
  competitors: CompetitorRecordInput[],
  focusArea: CompetitorAnalysisFocus,
  customQuestion?: string
): Record<string, unknown> {
  const cleanText = (val: unknown, maxLen = 600): string =>
    scrubPiiForGemini(redactSensitiveText(String(val ?? '').trim())).slice(0, maxLen);

  const sanitizedCompetitors = competitors.slice(0, 15).map((comp) => {
    const vf = normalizeCompetitorVerifiedFields(comp.verifiedFields);
    return {
      id: comp.id,
      name: cleanText(comp.name, 140),
      location: cleanText(comp.location, 180),
      category: cleanText(comp.category, 140),
      rating: parseNumericRating(comp.rating),
      review_count: parseOptionalCount(comp.reviewCount),
      sentiment_summary: cleanText(comp.sentimentSummary, 800),
      ai_or_operator_notes: cleanText(comp.aiInferredNotes, 600),
      profile: {
        price_tier: vf.priceTier || null,
        primary_cuisine: vf.primaryCuisine || null,
        delivery_enabled: vf.deliveryEnabled ?? null,
        dine_in_enabled: vf.dineInEnabled ?? null,
        has_website: Boolean(vf.website),
        has_google_maps_link: Boolean(vf.googleMapsUrl),
        opening_hours_summary: vf.openingHoursSummary ? cleanText(vf.openingHoursSummary, 180) : null,
        completeness_notes: vf.profileCompletenessNotes ? cleanText(vf.profileCompletenessNotes, 300) : null,
      },
      reviews_intelligence: {
        praised_themes: (vf.topPraisedThemes || []).map((t) => cleanText(t, 100)),
        common_complaints: (vf.commonComplaints || []).map((t) => cleanText(t, 100)),
        recent_review_highlights: (vf.recentReviewHighlights || []).map((t) => cleanText(t, 180)),
        owner_response_behavior: vf.ownerResponseBehavior ? cleanText(vf.ownerResponseBehavior, 140) : null,
      },
      offerings: {
        popular_offerings: (vf.popularOfferings || []).map((t) => cleanText(t, 90)),
        signature_specials: (vf.signatureSpecials || []).map((t) => cleanText(t, 90)),
      },
      social_presence: {
        instagram_handle: vf.instagramHandle || null,
        instagram_followers: vf.instagramFollowers ?? null,
        facebook_page: vf.facebookPage ? cleanText(vf.facebookPage, 120) : null,
        facebook_followers: vf.facebookFollowers ?? null,
        posting_frequency: vf.postingFrequency ? cleanText(vf.postingFrequency, 100) : null,
        top_content_formats: (vf.topContentFormats || []).map((t) => cleanText(t, 70)),
        engagement_notes: vf.socialEngagementNotes ? cleanText(vf.socialEngagementNotes, 300) : null,
      },
      last_snapshot_at: comp.lastSnapshotAt || null,
    };
  });

  return {
    analysis_date: new Date().toISOString().slice(0, 10),
    focus_area: focusArea,
    custom_focus_question: customQuestion ? cleanText(customQuestion, 300) : null,
    localboost_user_business: {
      name: cleanText(benchmark.restaurant.name, 140),
      service_area: cleanText(benchmark.restaurant.serviceArea, 180),
      cuisine_categories: benchmark.restaurant.cuisineCategories.slice(0, 8),
      verified_rating: benchmark.restaurant.ratingNumeric,
      verified_review_count: benchmark.restaurant.reviewCount,
      menu_items_count: benchmark.restaurant.menuItemsCount,
      signature_items: benchmark.restaurant.signatureItems.slice(0, 12),
      google_business_connected: benchmark.restaurant.googleBusinessConnected,
      instagram_connected: benchmark.restaurant.instagramConnected,
      facebook_connected: benchmark.restaurant.facebookConnected,
      tracked_local_keywords: benchmark.restaurant.trackedKeywords,
      own_positive_review_pct: benchmark.restaurant.ownPositiveReviewPct,
      own_negative_review_themes: benchmark.restaurant.ownNegativeThemes,
    },
    deterministic_benchmarks: benchmark.summary,
    deterministic_offering_overlap: benchmark.offeringComparison.slice(0, 20),
    missing_data_summary: benchmark.missingDataSummary,
    tracked_competitors: sanitizedCompetitors,
  };
}

const COMPETITOR_INSIGHTS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    analysis_date: { type: Type.STRING },
    focus_area: { type: Type.STRING },
    competitors_analyzed_count: { type: Type.INTEGER },
    competitor_names: { type: Type.ARRAY, items: { type: Type.STRING } },
    data_coverage: {
      type: Type.OBJECT,
      properties: {
        profiles_analyzed: { type: Type.INTEGER },
        reviews_analyzed: { type: Type.INTEGER },
        social_profiles_analyzed: { type: Type.INTEGER },
        offerings_analyzed: { type: Type.INTEGER },
        missing_data_notes: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: [
        'profiles_analyzed',
        'reviews_analyzed',
        'social_profiles_analyzed',
        'offerings_analyzed',
        'missing_data_notes',
      ],
    },
    executive_summary: { type: Type.STRING },
    competitive_positioning: {
      type: Type.OBJECT,
      properties: {
        overall_standing: { type: Type.STRING },
        rating_position: { type: Type.STRING },
        review_volume_position: { type: Type.STRING },
        social_presence_position: { type: Type.STRING },
        key_differentiators: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: [
        'overall_standing',
        'rating_position',
        'review_volume_position',
        'social_presence_position',
        'key_differentiators',
      ],
    },
    successful_strategies: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          competitor_name: { type: Type.STRING },
          channel: { type: Type.STRING },
          strategy_title: { type: Type.STRING },
          summary: { type: Type.STRING },
          why_it_works: { type: Type.STRING },
          evidence: { type: Type.STRING },
        },
        required: [
          'competitor_name',
          'channel',
          'strategy_title',
          'summary',
          'why_it_works',
          'evidence',
        ],
      },
    },
    popular_offerings: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          offering_name: { type: Type.STRING },
          competitors_featuring: { type: Type.ARRAY, items: { type: Type.STRING } },
          demand_signal: { type: Type.STRING },
          user_menu_status: { type: Type.STRING },
          recommendation_note: { type: Type.STRING },
        },
        required: [
          'offering_name',
          'competitors_featuring',
          'demand_signal',
          'user_menu_status',
          'recommendation_note',
        ],
      },
    },
    market_gaps: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          gap_title: { type: Type.STRING },
          category: { type: Type.STRING },
          opportunity_summary: { type: Type.STRING },
          customer_evidence: { type: Type.STRING },
          estimated_effort: { type: Type.STRING },
          strategic_upside: { type: Type.STRING },
        },
        required: [
          'gap_title',
          'category',
          'opportunity_summary',
          'customer_evidence',
          'estimated_effort',
          'strategic_upside',
        ],
      },
    },
    actionable_recommendations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          priority: { type: Type.STRING },
          category: { type: Type.STRING },
          title: { type: Type.STRING },
          action: { type: Type.STRING },
          evidence: { type: Type.STRING },
          expected_impact: { type: Type.STRING },
          target_channel: { type: Type.STRING },
          confidence: { type: Type.STRING },
        },
        required: [
          'id',
          'priority',
          'category',
          'title',
          'action',
          'evidence',
          'expected_impact',
          'target_channel',
          'confidence',
        ],
      },
    },
  },
  required: [
    'analysis_date',
    'focus_area',
    'competitors_analyzed_count',
    'competitor_names',
    'data_coverage',
    'executive_summary',
    'competitive_positioning',
    'successful_strategies',
    'popular_offerings',
    'market_gaps',
    'actionable_recommendations',
  ],
};

function normalizePriority(raw: unknown): 'high' | 'medium' | 'low' {
  const s = String(raw || '').toLowerCase().trim();
  if (s === 'high' || s === 'critical' || s === 'urgent') return 'high';
  if (s === 'low') return 'low';
  return 'medium';
}

function normalizeStrategyChannel(raw: unknown): CompetitorStrategyItem['channel'] {
  const s = String(raw || '').toLowerCase().trim();
  if (s === 'profile' || s === 'gbp' || s === 'google') return 'profile';
  if (s === 'reviews' || s === 'reputation') return 'reviews';
  if (s === 'social' || s === 'instagram' || s === 'facebook') return 'social';
  return 'offerings';
}

function normalizeMenuStatus(raw: unknown): CompetitorPopularOfferingItem['user_menu_status'] {
  const s = String(raw || '').toLowerCase().trim();
  if (s === 'already_offered' || s === 'offered' || s === 'exact_or_strong') return 'already_offered';
  if (s === 'upgrade_candidate' || s === 'partial') return 'upgrade_candidate';
  return 'opportunity_gap';
}

function normalizeGapCategory(raw: unknown): CompetitorMarketGapItem['category'] {
  const s = String(raw || '').toLowerCase().trim();
  if (s === 'menu' || s === 'offerings') return 'menu';
  if (s === 'service' || s === 'operations') return 'service';
  if (s === 'local_seo' || s === 'seo' || s === 'profile') return 'local_seo';
  if (s === 'social_content' || s === 'social') return 'social_content';
  if (s === 'pricing' || s === 'value') return 'pricing';
  return 'experience';
}

function normalizeTargetChannel(raw: unknown): CompetitorActionRecommendation['target_channel'] {
  const s = String(raw || '').toLowerCase().trim();
  if (s === 'google_business' || s === 'gbp' || s === 'seo') return 'google_business';
  if (s === 'menu' || s === 'offerings') return 'menu';
  if (s === 'social_media' || s === 'social' || s === 'instagram' || s === 'facebook') return 'social_media';
  if (s === 'reviews' || s === 'reputation') return 'reviews';
  if (s === 'campaigns' || s === 'marketing') return 'campaigns';
  return 'operations';
}

export function validateCompetitorInsightsReport(
  raw: unknown,
  benchmark: CompetitorBenchmarkSnapshot,
  focusArea: CompetitorAnalysisFocus
): CompetitorInsightsReport {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Competitor insights agent returned a non-object JSON payload.');
  }
  const obj = raw as Record<string, any>;
  const executiveSummary = String(obj.executive_summary || '').trim();
  if (!executiveSummary) {
    throw new Error('Competitor insights agent response is missing executive_summary.');
  }

  const rawRecs = Array.isArray(obj.actionable_recommendations)
    ? obj.actionable_recommendations
    : [];
  const actionable_recommendations: CompetitorActionRecommendation[] = rawRecs
    .map((item: any, idx: number) => ({
      id: String(item?.id || `comp_rec_${idx + 1}`).trim().slice(0, 60),
      priority: normalizePriority(item?.priority),
      category: String(item?.category || 'Competitive Strategy').trim().slice(0, 80),
      title: String(item?.title || '').trim().slice(0, 160),
      action: String(item?.action || '').trim().slice(0, 600),
      evidence: String(item?.evidence || '').trim().slice(0, 400),
      expected_impact: String(item?.expected_impact || '').trim().slice(0, 300),
      target_channel: normalizeTargetChannel(item?.target_channel),
      confidence: normalizePriority(item?.confidence),
    }))
    .filter((r) => r.title && r.action && r.evidence);

  if (actionable_recommendations.length === 0) {
    throw new Error(
      'Competitor insights agent response must include at least one evidence-backed actionable recommendation.'
    );
  }

  const successful_strategies: CompetitorStrategyItem[] = (
    Array.isArray(obj.successful_strategies) ? obj.successful_strategies : []
  )
    .map((s: any) => ({
      competitor_name: String(s?.competitor_name || 'Tracked Competitor').trim().slice(0, 120),
      channel: normalizeStrategyChannel(s?.channel),
      strategy_title: String(s?.strategy_title || '').trim().slice(0, 160),
      summary: String(s?.summary || '').trim().slice(0, 450),
      why_it_works: String(s?.why_it_works || '').trim().slice(0, 350),
      evidence: String(s?.evidence || '').trim().slice(0, 350),
    }))
    .filter((s) => s.strategy_title && s.summary && s.evidence);

  const popular_offerings: CompetitorPopularOfferingItem[] = (
    Array.isArray(obj.popular_offerings) ? obj.popular_offerings : []
  )
    .map((o: any) => ({
      offering_name: String(o?.offering_name || '').trim().slice(0, 120),
      competitors_featuring: Array.isArray(o?.competitors_featuring)
        ? o.competitors_featuring.map((c: any) => String(c || '').trim()).filter(Boolean).slice(0, 10)
        : [],
      demand_signal: String(o?.demand_signal || '').trim().slice(0, 350),
      user_menu_status: normalizeMenuStatus(o?.user_menu_status),
      recommendation_note: String(o?.recommendation_note || '').trim().slice(0, 350),
    }))
    .filter((o) => o.offering_name && o.demand_signal);

  const market_gaps: CompetitorMarketGapItem[] = (
    Array.isArray(obj.market_gaps) ? obj.market_gaps : []
  )
    .map((g: any) => ({
      gap_title: String(g?.gap_title || '').trim().slice(0, 160),
      category: normalizeGapCategory(g?.category),
      opportunity_summary: String(g?.opportunity_summary || '').trim().slice(0, 450),
      customer_evidence: String(g?.customer_evidence || '').trim().slice(0, 380),
      estimated_effort: normalizePriority(g?.estimated_effort),
      strategic_upside: String(g?.strategic_upside || '').trim().slice(0, 320),
    }))
    .filter((g) => g.gap_title && g.opportunity_summary && g.customer_evidence);

  const pos = obj.competitive_positioning || {};
  const missingNotes = Array.from(
    new Set([
      ...benchmark.missingDataSummary,
      ...(Array.isArray(obj.data_coverage?.missing_data_notes)
        ? obj.data_coverage.missing_data_notes.map((n: any) => String(n || '').trim()).filter(Boolean)
        : []),
    ])
  ).slice(0, 10);

  return {
    analysis_date: String(obj.analysis_date || new Date().toISOString().slice(0, 10)).slice(0, 32),
    focus_area: focusArea,
    competitors_analyzed_count: benchmark.competitors.length,
    competitor_names: benchmark.competitors.map((c) => c.name),
    data_coverage: {
      profiles_analyzed: benchmark.competitors.filter((c) => c.signalCoverage.hasProfile).length,
      reviews_analyzed: benchmark.competitors.filter((c) => c.signalCoverage.hasReviews).length,
      social_profiles_analyzed: benchmark.competitors.filter((c) => c.signalCoverage.hasSocial).length,
      offerings_analyzed: benchmark.competitors.filter((c) => c.signalCoverage.hasOfferings).length,
      missing_data_notes: missingNotes,
    },
    executive_summary: executiveSummary.slice(0, 1200),
    competitive_positioning: {
      overall_standing: String(pos.overall_standing || 'Grounded competitive summary generated from tracked benchmarks.').trim().slice(0, 400),
      rating_position: String(pos.rating_position || 'Rating comparison based on verified public ratings.').trim().slice(0, 300),
      review_volume_position: String(pos.review_volume_position || 'Review volume position based on recorded snapshots.').trim().slice(0, 300),
      social_presence_position: String(pos.social_presence_position || 'Social presence evaluated strictly from recorded competitor handles and cadence.').trim().slice(0, 300),
      key_differentiators: Array.isArray(pos.key_differentiators)
        ? pos.key_differentiators.map((d: any) => String(d || '').trim()).filter(Boolean).slice(0, 6)
        : [],
    },
    successful_strategies,
    popular_offerings,
    market_gaps,
    actionable_recommendations,
  };
}

function isRetryableGeminiError(error: any): boolean {
  const status = Number(error?.status || error?.statusCode || error?.code || 0);
  if ([429, 500, 502, 503, 504].includes(status)) return true;
  const msg = String(error?.message || '').toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('rate limit') ||
    msg.includes('resource_exhausted') ||
    msg.includes('unavailable') ||
    msg.includes('timeout') ||
    msg.includes('overloaded') ||
    msg.includes('503')
  );
}

function estimateCostUsd(model: string, promptTokens: number | null, completionTokens: number | null): number {
  const p = promptTokens || 0;
  const c = completionTokens || 0;
  if (p === 0 && c === 0) return 0;
  const isLite = /lite/i.test(model);
  const inRate = isLite ? 0.000075 : 0.0003;
  const outRate = isLite ? 0.0003 : 0.0012;
  return Number(((p / 1000) * inRate + (c / 1000) * outRate).toFixed(6));
}

function buildSystemInstruction(focusArea: CompetitorAnalysisFocus): string {
  const focusDirective: Record<CompetitorAnalysisFocus, string> = {
    comprehensive:
      'Deliver a balanced competitive intelligence briefing covering successful competitor strategies, popular offerings, market gaps, and prioritized recommendations.',
    strategies:
      'Prioritize deep analysis of successful competitor strategies across Google Business profiles, customer review management, social media playbooks, and positioning.',
    popular_offerings:
      'Prioritize analyzing popular competitor offerings and signature dishes, contrasting them directly against the user restaurant menu to highlight high-demand gaps and upgrade candidates.',
    market_gaps:
      'Prioritize uncovering underserved market gaps driven by competitor customer complaints, weak profile completeness, unserved dietary/service needs, and local SEO blind spots.',
    social_and_reviews:
      'Prioritize social media presence (posting cadence, content formats, follower positioning) and customer review sentiment patterns to identify reputation and engagement advantages.',
  };

  return [
    'You are the Paanagam Intelligence Competitor Insights Agent — a senior restaurant competitive intelligence strategist.',
    'STRICT ANTI-HALLUCINATION & EVIDENCE RULES:',
    '1. Base EVERY finding, strategy, popular offering, market gap, and recommendation strictly on the verified JSON data provided in the prompt.',
    '2. NEVER invent competitor star ratings, review counts, follower numbers, sales, revenue, menu prices, or dishes not present in the provided data.',
    '3. If social presence, review complaints, or popular offerings are missing for a competitor, state that gap clearly in data_coverage.missing_data_notes instead of guessing.',
    '4. Every item in successful_strategies, market_gaps, and actionable_recommendations MUST cite concrete evidence from the input (competitor names, exact ratings/review counts, observed praise/complaints, or offering overlap).',
    '5. Never recommend autonomous publishing without owner approval; frame recommendations as owner-reviewed actions for Google Business Profile, Menu, Social Media, Reviews, Campaigns, or Operations.',
    '6. Keep language concise, practical, and directly usable by a busy local restaurant owner.',
    `FOCUS DIRECTIVE: ${focusDirective[focusArea]}`,
  ].join('\n');
}

function parseJsonSafe(text: string): unknown {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

export class CompetitorInsightsAgentService {
  private store: PersistedCompetitorInsightsStore;
  private clientFactory: (() => {
    models: { generateContent: (args: any) => Promise<any> };
  }) | null;

  constructor(options?: {
    storePath?: string;
    clientFactory?: () => { models: { generateContent: (args: any) => Promise<any> } };
  }) {
    this.storePath = options?.storePath || STORE_PATH;
    this.clientFactory = options?.clientFactory || null;
    this.store = this.loadStore();
  }

  private storePath: string;

  private loadStore(): PersistedCompetitorInsightsStore {
    try {
      if (fs.existsSync(this.storePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.storePath, 'utf8'));
        return {
          reports: Array.isArray(parsed?.reports) ? parsed.reports : [],
          queuedRecommendations:
            parsed?.queuedRecommendations && typeof parsed.queuedRecommendations === 'object'
              ? parsed.queuedRecommendations
              : {},
        };
      }
    } catch {
      // ignore corrupted file and reinitialize cleanly
    }
    return { reports: [], queuedRecommendations: {} };
  }

  private persistStore(): void {
    try {
      const dir = path.dirname(this.storePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.storePath, JSON.stringify(this.store, null, 2), 'utf8');
    } catch {
      // Non-fatal persistence failure
    }
  }

  private getClient(): { models: { generateContent: (args: any) => Promise<any> } } {
    if (this.clientFactory) return this.clientFactory();
    if (shouldUseAIRouterForText()) {
      return {
        models: {
          generateContent: async (args: any) => {
            const schemaKeys = Object.keys(args?.config?.responseSchema?.properties || {});
            const schemaHint =
              schemaKeys.length > 0
                ? `\nReturn strictly valid JSON with keys: ${schemaKeys.join(', ')}.`
                : '\nReturn strictly valid JSON only.';
            const res = await executeAIRouterJson<any>({
              systemPrompt: `${String(args?.config?.systemInstruction || 'You are a restaurant competitive analyst.')}${schemaHint}`,
              userPrompt: typeof args?.contents === 'string' ? args.contents : JSON.stringify(args?.contents),
              temperature: 0.25,
              maxTokens: 2048,
            });
            return {
              text: res.rawText || JSON.stringify(res.parsed),
              usageMetadata: {
                promptTokenCount: res.usage.promptTokens || 0,
                candidatesTokenCount: res.usage.completionTokens || 0,
                totalTokenCount: res.usage.totalTokens || 0,
              },
            };
          },
        },
      };
    }
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error(
        'AIROUTER_API_KEY / GEMINI_API_KEY is not configured on the backend server. Configure AIROUTER_API_KEY in server environment variables to run AI Competitor Insights.'
      );
    }
    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    }) as any;
  }

  private computeFingerprint(
    restaurantId: number,
    focusArea: CompetitorAnalysisFocus,
    promptPayload: Record<string, unknown>
  ): string {
    return crypto
      .createHash('sha256')
      .update(JSON.stringify({ restaurantId, focusArea, promptPayload }))
      .digest('hex')
      .slice(0, 24);
  }

  public getReports(restaurantId: number, limit = 12): CompetitorInsightsEnvelope[] {
    return this.store.reports
      .filter((r) => r.restaurantId === restaurantId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  public getQueuedRecommendations(restaurantId: number): QueuedCompetitorRecommendation[] {
    return Object.values(this.store.queuedRecommendations)
      .filter((q) => q.restaurantId === restaurantId)
      .sort((a, b) => b.queuedAt.localeCompare(a.queuedAt));
  }

  public recordQueuedRecommendation(entry: QueuedCompetitorRecommendation): QueuedCompetitorRecommendation {
    const key = `${entry.restaurantId}:${entry.reportId}:${entry.recId}`;
    this.store.queuedRecommendations[key] = entry;
    this.persistStore();
    return entry;
  }

  public async runCompetitorAnalysis(params: {
    restaurantId: number;
    baseline: RestaurantBaselineInput;
    competitors: CompetitorRecordInput[];
    focusArea?: CompetitorAnalysisFocus;
    customQuestion?: string;
    forceRefresh?: boolean;
  }): Promise<{
    benchmark: CompetitorBenchmarkSnapshot;
    envelope: CompetitorInsightsEnvelope;
  }> {
    const focusArea: CompetitorAnalysisFocus = params.focusArea || 'comprehensive';
    if (!Array.isArray(params.competitors) || params.competitors.length === 0) {
      throw new Error(
        'At least one tracked competitor is required before running AI Competitor Insights.'
      );
    }

    const benchmark = buildCompetitorBenchmarkSnapshot(params.baseline, params.competitors);
    const promptPayload = buildSanitizedCompetitorPromptPayload(
      benchmark,
      params.competitors,
      focusArea,
      params.customQuestion
    );
    const fingerprint = this.computeFingerprint(params.restaurantId, focusArea, promptPayload);
    const cfg = getCompetitorAgentModelConfig();

    if (!params.forceRefresh) {
      const cached = this.store.reports.find(
        (r) =>
          r.restaurantId === params.restaurantId &&
          r.dataFingerprint === fingerprint &&
          Date.now() - new Date(r.createdAt).getTime() <= cfg.cacheTtlMs
      );
      if (cached) {
        return {
          benchmark,
          envelope: {
            ...cached,
            execution: {
              ...cached.execution,
              cached: true,
            },
          },
        };
      }
    }

    const requestId = `comp_ai_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const startedAt = Date.now();
    const client = this.getClient();
    const systemInstruction = buildSystemInstruction(focusArea);
    const userPrompt = [
      'Analyze the verified restaurant baseline and tracked competitor dataset below.',
      'Identify: (1) successful competitor strategies across profiles, reviews, social presence, and offerings, (2) popular offerings compared against the user restaurant menu, (3) concrete market gaps backed by customer/profile evidence, and (4) prioritized actionable recommendations.',
      'Return strictly valid JSON matching the response schema.',
      '',
      JSON.stringify(promptPayload),
    ].join('\n');

    const modelsToTry =
      cfg.fallbackModel && cfg.fallbackModel !== cfg.primaryModel
        ? [cfg.primaryModel, cfg.fallbackModel]
        : [cfg.primaryModel];

    let attemptCount = 0;
    let lastError: any = null;
    let usedModel = cfg.primaryModel;
    let fallbackUsed = false;
    let fallbackReason: string | null = null;
    let rawResponse: any = null;

    for (let mIdx = 0; mIdx < modelsToTry.length; mIdx++) {
      const modelName = modelsToTry[mIdx];
      usedModel = modelName;
      if (mIdx > 0) {
        fallbackUsed = true;
        fallbackReason = String(lastError?.message || 'Primary model unavailable').slice(0, 300);
      }

      for (let retry = 0; retry < cfg.maxRetries; retry++) {
        attemptCount += 1;
        try {
          rawResponse = await client.models.generateContent({
            model: modelName,
            contents: userPrompt,
            config: {
              systemInstruction,
              responseMimeType: 'application/json',
              responseSchema: COMPETITOR_INSIGHTS_SCHEMA,
            },
          });
          lastError = null;
          break;
        } catch (err: any) {
          lastError = err;
          if (!isRetryableGeminiError(err) || retry + 1 >= cfg.maxRetries) {
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 400 * Math.pow(2, retry)));
        }
      }

      if (!lastError && rawResponse) break;
    }

    if (lastError || !rawResponse) {
      throw new Error(
        `AI Competitor Insights failed (${usedModel}): ${lastError?.message || 'Unknown Gemini API error'}`
      );
    }

    const rawText =
      typeof rawResponse.text === 'string'
        ? rawResponse.text
        : rawResponse?.candidates?.[0]?.content?.parts?.[0]?.text || '';

    if (!rawText.trim()) {
      throw new Error('Gemini returned an empty response for Competitor Insights analysis.');
    }

    let parsedJson: unknown;
    try {
      parsedJson = parseJsonSafe(rawText);
    } catch (parseErr: any) {
      throw new Error(
        `Gemini returned malformed JSON for Competitor Insights: ${parseErr?.message || 'Parse failure'}`
      );
    }

    const validatedReport = validateCompetitorInsightsReport(parsedJson, benchmark, focusArea);
    const usage = rawResponse?.usageMetadata || {};
    const promptTokens = Number.isFinite(Number(usage.promptTokenCount))
      ? Number(usage.promptTokenCount)
      : null;
    const completionTokens = Number.isFinite(Number(usage.candidatesTokenCount))
      ? Number(usage.candidatesTokenCount)
      : null;
    const totalTokens = Number.isFinite(Number(usage.totalTokenCount))
      ? Number(usage.totalTokenCount)
      : promptTokens !== null || completionTokens !== null
        ? (promptTokens || 0) + (completionTokens || 0)
        : null;

    const envelope: CompetitorInsightsEnvelope = {
      id: requestId,
      restaurantId: params.restaurantId,
      focusArea,
      selectedCompetitorIds: params.competitors.map((c) => Number(c.id)),
      createdAt: new Date().toISOString(),
      dataFingerprint: fingerprint,
      report: validatedReport,
      execution: {
        requestId,
        model: usedModel,
        fallbackUsed,
        fallbackReason,
        attemptCount,
        cached: false,
        durationMs: Math.max(1, Date.now() - startedAt),
        promptTokens,
        completionTokens,
        totalTokens,
        estimatedCostUsd: estimateCostUsd(usedModel, promptTokens, completionTokens),
      },
    };

    this.store.reports.unshift(envelope);
    if (this.store.reports.length > 80) {
      this.store.reports = this.store.reports.slice(0, 80);
    }
    this.persistStore();

    return { benchmark, envelope };
  }
}

export const competitorInsightsAgent = new CompetitorInsightsAgentService();
