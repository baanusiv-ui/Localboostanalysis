import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  Check,
  CheckCircle2,
  Compass,
  Download,
  Edit3,
  ExternalLink,
  Instagram,
  Layers,
  Lightbulb,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  apiRequest,
  type CompetitorActionRecommendation,
  type CompetitorAnalysisFocus,
  type CompetitorInsightsEnvelope,
  type CompetitorInsightsOverviewResponse,
  type CompetitorItem,
  type CompetitorVisibilitySeriesMeta,
  type LocalVisibilityTrendPoint,
  type WorkspaceData,
} from '../../lib/api';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

type ReportTab = 'summary' | 'strategies' | 'offerings' | 'gaps' | 'recommendations';
type ChartMetric = 'rating' | 'reviewCount';

interface CompetitorFormState {
  id: number | null;
  name: string;
  location: string;
  category: string;
  rating: string;
  reviewCount: string;
  sentimentSummary: string;
  aiInferredNotes: string;
  // Profile
  priceTier: string;
  website: string;
  googleMapsUrl: string;
  openingHoursSummary: string;
  deliveryEnabled: boolean;
  dineInEnabled: boolean;
  profileCompletenessNotes: string;
  // Reviews
  topPraisedThemes: string;
  commonComplaints: string;
  recentReviewHighlights: string;
  ownerResponseBehavior: string;
  // Offerings
  popularOfferings: string;
  signatureSpecials: string;
  // Social
  instagramHandle: string;
  instagramFollowers: string;
  facebookPage: string;
  facebookFollowers: string;
  postingFrequency: string;
  topContentFormats: string;
  socialEngagementNotes: string;
}

const EMPTY_FORM: CompetitorFormState = {
  id: null,
  name: '',
  location: '',
  category: 'South Indian / Casual Dining',
  rating: '',
  reviewCount: '',
  sentimentSummary: '',
  aiInferredNotes: '',
  priceTier: '$$',
  website: '',
  googleMapsUrl: '',
  openingHoursSummary: '',
  deliveryEnabled: true,
  dineInEnabled: true,
  profileCompletenessNotes: '',
  topPraisedThemes: '',
  commonComplaints: '',
  recentReviewHighlights: '',
  ownerResponseBehavior: '',
  popularOfferings: '',
  signatureSpecials: '',
  instagramHandle: '',
  instagramFollowers: '',
  facebookPage: '',
  facebookFollowers: '',
  postingFrequency: '',
  topContentFormats: '',
  socialEngagementNotes: '',
};

const FOCUS_OPTIONS: Array<{ value: CompetitorAnalysisFocus; label: string }> = [
  { value: 'comprehensive', label: 'Full Competitive Report' },
  { value: 'strategies', label: 'Successful Strategies' },
  { value: 'popular_offerings', label: 'Popular Offerings & Menu' },
  { value: 'market_gaps', label: 'Market Gaps & Opportunities' },
  { value: 'social_and_reviews', label: 'Social & Review Patterns' },
];

function joinCsv(arr?: string[]): string {
  return Array.isArray(arr) && arr.length > 0 ? arr.join(', ') : '';
}

