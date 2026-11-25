import crypto from 'crypto';
import type {
  NegativeSentimentTrendAlert,
  ReviewAnalysisItem,
  ReviewItem,
  ReviewResponseItem,
  ReviewResponseTemplateCategory,
  ReviewSentimentTrendsReport,
  ReviewsOverviewMetrics,
  ReviewTopicCategory,
  ReviewWorkflowStatus,
  SentimentTrendPeriodPoint,
  TopicSentimentTrendSummary,
} from '../lib/api.ts';
import {
  AiProviderError,
  analyseReviews,
  generateStructuredOutput,
} from './ai-provider.ts';

export const REVIEW_TOPICS: ReviewTopicCategory[] = [
  'Food',
  'Taste',
  'Price',
  'Service',
  'Staff',
  'Hygiene',
  'Ambience',
  'Waiting Time',
  'Delivery',
  'Other',
];

export const REVIEW_TEMPLATE_CATEGORIES: ReviewResponseTemplateCategory[] = [
  'positive',
  'neutral',
  'negative',
  'apology',
  'service_recovery',
  'general',
];

export function validateAndSanitizeReviewTemplateInput(raw: {
  title?: unknown;
  category?: unknown;
  language?: unknown;
  body?: unknown;
}): {
  title: string;
  category: ReviewResponseTemplateCategory;
  language: 'en' | 'ta' | 'bilingual';
  body: string;
} {
  const title = String(raw.title ?? '').trim();
  if (!title) {
    throw new Error('Template title is required.');
  }
  if (title.length > 120) {
    throw new Error('Template title must be 120 characters or fewer.');
  }

  const body = String(raw.body ?? '').trim();
  if (!body) {
    throw new Error('Template response text is required.');
  }
  if (body.length > 2000) {
    throw new Error('Template response text must be 2000 characters or fewer.');
  }

  const rawCategory = String(raw.category ?? 'general').trim().toLowerCase();
  const category = (
    REVIEW_TEMPLATE_CATEGORIES.includes(rawCategory as ReviewResponseTemplateCategory)
      ? rawCategory
      : 'general'
  ) as ReviewResponseTemplateCategory;

  const rawLanguage = String(raw.language ?? '').trim().toLowerCase();
  const bodyWithoutPlaceholders = body.replace(/\{\{\s*[a-zA-Z0-9_]+\s*\}\}/g, '');
  const language: 'en' | 'ta' | 'bilingual' =
    rawLanguage === 'en' || rawLanguage === 'ta' || rawLanguage === 'bilingual'
      ? rawLanguage
      : detectLanguageFromText(bodyWithoutPlaceholders);

  return { title, category, language, body };
}

export function renderReviewResponseTemplate(
  templateBody: string,
  vars: {
    customerName?: string | null;
    restaurantName?: string | null;
    rating?: number | null;
  }
): string {
  const customerName = String(vars.customerName || 'Valued Guest').trim() || 'Valued Guest';
  const restaurantName = String(vars.restaurantName || 'our restaurant').trim() || 'our restaurant';
  const ratingText =
    typeof vars.rating === 'number' && Number.isFinite(vars.rating) ? `${vars.rating}/5` : '';

  return String(templateBody || '')
    .replace(/\{\{\s*customerName\s*\}\}/gi, customerName)
    .replace(/\{\{\s*restaurantName\s*\}\}/gi, restaurantName)
    .replace(/\{\{\s*rating\s*\}\}/gi, ratingText);
}

export interface ReviewFilterParams {
  range?: 'today' | '7d' | '30d' | '90d' | 'custom' | 'all';
  startDate?: string;
  endDate?: string;
  source?: string;
  rating?: number | null;
  sentiment?: string;
  status?: string;
  topic?: string;
  search?: string;
  referenceDate?: Date;
}

export function detectLanguageFromText(text: string): 'en' | 'ta' | 'bilingual' {
  const hasTamil = /[\u0B80-\u0BFF]/.test(text || '');
  const hasLatin = /[a-zA-Z]/.test(text || '');
  if (hasTamil && hasLatin) return 'bilingual';
  if (hasTamil) return 'ta';
  return 'en';
}

export function computeReviewCommentHash(comment: string): string {
  return crypto
    .createHash('sha256')
    .update(String(comment || '').trim().toLowerCase())
    .digest('hex')
    .slice(0, 32);
}

export function inferEffectiveWorkflowStatus(
  review: ReviewItem,
  analysis?: ReviewAnalysisItem,
  response?: ReviewResponseItem
): ReviewWorkflowStatus {
  if (review.archivedAt || review.workflowStatus === 'archived') return 'archived';
  if (response?.status === 'published' || review.replyStatus === 'published') return 'replied';
  if (response?.status === 'publish_failed') return 'reply_failed';
  if (
    response?.status === 'approved' &&
    response.approvedVersion === response.version
  ) {
    return 'approved';
  }
  if (response?.status === 'awaiting_approval') return 'awaiting_approval';
  if (response?.status === 'draft_ready' || review.replyStatus === 'draft') {
    return 'draft_ready';
  }
  if (
    review.complaintFlag ||
    review.rating <= 2 ||
    analysis?.urgency === 'high' ||
    analysis?.urgency === 'critical'
  ) {
    return 'needs_attention';
  }
  if (analysis) return 'analysed';
  return review.workflowStatus || 'new';
}

