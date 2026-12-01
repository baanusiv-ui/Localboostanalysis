import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI, Type } from '@google/genai';
import {
  type DataSourceKey,
  type DeterministicDataIntelligencePayload,
  scrubPiiForGemini,
} from './data-intelligence-connectors.ts';
import { redactSensitiveText } from './ai-provider.ts';
import { executeAIRouterJson, shouldUseAIRouterForText } from './airouter-provider.ts';
import {
  SOCIAL_POST_CONTENT_TAGS,
  normalizeSocialPostContentTag,
  type SocialPostContentTag,
} from './social-intelligence-types.ts';

export type AnalyticsModuleType =
  | 'comprehensive'
  | 'executive'
  | 'marketing'
  | 'google_seo'
  | 'customer'
  | 'restaurant_growth'
  | 'competitor';

export type ScheduleCadence = 'daily' | 'weekly' | 'monthly';

export interface GeminiRecommendationItem {
  id?: string;
  priority: 'high' | 'medium' | 'low';
  category: string;
  finding: string;
  evidence: string;
  recommended_action: string;
  expected_impact: string;
  confidence: 'high' | 'medium' | 'low';
}

export interface GeminiAnalysisOutput {
  analysis_date: string;
  period: string;
  data_sources: string[];
  data_quality: {
    status: string;
    missing_data: string[];
    freshness: string;
  };
  executive_summary: string;
  key_findings: string[];
  growth_opportunities: string[];
  risks: string[];
  recommendations: GeminiRecommendationItem[];
  forecast: {
    available: boolean;
    assumptions: string[];
    prediction: string;
  };
}

export interface GeminiExecutionMetadata {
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
  module: AnalyticsModuleType;
  scheduleCadence: ScheduleCadence | null;
  periodKey: string | null;
}

export interface GeminiAnalysisEnvelope {
  id: string;
  restaurantId: number;
  module: AnalyticsModuleType;
  createdAt: string;
  scheduleCadence: ScheduleCadence | null;
  periodKey: string | null;
  dataFingerprint: string;
  result: GeminiAnalysisOutput;
  execution: GeminiExecutionMetadata;
}

export interface GeminiAnalystAnswer {
  id: string;
  restaurantId: number;
  question: string;
  period: string;
  dataSourcesUsed: string[];
  createdAt: string;
  answer: string;
  directMetricsCited: string[];
  evidence: string[];
  dataGaps: string[];
  recommendedActions: Array<{
    priority: 'high' | 'medium' | 'low';
    category: string;
    action: string;
    evidence: string;
    expectedImpact: string;
  }>;
  followUpQuestions: string[];
  execution: GeminiExecutionMetadata;
}

export interface RecommendationOutcomeRecord {
  recId: string;
  restaurantId: number;
  reportId: string;
  category: string;
  finding: string;
  recommendedAction: string;
  evidence: string;
  status: 'open' | 'queued_for_approval' | 'outcome_measured';
  approvalId: number | null;
  draftContentItemId: number | null;
  autonomousExecutionBlocked: true;
  createdAt: string;
  updatedAt: string;
  baselineSnapshot: {
    capturedAt: string;
    overallGrowthScore: number | null;
    websiteTrafficUsers: number | null;
    gbpTotalInteractions: number | null;
    metaTotalReach: number | null;
    customerAverageRating: number | null;
    customerSentimentPositivePct: number | null;
  };
  latestOutcome: {
    measuredAt: string;
    overallGrowthScoreDelta: number | null;
    websiteTrafficDelta: number | null;
    gbpInteractionsDelta: number | null;
    metaReachDelta: number | null;
    ratingDelta: number | null;
    summary: string;
  } | null;
}

export interface ScheduleRunLedgerEntry {
  key: string; // `${restaurantId}:${cadence}:${periodKey}`
  restaurantId: number;
  cadence: ScheduleCadence;
  periodKey: string;
  reportId: string;
  ranAt: string;
  status: 'completed' | 'failed';
  errorMessage: string | null;
}

export interface LocalEncryptedGa4CredentialRecord {
  restaurantId: number;
  propertyId: string;
  encryptedPayload: string | null;
  iv: string | null;
  authTag: string | null;
  hasAccessToken: boolean;
  status: 'connected' | 'disconnected' | 'error';
  lastSyncAt: string | null;
  lastProbeError: string | null;
  storageMode: 'firestore_and_local' | 'local_fallback' | 'env_fallback';
  updatedAt: string;
}

interface PersistedDataIntelligenceStore {
  reports: GeminiAnalysisEnvelope[];
  questions: GeminiAnalystAnswer[];
  outcomes: Record<string, RecommendationOutcomeRecord>;
  schedules: Record<string, ScheduleRunLedgerEntry>;
  ga4Credentials: Record<string, LocalEncryptedGa4CredentialRecord>;
}

const DEFAULT_PRIMARY_MODEL = 'gemini-4-hydrogen';
const DEFAULT_FALLBACK_MODEL = 'gemini-3.1-flash-lite';
const DEPRECATED_MODEL_RE = /^gemini-(1\.0|1\.5|2\.0|2\.5-pro-exp)/i;
const DEFAULT_CACHE_TTL_MS = 15 * 60 * 1000;
const STORE_PATH = path.resolve(process.cwd(), 'data', 'gemini-data-intelligence.json');

export interface GeminiAnalystModelConfig {
  primaryModel: string;
  fallbackModel: string;
  apiKeyConfigured: boolean;
  cacheTtlMs: number;
  maxRetries: number;
}

export function getGeminiAnalystModelConfig(): GeminiAnalystModelConfig {
  const rawPrimary = String(
    process.env.GEMINI_DATA_ANALYST_MODEL || process.env.GEMINI_MODEL || DEFAULT_PRIMARY_MODEL
  ).trim();
  const rawFallback = String(
    process.env.GEMINI_DATA_ANALYST_FALLBACK_MODEL || DEFAULT_FALLBACK_MODEL
  ).trim();

  const primaryModel =
    rawPrimary && !DEPRECATED_MODEL_RE.test(rawPrimary) ? rawPrimary : DEFAULT_PRIMARY_MODEL;
  const fallbackModel =
    rawFallback && !DEPRECATED_MODEL_RE.test(rawFallback) ? rawFallback : DEFAULT_FALLBACK_MODEL;

  const cacheTtlMs = Math.max(
    60_000,
    Number(process.env.GEMINI_DATA_ANALYST_CACHE_TTL_MS || DEFAULT_CACHE_TTL_MS) || DEFAULT_CACHE_TTL_MS
  );
  const maxRetries = Math.min(4, Math.max(1, Number(process.env.AI_MAX_RETRIES || 2) || 2));

  return {
    primaryModel,
    fallbackModel,
    apiKeyConfigured: shouldUseAIRouterForText() || Boolean((process.env.GEMINI_API_KEY || '').trim()),
    cacheTtlMs,
    maxRetries,
  };
}