function splitCsv(val: string): string[] {
  return val
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function formFromCompetitor(comp: CompetitorItem): CompetitorFormState {
  const vf = comp.verifiedFields || {};
  return {
    id: comp.id,
    name: comp.name || '',
    location: comp.location || '',
    category: comp.category || '',
    rating: comp.rating && comp.rating !== 'Unavailable' ? comp.rating : '',
    reviewCount: comp.reviewCount !== null && comp.reviewCount !== undefined ? String(comp.reviewCount) : '',
    sentimentSummary:
      comp.sentimentSummary && !/awaiting public sentiment sync/i.test(comp.sentimentSummary)
        ? comp.sentimentSummary
        : '',
    aiInferredNotes: comp.aiInferredNotes || '',
    priceTier: vf.priceTier || '$$',
    website: vf.website || '',
    googleMapsUrl: vf.googleMapsUrl || '',
    openingHoursSummary: vf.openingHoursSummary || '',
    deliveryEnabled: vf.deliveryEnabled ?? true,
    dineInEnabled: vf.dineInEnabled ?? true,
    profileCompletenessNotes: vf.profileCompletenessNotes || '',
    topPraisedThemes: joinCsv(vf.topPraisedThemes),
    commonComplaints: joinCsv(vf.commonComplaints),
    recentReviewHighlights: joinCsv(vf.recentReviewHighlights),
    ownerResponseBehavior: vf.ownerResponseBehavior || '',
    popularOfferings: joinCsv(vf.popularOfferings),
    signatureSpecials: joinCsv(vf.signatureSpecials),
    instagramHandle: vf.instagramHandle || '',
    instagramFollowers:
      vf.instagramFollowers !== null && vf.instagramFollowers !== undefined
        ? String(vf.instagramFollowers)
        : '',
    facebookPage: vf.facebookPage || '',
    facebookFollowers:
      vf.facebookFollowers !== null && vf.facebookFollowers !== undefined
        ? String(vf.facebookFollowers)
        : '',
    postingFrequency: vf.postingFrequency || '',
    topContentFormats: joinCsv(vf.topContentFormats),
    socialEngagementNotes: vf.socialEngagementNotes || '',
  };
}

function formatNumber(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return n.toLocaleString();
}

function formatSignedDelta(n: number | null | undefined, suffix = ''): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const sign = n > 0 ? '+' : '';
  return `${sign}${n}${suffix}`;
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function channelLabel(ch: string): string {
  const map: Record<string, string> = {
    profile: 'Business Profile',
    reviews: 'Customer Reviews',
    social: 'Social Media',
    offerings: 'Menu & Offerings',
    google_business: 'Google Business Profile',
    social_media: 'Social Media',
    menu: 'Menu Strategy',
    operations: 'Operations',
    campaigns: 'Campaigns',
    local_seo: 'Local SEO',
    social_content: 'Social Content',
    service: 'Service',
    pricing: 'Pricing & Value',
    experience: 'Guest Experience',
  };
  return map[ch] || ch;
}

function buildMarkdownBriefing(
  restaurantName: string,
  envelope: CompetitorInsightsEnvelope
): string {
  const r = envelope.report;
  const lines: string[] = [
    `# Competitor Insights Briefing — ${restaurantName}`,
    `Date: ${r.analysis_date} | Focus: ${r.focus_area} | Competitors Analyzed: ${r.competitors_analyzed_count}`,
    `Tracked Competitors: ${r.competitor_names.join(', ')}`,
    '',
    '## Executive Summary',
    r.executive_summary,
    '',
    '## Competitive Positioning',
    `- Overall Standing: ${r.competitive_positioning.overall_standing}`,
    `- Rating Position: ${r.competitive_positioning.rating_position}`,
    `- Review Volume Position: ${r.competitive_positioning.review_volume_position}`,
    `- Social Presence Position: ${r.competitive_positioning.social_presence_position}`,
    '',
    '## Successful Competitor Strategies',
    ...r.successful_strategies.map(
      (s, i) =>
        `${i + 1}. **${s.strategy_title}** (${s.competitor_name} · ${channelLabel(s.channel)})\n   - Summary: ${s.summary}\n   - Why It Works: ${s.why_it_works}\n   - Evidence: ${s.evidence}`
    ),
    '',
    '## Popular Offerings',
    ...r.popular_offerings.map(
      (o, i) =>
        `${i + 1}. **${o.offering_name}** [${o.user_menu_status.replace(/_/g, ' ')}] — Featured by: ${o.competitors_featuring.join(', ') || 'Tracked competitors'}\n   - Demand Signal: ${o.demand_signal}\n   - Recommendation: ${o.recommendation_note}`
    ),
    '',
    '## Potential Market Gaps',
    ...r.market_gaps.map(
      (g, i) =>
        `${i + 1}. **${g.gap_title}** (${channelLabel(g.category)} · Effort: ${g.estimated_effort})\n   - Opportunity: ${g.opportunity_summary}\n   - Evidence: ${g.customer_evidence}\n   - Strategic Upside: ${g.strategic_upside}`
    ),
    '',
    '## Actionable Recommendations (Owner Approval Required)',
    ...r.actionable_recommendations.map(
      (rec, i) =>
        `${i + 1}. [${rec.priority.toUpperCase()}] **${rec.title}** (${channelLabel(rec.target_channel)})\n   - Action: ${rec.action}\n   - Evidence: ${rec.evidence}\n   - Expected Impact: ${rec.expected_impact}`
    ),
  ];
  return lines.join('\n');
}

const VISIBILITY_SERIES_COLORS: Record<CompetitorVisibilitySeriesMeta['key'], string> = {
  user: '#0f172a',
  comp0: '#0d9488',
  comp1: '#d97706',
  comp2: '#6366f1',
};

const VISIBILITY_SCORE_KEYS: Record<
  CompetitorVisibilitySeriesMeta['key'],
  keyof Pick<LocalVisibilityTrendPoint, 'userScore' | 'comp0Score' | 'comp1Score' | 'comp2Score'>
> = {
  user: 'userScore',
  comp0: 'comp0Score',
  comp1: 'comp1Score',
  comp2: 'comp2Score',
};

function VisibilityChartTooltip({
  active,
  payload,
  seriesMeta,
}: {
  active?: boolean;
  payload?: Array<{ dataKey?: string; value?: number; payload?: LocalVisibilityTrendPoint }>;
  seriesMeta: CompetitorVisibilitySeriesMeta[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  const metaByScoreKey = new Map<string, CompetitorVisibilitySeriesMeta>();
  for (const meta of seriesMeta) {
    metaByScoreKey.set(VISIBILITY_SCORE_KEYS[meta.key], meta);
  }

  const rows = payload
    .map((entry) => {
      const meta = entry.dataKey ? metaByScoreKey.get(String(entry.dataKey)) : undefined;
      if (!meta || typeof entry.value !== 'number') return null;
      return {
        meta,
        value: entry.value,
        color: VISIBILITY_SERIES_COLORS[meta.key],
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null)
    .sort((a, b) => b.value - a.value);

  return (
    <div className="bg-white border border-slate-200 rounded-md p-3 shadow-sm text-xs min-w-[230px]">
      <div className="font-semibold text-slate-900 font-mono tabular-nums pb-1.5 mb-2 border-b border-slate-100">
        {point.date} ({point.label})
      </div>
      <div className="space-y-1.5">
        {rows.map(({ meta, value, color }) => (
          <div key={meta.key} className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: color }}
              />
              <span
                className={`truncate ${
                  meta.isUserRestaurant ? 'font-semibold text-slate-900' : 'text-slate-700'
                }`}
              >
                {meta.isUserRestaurant ? `${meta.name} (You)` : meta.name}
              </span>
            </div>
            <div className="text-right font-mono tabular-nums shrink-0">
              <span className="font-semibold text-slate-900">{value.toFixed(1)}</span>
              <span className="text-slate-400"> / 100</span>
            </div>
          </div>
        ))}
      </div>
      {point.userObservedViews !== null && (
        <div className="mt-2 pt-1.5 border-t border-slate-100 text-[11px] text-slate-600 font-mono tabular-nums flex items-center justify-between gap-2">
          <span>GBP Search + Maps</span>
          <span>
            {point.userObservedViews.toLocaleString()} views ({point.userSearchViews?.toLocaleString() ?? '—'}S / {point.userMapsViews?.toLocaleString() ?? '—'}M)
          </span>
        </div>
      )}
    </div>
  );
}

export function CompetitorInsightsModule({
  workspace,
  userRole = 'owner',
  onRefresh,
  onNavigate,
}: {
  workspace: WorkspaceData;
  userRole?: string;
  onRefresh: () => Promise<void>;
  onNavigate?: (moduleId: string) => void;
}) {
  const restaurantId = workspace.restaurant.id;
  const canManage = userRole === 'owner' || userRole === 'manager';

  const [overview, setOverview] = useState<CompetitorInsightsOverviewResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [reportTab, setReportTab] = useState<ReportTab>('summary');
  const [chartMetric, setChartMetric] = useState<ChartMetric>('rating');
  const [hiddenVisibilitySeriesKeys, setHiddenVisibilitySeriesKeys] = useState<string[]>([]);

  // Directory filters & selection
  const [searchQuery, setSearchQuery] = useState('');
  const [signalFilter, setSignalFilter] = useState<'all' | 'has_social' | 'needs_enrichment'>('all');
  const [selectedCompetitorIds, setSelectedCompetitorIds] = useState<number[]>([]);

  // Analysis options
  const [focusArea, setFocusArea] = useState<CompetitorAnalysisFocus>('comprehensive');
  const [customQuestion, setCustomQuestion] = useState('');

  // Modal state for Add / Edit competitor
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<CompetitorFormState>(EMPTY_FORM);
  const [savingCompetitor, setSavingCompetitor] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  // Queueing recommendation approval
  const [queueingRecId, setQueueingRecId] = useState<string | null>(null);
  const [draftToggleByRecId, setDraftToggleByRecId] = useState<Record<string, boolean>>({});

  const fetchOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const data = await apiRequest<CompetitorInsightsOverviewResponse>(
        `/api/v1/restaurants/${restaurantId}/competitors/insights`
      );
      setOverview(data);
      setSelectedReportId((prev) => {
        if (prev && data.history.some((h) => h.id === prev)) return prev;
        return data.latestReport?.id || null;
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to load competitor intelligence overview.');
    } finally {
      setLoadingOverview(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview, workspace.competitors.length]);

  const activeEnvelope = useMemo(() => {
    if (!overview) return null;
    if (selectedReportId) {
      const match = overview.history.find((h) => h.id === selectedReportId);
      if (match) return match;
    }
    return overview.latestReport;
  }, [overview, selectedReportId]);

  const benchmark = overview?.benchmark || null;

  const benchmarkById = useMemo(() => {
    const map = new Map<number, CompetitorInsightsOverviewResponse['benchmark']['competitors'][number]>();
    for (const c of benchmark?.competitors || []) {
      map.set(c.id, c);
    }
    return map;
  }, [benchmark]);

  const filteredCompetitors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return workspace.competitors.filter((comp) => {
      const b = benchmarkById.get(comp.id);
      if (signalFilter === 'has_social' && !b?.signalCoverage.hasSocial) return false;
      if (signalFilter === 'needs_enrichment' && (b?.signalCoverage.scorePct ?? 0) >= 100) return false;
      if (!q) return true;
      const vf = comp.verifiedFields || {};
      const haystack = [
        comp.name,
        comp.location,
        comp.category,
        comp.sentimentSummary,
        vf.instagramHandle,
        vf.facebookPage,
        ...(vf.popularOfferings || []),
        ...(vf.commonComplaints || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [workspace.competitors, benchmarkById, searchQuery, signalFilter]);

  const queuedByKey = useMemo(() => {
    const map = new Map<string, CompetitorInsightsOverviewResponse['queuedRecommendations'][number]>();
    for (const q of overview?.queuedRecommendations || []) {
      map.set(`${q.reportId}:${q.recId}`, q);
    }
    return map;
  }, [overview]);

  const toggleCompetitorSelection = (id: number) => {
    setSelectedCompetitorIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const openAddModal = () => {
    setForm({
      ...EMPTY_FORM,
      category: workspace.restaurant.cuisineCategories?.[0] || 'South Indian / Casual Dining',
    });
    setModalOpen(true);
  };

  const openEditModal = (comp: CompetitorItem) => {
    setForm(formFromCompetitor(comp));
    setModalOpen(true);
  };

  const handleSaveCompetitor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.location.trim() || !form.category.trim()) {
      setError('Competitor name, location, and cuisine category are required.');
      return;
    }
    setSavingCompetitor(true);
    setError(null);
    setNotice(null);

    const payload = {
      name: form.name.trim(),
      location: form.location.trim(),
      category: form.category.trim(),
      rating: form.rating.trim() || 'Unavailable',
      reviewCount: form.reviewCount.trim() ? Number(form.reviewCount.trim()) : null,
      sentimentSummary: form.sentimentSummary.trim(),
      aiInferredNotes: form.aiInferredNotes.trim(),
      verifiedFields: {
        priceTier: form.priceTier.trim() || undefined,
        website: form.website.trim() || undefined,
        googleMapsUrl: form.googleMapsUrl.trim() || undefined,
        openingHoursSummary: form.openingHoursSummary.trim() || undefined,
        deliveryEnabled: form.deliveryEnabled,
        dineInEnabled: form.dineInEnabled,
        profileCompletenessNotes: form.profileCompletenessNotes.trim() || undefined,
        topPraisedThemes: splitCsv(form.topPraisedThemes),
        commonComplaints: splitCsv(form.commonComplaints),
        recentReviewHighlights: splitCsv(form.recentReviewHighlights),
        ownerResponseBehavior: form.ownerResponseBehavior.trim() || undefined,
        popularOfferings: splitCsv(form.popularOfferings),
        signatureSpecials: splitCsv(form.signatureSpecials),
        instagramHandle: form.instagramHandle.trim() || undefined,
        instagramFollowers: form.instagramFollowers.trim()
          ? Number(form.instagramFollowers.trim())
          : null,
        facebookPage: form.facebookPage.trim() || undefined,
        facebookFollowers: form.facebookFollowers.trim()
          ? Number(form.facebookFollowers.trim())
          : null,
        postingFrequency: form.postingFrequency.trim() || undefined,
        topContentFormats: splitCsv(form.topContentFormats),
        socialEngagementNotes: form.socialEngagementNotes.trim() || undefined,
      },
    };

    try {
      if (form.id) {
        await apiRequest(`/api/v1/restaurants/${restaurantId}/competitors/${form.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setNotice(`Updated competitor profile for ${form.name.trim()}.`);
      } else {
        await apiRequest(`/api/v1/restaurants/${restaurantId}/competitors`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setNotice(`Added ${form.name.trim()} to Competitor Watch.`);
      }
      setModalOpen(false);
      await onRefresh();
      await fetchOverview();
    } catch (err: any) {
      setError(err?.message || 'Failed to save competitor profile.');
    } finally {
      setSavingCompetitor(false);
    }
  };

  const handleDeleteCompetitor = async (comp: CompetitorItem) => {
    setDeletingId(comp.id);
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/competitors/${comp.id}`, {
        method: 'DELETE',
      });
      setSelectedCompetitorIds((prev) => prev.filter((id) => id !== comp.id));
      setNotice(`Removed ${comp.name} from Competitor Watch.`);
      await onRefresh();
      await fetchOverview();
    } catch (err: any) {
      setError(err?.message || 'Failed to remove competitor.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleRunAnalysis = async (forceRefresh = false) => {
    if (workspace.competitors.length === 0) {
      setError('Add at least one tracked competitor before running AI Competitor Insights.');
      return;
    }
    setAnalyzing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        benchmark: CompetitorInsightsOverviewResponse['benchmark'];
        envelope: CompetitorInsightsEnvelope;
        history: CompetitorInsightsEnvelope[];
      }>(`/api/v1/restaurants/${restaurantId}/competitors/insights/analyze`, {
        method: 'POST',
        body: JSON.stringify({
          competitorIds: selectedCompetitorIds.length > 0 ? selectedCompetitorIds : undefined,
          focusArea,
          customQuestion: customQuestion.trim() || undefined,
          forceRefresh,
        }),
      });
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              benchmark: res.benchmark,
              latestReport: res.envelope,
              history: res.history,
            }
          : null
      );
      setSelectedReportId(res.envelope.id);
      setReportTab('summary');
      setNotice(
        `AI Competitor Insights report generated across ${res.envelope.report.competitors_analyzed_count} competitor(s).`
      );
      await onRefresh();
    } catch (err: any) {
      setError(err?.message || 'AI Competitor Insights analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleQueueRecommendation = async (rec: CompetitorActionRecommendation) => {
    if (!activeEnvelope) return;
    setQueueingRecId(rec.id);
    setError(null);
    setNotice(null);
    try {
      const createContentDraft = Boolean(draftToggleByRecId[rec.id]);
      const res = await apiRequest<{
        queued: CompetitorInsightsOverviewResponse['queuedRecommendations'][number];
        approvalId: number;
        draftContentItemId: number | null;
      }>(`/api/v1/restaurants/${restaurantId}/competitors/insights/recommendations/queue-approval`, {
        method: 'POST',
        body: JSON.stringify({
          reportId: activeEnvelope.id,
          recId: rec.id,
          title: rec.title,
          action: rec.action,
          evidence: rec.evidence,
          category: rec.category,
          targetChannel: rec.target_channel,
          createContentDraft,
        }),
      });
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              queuedRecommendations: [
                res.queued,
                ...prev.queuedRecommendations.filter(
                  (q) => !(q.reportId === res.queued.reportId && q.recId === res.queued.recId)
                ),
              ],
            }
          : prev
      );
      setNotice(
        res.draftContentItemId
          ? `Queued "${rec.title}" for owner approval and created a draft in Content Studio.`
          : `Queued "${rec.title}" in the Owner Approval Queue. Nothing is published automatically.`
      );
      await onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to queue recommendation for owner approval.');
    } finally {
      setQueueingRecId(null);
    }
  };

  const handleExportBriefing = () => {
    if (!activeEnvelope) return;
    const md = buildMarkdownBriefing(workspace.restaurant.name, activeEnvelope);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `competitor-insights-${activeEnvelope.report.analysis_date}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const chartSeries = useMemo(() => {
    return (benchmark?.chartData || []).filter((entry) =>
      chartMetric === 'rating' ? entry.rating !== null : entry.reviewCount !== null
    );
  }, [benchmark, chartMetric]);

  const visibilityTrend = benchmark?.visibilityTrend30d || null;

  const toggleVisibilitySeries = (key: string) => {
    setHiddenVisibilitySeriesKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const visibilitySummaryStats = useMemo(() => {
    if (!visibilityTrend || visibilityTrend.series.length === 0) return null;
    const userSeries = visibilityTrend.series.find((s) => s.isUserRestaurant) || null;
    const competitorSeries = visibilityTrend.series.filter((s) => !s.isUserRestaurant);
    const ranked = [...visibilityTrend.series].sort(
      (a, b) => b.avgVisibilityScore - a.avgVisibilityScore
    );
    const userRank = userSeries ? ranked.findIndex((s) => s.isUserRestaurant) + 1 : null;
    const avgTopThreeCompetitors =
      competitorSeries.length > 0
        ? Math.round(
            (competitorSeries.reduce((sum, c) => sum + c.avgVisibilityScore, 0) /
              competitorSeries.length) *
              10
          ) / 10
        : null;
    const gapVsTopThree =
      userSeries && avgTopThreeCompetitors !== null
        ? Math.round((userSeries.avgVisibilityScore - avgTopThreeCompetitors) * 10) / 10
        : null;
    const leadingCompetitor =
      competitorSeries.length > 0
        ? [...competitorSeries].sort((a, b) => b.avgVisibilityScore - a.avgVisibilityScore)[0]
        : null;
    return {
      userSeries,
      competitorSeries,
      userRank,
      totalCount: ranked.length,
      avgTopThreeCompetitors,
      gapVsTopThree,
      leadingCompetitor,
    };
  }, [visibilityTrend]);

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
            Competitor Insights
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            AI competitive intelligence across local profiles, customer reviews, popular offerings, and social presence around{' '}
            {workspace.restaurant.serviceArea || 'your catchment area'}.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Competitor</span>
          </button>
          <button
            type="button"
            onClick={() => handleRunAnalysis(false)}
            disabled={analyzing || workspace.competitors.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            {analyzing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>
              {analyzing
                ? 'Analyzing Competitors...'
                : selectedCompetitorIds.length > 0
                  ? `Analyze Selected (${selectedCompetitorIds.length})`
                  : 'Run AI Analysis'}
            </span>
          </button>
        </div>
      </div>

      {/* Feedback banners */}
      {error && (
        <div className="flex items-start justify-between gap-3 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="min-w-[44px] text-red-600 hover:text-red-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {notice && (
        <div className="flex items-start justify-between gap-3 px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 4-Column Single-Elevation Benchmark Strip */}
      <div className="bg-white border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Your Rating vs Local Avg</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {benchmark?.restaurant.ratingNumeric !== null && benchmark?.restaurant.ratingNumeric !== undefined
                ? `${benchmark.restaurant.ratingNumeric.toFixed(1)}★`
                : '—'}
            </span>
            {benchmark?.summary.ratingGapVsAvg !== null && benchmark?.summary.ratingGapVsAvg !== undefined && (
              <span
                className={`text-xs font-mono tabular-nums font-medium ${
                  benchmark.summary.ratingGapVsAvg >= 0 ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {formatSignedDelta(benchmark.summary.ratingGapVsAvg)} vs avg
              </span>
            )}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            Competitor avg:{' '}
            {benchmark?.summary.avgCompetitorRating !== null &&
            benchmark?.summary.avgCompetitorRating !== undefined
              ? `${benchmark.summary.avgCompetitorRating.toFixed(2)}★`
              : 'Unavailable'}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Review Volume vs Market Avg</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {formatNumber(benchmark?.restaurant.reviewCount)}
            </span>
            {benchmark?.summary.reviewVolumeGapVsAvg !== null &&
              benchmark?.summary.reviewVolumeGapVsAvg !== undefined && (
                <span
                  className={`text-xs font-mono tabular-nums font-medium ${
                    benchmark.summary.reviewVolumeGapVsAvg >= 0 ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {formatSignedDelta(benchmark.summary.reviewVolumeGapVsAvg)}
                </span>
              )}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            Market avg: {formatNumber(benchmark?.summary.avgCompetitorReviews)} · Max:{' '}
            {formatNumber(benchmark?.summary.maxCompetitorReviews)}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Competitor Signal Coverage</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {benchmark ? `${benchmark.summary.overallSignalCoveragePct}%` : '—'}
            </span>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {benchmark?.summary.trackedCompetitorsCount ?? workspace.competitors.length} tracked
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            Reviews {benchmark?.summary.competitorsWithReviewsCount ?? '—'} · Social{' '}
            {benchmark?.summary.competitorsWithSocialCount ?? '—'} · Offerings{' '}
            {benchmark?.summary.competitorsWithOfferingsCount ?? '—'}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Popular Offering Gaps</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {benchmark?.summary.unmatchedPopularOfferingsCount ?? '—'}
            </span>
            <span className="text-xs text-slate-500">not on your menu</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            {benchmark?.offeringComparison.length ?? '—'} competitor dishes tracked vs{' '}
            {benchmark?.restaurant.menuItemsCount ?? workspace.menuItems.length} menu items
          </div>
        </div>
      </div>

      {/* 30-Day Local Search Visibility Comparison (Paanagam Café vs Top 3 Nearby Coffee Shops) */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-slate-800" />
              <h2 className="text-sm font-semibold text-slate-900">
                30-Day Local Search Visibility: {benchmark?.restaurant.name || workspace.restaurant.name} vs Top 3 Nearby Coffee Shops
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
              {visibilityTrend
                ? `${visibilityTrend.startDate} to ${visibilityTrend.endDate} · 30-day local Search & Maps visibility comparison`
                : 'Last 30 days · Comparing local search visibility against nearby coffee shop competitors'}
            </p>
          </div>

          {visibilityTrend && visibilityTrend.series.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {visibilityTrend.series.map((item) => {
                const isHidden = hiddenVisibilitySeriesKeys.includes(item.key);
                const color = VISIBILITY_SERIES_COLORS[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => toggleVisibilitySeries(item.key)}
                    aria-pressed={!isHidden}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md border transition-colors cursor-pointer ${
                      isHidden
                        ? 'bg-slate-50 border-slate-200 text-slate-400 line-through'
                        : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: isHidden ? '#cbd5e1' : color }}
                    />
                    <span className="font-medium truncate max-w-[160px]">
                      {item.isUserRestaurant ? `${item.name} (You)` : item.name}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500">
                      {item.avgVisibilityScore.toFixed(1)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Summary KPI Strip */}
        {visibilitySummaryStats?.userSeries && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/40">
            <div className="px-5 py-3">
              <div className="text-[11px] font-medium text-slate-500">
                {visibilitySummaryStats.userSeries.name} 30d Avg
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-lg font-semibold text-slate-900 font-mono tabular-nums">
                  {visibilitySummaryStats.userSeries.avgVisibilityScore.toFixed(1)} / 100
                </span>
                {visibilitySummaryStats.gapVsTopThree !== null && (
                  <span
                    className={`text-xs font-mono tabular-nums font-medium ${
                      visibilitySummaryStats.gapVsTopThree >= 0
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                    }`}
                  >
                    {formatSignedDelta(visibilitySummaryStats.gapVsTopThree)} vs top 3
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                {visibilitySummaryStats.userSeries.observed30dViewsTotal !== null
                  ? `${visibilitySummaryStats.userSeries.observed30dViewsTotal.toLocaleString()} observed GBP views`
                  : 'Profile & keyword readiness index'}
              </div>
            </div>

            <div className="px-5 py-3">
              <div className="text-[11px] font-medium text-slate-500">Local Visibility Rank</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-lg font-semibold text-slate-900 font-mono tabular-nums">
                  #{visibilitySummaryStats.userRank ?? '—'}
                </span>
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  of {visibilitySummaryStats.totalCount} cafes
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                Top-3 coffee shop avg:{' '}
                {visibilitySummaryStats.avgTopThreeCompetitors !== null
                  ? `${visibilitySummaryStats.avgTopThreeCompetitors.toFixed(1)} / 100`
                  : 'Add coffee shops'}
              </div>
            </div>

            <div className="px-5 py-3">
              <div className="text-[11px] font-medium text-slate-500">7-Day Visibility Momentum</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span
                  className={`text-lg font-semibold font-mono tabular-nums ${
                    (visibilitySummaryStats.userSeries.trendDeltaPct ?? 0) >= 0
                      ? 'text-emerald-700'
                      : 'text-amber-700'
                  }`}
                >
                  {visibilitySummaryStats.userSeries.trendDeltaPct !== null
                    ? `${formatSignedDelta(visibilitySummaryStats.userSeries.trendDeltaPct)}%`
                    : '—'}
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                Last 7 days vs prior 7 days
              </div>
            </div>

            <div className="px-5 py-3">
              <div className="text-[11px] font-medium text-slate-500">Leading Nearby Coffee Shop</div>
              {visibilitySummaryStats.leadingCompetitor ? (
                <>
                  <div className="mt-1 text-sm font-semibold text-slate-900 truncate">
                    {visibilitySummaryStats.leadingCompetitor.name}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                    Score {visibilitySummaryStats.leadingCompetitor.avgVisibilityScore.toFixed(1)} ·{' '}
                    {visibilitySummaryStats.leadingCompetitor.ratingNumeric !== null
                      ? `${visibilitySummaryStats.leadingCompetitor.ratingNumeric.toFixed(1)}★`
                      : 'No rating'}{' '}
                    · {formatNumber(visibilitySummaryStats.leadingCompetitor.reviewCount)} reviews
                  </div>
                </>
              ) : (
                <>
                  <div className="mt-1 text-sm font-medium text-slate-700">
                    None tracked yet
                  </div>
                  <button
                    type="button"
                    onClick={openAddModal}
                    className="mt-0.5 text-[11px] font-medium text-slate-900 underline underline-offset-2 hover:text-slate-700 cursor-pointer"
                  >
                    + Add nearby coffee shop
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Recharts Chart Area */}
        <div className="p-5">
          {loadingOverview && !visibilityTrend ? (
            <div className="h-72 flex items-center justify-center text-xs text-slate-500 gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-slate-700" />
              <span>Loading 30-day local search visibility comparison...</span>
            </div>
          ) : !visibilityTrend || visibilityTrend.points.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center px-4">
              <BarChart3 className="w-7 h-7 text-slate-300" />
              <div className="mt-2 text-xs font-semibold text-slate-800">
                30-Day Visibility Comparison Unavailable
              </div>
              <p className="mt-1 text-xs text-slate-500 max-w-md">
                Sync Google Business Profile and add nearby coffee shop competitors to plot daily local search visibility trends.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {visibilitySummaryStats && visibilitySummaryStats.competitorSeries.length === 0 && (
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700">
                  <span>
                    Showing {benchmark?.restaurant.name || 'Paanagam Café'} over the last 30 days. Add up to 3 nearby coffee shops in Valayapatty / Namakkal to plot side-by-side comparison curves.
                  </span>
                  <button
                    type="button"
                    onClick={openAddModal}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-900 bg-white border border-slate-300 hover:bg-slate-100 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Coffee Shop</span>
                  </button>
                </div>
              )}

              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={visibilityTrend.points}
                    margin={{ top: 10, right: 16, left: -12, bottom: 4 }}
                  >
                    <defs>
                      <linearGradient id="paanagamVisibilityFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0f172a" stopOpacity={0.14} />
                        <stop offset="95%" stopColor="#0f172a" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      interval={4}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      tickLine={false}
                      axisLine={{ stroke: '#e2e8f0' }}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      tickLine={false}
                      axisLine={false}
                      width={42}
                    />
                    <Tooltip
                      content={
                        <VisibilityChartTooltip seriesMeta={visibilityTrend.series} />
                      }
                    />
                    {visibilitySummaryStats?.avgTopThreeCompetitors !== null &&
                      visibilitySummaryStats?.avgTopThreeCompetitors !== undefined && (
                        <ReferenceLine
                          y={visibilitySummaryStats.avgTopThreeCompetitors}
                          stroke="#94a3b8"
                          strokeDasharray="4 4"
                          label={{
                            value: `Top-3 Avg (${visibilitySummaryStats.avgTopThreeCompetitors.toFixed(1)})`,
                            position: 'insideTopRight',
                            fill: '#64748b',
                            fontSize: 10,
                          }}
                        />
                      )}
                    {!hiddenVisibilitySeriesKeys.includes('user') && (
                      <>
                        <Area
                          type="monotone"
                          dataKey="userScore"
                          stroke="none"
                          fill="url(#paanagamVisibilityFill)"
                          isAnimationActive={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="userScore"
                          name={visibilitySummaryStats?.userSeries?.name || 'Paanagam Café'}
                          stroke={VISIBILITY_SERIES_COLORS.user}
                          strokeWidth={2.75}
                          dot={false}
                          activeDot={{ r: 4.5, strokeWidth: 0, fill: VISIBILITY_SERIES_COLORS.user }}
                          isAnimationActive={false}
                        />
                      </>
                    )}
                    {visibilityTrend.series
                      .filter((s) => !s.isUserRestaurant && !hiddenVisibilitySeriesKeys.includes(s.key))
                      .map((compSeries) => (
                        <Line
                          key={compSeries.key}
                          type="monotone"
                          dataKey={VISIBILITY_SCORE_KEYS[compSeries.key]}
                          name={compSeries.name}
                          stroke={VISIBILITY_SERIES_COLORS[compSeries.key]}
                          strokeWidth={2}
                          strokeDasharray={compSeries.key === 'comp2' ? '5 3' : undefined}
                          dot={false}
                          activeDot={{
                            r: 4,
                            strokeWidth: 0,
                            fill: VISIBILITY_SERIES_COLORS[compSeries.key],
                          }}
                          connectNulls
                          isAnimationActive={false}
                        />
                      ))}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500 leading-relaxed">
                {visibilityTrend.methodologyNote}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* AI Competitor Insights Summary Report Surface */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {/* Controls Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-slate-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                AI Competitor Insights Report
              </h2>
              {activeEnvelope && (
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  · {formatShortDate(activeEnvelope.createdAt)}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Synthesizes verified competitor profiles, review themes, social presence, and popular offerings into prioritized actions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Analysis focus area"
              value={focusArea}
              onChange={(e) => setFocusArea(e.target.value as CompetitorAnalysisFocus)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-700"
            >
              {FOCUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            {overview && overview.history.length > 1 && (
              <select
                aria-label="Report history"
                value={selectedReportId || ''}
                onChange={(e) => setSelectedReportId(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-700 font-mono tabular-nums"
              >
                {overview.history.map((item) => (
                  <option key={item.id} value={item.id}>
                    {formatShortDate(item.createdAt)} · {item.focusArea} ({item.report.competitors_analyzed_count})
                  </option>
                ))}
              </select>
            )}

            {activeEnvelope && (
              <>
                <button
                  type="button"
                  onClick={() => handleRunAnalysis(true)}
                  disabled={analyzing}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${analyzing ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportBriefing}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Briefing</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Optional Custom Strategic Question */}
        <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={customQuestion}
            onChange={(e) => setCustomQuestion(e.target.value)}
            placeholder="Optional strategic question (e.g. How can we differentiate our weekend family menu or beat competitors on Instagram Reels?)"
            className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-800 placeholder:text-slate-400"
          />
          <button
            type="button"
            onClick={() => handleRunAnalysis(true)}
            disabled={analyzing || workspace.competitors.length === 0}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Generate Report</span>
          </button>
        </div>

        {/* Report Body */}
        {analyzing ? (
          <div className="p-6 space-y-4">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <Loader2 className="w-4 h-4 animate-spin text-slate-900" />
              <span>
                Analyzing competitor profiles, customer review themes, popular offerings, and social signals...
              </span>
            </div>
            <div className="space-y-2.5 animate-pulse">
              <div className="h-4 bg-slate-100 rounded w-3/4" />
              <div className="h-4 bg-slate-100 rounded w-full" />
              <div className="h-4 bg-slate-100 rounded w-5/6" />
            </div>
          </div>
        ) : !activeEnvelope ? (
          <div className="p-10 text-center">
            <Compass className="w-8 h-8 text-slate-300 mx-auto" />
            <h3 className="mt-3 text-sm font-semibold text-slate-900">
              {workspace.competitors.length === 0
                ? 'Add Local Competitors to Unlock AI Insights'
                : 'Ready to Generate Your Competitor Insights Report'}
            </h3>
            <p className="mt-1 text-xs text-slate-500 max-w-lg mx-auto">
              {workspace.competitors.length === 0
                ? 'Record nearby restaurants with their public rating, review themes, popular dishes, and social handles. The AI agent will surface winning strategies, offering gaps, and prioritized recommendations.'
                : `You have ${workspace.competitors.length} tracked competitor(s). Run AI Competitor Analysis to identify successful strategies, popular offerings, and local market gaps backed by your verified snapshots.`}
            </p>
            <div className="mt-4 flex items-center justify-center gap-2.5">
              {workspace.competitors.length === 0 ? (
                <button
                  type="button"
                  onClick={openAddModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add First Competitor</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleRunAnalysis(false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Run AI Competitor Analysis</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div>
            {/* Segmented Report Tabs */}
            <div className="px-5 border-b border-slate-200 flex items-center gap-6 overflow-x-auto">
              {(
                [
                  { id: 'summary', label: 'Executive Summary' },
                  {
                    id: 'strategies',
                    label: `Successful Strategies (${activeEnvelope.report.successful_strategies.length})`,
                  },
                  {
                    id: 'offerings',
                    label: `Popular Offerings (${activeEnvelope.report.popular_offerings.length})`,
                  },
                  {
                    id: 'gaps',
                    label: `Market Gaps (${activeEnvelope.report.market_gaps.length})`,
                  },
                  {
                    id: 'recommendations',
                    label: `Actionable Recommendations (${activeEnvelope.report.actionable_recommendations.length})`,
                  },
                ] as Array<{ id: ReportTab; label: string }>
              ).map((tab) => {
                const isActive = reportTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setReportTab(tab.id)}
                    className={`py-3 text-xs font-medium border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
                      isActive
                        ? 'border-slate-900 text-slate-900'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Tab 1: Executive Summary & Positioning */}
            {reportTab === 'summary' && (
              <div className="p-5 space-y-5">
                <div>
                  <div className="text-xs font-semibold text-slate-900">Executive Briefing</div>
                  <p className="mt-1.5 text-sm text-slate-700 leading-relaxed">
                    {activeEnvelope.report.executive_summary}
                  </p>
                  <div className="mt-2 text-[11px] text-slate-500 font-mono tabular-nums">
                    Analyzed {activeEnvelope.report.competitors_analyzed_count} competitor(s):{' '}
                    {activeEnvelope.report.competitor_names.join(', ')} · Profiles{' '}
                    {activeEnvelope.report.data_coverage.profiles_analyzed} · Reviews{' '}
                    {activeEnvelope.report.data_coverage.reviews_analyzed} · Social{' '}
                    {activeEnvelope.report.data_coverage.social_profiles_analyzed} · Offerings{' '}
                    {activeEnvelope.report.data_coverage.offerings_analyzed}
                  </div>
                </div>

                {/* Positioning Grid */}
                <div className="border-t border-slate-200 pt-4 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">Overall Market Standing</div>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                      {activeEnvelope.report.competitive_positioning.overall_standing}
                    </p>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-slate-900">Rating Position</div>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                      {activeEnvelope.report.competitive_positioning.rating_position}
                    </p>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-slate-900">Review Volume Position</div>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                      {activeEnvelope.report.competitive_positioning.review_volume_position}
                    </p>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-slate-900">Social Presence Position</div>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                      {activeEnvelope.report.competitive_positioning.social_presence_position}
                    </p>
                  </div>
                </div>

                {activeEnvelope.report.competitive_positioning.key_differentiators.length > 0 && (
                  <div className="border-t border-slate-200 pt-4">
                    <div className="text-xs font-semibold text-slate-900">
                      Your Key Differentiators
                    </div>
                    <ul className="mt-2 space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                      {activeEnvelope.report.competitive_positioning.key_differentiators.map(
                        (diff, i) => (
                          <li key={i}>{diff}</li>
                        )
                      )}
                    </ul>
                  </div>
                )}

                {activeEnvelope.report.data_coverage.missing_data_notes.length > 0 && (
                  <div className="border-t border-slate-200 pt-4">
                    <div className="text-xs font-semibold text-amber-800">
                      Data Coverage &amp; Transparency Notes
                    </div>
                    <ul className="mt-1.5 space-y-1 text-xs text-slate-600 list-disc pl-4">
                      {activeEnvelope.report.data_coverage.missing_data_notes.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {/* Tab 2: Successful Competitor Strategies */}
            {reportTab === 'strategies' && (
              <div className="divide-y divide-slate-100">
                {activeEnvelope.report.successful_strategies.length === 0 ? (
                  <div className="p-6 text-xs text-slate-500">
                    No distinct competitor strategies could be confirmed from the current inputs. Enrich competitor profiles, review highlights, or social presence and re-run analysis.
                  </div>
                ) : (
                  activeEnvelope.report.successful_strategies.map((item, idx) => (
                    <div key={idx} className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-4">
                      <div className="lg:col-span-4">
                        <div className="text-xs font-semibold text-slate-900">
                          {item.strategy_title}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500">
                          {item.competitor_name} · {channelLabel(item.channel)}
                        </div>
                      </div>
                      <div className="lg:col-span-8 space-y-1.5 text-xs">
                        <p className="text-slate-700 leading-relaxed">{item.summary}</p>
                        <p className="text-slate-600">
                          <span className="font-medium text-slate-800">Why it works:</span>{' '}
                          {item.why_it_works}
                        </p>
                        <p className="text-slate-500">
                          <span className="font-medium text-slate-700">Evidence:</span>{' '}
                          {item.evidence}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Tab 3: Popular Offerings */}
            {reportTab === 'offerings' && (
              <div className="overflow-x-auto">
                {activeEnvelope.report.popular_offerings.length === 0 ? (
                  <div className="p-6 text-xs text-slate-500">
                    No competitor popular offerings were recorded yet. Edit tracked competitors to add their popular dishes or signature specials.
                  </div>
                ) : (
                  <ResponsiveTableContainer>
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                        <th className="py-2.5 px-5">Offering</th>
                        <th className="py-2.5 px-4">Competitors</th>
                        <th className="py-2.5 px-4">Your Menu Status</th>
                        <th className="py-2.5 px-4">Demand Signal</th>
                        <th className="py-2.5 px-5">Strategic Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {activeEnvelope.report.popular_offerings.map((off, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/60 align-top">
                          <td className="py-3 px-5 font-semibold text-slate-900 whitespace-nowrap">
                            {off.offering_name}
                          </td>
                          <td className="py-3 px-4 text-slate-600">
                            {off.competitors_featuring.join(', ') || '—'}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap font-medium">
                            {off.user_menu_status === 'already_offered' && (
                              <span className="text-emerald-700">Already on menu</span>
                            )}
                            {off.user_menu_status === 'upgrade_candidate' && (
                              <span className="text-amber-700">Upgrade candidate</span>
                            )}
                            {off.user_menu_status === 'opportunity_gap' && (
                              <span className="text-red-700">Menu gap</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-slate-600 leading-relaxed">
                            {off.demand_signal}
                          </td>
                          <td className="py-3 px-5 text-slate-700 leading-relaxed">
                            {off.recommendation_note}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </ResponsiveTableContainer>
                )}
              </div>
            )}

            {/* Tab 4: Market Gaps */}
            {reportTab === 'gaps' && (
              <div className="divide-y divide-slate-100">
                {activeEnvelope.report.market_gaps.length === 0 ? (
                  <div className="p-6 text-xs text-slate-500">
                    No market gaps identified yet. Add customer complaints and profile notes for competitors to reveal local blind spots.
                  </div>
                ) : (
                  activeEnvelope.report.market_gaps.map((gap, idx) => (
                    <div key={idx} className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-4">
                      <div className="lg:col-span-4">
                        <div className="text-xs font-semibold text-slate-900">{gap.gap_title}</div>
                        <div className="mt-1 text-[11px] text-slate-500">
                          {channelLabel(gap.category)} · Effort:{' '}
                          <span
                            className={
                              gap.estimated_effort === 'low'
                                ? 'text-emerald-700 font-medium'
                                : gap.estimated_effort === 'high'
                                  ? 'text-red-700 font-medium'
                                  : 'text-amber-700 font-medium'
                            }
                          >
                            {gap.estimated_effort}
                          </span>
                        </div>
                      </div>
                      <div className="lg:col-span-8 space-y-1.5 text-xs">
                        <p className="text-slate-700 leading-relaxed">{gap.opportunity_summary}</p>
                        <p className="text-slate-600">
                          <span className="font-medium text-slate-800">Upside:</span>{' '}
                          {gap.strategic_upside}
                        </p>
                        <p className="text-slate-500">
                          <span className="font-medium text-slate-700">Customer evidence:</span>{' '}
                          {gap.customer_evidence}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Tab 5: Actionable Recommendations */}
            {reportTab === 'recommendations' && (
              <div className="divide-y divide-slate-100">
                {activeEnvelope.report.actionable_recommendations.map((rec) => {
                  const queued = queuedByKey.get(`${activeEnvelope.id}:${rec.id}`);
                  const supportsDraft = ['social_media', 'google_business', 'campaigns'].includes(
                    rec.target_channel
                  );
                  return (
                    <div
                      key={rec.id}
                      className="p-5 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4"
                    >
                      <div className="space-y-1.5 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span
                            className={`font-semibold uppercase tracking-wide text-[11px] ${
                              rec.priority === 'high'
                                ? 'text-red-700'
                                : rec.priority === 'medium'
                                  ? 'text-amber-700'
                                  : 'text-slate-500'
                            }`}
                          >
                            {rec.priority} priority
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="font-semibold text-slate-900">{rec.title}</span>
                          <span className="text-slate-300">·</span>
                          <span className="text-slate-500">
                            {channelLabel(rec.target_channel)} · Confidence: {rec.confidence}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 leading-relaxed">{rec.action}</p>
                        <div className="text-[11px] text-slate-500 space-y-0.5">
                          <div>
                            <span className="font-medium text-slate-700">Evidence:</span>{' '}
                            {rec.evidence}
                          </div>
                          <div>
                            <span className="font-medium text-slate-700">Expected impact:</span>{' '}
                            {rec.expected_impact}
                          </div>
                        </div>
                      </div>

                      <div className="lg:w-60 shrink-0 flex flex-col items-start lg:items-end gap-2">
                        {queued ? (
                          <div className="text-right space-y-1">
                            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>Queued for Owner Approval</span>
                            </div>
                            <div className="flex items-center gap-3 text-[11px]">
                              {onNavigate && (
                                <button
                                  type="button"
                                  onClick={() => onNavigate('approvals')}
                                  className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-900 underline cursor-pointer"
                                >
                                  <span>View Approval</span>
                                  <ArrowUpRight className="w-3 h-3" />
                                </button>
                              )}
                              {queued.draftContentItemId && onNavigate && (
                                <button
                                  type="button"
                                  onClick={() => onNavigate('studio')}
                                  className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-900 underline cursor-pointer"
                                >
                                  <span>Open Draft</span>
                                  <ArrowUpRight className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        ) : canManage ? (
                          <>
                            {supportsDraft && (
                              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(draftToggleByRecId[rec.id])}
                                  onChange={(e) =>
                                    setDraftToggleByRecId((prev) => ({
                                      ...prev,
                                      [rec.id]: e.target.checked,
                                    }))
                                  }
                                  className="rounded border-slate-300"
                                />
                                <span>Also create Content Studio draft</span>
                              </label>
                            )}
                            <button
                              type="button"
                              disabled={queueingRecId === rec.id}
                              onClick={() => handleQueueRecommendation(rec)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap cursor-pointer"
                            >
                              {queueingRecId === rec.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <ShieldCheck className="w-3.5 h-3.5" />
                              )}
                              <span>Queue for Owner Approval</span>
                            </button>
                          </>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            Owner or manager role required to queue actions
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Benchmark Visualization & Offering Overlap */}
      {workspace.competitors.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Bar Chart */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Local Competitive Benchmark
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Comparing {workspace.restaurant.name} directly against tracked competitors.
                </p>
              </div>
              <div className="inline-flex border border-slate-200 rounded-md overflow-hidden text-xs">
                <button
                  type="button"
                  onClick={() => setChartMetric('rating')}
                  className={`px-3 py-1.5 cursor-pointer ${
                    chartMetric === 'rating'
                      ? 'bg-slate-900 text-white font-medium'
                      : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Star Rating
                </button>
                <button
                  type="button"
                  onClick={() => setChartMetric('reviewCount')}
                  className={`px-3 py-1.5 cursor-pointer ${
                    chartMetric === 'reviewCount'
                      ? 'bg-slate-900 text-white font-medium'
                      : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Review Volume
                </button>
              </div>
            </div>

            {chartSeries.length === 0 ? (
              <div className="h-56 flex items-center justify-center text-xs text-slate-500">
                Record public {chartMetric === 'rating' ? 'ratings' : 'review counts'} on tracked competitors to visualize this benchmark.
              </div>
            ) : (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartSeries}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                    <XAxis
                      type="number"
                      domain={chartMetric === 'rating' ? [0, 5] : [0, 'auto']}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={130}
                      tick={{ fontSize: 11, fill: '#334155' }}
                    />
                    <Tooltip
                      contentStyle={{
                        fontSize: 12,
                        borderRadius: 6,
                        border: '1px solid #e2e8f0',
                      }}
                      formatter={(val: any) =>
                        chartMetric === 'rating' ? [`${val}★`, 'Rating'] : [Number(val).toLocaleString(), 'Reviews']
                      }
                    />
                    <Bar
                      dataKey={chartMetric}
                      radius={[0, 4, 4, 0]}
                      barSize={18}
                    >
                      {chartSeries.map((entry, idx) => (
                        <Cell
                          key={idx}
                          fill={entry.isUserRestaurant ? '#0f172a' : '#94a3b8'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Offering Overlap Table */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <UtensilsCrossed className="w-4 h-4 text-slate-700" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Popular Offering Overlap
                </h2>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Competitor popular dishes cross-checked against your menu.
              </p>
            </div>
            <div className="flex-1 overflow-y-auto max-h-64">
              {!benchmark || benchmark.offeringComparison.length === 0 ? (
                <div className="p-6 text-xs text-slate-500">
                  Edit any competitor to record their popular offerings or signature specials. We will automatically compare them against your {workspace.menuItems.length} menu item(s).
                </div>
              ) : (
                <ResponsiveTableContainer>
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="py-2 px-4">Offering</th>
                      <th className="py-2 px-3 text-right">Rivals</th>
                      <th className="py-2 px-4">Your Menu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {benchmark.offeringComparison.slice(0, 12).map((row) => (
                      <tr key={row.offering} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-medium text-slate-900">
                          <div>{row.offering}</div>
                          <div className="text-[11px] text-slate-400">
                            {row.competitors.join(', ')}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {row.competitorCount}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap font-medium">
                          {row.userMenuMatch === 'exact_or_strong' && (
                            <span className="text-emerald-700">On menu</span>
                          )}
                          {row.userMenuMatch === 'partial' && (
                            <span className="text-amber-700">Partial match</span>
                          )}
                          {row.userMenuMatch === 'not_on_menu' && (
                            <span className="text-red-700">Not on menu</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </ResponsiveTableContainer>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tracked Competitors Directory */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Tracked Competitors ({workspace.competitors.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select specific competitors to scope your next AI report, or edit any row to enrich review themes, offerings, and social presence.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search competitors, dishes..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md w-48 sm:w-56"
              />
            </div>
            <select
              aria-label="Filter competitors"
              value={signalFilter}
              onChange={(e) => setSignalFilter(e.target.value as any)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-700"
            >
              <option value="all">All competitors</option>
              <option value="has_social">With social presence</option>
              <option value="needs_enrichment">Needs enrichment</option>
            </select>
          </div>
        </div>

        <ResponsiveTableContainer>
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 pl-5 pr-2 w-8">
                  <span className="sr-only">Select</span>
                </th>
                <th className="py-2.5 px-3">Competitor</th>
                <th className="py-2.5 px-3 text-right">Rating</th>
                <th className="py-2.5 px-3 text-right">Reviews</th>
                <th className="py-2.5 px-3">Social Presence</th>
                <th className="py-2.5 px-3">Popular Offerings &amp; Review Signals</th>
                <th className="py-2.5 px-3 text-right">Coverage</th>
                <th className="py-2.5 pl-3 pr-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loadingOverview && workspace.competitors.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    Loading competitor benchmarks...
                  </td>
                </tr>
              ) : filteredCompetitors.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    {workspace.competitors.length === 0
                      ? 'No competitors recorded yet. Click "Add Competitor" to log a nearby restaurant with its profile, review notes, offerings, and social presence.'
                      : 'No competitors match the current search or filter.'}
                  </td>
                </tr>
              ) : (
                filteredCompetitors.map((comp) => {
                  const b = benchmarkById.get(comp.id);
                  const vf = comp.verifiedFields || {};
                  const isSelected = selectedCompetitorIds.includes(comp.id);
                  const coveragePct = b?.signalCoverage.scorePct ?? 25;
                  return (
                    <tr key={comp.id} className="hover:bg-slate-50/70 align-top">
                      <td className="py-3 pl-5 pr-2">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleCompetitorSelection(comp.id)}
                          aria-label={`Select ${comp.name}`}
                          className="rounded border-slate-300 mt-0.5 cursor-pointer"
                        />
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900">{comp.name}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {comp.category} · {comp.location}
                          {vf.priceTier ? ` · ${vf.priceTier}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {b?.ratingNumeric !== null && b?.ratingNumeric !== undefined
                          ? `${b.ratingNumeric.toFixed(1)}★`
                          : '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatNumber(comp.reviewCount)}
                      </td>
                      <td className="py-3 px-3 text-slate-600">
                        {vf.instagramHandle || vf.facebookPage || vf.postingFrequency ? (
                          <div className="space-y-0.5">
                            {vf.instagramHandle && (
                              <div className="text-slate-800 font-mono text-[11px]">
                                IG {vf.instagramHandle}
                                {vf.instagramFollowers
                                  ? ` · ${vf.instagramFollowers.toLocaleString()}`
                                  : ''}
                              </div>
                            )}
                            {vf.facebookPage && (
                              <div className="text-[11px] text-slate-600">
                                FB {vf.facebookPage}
                                {vf.facebookFollowers
                                  ? ` · ${vf.facebookFollowers.toLocaleString()}`
                                  : ''}
                              </div>
                            )}
                            {vf.postingFrequency && (
                              <div className="text-[11px] text-slate-500">
                                Cadence: {vf.postingFrequency}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">Not recorded</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-600 max-w-sm">
                        {vf.popularOfferings && vf.popularOfferings.length > 0 && (
                          <div className="text-[11px] text-slate-800">
                            <span className="font-medium">Offerings:</span>{' '}
                            {vf.popularOfferings.slice(0, 4).join(', ')}
                          </div>
                        )}
                        {comp.sentimentSummary &&
                          !/awaiting public sentiment sync/i.test(comp.sentimentSummary) && (
                            <div className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">
                              {comp.sentimentSummary}
                            </div>
                          )}
                        {vf.commonComplaints && vf.commonComplaints.length > 0 && (
                          <div className="text-[11px] text-amber-800 mt-0.5">
                            Complaints: {vf.commonComplaints.slice(0, 3).join(', ')}
                          </div>
                        )}
                        {!vf.popularOfferings?.length &&
                          (!comp.sentimentSummary ||
                            /awaiting public sentiment sync/i.test(comp.sentimentSummary)) && (
                            <span className="text-[11px] text-slate-400">
                              Click Edit to record offerings &amp; review notes
                            </span>
                          )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <span
                          className={
                            coveragePct >= 75
                              ? 'text-emerald-700 font-medium'
                              : coveragePct >= 50
                                ? 'text-amber-700 font-medium'
                                : 'text-slate-500'
                          }
                        >
                          {coveragePct}%
                        </span>
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditModal(comp)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          {canManage && (
                            <button
                              type="button"
                              disabled={deletingId === comp.id}
                              onClick={() => handleDeleteCompetitor(comp)}
                              className="inline-flex items-center text-slate-400 hover:text-red-600 cursor-pointer"
                              aria-label={`Delete ${comp.name}`}
                            >
                              {deletingId === comp.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </ResponsiveTableContainer>
      </section>

      {/* Add / Edit Competitor Enrichment Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {form.id ? `Edit Competitor — ${form.name}` : 'Add Tracked Competitor'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Record verified profile details, customer review themes, popular offerings, and social presence for AI analysis.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCompetitor} className="overflow-y-auto p-5 space-y-6">
              {/* Section 1: Business Profile */}
              <div className="space-y-3">
                <div className="text-xs font-semibold text-slate-900 uppercase tracking-wide">
                  1. Business Profile &amp; Listing
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Competitor Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="e.g. Saravana Heritage Kitchen"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Location / Neighborhood *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.location}
                      onChange={(e) => setForm({ ...form, location: e.target.value })}
                      placeholder="e.g. Anna Nagar Main Rd"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Cuisine Category *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.category}
                      onChange={(e) => setForm({ ...form, category: e.target.value })}
                      placeholder="e.g. South Indian / Filter Coffee"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Public Star Rating
                    </label>
                    <input
                      type="text"
                      value={form.rating}
                      onChange={(e) => setForm({ ...form, rating: e.target.value })}
                      placeholder="e.g. 4.4"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Public Review Count
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={form.reviewCount}
                      onChange={(e) => setForm({ ...form, reviewCount: e.target.value })}
                      placeholder="e.g. 420"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Price Tier
                    </label>
                    <select
                      value={form.priceTier}
                      onChange={(e) => setForm({ ...form, priceTier: e.target.value })}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
                    >
                      <option value="$">$ (Budget)</option>
                      <option value="$$">$$ (Moderate)</option>
                      <option value="$$$">$$$ (Upscale)</option>
                      <option value="$$$$">$$$$ (Fine Dining)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Website URL
                    </label>
                    <input
                      type="url"
                      value={form.website}
                      onChange={(e) => setForm({ ...form, website: e.target.value })}
                      placeholder="https://..."
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Google Maps / Profile URL
                    </label>
                    <input
                      type="url"
                      value={form.googleMapsUrl}
                      onChange={(e) => setForm({ ...form, googleMapsUrl: e.target.value })}
                      placeholder="https://maps.google.com/..."
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Opening Hours / Service Model
                    </label>
                    <input
                      type="text"
                      value={form.openingHoursSummary}
                      onChange={(e) => setForm({ ...form, openingHoursSummary: e.target.value })}
                      placeholder="e.g. 7 AM–11 PM, late-night takeaway"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-5 text-xs text-slate-700 pt-1">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.dineInEnabled}
                      onChange={(e) => setForm({ ...form, dineInEnabled: e.target.checked })}
                      className="rounded border-slate-300"
                    />
                    <span>Dine-in available</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.deliveryEnabled}
                      onChange={(e) => setForm({ ...form, deliveryEnabled: e.target.checked })}
                      className="rounded border-slate-300"
                    />
                    <span>Delivery / aggregator listed</span>
                  </label>
                </div>
              </div>

              {/* Section 2: Reviews & Customer Sentiment */}
              <div className="border-t border-slate-200 pt-5 space-y-3">
                <div className="text-xs font-semibold text-slate-900 uppercase tracking-wide">
                  2. Customer Reviews &amp; Sentiment
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Overall Public Review Summary
                    </label>
                    <textarea
                      rows={2}
                      value={form.sentimentSummary}
                      onChange={(e) => setForm({ ...form, sentimentSummary: e.target.value })}
                      placeholder="e.g. Customers praise crisp dosas and quick morning breakfast service, but frequently complain about weekend parking and slow evening table turnover."
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Top Praised Themes (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={form.topPraisedThemes}
                      onChange={(e) => setForm({ ...form, topPraisedThemes: e.target.value })}
                      placeholder="e.g. Fast breakfast service, strong filter coffee, clean seating"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Common Customer Complaints (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={form.commonComplaints}
                      onChange={(e) => setForm({ ...form, commonComplaints: e.target.value })}
                      placeholder="e.g. Long weekend wait times, limited parking, inconsistent delivery packaging"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Owner Review Response Behavior
                    </label>
                    <input
                      type="text"
                      value={form.ownerResponseBehavior}
                      onChange={(e) => setForm({ ...form, ownerResponseBehavior: e.target.value })}
                      placeholder="e.g. Rarely replies to negative reviews"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Profile / SEO Completeness Notes
                    </label>
                    <input
                      type="text"
                      value={form.profileCompletenessNotes}
                      onChange={(e) =>
                        setForm({ ...form, profileCompletenessNotes: e.target.value })
                      }
                      placeholder="e.g. Posts weekly GBP offers, 200+ menu photos"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                </div>
              </div>

              {/* Section 3: Popular Offerings */}
              <div className="border-t border-slate-200 pt-5 space-y-3">
                <div className="text-xs font-semibold text-slate-900 uppercase tracking-wide">
                  3. Popular Offerings &amp; Signature Dishes
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Popular Menu Offerings (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={form.popularOfferings}
                      onChange={(e) => setForm({ ...form, popularOfferings: e.target.value })}
                      placeholder="e.g. Ghee Podi Dosa, Mini Tiffin Combo, Rose Milk, Millet Pongal"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Signature Combos / Seasonal Specials (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={form.signatureSpecials}
                      onChange={(e) => setForm({ ...form, signatureSpecials: e.target.value })}
                      placeholder="e.g. Sunday Banana Leaf Feast, Family Takeaway Box"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                </div>
              </div>

              {/* Section 4: Social Presence */}
              <div className="border-t border-slate-200 pt-5 space-y-3">
                <div className="text-xs font-semibold text-slate-900 uppercase tracking-wide">
                  4. Social Presence &amp; Content Strategy
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Instagram Handle
                    </label>
                    <input
                      type="text"
                      value={form.instagramHandle}
                      onChange={(e) => setForm({ ...form, instagramHandle: e.target.value })}
                      placeholder="@competitorhandle"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Instagram Followers
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={form.instagramFollowers}
                      onChange={(e) => setForm({ ...form, instagramFollowers: e.target.value })}
                      placeholder="e.g. 8500"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Posting Frequency
                    </label>
                    <input
                      type="text"
                      value={form.postingFrequency}
                      onChange={(e) => setForm({ ...form, postingFrequency: e.target.value })}
                      placeholder="e.g. 4 Reels/week + daily Stories"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Facebook Page
                    </label>
                    <input
                      type="text"
                      value={form.facebookPage}
                      onChange={(e) => setForm({ ...form, facebookPage: e.target.value })}
                      placeholder="Page name or handle"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Facebook Followers
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={form.facebookFollowers}
                      onChange={(e) => setForm({ ...form, facebookFollowers: e.target.value })}
                      placeholder="e.g. 4200"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Top Content Formats (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={form.topContentFormats}
                      onChange={(e) => setForm({ ...form, topContentFormats: e.target.value })}
                      placeholder="e.g. Kitchen Reels, Food Blogger Collabs, Festival Offers"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Social Engagement Observations
                    </label>
                    <input
                      type="text"
                      value={form.socialEngagementNotes}
                      onChange={(e) => setForm({ ...form, socialEngagementNotes: e.target.value })}
                      placeholder="e.g. High comment engagement on Tamil/English behind-the-scenes Reels; weak weekday story updates"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCompetitor}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-md cursor-pointer"
                >
                  {savingCompetitor && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{form.id ? 'Save Changes' : 'Save Competitor'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