export function filterReviews(
  reviews: ReviewItem[],
  analysesByReviewId: Map<number, ReviewAnalysisItem>,
  responsesByReviewId: Map<number, ReviewResponseItem>,
  filters: ReviewFilterParams
): ReviewItem[] {
  const ref = filters.referenceDate || new Date();
  const refDay = ref.toISOString().slice(0, 10);
  let minDateStr: string | null = null;
  let maxDateStr: string | null = null;

  const range = filters.range || 'all';
  if (range === 'today') {
    minDateStr = refDay;
    maxDateStr = refDay;
  } else if (range === '7d' || range === '30d' || range === '90d') {
    const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
    const d = new Date(ref.getTime());
    d.setUTCDate(d.getUTCDate() - (days - 1));
    minDateStr = d.toISOString().slice(0, 10);
    maxDateStr = refDay;
  } else if (range === 'custom') {
    if (filters.startDate) minDateStr = filters.startDate.slice(0, 10);
    if (filters.endDate) maxDateStr = filters.endDate.slice(0, 10);
  }

  const searchLower = (filters.search || '').trim().toLowerCase();

  return reviews.filter((r) => {
    const revDate = String(r.reviewDate || r.createdAt || '').slice(0, 10);
    if (minDateStr && revDate && revDate < minDateStr) return false;
    if (maxDateStr && revDate && revDate > maxDateStr) return false;

    if (filters.source && filters.source !== 'all') {
      if (String(r.source || '').toLowerCase() !== filters.source.toLowerCase()) return false;
    }

    if (filters.rating && Number(filters.rating) >= 1 && Number(filters.rating) <= 5) {
      if (Number(r.rating) !== Number(filters.rating)) return false;
    }

    const analysis = analysesByReviewId.get(r.id);
    const response = responsesByReviewId.get(r.id);
    const effectiveSentiment = (
      analysis?.sentiment ||
      r.sentiment ||
      (r.rating >= 4 ? 'positive' : r.rating === 3 ? 'neutral' : 'negative')
    ).toLowerCase();

    if (filters.sentiment && filters.sentiment !== 'all') {
      if (effectiveSentiment !== filters.sentiment.toLowerCase()) return false;
    }

    const effectiveStatus = inferEffectiveWorkflowStatus(r, analysis, response);
    if (filters.status && filters.status !== 'all') {
      if (effectiveStatus !== filters.status) return false;
    }

    if (filters.topic && filters.topic !== 'all') {
      const mainTopic = analysis?.mainTopic || r.topics?.[0] || 'Other';
      if (mainTopic.toLowerCase() !== filters.topic.toLowerCase()) return false;
    }

    if (searchLower) {
      const haystack = [
        r.authorName,
        r.comment,
        r.source,
        r.locationName || '',
        analysis?.summary || '',
        analysis?.mainTopic || '',
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(searchLower)) return false;
    }

    return true;
  });
}

export function computeReviewsOverview(
  allReviews: ReviewItem[],
  analyses: ReviewAnalysisItem[],
  responses: ReviewResponseItem[],
  filters: ReviewFilterParams = {}
): ReviewsOverviewMetrics {
  const analysesByReview = new Map<number, ReviewAnalysisItem>();
  for (const a of analyses) {
    analysesByReview.set(a.reviewId, a);
  }
  const responsesByReview = new Map<number, ReviewResponseItem>();
  for (const resp of responses) {
    responsesByReview.set(resp.reviewId, resp);
  }

  const scoped = filterReviews(allReviews, analysesByReview, responsesByReview, filters).filter(
    (r) => inferEffectiveWorkflowStatus(r, analysesByReview.get(r.id), responsesByReview.get(r.id)) !== 'archived'
  );

  const totalReviews = scoped.length;
  const averageRating =
    totalReviews > 0
      ? Number((scoped.reduce((acc, r) => acc + Number(r.rating || 0), 0) / totalReviews).toFixed(2))
      : null;

  const ratingDistribution = [5, 4, 3, 2, 1].map((star) => {
    const count = scoped.filter((r) => Number(r.rating) === star).length;
    return {
      star,
      count,
      pct: totalReviews > 0 ? Math.round((count / totalReviews) * 100) : 0,
    };
  });

  let positiveCount = 0;
  let neutralCount = 0;
  let negativeCount = 0;
  let unansweredCount = 0;
  let needsAttentionCount = 0;
  let repliedCount = 0;

  const trendMap = new Map<string, { sum: number; count: number }>();
  const sourceMap = new Map<string, { total: number; ratingSum: number; replied: number }>();
  const patternMap = new Map<
    string,
    { topic: string; sentiment: 'Positive' | 'Neutral' | 'Negative'; count: number; sampleSummary: string }
  >();

  for (const r of scoped) {
    const analysis = analysesByReview.get(r.id);
    const response = responsesByReview.get(r.id);
    const effStatus = inferEffectiveWorkflowStatus(r, analysis, response);
    const sRaw = (
      analysis?.sentiment ||
      r.sentiment ||
      (r.rating >= 4 ? 'Positive' : r.rating === 3 ? 'Neutral' : 'Negative')
    ).toLowerCase();

    const sentimentNormalized: 'Positive' | 'Neutral' | 'Negative' =
      sRaw === 'positive' ? 'Positive' : sRaw === 'negative' ? 'Negative' : 'Neutral';

    if (sentimentNormalized === 'Positive') positiveCount += 1;
    else if (sentimentNormalized === 'Negative') negativeCount += 1;
    else neutralCount += 1;

    if (effStatus === 'replied') {
      repliedCount += 1;
    } else {
      unansweredCount += 1;
    }
    if (effStatus === 'needs_attention' || effStatus === 'reply_failed') {
      needsAttentionCount += 1;
    }

    const dayKey = String(r.reviewDate || r.createdAt || '').slice(0, 10) || 'Unknown';
    const prevTrend = trendMap.get(dayKey) || { sum: 0, count: 0 };
    prevTrend.sum += Number(r.rating || 0);
    prevTrend.count += 1;
    trendMap.set(dayKey, prevTrend);

    const srcKey = r.source || 'Google Business';
    const prevSrc = sourceMap.get(srcKey) || { total: 0, ratingSum: 0, replied: 0 };
    prevSrc.total += 1;
    prevSrc.ratingSum += Number(r.rating || 0);
    if (effStatus === 'replied') prevSrc.replied += 1;
    sourceMap.set(srcKey, prevSrc);

    const patternKey =
      analysis?.recurringPatternKey ||
      `${(analysis?.mainTopic || r.topics?.[0] || 'Other').toLowerCase()}:${sentimentNormalized.toLowerCase()}`;
    const prevPat = patternMap.get(patternKey) || {
      topic: analysis?.mainTopic || r.topics?.[0] || 'Other',
      sentiment: sentimentNormalized,
      count: 0,
      sampleSummary: analysis?.summary || r.comment.slice(0, 140),
    };
    prevPat.count += 1;
    patternMap.set(patternKey, prevPat);
  }

  const ratingTrend = Array.from(trendMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, agg]) => ({
      date,
      avgRating: Number((agg.sum / agg.count).toFixed(2)),
      count: agg.count,
    }));

  const sourcePerformance = Array.from(sourceMap.entries())
    .sort(([, a], [, b]) => b.total - a.total)
    .map(([source, agg]) => ({
      source,
      total: agg.total,
      avgRating: agg.total > 0 ? Number((agg.ratingSum / agg.total).toFixed(2)) : null,
      repliedCount: agg.replied,
      responseRatePct: agg.total > 0 ? Math.round((agg.replied / agg.total) * 100) : null,
    }));

  const recurringPatterns = Array.from(patternMap.entries())
    .map(([patternKey, p]) => ({ patternKey, ...p }))
    .filter((p) => p.count >= 1)
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  const sentimentTrends = computeSentimentTrendAnalysis(allReviews, analyses, responses, filters);

  return {
    totalReviews,
    averageRating,
    ratingDistribution,
    sentimentBreakdown: {
      positiveCount,
      neutralCount,
      negativeCount,
      positivePct: totalReviews > 0 ? Math.round((positiveCount / totalReviews) * 100) : 0,
      neutralPct: totalReviews > 0 ? Math.round((neutralCount / totalReviews) * 100) : 0,
      negativePct: totalReviews > 0 ? Math.round((negativeCount / totalReviews) * 100) : 0,
    },
    unansweredCount,
    needsAttentionCount,
    repliedCount,
    responseCompletionRatePct:
      totalReviews > 0 ? Math.round((repliedCount / totalReviews) * 100) : null,
    ratingTrend,
    sourcePerformance,
    recurringPatterns,
    sentimentTrends,
  };
}

