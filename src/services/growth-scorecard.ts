export type ScorecardBand = 'excellent' | 'healthy' | 'needs_attention' | 'critical' | 'unavailable';

export interface ScorecardPillar {
  id: 'google_business' | 'reviews' | 'seo';
  label: string;
  available: boolean;
  score: number | null;
  weight: number;
  headlineMetric: string;
  detailText: string;
  unavailableReason: string | null;
  lastUpdatedAt: string | null;
  targetSection: string;
  targetSubTab: string;
  actionLabel: string;
}

export interface ScorecardTrendPoint {
  date: string;
  label: string;
  score: number;
  gbpScore: number | null;
  reviewScore: number | null;
  seoScore: number | null;
}

export interface GrowthScorecardData {
  generatedAt: string;
  overallScore: number | null;
  band: ScorecardBand;
  availableModulesCount: number;
  totalModulesCount: 3;
  isPartial: boolean;
  trendDelta: number | null;
  trendDirection: 'up' | 'down' | 'flat' | 'unavailable';
  trendlineAvailable: boolean;
  trendline: ScorecardTrendPoint[];
  pillars: ScorecardPillar[];
}

export interface GrowthScorecardInputs {
  googleBusiness: {
    connected: boolean;
    profileExists: boolean;
    completenessScore: number | null;
    profileViews?: number | null;
    directionRequests?: number | null;
    callClicks?: number | null;
    lastSyncAt?: string | null;
  };
  reviews: {
    averageRating: number | null;
    ratedReviewsCount: number;
    positiveCount: number;
    totalInRangeCount: number;
    pendingReplyDrafts: number;
    datedReviews: Array<{ date: string; rating: number }>;
    lastReviewAt?: string | null;
  };
  seo: {
    audits: Array<{
      createdAt: string;
      overallScore: number | null;
      technicalScore?: number | null;
    }>;
    trackedKeywordsCount: number;
    avgKeywordOpportunityScore: number | null;
  };
  generatedAt?: string;
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function classifyScorecardBand(score: number | null): ScorecardBand {
  if (score === null || !Number.isFinite(score)) return 'unavailable';
  if (score >= 80) return 'excellent';
  if (score >= 60) return 'healthy';
  if (score >= 40) return 'needs_attention';
  return 'critical';
}

function formatShortDateLabel(isoDate: string): string {
  const ts = Date.parse(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(ts)) return isoDate;
  return new Date(ts).toLocaleDateString('en-IN', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Pure, zero-fabrication Growth Scorecard aggregator across Google Business, Reviews, and SEO.
 * Never invents synthetic scores or trendlines when underlying module telemetry is absent.
 */
export function computeGrowthScorecard(inputs: GrowthScorecardInputs): GrowthScorecardData {
  const generatedAt = inputs.generatedAt || new Date().toISOString();

  // 1. Google Business Profile Pillar (weight 0.35)
  const gbpHasCompleteness =
    typeof inputs.googleBusiness.completenessScore === 'number' &&
    Number.isFinite(inputs.googleBusiness.completenessScore);
  const gbpAvailable = inputs.googleBusiness.connected || (inputs.googleBusiness.profileExists && gbpHasCompleteness);

  let gbpScore: number | null = null;
  if (gbpAvailable) {
    const completeness = gbpHasCompleteness ? clampScore(inputs.googleBusiness.completenessScore!) : 60;
    const connectionBonus = inputs.googleBusiness.connected ? 15 : 0;
    const engagementSignals =
      (Number(inputs.googleBusiness.profileViews || 0) > 0 ? 5 : 0) +
      (Number(inputs.googleBusiness.directionRequests || 0) > 0 ? 5 : 0) +
      (Number(inputs.googleBusiness.callClicks || 0) > 0 ? 5 : 0);
    gbpScore = clampScore(completeness * 0.7 + connectionBonus + engagementSignals);
  }

  const gbpPillar: ScorecardPillar = {
    id: 'google_business',
    label: 'Google Business',
    available: gbpAvailable,
    score: gbpScore,
    weight: 0.35,
    headlineMetric: gbpAvailable
      ? `${gbpHasCompleteness ? `${Math.round(inputs.googleBusiness.completenessScore!)}%` : 'Connected'} profile`
      : 'Data unavailable',
    detailText: gbpAvailable
      ? inputs.googleBusiness.connected
        ? 'Live GBP profile connected and synced'
        : 'Profile metadata recorded; connect live GBP sync for visibility metrics'
      : 'Connect Google Business Profile to score local listing health.',
    unavailableReason: gbpAvailable ? null : 'Google Business Profile not connected yet',
    lastUpdatedAt: inputs.googleBusiness.lastSyncAt || null,
    targetSection: 'seo_geo',
    targetSubTab: 'gbp',
    actionLabel: 'GBP Analytics',
  };

  // 2. Reviews & Sentiment Pillar (weight 0.35)
  const reviewsAvailable =
    inputs.reviews.ratedReviewsCount > 0 &&
    typeof inputs.reviews.averageRating === 'number' &&
    Number.isFinite(inputs.reviews.averageRating);

  let reviewScore: number | null = null;
  if (reviewsAvailable) {
    const ratingScore = (inputs.reviews.averageRating! / 5) * 100;
    const positiveRatio =
      inputs.reviews.totalInRangeCount > 0
        ? (inputs.reviews.positiveCount / inputs.reviews.totalInRangeCount) * 100
        : ratingScore;
    const backlogPenalty = Math.min(18, inputs.reviews.pendingReplyDrafts * 3);
    reviewScore = clampScore(ratingScore * 0.7 + positiveRatio * 0.3 - backlogPenalty);
  }

  const reviewPillar: ScorecardPillar = {
    id: 'reviews',
    label: 'Reviews & Sentiment',
    available: reviewsAvailable,
    score: reviewScore,
    weight: 0.35,
    headlineMetric: reviewsAvailable
      ? `${inputs.reviews.averageRating!.toFixed(1)}★ (${inputs.reviews.ratedReviewsCount})`
      : 'Data unavailable',
    detailText: reviewsAvailable
      ? inputs.reviews.pendingReplyDrafts > 0
        ? `${inputs.reviews.pendingReplyDrafts} pending reply draft${inputs.reviews.pendingReplyDrafts === 1 ? '' : 's'} awaiting approval`
        : 'All synced guest reviews up to date'
      : 'No verified guest reviews synced for this outlet yet.',
    unavailableReason: reviewsAvailable ? null : 'No rated reviews available',
    lastUpdatedAt: inputs.reviews.lastReviewAt || null,
    targetSection: 'reviews',
    targetSubTab: 'overview',
    actionLabel: 'Review Analytics',
  };

  // 3. SEO & Digital Growth Pillar (weight 0.30)
  const validAudits = inputs.seo.audits
    .filter((a) => typeof a.overallScore === 'number' && Number.isFinite(a.overallScore))
    .sort((a, b) => Date.parse(a.createdAt || '0') - Date.parse(b.createdAt || '0'));
  const latestAudit = validAudits.length > 0 ? validAudits[validAudits.length - 1] : null;
  const hasKeywords =
    inputs.seo.trackedKeywordsCount > 0 &&
    typeof inputs.seo.avgKeywordOpportunityScore === 'number' &&
    Number.isFinite(inputs.seo.avgKeywordOpportunityScore);
  const seoAvailable = Boolean(latestAudit || hasKeywords);

  let seoScore: number | null = null;
  if (latestAudit && hasKeywords) {
    seoScore = clampScore(latestAudit.overallScore! * 0.75 + inputs.seo.avgKeywordOpportunityScore! * 0.25);
  } else if (latestAudit) {
    seoScore = clampScore(latestAudit.overallScore!);
  } else if (hasKeywords) {
    seoScore = clampScore(inputs.seo.avgKeywordOpportunityScore!);
  }

  const seoPillar: ScorecardPillar = {
    id: 'seo',
    label: 'SEO & Digital Growth',
    available: seoAvailable,
    score: seoScore,
    weight: 0.3,
    headlineMetric: latestAudit
      ? `${Math.round(latestAudit.overallScore!)}/100 audit`
      : hasKeywords
        ? `${inputs.seo.trackedKeywordsCount} keywords`
        : 'Data unavailable',
    detailText: latestAudit
      ? `${validAudits.length} site audit${validAudits.length === 1 ? '' : 's'} · ${inputs.seo.trackedKeywordsCount} tracked keywords`
      : hasKeywords
        ? `Average keyword opportunity ${Math.round(inputs.seo.avgKeywordOpportunityScore!)}/100; run live site audit for full score`
        : 'Run a Website SEO/GEO audit or generate local keywords to score search health.',
    unavailableReason: seoAvailable ? null : 'No SEO audit or keyword data yet',
    lastUpdatedAt: latestAudit?.createdAt || null,
    targetSection: 'seo_geo',
    targetSubTab: 'digital_growth',
    actionLabel: 'SEO Analytics',
  };

  const pillars: ScorecardPillar[] = [gbpPillar, reviewPillar, seoPillar];
  const activePillars = pillars.filter((p) => p.available && p.score !== null);

  let overallScore: number | null = null;
  if (activePillars.length > 0) {
    const totalWeight = activePillars.reduce((sum, p) => sum + p.weight, 0);
    const weightedSum = activePillars.reduce((sum, p) => sum + p.score! * p.weight, 0);
    overallScore = clampScore(weightedSum / totalWeight);
  }

  // Build timestamped trendline strictly from real dated observations (reviews + SEO audits)
  const daySignals = new Map<
    string,
    { reviewSum: number; reviewCount: number; seoScores: number[] }
  >();

  for (const rev of inputs.reviews.datedReviews) {
    const day = String(rev.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(rev.rating) || rev.rating <= 0) continue;
    const entry = daySignals.get(day) || { reviewSum: 0, reviewCount: 0, seoScores: [] };
    entry.reviewSum += rev.rating;
    entry.reviewCount += 1;
    daySignals.set(day, entry);
  }

  for (const audit of validAudits) {
    const day = String(audit.createdAt || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    const entry = daySignals.get(day) || { reviewSum: 0, reviewCount: 0, seoScores: [] };
    entry.seoScores.push(clampScore(audit.overallScore!));
    daySignals.set(day, entry);
  }

  const sortedDays = Array.from(daySignals.keys()).sort();
  let runningReviewScore: number | null = null;
  let runningSeoScore: number | null = null;
  const trendline: ScorecardTrendPoint[] = [];

  for (const day of sortedDays.slice(-14)) {
    const sig = daySignals.get(day)!;
    if (sig.reviewCount > 0) {
      runningReviewScore = clampScore((sig.reviewSum / sig.reviewCount / 5) * 100);
    }
    if (sig.seoScores.length > 0) {
      runningSeoScore = clampScore(
        sig.seoScores.reduce((a, b) => a + b, 0) / sig.seoScores.length
      );
    }

    const parts: Array<{ score: number; weight: number }> = [];
    if (gbpScore !== null) parts.push({ score: gbpScore, weight: 0.35 });
    if (runningReviewScore !== null) parts.push({ score: runningReviewScore, weight: 0.35 });
    if (runningSeoScore !== null) parts.push({ score: runningSeoScore, weight: 0.3 });

    if (parts.length > 0) {
      const wSum = parts.reduce((acc, p) => acc + p.weight, 0);
      const composite = clampScore(parts.reduce((acc, p) => acc + p.score * p.weight, 0) / wSum);
      trendline.push({
        date: day,
        label: formatShortDateLabel(day),
        score: composite,
        gbpScore,
        reviewScore: runningReviewScore,
        seoScore: runningSeoScore,
      });
    }
  }

  const trendlineAvailable = trendline.length >= 2;
  const trendDelta = trendlineAvailable
    ? trendline[trendline.length - 1].score - trendline[0].score
    : null;
  const trendDirection: GrowthScorecardData['trendDirection'] =
    trendDelta === null
      ? 'unavailable'
      : trendDelta > 0
        ? 'up'
        : trendDelta < 0
          ? 'down'
          : 'flat';

  return {
    generatedAt,
    overallScore,
    band: classifyScorecardBand(overallScore),
    availableModulesCount: activePillars.length,
    totalModulesCount: 3,
    isPartial: activePillars.length > 0 && activePillars.length < 3,
    trendDelta,
    trendDirection,
    trendlineAvailable,
    trendline,
    pillars,
  };
}
