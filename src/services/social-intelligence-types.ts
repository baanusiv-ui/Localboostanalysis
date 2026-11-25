import crypto from 'node:crypto';

export type SocialPlatform = 'facebook' | 'instagram' | 'google_business';
export type SocialPostType = 'Image' | 'Reel' | 'Video' | 'Carousel' | 'Google Update';
export const SOCIAL_POST_CONTENT_TAGS = [
  'Promo',
  'Behind-the-scenes',
  'Community',
  'Menu Showcase',
  'Seasonal & Festival',
  'Customer Proof',
  'Announcement',
] as const;
export type SocialPostContentTag = (typeof SOCIAL_POST_CONTENT_TAGS)[number];
export type SentimentLabel = 'Positive' | 'Negative' | 'Neutral' | 'Mixed';
export type DetectedLanguage = 'en' | 'ta' | 'tanglish' | 'mixed';
export type ReplyTone = 'Friendly' | 'Professional' | 'Warm and personal';
export type ReplyWorkflowStatus =
  | 'unreplied'
  | 'draft'
  | 'previewed'
  | 'approved'
  | 'published'
  | 'rejected'
  | 'publish_failed';

export const RESTAURANT_INTENT_CATEGORIES = [
  'Food quality',
  'Taste',
  'Freshness',
  'Pricing',
  'Service quality',
  'Staff behaviour',
  'Cleanliness',
  'Ambience',
  'Delivery',
  'Waiting time',
  'Customer complaints',
  'Purchase intent',
  'Repeat customer intent',
  'Suggestions',
] as const;

export type RestaurantIntentCategory = (typeof RESTAURANT_INTENT_CATEGORIES)[number];

export const CAMPAIGN_TYPES = [
  'Signature product promotion',
  'Seasonal/festival campaign',
  'Slow-day traffic booster',
  'New item launch',
  'Repeat customer campaign',
  'Combo offer campaign',
  'Review generation campaign',
  'Local awareness campaign',
] as const;

export type SocialCampaignType = (typeof CAMPAIGN_TYPES)[number];

export interface SocialAccountRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  platform: SocialPlatform;
  externalAccountId: string;
  accountName: string;
  username: string | null;
  connectionStatus: 'connected' | 'expired' | 'disconnected' | 'error';
  reconnectWarning: string | null;
  tokenExpiresAt: string | null;
  permissions: string[];
  lastSyncedAt: string | null;
  lastError: string | null;
  metadata: Record<string, unknown>;
  updatedAt: string;
}

export interface SocialPostMetricSnapshot {
  id: number;
  restaurantId: number;
  socialPostId: number;
  platform: SocialPlatform;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  reach: number | null;
  impressions: number | null;
  views: number | null;
  saves: number | null;
  engagement: number | null;
  engagementRate: number | null; // engagement / reach * 100
  profileVisits: number | null;
  linkClicks: number | null;
  ctaClicks: number | null;
  organicReach: number | null;
  paidReach: number | null;
  organicImpressions: number | null;
  paidImpressions: number | null;
  unsupportedMetrics: string[];
  missingPermissions: string[];
  gbpProfilePerformance?: {
    calls: number | null;
    websiteClicks: number | null;
    directionRequests: number | null;
    searchImpressions: number | null;
    mapsImpressions: number | null;
    totalProfileViews: number | null;
  } | null;
  snapshotAt: string; // UTC ISO
}

export interface SocialPostRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  socialAccountId: number | null;
  campaignId: number | null;
  contentItemId: number | null;
  platform: SocialPlatform;
  externalPostId: string;
  accountName: string;
  postType: SocialPostType;
  caption: string;
  mediaUrl: string | null;
  thumbnailUrl: string | null;
  permalinkUrl: string | null;
  publishingStatus: string;
  publishedAt: string; // UTC ISO
  lastSyncedAt: string; // UTC ISO
  menuTags: string[];
  contentType?: SocialPostContentTag | null;
  contentTags?: SocialPostContentTag[];
  contentTagSource?: 'gemini_ai' | 'manual' | null;
  contentTagConfidence?: number | null;
  contentTagHash?: string | null;
  contentTaggedAt?: string | null;
  rawMetadata: Record<string, unknown>;
  updatedAt: string;
}