interface CanonicalTopicDefinition {
  topicKey: string;
  label: string;
  core: boolean;
  sourceTopics: string[];
  keywords: string[];
  recommendedAction: string;
}

const CANONICAL_SENTIMENT_TOPICS: CanonicalTopicDefinition[] = [
  {
    topicKey: 'food_quality',
    label: 'Food Quality',
    core: true,
    sourceTopics: ['Food', 'Taste'],
    keywords: [
      'food',
      'taste',
      'tasty',
      'flavor',
      'flavour',
      'quality',
      'fresh',
      'stale',
      'cold',
      'burnt',
      'spicy',
      'sweet',
      'salty',
      'dish',
      'coffee',
      'paanagam',
      'dosa',
      'idli',
      'pongal',
      'meal',
      'portion',
      'ருசி',
      'சுவை',
      'உணவு',
      'பானகம்',
      'காபி',
    ],
    recommendedAction:
      'Audit kitchen prep temperatures, ingredient freshness, and recipe consistency on the affected dishes with the head chef.',
  },
  {
    topicKey: 'service_speed',
    label: 'Service Speed',
    core: true,
    sourceTopics: ['Waiting Time', 'Service'],
    keywords: [
      'service',
      'speed',
      'slow',
      'wait',
      'waiting',
      'delay',
      'delayed',
      'late',
      'queue',
      'minutes',
      'quick',
      'fast',
      'prompt',
      'order',
      'billing',
      'நேரம்',
      'தாமதம்',
      'சர்வீஸ்',
      'சேவை',
    ],
    recommendedAction:
      'Inspect peak-hour kitchen ticket times, order handoffs, and table turnaround bottlenecks with the shift supervisor.',
  },
  {
    topicKey: 'ambiance',
    label: 'Ambiance',
    core: true,
    sourceTopics: ['Ambience'],
    keywords: [
      'ambiance',
      'ambience',
      'atmosphere',
      'seating',
      'decor',
      'lighting',
      'music',
      'noise',
      'noisy',
      'crowded',
      'ac',
      'air conditioning',
      'parking',
      'vibe',
      'cozy',
      'இருக்கை',
      'சூழல்',
    ],
    recommendedAction:
      'Review dining room lighting, noise levels, AC comfort, and seating layout during peak service periods.',
  },
  {
    topicKey: 'staff',
    label: 'Staff & Hospitality',
    core: false,
    sourceTopics: ['Staff'],
    keywords: [
      'staff',
      'waiter',
      'server',
      'cashier',
      'manager',
      'rude',
      'friendly',
      'polite',
      'courteous',
      'attentive',
      'attitude',
      'பணியாளர்',
    ],
    recommendedAction:
      'Hold a quick shift briefing on warm guest greetings, attentiveness, and escalation etiquette.',
  },
  {
    topicKey: 'hygiene',
    label: 'Hygiene & Cleanliness',
    core: false,
    sourceTopics: ['Hygiene'],
    keywords: [
      'hygiene',
      'clean',
      'cleanliness',
      'dirty',
      'washroom',
      'restroom',
      'table',
      'sanitation',
      'cockroach',
      'hair',
      'சுத்தம்',
    ],
    recommendedAction:
      'Run an immediate floor, table, and washroom sanitation audit and log corrective checks with shift leads.',
  },
  {
    topicKey: 'value_pricing',
    label: 'Value & Pricing',
    core: false,
    sourceTopics: ['Price'],
    keywords: [
      'price',
      'pricing',
      'costly',
      'expensive',
      'overpriced',
      'affordable',
      'value',
      'bill',
      'worth',
      'விலை',
    ],
    recommendedAction:
      'Review portion-to-price alignment and highlight combo value options clearly on menus and table cards.',
  },
  {
    topicKey: 'delivery',
    label: 'Delivery & Packaging',
    core: false,
    sourceTopics: ['Delivery'],
    keywords: [
      'delivery',
      'takeaway',
      'parcel',
      'packaging',
      'spilled',
      'leaked',
      'swiggy',
      'zomato',
      'பேக்கிங்',
    ],
    recommendedAction:
      'Audit tamper-proof seals, spill-resistant beverage containers, and takeaway packing checklists.',
  },
];

export function extractCanonicalSentimentTopics(
  review: ReviewItem,
  analysis?: ReviewAnalysisItem
): string[] {
  const matchedKeys = new Set<string>();
  const rawTopics = new Set<string>();

  if (analysis?.mainTopic) rawTopics.add(analysis.mainTopic.toLowerCase());
  for (const t of analysis?.secondaryTopics || []) {
    if (t) rawTopics.add(String(t).toLowerCase());
  }
  for (const t of review.topics || []) {
    if (t) rawTopics.add(String(t).toLowerCase());
  }

  const commentLower = String(review.comment || '').toLowerCase();

  for (const def of CANONICAL_SENTIMENT_TOPICS) {
    const matchesStructuredTopic = def.sourceTopics.some((src) =>
      rawTopics.has(src.toLowerCase())
    );
    const matchesText = def.keywords.some((kw) => commentLower.includes(kw));
    if (matchesStructuredTopic || matchesText) {
      matchedKeys.add(def.topicKey);
    }
  }

  return Array.from(matchedKeys);
}

