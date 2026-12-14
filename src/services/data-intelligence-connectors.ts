import crypto from 'crypto';

export type DataSourceKey =
  | 'ga4'
  | 'gbp'
  | 'meta'
  | 'reviews'
  | 'internal'
  | 'competitors';

export type DateRangePreset = '7d' | '30d' | '90d' | 'mom' | 'custom';

export interface DateWindow {
  preset: DateRangePreset;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  priorStartDate: string; // YYYY-MM-DD
  priorEndDate: string; // YYYY-MM-DD
  dayCount: number;
  label: string;
  priorLabel: string;
}

export interface DataSourceStatus {
  source: DataSourceKey;
  label: string;
  connected: boolean;
  status: 'connected' | 'partial' | 'not_connected' | 'pending_permission' | 'api_error';
  lastSyncedAt: string | null;
  freshness: 'fresh' | 'stale' | 'unavailable';
  recordCount: number;
  dateRange: string;
  missingPermissions: string[];
  notes: string[];
}

export interface Ga4MetricsSnapshot {
  connected: boolean;
  propertyId: string | null;
  status: DataSourceStatus['status'];
  lastSyncedAt: string | null;
  searchConsoleConnected: false;
  searchConsoleNote: string;
  current: {
    totalUsers: number | null;
    sessions: number | null;
    organicSessions: number | null;
    engagementRatePct: number | null;
    conversions: number | null;
  };
  prior: {
    totalUsers: number | null;
    sessions: number | null;
    organicSessions: number | null;
    engagementRatePct: number | null;
    conversions: number | null;
  };
  deltas: {
    usersPct: number | null;
    sessionsPct: number | null;
    organicSessionsPct: number | null;
    engagementRatePts: number | null;
    conversionsPct: number | null;
  };
  landingPages: Array<{
    path: string;
    sessions: number;
    users: number;
    engagementRatePct: number | null;
    conversions: number;
  }>;
  trafficSources: Array<{
    channel: string;
    sessions: number;
    users: number;
    conversions: number;
  }>;
  dailySeries: Array<{
    date: string;
    users: number;
    sessions: number;
    organicSessions: number;
    conversions: number;
  }>;
  missingPermissions: string[];
  error: string | null;
}

export interface GbpMetricsSnapshot {
  connected: boolean;
  verifiedSource: boolean;
  placeName: string | null;
  status: DataSourceStatus['status'];
  lastSyncedAt: string | null;
  completenessScore: number | null;
  averageRating: number | null;
  totalReviews: number;
  current: {
    searchViews: number | null;
    mapsViews: number | null;
    totalViews: number | null;
    websiteClicks: number | null;
    calls: number | null;
    directionRequests: number | null;
    totalInteractions: number | null;
  };
  prior: {
    totalViews: number | null;
    totalInteractions: number | null;
  };
  deltas: {
    viewsPct: number | null;
    interactionsPct: number | null;
  };
  missingAuditChecks: string[];
  dailySeries: Array<{
    date: string;
    views: number;
    interactions: number;
    calls: number;
    websiteClicks: number;
    directions: number;
  }>;
  notes: string[];
}

export interface MetaMetricsSnapshot {
  connected: boolean;
  status: DataSourceStatus['status'];
  lastSyncedAt: string | null;
  facebookPageName: string | null;
  instagramHandle: string | null;
  facebook: {
    connected: boolean;
    reach: number | null;
    impressions: number | null;
    engagement: number | null;
    followers: number | null;
    linkClicks: number | null;
    priorReach: number | null;
    reachDeltaPct: number | null;
  };
  instagram: {
    connected: boolean;
    reach: number | null;
    impressions: number | null;
    engagement: number | null;
    followers: number | null;
    profileVisits: number | null;
    linkClicks: number | null;
    priorReach: number | null;
    reachDeltaPct: number | null;
  };
  topPosts: Array<{
    id: string;
    platform: 'facebook' | 'instagram';
    excerpt: string;
    publishedAt: string;
    likes: number;
    comments: number;
    engagement: number;
    mediaType: string;
  }>;
  dailySeries: Array<{
    date: string;
    facebookReach: number;
    instagramReach: number;
    impressions: number;
  }>;
  missingPermissions: string[];
  error: string | null;
}

export interface ReviewsMetricsSnapshot {
  totalReviews: number;
  periodReviewCount: number;
  priorPeriodReviewCount: number;
  reviewVolumeDeltaPct: number | null;
  averageRating: number | null;
  periodAverageRating: number | null;
  priorAverageRating: number | null;
  ratingDelta: number | null;
  sentimentBreakdown: {
    positive: number;
    neutral: number;
    negative: number;
    positivePct: number | null;
    negativePct: number | null;
  };
  complaintCount: number;
  complaintRatePct: number | null;
  replyRatePct: number | null;
  unrepliedCount: number;
  topComplaints: Array<{ topic: string; count: number; sharePct: number }>;
  topPositiveThemes: Array<{ topic: string; count: number; sharePct: number }>;
  serviceIssueCount: number;
  foodQualityIssueCount: number;
  anonymizedExcerpts: Array<{
    rating: number;
    sentiment: string;
    date: string;
    source: string;
    complaintFlag: boolean;
    topics: string[];
    excerpt: string;
  }>;
}

export interface InternalDataSnapshot {
  campaignsTotal: number;
  activeCampaigns: number;
  completedCampaigns: number;
  campaignsInPeriod: Array<{
    id: number;
    title: string;
    platform: string;
    status: string;
    objective: string;
    campaignDate: string;
  }>;
  contentPublishedCount: number;
  contentDraftOrPendingCount: number;
  publishedByPlatform: Array<{ platform: string; count: number }>;
  bestPublishingTimeAnalysis: {
    sufficientHistory: boolean;
    minimumRequiredPosts: number;
    measuredPostsCount: number;
    topSlots: Array<{ dayOfWeek: string; hourSlot: string; postCount: number; avgEngagement: number | null }>;
    note: string;
  };
  marketingSpendTotal: number | null;
  marketingSpendSource: string | null;
  campaignRoi: {
    available: boolean;
    spend: number | null;
    measuredConversions: number | null;
    measuredRevenue: number | null;
    costPerConversion: number | null;
    roas: number | null;
    note: string;
  };
  menuPerformance: {
    posConnected: boolean;
    verifiedSalesAvailable: boolean;
    cannotInferSalesFromTraffic: true;
    totalNetSales: number | null;
    totalOrders: number | null;
    avgOrderValue: number | null;
    topSellingItems: Array<{
      itemName: string;
      category: string;
      unitsSold: number;
      revenue: number;
    }>;
    menuCatalogCount: number;
    note: string;
  };
  growthGoals: Array<{
    title: string;
    metricType: string;
    status: string;
    currentValue: number;
    targetValue: number;
    unit: string;
    progressPct: number | null;
  }>;
  crmAggregates: {
    authorized: boolean;
    piiExcluded: true;
    totalCustomers: number;
    optedInCustomers: number;
    repeatCustomers: number;
    repeatRatePct: number | null;
    segmentBreakdown: Array<{ segment: string; count: number }>;
  };
}

export interface CompetitorSnapshot {
  verifiedCount: number;
  competitors: Array<{
    name: string;
    location: string;
    category: string;
    rating: number | null;
    reviewCount: number | null;
    sentimentSummary: string | null;
    verifiedFieldsCount: number;
    lastSnapshotAt: string | null;
  }>;
  ratingComparison: {
    restaurantRating: number | null;
    competitorAverageRating: number | null;
    ratingGap: number | null;
  };
  note: string;
}

export interface DeterministicDataIntelligencePayload {
  restaurantId: number;
  restaurantName: string;
  currency: string;
  generatedAt: string;
  dateWindow: DateWindow;
  selectedSources: DataSourceKey[];
  dataFingerprint: string;
  sources: Record<DataSourceKey, DataSourceStatus>;
  dataQuality: {
    status: 'verified' | 'partial' | 'limited';
    connectedSourcesCount: number;
    totalRequestedSources: number;
    missingData: string[];
    pendingPermissions: string[];
    freshnessSummary: string;
  };
  kpis: {
    overallGrowthScore: number | null;
    overallGrowthScoreComponents: Array<{ domain: string; score: number; weight: number }>;
    websiteTrafficUsers: number | null;
    websiteTrafficDeltaPct: number | null;
    gbpTotalInteractions: number | null;
    gbpViews: number | null;
    metaTotalReach: number | null;
    metaReachDeltaPct: number | null;
    customerSentimentPositivePct: number | null;
    customerAverageRating: number | null;
    campaignEffectivenessScore: number | null;
    campaignPublishRatePct: number | null;
  };
  ga4: Ga4MetricsSnapshot;
  gbp: GbpMetricsSnapshot;
  meta: MetaMetricsSnapshot;
  reviews: ReviewsMetricsSnapshot;
  internal: InternalDataSnapshot;
  competitors: CompetitorSnapshot;
  charts: {
    dailyTrend: Array<{
      date: string;
      ga4Users: number | null;
      ga4OrganicSessions: number | null;
      gbpViews: number | null;
      gbpInteractions: number | null;
      metaReach: number | null;
    }>;
    channelComparison: Array<{
      channel: string;
      reachOrUsers: number | null;
      engagementsOrClicks: number | null;
      status: string;
    }>;
    sentimentTrend: Array<{
      period: string;
      positive: number;
      neutral: number;
      negative: number;
    }>;
  };
}

export interface Ga4ConnectorCredentials {
  propertyId: string | null;
  accessToken: string | null;
  sourceLabel?: string;
}

export interface MetaConnectorCredentials {
  accessToken: string | null;
  facebookAccessToken?: string | null;
  instagramAccessToken?: string | null;
  facebookPageId: string | null;
  facebookPageName: string | null;
  instagramBusinessId: string | null;
  instagramHandle: string | null;
}

export type FetchLike = typeof fetch;

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_RE = /(?:\+?\d[\d\s\-()]{7,}\d)/g;
const BEARER_RE = /\b(ya29\.[A-Za-z0-9._-]+|EAA[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9_-]{16,})\b/g;

