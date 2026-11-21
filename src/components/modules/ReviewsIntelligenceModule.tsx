import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  apiRequest,
  type ReviewAnalysisItem,
  type ReviewItem,
  type ReviewResponseApprovalItem,
  type ReviewResponseItem,
  type ReviewsOverviewMetrics,
  type ReviewSourceItem,
  type ReviewSyncLogItem,
  type WorkspaceData,
} from '../../lib/api';
import {
  AlertTriangle,
  Archive,
  Check,
  Copy,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Star,
  X,
} from 'lucide-react';

type ReviewsTab =
  | 'overview'
  | 'inbox'
  | 'analysis'
  | 'responses'
  | 'trends'
  | 'sources'
  | 'settings';

interface ReviewsIntelPayload {
  reviews: ReviewItem[];
  allReviewsCount: number;
  analyses: ReviewAnalysisItem[];
  responses: ReviewResponseItem[];
  approvals: ReviewResponseApprovalItem[];
  sources: ReviewSourceItem[];
  syncLogs: ReviewSyncLogItem[];
  overview: ReviewsOverviewMetrics;
}

const WORKFLOW_LABELS: Record<string, string> = {
  new: 'New',
  analysed: 'Analysed',
  needs_attention: 'Needs Attention',
  draft_ready: 'Draft Ready',
  awaiting_approval: 'Awaiting Approval',
  approved: 'Approved',
  replied: 'Replied',
  reply_failed: 'Reply Failed',
  archived: 'Archived',
};