function getIsoWeekStart(isoDate: string): string {
  const dt = new Date(`${isoDate}T00:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  const day = dt.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diffToMonday);
  return dt.toISOString().slice(0, 10);
}

function formatTrendPeriodLabel(period: string, granularity: 'day' | 'week' | 'month'): string {
  if (granularity === 'month') {
    const dt = new Date(`${period}-01T00:00:00.000Z`);
    if (Number.isNaN(dt.getTime())) return period;
    return new Intl.DateTimeFormat('en-IN', {
      month: 'short',
      year: '2-digit',
      timeZone: 'UTC',
    }).format(dt);
  }
  const dt = new Date(`${period}T00:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) return period;
  const formatted = new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  }).format(dt);
  return granularity === 'week' ? `Wk ${formatted}` : formatted;
}

function buildPeriodPoint(
  period: string,
  granularity: 'day' | 'week' | 'month',
  counts: { positive: number; neutral: number; negative: number }
): SentimentTrendPeriodPoint {
  const total = counts.positive + counts.neutral + counts.negative;
  return {
    period,
    label: formatTrendPeriodLabel(period, granularity),
    positive: counts.positive,
    neutral: counts.neutral,
    negative: counts.negative,
    total,
    positivePct: total > 0 ? Math.round((counts.positive / total) * 100) : 0,
    negativePct: total > 0 ? Math.round((counts.negative / total) * 100) : 0,
    netSentimentScore:
      total > 0 ? Math.round(((counts.positive - counts.negative) / total) * 100) : 0,
  };
}

