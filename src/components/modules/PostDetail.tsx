import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Instagram,
  Minus,
  RefreshCw,
  Share2,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  SocialPlatformId,
  SocialPostDetailResponse,
  SocialPostKpiCard,
  SocialPostReplySuggestionsResponse,
  SocialPostSummaryItem,
} from '../../lib/api';
import { D3KpiSparkline } from '../ui/D3KpiSparkline';

const PLATFORM_LABELS: Record<SocialPlatformId, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  google_business: 'Google Business Profile',
};

const LANGUAGE_LABELS: Record<string, string> = {
  en: 'English',
  ta: 'Tamil (தமிழ்)',
  tanglish: 'Tanglish',
  mixed: 'Tamil + English',
};

const PRIMARY_KPI_KEYS = ['likes', 'comments', 'shares', 'impressions'] as const;
const SECONDARY_KPI_KEYS = [
  'reach',
  'engagement',
  'engagementRate',
  'saves',
  'profileVisits',
  'linkClicks',
] as const;

function formatNumber(val: number | null | undefined, suffix = ''): string {
  if (val === null || val === undefined || Number.isNaN(val)) return 'N/A';
  return `${val.toLocaleString('en-IN')}${suffix}`;
}

function formatKpiValue(val: number | null, unit: 'count' | 'pct'): string {
  if (val === null || val === undefined || Number.isNaN(val)) return 'N/A';
  return unit === 'pct' ? `${val}%` : val.toLocaleString('en-IN');
}

function formatDeltaAbs(deltaAbs: number | null | undefined, unit: 'count' | 'pct'): string | null {
  if (deltaAbs === null || deltaAbs === undefined || Number.isNaN(deltaAbs)) return null;
  const sign = deltaAbs > 0 ? '+' : '';
  if (unit === 'pct') return `${sign}${deltaAbs}pp`;
  return `${sign}${deltaAbs.toLocaleString('en-IN')}`;
}

function PlatformIcon({
  platform,
  className = 'w-4 h-4',
}: {
  platform: SocialPlatformId;
  className?: string;
}) {
  if (platform === 'instagram') return <Instagram className={`${className} text-pink-600`} />;
  if (platform === 'facebook') return <Share2 className={`${className} text-blue-700`} />;
  return <Globe className={`${className} text-emerald-700`} />;
}

function deriveComparisonDisplay(kpi: SocialPostKpiCard): {
  direction: 'up' | 'down' | 'flat' | 'none';
  label: string;
  absText: string | null;
} {
  if (!kpi.supported) {
    return {
      direction: 'none',
      label: 'Not supported by platform API',
      absText: null,
    };
  }
  if (kpi.deltaPct === null || kpi.deltaPct === undefined) {
    return {
      direction: 'none',
      label: 'No previous period snapshot',
      absText: null,
    };
  }
  const direction =
    kpi.comparisonDirection && kpi.comparisonDirection !== 'none'
      ? kpi.comparisonDirection
      : kpi.deltaPct > 0
        ? 'up'
        : kpi.deltaPct < 0
          ? 'down'
          : 'flat';
  const sign = kpi.deltaPct > 0 ? '+' : '';
  const label = kpi.comparisonLabel || `${sign}${kpi.deltaPct}% vs previous period`;
  const computedAbs =
    kpi.deltaAbs !== undefined && kpi.deltaAbs !== null
      ? kpi.deltaAbs
      : kpi.value !== null && kpi.previousValue !== null
        ? Math.round((kpi.value - kpi.previousValue) * 100) / 100
        : null;
  return {
    direction,
    label,
    absText: formatDeltaAbs(computedAbs, kpi.unit),
  };
}

export interface PostDetailProps {
  posts: SocialPostSummaryItem[];
  selectedPostId: number | null;
  postDetail: SocialPostDetailResponse | null;
  loadingDetail: boolean;
  canManage: boolean;
  refreshingPostMetrics: boolean;
  trendChartMode: 'engagement' | 'reach' | 'mix';
  suggestingReply: boolean;
  suggestingCommentId: number | null;
  replySuggestions: SocialPostReplySuggestionsResponse | null;
  replySuggestionError: string | null;
  onBackToPosts: () => void;
  onSelectPost: (postId: number) => void;
  onRefreshPostMetrics: (postId: number) => void;
  onTrendChartModeChange: (mode: 'engagement' | 'reach' | 'mix') => void;
  onOpenReplyAssistant: (commentId?: number) => void;
  onSuggestReply: (postId: number, commentId?: number | null) => void;
  onClearReplySuggestions: () => void;
}