export interface SocialCommentRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  socialPostId: number | null;
  platform: SocialPlatform;
  externalCommentId: string;
  parentCommentId: string | null;
  authorName: string;
  message: string;
  contentHash: string;
  detectedLanguage: DetectedLanguage;
  commentedAt: string; // UTC ISO
  replyStatus: ReplyWorkflowStatus;
  publishedReplyText: string | null;
  publishedReplyExternalId: string | null;
  repliedAt: string | null;
  rating?: number | null;
  targetType: 'comment' | 'review';
  sourceReviewId?: number | null;
  rawMetadata: Record<string, unknown>;
  updatedAt: string;
}

export interface SentimentAnalysisRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  targetType: 'comment' | 'review';
  targetId: number; // socialCommentId or socialReviewId
  platform: SocialPlatform;
  socialPostId: number | null;
  contentHash: string;
  sentiment: SentimentLabel;
  sentimentScore: number; // -100..100
  detectedLanguage: DetectedLanguage;
  sarcasmDetected: boolean;
  intents: RestaurantIntentCategory[];
  mentionedProducts: string[];
  requestedMenuItems: string[];
  complaintCategory: string | null;
  escalationRequired: boolean;
  summary: string;
  provider: string;
  model: string;
  analyzedAt: string;
}

export interface AiReplyDraftRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  targetType: 'comment' | 'review';
  targetId: number;
  platform: SocialPlatform;
  version: number;
  customerLanguage: DetectedLanguage;
  selectedTone: ReplyTone;
  friendlyDraft: string;
  professionalDraft: string;
  warmPersonalDraft: string;
  activeDraftText: string;
  escalationWarning: string | null;
  status: ReplyWorkflowStatus;
  approvedVersion: number | null;
  approvedByUid: string | null;
  approvedByEmail: string | null;
  approvedAt: string | null;
  provider: string;
  model: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReplyPublicationLogRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  draftId: number | null;
  targetType: 'comment' | 'review';
  targetId: number;
  platform: SocialPlatform;
  action: 'approved' | 'edited' | 'published' | 'verified' | 'publish_failed' | 'duplicate_blocked';
  publishedText: string;
  externalReplyId: string | null;
  httpStatus: number | null;
  verified: boolean;
  retryCount: number;
  errorMessage: string | null;
  actorUid: string;
  actorEmail: string | null;
  createdAt: string;
}

export interface GrowthInsightRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  insightType:
    | 'best_post'
    | 'lowest_post'
    | 'best_timing'
    | 'format_winner'
    | 'food_category'
    | 'offer_response'
    | 'customer_objection'
    | 'competitor_opportunity'
    | 'campaign_learning';
  title: string;
  supportingData: Record<string, unknown>;
  measuredFacts: string[];
  aiPredictions: string[];
  reason: string;
  expectedOutcome: string;
  priority: 'P1' | 'P2' | 'P3';
  recommendedAction: string;
  relatedCampaignSuggestion: {
    campaignType: SocialCampaignType;
    title: string;
    objective: string;
    platform: string;
    contentFormat: string;
    productOrService: string;
  };
  confidence: 'high' | 'medium' | 'low';
  status: 'open' | 'converted_to_campaign' | 'dismissed';
  createdAt: string;
}

export interface CampaignInsightRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  campaignId: number | null;
  contentItemId: number | null;
  sourceInsightId: number | null;
  campaignType: SocialCampaignType;
  title: string;
  objective: string;
  targetAudience: string;
  productOrService: string;
  platform: string;
  durationDays: number;
  contentFormat: string;
  tamilFirstCaption: string;
  englishCaption: string;
  imageBrief: string;
  cta: string;
  recommendedSchedule: {
    bestDays: string[];
    bestTimeIst: string;
    postingCadence: string;
    scheduledStartDate?: string | null;
  };
  kpiTargets: {
    targetReach: number | null;
    targetEngagementRatePct: number | null;
    targetComments: number | null;
    targetPositiveSentimentPct: number | null;
  };
  budgetSuggestion: string;
  approvalStatus: 'draft' | 'scheduled' | 'approved' | 'published' | 'completed';
  createdAt: string;
  updatedAt: string;
}