export function computeSentimentTrendAnalysis(
  allReviews: ReviewItem[],
  analyses: ReviewAnalysisItem[],
  responses: ReviewResponseItem[],
  filters: ReviewFilterParams = {}
): ReviewSentimentTrendsReport {
  const analysesByReview = new Map<number, ReviewAnalysisItem>();
  for (const a of analyses) analysesByReview.set(a.reviewId, a);
  const responsesByReview = new Map<number, ReviewResponseItem>();
  for (const r of responses) responsesByReview.set(r.reviewId, r);

  const scoped = filterReviews(allReviews, analysesByReview, responsesByReview, filters)
    .filter(
      (r) =>
        inferEffectiveWorkflowStatus(r, analysesByReview.get(r.id), responsesByReview.get(r.id)) !==
        'archived'
    )
    .map((r) => {
      const analysis = analysesByReview.get(r.id);
      const rawDate = String(r.reviewDate || r.createdAt || '').slice(0, 10);
      const validDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : new Date().toISOString().slice(0, 10);
      const sRaw = (
        analysis?.sentiment ||
        r.sentiment ||
        (r.rating >= 4 ? 'Positive' : r.rating === 3 ? 'Neutral' : 'Negative')
      ).toLowerCase();
      const sentiment: 'positive' | 'neutral' | 'negative' =
        sRaw === 'positive' ? 'positive' : sRaw === 'negative' ? 'negative' : 'neutral';
      const topicKeys = extractCanonicalSentimentTopics(r, analysis);
      return {
        review: r,
        date: validDate,
        sentiment,
        topicKeys,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || Number(a.review.id) - Number(b.review.id));

  let granularity: 'day' | 'week' | 'month' = 'day';
  if (scoped.length >= 2) {
    const firstMs = Date.parse(`${scoped[0].date}T00:00:00.000Z`);
    const lastMs = Date.parse(`${scoped[scoped.length - 1].date}T00:00:00.000Z`);
    const spanDays = Number.isFinite(firstMs) && Number.isFinite(lastMs)
      ? Math.round((lastMs - firstMs) / (24 * 60 * 60 * 1000))
      : 0;
    if (spanDays > 120) {
      granularity = 'month';
    } else if (spanDays > 21) {
      granularity = 'week';
    } else {
      granularity = 'day';
    }
  }

  const bucketKeyForDate = (date: string): string => {
    if (granularity === 'month') return date.slice(0, 7);
    if (granularity === 'week') return getIsoWeekStart(date);
    return date;
  };

  const allPeriodSet = new Set<string>();
  const overallBuckets = new Map<string, { positive: number; neutral: number; negative: number }>();

  for (const item of scoped) {
    const period = bucketKeyForDate(item.date);
    allPeriodSet.add(period);
    const bucket = overallBuckets.get(period) || { positive: 0, neutral: 0, negative: 0 };
    bucket[item.sentiment] += 1;
    overallBuckets.set(period, bucket);
  }

  const sortedPeriods = Array.from(allPeriodSet).sort((a, b) => a.localeCompare(b));
  const overallTimeline: SentimentTrendPeriodPoint[] = sortedPeriods.map((period) =>
    buildPeriodPoint(
      period,
      granularity,
      overallBuckets.get(period) || { positive: 0, neutral: 0, negative: 0 }
    )
  );

  const topics: TopicSentimentTrendSummary[] = [];
  const negativeTrendAlerts: NegativeSentimentTrendAlert[] = [];

  for (const def of CANONICAL_SENTIMENT_TOPICS) {
    const topicMentions = scoped.filter((item) => item.topicKeys.includes(def.topicKey));
    if (!def.core && topicMentions.length === 0) {
      continue;
    }

    const topicBuckets = new Map<string, { positive: number; neutral: number; negative: number }>();
    let positiveCount = 0;
    let neutralCount = 0;
    let negativeCount = 0;

    for (const m of topicMentions) {
      if (m.sentiment === 'positive') positiveCount += 1;
      else if (m.sentiment === 'negative') negativeCount += 1;
      else neutralCount += 1;

      const period = bucketKeyForDate(m.date);
      const b = topicBuckets.get(period) || { positive: 0, neutral: 0, negative: 0 };
      b[m.sentiment] += 1;
      topicBuckets.set(period, b);
    }

    const totalMentions = topicMentions.length;
    const positivePct = totalMentions > 0 ? Math.round((positiveCount / totalMentions) * 100) : 0;
    const negativePct = totalMentions > 0 ? Math.round((negativeCount / totalMentions) * 100) : 0;
    const netSentimentScore =
      totalMentions > 0 ? Math.round(((positiveCount - negativeCount) / totalMentions) * 100) : 0;

    const timeline: SentimentTrendPeriodPoint[] = sortedPeriods.map((period) =>
      buildPeriodPoint(
        period,
        granularity,
        topicBuckets.get(period) || { positive: 0, neutral: 0, negative: 0 }
      )
    );

    const activeTopicPeriods = timeline.filter((pt) => pt.total > 0);
    let previousNegativePct: number | null = null;
    let recentNegativePct: number | null = null;
    let negativeDeltaPct: number | null = null;
    let recentNegativeCount = 0;
    let recentReviewIds: number[] = [];

    if (activeTopicPeriods.length >= 2) {
      const splitIdx = Math.floor(activeTopicPeriods.length / 2);
      const prevSlice = activeTopicPeriods.slice(0, splitIdx);
      const recentSlice = activeTopicPeriods.slice(splitIdx);

      const prevTotal = prevSlice.reduce((sum, p) => sum + p.total, 0);
      const prevNeg = prevSlice.reduce((sum, p) => sum + p.negative, 0);
      const recTotal = recentSlice.reduce((sum, p) => sum + p.total, 0);
      const recNeg = recentSlice.reduce((sum, p) => sum + p.negative, 0);

      previousNegativePct = prevTotal > 0 ? Math.round((prevNeg / prevTotal) * 100) : 0;
      recentNegativePct = recTotal > 0 ? Math.round((recNeg / recTotal) * 100) : 0;
      negativeDeltaPct = recentNegativePct - previousNegativePct;
      recentNegativeCount = recNeg;

      const recentPeriodSet = new Set(recentSlice.map((p) => p.period));
      recentReviewIds = topicMentions
        .filter((m) => m.sentiment === 'negative' && recentPeriodSet.has(bucketKeyForDate(m.date)))
        .map((m) => m.review.id);
    } else if (topicMentions.length >= 2) {
      const splitIdx = Math.floor(topicMentions.length / 2);
      const prevSlice = topicMentions.slice(0, splitIdx);
      const recentSlice = topicMentions.slice(splitIdx);

      const prevNeg = prevSlice.filter((m) => m.sentiment === 'negative').length;
      const recNegItems = recentSlice.filter((m) => m.sentiment === 'negative');
      const recNeg = recNegItems.length;

      previousNegativePct = prevSlice.length > 0 ? Math.round((prevNeg / prevSlice.length) * 100) : 0;
      recentNegativePct = recentSlice.length > 0 ? Math.round((recNeg / recentSlice.length) * 100) : 0;
      negativeDeltaPct = recentNegativePct - previousNegativePct;
      recentNegativeCount = recNeg;
      recentReviewIds = recNegItems.map((m) => m.review.id);
    } else if (topicMentions.length === 1) {
      recentNegativeCount = topicMentions[0].sentiment === 'negative' ? 1 : 0;
      recentNegativePct = recentNegativeCount * 100;
      recentReviewIds = recentNegativeCount > 0 ? [topicMentions[0].review.id] : [];
    }

    let trendDirection: TopicSentimentTrendSummary['trendDirection'] = 'insufficient_data';
    if (totalMentions >= 2 && negativeDeltaPct !== null) {
      if (negativeDeltaPct >= 15) {
        trendDirection = 'declining';
      } else if (negativeDeltaPct <= -15) {
        trendDirection = 'improving';
      } else {
        trendDirection = 'stable';
      }
    }

    topics.push({
      topicKey: def.topicKey,
      label: def.label,
      sourceTopics: def.sourceTopics,
      totalMentions,
      positiveCount,
      neutralCount,
      negativeCount,
      positivePct,
      negativePct,
      netSentimentScore,
      previousNegativePct,
      recentNegativePct,
      negativeDeltaPct,
      trendDirection,
      timeline,
    });

    // Significant Negative Trend Alert Detection
    const latestActivePeriod = activeTopicPeriods[activeTopicPeriods.length - 1] || null;
    const isCriticalSurge =
      negativeDeltaPct !== null && negativeDeltaPct >= 25 && recentNegativeCount >= 2;
    const isCriticalSustained =
      negativePct >= 50 && negativeCount >= 3 && recentNegativeCount >= 2;
    const isWarningSurge =
      negativeDeltaPct !== null && negativeDeltaPct >= 15 && recentNegativeCount >= 2;
    const isWarningLatestSpike =
      Boolean(latestActivePeriod) &&
      latestActivePeriod.negative >= 2 &&
      latestActivePeriod.negative > latestActivePeriod.positive;

    if (isCriticalSurge || isCriticalSustained || isWarningSurge || isWarningLatestSpike) {
      const severity: 'critical' | 'warning' =
        isCriticalSurge || isCriticalSustained ? 'critical' : 'warning';
      const effectiveRecentPct = recentNegativePct ?? negativePct;
      const sampleIds = (
        recentReviewIds.length > 0
          ? recentReviewIds
          : topicMentions.filter((m) => m.sentiment === 'negative').map((m) => m.review.id)
      ).slice(0, 5);

      const summary =
        negativeDeltaPct !== null && negativeDeltaPct >= 15
          ? `Negative mentions for ${def.label} jumped by +${negativeDeltaPct}% (from ${previousNegativePct ?? 0}% to ${effectiveRecentPct}%) with ${recentNegativeCount} recent negative review${recentNegativeCount === 1 ? '' : 's'}.`
          : isCriticalSustained
            ? `${def.label} shows sustained negative sentiment (${negativePct}% negative across ${totalMentions} mentions, including ${recentNegativeCount} recent complaint${recentNegativeCount === 1 ? '' : 's'}).`
            : `${def.label} recorded ${latestActivePeriod?.negative ?? recentNegativeCount} negative reviews in the latest period (${latestActivePeriod?.label ?? 'recent'}), outweighing positive feedback.`;

      negativeTrendAlerts.push({
        id: `neg-trend-${def.topicKey}`,
        topicKey: def.topicKey,
        topicLabel: def.label,
        severity,
        title:
          severity === 'critical'
            ? `Significant Negative Trend Detected in ${def.label}`
            : `Rising Negative Sentiment in ${def.label}`,
        summary,
        recentNegativeCount,
        recentNegativePct: effectiveRecentPct,
        previousNegativePct,
        deltaPct: negativeDeltaPct,
        recommendedAction: def.recommendedAction,
        sampleReviewIds: sampleIds,
      });
    }
  }

  negativeTrendAlerts.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    return (b.deltaPct ?? 0) - (a.deltaPct ?? 0) || b.recentNegativeCount - a.recentNegativeCount;
  });

  return {
    granularity,
    totalAnalysedReviews: scoped.length,
    overallTimeline,
    topics,
    negativeTrendAlerts,
  };
}