export function computeSchedulePeriodKey(cadence: ScheduleCadence, now = new Date()): string {
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  if (cadence === 'daily') {
    return `${yyyy}-${mm}-${dd}`;
  }
  if (cadence === 'monthly') {
    return `${yyyy}-${mm}`;
  }
  // ISO week number (YYYY-Www)
  const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function makeScheduleDedupeKey(
  restaurantId: number,
  cadence: ScheduleCadence,
  periodKey: string
): string {
  return `${restaurantId}:${cadence}:${periodKey}`;
}

function loadStore(): PersistedDataIntelligenceStore {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
      return {
        reports: Array.isArray(parsed?.reports) ? parsed.reports : [],
        questions: Array.isArray(parsed?.questions) ? parsed.questions : [],
        outcomes: parsed?.outcomes && typeof parsed.outcomes === 'object' ? parsed.outcomes : {},
        schedules: parsed?.schedules && typeof parsed.schedules === 'object' ? parsed.schedules : {},
        ga4Credentials:
          parsed?.ga4Credentials && typeof parsed.ga4Credentials === 'object'
            ? parsed.ga4Credentials
            : {},
      };
    }
  } catch {
    // Fall back to empty store
  }
  return { reports: [], questions: [], outcomes: {}, schedules: {}, ga4Credentials: {} };
}

function saveStore(store: PersistedDataIntelligenceStore): void {
  try {
    const dir = path.dirname(STORE_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const trimmed: PersistedDataIntelligenceStore = {
      reports: store.reports.slice(0, 120),
      questions: store.questions.slice(0, 120),
      outcomes: store.outcomes,
      schedules: store.schedules,
      ga4Credentials: store.ga4Credentials || {},
    };
    fs.writeFileSync(STORE_PATH, JSON.stringify(trimmed, null, 2), 'utf8');
  } catch (err) {
    console.warn('[GeminiDataAnalyst] Failed to persist local store:', (err as any)?.message || err);
  }
}

const memoryCache = new Map<string, { expiresAt: number; envelope: GeminiAnalysisEnvelope }>();

function estimateGeminiCost(model: string, promptTokens: number | null, completionTokens: number | null): number {
  const p = promptTokens || 0;
  const c = completionTokens || 0;
  const isLite = /lite/i.test(model);
  const inputRate = isLite ? 0.0001 : 0.0003;
  const outputRate = isLite ? 0.0004 : 0.0012;
  return Number(((p / 1000) * inputRate + (c / 1000) * outputRate).toFixed(6));
}

const GEMINI_ANALYSIS_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    analysis_date: { type: Type.STRING },
    period: { type: Type.STRING },
    data_sources: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    data_quality: {
      type: Type.OBJECT,
      properties: {
        status: { type: Type.STRING },
        missing_data: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        freshness: { type: Type.STRING },
      },
      required: ['status', 'missing_data', 'freshness'],
    },
    executive_summary: { type: Type.STRING },
    key_findings: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    growth_opportunities: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    risks: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    recommendations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          priority: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
          category: { type: Type.STRING },
          finding: { type: Type.STRING },
          evidence: { type: Type.STRING },
          recommended_action: { type: Type.STRING },
          expected_impact: { type: Type.STRING },
          confidence: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
        },
        required: [
          'priority',
          'category',
          'finding',
          'evidence',
          'recommended_action',
          'expected_impact',
          'confidence',
        ],
      },
    },
    forecast: {
      type: Type.OBJECT,
      properties: {
        available: { type: Type.BOOLEAN },
        assumptions: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        prediction: { type: Type.STRING },
      },
      required: ['available', 'assumptions', 'prediction'],
    },
  },
  required: [
    'analysis_date',
    'period',
    'data_sources',
    'data_quality',
    'executive_summary',
    'key_findings',
    'growth_opportunities',
    'risks',
    'recommendations',
    'forecast',
  ],
};

const GEMINI_QA_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    answer: { type: Type.STRING },
    direct_metrics_cited: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    evidence: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    data_gaps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    recommended_actions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          priority: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
          category: { type: Type.STRING },
          action: { type: Type.STRING },
          evidence: { type: Type.STRING },
          expected_impact: { type: Type.STRING },
        },
        required: ['priority', 'category', 'action', 'evidence', 'expected_impact'],
      },
    },
    follow_up_questions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: [
    'answer',
    'direct_metrics_cited',
    'evidence',
    'data_gaps',
    'recommended_actions',
    'follow_up_questions',
  ],
};

/**
 * Strictly validates Gemini's JSON response against the mandatory Paanagam Intelligence analytical contract
 * before saving or returning to the frontend. Throws an explicit validation error if malformed.
 */
export function validateGeminiAnalysisOutput(raw: unknown): GeminiAnalysisOutput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Gemini analytical response must be a JSON object.');
  }
  const obj = raw as Record<string, any>;

  const requiredString = (val: unknown, field: string): string => {
    if (typeof val !== 'string' || !val.trim()) {
      throw new Error(`Invalid Gemini response: "${field}" must be a non-empty string.`);
    }
    return val.trim();
  };

  const stringList = (val: unknown, field: string): string[] => {
    if (!Array.isArray(val)) {
      throw new Error(`Invalid Gemini response: "${field}" must be an array.`);
    }
    return val.map((item) => String(item || '').trim()).filter(Boolean);
  };

  if (!obj.data_quality || typeof obj.data_quality !== 'object') {
    throw new Error('Invalid Gemini response: "data_quality" object is required.');
  }
  if (!obj.forecast || typeof obj.forecast !== 'object') {
    throw new Error('Invalid Gemini response: "forecast" object is required.');
  }
  if (typeof obj.forecast.available !== 'boolean') {
    throw new Error('Invalid Gemini response: "forecast.available" must be a boolean.');
  }
  if (!Array.isArray(obj.recommendations)) {
    throw new Error('Invalid Gemini response: "recommendations" must be an array.');
  }

  const normalizeLevel = (v: unknown): 'high' | 'medium' | 'low' => {
    const s = String(v || '').toLowerCase().trim();
    if (s === 'high' || s === 'medium' || s === 'low') return s;
    return 'medium';
  };

  const recommendations: GeminiRecommendationItem[] = obj.recommendations.map((r: any, idx: number) => {
    if (!r || typeof r !== 'object') {
      throw new Error(`Invalid Gemini response: recommendations[${idx}] must be an object.`);
    }
    const evidence = requiredString(r.evidence, `recommendations[${idx}].evidence`);
    return {
      id: typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `rec_${crypto.randomBytes(5).toString('hex')}`,
      priority: normalizeLevel(r.priority),
      category: requiredString(r.category, `recommendations[${idx}].category`),
      finding: requiredString(r.finding, `recommendations[${idx}].finding`),
      evidence,
      recommended_action: requiredString(r.recommended_action, `recommendations[${idx}].recommended_action`),
      expected_impact: requiredString(r.expected_impact, `recommendations[${idx}].expected_impact`),
      confidence: normalizeLevel(r.confidence),
    };
  });

  return {
    analysis_date: requiredString(obj.analysis_date, 'analysis_date'),
    period: requiredString(obj.period, 'period'),
    data_sources: stringList(obj.data_sources, 'data_sources'),
    data_quality: {
      status: requiredString(obj.data_quality.status, 'data_quality.status'),
      missing_data: stringList(obj.data_quality.missing_data, 'data_quality.missing_data'),
      freshness: requiredString(obj.data_quality.freshness, 'data_quality.freshness'),
    },
    executive_summary: requiredString(obj.executive_summary, 'executive_summary'),
    key_findings: stringList(obj.key_findings, 'key_findings'),
    growth_opportunities: stringList(obj.growth_opportunities, 'growth_opportunities'),
    risks: stringList(obj.risks, 'risks'),
    recommendations,
    forecast: {
      available: Boolean(obj.forecast.available),
      assumptions: stringList(obj.forecast.assumptions, 'forecast.assumptions'),
      prediction: String(obj.forecast.prediction || '').trim(),
    },
  };
}