export interface CampaignPerformanceRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  campaignId: number | null;
  campaignInsightId: number | null;
  linkedSocialPostIds: number[];
  actualMetrics: {
    postsCount: number;
    totalReach: number | null;
    totalImpressions: number | null;
    totalEngagement: number | null;
    avgEngagementRatePct: number | null;
    totalComments: number;
    totalShares: number | null;
    totalSaves: number | null;
  };
  targetMetrics: CampaignInsightRecord['kpiTargets'];
  kpiComparison: {
    reachAchievementPct: number | null;
    engagementRateDeltaPts: number | null;
    commentsAchievementPct: number | null;
    sentimentAchievementPts: number | null;
    overallStatus: 'exceeded' | 'on_track' | 'underperformed' | 'insufficient_data';
  };
  commentSentimentSummary: {
    totalComments: number;
    positivePct: number | null;
    negativePct: number | null;
    neutralPct: number | null;
    mixedPct: number | null;
    topThemes: string[];
  };
  winningContentNotes: string[];
  underperformingNotes: string[];
  learningSummary: string;
  fedBackToGrowth: boolean;
  evaluatedAt: string;
}

export interface AnalyticsSyncLogRecord {
  id: number;
  restaurantId: number;
  ownerUid: string;
  platform: SocialPlatform | 'all';
  status: 'success' | 'partial' | 'token_expired' | 'rate_limited' | 'error';
  postsFetched: number;
  postsUpserted: number;
  commentsFetched: number;
  reviewsFetched: number;
  metricsSnapshotsSaved: number;
  rateLimited: boolean;
  tokenExpired: boolean;
  errorMessage: string | null;
  durationMs: number;
  createdAt: string;
}

export function computeContentHash(text: string): string {
  return crypto
    .createHash('sha256')
    .update(String(text || '').trim().toLowerCase())
    .digest('hex')
    .slice(0, 32);
}

export function computeEngagementRate(
  engagement: number | null | undefined,
  reach: number | null | undefined
): number | null {
  if (
    engagement === null ||
    engagement === undefined ||
    reach === null ||
    reach === undefined ||
    !Number.isFinite(engagement) ||
    !Number.isFinite(reach) ||
    reach <= 0
  ) {
    return null;
  }
  return Math.round((engagement / reach) * 10000) / 100;
}

export function computePercentChange(
  current: number | null | undefined,
  previous: number | null | undefined
): number | null {
  if (
    current === null ||
    current === undefined ||
    previous === null ||
    previous === undefined ||
    !Number.isFinite(current) ||
    !Number.isFinite(previous)
  ) {
    return null;
  }
  if (previous === 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

export interface PreviousPeriodComparison {
  deltaAbs: number | null;
  deltaPct: number | null;
  direction: 'up' | 'down' | 'flat' | 'none';
  comparisonLabel: string | null;
}

export function computePreviousPeriodComparison(
  current: number | null | undefined,
  previous: number | null | undefined
): PreviousPeriodComparison {
  const deltaPct = computePercentChange(current, previous);
  if (
    deltaPct === null ||
    current === null ||
    current === undefined ||
    previous === null ||
    previous === undefined
  ) {
    return {
      deltaAbs: null,
      deltaPct: null,
      direction: 'none',
      comparisonLabel: null,
    };
  }
  const deltaAbs = Math.round((current - previous) * 100) / 100;
  const direction: PreviousPeriodComparison['direction'] =
    deltaPct > 0 ? 'up' : deltaPct < 0 ? 'down' : 'flat';
  const sign = deltaPct > 0 ? '+' : '';
  return {
    deltaAbs,
    deltaPct,
    direction,
    comparisonLabel: `${sign}${deltaPct}% vs previous period`,
  };
}

export function formatIstTimestamp(utcIso: string | null | undefined): string | null {
  if (!utcIso) return null;
  const d = new Date(utcIso);
  if (Number.isNaN(d.getTime())) return null;
  return `${new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d)} IST`;
}

export function extractIstDayAndHour(utcIso: string): { dayOfWeek: string; hour: number; dateIst: string } {
  const d = new Date(utcIso);
  if (Number.isNaN(d.getTime())) {
    return { dayOfWeek: 'Unknown', hour: 12, dateIst: '' };
  }
  const dayOfWeek = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
  }).format(d);
  const hourStr = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hour12: false,
  }).format(d);
  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
  const parsedHour = Number(hourStr);
  return {
    dayOfWeek,
    hour: Number.isFinite(parsedHour) ? parsedHour % 24 : 12,
    dateIst: dateParts,
  };
}

