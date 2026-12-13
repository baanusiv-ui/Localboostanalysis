import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  apiRequest,
  type SocialAiReplyDraftItem,
  type SocialCommentInboxItem,
  type SocialGrowthIntelligenceResponse,
  type SocialOverviewResponse,
  type SocialPlatformId,
  type SocialPostContentTag,
  type SocialPostDetailResponse,
  type SocialPostReplySuggestionsResponse,
  type SocialPostTagClassificationResponse,
  type SocialReplyTone,
  type SocialSentimentCategory,
  type SocialSentimentDashboardResponse,
  type WorkspaceData,
} from '../../lib/api';
import { PostDetail } from './PostDetail';
import { EngagementRateAlertsPanel } from '../ui/EngagementRateAlertsPanel';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Globe,
  Instagram,
  MessageSquare,
  RefreshCw,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

type SocialTabId = 'posts' | 'post_detail' | 'sentiment' | 'replies' | 'growth';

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

function formatNumber(val: number | null | undefined, suffix = ''): string {
  if (val === null || val === undefined || Number.isNaN(val)) return 'N/A';
  return `${val.toLocaleString('en-IN')}${suffix}`;
}

function PlatformIcon({ platform, className = 'w-4 h-4' }: { platform: SocialPlatformId; className?: string }) {
  if (platform === 'instagram') return <Instagram className={`${className} text-pink-600`} />;
  if (platform === 'facebook') return <Share2 className={`${className} text-blue-700`} />;
  return <Globe className={`${className} text-emerald-700`} />;
}