function deterministicReviewAnalysis(
  review: ReviewItem
): Omit<ReviewAnalysisItem, 'id' | 'restaurantId' | 'analysedAt'> {
  const lower = String(review.comment || '').toLowerCase();
  const detectedLanguage = detectLanguageFromText(review.comment);

  const topicMatchers: Array<{ topic: ReviewTopicCategory; terms: string[] }> = [
    { topic: 'Waiting Time', terms: ['wait', 'delay', 'slow', 'late', 'queue', 'minutes', 'நேரம்', 'தாமதம்'] },
    { topic: 'Taste', terms: ['taste', 'delicious', 'flavour', 'flavor', 'spicy', 'sweet', 'salty', 'cold food', 'temperature', 'ருசி', 'சுவை'] },
    { topic: 'Food', terms: ['paanagam', 'coffee', 'dosa', 'idli', 'pongal', 'meal', 'dish', 'portion', 'quality', 'fresh', 'பானகம்', 'காபி'] },
    { topic: 'Staff', terms: ['staff', 'waiter', 'server', 'cashier', 'rude', 'friendly', 'polite', 'courteous', 'பணியாளர்'] },
    { topic: 'Hygiene', terms: ['clean', 'hygiene', 'dirty', 'washroom', 'table', 'cockroach', 'hair', 'சுத்தம்'] },
    { topic: 'Price', terms: ['price', 'costly', 'expensive', 'value', 'bill', 'overpriced', 'affordable', 'விலை'] },
    { topic: 'Delivery', terms: ['delivery', 'takeaway', 'packaging', 'parcel', 'swiggy', 'zomato', 'spilled', 'பேக்கிங்'] },
    { topic: 'Ambience', terms: ['ambience', 'seating', 'ac', 'noise', 'lighting', 'decor', 'parking', 'இருக்கை'] },
    { topic: 'Service', terms: ['service', 'order', 'billing', 'experience', 'சர்வீஸ்', 'சேவை'] },
  ];

  const matchedTopics: ReviewTopicCategory[] = [];
  for (const m of topicMatchers) {
    if (m.terms.some((t) => lower.includes(t))) {
      matchedTopics.push(m.topic);
    }
  }
  const mainTopic: ReviewTopicCategory = matchedTopics[0] || 'Other';

  const negSignals = ['cold', 'late', 'wait', 'rude', 'expensive', 'dirty', 'bad', 'worst', 'poor', 'slow', 'தாமதம்', 'மோசம்'];
  const posSignals = ['great', 'excellent', 'authentic', 'delicious', 'love', 'warm', 'best', 'fresh', 'நல்ல', 'சிறப்பு', 'அருமை'];

  const negHits = negSignals.filter((t) => lower.includes(t)).length;
  const posHits = posSignals.filter((t) => lower.includes(t)).length;

  let sentiment: 'Positive' | 'Neutral' | 'Negative' = 'Neutral';
  if (review.rating >= 4 && negHits === 0) sentiment = 'Positive';
  else if (review.rating <= 2 || negHits > posHits) sentiment = 'Negative';
  else if (review.rating === 3 && posHits > negHits) sentiment = 'Neutral';
  else if (review.rating >= 4) sentiment = 'Positive';

  const urgency: 'low' | 'medium' | 'high' | 'critical' =
    sentiment === 'Negative' && (lower.includes('hygiene') || lower.includes('rude') || review.rating === 1)
      ? 'critical'
      : sentiment === 'Negative'
        ? 'high'
        : sentiment === 'Neutral'
          ? 'medium'
          : 'low';

  const customerComplaint =
    sentiment === 'Negative' || negHits > 0
      ? `Guest raised concern regarding ${mainTopic.toLowerCase()} in ${review.rating}-star feedback.`
      : null;

  const positiveFeedback =
    sentiment === 'Positive' || posHits > 0
      ? `Guest appreciated ${mainTopic.toLowerCase()} ("${review.comment.slice(0, 90)}").`
      : null;

  const operationalImprovement =
    mainTopic === 'Waiting Time'
      ? 'Review kitchen ticket pacing and queue handoff during peak hours.'
      : mainTopic === 'Hygiene'
        ? 'Perform immediate floor/table sanitation audit with shift supervisor.'
        : mainTopic === 'Taste' || mainTopic === 'Food'
          ? 'Verify serving temperature and recipe consistency against standard BOM.'
          : mainTopic === 'Staff'
            ? 'Coach front-of-house team on warm greeting and attentiveness.'
            : sentiment === 'Negative'
              ? `Inspect ${mainTopic.toLowerCase()} workflow with shift manager.`
              : null;

  const suggestedOwnerAction =
    sentiment === 'Negative'
      ? `Draft a courteous, personalized ${detectedLanguage === 'ta' ? 'Tamil' : 'bilingual'} apology acknowledging the ${mainTopic.toLowerCase()} feedback without making unverified promises.`
      : `Thank ${review.authorName} warmly and invite them back for signature specials.`;

  return {
    reviewId: review.id,
    sentiment,
    mainTopic,
    secondaryTopics: matchedTopics.slice(1),
    summary: `${sentiment} ${review.rating}★ feedback focused on ${mainTopic} from ${review.source}.`,
    customerComplaint,
    positiveFeedback,
    urgency,
    operationalImprovement,
    suggestedOwnerAction,
    detectedLanguage,
    recurringPatternKey: `${mainTopic.toLowerCase()}:${sentiment.toLowerCase()}`,
    modelName: 'deterministic-rules-v1',
  };
}