function getModuleDirective(module: AnalyticsModuleType): string {
  switch (module) {
    case 'executive':
      return 'MODULE FOCUS: Executive Business Intelligence. Synthesize overall performance, cross-channel growth trends, top strengths & weaknesses, major business risks, growth opportunities, and top priority actions.';
    case 'marketing':
      return 'MODULE FOCUS: Marketing Intelligence. Analyze best-performing campaigns, top posts, best publishing times ONLY if bestPublishingTimeAnalysis.sufficientHistory is true, audience engagement, channel comparisons, and campaign ROI ONLY if campaignRoi.available is true.';
    case 'google_seo':
      return 'MODULE FOCUS: Google SEO Intelligence. Analyze organic traffic trends, search landing pages, website engagement, content performance, GBP visibility/completeness, and local SEO keyword opportunities using ONLY available data. CRITICAL: NEVER claim GA4 provides Google Search Console keyword impressions or rankings—state explicitly that Search Console is a separate integration.';
    case 'customer':
      return 'MODULE FOCUS: Customer Intelligence. Analyze review sentiment, common customer complaints, customer expectations, service quality trends, food quality feedback, repeated feedback patterns, and concrete operational improvements.';
    case 'restaurant_growth':
      return 'MODULE FOCUS: Restaurant Growth Intelligence. Analyze marketing effectiveness, customer acquisition trends, menu performance ONLY where verified POS data exists, growth opportunities, and customer retention indicators. CRITICAL: NEVER infer sales, profit, or food costs from website traffic.';
    case 'competitor':
      return 'MODULE FOCUS: Competitor Intelligence. Use ONLY verified competitor records present in the payload. Analyze positioning, rating/review gaps, content strategy, local keyword opportunities, and profile completeness. CRITICAL: NEVER invent competitor statistics.';
    default:
      return 'MODULE FOCUS: Comprehensive Paanagam Intelligence Business Intelligence across Executive, Marketing, Google SEO, Customer Reviews, Restaurant Growth, and Verified Competitor modules.';
  }
}

function buildCompactAggregatedInput(payload: DeterministicDataIntelligencePayload): Record<string, unknown> {
  // Paginated & bounded aggregate payload (never dumps raw PII or unbounded rows)
  return {
    restaurantName: payload.restaurantName,
    currency: payload.currency,
    analysisDate: payload.generatedAt,
    period: payload.dateWindow.label,
    priorPeriod: payload.dateWindow.priorLabel,
    selectedSources: payload.selectedSources,
    dataQuality: payload.dataQuality,
    verifiedKpis: payload.kpis,
    sourcesStatus: Object.fromEntries(
      payload.selectedSources.map((k) => [
        k,
        {
          connected: payload.sources[k].connected,
          status: payload.sources[k].status,
          lastSyncedAt: payload.sources[k].lastSyncedAt,
          missingPermissions: payload.sources[k].missingPermissions,
        },
      ])
    ),
    ga4: payload.selectedSources.includes('ga4')
      ? {
          connected: payload.ga4.connected,
          status: payload.ga4.status,
          searchConsoleConnected: false,
          current: payload.ga4.current,
          prior: payload.ga4.prior,
          deltas: payload.ga4.deltas,
          topLandingPages: payload.ga4.landingPages.slice(0, 8),
          trafficSources: payload.ga4.trafficSources.slice(0, 8),
        }
      : null,
    gbp: payload.selectedSources.includes('gbp')
      ? {
          connected: payload.gbp.connected,
          status: payload.gbp.status,
          placeName: payload.gbp.placeName,
          completenessScore: payload.gbp.completenessScore,
          averageRating: payload.gbp.averageRating,
          totalReviews: payload.gbp.totalReviews,
          current: payload.gbp.current,
          prior: payload.gbp.prior,
          deltas: payload.gbp.deltas,
          missingAuditChecks: payload.gbp.missingAuditChecks,
        }
      : null,
    meta: payload.selectedSources.includes('meta')
      ? {
          connected: payload.meta.connected,
          status: payload.meta.status,
          facebook: payload.meta.facebook,
          instagram: payload.meta.instagram,
          topPosts: payload.meta.topPosts.slice(0, 6),
          missingPermissions: payload.meta.missingPermissions,
        }
      : null,
    reviews: payload.selectedSources.includes('reviews')
      ? {
          totalReviews: payload.reviews.totalReviews,
          periodReviewCount: payload.reviews.periodReviewCount,
          priorPeriodReviewCount: payload.reviews.priorPeriodReviewCount,
          averageRating: payload.reviews.averageRating,
          periodAverageRating: payload.reviews.periodAverageRating,
          ratingDelta: payload.reviews.ratingDelta,
          sentimentBreakdown: payload.reviews.sentimentBreakdown,
          complaintCount: payload.reviews.complaintCount,
          complaintRatePct: payload.reviews.complaintRatePct,
          replyRatePct: payload.reviews.replyRatePct,
          topComplaints: payload.reviews.topComplaints,
          topPositiveThemes: payload.reviews.topPositiveThemes,
          serviceIssueCount: payload.reviews.serviceIssueCount,
          foodQualityIssueCount: payload.reviews.foodQualityIssueCount,
          anonymizedExcerpts: payload.reviews.anonymizedExcerpts.slice(0, 12),
        }
      : null,
    internal: payload.selectedSources.includes('internal') ? payload.internal : null,
    competitors: payload.selectedSources.includes('competitors') ? payload.competitors : null,
  };
}

export interface GeminiInvokerLike {
  generateJson(params: {
    model: string;
    systemInstruction: string;
    prompt: string;
    responseSchema: Record<string, any>;
  }): Promise<{
    parsed: any;
    promptTokens: number | null;
    completionTokens: number | null;
    totalTokens: number | null;
    model?: string;
  }>;
}

class LiveGoogleGenAiInvoker implements GeminiInvokerLike {
  async generateJson(params: {
    model: string;
    systemInstruction: string;
    prompt: string;
    responseSchema: Record<string, any>;
  }): Promise<{
    parsed: any;
    promptTokens: number | null;
    completionTokens: number | null;
    totalTokens: number | null;
    model?: string;
  }> {
    if (shouldUseAIRouterForText()) {
      const schemaKeys = Object.keys(params.responseSchema?.properties || {});
      const schemaHint =
        schemaKeys.length > 0
          ? `\nReturn valid JSON with exact top-level keys: ${schemaKeys.join(', ')}.`
          : '\nReturn valid JSON only.';
      const res = await executeAIRouterJson<any>({
        systemPrompt: `${params.systemInstruction}${schemaHint}`,
        userPrompt: params.prompt,
        temperature: 0.25,
        maxTokens: 2048,
      });
      return {
        parsed: res.parsed,
        promptTokens: res.usage.promptTokens || null,
        completionTokens: res.usage.completionTokens || null,
        totalTokens: res.usage.totalTokens || null,
        model: `airouter/${res.model}`,
      };
    }

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      const err: any = new Error(
        'AIROUTER_API_KEY / GEMINI_API_KEY is not configured on the backend server. Configure AIROUTER_API_KEY in server environment variables to run AI Data Analysis.'
      );
      err.status = 503;
      err.code = 'GEMINI_NOT_CONFIGURED';
      throw err;
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const response = await ai.models.generateContent({
      model: params.model,
      contents: params.prompt,
      config: {
        systemInstruction: params.systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: params.responseSchema as any,
      },
    });

    const rawText = (response.text || '').trim();
    if (!rawText) {
      throw new Error(`Gemini model ${params.model} returned an empty response.`);
    }

    const parsed = JSON.parse(rawText);
    const usage = (response as any).usageMetadata || {};
    return {
      parsed,
      promptTokens: typeof usage.promptTokenCount === 'number' ? usage.promptTokenCount : null,
      completionTokens: typeof usage.candidatesTokenCount === 'number' ? usage.candidatesTokenCount : null,
      totalTokens: typeof usage.totalTokenCount === 'number' ? usage.totalTokenCount : null,
    };
  }
}