/**
 * Scrubs PII (emails, phone numbers, and access tokens) before sending any text to Gemini.
 */
export function scrubPiiForGemini(input: string): string {
  return String(input || '')
    .replace(EMAIL_RE, '[redacted-email]')
    .replace(PHONE_RE, '[redacted-phone]')
    .replace(BEARER_RE, '[redacted-token]')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatIsoDateUtc(d: Date): string {
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function parseIsoDateUtc(raw: string | undefined | null): Date | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (!match) return null;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export function addDaysUtc(d: Date, days: number): Date {
  const copy = new Date(d.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

/**
 * Computes exact current and matching prior-period date windows (equal day counts).
 */
export function resolveDateWindow(params: {
  preset?: DateRangePreset | string;
  startDate?: string;
  endDate?: string;
  now?: Date;
}): DateWindow {
  const now = params.now || new Date();
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const presetRaw = String(params.preset || '30d').toLowerCase();
  const preset: DateRangePreset =
    presetRaw === '7d' || presetRaw === '30d' || presetRaw === '90d' || presetRaw === 'mom' || presetRaw === 'custom'
      ? (presetRaw as DateRangePreset)
      : '30d';

  let startDt: Date;
  let endDt: Date;

  if (preset === 'custom') {
    const parsedStart = parseIsoDateUtc(params.startDate);
    const parsedEnd = parseIsoDateUtc(params.endDate);
    if (parsedStart && parsedEnd && parsedStart.getTime() <= parsedEnd.getTime()) {
      startDt = parsedStart;
      endDt = parsedEnd;
    } else {
      endDt = todayUtc;
      startDt = addDaysUtc(endDt, -29);
    }
  } else if (preset === '7d') {
    endDt = todayUtc;
    startDt = addDaysUtc(endDt, -6);
  } else if (preset === '90d') {
    endDt = todayUtc;
    startDt = addDaysUtc(endDt, -89);
  } else if (preset === 'mom') {
    // Month-to-date or last full 30 days compared against exact preceding 30 days
    endDt = todayUtc;
    startDt = addDaysUtc(endDt, -29);
  } else {
    endDt = todayUtc;
    startDt = addDaysUtc(endDt, -29);
  }

  const dayCount = Math.max(
    1,
    Math.round((endDt.getTime() - startDt.getTime()) / (24 * 60 * 60 * 1000)) + 1
  );
  const priorEndDt = addDaysUtc(startDt, -1);
  const priorStartDt = addDaysUtc(priorEndDt, -(dayCount - 1));

  const startDate = formatIsoDateUtc(startDt);
  const endDate = formatIsoDateUtc(endDt);
  const priorStartDate = formatIsoDateUtc(priorStartDt);
  const priorEndDate = formatIsoDateUtc(priorEndDt);

  return {
    preset,
    startDate,
    endDate,
    priorStartDate,
    priorEndDate,
    dayCount,
    label: `${startDate} to ${endDate} (${dayCount}d)`,
    priorLabel: `${priorStartDate} to ${priorEndDate} (${dayCount}d)`,
  };
}

export function computePercentDelta(current: number | null, prior: number | null): number | null {
  if (current === null || prior === null) return null;
  if (!Number.isFinite(current) || !Number.isFinite(prior)) return null;
  if (prior === 0) return null;
  return Number((((current - prior) / prior) * 100).toFixed(1));
}

export function roundNum(val: number, decimals = 1): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function classifyFreshness(isoTimestamp: string | null): 'fresh' | 'stale' | 'unavailable' {
  if (!isoTimestamp) return 'unavailable';
  const parsed = Date.parse(isoTimestamp);
  if (Number.isNaN(parsed)) return 'unavailable';
  const ageHours = (Date.now() - parsed) / (1000 * 60 * 60);
  return ageHours <= 48 ? 'fresh' : 'stale';
}

function normalizeDateKey(raw: unknown): string | null {
  if (!raw) return null;
  const s = String(raw).trim();
  const ymd = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (ymd) return `${ymd[1]}-${ymd[2]}-${ymd[3]}`;
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) {
    return formatIsoDateUtc(new Date(parsed));
  }
  return null;
}

function isDateInRange(dateStr: string | null, start: string, end: string): boolean {
  if (!dateStr) return false;
  return dateStr >= start && dateStr <= end;
}

/**
 * Resolves GA4 Property ID and Access Token in priority order:
 * 1. Explicit request override (during Save & Verify)
 * 2. Firestore decrypted vault + Firestore GA4 integration metadata
 * 3. Local server-side encrypted fallback store (data/gemini-data-intelligence.json)
 * 4. Server environment variables (GA4_PROPERTY_ID / GA4_ACCESS_TOKEN)
 * 5. Google OAuth vault if analytics.readonly scope is present
 */
export function resolveGa4Credentials(params: {
  overridePropertyId?: string | null;
  overrideAccessToken?: string | null;
  firestorePropertyId?: string | null;
  firestoreAccessToken?: string | null;
  localPropertyId?: string | null;
  localAccessToken?: string | null;
  googleOAuthAccessToken?: string | null;
  googleOAuthScope?: string | null;
  env?: Record<string, string | undefined>;
}): Ga4ConnectorCredentials {
  const env = params.env || process.env;
  const cleanProperty = (raw: unknown): string | null => {
    const s = String(raw || '').replace(/^properties\//i, '').trim();
    return s || null;
  };
  const cleanToken = (raw: unknown): string | null => {
    const s = String(raw || '').trim();
    return s || null;
  };

  const envPropertyId = cleanProperty(env.GA4_PROPERTY_ID);
  const envAccessToken = cleanToken(env.GA4_ACCESS_TOKEN);
  const googleHasAnalyticsScope =
    typeof params.googleOAuthScope === 'string' &&
    params.googleOAuthScope.toLowerCase().includes('analytics.readonly');

  const propertyId =
    cleanProperty(params.overridePropertyId) ||
    cleanProperty(params.firestorePropertyId) ||
    cleanProperty(params.localPropertyId) ||
    envPropertyId ||
    null;

  let accessToken: string | null = null;
  let sourceLabel = 'unconfigured';

  if (cleanToken(params.overrideAccessToken)) {
    accessToken = cleanToken(params.overrideAccessToken);
    sourceLabel = 'request_override';
  } else if (cleanToken(params.firestoreAccessToken)) {
    accessToken = cleanToken(params.firestoreAccessToken);
    sourceLabel = 'firestore_vault';
  } else if (cleanToken(params.localAccessToken)) {
    accessToken = cleanToken(params.localAccessToken);
    sourceLabel = 'local_encrypted_fallback';
  } else if (envAccessToken) {
    accessToken = envAccessToken;
    sourceLabel = 'env_variable';
  } else if (googleHasAnalyticsScope && cleanToken(params.googleOAuthAccessToken)) {
    accessToken = cleanToken(params.googleOAuthAccessToken);
    sourceLabel = 'google_oauth_vault';
  }

  return {
    propertyId,
    accessToken,
    sourceLabel,
  };
}

/**
 * Fetches live Google Analytics 4 Data API v1beta metrics for exact current & matching prior periods.
 * Never fabricates missing data; explicitly distinguishes GA4 from Google Search Console.
 */
export async function fetchGa4Metrics(params: {
  credentials: Ga4ConnectorCredentials;
  dateWindow: DateWindow;
  fetchImpl?: FetchLike;
  allowEnvFallback?: boolean;
}): Promise<Ga4MetricsSnapshot> {
  const { credentials, dateWindow } = params;
  const fetchFn = params.fetchImpl || fetch;
  const allowEnv = params.allowEnvFallback === true;
  const searchConsoleNote =
    'GA4 measures website users, sessions, landing pages, engagement, and conversions. Google Search Console must be integrated separately for search keyword rankings and impressions.';

  const propertyId = String(
    credentials.propertyId || (allowEnv ? process.env.GA4_PROPERTY_ID : '') || ''
  )
    .replace(/^properties\//i, '')
    .trim();
  const accessToken = String(
    credentials.accessToken || (allowEnv ? process.env.GA4_ACCESS_TOKEN : '') || ''
  ).trim();

  const emptySnapshot = (
    status: DataSourceStatus['status'],
    missingPermissions: string[],
    error: string | null
  ): Ga4MetricsSnapshot => ({
    connected: false,
    propertyId: propertyId || null,
    status,
    lastSyncedAt: null,
    searchConsoleConnected: false,
    searchConsoleNote,
    current: {
      totalUsers: null,
      sessions: null,
      organicSessions: null,
      engagementRatePct: null,
      conversions: null,
    },
    prior: {
      totalUsers: null,
      sessions: null,
      organicSessions: null,
      engagementRatePct: null,
      conversions: null,
    },
    deltas: {
      usersPct: null,
      sessionsPct: null,
      organicSessionsPct: null,
      engagementRatePts: null,
      conversionsPct: null,
    },
    landingPages: [],
    trafficSources: [],
    dailySeries: [],
    missingPermissions,
    error,
  });

  if (!propertyId) {
    return emptySnapshot(
      'not_connected',
      ['GA4 Property ID not configured'],
      null
    );
  }
  if (!accessToken) {
    return emptySnapshot(
      'pending_permission',
      ['https://www.googleapis.com/auth/analytics.readonly'],
      'GA4 Property ID is saved, but a Google Analytics Data API access token (analytics.readonly scope) is required to query live website metrics.'
    );
  }

  const endpoint = `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(propertyId)}:runReport`;
  const runReport = async (body: Record<string, unknown>) => {
    const response = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      const msg = json?.error?.message || `GA4 Data API HTTP ${response.status}`;
      const err: any = new Error(msg);
      err.status = response.status;
      throw err;
    }
    return json;
  };

  try {
    const [totalsRes, dailyRes, channelRes, landingRes] = await Promise.all([
      runReport({
        dateRanges: [
          { startDate: dateWindow.startDate, endDate: dateWindow.endDate, name: 'current' },
          { startDate: dateWindow.priorStartDate, endDate: dateWindow.priorEndDate, name: 'prior' },
        ],
        metrics: [
          { name: 'totalUsers' },
          { name: 'sessions' },
          { name: 'engagementRate' },
          { name: 'conversions' },
        ],
      }),
      runReport({
        dateRanges: [{ startDate: dateWindow.startDate, endDate: dateWindow.endDate }],
        dimensions: [{ name: 'date' }, { name: 'sessionDefaultChannelGroup' }],
        metrics: [
          { name: 'totalUsers' },
          { name: 'sessions' },
          { name: 'conversions' },
        ],
        limit: 1000,
      }),
      runReport({
        dateRanges: [
          { startDate: dateWindow.startDate, endDate: dateWindow.endDate, name: 'current' },
          { startDate: dateWindow.priorStartDate, endDate: dateWindow.priorEndDate, name: 'prior' },
        ],
        dimensions: [{ name: 'sessionDefaultChannelGroup' }],
        metrics: [
          { name: 'sessions' },
          { name: 'totalUsers' },
          { name: 'conversions' },
        ],
        limit: 50,
      }),
      runReport({
        dateRanges: [{ startDate: dateWindow.startDate, endDate: dateWindow.endDate }],
        dimensions: [{ name: 'landingPagePlusQueryString' }],
        metrics: [
          { name: 'sessions' },
          { name: 'totalUsers' },
          { name: 'engagementRate' },
          { name: 'conversions' },
        ],
        orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
        limit: 15,
      }),
    ]);

    const parseMetricNum = (row: any, idx: number): number => {
      const raw = row?.metricValues?.[idx]?.value;
      const num = Number(raw);
      return Number.isFinite(num) ? num : 0;
    };

    const totalRows = Array.isArray(totalsRes?.rows) ? totalsRes.rows : [];
    const currentRow =
      totalRows.find((r: any) => r?.dimensionValues?.[0]?.value === 'current') || totalRows[0] || null;
    const priorRow =
      totalRows.find((r: any) => r?.dimensionValues?.[0]?.value === 'prior') || totalRows[1] || null;

    const currentUsers = currentRow ? Math.round(parseMetricNum(currentRow, 0)) : 0;
    const currentSessions = currentRow ? Math.round(parseMetricNum(currentRow, 1)) : 0;
    const currentEngRateRaw = currentRow ? parseMetricNum(currentRow, 2) : 0;
    const currentEngRatePct = roundNum(currentEngRateRaw <= 1 ? currentEngRateRaw * 100 : currentEngRateRaw, 1);
    const currentConversions = currentRow ? Math.round(parseMetricNum(currentRow, 3)) : 0;

    const priorUsers = priorRow ? Math.round(parseMetricNum(priorRow, 0)) : null;
    const priorSessions = priorRow ? Math.round(parseMetricNum(priorRow, 1)) : null;
    const priorEngRateRaw = priorRow ? parseMetricNum(priorRow, 2) : null;
    const priorEngRatePct =
      priorEngRateRaw !== null
        ? roundNum(priorEngRateRaw <= 1 ? priorEngRateRaw * 100 : priorEngRateRaw, 1)
        : null;
    const priorConversions = priorRow ? Math.round(parseMetricNum(priorRow, 3)) : null;

    // Traffic sources & organic session extraction (current + prior)
    const channelRows = Array.isArray(channelRes?.rows) ? channelRes.rows : [];
    const trafficSources: Ga4MetricsSnapshot['trafficSources'] = [];
    let currentOrganicSessions = 0;
    let priorOrganicSessions = 0;
    let sawPriorChannelRows = false;

    for (const row of channelRows) {
      const dims = Array.isArray(row?.dimensionValues) ? row.dimensionValues : [];
      const channel = String(dims[0]?.value || 'Unassigned').trim();
      const rangeName = String(dims[1]?.value || 'current');
      const sessions = Math.round(parseMetricNum(row, 0));
      const users = Math.round(parseMetricNum(row, 1));
      const conversions = Math.round(parseMetricNum(row, 2));
      const isOrganic = /organic\s*search/i.test(channel);

      if (rangeName === 'prior') {
        sawPriorChannelRows = true;
        if (isOrganic) priorOrganicSessions += sessions;
      } else {
        if (isOrganic) currentOrganicSessions += sessions;
        trafficSources.push({ channel, sessions, users, conversions });
      }
    }
    trafficSources.sort((a, b) => b.sessions - a.sessions);

    // Daily time-series aggregation
    const dailyMap = new Map<string, { users: number; sessions: number; organicSessions: number; conversions: number }>();
    const dailyRows = Array.isArray(dailyRes?.rows) ? dailyRes.rows : [];
    for (const row of dailyRows) {
      const dateStr = normalizeDateKey(row?.dimensionValues?.[0]?.value);
      if (!dateStr) continue;
      const channel = String(row?.dimensionValues?.[1]?.value || '');
      const users = Math.round(parseMetricNum(row, 0));
      const sessions = Math.round(parseMetricNum(row, 1));
      const conversions = Math.round(parseMetricNum(row, 2));
      const existing = dailyMap.get(dateStr) || { users: 0, sessions: 0, organicSessions: 0, conversions: 0 };
      existing.users += users;
      existing.sessions += sessions;
      if (/organic\s*search/i.test(channel)) {
        existing.organicSessions += sessions;
      }
      existing.conversions += conversions;
      dailyMap.set(dateStr, existing);
    }

    const dailySeries = Array.from(dailyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({ date, ...v }));

    // Top landing pages
    const landingRows = Array.isArray(landingRes?.rows) ? landingRes.rows : [];
    const landingPages: Ga4MetricsSnapshot['landingPages'] = landingRows.map((row: any) => {
      const path = String(row?.dimensionValues?.[0]?.value || '/');
      const sessions = Math.round(parseMetricNum(row, 0));
      const users = Math.round(parseMetricNum(row, 1));
      const engRaw = parseMetricNum(row, 2);
      const engagementRatePct = roundNum(engRaw <= 1 ? engRaw * 100 : engRaw, 1);
      const conversions = Math.round(parseMetricNum(row, 3));
      return { path, sessions, users, engagementRatePct, conversions };
    });

    const priorOrganicFinal = sawPriorChannelRows ? priorOrganicSessions : null;

    return {
      connected: true,
      propertyId,
      status: 'connected',
      lastSyncedAt: new Date().toISOString(),
      searchConsoleConnected: false,
      searchConsoleNote,
      current: {
        totalUsers: currentUsers,
        sessions: currentSessions,
        organicSessions: currentOrganicSessions,
        engagementRatePct: currentEngRatePct,
        conversions: currentConversions,
      },
      prior: {
        totalUsers: priorUsers,
        sessions: priorSessions,
        organicSessions: priorOrganicFinal,
        engagementRatePct: priorEngRatePct,
        conversions: priorConversions,
      },
      deltas: {
        usersPct: computePercentDelta(currentUsers, priorUsers),
        sessionsPct: computePercentDelta(currentSessions, priorSessions),
        organicSessionsPct: computePercentDelta(currentOrganicSessions, priorOrganicFinal),
        engagementRatePts:
          priorEngRatePct !== null ? roundNum(currentEngRatePct - priorEngRatePct, 1) : null,
        conversionsPct: computePercentDelta(currentConversions, priorConversions),
      },
      landingPages,
      trafficSources: trafficSources.slice(0, 10),
      dailySeries,
      missingPermissions: [],
      error: null,
    };
  } catch (error: any) {
    const statusNum = Number(error?.status || 0);
    if (statusNum === 401 || statusNum === 403) {
      return emptySnapshot(
        'pending_permission',
        ['https://www.googleapis.com/auth/analytics.readonly'],
        error?.message || 'GA4 Data API returned HTTP 401/403. Grant analytics.readonly scope or verify Property access.'
      );
    }
    return emptySnapshot(
      'api_error',
      [],
      error?.message || 'GA4 Data API request failed.'
    );
  }
}

/**
 * Fetches live Meta Graph API Insights (Facebook Page + Instagram Business) for exact current & prior periods.
 * Never fabricates missing data; explicitly reports pending Meta permissions (read_insights / instagram_manage_insights).
 */
export async function fetchMetaInsights(params: {
  credentials: MetaConnectorCredentials;
  dateWindow: DateWindow;
  fetchImpl?: FetchLike;
}): Promise<MetaMetricsSnapshot> {
  const { credentials, dateWindow } = params;
  const fetchFn = params.fetchImpl || fetch;
  const missingPermissions: string[] = [];

  const result: MetaMetricsSnapshot = {
    connected: false,
    status: 'not_connected',
    lastSyncedAt: null,
    facebookPageName: credentials.facebookPageName,
    instagramHandle: credentials.instagramHandle,
    facebook: {
      connected: false,
      reach: null,
      impressions: null,
      engagement: null,
      followers: null,
      linkClicks: null,
      priorReach: null,
      reachDeltaPct: null,
    },
    instagram: {
      connected: false,
      reach: null,
      impressions: null,
      engagement: null,
      followers: null,
      profileVisits: null,
      linkClicks: null,
      priorReach: null,
      reachDeltaPct: null,
    },
    topPosts: [],
    dailySeries: [],
    missingPermissions: [],
    error: null,
  };

  const accessToken = String(credentials.accessToken || '').trim();
  const facebookAccessToken = String(credentials.facebookAccessToken === undefined ? accessToken : credentials.facebookAccessToken || '').trim();
  const instagramAccessToken = String(credentials.instagramAccessToken === undefined ? accessToken : credentials.instagramAccessToken || '').trim();
  if (!facebookAccessToken && !instagramAccessToken) {
    result.status =
      credentials.facebookPageName || credentials.instagramHandle
        ? 'pending_permission'
        : 'not_connected';
    result.missingPermissions = ['read_insights', 'pages_read_engagement', 'instagram_manage_insights'];
    result.error =
      credentials.facebookPageName || credentials.instagramHandle
        ? 'Meta IDs are saved, but live Meta OAuth authorization with read_insights & instagram_manage_insights is required to pull verified reach and engagement.'
        : null;
    return result;
  }

  const sinceCurrent = Math.floor(Date.parse(`${dateWindow.startDate}T00:00:00Z`) / 1000);
  const untilCurrent = Math.floor(Date.parse(`${dateWindow.endDate}T23:59:59Z`) / 1000);
  const sincePrior = Math.floor(Date.parse(`${dateWindow.priorStartDate}T00:00:00Z`) / 1000);
  const untilPrior = Math.floor(Date.parse(`${dateWindow.priorEndDate}T23:59:59Z`) / 1000);

  const dailyMap = new Map<string, { facebookReach: number; instagramReach: number; impressions: number }>();
  const addDaily = (dateStr: string | null, patch: Partial<{ facebookReach: number; instagramReach: number; impressions: number }>) => {
    if (!dateStr) return;
    const prev = dailyMap.get(dateStr) || { facebookReach: 0, instagramReach: 0, impressions: 0 };
    dailyMap.set(dateStr, {
      facebookReach: prev.facebookReach + (patch.facebookReach || 0),
      instagramReach: prev.instagramReach + (patch.instagramReach || 0),
      impressions: prev.impressions + (patch.impressions || 0),
    });
  };

  const sumInsightMetric = (
    dataArr: any[],
    metricName: string,
    onDaily?: (date: string | null, value: number) => void
  ): number | null => {
    const metric = dataArr.find((m: any) => m?.name === metricName);
    if (!metric || !Array.isArray(metric.values)) return null;
    let total = 0;
    let found = false;
    for (const v of metric.values) {
      const n = typeof v?.value === 'number' ? v.value : Number(v?.value);
      if (Number.isFinite(n)) {
        found = true;
        total += n;
        if (onDaily) onDaily(normalizeDateKey(v?.end_time), n);
      }
    }
    return found ? Math.round(total) : null;
  };

  const graphGet = async (url: string) => {
    const res = await fetchFn(url, { method: 'GET' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.error) {
      const err: any = new Error(json?.error?.message || `Meta Graph HTTP ${res.status}`);
      err.code = json?.error?.code;
      err.status = res.status;
      throw err;
    }
    return json;
  };

  let anyConnected = false;
  const errors: string[] = [];

  // 1. Facebook Page Insights
  if (credentials.facebookPageId && facebookAccessToken) {
    try {
      const pageId = encodeURIComponent(credentials.facebookPageId);
      const tokenQ = `access_token=${encodeURIComponent(facebookAccessToken)}`;
      const pageInfo = await graphGet(
        `https://graph.facebook.com/v21.0/${pageId}?fields=name,followers_count,fan_count&${tokenQ}`
      );
      let reachMetric = 'page_impressions_unique';
      let fbInsightsCurr: any = { data: [] };
      let fbInsightsPrior: any = { data: [] };

      try {
        [fbInsightsCurr, fbInsightsPrior] = await Promise.all([
          graphGet(
            `https://graph.facebook.com/v21.0/${pageId}/insights?metric=page_impressions_unique,page_impressions,page_post_engagements,page_consumptions&period=day&since=${sinceCurrent}&until=${untilCurrent}&${tokenQ}`
          ),
          graphGet(
            `https://graph.facebook.com/v21.0/${pageId}/insights?metric=page_impressions_unique&period=day&since=${sincePrior}&until=${untilPrior}&${tokenQ}`
          ).catch(() => ({ data: [] })),
        ]);
      } catch (insErr: any) {
        const msg = String(insErr?.message || '');
        const isMetricInvalid =
          Number(insErr?.code) === 100 ||
          /must be a valid insights metric|invalid insights metric/i.test(msg);
        if (isMetricInvalid) {
          reachMetric = 'page_media_view';
          const [mediaViewCurr, postEngCurr, mediaViewPrior] = await Promise.all([
            graphGet(
              `https://graph.facebook.com/v21.0/${pageId}/insights?metric=page_media_view&period=day&since=${sinceCurrent}&until=${untilCurrent}&${tokenQ}`
            ).catch(() => ({ data: [] })),
            graphGet(
              `https://graph.facebook.com/v21.0/${pageId}/insights?metric=page_post_engagements&period=day&since=${sinceCurrent}&until=${untilCurrent}&${tokenQ}`
            ).catch(() => ({ data: [] })),
            graphGet(
              `https://graph.facebook.com/v21.0/${pageId}/insights?metric=page_media_view&period=day&since=${sincePrior}&until=${untilPrior}&${tokenQ}`
            ).catch(() => ({ data: [] })),
          ]);
          fbInsightsCurr = {
            data: [
              ...(Array.isArray(mediaViewCurr?.data) ? mediaViewCurr.data : []),
              ...(Array.isArray(postEngCurr?.data) ? postEngCurr.data : []),
            ],
          };
          fbInsightsPrior = mediaViewPrior;
        } else {
          throw insErr;
        }
      }

      const currData = Array.isArray(fbInsightsCurr?.data) ? fbInsightsCurr.data : [];
      const priorData = Array.isArray(fbInsightsPrior?.data) ? fbInsightsPrior.data : [];

      const reach = sumInsightMetric(currData, reachMetric, (d, v) => addDaily(d, { facebookReach: v }));
      const impressions = sumInsightMetric(currData, 'page_impressions', (d, v) => addDaily(d, { impressions: v }));
      const engagement = sumInsightMetric(currData, 'page_post_engagements');
      const linkClicks = sumInsightMetric(currData, 'page_consumptions');
      const priorReach = sumInsightMetric(priorData, reachMetric);
      const followersRaw = Number(pageInfo?.followers_count ?? pageInfo?.fan_count);

      result.facebookPageName = String(pageInfo?.name || result.facebookPageName || '').trim() || null;
      result.facebook = {
        connected: true,
        reach,
        impressions,
        engagement,
        followers: Number.isFinite(followersRaw) ? Math.round(followersRaw) : null,
        linkClicks,
        priorReach,
        reachDeltaPct: computePercentDelta(reach, priorReach),
      };
      anyConnected = true;
    } catch (err: any) {
      const msg = String(err?.message || '');
      const isPerm =
        err?.status === 401 ||
        err?.status === 403 ||
        err?.code === 10 ||
        err?.code === 200 ||
        err?.code === 190 ||
        /permission|requires .* scope|oauth|authorized/i.test(msg);
      if (isPerm) {
        missingPermissions.push('read_insights', 'pages_read_engagement');
      }
      errors.push(`Facebook Insights: ${msg || 'Unavailable'}`);
    }
  }

  // 2. Instagram Business Insights & Media Performance
  if (credentials.instagramBusinessId && instagramAccessToken) {
    try {
      const igId = encodeURIComponent(credentials.instagramBusinessId);
      const tokenQ = `access_token=${encodeURIComponent(instagramAccessToken)}`;
      const [igProfile, igInsightsCurr, igInsightsPrior, igMedia] = await Promise.all([
        graphGet(`https://graph.facebook.com/v21.0/${igId}?fields=username,followers_count,media_count&${tokenQ}`),
        graphGet(
          `https://graph.facebook.com/v21.0/${igId}/insights?metric=reach,impressions,profile_views,website_clicks&period=day&since=${sinceCurrent}&until=${untilCurrent}&${tokenQ}`
        ),
        graphGet(
          `https://graph.facebook.com/v21.0/${igId}/insights?metric=reach&period=day&since=${sincePrior}&until=${untilPrior}&${tokenQ}`
        ).catch(() => ({ data: [] })),
        graphGet(
          `https://graph.facebook.com/v21.0/${igId}/media?fields=id,caption,timestamp,like_count,comments_count,media_type&limit=25&${tokenQ}`
        ).catch(() => ({ data: [] })),
      ]);

      const currData = Array.isArray(igInsightsCurr?.data) ? igInsightsCurr.data : [];
      const priorData = Array.isArray(igInsightsPrior?.data) ? igInsightsPrior.data : [];

      const reach = sumInsightMetric(currData, 'reach', (d, v) => addDaily(d, { instagramReach: v }));
      const impressions = sumInsightMetric(currData, 'impressions', (d, v) => addDaily(d, { impressions: v }));
      const profileVisits = sumInsightMetric(currData, 'profile_views');
      const linkClicks = sumInsightMetric(currData, 'website_clicks');
      const priorReach = sumInsightMetric(priorData, 'reach');
      const followersRaw = Number(igProfile?.followers_count);

      const mediaRows = Array.isArray(igMedia?.data) ? igMedia.data : [];
      let totalPostEngagement = 0;
      for (const item of mediaRows) {
        const likes = Number(item?.like_count || 0);
        const comments = Number(item?.comments_count || 0);
        const engagement = likes + comments;
        const pubDate = normalizeDateKey(item?.timestamp);
        if (!pubDate || isDateInRange(pubDate, dateWindow.startDate, dateWindow.endDate)) {
          totalPostEngagement += engagement;
        }
        result.topPosts.push({
          id: String(item?.id || ''),
          platform: 'instagram',
          excerpt: scrubPiiForGemini(String(item?.caption || 'Untitled Instagram Post')).slice(0, 140),
          publishedAt: String(item?.timestamp || ''),
          likes,
          comments,
          engagement,
          mediaType: String(item?.media_type || 'IMAGE'),
        });
      }
      result.topPosts.sort((a, b) => b.engagement - a.engagement);
      result.topPosts = result.topPosts.slice(0, 10);

      result.instagramHandle = igProfile?.username
        ? `@${String(igProfile.username).replace(/^@/, '')}`
        : result.instagramHandle;
      result.instagram = {
        connected: true,
        reach,
        impressions,
        engagement: mediaRows.length > 0 ? totalPostEngagement : null,
        followers: Number.isFinite(followersRaw) ? Math.round(followersRaw) : null,
        profileVisits,
        linkClicks,
        priorReach,
        reachDeltaPct: computePercentDelta(reach, priorReach),
      };
      anyConnected = true;
    } catch (err: any) {
      if (err?.status === 400 || err?.status === 403 || err?.code === 10 || err?.code === 200 || err?.code === 190) {
        missingPermissions.push('instagram_manage_insights');
      }
      errors.push(`Instagram Insights: ${err?.message || 'Unavailable'}`);
    }
  }

  result.dailySeries = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => ({ date, ...v }));
  result.missingPermissions = Array.from(new Set(missingPermissions));
  result.connected = anyConnected;
  result.lastSyncedAt = anyConnected ? new Date().toISOString() : null;
  result.error = errors.length > 0 ? errors.join(' | ') : null;
  result.status = anyConnected
    ? result.missingPermissions.length > 0
      ? 'partial'
      : 'connected'
    : result.missingPermissions.length > 0
      ? 'pending_permission'
      : errors.length > 0
        ? 'api_error'
        : 'not_connected';

  return result;
}

/**
 * Extracts verified Google Business Profile metrics from stored profile & integration state.
 */
export function buildGbpMetricsSnapshot(params: {
  googleProfile: Record<string, any> | null;
  googleIntegration: Record<string, any> | null;
  reviews: Array<Record<string, any>>;
  dateWindow: DateWindow;
}): GbpMetricsSnapshot {
  const { googleProfile, googleIntegration, reviews } = params;
  const connected =
    googleIntegration?.status === 'connected' || Boolean(googleProfile?.isVerifiedSource);
  const perf = (googleProfile?.performanceMetrics || {}) as Record<string, any>;

  const numOrNull = (val: unknown): number | null => {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    return Number.isFinite(n) ? Math.round(n) : null;
  };

  const searchViews = numOrNull(perf.searchViews ?? perf.searchImpressions ?? perf.search_views);
  const mapsViews = numOrNull(perf.mapsViews ?? perf.mapsImpressions ?? perf.maps_views);
  const websiteClicks = numOrNull(perf.websiteClicks ?? perf.website_clicks);
  const calls = numOrNull(perf.calls ?? perf.callClicks ?? perf.phoneCalls);
  const directionRequests = numOrNull(perf.directionRequests ?? perf.directions ?? perf.direction_requests);

  const totalViews =
    searchViews !== null || mapsViews !== null
      ? (searchViews || 0) + (mapsViews || 0)
      : numOrNull(perf.totalViews ?? perf.views);
  const totalInteractions =
    websiteClicks !== null || calls !== null || directionRequests !== null
      ? (websiteClicks || 0) + (calls || 0) + (directionRequests || 0)
      : numOrNull(perf.totalInteractions);

  const priorViews = numOrNull(perf.priorTotalViews ?? perf.previousPeriodViews);
  const priorInteractions = numOrNull(perf.priorTotalInteractions ?? perf.previousPeriodInteractions);

  const googleReviews = reviews.filter((r) =>
    !r.source || /google/i.test(String(r.source))
  );
  const ratings = googleReviews
    .map((r) => Number(r.rating))
    .filter((n) => Number.isFinite(n) && n >= 1 && n <= 5);
  const averageRating =
    ratings.length > 0
      ? roundNum(ratings.reduce((acc, n) => acc + n, 0) / ratings.length, 2)
      : null;

  const auditChecks = Array.isArray(googleProfile?.auditChecks) ? googleProfile.auditChecks : [];
  const missingAuditChecks = auditChecks
    .filter((c: any) => c && (c.passed === false || c.status === 'missing' || c.status === 'warning'))
    .map((c: any) => String(c.label || c.title || c.check || '').trim())
    .filter(Boolean)
    .slice(0, 8);

  const rawDaily = Array.isArray(perf.dailySeries) ? perf.dailySeries : [];
  const dailySeries: GbpMetricsSnapshot['dailySeries'] = rawDaily
    .map((d: any) => {
      const date = normalizeDateKey(d?.date);
      if (!date) return null;
      const views = Number(d?.views ?? (Number(d?.searchViews || 0) + Number(d?.mapsViews || 0)));
      const dCalls = Number(d?.calls || 0);
      const dClicks = Number(d?.websiteClicks || 0);
      const dDirs = Number(d?.directions ?? d?.directionRequests ?? 0);
      return {
        date,
        views: Number.isFinite(views) ? Math.round(views) : 0,
        interactions: Math.round(dCalls + dClicks + dDirs),
        calls: Math.round(dCalls),
        websiteClicks: Math.round(dClicks),
        directions: Math.round(dDirs),
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .sort((a, b) => a.date.localeCompare(b.date));

  const lastSyncedAt =
    googleProfile?.lastAuditAt ||
    googleIntegration?.lastSyncAt ||
    googleIntegration?.updatedAt ||
    null;

  const notes: string[] = [];
  if (!connected) {
    notes.push('Google Business Profile is not currently connected.');
  } else if (totalViews === null && totalInteractions === null) {
    notes.push('Google Business Profile is connected, awaiting Performance API metrics sync.');
  }

  return {
    connected,
    verifiedSource: Boolean(googleProfile?.isVerifiedSource),
    placeName: googleProfile?.placeName ? String(googleProfile.placeName) : null,
    status: !connected
      ? 'not_connected'
      : totalViews !== null || totalInteractions !== null || googleProfile?.completenessScore != null
        ? 'connected'
        : 'partial',
    lastSyncedAt,
    completenessScore:
      typeof googleProfile?.completenessScore === 'number'
        ? googleProfile.completenessScore
        : null,
    averageRating,
    totalReviews: googleReviews.length,
    current: {
      searchViews,
      mapsViews,
      totalViews,
      websiteClicks,
      calls,
      directionRequests,
      totalInteractions,
    },
    prior: {
      totalViews: priorViews,
      totalInteractions: priorInteractions,
    },
    deltas: {
      viewsPct: computePercentDelta(totalViews, priorViews),
      interactionsPct: computePercentDelta(totalInteractions, priorInteractions),
    },
    missingAuditChecks,
    dailySeries,
    notes,
  };
}

/**
 * Deterministic aggregation of real customer reviews with strict PII scrubbing.
 */
export function buildReviewsMetricsSnapshot(params: {
  reviews: Array<Record<string, any>>;
  dateWindow: DateWindow;
}): ReviewsMetricsSnapshot {
  const { reviews, dateWindow } = params;
  const activeReviews = reviews.filter((r) => !r.archivedAt && !r.sourceDeleted);

  const periodReviews: Array<Record<string, any>> = [];
  const priorReviews: Array<Record<string, any>> = [];

  for (const r of activeReviews) {
    const dt = normalizeDateKey(r.reviewDate || r.createdAt);
    if (isDateInRange(dt, dateWindow.startDate, dateWindow.endDate)) {
      periodReviews.push(r);
    } else if (isDateInRange(dt, dateWindow.priorStartDate, dateWindow.priorEndDate)) {
      priorReviews.push(r);
    }
  }

  const targetReviews = periodReviews.length > 0 ? periodReviews : activeReviews;

  const calcAvgRating = (list: Array<Record<string, any>>): number | null => {
    const nums = list.map((r) => Number(r.rating)).filter((n) => Number.isFinite(n) && n >= 1 && n <= 5);
    if (nums.length === 0) return null;
    return roundNum(nums.reduce((a, b) => a + b, 0) / nums.length, 2);
  };

  let positive = 0;
  let neutral = 0;
  let negative = 0;
  let complaintCount = 0;
  let repliedCount = 0;
  let serviceIssueCount = 0;
  let foodQualityIssueCount = 0;

  const complaintTopics = new Map<string, number>();
  const positiveTopics = new Map<string, number>();

  const inferTopics = (comment: string): string[] => {
    const lower = comment.toLowerCase();
    const detected: string[] = [];
    if (/\b(slow|wait|delay|late|staff|rude|service|server|attendant|queue)\b/.test(lower)) {
      detected.push('Service & Wait Time');
    }
    if (/\b(taste|food|fresh|cold|stale|spicy|sweet|coffee|tea|panagam|paanagam|snack|quality|flavour|flavor)\b/.test(lower)) {
      detected.push('Food & Beverage Quality');
    }
    if (/\b(price|expensive|cost|value|portion|overpriced|affordable)\b/.test(lower)) {
      detected.push('Pricing & Value');
    }
    if (/\b(clean|hygiene|dirty|ambience|seating|parking|ac|atmosphere)\b/.test(lower)) {
      detected.push('Cleanliness & Ambience');
    }
    if (/\b(pack|parcel|takeaway|delivery|spill|packaging)\b/.test(lower)) {
      detected.push('Packaging & Takeaway');
    }
    return detected.length > 0 ? detected : ['General Experience'];
  };

  for (const r of targetReviews) {
    const rating = Number(r.rating || 0);
    const sentimentRaw = String(r.sentiment || '').toLowerCase();
    const sentiment =
      sentimentRaw === 'positive' || sentimentRaw === 'neutral' || sentimentRaw === 'negative'
        ? sentimentRaw
        : rating >= 4
          ? 'positive'
          : rating === 3
            ? 'neutral'
            : 'negative';

    if (sentiment === 'positive') positive += 1;
    else if (sentiment === 'neutral') neutral += 1;
    else negative += 1;

    const isComplaint = Boolean(r.complaintFlag) || sentiment === 'negative' || rating <= 2;
    if (isComplaint) complaintCount += 1;

    if (r.replyStatus === 'published' || r.workflowStatus === 'replied') {
      repliedCount += 1;
    }

    const comment = String(r.comment || '');
    const explicitTopics = Array.isArray(r.topics)
      ? r.topics.map((t: unknown) => String(t).trim()).filter(Boolean)
      : [];
    const topics = explicitTopics.length > 0 ? explicitTopics : inferTopics(comment);

    if (isComplaint) {
      if (/\b(slow|wait|delay|late|staff|rude|service|server|queue)\b/i.test(comment)) {
        serviceIssueCount += 1;
      }
      if (/\b(taste|cold|stale|quality|burnt|salty|sweet|watery|food|drink)\b/i.test(comment)) {
        foodQualityIssueCount += 1;
      }
      for (const topic of topics) {
        complaintTopics.set(topic, (complaintTopics.get(topic) || 0) + 1);
      }
    } else if (sentiment === 'positive') {
      for (const topic of topics) {
        positiveTopics.set(topic, (positiveTopics.get(topic) || 0) + 1);
      }
    }
  }

  const totalTarget = targetReviews.length;
  const topComplaints = Array.from(complaintTopics.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([topic, count]) => ({
      topic,
      count,
      sharePct: complaintCount > 0 ? roundNum((count / complaintCount) * 100, 1) : 0,
    }));

  const topPositiveThemes = Array.from(positiveTopics.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([topic, count]) => ({
      topic,
      count,
      sharePct: positive > 0 ? roundNum((count / positive) * 100, 1) : 0,
    }));

  const periodAvg = calcAvgRating(periodReviews);
  const priorAvg = calcAvgRating(priorReviews);

  // Anonymized excerpts (zero authorName / emails / phone numbers)
  const anonymizedExcerpts = targetReviews
    .slice(0, 20)
    .map((r) => ({
      rating: Number(r.rating || 0),
      sentiment:
        String(r.sentiment || (Number(r.rating) >= 4 ? 'positive' : Number(r.rating) === 3 ? 'neutral' : 'negative')),
      date: normalizeDateKey(r.reviewDate || r.createdAt) || '',
      source: String(r.source || 'Google'),
      complaintFlag: Boolean(r.complaintFlag) || Number(r.rating) <= 2,
      topics: Array.isArray(r.topics) ? r.topics.map(String).slice(0, 5) : [],
      excerpt: scrubPiiForGemini(String(r.comment || '')).slice(0, 220),
    }));

  return {
    totalReviews: activeReviews.length,
    periodReviewCount: periodReviews.length,
    priorPeriodReviewCount: priorReviews.length,
    reviewVolumeDeltaPct:
      priorReviews.length > 0
        ? computePercentDelta(periodReviews.length, priorReviews.length)
        : null,
    averageRating: calcAvgRating(activeReviews),
    periodAverageRating: periodAvg,
    priorAverageRating: priorAvg,
    ratingDelta:
      periodAvg !== null && priorAvg !== null ? roundNum(periodAvg - priorAvg, 2) : null,
    sentimentBreakdown: {
      positive,
      neutral,
      negative,
      positivePct: totalTarget > 0 ? roundNum((positive / totalTarget) * 100, 1) : null,
      negativePct: totalTarget > 0 ? roundNum((negative / totalTarget) * 100, 1) : null,
    },
    complaintCount,
    complaintRatePct: totalTarget > 0 ? roundNum((complaintCount / totalTarget) * 100, 1) : null,
    replyRatePct: totalTarget > 0 ? roundNum((repliedCount / totalTarget) * 100, 1) : null,
    unrepliedCount: Math.max(0, totalTarget - repliedCount),
    topComplaints,
    topPositiveThemes,
    serviceIssueCount,
    foodQualityIssueCount,
    anonymizedExcerpts,
  };
}

/**
 * Deterministic aggregation of LocalBoost internal marketing, content, POS menu/sales, goals, and anonymized CRM.
 */
export function buildInternalDataSnapshot(params: {
  campaigns: Array<Record<string, any>>;
  contentItems: Array<Record<string, any>>;
  launchBudgetItems: Array<Record<string, any>>;
  posOperatingExpenses: Array<Record<string, any>>;
  posSalesSummaries: Array<Record<string, any>>;
  posProductStats: Array<Record<string, any>>;
  menuItems: Array<Record<string, any>>;
  growthGoals: Array<Record<string, any>>;
  crmCustomers: Array<Record<string, any>>;
  posConnected: boolean;
  ga4Conversions: number | null;
  metaTopPosts: MetaMetricsSnapshot['topPosts'];
  dateWindow: DateWindow;
}): InternalDataSnapshot {
  const {
    campaigns,
    contentItems,
    launchBudgetItems,
    posOperatingExpenses,
    posSalesSummaries,
    posProductStats,
    menuItems,
    growthGoals,
    crmCustomers,
    posConnected,
    ga4Conversions,
    metaTopPosts,
    dateWindow,
  } = params;

  const campaignsInPeriod = campaigns
    .filter((c) => {
      const dt = normalizeDateKey(c.campaignDate || c.createdAt);
      return !dt || isDateInRange(dt, dateWindow.startDate, dateWindow.endDate);
    })
    .slice(0, 20)
    .map((c) => ({
      id: Number(c.id || 0),
      title: String(c.title || ''),
      platform: String(c.platform || 'multi'),
      status: String(c.status || 'planned'),
      objective: String(c.objective || ''),
      campaignDate: normalizeDateKey(c.campaignDate || c.createdAt) || '',
    }));

  const publishedItems = contentItems.filter((c) => c.approvalStatus === 'published');
  const draftOrPendingItems = contentItems.filter((c) =>
    ['draft', 'ready_for_review', 'pending_approval', 'approved'].includes(String(c.approvalStatus || ''))
  );

  const platformCounts = new Map<string, number>();
  for (const item of publishedItems) {
    const p = String(item.platform || 'unknown').toLowerCase();
    platformCounts.set(p, (platformCounts.get(p) || 0) + 1);
  }
  const publishedByPlatform = Array.from(platformCounts.entries())
    .map(([platform, count]) => ({ platform, count }))
    .sort((a, b) => b.count - a.count);

  // Best publishing time analysis ONLY when >= 5 published posts with valid timestamps exist
  const MIN_POSTS_FOR_TIMING = 5;
  const timedPosts: Array<{ ts: Date; engagement: number | null }> = [];
  for (const p of metaTopPosts) {
    const dt = new Date(p.publishedAt);
    if (!Number.isNaN(dt.getTime())) {
      timedPosts.push({ ts: dt, engagement: p.engagement });
    }
  }
  for (const item of publishedItems) {
    if (item.publishedAt) {
      const dt = new Date(String(item.publishedAt));
      if (!Number.isNaN(dt.getTime())) {
        timedPosts.push({ ts: dt, engagement: null });
      }
    }
  }

  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const slotMap = new Map<string, { dayOfWeek: string; hourSlot: string; count: number; engSum: number; engCount: number }>();
  if (timedPosts.length >= MIN_POSTS_FOR_TIMING) {
    for (const tp of timedPosts) {
      const dow = dayNames[tp.ts.getUTCDay()];
      const hr = tp.ts.getUTCHours();
      const bucketStart = Math.floor(hr / 3) * 3;
      const hourSlot = `${String(bucketStart).padStart(2, '0')}:00–${String(bucketStart + 3).padStart(2, '0')}:00 UTC`;
      const key = `${dow}|${hourSlot}`;
      const prev = slotMap.get(key) || { dayOfWeek: dow, hourSlot, count: 0, engSum: 0, engCount: 0 };
      prev.count += 1;
      if (tp.engagement !== null) {
        prev.engSum += tp.engagement;
        prev.engCount += 1;
      }
      slotMap.set(key, prev);
    }
  }

  const topSlots = Array.from(slotMap.values())
    .map((s) => ({
      dayOfWeek: s.dayOfWeek,
      hourSlot: s.hourSlot,
      postCount: s.count,
      avgEngagement: s.engCount > 0 ? roundNum(s.engSum / s.engCount, 1) : null,
    }))
    .sort((a, b) => (b.avgEngagement ?? -1) - (a.avgEngagement ?? -1) || b.postCount - a.postCount)
    .slice(0, 5);

  // Marketing spend from POS operating expenses (category: marketing) + Launch budget marketing items
  const posMktExpenses = posOperatingExpenses.filter((e) => {
    const isMkt = String(e.category || '').toLowerCase() === 'marketing';
    const dt = normalizeDateKey(e.expenseDate);
    return isMkt && (!dt || isDateInRange(dt, dateWindow.startDate, dateWindow.endDate));
  });
  const budgetMktItems = launchBudgetItems.filter((b) =>
    /market|ad|promo|social|seo|influencer|campaign/i.test(`${b.category || ''} ${b.itemName || ''}`)
  );

  const posSpend = posMktExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const budgetSpend = budgetMktItems.reduce((sum, b) => sum + (Number(b.actualAmount) || 0), 0);
  const hasSpendData = posMktExpenses.length > 0 || budgetMktItems.some((b) => Number(b.actualAmount) > 0);
  const marketingSpendTotal = hasSpendData ? roundNum(posSpend + budgetSpend, 2) : null;
  const marketingSpendSource = hasSpendData
    ? [
        posMktExpenses.length > 0 ? 'POS Operating Expenses (marketing)' : null,
        budgetMktItems.some((b) => Number(b.actualAmount) > 0) ? 'Launch Budget Actuals' : null,
      ]
        .filter(Boolean)
        .join(' + ')
    : null;

  // POS Sales & Menu Performance (NEVER inferred from website traffic)
  const periodSales = posSalesSummaries.filter((s) =>
    isDateInRange(normalizeDateKey(s.periodDate), dateWindow.startDate, dateWindow.endDate)
  );
  const effectiveSales = periodSales.length > 0 ? periodSales : posSalesSummaries;
  const verifiedSalesAvailable = effectiveSales.length > 0;
  const totalNetSales = verifiedSalesAvailable
    ? roundNum(effectiveSales.reduce((sum, s) => sum + (Number(s.netSales) || 0), 0), 2)
    : null;
  const totalOrders = verifiedSalesAvailable
    ? Math.round(effectiveSales.reduce((sum, s) => sum + (Number(s.orderCount) || 0), 0))
    : null;
  const avgOrderValue =
    totalNetSales !== null && totalOrders !== null && totalOrders > 0
      ? roundNum(totalNetSales / totalOrders, 2)
      : null;

  const productAgg = new Map<string, { itemName: string; category: string; unitsSold: number; revenue: number }>();
  for (const stat of posProductStats) {
    const dt = normalizeDateKey(stat.periodDate);
    if (periodSales.length > 0 && dt && !isDateInRange(dt, dateWindow.startDate, dateWindow.endDate)) {
      continue;
    }
    const key = String(stat.itemName || stat.externalId || '').trim();
    if (!key) continue;
    const prev = productAgg.get(key) || {
      itemName: key,
      category: String(stat.category || 'Uncategorized'),
      unitsSold: 0,
      revenue: 0,
    };
    prev.unitsSold += Number(stat.unitsSold) || 0;
    prev.revenue += Number(stat.revenue) || 0;
    productAgg.set(key, prev);
  }
  const topSellingItems = Array.from(productAgg.values())
    .map((x) => ({ ...x, unitsSold: Math.round(x.unitsSold), revenue: roundNum(x.revenue, 2) }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);

  // Campaign ROI only when both spend AND conversion or revenue exist
  const roiAvailable =
    marketingSpendTotal !== null &&
    marketingSpendTotal > 0 &&
    ((ga4Conversions !== null && ga4Conversions > 0) || (totalNetSales !== null && totalNetSales > 0));
  const costPerConversion =
    marketingSpendTotal !== null && ga4Conversions !== null && ga4Conversions > 0
      ? roundNum(marketingSpendTotal / ga4Conversions, 2)
      : null;
  const roas =
    marketingSpendTotal !== null && marketingSpendTotal > 0 && totalNetSales !== null
      ? roundNum(totalNetSales / marketingSpendTotal, 2)
      : null;

  const formattedGoals = growthGoals.slice(0, 10).map((g) => {
    const currentVal = Number(g.currentValue || 0);
    const targetVal = Number(g.targetValue || 0);
    const progressPct = targetVal > 0 ? roundNum(Math.min(100, (currentVal / targetVal) * 100), 1) : null;
    return {
      title: String(g.title || ''),
      metricType: String(g.metricType || ''),
      status: String(g.status || 'on_track'),
      currentValue: currentVal,
      targetValue: targetVal,
      unit: String(g.unit || ''),
      progressPct,
    };
  });

  // Anonymized CRM aggregates ONLY (zero customer PII)
  const totalCustomers = crmCustomers.length;
  const optedInCustomers = crmCustomers.filter(
    (c) => Boolean(c.marketingOptIn || c.whatsappOptIn || c.consentStatus === 'opted_in')
  ).length;
  const repeatCustomers = crmCustomers.filter((c) => Number(c.visitCount || c.totalOrders || 0) >= 2).length;
  const segCounts = new Map<string, number>();
  for (const c of crmCustomers) {
    const seg = String(c.segment || c.loyaltyTier || 'Standard');
    segCounts.set(seg, (segCounts.get(seg) || 0) + 1);
  }

  return {
    campaignsTotal: campaigns.length,
    activeCampaigns: campaigns.filter((c) => c.status === 'active').length,
    completedCampaigns: campaigns.filter((c) => c.status === 'completed').length,
    campaignsInPeriod,
    contentPublishedCount: publishedItems.length,
    contentDraftOrPendingCount: draftOrPendingItems.length,
    publishedByPlatform,
    bestPublishingTimeAnalysis: {
      sufficientHistory: timedPosts.length >= MIN_POSTS_FOR_TIMING,
      minimumRequiredPosts: MIN_POSTS_FOR_TIMING,
      measuredPostsCount: timedPosts.length,
      topSlots,
      note:
        timedPosts.length >= MIN_POSTS_FOR_TIMING
          ? `Computed from ${timedPosts.length} published posts with recorded timestamps.`
          : `Insufficient publishing history (${timedPosts.length}/${MIN_POSTS_FOR_TIMING} posts). Publish more tracked posts before recommending optimal times.`,
    },
    marketingSpendTotal,
    marketingSpendSource,
    campaignRoi: {
      available: roiAvailable,
      spend: marketingSpendTotal,
      measuredConversions: ga4Conversions,
      measuredRevenue: totalNetSales,
      costPerConversion,
      roas,
      note: roiAvailable
        ? 'Calculated strictly from recorded marketing expenditure and verified conversion/POS data.'
        : 'ROI unavailable: requires both recorded marketing expenditure and verified conversion or POS sales records.',
    },
    menuPerformance: {
      posConnected,
      verifiedSalesAvailable,
      cannotInferSalesFromTraffic: true,
      totalNetSales,
      totalOrders,
      avgOrderValue,
      topSellingItems,
      menuCatalogCount: menuItems.length,
      note: verifiedSalesAvailable
        ? 'Menu & sales figures sourced exclusively from verified POS records.'
        : 'POS sales/menu velocity data not available for this window. Sales, profit, and food costs are never inferred from website traffic.',
    },
    growthGoals: formattedGoals,
    crmAggregates: {
      authorized: totalCustomers > 0,
      piiExcluded: true,
      totalCustomers,
      optedInCustomers,
      repeatCustomers,
      repeatRatePct: totalCustomers > 0 ? roundNum((repeatCustomers / totalCustomers) * 100, 1) : null,
      segmentBreakdown: Array.from(segCounts.entries())
        .map(([segment, count]) => ({ segment, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
    },
  };
}

/**
 * Deterministic aggregation of verified competitor records (never invents missing competitor stats).
 */
export function buildCompetitorSnapshot(params: {
  competitors: Array<Record<string, any>>;
  restaurantRating: number | null;
}): CompetitorSnapshot {
  const { competitors, restaurantRating } = params;
  const formatted = competitors.slice(0, 15).map((c) => {
    const ratingParsed = c.rating !== undefined && c.rating !== null && c.rating !== ''
      ? Number(String(c.rating).replace(/[^0-9.]/g, ''))
      : NaN;
    const rating = Number.isFinite(ratingParsed) && ratingParsed > 0 && ratingParsed <= 5
      ? roundNum(ratingParsed, 2)
      : null;
    const reviewCount = typeof c.reviewCount === 'number' && Number.isFinite(c.reviewCount)
      ? Math.round(c.reviewCount)
      : null;
    const verifiedFieldsCount =
      c.verifiedFields && typeof c.verifiedFields === 'object'
        ? Object.keys(c.verifiedFields).length
        : 0;
    return {
      name: String(c.name || ''),
      location: String(c.location || ''),
      category: String(c.category || ''),
      rating,
      reviewCount,
      sentimentSummary: c.sentimentSummary ? scrubPiiForGemini(String(c.sentimentSummary)).slice(0, 240) : null,
      verifiedFieldsCount,
      lastSnapshotAt: c.lastSnapshotAt ? String(c.lastSnapshotAt) : null,
    };
  });

  const validRatings = formatted.map((c) => c.rating).filter((n): n is number => n !== null);
  const compAvg =
    validRatings.length > 0
      ? roundNum(validRatings.reduce((a, b) => a + b, 0) / validRatings.length, 2)
      : null;

  return {
    verifiedCount: formatted.length,
    competitors: formatted,
    ratingComparison: {
      restaurantRating,
      competitorAverageRating: compAvg,
      ratingGap:
        restaurantRating !== null && compAvg !== null
          ? roundNum(restaurantRating - compAvg, 2)
          : null,
    },
    note:
      formatted.length > 0
        ? `Grounded strictly in ${formatted.length} verified competitor records stored in Paanagam Intelligence.`
        : 'No verified competitors recorded in Competitor Watch. Competitor metrics are never fabricated.',
  };
}

/**
 * Orchestrates Steps 1–4 of the LocalBoost Data Analysis Workflow:
 * Collect -> Validate completeness & timestamps -> Normalize -> Calculate deterministic backend KPIs.
 */
export function buildDeterministicDataIntelligence(params: {
  restaurantId: number;
  restaurantName: string;
  currency?: string;
  dateWindow: DateWindow;
  selectedSources: DataSourceKey[];
  ga4: Ga4MetricsSnapshot;
  gbp: GbpMetricsSnapshot;
  meta: MetaMetricsSnapshot;
  reviews: ReviewsMetricsSnapshot;
  internal: InternalDataSnapshot;
  competitors: CompetitorSnapshot;
}): DeterministicDataIntelligencePayload {
  const {
    restaurantId,
    restaurantName,
    dateWindow,
    selectedSources,
    ga4,
    gbp,
    meta,
    reviews,
    internal,
    competitors,
  } = params;
  const currency = params.currency || 'INR';
  const generatedAt = new Date().toISOString();

  const missingData: string[] = [];
  const pendingPermissions: string[] = [];

  const sources: Record<DataSourceKey, DataSourceStatus> = {
    ga4: {
      source: 'ga4',
      label: 'Google Analytics 4',
      connected: ga4.connected,
      status: ga4.status,
      lastSyncedAt: ga4.lastSyncedAt,
      freshness: classifyFreshness(ga4.lastSyncedAt),
      recordCount: ga4.dailySeries.length + ga4.landingPages.length,
      dateRange: dateWindow.label,
      missingPermissions: ga4.missingPermissions,
      notes: [ga4.error || ga4.searchConsoleNote],
    },
    gbp: {
      source: 'gbp',
      label: 'Google Business Profile',
      connected: gbp.connected,
      status: gbp.status,
      lastSyncedAt: gbp.lastSyncedAt,
      freshness: classifyFreshness(gbp.lastSyncedAt),
      recordCount: gbp.dailySeries.length + gbp.totalReviews,
      dateRange: dateWindow.label,
      missingPermissions: gbp.connected ? [] : ['https://www.googleapis.com/auth/business.manage'],
      notes: gbp.notes,
    },
    meta: {
      source: 'meta',
      label: 'Meta (Facebook & Instagram)',
      connected: meta.connected,
      status: meta.status,
      lastSyncedAt: meta.lastSyncedAt,
      freshness: classifyFreshness(meta.lastSyncedAt),
      recordCount: meta.dailySeries.length + meta.topPosts.length,
      dateRange: dateWindow.label,
      missingPermissions: meta.missingPermissions,
      notes: meta.error ? [meta.error] : [],
    },
    reviews: {
      source: 'reviews',
      label: 'Customer Reviews',
      connected: reviews.totalReviews > 0,
      status: reviews.totalReviews > 0 ? 'connected' : 'not_connected',
      lastSyncedAt: reviews.totalReviews > 0 ? generatedAt : null,
      freshness: reviews.totalReviews > 0 ? 'fresh' : 'unavailable',
      recordCount: reviews.totalReviews,
      dateRange: dateWindow.label,
      missingPermissions: [],
      notes:
        reviews.totalReviews > 0
          ? [`${reviews.totalReviews} verified reviews (${reviews.periodReviewCount} in selected window)`]
          : ['No customer reviews synced yet.'],
    },
    internal: {
      source: 'internal',
      label: 'Paanagam Intelligence Internal & POS',
      connected:
        internal.campaignsTotal > 0 ||
        internal.contentPublishedCount > 0 ||
        internal.menuPerformance.verifiedSalesAvailable ||
        internal.growthGoals.length > 0,
      status:
        internal.menuPerformance.verifiedSalesAvailable
          ? 'connected'
          : internal.campaignsTotal > 0 || internal.contentPublishedCount > 0
            ? 'partial'
            : 'not_connected',
      lastSyncedAt: generatedAt,
      freshness: 'fresh',
      recordCount:
        internal.campaignsTotal +
        internal.contentPublishedCount +
        internal.menuPerformance.topSellingItems.length +
        internal.growthGoals.length,
      dateRange: dateWindow.label,
      missingPermissions: [],
      notes: [internal.menuPerformance.note],
    },
    competitors: {
      source: 'competitors',
      label: 'Verified Competitors',
      connected: competitors.verifiedCount > 0,
      status: competitors.verifiedCount > 0 ? 'connected' : 'not_connected',
      lastSyncedAt: competitors.competitors[0]?.lastSnapshotAt || null,
      freshness: classifyFreshness(competitors.competitors[0]?.lastSnapshotAt || null),
      recordCount: competitors.verifiedCount,
      dateRange: dateWindow.label,
      missingPermissions: [],
      notes: [competitors.note],
    },
  };

  for (const key of selectedSources) {
    const s = sources[key];
    if (!s.connected) {
      missingData.push(`${s.label} (${s.status.replace(/_/g, ' ')})`);
    }
    for (const perm of s.missingPermissions) {
      pendingPermissions.push(`${s.label}: ${perm}`);
    }
  }
  if (selectedSources.includes('ga4')) {
    missingData.push('Google Search Console (keyword rankings/impressions require separate integration)');
  }
  if (selectedSources.includes('internal') && !internal.menuPerformance.verifiedSalesAvailable) {
    missingData.push('Verified POS sales & menu velocity summaries');
  }

  const connectedSourcesCount = selectedSources.filter((k) => sources[k].connected).length;
  const dataQualityStatus: 'verified' | 'partial' | 'limited' =
    connectedSourcesCount >= Math.max(4, selectedSources.length - 1)
      ? 'verified'
      : connectedSourcesCount >= 2
        ? 'partial'
        : 'limited';

  // Weighted Growth Score computed ONLY from actually available verified domains
  const scoreComponents: Array<{ domain: string; score: number; weight: number }> = [];
  if (selectedSources.includes('gbp') && gbp.completenessScore !== null) {
    scoreComponents.push({ domain: 'Google Business Profile', score: gbp.completenessScore, weight: 0.25 });
  }
  if (selectedSources.includes('reviews') && reviews.sentimentBreakdown.positivePct !== null) {
    const ratingScore = reviews.averageRating !== null ? (reviews.averageRating / 5) * 100 : reviews.sentimentBreakdown.positivePct;
    const revScore = roundNum(ratingScore * 0.6 + reviews.sentimentBreakdown.positivePct * 0.4, 1);
    scoreComponents.push({ domain: 'Customer Sentiment', score: revScore, weight: 0.25 });
  }
  if (selectedSources.includes('ga4') && ga4.connected && ga4.current.engagementRatePct !== null) {
    const engScore = Math.min(100, Math.max(0, ga4.current.engagementRatePct));
    scoreComponents.push({ domain: 'Website Engagement (GA4)', score: engScore, weight: 0.2 });
  }
  if (selectedSources.includes('meta') && meta.connected) {
    const totalMetaReach = (meta.facebook.reach || 0) + (meta.instagram.reach || 0);
    const totalMetaEng = (meta.facebook.engagement || 0) + (meta.instagram.engagement || 0);
    const metaScore =
      totalMetaReach > 0 ? Math.min(100, roundNum((totalMetaEng / totalMetaReach) * 1000 + 40, 1)) : 50;
    scoreComponents.push({ domain: 'Meta Performance', score: metaScore, weight: 0.15 });
  }
  const totalContent = internal.contentPublishedCount + internal.contentDraftOrPendingCount;
  const campaignPublishRatePct =
    totalContent > 0 ? roundNum((internal.contentPublishedCount / totalContent) * 100, 1) : null;
  if (selectedSources.includes('internal') && (campaignPublishRatePct !== null || internal.growthGoals.length > 0)) {
    const goalAvg =
      internal.growthGoals.length > 0
        ? internal.growthGoals.reduce((s, g) => s + (g.progressPct || 0), 0) / internal.growthGoals.length
        : null;
    const effScore =
      campaignPublishRatePct !== null && goalAvg !== null
        ? roundNum(campaignPublishRatePct * 0.5 + goalAvg * 0.5, 1)
        : roundNum(campaignPublishRatePct ?? goalAvg ?? 0, 1);
    scoreComponents.push({ domain: 'Campaign & Goal Execution', score: effScore, weight: 0.15 });
  }

  const totalWeight = scoreComponents.reduce((s, c) => s + c.weight, 0);
  const overallGrowthScore =
    totalWeight > 0
      ? Math.round(scoreComponents.reduce((s, c) => s + c.score * (c.weight / totalWeight), 0))
      : null;

  const metaTotalReach =
    meta.facebook.reach !== null || meta.instagram.reach !== null
      ? (meta.facebook.reach || 0) + (meta.instagram.reach || 0)
      : null;
  const metaPriorReach =
    meta.facebook.priorReach !== null || meta.instagram.priorReach !== null
      ? (meta.facebook.priorReach || 0) + (meta.instagram.priorReach || 0)
      : null;

  // Build unified daily chart series across GA4, GBP, and Meta
  const dateSet = new Set<string>();
  for (const d of ga4.dailySeries) dateSet.add(d.date);
  for (const d of gbp.dailySeries) dateSet.add(d.date);
  for (const d of meta.dailySeries) dateSet.add(d.date);

  const ga4ByDate = new Map(ga4.dailySeries.map((d) => [d.date, d]));
  const gbpByDate = new Map(gbp.dailySeries.map((d) => [d.date, d]));
  const metaByDate = new Map(meta.dailySeries.map((d) => [d.date, d]));

  const dailyTrend = Array.from(dateSet)
    .sort((a, b) => a.localeCompare(b))
    .map((date) => {
      const g4 = ga4ByDate.get(date);
      const gb = gbpByDate.get(date);
      const mt = metaByDate.get(date);
      return {
        date,
        ga4Users: g4 ? g4.users : null,
        ga4OrganicSessions: g4 ? g4.organicSessions : null,
        gbpViews: gb ? gb.views : null,
        gbpInteractions: gb ? gb.interactions : null,
        metaReach: mt ? mt.facebookReach + mt.instagramReach : null,
      };
    });

  const channelComparison = [
    {
      channel: 'Website (GA4)',
      reachOrUsers: ga4.current.totalUsers,
      engagementsOrClicks: ga4.current.sessions,
      status: ga4.status,
    },
    {
      channel: 'Google Business',
      reachOrUsers: gbp.current.totalViews,
      engagementsOrClicks: gbp.current.totalInteractions,
      status: gbp.status,
    },
    {
      channel: 'Facebook',
      reachOrUsers: meta.facebook.reach,
      engagementsOrClicks: meta.facebook.engagement,
      status: meta.facebook.connected ? 'connected' : meta.status,
    },
    {
      channel: 'Instagram',
      reachOrUsers: meta.instagram.reach,
      engagementsOrClicks: meta.instagram.engagement,
      status: meta.instagram.connected ? 'connected' : meta.status,
    },
  ];

  const sentimentTrend = [
    {
      period: dateWindow.label,
      positive: reviews.sentimentBreakdown.positive,
      neutral: reviews.sentimentBreakdown.neutral,
      negative: reviews.sentimentBreakdown.negative,
    },
  ];

  const campaignEffectivenessScore =
    scoreComponents.find((c) => c.domain === 'Campaign & Goal Execution')?.score ?? null;

  const freshnessSummary =
    connectedSourcesCount > 0
      ? `${connectedSourcesCount}/${selectedSources.length} requested sources active as of ${generatedAt}`
      : 'No external analytics sources connected yet; connect GA4, GBP, Meta, or sync Reviews/POS.';

  const fingerprintInput = JSON.stringify({
    restaurantId,
    start: dateWindow.startDate,
    end: dateWindow.endDate,
    selectedSources,
    ga4: ga4.current,
    gbp: { score: gbp.completenessScore, current: gbp.current, totalReviews: gbp.totalReviews },
    meta: { fb: meta.facebook, ig: meta.instagram },
    reviews: {
      total: reviews.totalReviews,
      period: reviews.periodReviewCount,
      avg: reviews.averageRating,
      complaints: reviews.complaintCount,
    },
    internal: {
      campaigns: internal.campaignsTotal,
      published: internal.contentPublishedCount,
      sales: internal.menuPerformance.totalNetSales,
    },
    competitors: competitors.verifiedCount,
  });
  const dataFingerprint = crypto.createHash('sha256').update(fingerprintInput).digest('hex').slice(0, 24);

  return {
    restaurantId,
    restaurantName,
    currency,
    generatedAt,
    dateWindow,
    selectedSources,
    dataFingerprint,
    sources,
    dataQuality: {
      status: dataQualityStatus,
      connectedSourcesCount,
      totalRequestedSources: selectedSources.length,
      missingData: Array.from(new Set(missingData)),
      pendingPermissions: Array.from(new Set(pendingPermissions)),
      freshnessSummary,
    },
    kpis: {
      overallGrowthScore,
      overallGrowthScoreComponents: scoreComponents,
      websiteTrafficUsers: ga4.current.totalUsers,
      websiteTrafficDeltaPct: ga4.deltas.usersPct,
      gbpTotalInteractions: gbp.current.totalInteractions,
      gbpViews: gbp.current.totalViews,
      metaTotalReach,
      metaReachDeltaPct: computePercentDelta(metaTotalReach, metaPriorReach),
      customerSentimentPositivePct: reviews.sentimentBreakdown.positivePct,
      customerAverageRating: reviews.averageRating,
      campaignEffectivenessScore:
        campaignEffectivenessScore !== null ? Math.round(campaignEffectivenessScore) : null,
      campaignPublishRatePct,
    },
    ga4,
    gbp,
    meta,
    reviews,
    internal,
    competitors,
    charts: {
      dailyTrend,
      channelComparison,
      sentimentTrend,
    },
  };
}