export function ReviewsIntelligenceView({
  workspace,
  userRole,
  onRefresh,
  onNavigate,
}: {
  workspace: WorkspaceData;
  userRole: string;
  onRefresh: () => Promise<void>;
  onNavigate?: (moduleId: string) => void;
}) {
  const restaurantId = workspace.restaurant.id;
  const [activeTab, setActiveTab] = useState<ReviewsTab>('overview');
  const [data, setData] = useState<ReviewsIntelPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Filters
  const [range, setRange] = useState<'all' | 'today' | '7d' | '30d' | '90d' | 'custom'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [ratingFilter, setRatingFilter] = useState('all');
  const [sentimentFilter, setSentimentFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Log Manual Review Form
  const [showAddReview, setShowAddReview] = useState(false);
  const [newAuthor, setNewAuthor] = useState('');
  const [newRating, setNewRating] = useState(5);
  const [newSource, setNewSource] = useState('Google Business');
  const [newComment, setNewComment] = useState('');

  // Response Centre Editing State
  const [selectedReviewId, setSelectedReviewId] = useState<number | null>(null);
  const [replyLanguage, setReplyLanguage] = useState<'match_customer' | 'en' | 'ta' | 'bilingual'>('match_customer');
  const [editingDraftText, setEditingDraftText] = useState('');
  const [editingDestination, setEditingDestination] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (range !== 'all') qs.set('range', range);
      if (range === 'custom' && startDate) qs.set('startDate', startDate);
      if (range === 'custom' && endDate) qs.set('endDate', endDate);
      if (sourceFilter !== 'all') qs.set('source', sourceFilter);
      if (ratingFilter !== 'all') qs.set('rating', ratingFilter);
      if (sentimentFilter !== 'all') qs.set('sentiment', sentimentFilter);
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (searchQuery.trim()) qs.set('search', searchQuery.trim());

      const res = await apiRequest<ReviewsIntelPayload>(
        `/api/v1/restaurants/${restaurantId}/reviews-intel?${qs.toString()}`
      );
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Unable to load Reviews Intelligence.');
    } finally {
      setLoading(false);
    }
  }, [restaurantId, range, startDate, endDate, sourceFilter, ratingFilter, sentimentFilter, statusFilter, searchQuery]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const analysesByReviewId = useMemo(() => {
    const map = new Map<number, ReviewAnalysisItem>();
    for (const a of data?.analyses || []) {
      map.set(Number(a.reviewId), a);
    }
    return map;
  }, [data?.analyses]);

  const responsesByReviewId = useMemo(() => {
    const map = new Map<number, ReviewResponseItem>();
    for (const r of data?.responses || []) {
      map.set(Number(r.reviewId), r);
    }
    return map;
  }, [data?.responses]);

  const selectedReview = useMemo(() => {
    const list = data?.reviews || [];
    if (!list.length) return null;
    return list.find((r) => r.id === selectedReviewId) || list[0];
  }, [data?.reviews, selectedReviewId]);

  useEffect(() => {
    if (!selectedReview) return;
    const resp = responsesByReviewId.get(selectedReview.id);
    setEditingDraftText(resp?.draftText || selectedReview.replyDraft || '');
    setEditingDestination(resp?.destinationPlatform || selectedReview.source || 'Google Business');
  }, [selectedReview, responsesByReviewId]);

  const handleLogReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAuthor.trim() || !newComment.trim()) return;
    setBusyKey('log-review');
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/reviews`, {
        method: 'POST',
        body: JSON.stringify({
          authorName: newAuthor.trim(),
          rating: newRating,
          source: newSource,
          comment: newComment.trim(),
        }),
      });
      setNewAuthor('');
      setNewComment('');
      setShowAddReview(false);
      setActionMsg('Original guest review recorded.');
      await Promise.all([loadData(), onRefresh()]);
    } catch (err: any) {
      setError(err?.message || 'Failed to record review.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAnalyseReview = async (reviewId: number) => {
    setBusyKey(`analyse-${reviewId}`);
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/reviews-intel/${reviewId}/analyse`, {
        method: 'POST',
      });
      setActionMsg('AI analysis stored separately from original review.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to analyse review.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAnalyseAll = async () => {
    setBusyKey('analyse-all');
    setError(null);
    try {
      const res = await apiRequest<{ analysedCount: number; remainingCount: number }>(
        `/api/v1/restaurants/${restaurantId}/reviews-intel/analyse-all`,
        { method: 'POST' }
      );
      setActionMsg(`Analysed ${res.analysedCount} review(s). Remaining pending: ${res.remainingCount}.`);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Batch analysis failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleGenerateDraft = async (reviewId: number) => {
    setBusyKey(`draft-${reviewId}`);
    setError(null);
    try {
      const res = await apiRequest<{ response: ReviewResponseItem }>(
        `/api/v1/restaurants/${restaurantId}/reviews-intel/${reviewId}/response-draft`,
        {
          method: 'POST',
          body: JSON.stringify({
            language: replyLanguage,
            destinationPlatform: editingDestination || undefined,
          }),
        }
      );
      setEditingDraftText(res.response.draftText);
      setActionMsg(
        `Generated ${res.response.language.toUpperCase()} response draft (v${res.response.version}). Awaiting explicit owner approval.`
      );
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to generate reply draft.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveEditedDraft = async (reviewId: number) => {
    if (!editingDraftText.trim()) return;
    setBusyKey(`save-draft-${reviewId}`);
    setError(null);
    try {
      const res = await apiRequest<{ response: ReviewResponseItem; approvalInvalidated: boolean }>(
        `/api/v1/restaurants/${restaurantId}/reviews-intel/${reviewId}/response`,
        {
          method: 'PUT',
          body: JSON.stringify({
            draftText: editingDraftText.trim(),
            destinationPlatform: editingDestination,
          }),
        }
      );
      setActionMsg(
        res.approvalInvalidated
          ? `Saved edit (v${res.response.version}). Prior owner approval was automatically invalidated — re-approval is required.`
          : `Saved response draft v${res.response.version}.`
      );
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to save reply edit.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleApproveOrReject = async (reviewId: number, decision: 'approve' | 'reject') => {
    setBusyKey(`${decision}-${reviewId}`);
    setError(null);
    try {
      const currentResp = responsesByReviewId.get(reviewId);
      await apiRequest(`/api/v1/restaurants/${restaurantId}/reviews-intel/${reviewId}/response-approval`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          expectedVersion: currentResp?.version,
          rejectionReason: decision === 'reject' ? rejectionReason : undefined,
        }),
      });
      setRejectionReason('');
      setActionMsg(
        decision === 'approve'
          ? 'Owner approved exact current response version & destination. Ready to publish.'
          : 'Response rejected and returned for editing.'
      );
      await Promise.all([loadData(), onRefresh()]);
    } catch (err: any) {
      setError(err?.message || `Failed to ${decision} response.`);
    } finally {
      setBusyKey(null);
    }
  };

  const handlePublishResponse = async (reviewId: number, mode: 'api_publish' | 'manual_copy') => {
    setBusyKey(`publish-${mode}-${reviewId}`);
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/reviews-intel/${reviewId}/publish`, {
        method: 'POST',
        body: JSON.stringify({ mode }),
      });
      setActionMsg(
        mode === 'api_publish'
          ? 'Approved response published directly via connected platform API.'
          : 'Response marked as manually published after owner confirmation.'
      );
      await Promise.all([loadData(), onRefresh()]);
    } catch (err: any) {
      setError(err?.message || 'Unable to publish response.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSyncSource = async (platform: ReviewSourceItem['platform']) => {
    setBusyKey(`sync-${platform}`);
    setError(null);
    try {
      const res = await apiRequest<{
        synced: boolean;
        importedCount?: number;
        updatedCount?: number;
        duplicatesSkipped?: number;
        message?: string;
      }>(`/api/v1/restaurants/${restaurantId}/reviews-intel/sync`, {
        method: 'POST',
        body: JSON.stringify({ platform }),
      });
      if (res.synced) {
        setActionMsg(
          `Synced ${platform}: ${res.importedCount || 0} imported, ${res.updatedCount || 0} updated, ${res.duplicatesSkipped || 0} duplicates skipped.`
        );
      } else {
        setActionMsg(res.message || 'Sync notice recorded.');
      }
      await Promise.all([loadData(), onRefresh()]);
    } catch (err: any) {
      setError(err?.message || `Sync failed for ${platform}.`);
      await loadData();
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleSourceSetting = async (
    source: ReviewSourceItem,
    patch: Partial<{ autoAnalyse: boolean; defaultReplyLanguage: ReviewSourceItem['defaultReplyLanguage'] }>
  ) => {
    setBusyKey(`setting-${source.platform}`);
    setError(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/reviews-intel/sources/${source.platform}/settings`,
        {
          method: 'POST',
          body: JSON.stringify(patch),
        }
      );
      setActionMsg(`Updated settings for ${source.displayName}.`);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to save source setting.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleArchiveReview = async (reviewId: number) => {
    setBusyKey(`archive-${reviewId}`);
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/reviews-intel/${reviewId}/archive`, {
        method: 'POST',
      });
      setActionMsg('Review archived from active queue. Original record remains permanently preserved.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to archive review.');
    } finally {
      setBusyKey(null);
    }
  };

  const copyDraftToClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsg('Copied response text to clipboard.');
      window.setTimeout(() => setCopiedMsg(null), 2500);
    } catch {
      setCopiedMsg('Select and copy text from editor box.');
    }
  };

  const uniqueSources = useMemo(() => {
    const s = new Set<string>(['Google Business', 'Facebook Page', 'Instagram', 'LocalBoost QR']);
    for (const r of data?.reviews || []) {
      if (r.source) s.add(r.source);
    }
    return Array.from(s);
  }, [data?.reviews]);

  const tabs: Array<{ id: ReviewsTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'inbox', label: 'Review Inbox' },
    { id: 'analysis', label: 'AI Review Analysis' },
    { id: 'responses', label: 'Response Centre' },
    { id: 'trends', label: 'Review Trends' },
    { id: 'sources', label: 'Review Sources' },
    { id: 'settings', label: 'Settings' },
  ];

  const overview = data?.overview;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Reviews Intelligence</h1>
          <p className="text-xs text-slate-500 mt-1">
            Official multi-source review monitoring, separate AI diagnostics, and owner-approved bilingual replies for{' '}
            {workspace.restaurant.name}.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAddReview((v) => !v)}
            className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 rounded-md cursor-pointer"
          >
            {showAddReview ? 'Close Form' : 'Log Verified Review'}
          </button>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Interactive Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(
              [
                ['all', 'All Time'],
                ['today', 'Today'],
                ['7d', 'Last 7d'],
                ['30d', 'Last 30d'],
                ['90d', 'Last 90d'],
                ['custom', 'Custom'],
              ] as const
            ).map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                onClick={() => setRange(val)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                  range === val ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search guest, comment, topic..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
          {range === 'custom' && (
            <>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md"
              />
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md"
              />
            </>
          )}
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md"
          >
            <option value="all">All Sources</option>
            {uniqueSources.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={ratingFilter}
            onChange={(e) => setRatingFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md"
          >
            <option value="all">All Ratings</option>
            {[5, 4, 3, 2, 1].map((r) => (
              <option key={r} value={String(r)}>
                {r} Stars
              </option>
            ))}
          </select>

          <select
            value={sentimentFilter}
            onChange={(e) => setSentimentFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md"
          >
            <option value="all">All Sentiments</option>
            <option value="positive">Positive</option>
            <option value="neutral">Neutral</option>
            <option value="negative">Negative</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md"
          >
            <option value="all">All Statuses</option>
            {Object.entries(WORKFLOW_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="border-b border-slate-200 overflow-x-auto">
        <div className="flex items-center gap-6 min-w-max">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`pb-3 text-xs font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === tab.id
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-3.5 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2 text-xs text-red-800">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} className="text-red-500 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {actionMsg && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3.5 flex items-start justify-between gap-3">
          <span className="text-xs text-emerald-900">{actionMsg}</span>
          <button type="button" onClick={() => setActionMsg(null)} className="text-emerald-600 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Log Manual Review Form */}
      {showAddReview && (
        <form onSubmit={handleLogReview} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">Record Verified Guest Review</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={newAuthor}
              onChange={(e) => setNewAuthor(e.target.value)}
              placeholder="Customer display name"
              className="px-3 py-2 text-xs border border-slate-200 rounded-md"
            />
            <select
              value={newSource}
              onChange={(e) => setNewSource(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-200 rounded-md"
            >
              <option value="Google Business">Google Business</option>
              <option value="Facebook Page">Facebook Page</option>
              <option value="Instagram">Instagram</option>
              <option value="LocalBoost QR">LocalBoost QR</option>
            </select>
            <select
              value={newRating}
              onChange={(e) => setNewRating(Number(e.target.value))}
              className="px-3 py-2 text-xs border border-slate-200 rounded-md"
            >
              {[5, 4, 3, 2, 1].map((s) => (
                <option key={s} value={s}>
                  {s} Stars
                </option>
              ))}
            </select>
          </div>
          <textarea
            required
            rows={3}
            value={newComment}
            onChange={(e) => setNewComment(e.target.value)}
            placeholder="Paste original guest review verbatim (English or தமிழ்)..."
            className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddReview(false)}
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyKey === 'log-review'}
              className="px-4 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md cursor-pointer disabled:opacity-50"
            >
              {busyKey === 'log-review' ? 'Saving...' : 'Save Original Review'}
            </button>
          </div>
        </form>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
      ) : null}

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Total Stored Reviews</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {overview.totalReviews}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Positive {overview.sentimentBreakdown.positivePct}% · Neutral {overview.sentimentBreakdown.neutralPct}% · Neg{' '}
                {overview.sentimentBreakdown.negativePct}%
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Average Star Rating</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {overview.averageRating !== null ? `${overview.averageRating} / 5` : 'Unavailable'}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">Calculated strictly from stored reviews</p>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Unanswered / Needs Attention</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {overview.unansweredCount} <span className="text-sm font-normal text-slate-400">/ {overview.needsAttentionCount} urgent</span>
              </p>
              <p className="text-[11px] text-slate-500 mt-1">Zero auto-replies — owner approval gated</p>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Response Completion</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {overview.responseCompletionRatePct !== null
                  ? `${overview.responseCompletionRatePct}%`
                  : 'N/A'}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                {overview.repliedCount} of {overview.totalReviews} replied
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">1–5 Star Distribution</h3>
              <div className="space-y-2.5">
                {overview.ratingDistribution.map((row) => (
                  <div key={row.star} className="flex items-center gap-3 text-xs">
                    <span className="w-12 font-mono tabular-nums text-slate-700">{row.star} star</span>
                    <div className="flex-1 h-2 bg-slate-100 rounded overflow-hidden">
                      <div
                        className="h-full bg-slate-900"
                        style={{ width: `${row.pct}%` }}
                      />
                    </div>
                    <span className="w-14 text-right font-mono tabular-nums text-slate-600">
                      {row.count} ({row.pct}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">Rating Trend Over Time</h3>
              {overview.ratingTrend.length === 0 ? (
                <p className="text-xs text-slate-500 py-10 text-center">
                  No dated reviews match current filters.
                </p>
              ) : (
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={overview.ratingTrend}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                      <YAxis domain={[1, 5]} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Line type="monotone" dataKey="avgRating" stroke="#0f172a" strokeWidth={2} name="Avg Rating" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Source-wise Review Performance</h3>
            {overview.sourcePerformance.length === 0 ? (
              <p className="text-xs text-slate-500">No source review records stored yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 font-medium">Platform Source</th>
                      <th className="py-2 font-medium text-right">Reviews</th>
                      <th className="py-2 font-medium text-right">Avg Rating</th>
                      <th className="py-2 font-medium text-right">Replied</th>
                      <th className="py-2 font-medium text-right">Completion Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {overview.sourcePerformance.map((sp) => (
                      <tr key={sp.source}>
                        <td className="py-2.5 font-medium text-slate-900">{sp.source}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums">{sp.total}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums">
                          {sp.avgRating !== null ? sp.avgRating.toFixed(2) : 'N/A'}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums">{sp.repliedCount}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums">
                          {sp.responseRatePct !== null ? `${sp.responseRatePct}%` : 'N/A'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: REVIEW INBOX */}
      {activeTab === 'inbox' && (
        <div className="space-y-4">
          {!data?.reviews.length ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center space-y-2">
              <p className="text-sm font-medium text-slate-800">No stored reviews match your filters.</p>
              <p className="text-xs text-slate-500">
                Sync Google Business Profile in Review Sources or log a verified customer review.
              </p>
            </div>
          ) : (
            data.reviews.map((rev) => {
              const analysis = analysesByReviewId.get(rev.id);
              const effStatus = rev.workflowStatus || 'new';
              const isUrgent =
                effStatus === 'needs_attention' ||
                analysis?.urgency === 'high' ||
                analysis?.urgency === 'critical';

              return (
                <div
                  key={rev.id}
                  className="bg-white border border-slate-200 rounded-lg p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">{rev.authorName}</span>
                        <span className="inline-flex items-center gap-0.5 text-xs font-mono tabular-nums text-amber-700 font-semibold">
                          <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                          {rev.rating}/5
                        </span>
                        {isUrgent && (
                          <span className="text-xs font-medium text-red-700">Urgent attention</span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-1">
                        <span>{rev.source}</span>
                        <span aria-hidden="true">·</span>
                        <span>{rev.reviewDate}</span>
                        {rev.locationName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{rev.locationName}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-slate-700">
                          Status: {WORKFLOW_LABELS[effStatus] || effStatus}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Sentiment: {analysis?.sentiment || rev.sentiment}</span>
                        <span aria-hidden="true">·</span>
                        <span>Topic: {analysis?.mainTopic || rev.topics?.[0] || 'Unclassified'}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleAnalyseReview(rev.id)}
                        disabled={busyKey === `analyse-${rev.id}`}
                        className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer"
                      >
                        {busyKey === `analyse-${rev.id}` ? 'Analysing...' : analysis ? 'Re-Analyse' : 'Analyse AI'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedReviewId(rev.id);
                          setActiveTab('responses');
                        }}
                        className="px-2.5 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer"
                      >
                        Response Centre
                      </button>
                      {effStatus !== 'archived' && userRole !== 'operator' && (
                        <button
                          type="button"
                          onClick={() => handleArchiveReview(rev.id)}
                          title="Archive from active queue (preserves original record)"
                          className="p-1.5 text-slate-400 hover:text-slate-700 border border-slate-200 rounded-md cursor-pointer"
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                    {rev.comment}
                  </p>

                  {analysis && (
                    <div className="pt-2 border-t border-slate-100 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
                      <span>AI Summary: {analysis.summary}</span>
                      <span className="font-mono text-[11px] text-slate-400">
                        Urgency: {analysis.urgency} · Lang: {analysis.detectedLanguage}
                      </span>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 3: AI REVIEW ANALYSIS */}
      {activeTab === 'analysis' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Separate AI Diagnostics Engine</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                AI analysis records are persisted separately from immutable original reviews and never fabricate complaints or resolutions.
              </p>
            </div>
            {userRole !== 'operator' && (
              <button
                type="button"
                onClick={handleAnalyseAll}
                disabled={busyKey === 'analyse-all'}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {busyKey === 'analyse-all' ? 'Analysing Pending...' : 'Analyse Unclassified Reviews'}
              </button>
            )}
          </div>

          {/* Recurring Patterns */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Recurring Operational Patterns</h3>
            {!overview?.recurringPatterns.length ? (
              <p className="text-xs text-slate-500">Run AI analysis on reviews to surface recurring patterns.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {overview.recurringPatterns.map((pat) => (
                  <div key={pat.patternKey} className="border border-slate-200 rounded-md p-3.5 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900">
                        {pat.topic} · {pat.sentiment}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600">{pat.count} mentions</span>
                    </div>
                    <p className="text-xs text-slate-600">{pat.sampleSummary}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3">
            {(data?.reviews || []).map((rev) => {
              const analysis = analysesByReviewId.get(rev.id);
              return (
                <div key={rev.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs text-slate-500">
                      <span className="font-semibold text-slate-900 text-sm">{rev.authorName}</span> · {rev.rating}/5 ·{' '}
                      {rev.source} · {rev.reviewDate}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAnalyseReview(rev.id)}
                      disabled={busyKey === `analyse-${rev.id}`}
                      className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                    >
                      {busyKey === `analyse-${rev.id}` ? 'Running...' : analysis ? 'Refresh Analysis' : 'Run Analysis'}
                    </button>
                  </div>
                  <p className="text-xs text-slate-700 italic">"{rev.comment}"</p>

                  {analysis ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-100 text-xs">
                      <div>
                        <p className="text-slate-500">Sentiment / Main Topic / Urgency</p>
                        <p className="font-medium text-slate-900 mt-0.5">
                          {analysis.sentiment} · {analysis.mainTopic} · Urgency: {analysis.urgency}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Positive Feedback</p>
                        <p className="text-slate-800 mt-0.5">{analysis.positiveFeedback || 'None noted'}</p>
                      </div>
                      <div>
                        <p className="text-slate-500">Customer Complaint</p>
                        <p className="text-slate-800 mt-0.5">{analysis.customerComplaint || 'None noted'}</p>
                      </div>
                      <div>
                        <p className="text-slate-500">Operational Improvement & Owner Action</p>
                        <p className="text-slate-800 mt-0.5">
                          {analysis.operationalImprovement ? `${analysis.operationalImprovement} — ` : ''}
                          {analysis.suggestedOwnerAction || 'Review feedback with shift lead.'}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">Not analysed yet.</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: AI RESPONSE CENTRE */}
      {activeTab === 'responses' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2 max-h-[680px] overflow-y-auto">
            <h3 className="text-xs font-semibold text-slate-900 px-1 pb-2 border-b border-slate-100">
              Select Review ({data?.reviews.length || 0})
            </h3>
            {(data?.reviews || []).map((rev) => {
              const isSelected = selectedReview?.id === rev.id;
              const resp = responsesByReviewId.get(rev.id);
              return (
                <button
                  key={rev.id}
                  type="button"
                  onClick={() => setSelectedReviewId(rev.id)}
                  className={`w-full text-left p-3 rounded-md border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-900'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span className="truncate">{rev.authorName}</span>
                    <span className="font-mono tabular-nums">{rev.rating}★</span>
                  </div>
                  <p className={`text-[11px] truncate mt-1 ${isSelected ? 'text-slate-300' : 'text-slate-500'}`}>
                    {rev.comment}
                  </p>
                  <p className={`text-[10px] mt-1 ${isSelected ? 'text-slate-300' : 'text-slate-400'}`}>
                    {resp ? `v${resp.version} · ${WORKFLOW_LABELS[rev.workflowStatus || ''] || resp.status}` : rev.source}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
            {!selectedReview ? (
              <p className="text-xs text-slate-500 py-12 text-center">Select a review on the left to draft and approve replies.</p>
            ) : (
              (() => {
                const resp = responsesByReviewId.get(selectedReview.id);
                const analysis = analysesByReviewId.get(selectedReview.id);
                const isVersionApproved =
                  resp &&
                  resp.status === 'approved' &&
                  resp.approvedVersion === resp.version &&
                  resp.approvedDestination === editingDestination &&
                  resp.draftText.trim() === editingDraftText.trim();

                return (
                  <>
                    <div className="space-y-2 pb-4 border-b border-slate-100">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900">
                          {selectedReview.authorName} · {selectedReview.rating}/5 · {selectedReview.source}
                        </h3>
                        <span className="text-xs font-mono text-slate-500">{selectedReview.reviewDate}</span>
                      </div>
                      <p className="text-xs text-slate-700 leading-relaxed">{selectedReview.comment}</p>
                      {analysis && (
                        <p className="text-[11px] text-slate-500">
                          AI Note: {analysis.sentiment} · {analysis.mainTopic} · {analysis.summary}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Response Language
                        </label>
                        <select
                          value={replyLanguage}
                          onChange={(e) => setReplyLanguage(e.target.value as any)}
                          className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-slate-50"
                        >
                          <option value="match_customer">Match Customer Language (Auto Tamil/English)</option>
                          <option value="en">English</option>
                          <option value="ta">Tamil (தமிழ்)</option>
                          <option value="bilingual">Bilingual (Tamil + English)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Destination Platform
                        </label>
                        <select
                          value={editingDestination}
                          onChange={(e) => setEditingDestination(e.target.value)}
                          className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-slate-50"
                        >
                          <option value="Google Business">Google Business</option>
                          <option value="Facebook Page">Facebook Page</option>
                          <option value="Instagram">Instagram</option>
                          <option value="LocalBoost QR">LocalBoost QR</option>
                        </select>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-medium text-slate-800">
                          Reply Draft {resp ? `(v${resp.version} · Status: ${resp.status})` : '(Not drafted)'}
                        </label>
                        <button
                          type="button"
                          onClick={() => handleGenerateDraft(selectedReview.id)}
                          disabled={busyKey === `draft-${selectedReview.id}` || userRole === 'operator'}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-md cursor-pointer disabled:opacity-50"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          {busyKey === `draft-${selectedReview.id}`
                            ? 'Generating...'
                            : resp
                              ? 'Regenerate AI Draft'
                              : 'Generate AI Draft'}
                        </button>
                      </div>
                      <textarea
                        rows={5}
                        value={editingDraftText}
                        onChange={(e) => setEditingDraftText(e.target.value)}
                        placeholder="Generate or write reply in Tamil or English. Editing an approved response automatically invalidates prior approval."
                        className="w-full px-3 py-2.5 text-xs border border-slate-200 rounded-md"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleSaveEditedDraft(selectedReview.id)}
                          disabled={busyKey === `save-draft-${selectedReview.id}` || userRole === 'operator'}
                          className="px-3 py-1.5 text-xs font-medium border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer disabled:opacity-50"
                        >
                          Save Edit (Bumps Version)
                        </button>

                        <button
                          type="button"
                          onClick={() => copyDraftToClipboard(editingDraftText)}
                          disabled={!editingDraftText.trim()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer disabled:opacity-50"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          {copiedMsg || 'Copy Text'}
                        </button>
                      </div>
                    </div>

                    {/* Owner Approval & Publish Gate */}
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-900">Owner Approval & Release Gate</span>
                        <span className="font-mono text-slate-600">
                          {isVersionApproved
                            ? `Approved v${resp?.approvedVersion} for ${resp?.approvedDestination}`
                            : 'Requires Owner Approval on Current Version'}
                        </span>
                      </div>

                      {userRole !== 'owner' ? (
                        <p className="text-xs text-amber-800">
                          Role '{userRole}' cannot approve or publish external replies. Owner sign-off is mandatory.
                        </p>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleApproveOrReject(selectedReview.id, 'approve')}
                              disabled={!resp || Boolean(isVersionApproved) || busyKey === `approve-${selectedReview.id}`}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded-md cursor-pointer disabled:opacity-40"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Approve Exact Version
                            </button>

                            <input
                              type="text"
                              value={rejectionReason}
                              onChange={(e) => setRejectionReason(e.target.value)}
                              placeholder="Optional rejection note..."
                              className="flex-1 min-w-[160px] px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-md"
                            />
                            <button
                              type="button"
                              onClick={() => handleApproveOrReject(selectedReview.id, 'reject')}
                              disabled={!resp || busyKey === `reject-${selectedReview.id}`}
                              className="px-3 py-2 text-xs font-medium border border-red-200 text-red-700 hover:bg-red-50 rounded-md cursor-pointer disabled:opacity-40"
                            >
                              Reject
                            </button>
                          </div>

                          {isVersionApproved && (
                            <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handlePublishResponse(selectedReview.id, 'api_publish')}
                                disabled={busyKey === `publish-api_publish-${selectedReview.id}`}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-md cursor-pointer disabled:opacity-50"
                              >
                                <Send className="w-3.5 h-3.5" />
                                Publish via Platform API
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePublishResponse(selectedReview.id, 'manual_copy')}
                                disabled={busyKey === `publish-manual_copy-${selectedReview.id}`}
                                className="px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 rounded-md cursor-pointer disabled:opacity-50"
                              >
                                Confirm Manual Portal Publish
                              </button>
                            </div>
                          )}
                        </>
                      )}

                      {resp?.providerResponse && (
                        <p className="text-[11px] text-slate-600 font-mono">
                          Provider Result: {resp.providerResponse}
                        </p>
                      )}
                    </div>
                  </>
                );
              })()
            )}
          </div>
        </div>
      )}

      {/* TAB 5: REVIEW TRENDS */}
      {activeTab === 'trends' && overview && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">Topic Mention Volume</h3>
            {overview.recurringPatterns.length === 0 ? (
              <p className="text-xs text-slate-500">No topic data available for current filters.</p>
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={overview.recurringPatterns}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="topic" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#0f172a" name="Review Mentions" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 6: REVIEW SOURCES */}
      {activeTab === 'sources' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(data?.sources || []).map((src) => (
              <div key={src.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">{src.displayName}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Status:{' '}
                      <span
                        className={`font-semibold ${
                          src.connectionStatus === 'Connected'
                            ? 'text-emerald-700'
                            : src.connectionStatus === 'Expired'
                              ? 'text-amber-700'
                              : src.connectionStatus === 'Error'
                                ? 'text-red-700'
                                : 'text-slate-600'
                        }`}
                      >
                        {src.connectionStatus}
                      </span>
                      {src.accountIdentity ? ` · ${src.accountIdentity}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSyncSource(src.platform)}
                    disabled={busyKey === `sync-${src.platform}` || userRole === 'operator'}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${busyKey === `sync-${src.platform}` ? 'animate-spin' : ''}`} />
                    Sync Official API
                  </button>
                </div>
                <div className="text-xs text-slate-500 space-y-1">
                  <p>Last Sync: {src.lastSyncAt || 'Never'}</p>
                  <p>Synced Records: {src.totalSynced}</p>
                  {src.lastError && <p className="text-red-700">Last Notice: {src.lastError}</p>}
                </div>
                {src.connectionStatus !== 'Connected' && onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate(src.platform === 'google_business' ? 'google' : 'connections')}
                    className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                  >
                    Configure OAuth Connection →
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Sync & Pagination Audit Logs</h3>
            {!data?.syncLogs.length ? (
              <p className="text-xs text-slate-500">No sync runs logged yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 font-medium">Timestamp</th>
                      <th className="py-2 font-medium">Platform</th>
                      <th className="py-2 font-medium">Status</th>
                      <th className="py-2 font-medium text-right">Fetched / Imported / Dupes</th>
                      <th className="py-2 font-medium">Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.syncLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2 font-mono text-[11px]">{log.createdAt.slice(0, 19)}</td>
                        <td className="py-2">{log.platform}</td>
                        <td className="py-2 font-medium">{log.status}</td>
                        <td className="py-2 text-right font-mono tabular-nums">
                          {log.fetchedCount} / {log.importedCount} / {log.duplicatesSkipped}
                        </td>
                        <td className="py-2 text-slate-500">{log.errorMessage || 'OK'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 7: SETTINGS */}
      {activeTab === 'settings' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Governance & Auto-Reply Safeguards</h3>
            <p className="text-xs text-slate-600">
              Automatic reply publishing is permanently disabled. Every AI-generated response requires explicit owner approval on the exact final text version and destination platform before release.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">Per-Source AI & Language Preferences</h3>
            {(data?.sources || []).map((src) => (
              <div
                key={src.id}
                className="flex flex-wrap items-center justify-between gap-4 py-3 border-b border-slate-100 last:border-b-0"
              >
                <div>
                  <p className="text-xs font-semibold text-slate-900">{src.displayName}</p>
                  <p className="text-[11px] text-slate-500">Default language & automatic classification rules</p>
                </div>
                <div className="flex items-center gap-4">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={src.autoAnalyse}
                      disabled={userRole === 'operator'}
                      onChange={(e) => handleToggleSourceSetting(src, { autoAnalyse: e.target.checked })}
                    />
                    Auto-analyse synced reviews
                  </label>
                  <select
                    value={src.defaultReplyLanguage}
                    disabled={userRole === 'operator'}
                    onChange={(e) =>
                      handleToggleSourceSetting(src, {
                        defaultReplyLanguage: e.target.value as ReviewSourceItem['defaultReplyLanguage'],
                      })
                    }
                    className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md"
                  >
                    <option value="match_customer">Match Customer Language</option>
                    <option value="en">English</option>
                    <option value="ta">Tamil</option>
                    <option value="bilingual">Bilingual</option>
                  </select>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