function isRetryableGeminiError(err: any): boolean {
  const status = Number(err?.status || err?.statusCode || 0);
  const msg = String(err?.message || '').toLowerCase();
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) return true;
  if (/rate.?limit|quota|resource_exhausted|overloaded|temporarily|timeout|econnreset/i.test(msg)) {
    return true;
  }
  return false;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export class GeminiDataAnalystService {
  private invoker: GeminiInvokerLike;
  private schedulerTimer: NodeJS.Timeout | null = null;

  constructor(invoker?: GeminiInvokerLike) {
    this.invoker = invoker || new LiveGoogleGenAiInvoker();
  }

  private async invokeWithRetryAndFallback(params: {
    systemInstruction: string;
    prompt: string;
    responseSchema: Record<string, any>;
    module: AnalyticsModuleType;
    scheduleCadence?: ScheduleCadence | null;
    periodKey?: string | null;
  }): Promise<{ parsed: any; execution: GeminiExecutionMetadata }> {
    const cfg = getGeminiAnalystModelConfig();
    const requestId = `gda_${crypto.randomBytes(6).toString('hex')}`;
    const startMs = Date.now();
    const modelsToTry =
      cfg.fallbackModel && cfg.fallbackModel !== cfg.primaryModel
        ? [cfg.primaryModel, cfg.fallbackModel]
        : [cfg.primaryModel];

    let attemptCount = 0;
    let fallbackUsed = false;
    let fallbackReason: string | null = null;
    let lastError: any = null;

    for (let mIdx = 0; mIdx < modelsToTry.length; mIdx += 1) {
      const model = modelsToTry[mIdx];
      if (mIdx > 0) {
        fallbackUsed = true;
      }

      for (let retry = 0; retry <= cfg.maxRetries; retry += 1) {
        attemptCount += 1;
        try {
          const out = await this.invoker.generateJson({
            model,
            systemInstruction: params.systemInstruction,
            prompt: params.prompt,
            responseSchema: params.responseSchema,
          });
          const durationMs = Date.now() - startMs;
          const resolvedModel = out.model || model;
          return {
            parsed: out.parsed,
            execution: {
              requestId,
              model: resolvedModel,
              fallbackUsed,
              fallbackReason,
              attemptCount,
              cached: false,
              durationMs,
              promptTokens: out.promptTokens,
              completionTokens: out.completionTokens,
              totalTokens: out.totalTokens,
              estimatedCostUsd: estimateGeminiCost(resolvedModel, out.promptTokens, out.completionTokens),
              module: params.module,
              scheduleCadence: params.scheduleCadence || null,
              periodKey: params.periodKey || null,
            },
          };
        } catch (err: any) {
          lastError = err;
          if (err?.code === 'GEMINI_NOT_CONFIGURED') {
            throw err;
          }
          const retryable = isRetryableGeminiError(err);
          if (retryable && retry < cfg.maxRetries) {
            await sleep(Math.min(4000, 400 * 2 ** retry));
            continue;
          }
          fallbackReason = redactSensitiveText(String(err?.message || 'Primary model error')).slice(0, 240);
          break;
        }
      }
    }

    const finalMsg = redactSensitiveText(
      String(lastError?.message || 'Gemini Data Analyst request failed across primary and fallback models.')
    );
    const wrapped: any = new Error(finalMsg);
    wrapped.status = Number(lastError?.status || 502);
    wrapped.code = lastError?.code || 'GEMINI_ANALYSIS_FAILED';
    throw wrapped;
  }

  /**
   * Executes Steps 5–8 of the 10-step Paanagam Intelligence Data Analysis Workflow:
   * Sends aggregated, PII-scrubbed deterministic data to Gemini, validates strict JSON output,
   * caches by fingerprint, and saves to local store (caller mirrors to Firestore aiAnalysisHistory).
   */
  async runAnalysis(params: {
    payload: DeterministicDataIntelligencePayload;
    module: AnalyticsModuleType;
    forceRefresh?: boolean;
    scheduleCadence?: ScheduleCadence | null;
    periodKey?: string | null;
  }): Promise<GeminiAnalysisEnvelope> {
    const { payload, module, forceRefresh = false, scheduleCadence = null, periodKey = null } = params;
    const cfg = getGeminiAnalystModelConfig();
    const cacheKey = `${payload.restaurantId}:${module}:${payload.dataFingerprint}`;

    if (!forceRefresh) {
      const hit = memoryCache.get(cacheKey);
      if (hit && hit.expiresAt > Date.now()) {
        return {
          ...hit.envelope,
          execution: {
            ...hit.envelope.execution,
            cached: true,
          },
        };
      }
    }

    const compactData = buildCompactAggregatedInput(payload);
    const systemInstruction = [
      'You are Paanagam Intelligence Gemini Data Analyst, a strict evidence-based restaurant business intelligence analyst.',
      'NON-NEGOTIABLE INTEGRITY RULES:',
      '1. NEVER fabricate, estimate, or invent missing metrics. If a source is disconnected or null, list it under data_quality.missing_data and state clearly that it is unavailable.',
      '2. NEVER claim Google Analytics 4 (GA4) provides Google Search Console keyword impressions or rankings.',
      '3. NEVER infer restaurant sales, revenue, profit, or food cost from website traffic or social reach.',
      '4. NEVER invent competitor statistics; reference ONLY competitors present in the verified input.',
      '5. NEVER recommend autonomous publishing or unapproved spending; every action requires explicit owner approval.',
      '6. EVERY recommendation MUST include specific concrete evidence citing real numbers or verified states from the input JSON.',
      '7. Set forecast.available=false unless there is sufficient historical time-series data in the input to make a grounded projection; when false, explain what historical data is missing.',
      '8. Clearly distinguish measured metrics from AI interpretation.',
      getModuleDirective(module),
    ].join('\n');

    const prompt = [
      `Analyze the following verified, deterministic Paanagam Intelligence data snapshot for "${payload.restaurantName}".`,
      `Reporting period: ${payload.dateWindow.label} (Prior comparison: ${payload.dateWindow.priorLabel}).`,
      `Return ONLY valid JSON matching the required responseSchema. Use analysis_date="${payload.generatedAt}" and period="${payload.dateWindow.label}".`,
      '',
      'DETERMINISTIC AGGREGATED PAYLOAD:',
      JSON.stringify(compactData),
    ].join('\n');

    const { parsed, execution } = await this.invokeWithRetryAndFallback({
      systemInstruction,
      prompt,
      responseSchema: GEMINI_ANALYSIS_RESPONSE_SCHEMA,
      module,
      scheduleCadence,
      periodKey,
    });

    const validated = validateGeminiAnalysisOutput(parsed);
    // Guarantee deterministic metadata alignment
    validated.analysis_date = payload.generatedAt;
    validated.period = payload.dateWindow.label;
    if (validated.data_sources.length === 0) {
      validated.data_sources = payload.selectedSources
        .filter((k) => payload.sources[k].connected)
        .map((k) => payload.sources[k].label);
    }

    const envelope: GeminiAnalysisEnvelope = {
      id: `rep_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      restaurantId: payload.restaurantId,
      module,
      createdAt: new Date().toISOString(),
      scheduleCadence,
      periodKey,
      dataFingerprint: payload.dataFingerprint,
      result: validated,
      execution,
    };

    memoryCache.set(cacheKey, {
      expiresAt: Date.now() + cfg.cacheTtlMs,
      envelope,
    });

    const store = loadStore();
    store.reports.unshift(envelope);
    for (const rec of validated.recommendations) {
      const recId = rec.id || `rec_${crypto.randomBytes(5).toString('hex')}`;
      rec.id = recId;
      store.outcomes[recId] = {
        recId,
        restaurantId: payload.restaurantId,
        reportId: envelope.id,
        category: rec.category,
        finding: rec.finding,
        recommendedAction: rec.recommended_action,
        evidence: rec.evidence,
        status: 'open',
        approvalId: null,
        draftContentItemId: null,
        autonomousExecutionBlocked: true,
        createdAt: envelope.createdAt,
        updatedAt: envelope.createdAt,
        baselineSnapshot: {
          capturedAt: payload.generatedAt,
          overallGrowthScore: payload.kpis.overallGrowthScore,
          websiteTrafficUsers: payload.kpis.websiteTrafficUsers,
          gbpTotalInteractions: payload.kpis.gbpTotalInteractions,
          metaTotalReach: payload.kpis.metaTotalReach,
          customerAverageRating: payload.kpis.customerAverageRating,
          customerSentimentPositivePct: payload.kpis.customerSentimentPositivePct,
        },
        latestOutcome: null,
      };
    }
    saveStore(store);

    return envelope;
  }

  /**
   * Interactive AI Data Analyst Q&A grounded exclusively in real connected data for the selected date range & sources.
   */
  async askQuestion(params: {
    payload: DeterministicDataIntelligencePayload;
    question: string;
  }): Promise<GeminiAnalystAnswer> {
    const cleanQuestion = scrubPiiForGemini(params.question).slice(0, 800);
    if (!cleanQuestion) {
      throw new Error('Enter a question for the Gemini Data Analyst.');
    }

    const compactData = buildCompactAggregatedInput(params.payload);
    const systemInstruction = [
      'You are Paanagam Intelligence Interactive AI Data Analyst.',
      'Answer the restaurant owner\'s question using ONLY the verified deterministic metrics provided in the input JSON.',
      'RULES:',
      '- Never fabricate metrics or guess unavailable numbers.',
      '- If required data (e.g., GA4, Meta insights, POS sales, Search Console) is missing or pending permissions, state that explicitly in both "answer" and "data_gaps".',
      '- Never infer sales, profit, or food costs from website traffic.',
      '- Never claim GA4 supplies Google Search Console keyword impressions/rankings.',
      '- Cite exact measured figures in "direct_metrics_cited" and "evidence".',
      '- Any proposed action requires explicit owner approval; never claim an action was published or executed.',
    ].join('\n');

    const prompt = [
      `OWNER QUESTION: ${cleanQuestion}`,
      `REPORTING PERIOD: ${params.payload.dateWindow.label} (Prior: ${params.payload.dateWindow.priorLabel})`,
      '',
      'VERIFIED DATA SNAPSHOT:',
      JSON.stringify(compactData),
    ].join('\n');

    const { parsed, execution } = await this.invokeWithRetryAndFallback({
      systemInstruction,
      prompt,
      responseSchema: GEMINI_QA_RESPONSE_SCHEMA,
      module: 'comprehensive',
    });

    const answerRecord: GeminiAnalystAnswer = {
      id: `qa_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      restaurantId: params.payload.restaurantId,
      question: cleanQuestion,
      period: params.payload.dateWindow.label,
      dataSourcesUsed: params.payload.selectedSources
        .filter((k) => params.payload.sources[k].connected)
        .map((k) => params.payload.sources[k].label),
      createdAt: new Date().toISOString(),
      answer: String(parsed?.answer || '').trim(),
      directMetricsCited: Array.isArray(parsed?.direct_metrics_cited)
        ? parsed.direct_metrics_cited.map(String).filter(Boolean)
        : [],
      evidence: Array.isArray(parsed?.evidence) ? parsed.evidence.map(String).filter(Boolean) : [],
      dataGaps: Array.isArray(parsed?.data_gaps) ? parsed.data_gaps.map(String).filter(Boolean) : [],
      recommendedActions: Array.isArray(parsed?.recommended_actions)
        ? parsed.recommended_actions.map((a: any) => ({
            priority:
              a?.priority === 'high' || a?.priority === 'medium' || a?.priority === 'low'
                ? a.priority
                : 'medium',
            category: String(a?.category || 'General'),
            action: String(a?.action || ''),
            evidence: String(a?.evidence || ''),
            expectedImpact: String(a?.expected_impact || ''),
          }))
        : [],
      followUpQuestions: Array.isArray(parsed?.follow_up_questions)
        ? parsed.follow_up_questions.map(String).filter(Boolean).slice(0, 4)
        : [],
      execution,
    };

    if (!answerRecord.answer) {
      throw new Error('Gemini Analyst returned an empty answer.');
    }

    const store = loadStore();
    store.questions.unshift(answerRecord);
    saveStore(store);
    return answerRecord;
  }

  /**
   * Deduplicated scheduled analysis execution (Daily / Weekly / Monthly).
   * Prevents duplicate reports within the same reporting period.
   */
  async runScheduledIfDue(params: {
    restaurantId: number;
    cadence: ScheduleCadence;
    payload: DeterministicDataIntelligencePayload;
    now?: Date;
  }): Promise<{
    ran: boolean;
    deduplicated: boolean;
    periodKey: string;
    entry: ScheduleRunLedgerEntry;
    report: GeminiAnalysisEnvelope | null;
  }> {
    const periodKey = computeSchedulePeriodKey(params.cadence, params.now || new Date());
    const key = makeScheduleDedupeKey(params.restaurantId, params.cadence, periodKey);
    const store = loadStore();

    const existing = store.schedules[key];
    if (existing && existing.status === 'completed') {
      const existingReport =
        store.reports.find((r) => r.id === existing.reportId) || null;
      return {
        ran: false,
        deduplicated: true,
        periodKey,
        entry: existing,
        report: existingReport,
      };
    }

    const moduleForCadence: AnalyticsModuleType =
      params.cadence === 'daily'
        ? 'executive'
        : params.cadence === 'weekly'
          ? 'restaurant_growth'
          : 'comprehensive';

    const report = await this.runAnalysis({
      payload: params.payload,
      module: moduleForCadence,
      scheduleCadence: params.cadence,
      periodKey,
    });

    const entry: ScheduleRunLedgerEntry = {
      key,
      restaurantId: params.restaurantId,
      cadence: params.cadence,
      periodKey,
      reportId: report.id,
      ranAt: new Date().toISOString(),
      status: 'completed',
      errorMessage: null,
    };

    const freshStore = loadStore();
    freshStore.schedules[key] = entry;
    saveStore(freshStore);

    return {
      ran: true,
      deduplicated: false,
      periodKey,
      entry,
      report,
    };
  }

  getHistory(restaurantId: number): {
    reports: GeminiAnalysisEnvelope[];
    questions: GeminiAnalystAnswer[];
    outcomes: RecommendationOutcomeRecord[];
    schedules: ScheduleRunLedgerEntry[];
  } {
    const store = loadStore();
    return {
      reports: store.reports.filter((r) => r.restaurantId === restaurantId).slice(0, 30),
      questions: store.questions.filter((q) => q.restaurantId === restaurantId).slice(0, 30),
      outcomes: Object.values(store.outcomes)
        .filter((o) => o.restaurantId === restaurantId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      schedules: Object.values(store.schedules)
        .filter((s) => s.restaurantId === restaurantId)
        .sort((a, b) => b.ranAt.localeCompare(a.ranAt)),
    };
  }

  markRecommendationQueuedForApproval(params: {
    restaurantId: number;
    recId: string;
    reportId: string;
    category: string;
    finding: string;
    recommendedAction: string;
    evidence: string;
    approvalId: number;
    draftContentItemId: number | null;
    baselineKpis: DeterministicDataIntelligencePayload['kpis'];
    capturedAt: string;
  }): RecommendationOutcomeRecord {
    const store = loadStore();
    const existing = store.outcomes[params.recId];
    const nowIso = new Date().toISOString();
    const record: RecommendationOutcomeRecord = {
      recId: params.recId,
      restaurantId: params.restaurantId,
      reportId: params.reportId,
      category: params.category,
      finding: params.finding,
      recommendedAction: params.recommendedAction,
      evidence: params.evidence,
      status: 'queued_for_approval',
      approvalId: params.approvalId,
      draftContentItemId: params.draftContentItemId,
      autonomousExecutionBlocked: true,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
      baselineSnapshot: existing?.baselineSnapshot || {
        capturedAt: params.capturedAt,
        overallGrowthScore: params.baselineKpis.overallGrowthScore,
        websiteTrafficUsers: params.baselineKpis.websiteTrafficUsers,
        gbpTotalInteractions: params.baselineKpis.gbpTotalInteractions,
        metaTotalReach: params.baselineKpis.metaTotalReach,
        customerAverageRating: params.baselineKpis.customerAverageRating,
        customerSentimentPositivePct: params.baselineKpis.customerSentimentPositivePct,
      },
      latestOutcome: existing?.latestOutcome || null,
    };
    store.outcomes[params.recId] = record;
    saveStore(store);
    return record;
  }

  trackRecommendationOutcome(params: {
    restaurantId: number;
    recId: string;
    currentPayload: DeterministicDataIntelligencePayload;
  }): RecommendationOutcomeRecord | null {
    const store = loadStore();
    const existing = store.outcomes[params.recId];
    if (!existing || existing.restaurantId !== params.restaurantId) {
      return null;
    }

    const diff = (curr: number | null, base: number | null): number | null => {
      if (curr === null || base === null) return null;
      return Number((curr - base).toFixed(2));
    };

    const overallGrowthScoreDelta = diff(
      params.currentPayload.kpis.overallGrowthScore,
      existing.baselineSnapshot.overallGrowthScore
    );
    const websiteTrafficDelta = diff(
      params.currentPayload.kpis.websiteTrafficUsers,
      existing.baselineSnapshot.websiteTrafficUsers
    );
    const gbpInteractionsDelta = diff(
      params.currentPayload.kpis.gbpTotalInteractions,
      existing.baselineSnapshot.gbpTotalInteractions
    );
    const metaReachDelta = diff(
      params.currentPayload.kpis.metaTotalReach,
      existing.baselineSnapshot.metaTotalReach
    );
    const ratingDelta = diff(
      params.currentPayload.kpis.customerAverageRating,
      existing.baselineSnapshot.customerAverageRating
    );

    const parts: string[] = [];
    if (overallGrowthScoreDelta !== null) parts.push(`Growth Score ${overallGrowthScoreDelta >= 0 ? '+' : ''}${overallGrowthScoreDelta}`);
    if (websiteTrafficDelta !== null) parts.push(`GA4 Users ${websiteTrafficDelta >= 0 ? '+' : ''}${websiteTrafficDelta}`);
    if (gbpInteractionsDelta !== null) parts.push(`GBP Interactions ${gbpInteractionsDelta >= 0 ? '+' : ''}${gbpInteractionsDelta}`);
    if (metaReachDelta !== null) parts.push(`Meta Reach ${metaReachDelta >= 0 ? '+' : ''}${metaReachDelta}`);
    if (ratingDelta !== null) parts.push(`Avg Rating ${ratingDelta >= 0 ? '+' : ''}${ratingDelta}`);

    existing.status = 'outcome_measured';
    existing.updatedAt = new Date().toISOString();
    existing.latestOutcome = {
      measuredAt: params.currentPayload.generatedAt,
      overallGrowthScoreDelta,
      websiteTrafficDelta,
      gbpInteractionsDelta,
      metaReachDelta,
      ratingDelta,
      summary:
        parts.length > 0
          ? `Measured delta vs baseline (${existing.baselineSnapshot.capturedAt.slice(0, 10)}): ${parts.join(' · ')}`
          : 'Re-checked against latest snapshot; awaiting newly synced metrics to quantify delta.',
    };

    store.outcomes[params.recId] = existing;
    saveStore(store);
    return existing;
  }

  getLocalEncryptedGa4Config(
    restaurantId: number
  ): LocalEncryptedGa4CredentialRecord | null {
    const store = loadStore();
    return store.ga4Credentials[String(restaurantId)] || null;
  }

  saveLocalEncryptedGa4Config(
    record: LocalEncryptedGa4CredentialRecord
  ): LocalEncryptedGa4CredentialRecord {
    const store = loadStore();
    store.ga4Credentials[String(record.restaurantId)] = record;
    saveStore(store);
    return record;
  }

  clearLocalEncryptedGa4Config(restaurantId: number): void {
    const store = loadStore();
    if (store.ga4Credentials[String(restaurantId)]) {
      delete store.ga4Credentials[String(restaurantId)];
      saveStore(store);
    }
  }

  /**
   * Gemini AI Analyst — Suggest engagement-focused, on-brand comment responses
   * grounded in post content, platform metrics/alerts, brand voice, and comment sentiment.
   */
  async suggestSocialPostReplies(params: {
    restaurantName: string;
    brandVoice?: string;
    platform: 'facebook' | 'instagram' | 'google_business';
    postType: string;
    postCaption: string;
    contentType?: SocialPostContentTag | null;
    metricsSummary?: {
      likes: number | null;
      comments: number | null;
      shares: number | null;
      engagementRate: number | null;
      alertHeadline?: string | null;
    };
    sentimentSummary?: {
      totalComments: number;
      positive: number;
      negative: number;
      neutral: number;
      mixed: number;
      recentThemes: string[];
    };
    targetComment?: {
      authorName: string;
      message: string;
      detectedLanguage: string;
      sentiment?: string | null;
      intents?: string[];
    } | null;
  }): Promise<{
    detectedLanguage: 'en' | 'ta' | 'tanglish' | 'mixed';
    engagementGoal: string;
    escalationWarning: string | null;
    suggestions: Array<{
      label: string;
      tone: 'Friendly' | 'Warm and personal' | 'Professional';
      replyText: string;
      whyItWorks: string;
      callToAction: string;
    }>;
    execution: GeminiExecutionMetadata;
  }> {
    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        detectedLanguage: { type: Type.STRING },
        engagementGoal: { type: Type.STRING },
        escalationWarning: { type: Type.STRING },
        suggestions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              label: { type: Type.STRING },
              tone: { type: Type.STRING },
              replyText: { type: Type.STRING },
              whyItWorks: { type: Type.STRING },
              callToAction: { type: Type.STRING },
            },
            required: ['label', 'tone', 'replyText', 'whyItWorks', 'callToAction'],
          },
        },
      },
      required: ['detectedLanguage', 'engagementGoal', 'suggestions'],
    };

    const systemInstruction = [
      'You are the Paanagam Intelligence Gemini AI Analyst and restaurant social media strategist.',
      'Generate exactly 3 distinct, engagement-focused, on-brand comment responses tailored to the restaurant post content, platform norms, engagement metrics, and customer sentiment.',
      'Rules:',
      '1. Match the customer language naturally when replying to a specific comment (English, Tamil script, Tanglish, or Tamil+English mixed). For general post-level responses, match the post caption language.',
      '2. Each suggestion must be concise (1–3 sentences), authentic, warm, and spark further replies or footfall (e.g., open-ended food question, signature item mention, or gracious hospitality follow-up).',
      '3. NEVER invent discounts, freebies, or menu claims that are not present in the post caption.',
      '4. If negative sentiment or a serious complaint is detected, set escalationWarning with clear owner follow-up advice and keep responses empathetic, non-defensive, and solution-oriented.',
      '5. For tone, use strictly one of: "Friendly", "Warm and personal", or "Professional".',
      '6. For detectedLanguage, use strictly one of: "en", "ta", "tanglish", or "mixed".',
      '7. Return valid JSON matching the schema.',
    ].join('\n');

    const prompt = JSON.stringify({
      restaurantName: params.restaurantName,
      brandVoice: params.brandVoice || 'Warm, authentic, hospitality-first local restaurant voice',
      platform: params.platform,
      postType: params.postType,
      contentType: params.contentType || null,
      postCaption: redactSensitiveText(String(params.postCaption || '').slice(0, 1500)),
      metricsSummary: params.metricsSummary || null,
      sentimentSummary: params.sentimentSummary || null,
      targetComment: params.targetComment
        ? {
            authorName: params.targetComment.authorName,
            message: redactSensitiveText(String(params.targetComment.message || '').slice(0, 1000)),
            detectedLanguage: params.targetComment.detectedLanguage,
            sentiment: params.targetComment.sentiment || null,
            intents: params.targetComment.intents || [],
          }
        : null,
      mode: params.targetComment
        ? 'direct_comment_reply'
        : 'post_engagement_comment_or_pinned_prompt',
    });

    const { parsed, execution } = await this.invokeWithRetryAndFallback({
      systemInstruction,
      prompt,
      responseSchema,
      module: 'marketing',
    });

    const rawLang = String(parsed?.detectedLanguage || '').trim().toLowerCase();
    const detectedLanguage: 'en' | 'ta' | 'tanglish' | 'mixed' =
      rawLang === 'ta' || rawLang === 'tanglish' || rawLang === 'mixed' ? rawLang : 'en';

    const rawSuggestions = Array.isArray(parsed?.suggestions) ? parsed.suggestions : [];
    const suggestions = rawSuggestions
      .filter((s: any) => s && typeof s.replyText === 'string' && s.replyText.trim().length > 0)
      .slice(0, 3)
      .map((s: any, idx: number) => {
        const rawTone = String(s.tone || '').trim();
        const tone: 'Friendly' | 'Warm and personal' | 'Professional' =
          rawTone === 'Friendly' || rawTone === 'Professional'
            ? rawTone
            : 'Warm and personal';
        return {
          label: String(s.label || `Option ${idx + 1}`).trim().slice(0, 48),
          tone,
          replyText: String(s.replyText).trim(),
          whyItWorks: String(s.whyItWorks || '').trim().slice(0, 220),
          callToAction: String(s.callToAction || '').trim().slice(0, 120),
        };
      });

    if (suggestions.length === 0) {
      throw new Error('Gemini AI Analyst did not return any reply suggestions.');
    }

    const escWarn = String(parsed?.escalationWarning || '').trim();
    return {
      detectedLanguage,
      engagementGoal: String(
        parsed?.engagementGoal || 'Drive authentic conversation and repeat visits.'
      ).trim(),
      escalationWarning: escWarn.length > 0 ? escWarn : null,
      suggestions,
      execution,
    };
  }

  /**
   * Gemini AI Classifier — Automatically classifies social posts into standardized
   * content categories (e.g., 'Promo', 'Behind-the-scenes', 'Community') in batches.
   */
  async classifySocialPostContentTags(params: {
    restaurantName: string;
    posts: Array<{
      postId: number;
      platform: string;
      postType: string;
      caption: string;
    }>;
  }): Promise<{
    classifications: Array<{
      postId: number;
      primaryTag: SocialPostContentTag;
      tags: SocialPostContentTag[];
      confidence: number;
      rationale: string;
    }>;
    execution: GeminiExecutionMetadata | null;
  }> {
    if (params.posts.length === 0) {
      return { classifications: [], execution: null };
    }

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        results: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              postId: { type: Type.INTEGER },
              primaryTag: { type: Type.STRING },
              secondaryTag: { type: Type.STRING },
              confidence: { type: Type.INTEGER },
              rationale: { type: Type.STRING },
            },
            required: ['postId', 'primaryTag', 'confidence', 'rationale'],
          },
        },
      },
      required: ['results'],
    };

    const systemInstruction = [
      'You are an automated social media content classifier for a local restaurant.',
      `Classify each post strictly into one primaryTag from this exact taxonomy: ${SOCIAL_POST_CONTENT_TAGS.join(', ')}.`,
      'Taxonomy definitions:',
      '- "Promo": Discounts, combo deals, limited-time offers, launch specials, pricing pushes, or explicit promotional CTAs.',
      '- "Behind-the-scenes": Kitchen preparation, chef craft, cooking process, ingredient sourcing, team moments, or day-in-the-life reels.',
      '- "Community": Local culture, polls/questions, customer shoutouts, family moments, neighborhood events, or conversational posts.',
      '- "Menu Showcase": Highlighting a specific dish, beverage, flavor, aroma, or signature menu item without an explicit discount promo.',
      '- "Seasonal & Festival": Holiday greetings, festival menus (Pongal, Diwali, Christmas, summer coolers, monsoon specials), or weekend occasions.',
      '- "Customer Proof": Reposted guest reviews, star ratings, testimonials, or customer visit milestones.',
      '- "Announcement": Hours updates, branch news, event schedules, catering availability, or general Google Updates.',
      'Optionally include a distinct secondaryTag from the same exact taxonomy (or empty string if none applies).',
      'Return confidence as an integer 50-100 and a short 1-sentence rationale.',
    ].join('\n');

    const classifications: Array<{
      postId: number;
      primaryTag: SocialPostContentTag;
      tags: SocialPostContentTag[];
      confidence: number;
      rationale: string;
    }> = [];
    let lastExecution: GeminiExecutionMetadata | null = null;

    const batchSize = 20;
    for (let i = 0; i < params.posts.length; i += batchSize) {
      const batch = params.posts.slice(i, i + batchSize);
      const prompt = JSON.stringify({
        restaurantName: params.restaurantName,
        allowedTags: SOCIAL_POST_CONTENT_TAGS,
        posts: batch.map((p) => ({
          postId: p.postId,
          platform: p.platform,
          postType: p.postType,
          caption: redactSensitiveText(String(p.caption || '').slice(0, 600)),
        })),
      });

      const { parsed, execution } = await this.invokeWithRetryAndFallback({
        systemInstruction,
        prompt,
        responseSchema,
        module: 'marketing',
      });
      lastExecution = execution;

      const rawResults = Array.isArray(parsed?.results) ? parsed.results : [];
      const byId = new Map<number, any>(rawResults.map((r: any) => [Number(r.postId), r]));

      for (const p of batch) {
        const row = byId.get(p.postId);
        if (!row) continue;
        const primary = normalizeSocialPostContentTag(row.primaryTag) || 'Menu Showcase';
        const secondary = normalizeSocialPostContentTag(row.secondaryTag);
        const tags: SocialPostContentTag[] =
          secondary && secondary !== primary ? [primary, secondary] : [primary];
        const rawConf = Number(row.confidence);
        const confidence = Number.isFinite(rawConf)
          ? Math.max(50, Math.min(100, Math.round(rawConf)))
          : 82;
        classifications.push({
          postId: p.postId,
          primaryTag: primary,
          tags,
          confidence,
          rationale: String(row.rationale || '').trim().slice(0, 180),
        });
      }
    }

    return { classifications, execution: lastExecution };
  }

  /**
   * Gemini AI — Suggest relevant English & Tamil (தமிழ்) WhatsApp auto-reply trigger
   * keywords based on the automated response body, rule title, and category.
   */
  async suggestAutoReplyKeywords(params: {
    restaurantName: string;
    replyBody: string;
    title?: string;
    category?: string;
    matchType?: string;
    language?: 'en' | 'ta' | 'bilingual';
    existingKeywords?: string[];
  }): Promise<{
    englishKeywords: string[];
    tamilKeywords: string[];
    combinedKeywords: string[];
    rationale: string;
    execution: GeminiExecutionMetadata;
  }> {
    const cleanBody = String(params.replyBody || '').trim();
    if (!cleanBody) {
      const err: any = new Error(
        'Reply body is required so Gemini can suggest relevant Tamil and English keywords.'
      );
      err.status = 400;
      throw err;
    }

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        englishKeywords: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description:
            '6 to 10 concise lowercase English (or common Tanglish) trigger keywords or short phrases customers type on WhatsApp.',
        },
        tamilKeywords: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description:
            '4 to 8 concise Tamil script (தமிழ்) trigger keywords or short phrases customers type on WhatsApp.',
        },
        rationale: {
          type: Type.STRING,
          description: 'One short sentence explaining the customer intents covered by these keywords.',
        },
      },
      required: ['englishKeywords', 'tamilKeywords', 'rationale'],
    };

    const systemInstruction = [
      'You are a bilingual Tamil and English restaurant WhatsApp automation specialist.',
      'Given an automated reply message body, suggest high-precision trigger keywords and short 1-3 word phrases that real customers actually type on WhatsApp when expecting this reply.',
      'Rules:',
      '1. Return BOTH natural English keywords (plus common South Indian Tanglish words where helpful, e.g., "parcel", "timing") in englishKeywords AND authentic Tamil script (தமிழ்) words in tamilKeywords.',
      '2. Keep each keyword concise (1–3 words, under 40 characters) with no punctuation, emojis, or leading/trailing commas.',
      '3. Avoid overly generic stop-words (like "hi", "hello", "yes", "ok", "thanks") that would falsely trigger the wrong auto-reply rule.',
      '4. Tailor keywords tightly to the specific intent in the replyBody (e.g., reservations, hours/location, menu/prices, parcel/delivery, catering, feedback, or specific dishes mentioned).',
      '5. Return valid JSON matching the schema.',
    ].join('\n');

    const prompt = JSON.stringify({
      restaurantName: params.restaurantName,
      ruleTitle: String(params.title || '').trim() || null,
      category: String(params.category || '').trim() || null,
      matchType: String(params.matchType || 'keywords').trim(),
      ruleLanguage: params.language || 'bilingual',
      existingKeywords: Array.isArray(params.existingKeywords)
        ? params.existingKeywords.slice(0, 20)
        : [],
      replyBody: redactSensitiveText(cleanBody.slice(0, 2000)),
    });

    const { parsed, execution } = await this.invokeWithRetryAndFallback({
      systemInstruction,
      prompt,
      responseSchema,
      module: 'marketing',
    });

    const normalizeList = (raw: unknown, maxItems: number): string[] => {
      if (!Array.isArray(raw)) return [];
      const seen = new Set<string>();
      const out: string[] = [];
      for (const item of raw) {
        const cleaned = String(item ?? '')
          .replace(/[,;\n\r]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 60);
        if (!cleaned) continue;
        const key = cleaned.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(cleaned);
        if (out.length >= maxItems) break;
      }
      return out;
    };

    const englishKeywords = normalizeList(parsed?.englishKeywords, 10);
    const tamilKeywords = normalizeList(parsed?.tamilKeywords, 8);

    const combinedSeen = new Set<string>();
    const combinedKeywords: string[] = [];
    for (const kw of [...englishKeywords, ...tamilKeywords]) {
      const key = kw.toLowerCase();
      if (combinedSeen.has(key)) continue;
      combinedSeen.add(key);
      combinedKeywords.push(kw);
      if (combinedKeywords.length >= 20) break;
    }

    if (combinedKeywords.length === 0) {
      throw new Error('Gemini did not return any trigger keywords for this reply body.');
    }

    return {
      englishKeywords,
      tamilKeywords,
      combinedKeywords,
      rationale: String(parsed?.rationale || '').trim().slice(0, 220),
      execution,
    };
  }

  startSchedulerHeartbeat(): void {
    if (this.schedulerTimer) return;
    // Lightweight hourly heartbeat that prunes expired in-memory cache entries
    this.schedulerTimer = setInterval(() => {
      const now = Date.now();
      for (const [k, entry] of memoryCache.entries()) {
        if (entry.expiresAt <= now) {
          memoryCache.delete(k);
        }
      }
    }, 60 * 60 * 1000);
    if (typeof this.schedulerTimer.unref === 'function') {
      this.schedulerTimer.unref();
    }
  }
}