export function detectLanguageHeuristic(text: string): DetectedLanguage {
  const clean = String(text || '').trim();
  if (!clean) return 'en';
  const hasTamilScript = /[\u0B80-\u0BFF]/.test(clean);
  const hasLatin = /[A-Za-z]/.test(clean);
  if (hasTamilScript && hasLatin) return 'mixed';
  if (hasTamilScript) return 'ta';

  // Common Tamil words written in Roman script (Tanglish)
  const tanglishTokens =
    /\b(nalla|romba|semma|supera|superaa|mass|mokka|mokkai|kevalam|konjam|iruku|irukku|irundhuchu|irunthuchu|illa|illai|saapadu|sapadu|saptom|saptu|kudichen|kudichom|kadai|hotel|anna|akka|bro|machan|da|di|pa|paa|vaanga|ponga|vandhom|varuvom|taste\s+illa|worth\s+illa|paisa|vilai|athigam|kammi|late\s+aaguthu|suda|chooda|sambar|dosa|dosai|idli|vada|paanagam|panagam|sukku|karupatti|elaneer|thalaiva|vera\s+level|sema|kandippa|romba\s+nalla|konjam\s+kooda|ennada|ipdi|eppadi)\b/i;
  if (tanglishTokens.test(clean)) {
    return 'tanglish';
  }
  return 'en';
}

export function normalizeSocialPostContentTag(raw: unknown): SocialPostContentTag | null {
  const clean = String(raw || '').trim();
  if (!clean) return null;
  const exact = SOCIAL_POST_CONTENT_TAGS.find(
    (tag) => tag.toLowerCase() === clean.toLowerCase()
  );
  if (exact) return exact;
  const lower = clean.toLowerCase();
  if (/promo|offer|discount|deal|combo|coupon|sale|launch|limited/i.test(lower)) return 'Promo';
  if (/behind|kitchen|chef|making|prep|bts|recipe|craft|team/i.test(lower)) return 'Behind-the-scenes';
  if (/communit|guest|family|story|local|poll|question|culture|people|shoutout/i.test(lower)) return 'Community';
  if (/menu|dish|food|drink|beverage|coffee|dessert|signature|taste|showcase/i.test(lower)) return 'Menu Showcase';
  if (/season|festival|pongal|diwali|christmas|new year|summer|monsoon|holiday|weekend/i.test(lower)) return 'Seasonal & Festival';
  if (/review|testimonial|proof|rating|customer|feedback|award/i.test(lower)) return 'Customer Proof';
  if (/announce|update|timing|hour|open|new branch|event|notice/i.test(lower)) return 'Announcement';
  return null;
}

export function computePostContentTagHash(postType: string, caption: string): string {
  return computeContentHash(`${String(postType || '').trim()}::${String(caption || '').trim()}`);
}

export type EngagementAlertType = 'high' | 'low';
export type EngagementAlertSeverity = 'critical' | 'warning';

export interface SocialEngagementAlert {
  id: string;
  postId: number;
  externalPostId: string;
  platform: SocialPlatform;
  accountName: string;
  postType: SocialPostType;
  contentType: SocialPostContentTag | null;
  contentTags: SocialPostContentTag[];
  captionExcerpt: string;
  publishedAt: string;
  publishedAtIst: string | null;
  alertType: EngagementAlertType;
  severity: EngagementAlertSeverity;
  engagementRate: number;
  baselineAvgEngagementRate: number;
  deltaPp: number;
  deltaPctVsAvg: number | null;
  zScore: number | null;
  reach: number | null;
  engagement: number | null;
  headline: string;
  recommendedAction: string;
}