export async function analyzeReviewWithAiOrRules(input: {
  review: ReviewItem;
  restaurantName: string;
  restaurantId?: number;
  ownerUid?: string;
  idToken?: string;
  mode?: 'ai' | 'deterministic_rules';
}): Promise<Omit<ReviewAnalysisItem, 'id' | 'restaurantId' | 'analysedAt'>> {
  const baseline = deterministicReviewAnalysis(input.review);
  if (input.mode === 'deterministic_rules' || process.env.AI_PROVIDER === 'deterministic') {
    return baseline;
  }

  const res = await analyseReviews<Omit<ReviewAnalysisItem, 'id' | 'restaurantId' | 'analysedAt'>>({
    restaurantId: input.restaurantId ?? input.review.restaurantId ?? 0,
    ownerUid: input.ownerUid,
    idToken: input.idToken,
    moduleId: 'reviews_intelligence',
    agentName: 'Review Intelligence Analysis Agent',
    promptId: 'reviews_analysis',
    temperature: 0.2,
    systemPrompt: `You are a restaurant customer-experience analyst for ${input.restaurantName}.
Strictly analyse ONLY what is written in the guest review. Never invent facts, dishes, or claim any complaint was resolved.
Allowed mainTopic values: ${REVIEW_TOPICS.join(', ')}.
Allowed sentiment values: Positive, Neutral, Negative.
Allowed urgency values: low, medium, high, critical.
Allowed detectedLanguage values: en, ta, bilingual.`,
    userPrompt: `Analyse this review (${input.review.rating}/5 from ${input.review.source} by ${input.review.authorName}):
"${input.review.comment}"

Return strict JSON:
{
  "sentiment": "Positive|Neutral|Negative",
  "mainTopic": "...",
  "secondaryTopics": ["..."],
  "summary": "1-sentence factual summary",
  "customerComplaint": "string or null",
  "positiveFeedback": "string or null",
  "urgency": "low|medium|high|critical",
  "operationalImprovement": "string or null",
  "suggestedOwnerAction": "string",
  "detectedLanguage": "en|ta|bilingual",
  "recurringPatternKey": "lowercase topic:sentiment key"
}`,
    inputSummary: `Review #${input.review.id} (${input.review.rating}★, ${input.review.source})`,
    validate: (parsed) => {
      if (!parsed || typeof parsed !== 'object' || (!parsed.sentiment && !parsed.summary)) {
        throw new AiProviderError({
          message: 'Review analysis AI returned invalid JSON structure.',
          code: 'INVALID_RESPONSE',
        });
      }
      const sentiment: 'Positive' | 'Neutral' | 'Negative' =
        parsed.sentiment === 'Positive' || parsed.sentiment === 'Neutral' || parsed.sentiment === 'Negative'
          ? parsed.sentiment
          : baseline.sentiment;
      const mainTopic: ReviewTopicCategory = REVIEW_TOPICS.includes(parsed.mainTopic)
        ? parsed.mainTopic
        : baseline.mainTopic;
      const urgency =
        parsed.urgency === 'low' ||
        parsed.urgency === 'medium' ||
        parsed.urgency === 'high' ||
        parsed.urgency === 'critical'
          ? parsed.urgency
          : baseline.urgency;
      const detectedLanguage =
        parsed.detectedLanguage === 'en' ||
        parsed.detectedLanguage === 'ta' ||
        parsed.detectedLanguage === 'bilingual'
          ? parsed.detectedLanguage
          : baseline.detectedLanguage;

      return {
        reviewId: input.review.id,
        sentiment,
        mainTopic,
        secondaryTopics: Array.isArray(parsed.secondaryTopics)
          ? parsed.secondaryTopics.slice(0, 6).map(String)
          : baseline.secondaryTopics,
        summary: String(parsed.summary || baseline.summary).slice(0, 800),
        customerComplaint: parsed.customerComplaint ? String(parsed.customerComplaint).slice(0, 1000) : null,
        positiveFeedback: parsed.positiveFeedback ? String(parsed.positiveFeedback).slice(0, 1000) : null,
        urgency,
        operationalImprovement: parsed.operationalImprovement
          ? String(parsed.operationalImprovement).slice(0, 1000)
          : null,
        suggestedOwnerAction: parsed.suggestedOwnerAction
          ? String(parsed.suggestedOwnerAction).slice(0, 1000)
          : baseline.suggestedOwnerAction,
        detectedLanguage,
        recurringPatternKey: String(
          parsed.recurringPatternKey || `${mainTopic.toLowerCase()}:${sentiment.toLowerCase()}`
        ).slice(0, 160),
        modelName: 'pending',
      };
    },
  });

  return {
    ...res.response,
    modelName: `${res.provider}/${res.model}`,
  };
}