export function PostDetail({
  posts,
  selectedPostId,
  postDetail,
  loadingDetail,
  canManage,
  refreshingPostMetrics,
  trendChartMode,
  suggestingReply,
  suggestingCommentId,
  replySuggestions,
  replySuggestionError,
  onBackToPosts,
  onSelectPost,
  onRefreshPostMetrics,
  onTrendChartModeChange,
  onOpenReplyAssistant,
  onSuggestReply,
  onClearReplySuggestions,
}: PostDetailProps) {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const handleCopySuggestion = async (text: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => {
        setCopiedIdx((prev) => (prev === idx ? null : prev));
      }, 1800);
    } catch {
      // Clipboard blocked in iframe; fallback silent no-op
    }
  };
  const renderUnifiedKpiCard = (
    kpi: SocialPostKpiCard,
    detail: SocialPostDetailResponse,
    primary = false
  ) => {
    const sevenDayCutoffMs = Date.now() - 7 * 86400000;
    const sparkData =
      kpi.sparkline7d ??
      detail.trendSeries
        .filter((pt) => {
          const ts = Date.parse(pt.snapshotAt);
          return Number.isFinite(ts) && ts >= sevenDayCutoffMs;
        })
        .map((pt) => {
          const fallbackMap: Record<string, number | null | undefined> = {
            likes: pt.likes,
            comments: pt.comments,
            shares: pt.shares,
            reach: pt.reach,
            impressions: pt.impressions,
            saves: pt.saves,
            engagement: pt.engagement,
            engagementRate: pt.engagementRate,
            profileVisits: pt.profileVisits,
            linkClicks: pt.linkClicks,
          };
          return {
            snapshotAt: pt.snapshotAt,
            labelIst: pt.labelIst,
            value: fallbackMap[kpi.key] ?? null,
          };
        });

    const comparison = deriveComparisonDisplay(kpi);
    const comparisonColorClass =
      comparison.direction === 'up'
        ? 'text-emerald-700'
        : comparison.direction === 'down'
          ? 'text-red-600'
          : 'text-slate-500';

    const displayTitle =
      primary && (kpi.key === 'likes' || kpi.key === 'comments' || kpi.key === 'shares' || kpi.key === 'impressions')
        ? `Total ${kpi.label}`
        : kpi.label;

    return (
      <article
        key={kpi.key}
        className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-2.5"
      >
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <h4 className="text-xs font-medium text-slate-600 truncate">{displayTitle}</h4>
            {comparison.absText && (
              <span
                className={`text-[11px] font-mono tabular-nums font-medium shrink-0 ${comparisonColorClass}`}
                title="Absolute change vs previous snapshot"
              >
                {comparison.absText}
              </span>
            )}
          </div>

          {!kpi.supported ? (
            <p className="text-sm font-mono text-slate-400 pt-0.5">Not Supported</p>
          ) : kpi.value === null ? (
            <p className={`${primary ? 'text-2xl' : 'text-xl'} font-mono tabular-nums text-slate-400`}>
              N/A
            </p>
          ) : (
            <p
              className={`${
                primary ? 'text-2xl' : 'text-xl'
              } font-semibold font-mono tabular-nums text-slate-900 tracking-tight`}
            >
              {formatKpiValue(kpi.value, kpi.unit)}
            </p>
          )}

          {/* Dynamic comparison indicator derived from social_post_metrics */}
          <div className={`flex items-center gap-1 text-[11px] font-mono tabular-nums ${comparisonColorClass}`}>
            {comparison.direction === 'up' ? (
              <TrendingUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : comparison.direction === 'down' ? (
              <TrendingDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Minus className="w-3 h-3 shrink-0 text-slate-400" aria-hidden="true" />
            )}
            <span className={comparison.direction !== 'none' ? 'font-semibold truncate' : 'truncate'}>
              {comparison.label}
            </span>
          </div>
        </div>

        <D3KpiSparkline
          data={sparkData}
          metricLabel={kpi.label}
          unit={kpi.unit}
          deltaPct={kpi.deltaPct}
          supported={kpi.supported}
          height={primary ? 48 : 38}
          windowDays={kpi.windowDays ?? 7}
        />

        <div className="flex items-center justify-between gap-2 text-[11px] pt-2 border-t border-slate-100">
          <span className="text-slate-500 font-mono tabular-nums whitespace-nowrap">
            Prev:{' '}
            {kpi.previousValue !== null && kpi.previousValue !== undefined
              ? formatKpiValue(kpi.previousValue, kpi.unit)
              : '—'}
          </span>
          <span className="text-slate-400 truncate" title={kpi.description}>
            {kpi.description}
          </span>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToPosts}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to All Posts</span>
        </button>
        <div className="flex flex-wrap items-center gap-2">
          {posts.length > 0 && (
            <select
              value={selectedPostId || ''}
              onChange={(e) => {
                const nextId = Number(e.target.value);
                if (nextId) onSelectPost(nextId);
              }}
              aria-label="Select synchronized social post"
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white max-w-sm"
            >
              <option value="">Select a synchronized post...</option>
              {posts.map((p) => (
                <option key={p.id} value={p.id}>
                  [{PLATFORM_LABELS[p.platform]}] {p.postType} — {(p.caption || p.externalPostId).slice(0, 60)}
                </option>
              ))}
            </select>
          )}
          {selectedPostId !== null && postDetail && (
            <button
              type="button"
              disabled={suggestingReply}
              onClick={() => onSuggestReply(selectedPostId, null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              <Sparkles className={`w-3.5 h-3.5 ${suggestingReply && suggestingCommentId === null ? 'animate-pulse' : ''}`} />
              <span>
                {suggestingReply && suggestingCommentId === null
                  ? 'Drafting Replies...'
                  : 'Suggest Reply'}
              </span>
            </button>
          )}
          {canManage && selectedPostId !== null && (
            <button
              type="button"
              disabled={refreshingPostMetrics}
              onClick={() => onRefreshPostMetrics(selectedPostId)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingPostMetrics ? 'animate-spin' : ''}`} />
              <span>{refreshingPostMetrics ? 'Refreshing Graph API...' : 'Refresh Post Metrics'}</span>
            </button>
          )}
        </div>
      </div>

      {!selectedPostId ? (
        <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-xs text-slate-500">
          Select a post from the All Posts table or dropdown above to inspect unified KPI cards, previous-period comparisons, 30-day sparkline trends, organic vs paid breakdown, and comments.
        </div>
      ) : loadingDetail || !postDetail ? (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-6 animate-pulse space-y-3">
            <div className="h-4 w-56 bg-slate-200 rounded" />
            <div className="h-3 w-full max-w-xl bg-slate-100 rounded" />
            <div className="h-3 w-80 bg-slate-100 rounded" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {PRIMARY_KPI_KEYS.map((k) => (
              <div key={k} className="bg-white border border-slate-200 rounded-lg p-4 animate-pulse space-y-3">
                <div className="h-3 w-24 bg-slate-200 rounded" />
                <div className="h-7 w-20 bg-slate-200 rounded" />
                <div className="h-3 w-36 bg-slate-100 rounded" />
                <div className="h-12 w-full bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <>
          {/* Post Detail Header */}
          <div className="bg-white border border-slate-200 rounded-lg p-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                  <PlatformIcon platform={postDetail.post.platform} />
                  <span>{PLATFORM_LABELS[postDetail.post.platform]}</span>
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-slate-700">{postDetail.post.accountName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-600">{postDetail.post.postType}</span>
                {postDetail.post.contentType && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-slate-800" title="AI-classified content category">
                      {postDetail.post.contentType}
                    </span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="text-emerald-700 font-medium capitalize">
                  {postDetail.post.publishingStatus}
                </span>
              </div>

              {postDetail.platformApiSource && (
                <p className="text-[11px] font-mono text-slate-500">
                  Source: {postDetail.platformApiSource}
                </p>
              )}

              <p className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                {postDetail.post.caption || '(No caption text)'}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100 text-[11px] text-slate-600">
                <div>
                  <span className="block text-slate-400">Published (IST)</span>
                  <span className="font-mono text-slate-800">
                    {postDetail.post.publishedAtIst || postDetail.post.publishedAt}
                  </span>
                </div>
                <div>
                  <span className="block text-slate-400">Last Analytics Sync (IST)</span>
                  <span className="font-mono text-slate-800">
                    {postDetail.post.lastSyncedAtIst || postDetail.post.lastSyncedAt}
                  </span>
                </div>
                <div>
                  <span className="block text-slate-400">External Post ID</span>
                  <span className="font-mono text-slate-800 break-all">
                    {postDetail.post.externalPostId}
                  </span>
                </div>
              </div>

              {postDetail.post.permalinkUrl && (
                <a
                  href={postDetail.post.permalinkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline pt-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>View Original Post on {PLATFORM_LABELS[postDetail.post.platform]}</span>
                </a>
              )}
            </div>

            <div className="flex items-center justify-center bg-slate-50 rounded-md overflow-hidden min-h-44">
              {postDetail.post.thumbnailUrl || postDetail.post.mediaUrl ? (
                <img
                  src={postDetail.post.thumbnailUrl || postDetail.post.mediaUrl || ''}
                  alt={postDetail.post.postType}
                  referrerPolicy="no-referrer"
                  className="max-h-56 w-full object-cover"
                />
              ) : (
                <div className="text-center p-6 text-xs text-slate-400 space-y-2">
                  <PlatformIcon platform={postDetail.post.platform} className="w-8 h-8 mx-auto" />
                  <p>No media preview returned by platform API</p>
                </div>
              )}
            </div>
          </div>

          {/* Gemini AI Analyst — On-Brand Reply Suggestions Panel */}
          {(suggestingReply || replySuggestionError || (replySuggestions && replySuggestions.postId === postDetail.post.id)) && (() => {
            const targetCommentId = suggestingReply
              ? suggestingCommentId
              : replySuggestions?.commentId ?? null;
            const targetCommentObj =
              targetCommentId !== null
                ? postDetail.comments.find((c) => c.id === targetCommentId) || null
                : null;

            return (
              <section
                aria-label="Gemini AI reply suggestions"
                className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <Sparkles className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                      <h3 className="text-sm font-semibold text-slate-900">
                        Gemini AI Analyst — Suggested Replies
                      </h3>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="text-slate-600">
                        {targetCommentObj
                          ? `Replying to ${targetCommentObj.authorName}`
                          : 'Post-level engagement response'}
                      </span>
                      {replySuggestions && !suggestingReply && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {LANGUAGE_LABELS[replySuggestions.detectedLanguage] || replySuggestions.detectedLanguage}
                          </span>
                        </>
                      )}
                    </div>
                    {replySuggestions && !suggestingReply && (
                      <p className="text-[11px] text-slate-500">
                        Goal: {replySuggestions.engagementGoal}
                      </p>
                    )}
                    {targetCommentObj && (
                      <p className="text-xs text-slate-600 italic">
                        &ldquo;{targetCommentObj.message}&rdquo;
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {!suggestingReply && (
                      <button
                        type="button"
                        onClick={() => onSuggestReply(postDetail.post.id, targetCommentId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Regenerate</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onClearReplySuggestions}
                      aria-label="Close suggested replies"
                      className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {suggestingReply ? (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 animate-pulse">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="border border-slate-200 rounded-md p-3.5 space-y-2.5">
                        <div className="h-3 w-28 bg-slate-200 rounded" />
                        <div className="h-14 w-full bg-slate-100 rounded" />
                        <div className="h-3 w-36 bg-slate-100 rounded" />
                      </div>
                    ))}
                  </div>
                ) : replySuggestionError ? (
                  <div className="bg-red-50 border border-red-200 rounded-md p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-red-900">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{replySuggestionError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSuggestReply(postDetail.post.id, targetCommentId)}
                      className="px-2.5 py-1 text-[11px] font-medium text-red-900 bg-white border border-red-300 hover:bg-red-50 rounded cursor-pointer whitespace-nowrap"
                    >
                      Retry
                    </button>
                  </div>
                ) : replySuggestions ? (
                  <div className="space-y-3">
                    {replySuggestions.escalationWarning && (
                      <div className="bg-amber-50 border border-amber-200 rounded-md p-3 flex items-start gap-2 text-xs text-amber-950">
                        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>
                          <strong>Owner Attention Recommended:</strong> {replySuggestions.escalationWarning}
                        </span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {replySuggestions.suggestions.map((s, idx) => (
                        <div
                          key={`${s.label}-${idx}`}
                          className="border border-slate-200 rounded-md p-4 flex flex-col justify-between gap-3 bg-slate-50/40"
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-semibold text-slate-900">{s.label}</span>
                              <span className="font-mono text-slate-500">{s.tone}</span>
                            </div>
                            <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                              {s.replyText}
                            </p>
                            {s.whyItWorks && (
                              <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                                {s.whyItWorks}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                            <button
                              type="button"
                              onClick={() => void handleCopySuggestion(s.replyText, idx)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded cursor-pointer whitespace-nowrap"
                            >
                              {copiedIdx === idx ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-700" />
                                  <span className="text-emerald-700">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copy Reply</span>
                                </>
                              )}
                            </button>
                            {replySuggestions.commentId !== null && (
                              <button
                                type="button"
                                onClick={() => onOpenReplyAssistant(replySuggestions.commentId ?? undefined)}
                                className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
                              >
                                Approve &amp; Publish
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    <p className="text-[11px] text-slate-400 font-mono">
                      Draft suggestions only — never published automatically. Model: {replySuggestions.execution.model}
                    </p>
                  </div>
                ) : null}
              </section>
            );
          })()}

          {/* Missing Permissions Transparency Notice */}
          {postDetail.missingPermissions.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3.5 text-xs text-amber-900">
              <strong>Platform Permission Note:</strong> Some insights could not be retrieved due to token scopes ({postDetail.missingPermissions.join('; ')}). Unavailable metrics are shown honestly as N/A or Not Supported.
            </div>
          )}

          {/* 30-Day Engagement Rate Anomaly Alert */}
          {postDetail.engagementAlert && (() => {
            const alert = postDetail.engagementAlert;
            const isHigh = alert.alertType === 'high';
            return (
              <div
                role="status"
                className={`border rounded-lg p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs ${
                  isHigh
                    ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                    : 'bg-red-50/70 border-red-200 text-red-950'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {isHigh ? (
                      <TrendingUp className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                    ) : (
                      <TrendingDown className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
                    )}
                    <span className="font-semibold">
                      {isHigh
                        ? alert.severity === 'critical'
                          ? 'High Engagement Outperformer'
                          : 'Above-Average Engagement Alert'
                        : alert.severity === 'critical'
                          ? 'Significant Engagement Drop Alert'
                          : 'Below-Average Engagement Alert'}
                    </span>
                    <span aria-hidden="true" className="text-slate-400">·</span>
                    <span className="font-mono tabular-nums font-semibold">
                      {alert.engagementRate}% vs {alert.baselineAvgEngagementRate}% 30d avg (
                      {alert.deltaPctVsAvg !== null
                        ? `${alert.deltaPctVsAvg > 0 ? '+' : ''}${alert.deltaPctVsAvg}%`
                        : `${alert.deltaPp > 0 ? '+' : ''}${alert.deltaPp}pp`}
                      )
                    </span>
                  </div>
                  <p className={isHigh ? 'text-emerald-900/90' : 'text-red-900/90'}>
                    {alert.recommendedAction}
                  </p>
                </div>
                {alert.zScore !== null && (
                  <div className="text-[11px] font-mono tabular-nums shrink-0 text-right">
                    <span className="block opacity-70">Deviation Score</span>
                    <span className="font-semibold">
                      {alert.zScore > 0 ? '+' : ''}
                      {alert.zScore}σ
                    </span>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Unified KPI Grid: Total Likes, Comments, Shares, Impressions + Extended Metrics */}
          {(() => {
            const byKey = new Map(postDetail.kpiCards.map((k) => [k.key, k]));
            const primaryCards = PRIMARY_KPI_KEYS.map((k) => byKey.get(k)).filter(
              (card): card is SocialPostKpiCard => Boolean(card)
            );
            const secondaryCards = SECONDARY_KPI_KEYS.map((k) => byKey.get(k)).filter(
              (card): card is SocialPostKpiCard => Boolean(card)
            );
            const meta = postDetail.comparisonMeta;

            return (
              <section aria-label="Post performance KPIs" className="space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Core Post Performance KPIs
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Total Likes, Comments, Shares, and Impressions with dynamic period-over-period comparisons from synchronized snapshots
                    </p>
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500">
                    {meta?.hasPreviousPeriod ? (
                      <span>
                        Latest {meta.latestSnapshotIst || '—'} · Prior {meta.previousSnapshotIst || '—'}
                      </span>
                    ) : (
                      <span>
                        {meta?.totalSnapshots ?? postDetail.trendSeries.length} snapshot
                        {(meta?.totalSnapshots ?? postDetail.trendSeries.length) === 1 ? '' : 's'} recorded · Refresh to compare periods
                      </span>
                    )}
                  </div>
                </div>

                {/* Primary 4-Column Unified KPI Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {primaryCards.map((kpi) => renderUnifiedKpiCard(kpi, postDetail, true))}
                </div>

                {/* Secondary 6-Column Unified Reach & Conversion Grid */}
                {secondaryCards.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                    {secondaryCards.map((kpi) => renderUnifiedKpiCard(kpi, postDetail, false))}
                  </div>
                )}
              </section>
            );
          })()}

          {/* Engagement & Performance Trends + Organic vs Paid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Engagement &amp; Performance Trends
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {postDetail.trendSeries.length} synced snapshot{postDetail.trendSeries.length === 1 ? '' : 's'} · Timestamps in IST
                  </p>
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
                  {(
                    [
                      { id: 'engagement', label: 'Likes / Comm. / Shares' },
                      { id: 'reach', label: 'Reach & Impressions' },
                      { id: 'mix', label: 'Interaction Mix' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => onTrendChartModeChange(mode.id)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        trendChartMode === mode.id
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              {trendChartMode === 'mix' ? (
                (() => {
                  const mixRows = (postDetail.engagementBreakdown || []).filter((item) => item.supported);
                  const hasAnyValue = mixRows.some((r) => typeof r.value === 'number' && r.value > 0);
                  return mixRows.length === 0 || !hasAnyValue ? (
                    <p className="text-xs text-slate-500 py-10 text-center">
                      No supported interaction counts recorded for this post yet. Click &ldquo;Refresh Post Metrics&rdquo; to query the live Graph API.
                    </p>
                  ) : (
                    <div className="space-y-4">
                      <div className="h-56 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={mixRows.map((r) => ({ name: r.label, count: r.value ?? 0 }))}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                            <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                            <YAxis tick={{ fontSize: 11, fill: '#475569' }} allowDecimals={false} />
                            <Tooltip />
                            <Bar dataKey="count" name="Count" fill="#0F172A" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-slate-100 text-xs">
                        {(postDetail.engagementBreakdown || []).map((row) => (
                          <div key={row.key} className="space-y-0.5">
                            <p className="text-[11px] text-slate-500">{row.label}</p>
                            <p className="font-mono tabular-nums font-semibold text-slate-900">
                              {!row.supported ? 'Not Supported' : formatNumber(row.value)}
                            </p>
                            {row.sharePct !== null && (
                              <p className="text-[10px] font-mono tabular-nums text-slate-500">
                                {row.sharePct}% share
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()
              ) : postDetail.trendSeries.length === 0 ? (
                <p className="text-xs text-slate-500 py-10 text-center">
                  No historical snapshots recorded yet. Click &ldquo;Refresh Post Metrics&rdquo; to capture live Graph API metrics.
                </p>
              ) : (
                <div className="space-y-3">
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      {trendChartMode === 'engagement' ? (
                        <LineChart data={postDetail.trendSeries}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                          <XAxis dataKey="labelIst" tick={{ fontSize: 10, fill: '#475569' }} />
                          <YAxis tick={{ fontSize: 11, fill: '#475569' }} allowDecimals={false} />
                          <Tooltip />
                          <Legend />
                          <Line type="monotone" dataKey="likes" name="Likes / Reactions" stroke="#2563EB" strokeWidth={2} dot={{ r: 3 }} connectNulls />
                          <Line type="monotone" dataKey="comments" name="Comments" stroke="#D97706" strokeWidth={2} dot={{ r: 3 }} connectNulls />
                          <Line type="monotone" dataKey="shares" name="Shares" stroke="#7C3AED" strokeWidth={2} dot={{ r: 3 }} connectNulls />
                          <Line type="monotone" dataKey="engagement" name="Total Engagement" stroke="#047857" strokeWidth={2} dot={{ r: 3 }} connectNulls />
                        </LineChart>
                      ) : (
                        <LineChart data={postDetail.trendSeries}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                          <XAxis dataKey="labelIst" tick={{ fontSize: 10, fill: '#475569' }} />
                          <YAxis tick={{ fontSize: 11, fill: '#475569' }} allowDecimals={false} />
                          <Tooltip />
                          <Legend />
                          <Line type="monotone" dataKey="reach" name="Reach" stroke="#1D4ED8" strokeWidth={2} dot={{ r: 3 }} connectNulls />
                          <Line type="monotone" dataKey="impressions" name="Impressions / Views" stroke="#0EA5E9" strokeWidth={2} dot={{ r: 3 }} connectNulls />
                          <Line type="monotone" dataKey="engagement" name="Total Engagement" stroke="#047857" strokeWidth={2} dot={{ r: 3 }} connectNulls />
                        </LineChart>
                      )}
                    </ResponsiveContainer>
                  </div>
                  {postDetail.trendSeries.length === 1 && (
                    <p className="text-[11px] text-slate-500">
                      1 snapshot recorded so far — click &ldquo;Refresh Post Metrics&rdquo; again after new activity to plot multi-point engagement velocity over time, or switch to &ldquo;Interaction Mix&rdquo; for the current breakdown.
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <h3 className="text-sm font-semibold text-slate-900">Organic vs Paid Breakdown</h3>
              {postDetail.organicVsPaid.available ? (
                <div className="space-y-3 text-xs">
                  <div className="flex justify-between py-2 border-b border-slate-100">
                    <span className="text-slate-600">Organic Reach</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {formatNumber(postDetail.organicVsPaid.organicReach)}
                    </span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-slate-100">
                    <span className="text-slate-600">Paid Reach</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {formatNumber(postDetail.organicVsPaid.paidReach)}
                    </span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-slate-100">
                    <span className="text-slate-600">Organic Impressions</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {formatNumber(postDetail.organicVsPaid.organicImpressions)}
                    </span>
                  </div>
                  <div className="flex justify-between py-2">
                    <span className="text-slate-600">Paid Impressions</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {formatNumber(postDetail.organicVsPaid.paidImpressions)}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Not Supported / Unavailable for this post type or API scope. Paanagam Intelligence never fabricates organic/paid splits.
                </p>
              )}

              {postDetail.post.platform === 'google_business' && postDetail.gbpProfilePerformance && (
                <div className="pt-4 border-t border-slate-200 space-y-2.5">
                  <p className="text-xs font-semibold text-slate-900">
                    GBP Profile-Level Performance (Separate)
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="bg-slate-50 rounded p-2">
                      <span className="block text-slate-500">Calls</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {formatNumber(postDetail.gbpProfilePerformance.calls)}
                      </span>
                    </div>
                    <div className="bg-slate-50 rounded p-2">
                      <span className="block text-slate-500">Website Clicks</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {formatNumber(postDetail.gbpProfilePerformance.websiteClicks)}
                      </span>
                    </div>
                    <div className="bg-slate-50 rounded p-2">
                      <span className="block text-slate-500">Directions</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {formatNumber(postDetail.gbpProfilePerformance.directionRequests)}
                      </span>
                    </div>
                    <div className="bg-slate-50 rounded p-2">
                      <span className="block text-slate-500">Profile Views</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {formatNumber(postDetail.gbpProfilePerformance.totalProfileViews)}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Comments Attached to This Post */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Post Comments ({postDetail.comments.length})
              </h3>
              <button
                type="button"
                onClick={() => onOpenReplyAssistant()}
                className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
              >
                Manage in AI Reply Assistant
              </button>
            </div>
            {postDetail.comments.length === 0 ? (
              <p className="text-xs text-slate-500">No comments synchronized for this post yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {postDetail.comments.map((c) => (
                  <div
                    key={c.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">{c.authorName}</span>
                        <span className="text-[11px] font-mono text-slate-500">{c.commentedAtIst}</span>
                        <span className="text-[11px] text-slate-500">
                          {LANGUAGE_LABELS[c.detectedLanguage] || c.detectedLanguage}
                        </span>
                        {c.sentiment && (
                          <span
                            className={`text-[11px] font-semibold ${
                              c.sentiment.sentiment === 'Positive'
                                ? 'text-emerald-700'
                                : c.sentiment.sentiment === 'Negative'
                                  ? 'text-red-700'
                                  : 'text-slate-600'
                            }`}
                          >
                            {c.sentiment.sentiment}
                          </span>
                        )}
                      </div>
                      <p className="text-slate-700">{c.message}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={suggestingReply}
                        onClick={() => onSuggestReply(postDetail.post.id, c.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 disabled:opacity-60 rounded cursor-pointer whitespace-nowrap"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>
                          {suggestingReply && suggestingCommentId === c.id ? 'Drafting...' : 'Suggest Reply'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenReplyAssistant(c.id)}
                        className="px-2.5 py-1 text-[11px] font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded cursor-pointer whitespace-nowrap"
                      >
                        Draft Reply
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default PostDetail;