export function SocialIntelligenceView({
  workspace,
  userRole = 'owner',
  onRefresh,
  onNavigate,
}: {
  workspace: WorkspaceData;
  userRole?: 'owner' | 'manager' | 'operator';
  onRefresh: () => Promise<void>;
  onNavigate: (moduleId: string) => void;
}) {
  const restaurantId = workspace.restaurant.id;
  const canManage = userRole === 'owner' || userRole === 'manager';

  const [activeTab, setActiveTab] = useState<SocialTabId>('posts');
  const [platformFilter, setPlatformFilter] = useState<'all' | SocialPlatformId>('all');
  const [postTypeFilter, setPostTypeFilter] = useState<string>('all');
  const [contentTypeFilter, setContentTypeFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'publishedAt' | 'engagement' | 'reach' | 'engagementRate'>('publishedAt');
  const [searchQuery, setSearchQuery] = useState('');
  const [alertThresholdPct, setAlertThresholdPct] = useState<number>(30);
  const [alertTableFilter, setAlertTableFilter] = useState<'all' | 'flagged' | 'high' | 'low'>('all');
  const [dismissedAlertIds, setDismissedAlertIds] = useState<Set<string>>(() => new Set());

  const [overview, setOverview] = useState<SocialOverviewResponse | null>(null);
  const [selectedPostId, setSelectedPostId] = useState<number | null>(null);
  const [postDetail, setPostDetail] = useState<SocialPostDetailResponse | null>(null);
  const [sentimentData, setSentimentData] = useState<SocialSentimentDashboardResponse | null>(null);
  const [growthData, setGrowthData] = useState<SocialGrowthIntelligenceResponse | null>(null);

  // Sentiment drill-down filters
  const [sentimentPlatformFilter, setSentimentPlatformFilter] = useState<'all' | SocialPlatformId>('all');
  const [sentimentCategoryFilter, setSentimentCategoryFilter] = useState<'all' | SocialSentimentCategory>('all');
  const [sentimentProductFilter, setSentimentProductFilter] = useState<string>('all');

  // Reply Assistant state
  const [selectedCommentId, setSelectedCommentId] = useState<number | null>(null);
  const [replyPlatformFilter, setReplyPlatformFilter] = useState<'all' | SocialPlatformId>('all');
  const [replyStatusFilter, setReplyStatusFilter] = useState<'all' | 'unreplied' | 'approved' | 'published'>('all');
  const [draftText, setDraftText] = useState('');
  const [selectedTone, setSelectedTone] = useState<SocialReplyTone>('Friendly');
  const [previewMode, setPreviewMode] = useState(false);

  // Loading & feedback states
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [loadingSentiment, setLoadingSentiment] = useState(false);
  const [loadingGrowth, setLoadingGrowth] = useState(false);
  const [syncingPlatform, setSyncingPlatform] = useState<string | null>(null);
  const [refreshingPostMetrics, setRefreshingPostMetrics] = useState(false);
  const [trendChartMode, setTrendChartMode] = useState<'engagement' | 'reach' | 'mix'>('engagement');
  const [analyzingSentiment, setAnalyzingSentiment] = useState(false);
  const [analyzingGrowth, setAnalyzingGrowth] = useState(false);
  const [busyReplyAction, setBusyReplyAction] = useState<string | null>(null);
  const [convertingInsightId, setConvertingInsightId] = useState<number | null>(null);
  const [classifyingTags, setClassifyingTags] = useState(false);
  const [suggestingReply, setSuggestingReply] = useState(false);
  const [suggestingCommentId, setSuggestingCommentId] = useState<number | null>(null);
  const [replySuggestions, setReplySuggestions] = useState<SocialPostReplySuggestionsResponse | null>(null);
  const [replySuggestionError, setReplySuggestionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const qs = new URLSearchParams({
        platform: platformFilter,
        postType: postTypeFilter,
        contentType: contentTypeFilter,
        sortBy,
        search: searchQuery,
        alertThresholdPct: String(alertThresholdPct),
      });
      const res = await apiRequest<SocialOverviewResponse>(
        `/api/v1/restaurants/${restaurantId}/social-intel/overview?${qs.toString()}`
      );
      setOverview(res);
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Failed to load Social Intelligence overview.' });
    } finally {
      setLoadingOverview(false);
    }
  }, [restaurantId, platformFilter, postTypeFilter, contentTypeFilter, sortBy, searchQuery, alertThresholdPct]);

  const loadPostDetail = useCallback(
    async (postId: number) => {
      setLoadingDetail(true);
      try {
        const res = await apiRequest<SocialPostDetailResponse>(
          `/api/v1/restaurants/${restaurantId}/social-intel/posts/${postId}?alertThresholdPct=${alertThresholdPct}`
        );
        setPostDetail(res);
      } catch (err: any) {
        setNotice({ type: 'err', text: err?.message || 'Failed to load post detail metrics.' });
      } finally {
        setLoadingDetail(false);
      }
    },
    [restaurantId, alertThresholdPct]
  );

  const loadSentiment = useCallback(async () => {
    setLoadingSentiment(true);
    try {
      const qs = new URLSearchParams({
        platform: sentimentPlatformFilter,
        sentiment: sentimentCategoryFilter,
        product: sentimentProductFilter,
      });
      const res = await apiRequest<SocialSentimentDashboardResponse>(
        `/api/v1/restaurants/${restaurantId}/social-intel/sentiment?${qs.toString()}`
      );
      setSentimentData(res);
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Failed to load Sentiment Intelligence.' });
    } finally {
      setLoadingSentiment(false);
    }
  }, [restaurantId, sentimentPlatformFilter, sentimentCategoryFilter, sentimentProductFilter]);

  const loadGrowth = useCallback(async () => {
    setLoadingGrowth(true);
    try {
      const res = await apiRequest<SocialGrowthIntelligenceResponse>(
        `/api/v1/restaurants/${restaurantId}/social-intel/growth`
      );
      setGrowthData(res);
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Failed to load Social Growth Intelligence.' });
    } finally {
      setLoadingGrowth(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (activeTab === 'sentiment' || activeTab === 'replies') {
      void loadSentiment();
    }
    if (activeTab === 'growth' || activeTab === 'replies') {
      void loadGrowth();
    }
  }, [activeTab, loadSentiment, loadGrowth]);

  useEffect(() => {
    if (selectedPostId !== null) {
      void loadPostDetail(selectedPostId);
    }
  }, [selectedPostId, loadPostDetail]);

  const allComments = sentimentData?.items || [];
  const filteredReplyInbox = useMemo(() => {
    return allComments.filter((item) => {
      if (replyPlatformFilter !== 'all' && item.platform !== replyPlatformFilter) return false;
      if (replyStatusFilter === 'unreplied' && item.replyStatus === 'published') return false;
      if (replyStatusFilter === 'approved' && item.replyStatus !== 'approved') return false;
      if (replyStatusFilter === 'published' && item.replyStatus !== 'published') return false;
      return true;
    });
  }, [allComments, replyPlatformFilter, replyStatusFilter]);

  const selectedComment: SocialCommentInboxItem | null = useMemo(() => {
    if (selectedCommentId !== null) {
      return allComments.find((c) => c.id === selectedCommentId) || null;
    }
    return filteredReplyInbox[0] || null;
  }, [allComments, filteredReplyInbox, selectedCommentId]);

  useEffect(() => {
    if (!selectedComment) {
      setDraftText('');
      return;
    }
    if (selectedComment.replyDraft) {
      setDraftText(selectedComment.replyDraft.activeDraftText || '');
      setSelectedTone(selectedComment.replyDraft.selectedTone || 'Friendly');
    } else {
      setDraftText('');
      setSelectedTone('Friendly');
    }
    setPreviewMode(false);
  }, [selectedComment?.id, selectedComment?.replyDraft?.updatedAt]);

  const autoSyncedRestaurantRef = useRef<number | null>(null);

  const handleSyncPlatforms = useCallback(
    async (platform: 'all' | SocialPlatformId) => {
      if (!canManage) return;
      setSyncingPlatform(platform);
      setNotice(null);
      try {
        const res = await apiRequest<{
          syncedAtIst: string;
          results: Array<{
            platform: SocialPlatformId;
            status: string;
            postsSynced: number;
            commentsSynced: number;
            reviewsSynced: number;
            tokenExpired: boolean;
            errorMessage: string | null;
          }>;
        }>(`/api/v1/restaurants/${restaurantId}/social-intel/sync`, {
          method: 'POST',
          body: JSON.stringify({ platform }),
        });

        const summaryLines = res.results.map((r) => {
          const base = `${PLATFORM_LABELS[r.platform]}: ${r.postsSynced} posts, ${r.commentsSynced + r.reviewsSynced} comments/reviews (${r.status})`;
          return r.errorMessage && r.status !== 'success' ? `${base} — ${r.errorMessage}` : base;
        });
        const anyError = res.results.some((r) => r.tokenExpired || r.status === 'error');
        const anyPartial = res.results.some((r) => r.status === 'partial' || r.status === 'rate_limited');
        setNotice({
          type: anyError ? 'err' : anyPartial ? 'warn' : 'ok',
          text: `Sync finished (${res.syncedAtIst})\n${summaryLines.join('\n')}`,
        });
        await Promise.all([loadOverview(), loadSentiment(), loadGrowth()]);
        if (selectedPostId) await loadPostDetail(selectedPostId);
      } catch (err: any) {
        setNotice({ type: 'err', text: err?.message || 'Social platform sync failed.' });
      } finally {
        setSyncingPlatform(null);
      }
    },
    [canManage, restaurantId, loadOverview, loadSentiment, loadGrowth, selectedPostId, loadPostDetail]
  );

  useEffect(() => {
    if (!canManage || syncingPlatform || !overview) return;
    if (autoSyncedRestaurantRef.current === restaurantId) return;
    const hasActiveConnectedAccount = overview.accounts.some(
      (acc) => acc.connectionStatus === 'connected' && acc.hasActiveOAuthToken
    );
    if (!hasActiveConnectedAccount) return;
    const needsInitialFetch =
      overview.summary.totalPosts === 0 ||
      (overview.summary.totalPosts > 0 &&
        overview.summary.totalReach === null &&
        (overview.syncLogs?.length ?? 0) === 0);
    if (!needsInitialFetch) return;
    autoSyncedRestaurantRef.current = restaurantId;
    void handleSyncPlatforms('all');
  }, [canManage, syncingPlatform, overview, restaurantId, handleSyncPlatforms]);

  const reachBreakdown = useMemo(() => {
    const posts = overview?.posts || [];
    let fbReach = 0;
    let hasFbReach = false;
    let igReach = 0;
    let hasIgReach = false;
    for (const post of posts) {
      const r = post.latestMetrics?.reach;
      if (r !== null && r !== undefined && !Number.isNaN(r)) {
        if (post.platform === 'facebook') {
          fbReach += r;
          hasFbReach = true;
        } else if (post.platform === 'instagram') {
          igReach += r;
          hasIgReach = true;
        }
      }
    }
    const hasActiveMetaToken = (overview?.accounts || []).some(
      (acc) =>
        (acc.platform === 'facebook' || acc.platform === 'instagram') &&
        acc.connectionStatus === 'connected' &&
        acc.hasActiveOAuthToken
    );
    return {
      fbReach: hasFbReach ? fbReach : null,
      igReach: hasIgReach ? igReach : null,
      hasActiveMetaToken,
    };
  }, [overview]);

  const handleOpenPostDetail = (postId: number) => {
    setSelectedPostId(postId);
    setReplySuggestions(null);
    setReplySuggestionError(null);
    setActiveTab('post_detail');
  };

  const handleAutoClassifyTags = async () => {
    if (!canManage) return;
    setClassifyingTags(true);
    setNotice(null);
    try {
      const res = await apiRequest<SocialPostTagClassificationResponse>(
        `/api/v1/restaurants/${restaurantId}/social-intel/posts/classify-tags`,
        {
          method: 'POST',
          body: JSON.stringify({ force: false }),
        }
      );
      setNotice({
        type: 'ok',
        text:
          res.classifiedCount > 0
            ? `Auto-tagged ${res.classifiedCount} post${res.classifiedCount === 1 ? '' : 's'} with Gemini AI content categories (${res.skippedCachedCount} already tagged).`
            : `All ${res.skippedCachedCount} synchronized posts already have up-to-date AI content tags.`,
      });
      await loadOverview();
      if (selectedPostId !== null) await loadPostDetail(selectedPostId);
    } catch (err: any) {
      setNotice({
        type: 'err',
        text: err?.message || 'Failed to auto-tag social posts with Gemini AI.',
      });
    } finally {
      setClassifyingTags(false);
    }
  };

  const handleSuggestPostReply = async (postId: number, commentId: number | null = null) => {
    setSuggestingReply(true);
    setSuggestingCommentId(commentId);
    setReplySuggestionError(null);
    try {
      const res = await apiRequest<SocialPostReplySuggestionsResponse>(
        `/api/v1/restaurants/${restaurantId}/social-intel/posts/${postId}/suggest-reply`,
        {
          method: 'POST',
          body: JSON.stringify({ commentId }),
        }
      );
      setReplySuggestions(res);
    } catch (err: any) {
      setReplySuggestionError(
        err?.message || 'Unable to generate Gemini reply suggestions right now.'
      );
    } finally {
      setSuggestingReply(false);
    }
  };

  const handleRefreshSinglePost = async (postId: number) => {
    if (!canManage) return;
    setRefreshingPostMetrics(true);
    setNotice(null);
    try {
      const res = await apiRequest<{
        refreshedAtIst: string | null;
        status: string;
        snapshotSaved: boolean;
        commentsSynced: number;
        tokenExpired: boolean;
        errorMessage: string | null;
      }>(`/api/v1/restaurants/${restaurantId}/social-intel/posts/${postId}/refresh`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (res.tokenExpired || res.status === 'error') {
        setNotice({
          type: 'err',
          text: res.errorMessage || 'Unable to refresh post metrics from platform Graph API.',
        });
      } else if (res.status === 'partial' || res.status === 'rate_limited') {
        setNotice({
          type: 'warn',
          text:
            res.errorMessage ||
            `Refreshed partial post metrics (${res.refreshedAtIst || 'just now'}). Some insight scopes may be restricted.`,
        });
      } else {
        setNotice({
          type: 'ok',
          text: `Live Graph API metrics refreshed (${res.refreshedAtIst || 'just now'}) · New trend snapshot recorded${res.commentsSynced > 0 ? ` and ${res.commentsSynced} comments synced` : ''}.`,
        });
      }
      await Promise.all([loadPostDetail(postId), loadOverview()]);
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Failed to refresh live post metrics.' });
    } finally {
      setRefreshingPostMetrics(false);
    }
  };

  const handleAnalyzeSentiment = async (forceReanalyze = false) => {
    setAnalyzingSentiment(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ analyzedCount: number; message?: string }>(
        `/api/v1/restaurants/${restaurantId}/social-intel/sentiment/analyze`,
        {
          method: 'POST',
          body: JSON.stringify({ forceReanalyze }),
        }
      );
      setNotice({
        type: 'ok',
        text:
          res.analyzedCount > 0
            ? `Analyzed ${res.analyzedCount} comments & reviews with contextual English/Tamil/Tanglish sentiment & 14 restaurant intents.`
            : res.message || 'All stored comments and reviews are already analyzed.',
      });
      await Promise.all([loadSentiment(), loadOverview(), loadGrowth()]);
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Sentiment analysis failed.' });
    } finally {
      setAnalyzingSentiment(false);
    }
  };

  const handleGenerateReplyDrafts = async (commentId: number) => {
    setBusyReplyAction('generate');
    setNotice(null);
    try {
      const res = await apiRequest<{ draft: SocialAiReplyDraftItem }>(
        `/api/v1/restaurants/${restaurantId}/social-intel/comments/${commentId}/reply-draft`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setDraftText(res.draft.activeDraftText);
      setSelectedTone(res.draft.selectedTone);
      setNotice({
        type: 'ok',
        text: `Generated 3 reply styles in ${LANGUAGE_LABELS[res.draft.customerLanguage] || res.draft.customerLanguage}. Review, edit, and request owner approval before publishing.`,
      });
      await loadSentiment();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Failed to generate AI reply drafts.' });
    } finally {
      setBusyReplyAction(null);
    }
  };

  const handleSelectToneVariant = (tone: SocialReplyTone) => {
    setSelectedTone(tone);
    const d = selectedComment?.replyDraft;
    if (!d) return;
    if (tone === 'Friendly') setDraftText(d.friendlyDraft);
    else if (tone === 'Professional') setDraftText(d.professionalDraft);
    else setDraftText(d.warmPersonalDraft);
  };

  const handleSaveReplyEdit = async (markPreviewed = false) => {
    if (!selectedComment) return;
    setBusyReplyAction('save');
    setNotice(null);
    try {
      const res = await apiRequest<{ draft: SocialAiReplyDraftItem }>(
        `/api/v1/restaurants/${restaurantId}/social-intel/comments/${selectedComment.id}/reply-draft`,
        {
          method: 'PUT',
          body: JSON.stringify({
            selectedTone,
            activeDraftText: draftText,
            previewed: markPreviewed,
          }),
        }
      );
      setDraftText(res.draft.activeDraftText);
      if (markPreviewed) setPreviewMode(true);
      setNotice({
        type: 'ok',
        text: `Draft v${res.draft.version} saved. Owner approval on this exact version is required before publishing.`,
      });
      await loadSentiment();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Failed to save draft changes.' });
    } finally {
      setBusyReplyAction(null);
    }
  };

  const handleApproveReply = async () => {
    if (!selectedComment || !canManage) return;
    setBusyReplyAction('approve');
    setNotice(null);
    try {
      // Save unsaved edits first so approval is tied to exact text
      if (selectedComment.replyDraft && draftText.trim() !== selectedComment.replyDraft.activeDraftText.trim()) {
        await apiRequest(
          `/api/v1/restaurants/${restaurantId}/social-intel/comments/${selectedComment.id}/reply-draft`,
          {
            method: 'PUT',
            body: JSON.stringify({ selectedTone, activeDraftText: draftText }),
          }
        );
      }
      const res = await apiRequest<{ draft: SocialAiReplyDraftItem }>(
        `/api/v1/restaurants/${restaurantId}/social-intel/comments/${selectedComment.id}/reply-approve`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setNotice({
        type: 'ok',
        text: `Owner approved Draft v${res.draft.version}. Ready for one-click verified publication.`,
      });
      await Promise.all([loadSentiment(), loadGrowth()]);
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Failed to approve reply draft.' });
    } finally {
      setBusyReplyAction(null);
    }
  };

  const handlePublishReply = async () => {
    if (!selectedComment || !canManage) return;
    setBusyReplyAction('publish');
    setNotice(null);
    try {
      const res = await apiRequest<{ published: boolean; verified: boolean }>(
        `/api/v1/restaurants/${restaurantId}/social-intel/comments/${selectedComment.id}/reply-publish`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setNotice({
        type: 'ok',
        text: res.verified
          ? `Reply published to ${PLATFORM_LABELS[selectedComment.platform]} and verified in audit log.`
          : `Reply submitted to ${PLATFORM_LABELS[selectedComment.platform]} and logged.`,
      });
      await Promise.all([loadSentiment(), loadGrowth(), loadOverview()]);
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Failed to publish reply.' });
    } finally {
      setBusyReplyAction(null);
    }
  };

  const handleRunGrowthAnalysis = async () => {
    setAnalyzingGrowth(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ executiveSummary: string; insights: unknown[] }>(
        `/api/v1/restaurants/${restaurantId}/social-intel/growth/analyze`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setNotice({
        type: 'ok',
        text: `Generated ${res.insights.length} Social Growth Intelligence recommendations grounded in real post & sentiment data.`,
      });
      await loadGrowth();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Social Growth Intelligence analysis failed.' });
    } finally {
      setAnalyzingGrowth(false);
    }
  };

  const handleCreateCampaignFromInsight = async (insightId: number) => {
    if (!canManage) return;
    setConvertingInsightId(insightId);
    setNotice(null);
    try {
      const res = await apiRequest<{ campaignInsight: { title: string } }>(
        `/api/v1/restaurants/${restaurantId}/social-intel/campaigns/from-insight`,
        {
          method: 'POST',
          body: JSON.stringify({ insightId }),
        }
      );
      await Promise.all([loadGrowth(), onRefresh()]);
      setNotice({
        type: 'ok',
        text: `Created editable Campaign Planner draft "${res.campaignInsight.title}" (never auto-launched). Open Campaign Planner to edit Tamil/English captions and schedule.`,
      });
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Failed to create campaign draft from insight.' });
    } finally {
      setConvertingInsightId(null);
    }
  };

  const expiredAccounts = (overview?.accounts || []).filter((a) => a.connectionStatus === 'expired');

  const draftHasUnsavedEdits = Boolean(
    selectedComment?.replyDraft &&
      draftText.trim() !== (selectedComment.replyDraft.activeDraftText || '').trim()
  );
  const isCurrentVersionApproved = Boolean(
    selectedComment?.replyDraft &&
      selectedComment.replyDraft.status === 'approved' &&
      selectedComment.replyDraft.approvedVersion === selectedComment.replyDraft.version &&
      !draftHasUnsavedEdits
  );

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">
            Social Post Intelligence &amp; Sentiment Engine
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Unified Facebook, Instagram &amp; Google Business post metrics, Tamil/English/Tanglish sentiment intelligence, owner-approved replies, and insight-to-campaign growth loop (IST).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canManage && (
            <button
              type="button"
              disabled={syncingPlatform !== null}
              onClick={() => void handleSyncPlatforms('all')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingPlatform === 'all' ? 'animate-spin' : ''}`} />
              <span>{syncingPlatform === 'all' ? 'Syncing Platforms...' : 'Sync All Platforms'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('campaigns')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 text-blue-700" />
            <span>Open Campaign Planner</span>
          </button>
        </div>
      </div>

      {/* Reconnect Warning Banner (Non-destructive — never resets OAuth or deletes history) */}
      {expiredAccounts.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-amber-950">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold">Authorization renewal required — historical analytics preserved</p>
              {expiredAccounts.map((acc) => (
                <p key={acc.platform} className="text-amber-900">
                  {acc.reconnectWarning}
                </p>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {expiredAccounts.some((a) => a.platform === 'facebook' || a.platform === 'instagram') && (
              <button
                type="button"
                onClick={() => onNavigate('meta_connections')}
                className="px-3 py-1.5 text-xs font-medium text-white bg-amber-900 hover:bg-amber-950 rounded-md cursor-pointer whitespace-nowrap"
              >
                Reconnect in Meta Accounts
              </button>
            )}
            {expiredAccounts.some((a) => a.platform === 'google_business') && (
              <button
                type="button"
                onClick={() => onNavigate('google')}
                className="px-3 py-1.5 text-xs font-medium text-amber-950 bg-white border border-amber-300 hover:bg-amber-100 rounded-md cursor-pointer whitespace-nowrap"
              >
                Reconnect Google Business
              </button>
            )}
          </div>
        </div>
      )}

      {notice && (
        <div
          className={`p-3.5 rounded-lg border text-xs flex items-start justify-between gap-3 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : notice.type === 'warn'
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="space-y-1 min-w-0">
            {notice.text.split('\n').map((line, idx) => (
              <p
                key={idx}
                className={idx === 0 ? 'font-semibold leading-relaxed' : 'leading-relaxed break-words'}
              >
                {line}
              </p>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[11px] font-medium underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Connected Accounts Strip (Reuses existing OAuth — never displays OAuth config forms) */}
      <section className="grid grid-cols-3 gap-2">
        {(overview?.accounts || []).map((acc) => {
          const needsOAuthToken = acc.connectionStatus === 'connected' && !acc.hasActiveOAuthToken;
          const isFullyConnected = acc.connectionStatus === 'connected' && acc.hasActiveOAuthToken;
          const providerAuthLabel =
            acc.platform === 'google_business'
              ? 'Google OAuth'
              : 'Meta OAuth or Graph Token';
          const accountParts = String(acc.accountName || '').split(' · ');
          const primaryAccountTitle = accountParts[0] || acc.accountName;
          const secondaryAccountMeta = accountParts.length > 1 ? accountParts.slice(1).join(' · ') : null;

          return (
            <div
              key={acc.platform}
              className="min-w-0 bg-white border border-slate-200 rounded-lg px-2.5 py-2 flex flex-col justify-between gap-1"
            >
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <PlatformIcon platform={acc.platform} />
                    <span className="text-[11px] font-semibold text-slate-900 truncate">
                      {PLATFORM_LABELS[acc.platform]}
                    </span>
                  </div>
                  <span
                    className={`text-[10px] font-medium shrink-0 whitespace-nowrap ${
                      isFullyConnected
                        ? 'text-emerald-700'
                        : needsOAuthToken
                          ? 'text-blue-700'
                          : acc.connectionStatus === 'expired'
                            ? 'text-amber-700'
                            : 'text-slate-500'
                    }`}
                  >
                    {isFullyConnected
                      ? 'Connected'
                      : needsOAuthToken
                        ? 'ID Linked'
                        : acc.connectionStatus === 'expired'
                          ? 'Expired'
                          : 'Not Linked'}
                  </span>
                </div>

                <p
                  className="text-[11px] text-slate-800 font-medium truncate"
                  title={secondaryAccountMeta ? `${primaryAccountTitle} · ${secondaryAccountMeta}` : primaryAccountTitle}
                >
                  {primaryAccountTitle}
                  {secondaryAccountMeta && (
                    <span className="font-mono text-[10px] text-slate-500 font-normal">
                      {' · '}{secondaryAccountMeta}
                    </span>
                  )}
                </p>

                {needsOAuthToken && !acc.lastError && (
                  <p
                    className="text-[10px] text-slate-500 truncate"
                    title={`Identity linked. Authorize ${providerAuthLabel} in Channel Connections to sync live posts & comments.`}
                  >
                    Authorize {providerAuthLabel} to sync posts
                  </p>
                )}

                {acc.lastError && (
                  <p className="text-[10px] text-amber-800 line-clamp-1" title={acc.lastError}>
                    {acc.lastError}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-100 text-[10px] min-w-0">
                <span className="font-mono text-[10px] text-slate-500 truncate">
                  {acc.lastSyncedIst
                    ? `Synced ${acc.lastSyncedIst}`
                    : needsOAuthToken
                      ? 'Awaiting token'
                      : 'Not synced'}
                </span>

                {canManage && (isFullyConnected || needsOAuthToken || acc.connectionStatus === 'expired') && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isFullyConnected ? (
                      <>
                        <button
                          type="button"
                          disabled={syncingPlatform !== null}
                          onClick={() => void handleSyncPlatforms(acc.platform)}
                          className="inline-flex items-center gap-1 text-[10px] font-medium text-blue-700 hover:text-blue-800 hover:underline cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          <RefreshCw className={`w-3 h-3 ${syncingPlatform === acc.platform ? 'animate-spin' : ''}`} />
                          <span>{syncingPlatform === acc.platform ? 'Syncing...' : 'Sync'}</span>
                        </button>
                        {acc.lastError && acc.platform === 'google_business' && (
                          <button
                            type="button"
                            onClick={() => onNavigate('google')}
                            className="text-[10px] font-medium text-amber-800 hover:text-amber-950 hover:underline cursor-pointer whitespace-nowrap"
                          >
                            OAuth
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(acc.platform === 'google_business' ? 'google' : 'meta_connections')
                        }
                        className="inline-flex items-center gap-1 text-[10px] font-medium text-blue-700 hover:text-blue-800 hover:underline cursor-pointer whitespace-nowrap"
                      >
                        <span>
                          {acc.connectionStatus === 'expired'
                            ? 'Reconnect'
                            : acc.platform === 'google_business'
                              ? 'Authorize'
                              : 'Connect'}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </section>

      {/* Main Sub-Navigation */}
      <div className="border-b border-slate-200 flex items-center gap-6 overflow-x-auto">
        {(
          [
            { id: 'posts', label: `All Posts (${overview?.summary.totalPosts ?? '—'})` },
            { id: 'post_detail', label: 'Post Details' },
            {
              id: 'sentiment',
              label: `Sentiment Intelligence (${overview?.summary.totalCommentsAndReviews ?? '—'})`,
            },
            {
              id: 'replies',
              label: `AI Reply Assistant (${overview?.summary.unrepliedCount ?? '—'} pending)`,
            },
            { id: 'growth', label: 'Social Growth Intelligence' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`pb-3 text-xs font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === tab.id
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* =================================================================== */}
      {/* TAB 1: ALL POSTS + PLATFORM FILTERS + SEPARATE GBP PROFILE METRICS  */}
      {/* =================================================================== */}
      {activeTab === 'posts' && (
        <div className="space-y-6">
          {/* Aggregate KPI Row */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-medium text-slate-500">Tracked Posts</p>
                {canManage && (
                  <button
                    type="button"
                    disabled={syncingPlatform !== null}
                    onClick={() => void handleSyncPlatforms('all')}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 disabled:opacity-50 cursor-pointer"
                    title="Fetch latest posts from connected Facebook, Instagram, and Google Business Profile accounts"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncingPlatform !== null ? 'animate-spin' : ''}`} />
                    {syncingPlatform !== null ? 'Fetching...' : 'Fetch'}
                  </button>
                )}
              </div>
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {syncingPlatform !== null && (overview?.summary.totalPosts === 0 || !overview)
                  ? '…'
                  : (overview?.summary.totalPosts ?? '—')}
              </p>
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 font-mono tabular-nums mt-1">
                <button
                  type="button"
                  onClick={() => setPlatformFilter(platformFilter === 'facebook' ? 'all' : 'facebook')}
                  className={`hover:text-slate-900 cursor-pointer ${
                    platformFilter === 'facebook' ? 'text-slate-900 font-semibold underline' : ''
                  }`}
                >
                  FB {overview?.summary.facebookPosts ?? '—'}
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => setPlatformFilter(platformFilter === 'instagram' ? 'all' : 'instagram')}
                  className={`hover:text-slate-900 cursor-pointer ${
                    platformFilter === 'instagram' ? 'text-slate-900 font-semibold underline' : ''
                  }`}
                >
                  IG {overview?.summary.instagramPosts ?? '—'}
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={() =>
                    setPlatformFilter(platformFilter === 'google_business' ? 'all' : 'google_business')
                  }
                  className={`hover:text-slate-900 cursor-pointer ${
                    platformFilter === 'google_business' ? 'text-slate-900 font-semibold underline' : ''
                  }`}
                >
                  GBP {overview?.summary.googlePosts ?? '—'}
                </button>
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-medium text-slate-500">Total Reach</p>
                {canManage && (
                  <button
                    type="button"
                    disabled={syncingPlatform !== null}
                    onClick={() => void handleSyncPlatforms('all')}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 disabled:opacity-50 cursor-pointer"
                    title="Fetch live post reach & views from Meta Graph API"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncingPlatform !== null ? 'animate-spin' : ''}`} />
                    {syncingPlatform !== null ? 'Fetching...' : 'Fetch'}
                  </button>
                )}
              </div>
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {syncingPlatform !== null && overview?.summary.totalReach === null
                  ? '…'
                  : formatNumber(overview?.summary.totalReach)}
              </p>
              <p
                className="text-[11px] text-slate-500 font-mono tabular-nums mt-1 truncate"
                title={
                  overview?.summary.totalImpressions !== null &&
                  overview?.summary.totalImpressions !== undefined
                    ? `Total views / impressions: ${formatNumber(overview.summary.totalImpressions)}`
                    : undefined
                }
              >
                {syncingPlatform !== null
                  ? 'Fetching live reach...'
                  : reachBreakdown.fbReach !== null || reachBreakdown.igReach !== null
                    ? `FB ${formatNumber(reachBreakdown.fbReach)} · IG ${formatNumber(reachBreakdown.igReach)}`
                    : overview?.summary.totalImpressions !== null &&
                        overview?.summary.totalImpressions !== undefined
                      ? `Views ${formatNumber(overview.summary.totalImpressions)}`
                      : !reachBreakdown.hasActiveMetaToken
                        ? 'Connect Meta to fetch reach'
                        : 'Click Fetch for post reach'}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-[11px] font-medium text-slate-500">Total Engagement</p>
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {formatNumber(overview?.summary.totalEngagement)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">Reactions + Comments + Shares</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-[11px] font-medium text-slate-500">Avg Engagement Rate</p>
              <p className="text-2xl font-semibold font-mono tabular-nums text-blue-700 mt-1">
                {overview?.summary.avgEngagementRatePct !== null &&
                overview?.summary.avgEngagementRatePct !== undefined
                  ? `${overview.summary.avgEngagementRatePct}%`
                  : 'N/A'}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">Engagement ÷ Reach × 100</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-[11px] font-medium text-slate-500">Comments &amp; Reviews</p>
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {overview?.summary.totalCommentsAndReviews ?? '—'}
              </p>
              <p className="text-[11px] text-amber-700 font-mono tabular-nums mt-1">
                {overview?.summary.unrepliedCount ?? '—'} awaiting reply
              </p>
            </div>
          </div>

          {/* Separate Google Business Profile Performance Card (NEVER mixed into post likes/reach) */}
          {overview?.gbpProfilePerformance && (
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-emerald-700" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    Google Business Profile — Profile-Level Performance
                  </h2>
                </div>
                <span className="text-[11px] text-slate-500">
                  Reported separately from Local Post metrics (GBP does not expose post likes/shares/reach)
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                {[
                  { label: 'Calls', value: overview.gbpProfilePerformance.calls },
                  { label: 'Website Clicks', value: overview.gbpProfilePerformance.websiteClicks },
                  { label: 'Direction Requests', value: overview.gbpProfilePerformance.directionRequests },
                  { label: 'Search Impressions', value: overview.gbpProfilePerformance.searchImpressions },
                  { label: 'Maps Impressions', value: overview.gbpProfilePerformance.mapsImpressions },
                  { label: 'Total Profile Views', value: overview.gbpProfilePerformance.totalProfileViews },
                ].map((m) => (
                  <div key={m.label} className="bg-slate-50 rounded-md p-3">
                    <p className="text-[11px] text-slate-500">{m.label}</p>
                    <p className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                      {formatNumber(m.value)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 30-Day Engagement Rate Anomaly Alerts */}
          <EngagementRateAlertsPanel
            alertsSummary={overview?.engagementAlerts}
            thresholdPct={alertThresholdPct}
            dismissedIds={dismissedAlertIds}
            canManage={canManage}
            classifyingTags={classifyingTags}
            onThresholdChange={(next) => setAlertThresholdPct(next)}
            onInspectPost={(postId) => handleOpenPostDetail(postId)}
            onDismissAlert={(alertId) =>
              setDismissedAlertIds((prev) => {
                const next = new Set(prev);
                next.add(alertId);
                return next;
              })
            }
            onRestoreDismissed={() => setDismissedAlertIds(new Set())}
            onAutoClassifyTags={() => void handleAutoClassifyTags()}
          />

          {/* Filter Toolbar */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All Platforms' },
                  { id: 'facebook', label: 'Facebook' },
                  { id: 'instagram', label: 'Instagram' },
                  { id: 'google_business', label: 'Google Business Profile' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPlatformFilter(p.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap shrink-0 ${
                    platformFilter === p.id
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search caption or post ID..."
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-md w-48"
              />
              <select
                value={alertTableFilter}
                onChange={(e) => setAlertTableFilter(e.target.value as any)}
                aria-label="Filter posts by engagement alert status"
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="all">All Alert States</option>
                <option value="flagged">Flagged Outliers Only</option>
                <option value="high">Above 30d Avg</option>
                <option value="low">Below 30d Avg</option>
              </select>
              <select
                value={contentTypeFilter}
                onChange={(e) => setContentTypeFilter(e.target.value)}
                aria-label="Filter posts by AI content type"
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="all">All Content Types</option>
                {(
                  [
                    'Promo',
                    'Behind-the-scenes',
                    'Community',
                    'Menu Showcase',
                    'Seasonal & Festival',
                    'Customer Proof',
                    'Announcement',
                  ] as SocialPostContentTag[]
                ).map((tag) => (
                  <option key={tag} value={tag}>
                    {tag}
                  </option>
                ))}
                <option value="untagged">Untagged</option>
              </select>
              <select
                value={postTypeFilter}
                onChange={(e) => setPostTypeFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="all">All Post Types</option>
                <option value="Image">Image</option>
                <option value="Reel">Reel</option>
                <option value="Video">Video</option>
                <option value="Carousel">Carousel</option>
                <option value="Google Update">Google Update</option>
              </select>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="publishedAt">Newest First</option>
                <option value="engagement">Highest Engagement</option>
                <option value="reach">Highest Reach</option>
                <option value="engagementRate">Highest Engagement Rate</option>
              </select>
            </div>
          </div>

          {/* Unified Posts Table */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <ResponsiveTableContainer>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Post &amp; Platform</th>
                    <th className="py-2.5 px-4">Type &amp; Published (IST)</th>
                    <th className="py-2.5 px-4 text-right">Likes / Comm. / Shares</th>
                    <th className="py-2.5 px-4 text-right">Reach</th>
                    <th className="py-2.5 px-4 text-right">Engagement</th>
                    <th className="py-2.5 px-4 text-right">Eng. Rate</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {(() => {
                    const visiblePosts = (overview?.posts || []).filter((post) => {
                      if (alertTableFilter === 'all') return true;
                      if (alertTableFilter === 'flagged') return Boolean(post.engagementAlert);
                      return post.engagementAlert?.alertType === alertTableFilter;
                    });
                    if (loadingOverview && !overview) {
                      return (
                        <tr>
                          <td colSpan={7} className="py-10 text-center text-slate-500">
                            Loading synchronized social posts...
                          </td>
                        </tr>
                      );
                    }
                    if (visiblePosts.length === 0) {
                      return (
                        <tr>
                          <td colSpan={7} className="py-10 text-center text-slate-500 space-y-2">
                            <p>No social posts matched the selected filters.</p>
                            <p className="text-[11px] text-slate-400">
                              {alertTableFilter !== 'all'
                                ? 'Switch the Alert State filter back to "All Alert States" or adjust alert sensitivity.'
                                : 'Click "Sync All Platforms" to pull live posts, insights, comments & reviews from your connected Facebook, Instagram, and Google Business accounts.'}
                            </p>
                          </td>
                        </tr>
                      );
                    }
                    return visiblePosts.map((post) => (
                      <tr key={post.id} className="hover:bg-slate-50/70 align-top">
                        <td className="py-3 px-4 max-w-md">
                          <div className="flex items-start gap-3">
                            {post.thumbnailUrl || post.mediaUrl ? (
                              <img
                                src={post.thumbnailUrl || post.mediaUrl || ''}
                                alt={post.postType}
                                referrerPolicy="no-referrer"
                                className="w-12 h-12 rounded object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div className="w-12 h-12 rounded bg-slate-100 flex items-center justify-center shrink-0">
                                <PlatformIcon platform={post.platform} className="w-5 h-5" />
                              </div>
                            )}
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-1.5">
                                <PlatformIcon platform={post.platform} className="w-3.5 h-3.5 shrink-0" />
                                <span className="font-semibold text-slate-900 truncate">
                                  {post.accountName}
                                </span>
                              </div>
                              <p className="text-slate-600 line-clamp-2">
                                {post.caption || '(No caption text)'}
                              </p>
                              <p className="text-[10px] font-mono text-slate-400 truncate">
                                ID: {post.externalPostId}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <p className="font-medium text-slate-800">
                            {post.postType}
                            {post.contentType ? (
                              <span className="font-normal text-slate-500"> · {post.contentType}</span>
                            ) : null}
                          </p>
                          <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                            {post.publishedAtIst || post.publishedAt}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                          {post.platform === 'google_business' ? (
                            <span className="text-slate-400 text-[11px]">
                              Views {formatNumber(post.latestMetrics?.views ?? post.latestMetrics?.impressions)} · CTA{' '}
                              {formatNumber(post.latestMetrics?.ctaClicks ?? post.latestMetrics?.linkClicks)}
                            </span>
                          ) : (
                            <span>
                              {formatNumber(post.latestMetrics?.likes)} / {formatNumber(post.latestMetrics?.comments)} /{' '}
                              {formatNumber(post.latestMetrics?.shares)}
                            </span>
                          )}
                          {post.sentimentSummary.analyzed > 0 && (
                            <span className="block text-[10px] text-slate-500">
                              Sentiment +{post.sentimentSummary.positive} / -{post.sentimentSummary.negative}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                          {formatNumber(post.latestMetrics?.reach)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                          {formatNumber(post.latestMetrics?.engagement)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              post.engagementAlert?.alertType === 'high'
                                ? 'text-emerald-700'
                                : post.engagementAlert?.alertType === 'low'
                                  ? 'text-red-600'
                                  : 'text-blue-700'
                            }`}
                          >
                            {post.latestMetrics?.engagementRate !== null &&
                            post.latestMetrics?.engagementRate !== undefined
                              ? `${post.latestMetrics.engagementRate}%`
                              : 'N/A'}
                          </span>
                          {post.engagementAlert && (
                            <span
                              className={`block text-[10px] font-medium mt-0.5 ${
                                post.engagementAlert.alertType === 'high'
                                  ? 'text-emerald-700'
                                  : 'text-red-600'
                              }`}
                              title={post.engagementAlert.headline}
                            >
                              {post.engagementAlert.alertType === 'high' ? '▲' : '▼'}{' '}
                              {post.engagementAlert.deltaPctVsAvg !== null
                                ? `${post.engagementAlert.deltaPctVsAvg > 0 ? '+' : ''}${post.engagementAlert.deltaPctVsAvg}%`
                                : `${post.engagementAlert.deltaPp > 0 ? '+' : ''}${post.engagementAlert.deltaPp}pp`}{' '}
                              vs 30d avg
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleOpenPostDetail(post.id)}
                            className="px-2.5 py-1 text-[11px] font-medium text-white bg-slate-900 hover:bg-slate-800 rounded cursor-pointer whitespace-nowrap"
                          >
                            View Details
                          </button>
                        </td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: UNIFIED SOCIAL MEDIA POST DETAIL SCREEN                      */}
      {/* =================================================================== */}
      {activeTab === 'post_detail' && (
        <PostDetail
          posts={overview?.posts || []}
          selectedPostId={selectedPostId}
          postDetail={postDetail}
          loadingDetail={loadingDetail}
          canManage={canManage}
          refreshingPostMetrics={refreshingPostMetrics}
          trendChartMode={trendChartMode}
          suggestingReply={suggestingReply}
          suggestingCommentId={suggestingCommentId}
          replySuggestions={replySuggestions}
          replySuggestionError={replySuggestionError}
          onBackToPosts={() => setActiveTab('posts')}
          onSelectPost={(postId) => {
            setSelectedPostId(postId);
            setReplySuggestions(null);
            setReplySuggestionError(null);
          }}
          onRefreshPostMetrics={(postId) => void handleRefreshSinglePost(postId)}
          onTrendChartModeChange={setTrendChartMode}
          onOpenReplyAssistant={(commentId) => {
            if (commentId !== undefined) setSelectedCommentId(commentId);
            setActiveTab('replies');
          }}
          onSuggestReply={(postId, commentId) => void handleSuggestPostReply(postId, commentId ?? null)}
          onClearReplySuggestions={() => {
            setReplySuggestions(null);
            setReplySuggestionError(null);
          }}
        />
      )}

      {/* =================================================================== */}
      {/* TAB 3: CUSTOMER COMMENT & REVIEW SENTIMENT INTELLIGENCE             */}
      {/* =================================================================== */}
      {activeTab === 'sentiment' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={sentimentPlatformFilter}
                onChange={(e) => setSentimentPlatformFilter(e.target.value as any)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="all">All Platforms</option>
                <option value="facebook">Facebook</option>
                <option value="instagram">Instagram</option>
                <option value="google_business">Google Business Profile</option>
              </select>
              <select
                value={sentimentCategoryFilter}
                onChange={(e) => setSentimentCategoryFilter(e.target.value as any)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="all">All Sentiments</option>
                <option value="Positive">Positive</option>
                <option value="Negative">Negative</option>
                <option value="Neutral">Neutral</option>
                <option value="Mixed">Mixed</option>
              </select>
              <select
                value={sentimentProductFilter}
                onChange={(e) => setSentimentProductFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="all">All Products</option>
                {(sentimentData?.summary.mostAppreciatedProducts || []).map((p) => (
                  <option key={p.product} value={p.product}>
                    {p.product} ({p.totalMentions})
                  </option>
                ))}
              </select>
              {sentimentCategoryFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setSentimentCategoryFilter('all')}
                  className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                >
                  Clear Sentiment Drill-Down
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={analyzingSentiment}
              onClick={() => void handleAnalyzeSentiment(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {analyzingSentiment
                  ? 'Analyzing EN/TA/Tanglish...'
                  : `Analyze Unanalyzed (${sentimentData?.summary.unanalyzedCount ?? '—'})`}
              </span>
            </button>
          </div>

          {/* Interactive Sentiment Category Drill-Down Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {(sentimentData?.charts.bySentiment || []).map((card) => {
              const isSelected = sentimentCategoryFilter === card.category;
              return (
                <button
                  key={card.category}
                  type="button"
                  onClick={() =>
                    setSentimentCategoryFilter(isSelected ? 'all' : card.category)
                  }
                  className={`text-left bg-white border rounded-lg p-4 transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-slate-900 ring-1 ring-slate-900'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-600">{card.category}</span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500">
                      {card.pct !== null ? `${card.pct}%` : '—'}
                    </span>
                  </div>
                  <p
                    className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${
                      card.category === 'Positive'
                        ? 'text-emerald-700'
                        : card.category === 'Negative'
                          ? 'text-red-700'
                          : card.category === 'Mixed'
                            ? 'text-amber-700'
                            : 'text-slate-900'
                    }`}
                  >
                    {card.count}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    {isSelected ? 'Showing filtered comments' : 'Click to drill down'}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Interactive Charts by Platform and Date (IST) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">Sentiment by Platform</h3>
              {(sentimentData?.charts.byPlatform || []).length === 0 ? (
                <p className="text-xs text-slate-500 py-10 text-center">
                  Run sentiment analysis to plot platform sentiment comparison.
                </p>
              ) : (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={sentimentData?.charts.byPlatform || []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="platform" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="Positive" stackId="a" fill="#047857" />
                      <Bar dataKey="Neutral" stackId="a" fill="#64748B" />
                      <Bar dataKey="Mixed" stackId="a" fill="#D97706" />
                      <Bar dataKey="Negative" stackId="a" fill="#DC2626" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">Sentiment Trend by Date (IST)</h3>
              {(sentimentData?.charts.byDate || []).length === 0 ? (
                <p className="text-xs text-slate-500 py-10 text-center">
                  No dated sentiment records yet.
                </p>
              ) : (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={sentimentData?.charts.byDate || []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="Positive" stackId="d" fill="#047857" />
                      <Bar dataKey="Mixed" stackId="d" fill="#D97706" />
                      <Bar dataKey="Negative" stackId="d" fill="#DC2626" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Top Complaints, Most Appreciated Products, Customer-Requested Items */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <ThumbsDown className="w-3.5 h-3.5 text-red-600" />
                <span>Top Customer Complaints</span>
              </h3>
              {(sentimentData?.summary.topComplaints || []).length === 0 ? (
                <p className="text-xs text-slate-500">No repeated complaints detected.</p>
              ) : (
                <ul className="divide-y divide-slate-100 text-xs">
                  {(sentimentData?.summary.topComplaints || []).map((c) => (
                    <li key={c.category} className="py-1.5 flex items-center justify-between">
                      <span className="text-slate-700">{c.category}</span>
                      <span className="font-mono tabular-nums font-semibold text-red-700">{c.count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <ThumbsUp className="w-3.5 h-3.5 text-emerald-600" />
                <span>Most Appreciated Products</span>
              </h3>
              {(sentimentData?.summary.mostAppreciatedProducts || []).length === 0 ? (
                <p className="text-xs text-slate-500">No product mentions extracted yet.</p>
              ) : (
                <ul className="divide-y divide-slate-100 text-xs">
                  {(sentimentData?.summary.mostAppreciatedProducts || []).map((p) => (
                    <li key={p.product} className="py-1.5 flex items-center justify-between">
                      <span className="text-slate-700">{p.product}</span>
                      <span className="font-mono tabular-nums font-semibold text-emerald-700">
                        {p.positiveCount} / {p.totalMentions}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-blue-700" />
                <span>Customer-Requested Menu Items</span>
              </h3>
              {(sentimentData?.summary.requestedMenuItems || []).length === 0 ? (
                <p className="text-xs text-slate-500">No new menu item requests logged yet.</p>
              ) : (
                <ul className="divide-y divide-slate-100 text-xs">
                  {(sentimentData?.summary.requestedMenuItems || []).map((r) => (
                    <li key={r.item} className="py-1.5 flex items-center justify-between">
                      <span className="text-slate-700">{r.item}</span>
                      <span className="font-mono tabular-nums font-semibold text-blue-700">{r.count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Drill-Down Original Comments & Reviews Table */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Original Comments &amp; Reviews ({sentimentData?.items.length ?? '—'})
              </h3>
              <span className="text-[11px] font-mono text-slate-500">
                Escalations: {sentimentData?.summary.escalationsCount ?? '—'} · Sarcasm Detected:{' '}
                {sentimentData?.summary.sarcasmDetectedCount ?? '—'}
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {loadingSentiment && !sentimentData ? (
                <p className="p-8 text-center text-xs text-slate-500">Loading sentiment records...</p>
              ) : (sentimentData?.items || []).length === 0 ? (
                <p className="p-8 text-center text-xs text-slate-500">
                  No comments or reviews match the current filter.
                </p>
              ) : (
                (sentimentData?.items || []).map((item) => (
                  <div key={item.id} className="p-4 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 text-xs">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <PlatformIcon platform={item.platform} className="w-3.5 h-3.5" />
                        <span className="font-semibold text-slate-900">{item.authorName}</span>
                        <span className="text-[11px] text-slate-500 uppercase font-mono">
                          {item.targetType}
                        </span>
                        {item.rating && (
                          <span className="font-mono font-semibold text-amber-700">{item.rating}★</span>
                        )}
                        <span className="text-[11px] font-mono text-slate-400">
                          {item.commentedAtIst}
                        </span>
                        <span className="text-[11px] text-slate-600">
                          · {LANGUAGE_LABELS[item.sentiment?.detectedLanguage || item.detectedLanguage] || item.detectedLanguage}
                        </span>
                      </div>
                      <p className="text-slate-800 leading-relaxed">{item.message}</p>
                      {item.sentiment && (
                        <div className="flex flex-wrap items-center gap-3 text-[11px] pt-1">
                          <span
                            className={`font-semibold ${
                              item.sentiment.sentiment === 'Positive'
                                ? 'text-emerald-700'
                                : item.sentiment.sentiment === 'Negative'
                                  ? 'text-red-700'
                                  : item.sentiment.sentiment === 'Mixed'
                                    ? 'text-amber-700'
                                    : 'text-slate-600'
                            }`}
                          >
                            {item.sentiment.sentiment} ({item.sentiment.sentimentScore})
                          </span>
                          <span className="text-slate-600">
                            Intents: {item.sentiment.intents.join(', ')}
                          </span>
                          {item.sentiment.sarcasmDetected && (
                            <span className="text-amber-800 font-semibold">Sarcasm Detected</span>
                          )}
                          {item.sentiment.escalationRequired && (
                            <span className="text-red-700 font-semibold">Escalation Required</span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCommentId(item.id);
                          setActiveTab('replies');
                        }}
                        className="px-3 py-1.5 text-[11px] font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
                      >
                        {item.replyStatus === 'published' ? 'View Reply' : 'AI Reply Assistant'}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: AI CUSTOMER REPLY ASSISTANT (DRAFT -> APPROVE -> PUBLISH)    */}
      {/* =================================================================== */}
      {activeTab === 'replies' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Inbox Column */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
            <div className="p-3.5 border-b border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5 text-slate-600" />
                  <span>Comments &amp; Reviews Inbox ({filteredReplyInbox.length})</span>
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={replyPlatformFilter}
                  onChange={(e) => setReplyPlatformFilter(e.target.value as any)}
                  className="flex-1 px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                >
                  <option value="all">All Platforms</option>
                  <option value="facebook">Facebook</option>
                  <option value="instagram">Instagram</option>
                  <option value="google_business">Google Business</option>
                </select>
                <select
                  value={replyStatusFilter}
                  onChange={(e) => setReplyStatusFilter(e.target.value as any)}
                  className="flex-1 px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                >
                  <option value="all">All Statuses</option>
                  <option value="unreplied">Pending Reply</option>
                  <option value="approved">Owner Approved</option>
                  <option value="published">Published</option>
                </select>
              </div>
            </div>

            <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
              {filteredReplyInbox.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">
                  No comments or reviews match the inbox filter.
                </p>
              ) : (
                filteredReplyInbox.map((item) => {
                  const active = selectedComment?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedCommentId(item.id)}
                      className={`w-full text-left p-3.5 space-y-1 transition-colors cursor-pointer ${
                        active ? 'bg-slate-900 text-white' : 'hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold truncate">{item.authorName}</span>
                        <span
                          className={`font-mono uppercase shrink-0 ${
                            active
                              ? 'text-slate-300'
                              : item.replyStatus === 'published'
                                ? 'text-emerald-700'
                                : item.replyStatus === 'approved'
                                  ? 'text-blue-700'
                                  : 'text-amber-700'
                          }`}
                        >
                          {item.replyStatus}
                        </span>
                      </div>
                      <p className={`text-xs line-clamp-2 ${active ? 'text-slate-200' : 'text-slate-600'}`}>
                        {item.message}
                      </p>
                      <div className={`flex items-center gap-2 text-[10px] ${active ? 'text-slate-300' : 'text-slate-400'}`}>
                        <span>{PLATFORM_LABELS[item.platform]}</span>
                        <span>·</span>
                        <span>{LANGUAGE_LABELS[item.detectedLanguage] || item.detectedLanguage}</span>
                        {item.sentiment && (
                          <>
                            <span>·</span>
                            <span>{item.sentiment.sentiment}</span>
                          </>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Approval & Publish Workflow Column */}
          <div className="lg:col-span-7 space-y-4">
            {!selectedComment ? (
              <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-xs text-slate-500">
                Select a customer comment or review on the left to generate multilingual 3-tone replies.
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
                {/* Original Message Header */}
                <div className="space-y-2 pb-4 border-b border-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <PlatformIcon platform={selectedComment.platform} />
                      <span className="font-semibold text-slate-900">{selectedComment.authorName}</span>
                      <span className="text-slate-400">·</span>
                      <span className="font-mono text-slate-500">{selectedComment.commentedAtIst}</span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-600">
                      Language: {LANGUAGE_LABELS[selectedComment.detectedLanguage] || selectedComment.detectedLanguage}
                    </span>
                  </div>
                  <p className="text-sm text-slate-900 leading-relaxed bg-slate-50 p-3.5 rounded-md">
                    {selectedComment.message}
                  </p>
                  {selectedComment.replyDraft?.escalationWarning && (
                    <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        <strong>Owner Escalation Alert:</strong> {selectedComment.replyDraft.escalationWarning}
                      </span>
                    </div>
                  )}
                </div>

                {/* Published Lock State */}
                {selectedComment.replyStatus === 'published' && selectedComment.publishedReplyText ? (
                  <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-md space-y-2 text-xs">
                    <p className="font-semibold text-emerald-900 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                      <span>Verified Published Reply (Duplicate Publishing Blocked)</span>
                    </p>
                    <p className="text-emerald-950 whitespace-pre-wrap">{selectedComment.publishedReplyText}</p>
                    {selectedComment.publishedReplyExternalId && (
                      <p className="text-[11px] font-mono text-emerald-700">
                        Platform Reply ID: {selectedComment.publishedReplyExternalId}
                      </p>
                    )}
                  </div>
                ) : (
                  <>
                    {/* Step 1: Generate 3-Tone Drafts */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs text-slate-600 font-medium">
                        Workflow: 1. Draft → 2. Preview &amp; Edit → 3. Owner Approval → 4. Publish &amp; Verify
                      </div>
                      <button
                        type="button"
                        disabled={busyReplyAction !== null}
                        onClick={() => void handleGenerateReplyDrafts(selectedComment.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>
                          {busyReplyAction === 'generate'
                            ? 'Generating 3 Tones...'
                            : selectedComment.replyDraft
                              ? 'Regenerate 3 Styles'
                              : 'Generate 3 Reply Styles'}
                        </span>
                      </button>
                    </div>

                    {/* Tone Switcher */}
                    {selectedComment.replyDraft && (
                      <div className="flex flex-wrap items-center gap-2">
                        {(['Friendly', 'Professional', 'Warm and personal'] as SocialReplyTone[]).map((tone) => (
                          <button
                            key={tone}
                            type="button"
                            onClick={() => handleSelectToneVariant(tone)}
                            className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap ${
                              selectedTone === tone
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {tone}
                          </button>
                        ))}
                        <span className="text-[11px] font-mono text-slate-500 ml-auto">
                          Draft v{selectedComment.replyDraft.version} · Status: {selectedComment.replyDraft.status}
                        </span>
                      </div>
                    )}

                    {/* Editor / Preview Box */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-medium text-slate-700">
                          {previewMode ? 'Reply Preview (Exact Text to Publish)' : 'Editable Reply Draft'}
                        </label>
                        <button
                          type="button"
                          onClick={() => setPreviewMode((p) => !p)}
                          className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                        >
                          {previewMode ? 'Switch to Edit' : 'Preview Reply'}
                        </button>
                      </div>
                      {previewMode ? (
                        <div className="p-4 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-900 whitespace-pre-wrap min-h-28">
                          {draftText || 'No reply text drafted yet.'}
                        </div>
                      ) : (
                        <textarea
                          rows={5}
                          value={draftText}
                          onChange={(e) => setDraftText(e.target.value)}
                          placeholder="Click 'Generate 3 Reply Styles' above to draft a culturally appropriate Tamil/English/Tanglish response..."
                          className="w-full p-3 text-xs border border-slate-300 rounded-md leading-relaxed"
                        />
                      )}
                      {draftHasUnsavedEdits && (
                        <p className="text-[11px] text-amber-700">
                          Text modified — saving edits increments draft version and requires fresh owner approval before publishing.
                        </p>
                      )}
                    </div>

                    {/* Action Bar: Save Edit, Owner Approve, Publish & Verify */}
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        disabled={!selectedComment.replyDraft || !draftText.trim() || busyReplyAction !== null}
                        onClick={() => void handleSaveReplyEdit(true)}
                        className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
                      >
                        {busyReplyAction === 'save' ? 'Saving...' : 'Save Edit & Preview'}
                      </button>

                      {canManage && (
                        <>
                          <button
                            type="button"
                            disabled={!selectedComment.replyDraft || !draftText.trim() || busyReplyAction !== null}
                            onClick={() => void handleApproveReply()}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>
                              {busyReplyAction === 'approve'
                                ? 'Approving...'
                                : isCurrentVersionApproved
                                  ? `Owner Approved (v${selectedComment.replyDraft?.version})`
                                  : 'Approve Reply (Owner)'}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={!isCurrentVersionApproved || busyReplyAction !== null}
                            onClick={() => void handlePublishReply()}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-md cursor-pointer whitespace-nowrap"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>
                              {busyReplyAction === 'publish'
                                ? 'Publishing...'
                                : `Publish to ${PLATFORM_LABELS[selectedComment.platform]}`}
                            </span>
                          </button>
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Reply Publication Audit Log */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h3 className="text-xs font-semibold text-slate-900">
                Reply Approval &amp; Publication Audit Log
              </h3>
              {(growthData?.publicationLogs || []).length === 0 ? (
                <p className="text-xs text-slate-500">No reply approvals or publications recorded yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {(growthData?.publicationLogs || []).slice(0, 8).map((log) => (
                    <div key={log.id} className="py-2 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-slate-900 uppercase">
                          {log.action}
                        </span>
                        <span className="text-slate-500"> · {PLATFORM_LABELS[log.platform]}</span>
                        <p className="text-[11px] text-slate-600 truncate">{log.publishedText}</p>
                        {log.errorMessage && (
                          <p className="text-[11px] text-red-600">{log.errorMessage}</p>
                        )}
                      </div>
                      <span className="text-[11px] font-mono text-slate-400 shrink-0">
                        {log.actorEmail || 'owner'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 5: SOCIAL GROWTH INTELLIGENCE (MEASURED FACTS vs AI PREDICTIONS)*/}
      {/* =================================================================== */}
      {activeTab === 'growth' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                SOCIAL GROWTH INTELLIGENCE
              </h2>
              <p className="text-xs text-slate-500">
                Historical post performance, IST posting windows, format winners, customer objections, and one-click Campaign Planner drafts.
              </p>
            </div>
            <button
              type="button"
              disabled={analyzingGrowth}
              onClick={() => void handleRunGrowthAnalysis()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {analyzingGrowth ? 'Analyzing Social Data...' : 'Run Social Growth Intelligence'}
              </span>
            </button>
          </div>

          {/* Best Timing (IST) & Format Performance */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-blue-700" />
                <span>Measured Best Posting Windows (Asia/Kolkata IST)</span>
              </h3>
              {(growthData?.analytics.timing.bestDays || []).length === 0 ? (
                <p className="text-xs text-slate-500">
                  Sync published posts to calculate real historical day-of-week &amp; hour engagement windows.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <p className="text-[11px] font-semibold text-slate-500 mb-2">TOP DAYS</p>
                    <ul className="divide-y divide-slate-100">
                      {(growthData?.analytics.timing.bestDays || []).slice(0, 5).map((d) => (
                        <li key={d.day} className="py-1.5 flex items-center justify-between">
                          <span className="font-medium text-slate-800">{d.day}</span>
                          <span className="font-mono tabular-nums text-slate-600">
                            {d.avgEngagement} avg eng ({d.postsCount})
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold text-slate-500 mb-2">TOP HOURS (IST)</p>
                    <ul className="divide-y divide-slate-100">
                      {(growthData?.analytics.timing.bestHours || []).slice(0, 5).map((h) => (
                        <li key={h.hour} className="py-1.5 flex items-center justify-between">
                          <span className="font-medium text-slate-800">{h.labelIst}</span>
                          <span className="font-mono tabular-nums text-slate-600">
                            {h.avgEngagement} avg eng ({h.postsCount})
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <BarChart3 className="w-4 h-4 text-emerald-700" />
                <span>Measured Content Format Performance</span>
              </h3>
              {(growthData?.analytics.formatPerformance || []).length === 0 ? (
                <p className="text-xs text-slate-500">No post format metrics recorded yet.</p>
              ) : (
                <ResponsiveTableContainer>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                        <th className="py-1.5">Format</th>
                        <th className="py-1.5 text-right">Posts</th>
                        <th className="py-1.5 text-right">Avg Eng.</th>
                        <th className="py-1.5 text-right">Avg ER</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {(growthData?.analytics.formatPerformance || []).map((f) => (
                        <tr key={f.format}>
                          <td className="py-2 font-sans font-medium text-slate-900">{f.format}</td>
                          <td className="py-2 text-right">{f.postsCount}</td>
                          <td className="py-2 text-right">{formatNumber(f.avgEngagement)}</td>
                          <td className="py-2 text-right text-blue-700 font-semibold">
                            {f.avgEngagementRatePct !== null ? `${f.avgEngagementRatePct}%` : 'N/A'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ResponsiveTableContainer>
              )}
            </div>
          </div>

          {/* Actionable Growth Insights List (Measured Facts vs AI Predictions) */}
          <div className="space-y-4">
            {loadingGrowth && !growthData ? (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
                Loading Social Growth Intelligence...
              </div>
            ) : (growthData?.insights || []).length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
                Click &ldquo;Run Social Growth Intelligence&rdquo; above to generate prioritized insights separating Measured Facts from AI Predictions.
              </div>
            ) : (
              (growthData?.insights || []).map((ins) => (
                <div key={ins.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                        <span
                          className={`font-semibold ${
                            ins.priority === 'P1'
                              ? 'text-red-700'
                              : ins.priority === 'P2'
                                ? 'text-amber-700'
                                : 'text-slate-600'
                          }`}
                        >
                          {ins.priority}
                        </span>
                        <span className="text-slate-300">|</span>
                        <span className="uppercase text-slate-500">{ins.insightType.replace(/_/g, ' ')}</span>
                        <span className="text-slate-300">|</span>
                        <span className="text-slate-500">Confidence: {ins.confidence}</span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900">{ins.title}</h3>
                    </div>

                    {canManage && (
                      <div className="flex items-center gap-2 shrink-0">
                        {ins.status === 'converted_to_campaign' ? (
                          <button
                            type="button"
                            onClick={() => onNavigate('campaigns')}
                            className="px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md cursor-pointer whitespace-nowrap"
                          >
                            View Draft in Campaign Planner
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={convertingInsightId === ins.id}
                            onClick={() => void handleCreateCampaignFromInsight(ins.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>
                              {convertingInsightId === ins.id
                                ? 'Creating Campaign Draft...'
                                : 'Create Campaign from Insight'}
                            </span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Strict Separation: Measured Facts vs AI Predictions */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div className="bg-slate-50 rounded-md p-3.5 space-y-1.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                        Measured Facts (Observed Data)
                      </p>
                      <ul className="list-disc pl-4 space-y-1 text-slate-700">
                        {(ins.measuredFacts || []).map((fact, idx) => (
                          <li key={idx}>{fact}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="bg-blue-50/50 rounded-md p-3.5 space-y-1.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-900">
                        AI Predictions &amp; Expected Outcome
                      </p>
                      <ul className="list-disc pl-4 space-y-1 text-slate-700">
                        {(ins.aiPredictions || []).map((pred, idx) => (
                          <li key={idx}>{pred}</li>
                        ))}
                      </ul>
                      <p className="text-slate-700 pt-1">
                        <strong>Expected Outcome:</strong> {ins.expectedOutcome}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 text-xs">
                    <div>
                      <span className="font-semibold text-slate-800">Why it matters: </span>
                      <span className="text-slate-600">{ins.reason}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-slate-800">Recommended Action: </span>
                      <span className="text-slate-700">{ins.recommendedAction}</span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