export interface SocialEngagementAlertsSummary {
  windowDays: number;
  thresholdPct: number;
  baselineAvgEngagementRate: number | null;
  baselineStdDev: number | null;
  sampleSize: number;
  highCount: number;
  lowCount: number;
  totalAlerts: number;
  availableContentTypes: SocialPostContentTag[];
  alerts: SocialEngagementAlert[];
}

export function computeEngagementRateAlerts(params: {
  posts: SocialPostRecord[];
  snapshots30d: SocialPostMetricSnapshot[];
  latestMetricsByPost: Map<
    number,
    { latest: SocialPostMetricSnapshot; previous: SocialPostMetricSnapshot | null }
  >;
  windowDays?: number;
  thresholdPct?: number;
}): {
  summary: SocialEngagementAlertsSummary;
  byPostId: Map<number, SocialEngagementAlert>;
} {
  const windowDays = Math.max(1, Math.round(params.windowDays ?? 30));
  const thresholdPct = Math.min(100, Math.max(10, Math.round(params.thresholdPct ?? 30)));

  // Use each post's latest valid engagementRate within the 30-day social_post_metrics window
  const latest30dByPost = new Map<number, SocialPostMetricSnapshot>();
  for (const snap of params.snapshots30d) {
    if (snap.unsupportedMetrics?.includes('engagementRate')) continue;
    if (snap.engagementRate === null || snap.engagementRate === undefined || !Number.isFinite(snap.engagementRate)) {
      continue;
    }
    const existing = latest30dByPost.get(snap.socialPostId);
    if (!existing || snap.snapshotAt.localeCompare(existing.snapshotAt) >= 0) {
      latest30dByPost.set(snap.socialPostId, snap);
    }
  }

  const baselineRates = Array.from(latest30dByPost.values())
    .map((s) => s.engagementRate as number)
    .filter((v) => Number.isFinite(v));

  const sampleSize = baselineRates.length;
  const rawMean =
    sampleSize > 0 ? baselineRates.reduce((acc, v) => acc + v, 0) / sampleSize : null;
  const baselineAvgEngagementRate =
    rawMean !== null ? Math.round(rawMean * 100) / 100 : null;
  const rawVariance =
    rawMean !== null && sampleSize > 0
      ? baselineRates.reduce((acc, v) => acc + (v - rawMean) ** 2, 0) / sampleSize
      : null;
  const rawStdDev = rawVariance !== null ? Math.sqrt(rawVariance) : null;
  const baselineStdDev = rawStdDev !== null ? Math.round(rawStdDev * 100) / 100 : null;

  const byPostId = new Map<number, SocialEngagementAlert>();

  if (sampleSize < 2 || rawMean === null) {
    return {
      summary: {
        windowDays,
        thresholdPct,
        baselineAvgEngagementRate,
        baselineStdDev,
        sampleSize,
        highCount: 0,
        lowCount: 0,
        totalAlerts: 0,
        availableContentTypes: [],
        alerts: [],
      },
      byPostId,
    };
  }

  const criticalPctThreshold = Math.round(thresholdPct * 1.67);

  for (const post of params.posts) {
    const latestMetric =
      params.latestMetricsByPost.get(post.id)?.latest || latest30dByPost.get(post.id) || null;
    if (!latestMetric) continue;
    if (latestMetric.unsupportedMetrics?.includes('engagementRate')) continue;
    if (
      latestMetric.engagementRate === null ||
      latestMetric.engagementRate === undefined ||
      !Number.isFinite(latestMetric.engagementRate)
    ) {
      continue;
    }

    const rate = latestMetric.engagementRate;
    const deltaPp = Math.round((rate - rawMean) * 100) / 100;
    const deltaPctVsAvg =
      rawMean > 0 ? Math.round(((rate - rawMean) / rawMean) * 1000) / 10 : null;
    const zScore =
      rawStdDev !== null && rawStdDev > 0
        ? Math.round(((rate - rawMean) / rawStdDev) * 100) / 100
        : null;

    const isHigh =
      rate > rawMean &&
      ((deltaPctVsAvg !== null && deltaPctVsAvg >= thresholdPct) ||
        (zScore !== null && zScore >= 1.25 && deltaPp >= 0.5));
    const isLow =
      rate < rawMean &&
      ((deltaPctVsAvg !== null && deltaPctVsAvg <= -thresholdPct) ||
        (zScore !== null && zScore <= -1.25 && deltaPp <= -0.5));

    if (!isHigh && !isLow) continue;

    const alertType: EngagementAlertType = isHigh ? 'high' : 'low';
    const severity: EngagementAlertSeverity =
      (deltaPctVsAvg !== null && Math.abs(deltaPctVsAvg) >= criticalPctThreshold) ||
      (zScore !== null && Math.abs(zScore) >= 1.75)
        ? 'critical'
        : 'warning';

    const signedPct =
      deltaPctVsAvg !== null ? `${deltaPctVsAvg > 0 ? '+' : ''}${deltaPctVsAvg}%` : `${deltaPp > 0 ? '+' : ''}${deltaPp}pp`;
    const directionWord = alertType === 'high' ? 'above' : 'below';
    const captionTrim = String(post.caption || '').trim();
    const captionExcerpt =
      captionTrim.length > 96
        ? `${captionTrim.slice(0, 93)}...`
        : captionTrim || `(${post.postType} · ${post.externalPostId})`;

    const normalizedPrimary = post.contentType ?? (post.contentTags?.[0] ?? null);
    const normalizedTags = Array.isArray(post.contentTags)
      ? post.contentTags
      : normalizedPrimary
        ? [normalizedPrimary]
        : [];

    const alert: SocialEngagementAlert = {
      id: `eng_alert_${post.id}`,
      postId: post.id,
      externalPostId: post.externalPostId,
      platform: post.platform,
      accountName: post.accountName,
      postType: post.postType,
      contentType: normalizedPrimary,
      contentTags: normalizedTags,
      captionExcerpt,
      publishedAt: post.publishedAt,
      publishedAtIst: formatIstTimestamp(post.publishedAt),
      alertType,
      severity,
      engagementRate: Math.round(rate * 100) / 100,
      baselineAvgEngagementRate: baselineAvgEngagementRate!,
      deltaPp,
      deltaPctVsAvg,
      zScore,
      reach: latestMetric.reach ?? null,
      engagement: latestMetric.engagement ?? null,
      headline: `Engagement rate ${Math.round(rate * 100) / 100}% is ${signedPct} ${directionWord} the ${windowDays}-day average (${baselineAvgEngagementRate}%)`,
      recommendedAction:
        alertType === 'high'
          ? 'Strong audience resonance — inspect top-performing hook & comments and consider boosting or replicating this format.'
          : 'Underperforming vs 30-day norm — inspect Post Details to review caption hook, posting time, and audience replies.',
    };

    byPostId.set(post.id, alert);
  }

  const alerts = Array.from(byPostId.values()).sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    const magA = Math.abs(a.deltaPctVsAvg ?? a.deltaPp);
    const magB = Math.abs(b.deltaPctVsAvg ?? b.deltaPp);
    return magB - magA;
  });

  const availableContentTypes = Array.from(
    new Set(
      alerts
        .flatMap((a) => (a.contentTags.length > 0 ? a.contentTags : a.contentType ? [a.contentType] : []))
        .filter((t): t is SocialPostContentTag => Boolean(t))
    )
  );

  return {
    summary: {
      windowDays,
      thresholdPct,
      baselineAvgEngagementRate,
      baselineStdDev,
      sampleSize,
      highCount: alerts.filter((a) => a.alertType === 'high').length,
      lowCount: alerts.filter((a) => a.alertType === 'low').length,
      totalAlerts: alerts.length,
      availableContentTypes,
      alerts,
    },
    byPostId,
  };
}