export const geminiDataAnalyst = new GeminiDataAnalystService();

export const ANALYST_PRESET_PROMPTS: Array<{
  id: string;
  label: string;
  question: string;
  sources: DataSourceKey[];
}> = [
  {
    id: 'traffic_drop',
    label: 'Why did traffic decrease?',
    question: 'Why did website traffic or search visibility decrease in this period compared to the prior period?',
    sources: ['ga4', 'gbp', 'meta'],
  },
  {
    id: 'best_ig_campaign',
    label: 'Best Instagram campaign',
    question: 'Which Instagram campaign or post performed best and what evidence explains its performance?',
    sources: ['meta', 'internal'],
  },
  {
    id: 'improve_local_seo',
    label: 'How to improve local SEO',
    question: 'How can we improve our local SEO using our Google Business Profile, website landing pages, and reviews?',
    sources: ['ga4', 'gbp', 'reviews', 'competitors'],
  },
  {
    id: 'customer_complaints',
    label: 'Customer complaints',
    question: 'What are customers complaining about most frequently in reviews, and what service or food quality issues repeat?',
    sources: ['reviews', 'gbp'],
  },
  {
    id: 'content_tomorrow',
    label: 'Content to publish tomorrow',
    question: 'What content should we draft for owner approval tomorrow based on recent performance, menu, and customer sentiment?',
    sources: ['meta', 'reviews', 'internal', 'gbp'],
  },
  {
    id: 'improve_this_week',
    label: 'What to improve this week',
    question: 'What are the highest-priority improvements we should focus on this week backed by verified metrics?',
    sources: ['ga4', 'gbp', 'meta', 'reviews', 'internal'],
  },
  {
    id: 'mom_comparison',
    label: 'Compare this month vs last month',
    question: 'Compare this month with last month across all connected channels and explain the verified changes.',
    sources: ['ga4', 'gbp', 'meta', 'reviews', 'internal'],
  },
  {
    id: 'top_3_growth',
    label: 'Top 3 growth opportunities',
    question: 'What are our top 3 evidence-backed growth opportunities right now and what approval-gated actions should we take?',
    sources: ['ga4', 'gbp', 'meta', 'reviews', 'internal', 'competitors'],
  },
];