export async function generateBilingualResponseDraft(input: {
  review: ReviewItem;
  analysis?: ReviewAnalysisItem | null;
  restaurantName: string;
  brandVoice: string;
  requestedLanguage?: 'en' | 'ta' | 'bilingual' | 'match_customer';
  restaurantId?: number;
  ownerUid?: string;
  idToken?: string;
  mode?: 'ai' | 'deterministic_rules';
}): Promise<{ draftText: string; language: 'en' | 'ta' | 'bilingual'; modelName: string }> {
  const detected = detectLanguageFromText(input.review.comment);
  const lang: 'en' | 'ta' | 'bilingual' =
    !input.requestedLanguage || input.requestedLanguage === 'match_customer'
      ? detected
      : input.requestedLanguage;

  const isNegative =
    input.review.rating <= 2 ||
    input.analysis?.sentiment === 'Negative' ||
    input.review.complaintFlag;
  const topicLabel = input.analysis?.mainTopic || 'experience';

  const deterministicDraft = () => {
    if (lang === 'ta') {
      if (isNegative) {
        return `வணக்கம் ${input.review.authorName}, ${input.restaurantName} சார்பாக உங்கள் கருத்துக்கு நன்றி. ${topicLabel} குறித்த உங்கள் அனுபவத்திற்கு வருந்துகிறோம். உங்கள் கருத்தை எங்கள் மேலாளர் குழுவிடம் பகிர்ந்துள்ளோம். விரைவில் மீண்டும் சிறந்த சேவையுடன் உங்களை வரவேற்க விரும்புகிறோம்.`;
      }
      return `வணக்கம் ${input.review.authorName}, ${input.restaurantName} குறித்த உங்கள் அன்பான ${input.review.rating} நட்சத்திர கருத்துக்கு மனமார்ந்த நன்றி! உங்கள் வருகையை நாங்கள் பெரிதும் மகிழ்ச்சியுடன் நினைவுகூர்கிறோம். விரைவில் மீண்டும் உங்களை வரவேற்க ஆவலுடன் உள்ளோம்.`;
    }
    if (lang === 'bilingual') {
      if (isNegative) {
        return `வணக்கம் ${input.review.authorName}, உங்கள் கருத்துக்கு நன்றி. Thank you for sharing your honest feedback with ${input.restaurantName}. We sincerely apologise that our ${topicLabel.toLowerCase()} fell short during your visit, and we are reviewing this directly with our kitchen & floor lead so we can serve you better next time.`;
      }
      return `வணக்கம் ${input.review.authorName}! ${input.restaurantName} குறித்த உங்கள் அன்பான கருத்துக்கு நன்றி. Thank you for the ${input.review.rating}-star review! We are delighted you enjoyed your visit and look forward to welcoming you again soon.`;
    }
    if (isNegative) {
      return `Vanakkam ${input.review.authorName}, thank you for taking the time to share your feedback with ${input.restaurantName}. We sincerely apologise that your experience with ${topicLabel.toLowerCase()} did not meet expectations. Your feedback has been escalated to our shift leadership for immediate review, and we hope to welcome you again soon.`;
    }
    return `Vanakkam ${input.review.authorName}, thank you so much for your kind ${input.review.rating}-star review of ${input.restaurantName}! Feedback like yours motivates our culinary and service team every day. We look forward to hosting you again soon.`;
  };

  if (input.mode === 'deterministic_rules' || process.env.AI_PROVIDER === 'deterministic') {
    return {
      draftText: deterministicDraft(),
      language: lang,
      modelName: 'deterministic-rules-v1',
    };
  }

  const res = await generateStructuredOutput<{ draftText: string }>({
    restaurantId: input.restaurantId ?? input.review.restaurantId ?? 0,
    ownerUid: input.ownerUid,
    idToken: input.idToken,
    moduleId: 'reviews_intelligence',
    agentName: 'Review Response Drafting Agent',
    promptId: 'reviews_reply_draft',
    temperature: 0.4,
    systemPrompt: `You draft authentic, courteous owner replies for ${input.restaurantName}.
Brand Voice: ${input.brandVoice}.
RULES:
1. Never invent dishes, facts, staff names, or compensation offers not provided by the owner.
2. Never claim a complaint has already been resolved without evidence.
3. Keep the reply under 80 words.
4. Language requirement: ${
      lang === 'ta'
        ? 'Write naturally in Tamil script (தமிழ்).'
        : lang === 'bilingual'
          ? 'Write warm bilingual Tamil + English reply.'
          : 'Write clear, warm English suitable for South Indian hospitality.'
    }
Return strict JSON: { "draftText": "..." }.`,
    userPrompt: `Guest Name: ${input.review.authorName}
Rating: ${input.review.rating}/5
Platform: ${input.review.source}
Topic Identified: ${topicLabel}
Review Text: "${input.review.comment}"

Return JSON { "draftText": "..." } ready for owner approval.`,
    inputSummary: `Draft ${lang} reply for review #${input.review.id} (${input.review.rating}★)`,
    validate: (parsed) => {
      const text = String(parsed?.draftText || parsed?.replyDraft || '').replace(/^["']|["']$/g, '').trim();
      if (!text) {
        throw new AiProviderError({
          message: 'Review response AI returned an empty draft.',
          code: 'INVALID_RESPONSE',
        });
      }
      return { draftText: text.slice(0, 1400) };
    },
  });

  return {
    draftText: res.response.draftText,
    language: lang,
    modelName: `${res.provider}/${res.model}`,
  };
}

export async function compareCompetitorReviewsWithAi(input: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
  restaurantName: string;
  ownOverview: ReviewsOverviewMetrics;
  competitors: Array<{
    name: string;
    averageRating?: number | null;
    reviewCount?: number | null;
    summary?: string | null;
    strengths?: string[];
  }>;
}) {
  const res = await analyseReviews<{
    summary: string;
    strengthsVsCompetitors: string[];
    gapsToClose: string[];
    quickWins: Array<{ title: string; rationale: string; expectedImpact: string }>;
  }>({
    restaurantId: input.restaurantId,
    ownerUid: input.ownerUid,
    idToken: input.idToken,
    moduleId: 'reviews_intelligence',
    agentName: 'Review Competitor Comparison Agent',
    promptId: 'reviews_competitor_compare',
    temperature: 0.25,
    systemPrompt: `You compare the restaurant's verified review profile against verified competitor records.
Cite ONLY the provided ratings, review counts, sentiment ratios, recurring patterns, and competitor details. Never fabricate competitor reviews or numbers.
Return strict JSON: { "summary": string, "strengthsVsCompetitors": string[], "gapsToClose": string[], "quickWins": [{ "title": string, "rationale": string, "expectedImpact": string }] }.`,
    userPrompt: JSON.stringify({
      restaurantName: input.restaurantName,
      ownReviewsOverview: input.ownOverview,
      competitors: input.competitors,
    }),
    inputSummary: `Competitor review comparison for ${input.restaurantName} (${input.competitors.length} competitors)`,
    validate: (parsed) => {
      const summary = String(parsed?.summary || '').trim();
      if (!summary) {
        throw new AiProviderError({
          message: 'Competitor comparison AI returned an empty summary.',
          code: 'INVALID_RESPONSE',
        });
      }
      return {
        summary: summary.slice(0, 1200),
        strengthsVsCompetitors: Array.isArray(parsed?.strengthsVsCompetitors)
          ? parsed.strengthsVsCompetitors.slice(0, 6).map(String)
          : [],
        gapsToClose: Array.isArray(parsed?.gapsToClose)
          ? parsed.gapsToClose.slice(0, 6).map(String)
          : [],
        quickWins: Array.isArray(parsed?.quickWins)
          ? parsed.quickWins.slice(0, 5).map((q: any) => ({
              title: String(q?.title || 'Quick win').slice(0, 180),
              rationale: String(q?.rationale || '').slice(0, 400),
              expectedImpact: String(q?.expectedImpact || '').slice(0, 300),
            }))
          : [],
      };
    },
  });

  return {
    ...res.response,
    provider: res.provider,
    model: res.model,
    requestId: res.requestId,
  };
}

export function buildReviewDedupeKey(params: {
  source: string;
  sourceReviewId?: string | null;
  authorName: string;
  reviewDate: string;
  comment: string;
}): string {
  if (params.sourceReviewId && params.sourceReviewId.trim()) {
    return `${params.source.toLowerCase()}::${params.sourceReviewId.trim()}`;
  }
  return `${params.source.toLowerCase()}::${params.authorName.trim().toLowerCase()}::${params.reviewDate.slice(0, 10)}::${computeReviewCommentHash(params.comment)}`;
}

export function checkResponseEditInvalidation(
  existingResponse: ReviewResponseItem,
  nextDraftText: string,
  nextDestinationPlatform: string
): {
  changed: boolean;
  wasPreviouslyApproved: boolean;
  nextVersion: number;
  nextStatus: ReviewResponseItem['status'];
} {
  const draftChanged = existingResponse.draftText.trim() !== nextDraftText.trim();
  const destChanged = existingResponse.destinationPlatform !== nextDestinationPlatform;
  const changed = draftChanged || destChanged;
  const wasPreviouslyApproved =
    existingResponse.status === 'approved' || existingResponse.approvedVersion !== null;

  return {
    changed,
    wasPreviouslyApproved,
    nextVersion: changed ? Number(existingResponse.version || 1) + 1 : Number(existingResponse.version || 1),
    nextStatus: changed ? 'awaiting_approval' : existingResponse.status,
  };
}
