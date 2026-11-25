import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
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
  apiRequest,
  type ReviewAnalysisItem,
  type ReviewItem,
  type ReviewResponseApprovalItem,
  type ReviewResponseItem,
  type ReviewResponseTemplateCategory,
  type ReviewResponseTemplateItem,
  type ReviewsOverviewMetrics,
  type ReviewSourceItem,
  type ReviewSyncLogItem,
  type WorkspaceData,
} from '../../lib/api';
import {
  AlertTriangle,
  Archive,
  BookText,
  Check,
  Copy,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Star,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';

type ReviewsTab =
  | 'overview'
  | 'inbox'
  | 'analysis'
  | 'responses'
  | 'templates'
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
  templates?: ReviewResponseTemplateItem[];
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

const TEMPLATE_CATEGORY_LABELS: Record<ReviewResponseTemplateCategory, string> = {
  positive: 'Positive Praise',
  neutral: 'Neutral Feedback',
  negative: 'Negative / Complaint',
  apology: 'Apology',
  service_recovery: 'Service Recovery',
  general: 'General',
};

const TEMPLATE_LANGUAGE_LABELS: Record<ReviewResponseTemplateItem['language'], string> = {
  en: 'English',
  ta: 'Tamil (தமிழ்)',
  bilingual: 'Bilingual (Tamil + English)',
};

const TEMPLATE_PLACEHOLDERS = [
  { token: '{{customerName}}', label: 'Customer Name' },
  { token: '{{restaurantName}}', label: 'Restaurant Name' },
  { token: '{{rating}}', label: 'Star Rating' },
] as const;

function applyTemplatePlaceholders(
  templateBody: string,
  context: {
    customerName?: string | null;
    restaurantName?: string | null;
    rating?: number | null;
  }
): string {
  const customerName = String(context.customerName || 'Valued Guest').trim() || 'Valued Guest';
  const restaurantName = String(context.restaurantName || 'our restaurant').trim() || 'our restaurant';
  const ratingText =
    typeof context.rating === 'number' && Number.isFinite(context.rating)
      ? `${context.rating}/5`
      : '';

  return String(templateBody || '')
    .replace(/\{\{\s*customerName\s*\}\}/gi, customerName)
    .replace(/\{\{\s*restaurantName\s*\}\}/gi, restaurantName)
    .replace(/\{\{\s*rating\s*\}\}/gi, ratingText);
}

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

  // Response Templates State
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [lastAppliedTemplateId, setLastAppliedTemplateId] = useState<number | null>(null);
  const [editingTemplateId, setEditingTemplateId] = useState<number | null>(null);
  const [tplTitle, setTplTitle] = useState('');
  const [tplCategory, setTplCategory] = useState<ReviewResponseTemplateCategory>('positive');
  const [tplLanguage, setTplLanguage] = useState<ReviewResponseTemplateItem['language']>('en');
  const [tplBody, setTplBody] = useState('');
  const [tplCategoryFilter, setTplCategoryFilter] = useState<'all' | ReviewResponseTemplateCategory>('all');
  const [tplSearch, setTplSearch] = useState('');
  const [confirmDeleteTemplateId, setConfirmDeleteTemplateId] = useState<number | null>(null);
  const [selectedTrendTopicKey, setSelectedTrendTopicKey] = useState<string>('all');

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

  const templates = useMemo(() => data?.templates || [], [data?.templates]);

  const sortedTemplatesForReview = useMemo(() => {
    if (!templates.length) return [];
    const targetSentiment = selectedReview
      ? String(analysesByReviewId.get(selectedReview.id)?.sentiment || selectedReview.sentiment || '').toLowerCase()
      : '';
    const isNegative = targetSentiment === 'negative' || (selectedReview ? selectedReview.rating <= 2 : false);
    const isNeutral = targetSentiment === 'neutral' || (selectedReview ? selectedReview.rating === 3 : false);

    const scoreTemplate = (tpl: ReviewResponseTemplateItem): number => {
      if (isNegative && (tpl.category === 'negative' || tpl.category === 'apology' || tpl.category === 'service_recovery')) {
        return 0;
      }
      if (isNeutral && tpl.category === 'neutral') return 0;
      if (!isNegative && !isNeutral && tpl.category === 'positive') return 0;
      if (tpl.category === 'general') return 1;
      return 2;
    };

    return [...templates].sort((a, b) => {
      const diff = scoreTemplate(a) - scoreTemplate(b);
      if (diff !== 0) return diff;
      return String(b.updatedAt).localeCompare(String(a.updatedAt));
    });
  }, [templates, selectedReview, analysesByReviewId]);

  const filteredTemplates = useMemo(() => {
    const q = tplSearch.trim().toLowerCase();
    return templates.filter((tpl) => {
      if (tplCategoryFilter !== 'all' && tpl.category !== tplCategoryFilter) return false;
      if (!q) return true;
      return (
        tpl.title.toLowerCase().includes(q) ||
        tpl.body.toLowerCase().includes(q) ||
        TEMPLATE_CATEGORY_LABELS[tpl.category].toLowerCase().includes(q)
      );
    });
  }, [templates, tplCategoryFilter, tplSearch]);

  useEffect(() => {
    if (!selectedReview) return;
    const resp = responsesByReviewId.get(selectedReview.id);
    setEditingDraftText(resp?.draftText || selectedReview.replyDraft || '');
    setEditingDestination(resp?.destinationPlatform || selectedReview.source || 'Google Business');
    setLastAppliedTemplateId(null);
  }, [selectedReview, responsesByReviewId]);

  useEffect(() => {
    if (!sortedTemplatesForReview.length) {
      setSelectedTemplateId('');
      return;
    }
    const stillExists = sortedTemplatesForReview.some((t) => String(t.id) === selectedTemplateId);
    if (!stillExists) {
      setSelectedTemplateId(String(sortedTemplatesForReview[0].id));
    }
  }, [sortedTemplatesForReview, selectedTemplateId]);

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
            ...(lastAppliedTemplateId ? { appliedTemplateId: lastAppliedTemplateId } : {}),
          }),
        }
      );
      setLastAppliedTemplateId(null);
      setActionMsg(
        res.approvalInvalidated
          ? `Saved edit (v${res.response.version}). Prior owner approval was automatically invalidated — fresh Owner Approval is required before publishing.`
          : `Saved response draft v${res.response.version}. Awaiting explicit Owner Approval before publishing.`
      );
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to save reply edit.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleInsertTemplate = (mode: 'replace' | 'append', overrideTemplateId?: number) => {
    const targetId = overrideTemplateId ?? Number(selectedTemplateId);
    const tpl = templates.find((t) => t.id === targetId);
    if (!tpl) {
      setError('Select a saved template to insert.');
      return;
    }
    if (!selectedReview) {
      setError('Select a review in Response Centre first.');
      return;
    }

    const rendered = applyTemplatePlaceholders(tpl.body, {
      customerName: selectedReview.authorName,
      restaurantName: workspace.restaurant.name,
      rating: selectedReview.rating,
    }).trim();

    setEditingDraftText((prev) => {
      if (mode === 'append' && prev.trim()) {
        return `${prev.trim()}\n\n${rendered}`;
      }
      return rendered;
    });
    setReplyLanguage(tpl.language);
    setLastAppliedTemplateId(tpl.id);
    setError(null);
    setActionMsg(
      `${mode === 'append' ? 'Appended' : 'Inserted'} template "${tpl.title}" into draft. Click "Save Edit (Bumps Version)" and obtain explicit Owner Approval before publishing.`
    );
  };

  const handleSaveDraftAsTemplate = () => {
    const draft = editingDraftText.trim();
    if (!draft) {
      setError('Write or generate a reply draft before saving it as a template.');
      return;
    }
    const inferredCategory: ReviewResponseTemplateCategory = selectedReview
      ? selectedReview.rating <= 2
        ? 'service_recovery'
        : selectedReview.rating === 3
          ? 'neutral'
          : 'positive'
      : 'general';
    const inferredLang: ReviewResponseTemplateItem['language'] =
      replyLanguage === 'ta' || replyLanguage === 'bilingual' ? replyLanguage : 'en';

    setEditingTemplateId(null);
    setTplTitle(
      selectedReview ? `${TEMPLATE_CATEGORY_LABELS[inferredCategory]} Reply` : 'Saved Review Reply'
    );
    setTplCategory(inferredCategory);
    setTplLanguage(inferredLang);
    setTplBody(draft.slice(0, 2000));
    setActiveTab('templates');
    setError(null);
    setActionMsg('Loaded current draft into the template editor. Name and save it for future reuse.');
  };

  const handleStartEditTemplate = (tpl: ReviewResponseTemplateItem) => {
    setEditingTemplateId(tpl.id);
    setTplTitle(tpl.title);
    setTplCategory(tpl.category);
    setTplLanguage(tpl.language);
    setTplBody(tpl.body);
    setConfirmDeleteTemplateId(null);
    setError(null);
  };

  const handleResetTemplateForm = () => {
    setEditingTemplateId(null);
    setTplTitle('');
    setTplCategory('positive');
    setTplLanguage('en');
    setTplBody('');
    setError(null);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = tplTitle.trim();
    const cleanBody = tplBody.trim();
    if (!cleanTitle || cleanTitle.length > 120) {
      setError('Template title must be between 1 and 120 characters.');
      return;
    }
    if (!cleanBody || cleanBody.length > 2000) {
      setError('Template body must be between 1 and 2000 characters.');
      return;
    }

    setBusyKey(editingTemplateId ? `update-tpl-${editingTemplateId}` : 'create-tpl');
    setError(null);
    try {
      const endpoint = editingTemplateId
        ? `/api/v1/restaurants/${restaurantId}/reviews-intel/templates/${editingTemplateId}`
        : `/api/v1/restaurants/${restaurantId}/reviews-intel/templates`;
      const method = editingTemplateId ? 'PUT' : 'POST';
      const res = await apiRequest<{ template: ReviewResponseTemplateItem }>(endpoint, {
        method,
        body: JSON.stringify({
          title: cleanTitle,
          category: tplCategory,
          language: tplLanguage,
          body: cleanBody,
        }),
      });
      setSelectedTemplateId(String(res.template.id));
      setActionMsg(
        editingTemplateId
          ? `Updated response template "${res.template.title}".`
          : `Saved new response template "${res.template.title}". Ready for quick insertion in Response Centre.`
      );
      handleResetTemplateForm();
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to save response template.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteTemplate = async (templateId: number) => {
    setBusyKey(`delete-tpl-${templateId}`);
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/reviews-intel/templates/${templateId}`, {
        method: 'DELETE',
      });
      if (editingTemplateId === templateId) {
        handleResetTemplateForm();
      }
      if (lastAppliedTemplateId === templateId) {
        setLastAppliedTemplateId(null);
      }
      setConfirmDeleteTemplateId(null);
      setActionMsg('Response template deleted.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete response template.');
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

  const overview = data?.overview;
  const sentimentTrends = overview?.sentimentTrends;
  const negativeTrendAlerts = sentimentTrends?.negativeTrendAlerts || [];

  const tabs: Array<{ id: ReviewsTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'inbox', label: 'Review Inbox' },
    { id: 'analysis', label: 'AI Review Analysis' },
    { id: 'responses', label: 'Response Centre' },
    { id: 'templates', label: `Response Templates (${templates.length})` },
    {
      id: 'trends',
      label:
        negativeTrendAlerts.length > 0
          ? `Review Trends (${negativeTrendAlerts.length} alert${negativeTrendAlerts.length === 1 ? '' : 's'})`
          : 'Review Trends',
    },
    { id: 'sources', label: 'Review Sources' },
    { id: 'settings', label: 'Settings' },
  ];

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
          {negativeTrendAlerts.length > 0 && (
            <div className="bg-rose-50/70 border border-rose-200 rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-rose-900">
                    Owner Alert: Significant negative sentiment trend detected in{' '}
                    {negativeTrendAlerts.map((a) => a.topicLabel).join(', ')}
                  </p>
                  <p className="text-xs text-rose-800 leading-relaxed">
                    {negativeTrendAlerts[0].summary}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTrendTopicKey(negativeTrendAlerts[0].topicKey);
                    setActiveTab('trends');
                  }}
                  className="px-3 py-1.5 text-xs font-medium bg-rose-700 hover:bg-rose-800 text-white rounded-md cursor-pointer whitespace-nowrap shrink-0"
                >
                  View Trend Analysis
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSentimentFilter('negative');
                    setActiveTab('inbox');
                  }}
                  className="px-3 py-1.5 text-xs font-medium bg-white border border-rose-200 hover:bg-rose-50 text-rose-900 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                >
                  Inspect Negative Reviews
                </button>
              </div>
            </div>
          )}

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
                const hasUnsavedDraftChanges =
                  (!resp && Boolean(editingDraftText.trim())) ||
                  (resp !== undefined &&
                    (resp.draftText.trim() !== editingDraftText.trim() ||
                      resp.destinationPlatform !== editingDestination));
                const isVersionApproved =
                  resp &&
                  !hasUnsavedDraftChanges &&
                  resp.status === 'approved' &&
                  resp.approvedVersion === resp.version &&
                  resp.approvedDestination === editingDestination;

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

                    {/* Quick-Insert Saved Response Templates */}
                    <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                          <BookText className="w-3.5 h-3.5 text-slate-600" />
                          <span>Quick-Insert Response Template</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('templates')}
                          className="text-xs font-medium text-blue-700 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Manage Templates ({templates.length})
                        </button>
                      </div>

                      {sortedTemplatesForReview.length === 0 ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                          <span>No saved response templates yet. Create reusable bilingual templates to speed up drafting.</span>
                          {userRole !== 'operator' && (
                            <button
                              type="button"
                              onClick={() => setActiveTab('templates')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Create Template
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                          <select
                            aria-label="Select response template"
                            value={selectedTemplateId}
                            onChange={(e) => setSelectedTemplateId(e.target.value)}
                            disabled={userRole === 'operator'}
                            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                          >
                            {sortedTemplatesForReview.map((tpl) => (
                              <option key={tpl.id} value={String(tpl.id)}>
                                {tpl.title} · {TEMPLATE_CATEGORY_LABELS[tpl.category]} · {tpl.language.toUpperCase()}
                              </option>
                            ))}
                          </select>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleInsertTemplate('replace')}
                              disabled={!selectedTemplateId || userRole === 'operator'}
                              className="px-2.5 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              Insert (Replace)
                            </button>
                            <button
                              type="button"
                              onClick={() => handleInsertTemplate('append')}
                              disabled={!selectedTemplateId || userRole === 'operator'}
                              className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              Append
                            </button>
                            <button
                              type="button"
                              onClick={handleSaveDraftAsTemplate}
                              disabled={!editingDraftText.trim() || userRole === 'operator'}
                              className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              Save Draft as Template
                            </button>
                          </div>
                        </div>
                      )}

                      <p className="text-[11px] text-slate-500">
                        Templates populate draft text only — saving creates a new draft version and still requires explicit Owner Approval before publishing.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-medium text-slate-800">
                          Reply Draft {resp ? `(v${resp.version} · Status: ${resp.status})` : '(Not drafted)'}
                        </label>
                        <button
                          type="button"
                          onClick={() => handleGenerateDraft(selectedReview.id)}
                          disabled={busyKey === `draft-${selectedReview.id}` || userRole === 'operator'}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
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
                        placeholder="Generate, insert a saved template, or write a reply in Tamil or English. Editing or inserting a template invalidates prior approval until saved and re-approved by the owner."
                        className="w-full px-3 py-2.5 text-xs border border-slate-200 rounded-md"
                      />
                      {((!resp && editingDraftText.trim()) ||
                        (resp && resp.draftText.trim() !== editingDraftText.trim())) && (
                        <p className="text-[11px] text-amber-800">
                          Unsaved draft changes detected. Click &ldquo;Save Edit (Bumps Version)&rdquo; before Owner Approval can be granted.
                        </p>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleSaveEditedDraft(selectedReview.id)}
                          disabled={!editingDraftText.trim() || busyKey === `save-draft-${selectedReview.id}` || userRole === 'operator'}
                          className="px-3 py-1.5 text-xs font-medium border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          {busyKey === `save-draft-${selectedReview.id}` ? 'Saving...' : 'Save Edit (Bumps Version)'}
                        </button>

                        <button
                          type="button"
                          onClick={() => copyDraftToClipboard(editingDraftText)}
                          disabled={!editingDraftText.trim()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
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
                              disabled={
                                !resp ||
                                hasUnsavedDraftChanges ||
                                Boolean(isVersionApproved) ||
                                busyKey === `approve-${selectedReview.id}`
                              }
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded-md cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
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

      {/* TAB 4B: RESPONSE TEMPLATES */}
      {activeTab === 'templates' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Create / Edit Template Form */}
          <form
            onSubmit={handleSaveTemplate}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4 self-start"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {editingTemplateId ? 'Edit Response Template' : 'Create Response Template'}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Reusable drafts for quick insertion. Every reply using a template still requires Owner Approval before publishing.
                </p>
              </div>
              {editingTemplateId && (
                <button
                  type="button"
                  onClick={handleResetTemplateForm}
                  className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer whitespace-nowrap shrink-0"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            {userRole === 'operator' && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md p-2.5">
                Role &lsquo;{userRole}&rsquo; has read-only access to templates. Owners and managers can create or modify saved templates.
              </p>
            )}

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-medium text-slate-700">Template Name</label>
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {tplTitle.length}/120
                </span>
              </div>
              <input
                type="text"
                required
                maxLength={120}
                disabled={userRole === 'operator'}
                value={tplTitle}
                onChange={(e) => setTplTitle(e.target.value)}
                placeholder="e.g. 5-Star Filter Coffee Thank You (Tamil)"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-white disabled:bg-slate-50"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-700">Category</label>
                <select
                  value={tplCategory}
                  disabled={userRole === 'operator'}
                  onChange={(e) => setTplCategory(e.target.value as ReviewResponseTemplateCategory)}
                  className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-md bg-slate-50"
                >
                  {(Object.keys(TEMPLATE_CATEGORY_LABELS) as ReviewResponseTemplateCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {TEMPLATE_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-700">Language</label>
                <select
                  value={tplLanguage}
                  disabled={userRole === 'operator'}
                  onChange={(e) => setTplLanguage(e.target.value as ReviewResponseTemplateItem['language'])}
                  className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-md bg-slate-50"
                >
                  {(Object.keys(TEMPLATE_LANGUAGE_LABELS) as Array<ReviewResponseTemplateItem['language']>).map((lang) => (
                    <option key={lang} value={lang}>
                      {TEMPLATE_LANGUAGE_LABELS[lang]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-slate-700">Template Body</label>
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {tplBody.length}/2000
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500">Insert placeholder:</span>
                {TEMPLATE_PLACEHOLDERS.map((ph) => (
                  <button
                    key={ph.token}
                    type="button"
                    disabled={userRole === 'operator'}
                    onClick={() =>
                      setTplBody((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${ph.token}`.slice(0, 2000))
                    }
                    className="px-2 py-0.5 text-[11px] font-mono bg-slate-100 hover:bg-slate-200 text-slate-700 rounded cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {ph.token}
                  </button>
                ))}
              </div>
              <textarea
                required
                rows={6}
                maxLength={2000}
                disabled={userRole === 'operator'}
                value={tplBody}
                onChange={(e) => setTplBody(e.target.value)}
                placeholder="Thank you {{customerName}} for your {{rating}} review of {{restaurantName}}! We look forward to welcoming you again."
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-white disabled:bg-slate-50"
              />
            </div>

            {tplBody.trim() && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-1">
                <p className="text-[11px] font-medium text-slate-600">
                  Live Preview ({selectedReview ? `using ${selectedReview.authorName}` : 'sample guest'})
                </p>
                <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                  {applyTemplatePlaceholders(tplBody, {
                    customerName: selectedReview?.authorName || 'Karthik',
                    restaurantName: workspace.restaurant.name,
                    rating: selectedReview?.rating ?? 5,
                  })}
                </p>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              {editingTemplateId && (
                <button
                  type="button"
                  onClick={handleResetTemplateForm}
                  className="px-3 py-2 text-xs font-medium border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={
                  userRole === 'operator' ||
                  busyKey === 'create-tpl' ||
                  busyKey === `update-tpl-${editingTemplateId}`
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                {busyKey === 'create-tpl' || busyKey === `update-tpl-${editingTemplateId}`
                  ? 'Saving...'
                  : editingTemplateId
                    ? 'Save Template Changes'
                    : 'Save Response Template'}
              </button>
            </div>
          </form>

          {/* Right: Saved Templates Library */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Saved Response Templates ({filteredTemplates.length})
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Click &ldquo;Use in Response Centre&rdquo; to insert a template into the active review draft for Owner Approval.
                </p>
              </div>
              <div className="relative min-w-[180px] sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={tplSearch}
                  onChange={(e) => setTplSearch(e.target.value)}
                  placeholder="Search templates..."
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setTplCategoryFilter('all')}
                className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap shrink-0 ${
                  tplCategoryFilter === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All
              </button>
              {(Object.keys(TEMPLATE_CATEGORY_LABELS) as ReviewResponseTemplateCategory[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setTplCategoryFilter(cat)}
                  className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap shrink-0 ${
                    tplCategoryFilter === cat ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {TEMPLATE_CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>

            {filteredTemplates.length === 0 ? (
              <div className="py-10 text-center space-y-1.5 border border-dashed border-slate-200 rounded-md">
                <p className="text-xs font-medium text-slate-700">
                  {templates.length === 0
                    ? 'No response templates saved yet.'
                    : 'No templates match your current filter.'}
                </p>
                <p className="text-[11px] text-slate-500">
                  Create templates on the left for positive praise, apologies, or service recovery in English or Tamil.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredTemplates.map((tpl) => (
                  <div key={tpl.id} className="py-4 first:pt-1 last:pb-1 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-semibold text-slate-900">{tpl.title}</h4>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          <span>{TEMPLATE_CATEGORY_LABELS[tpl.category]}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{TEMPLATE_LANGUAGE_LABELS[tpl.language]}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono tabular-nums">Used {tpl.usageCount || 0} times</span>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono tabular-nums">Updated {String(tpl.updatedAt).slice(0, 10)}</span>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTemplateId(String(tpl.id));
                            setActiveTab('responses');
                            if (selectedReview) {
                              handleInsertTemplate('replace', tpl.id);
                            }
                          }}
                          disabled={userRole === 'operator'}
                          className="px-2.5 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          Use in Response Centre
                        </button>
                        {userRole !== 'operator' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleStartEditTemplate(tpl)}
                              title="Edit template"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            {confirmDeleteTemplateId === tpl.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTemplate(tpl.id)}
                                  disabled={busyKey === `delete-tpl-${tpl.id}`}
                                  className="px-2.5 py-1.5 text-xs font-medium bg-red-600 hover:bg-red-700 text-white rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                                >
                                  {busyKey === `delete-tpl-${tpl.id}` ? 'Deleting...' : 'Confirm Delete'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteTemplateId(null)}
                                  className="px-2 py-1.5 text-xs text-slate-500 hover:text-slate-800 cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTemplateId(tpl.id)}
                                title="Delete template"
                                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium border border-slate-200 hover:bg-red-50 hover:border-red-200 hover:text-red-700 text-slate-500 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed bg-slate-50 border border-slate-100 rounded-md p-3">
                      {tpl.body}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: REVIEW TRENDS */}
      {activeTab === 'trends' && overview && (
        <div className="space-y-6">
          {(() => {
            const trends = overview.sentimentTrends;
            const topicList = trends?.topics || [];
            const activeTopic =
              selectedTrendTopicKey === 'all'
                ? null
                : topicList.find((t) => t.topicKey === selectedTrendTopicKey) || null;
            const activeTimeline = activeTopic ? activeTopic.timeline : trends?.overallTimeline || [];
            const coreTopicKeys = ['food_quality', 'service_speed', 'ambiance'];
            const coreTopics = coreTopicKeys
              .map((k) => topicList.find((t) => t.topicKey === k))
              .filter((t): t is NonNullable<typeof t> => Boolean(t));
            const granularityLabel =
              trends?.granularity === 'month'
                ? 'Monthly'
                : trends?.granularity === 'week'
                  ? 'Weekly'
                  : 'Daily';

            const activePosCount = activeTopic
              ? activeTopic.positiveCount
              : activeTimeline.reduce((s, p) => s + p.positive, 0);
            const activeNegCount = activeTopic
              ? activeTopic.negativeCount
              : activeTimeline.reduce((s, p) => s + p.negative, 0);
            const activeTotalCount = activeTopic
              ? activeTopic.totalMentions
              : activeTimeline.reduce((s, p) => s + p.total, 0);
            const activePosPct =
              activeTotalCount > 0 ? Math.round((activePosCount / activeTotalCount) * 100) : 0;
            const activeNegPct =
              activeTotalCount > 0 ? Math.round((activeNegCount / activeTotalCount) * 100) : 0;
            const activeNetScore =
              activeTotalCount > 0
                ? Math.round(((activePosCount - activeNegCount) / activeTotalCount) * 100)
                : 0;

            return (
              <>
                {/* Owner Negative Trend Alerts */}
                {negativeTrendAlerts.length > 0 ? (
                  <div className="bg-rose-50/60 border border-rose-200 rounded-lg divide-y divide-rose-200/70">
                    <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
                        <h3 className="text-sm font-semibold text-rose-950">
                          Owner Negative Sentiment Trend Alerts
                        </h3>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-rose-800">
                        {negativeTrendAlerts.length} active alert
                        {negativeTrendAlerts.length === 1 ? '' : 's'}
                      </span>
                    </div>

                    {negativeTrendAlerts.map((alert) => (
                      <div
                        key={alert.id}
                        className="px-5 py-4 flex flex-col lg:flex-row lg:items-start justify-between gap-4"
                      >
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span
                              className={`font-semibold uppercase tracking-wide text-[11px] ${
                                alert.severity === 'critical' ? 'text-rose-700' : 'text-amber-800'
                              }`}
                            >
                              {alert.severity === 'critical' ? 'Critical Alert' : 'Warning'}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="font-semibold text-slate-900">{alert.title}</span>
                          </div>
                          <p className="text-xs text-slate-700 leading-relaxed">{alert.summary}</p>
                          <p className="text-[11px] font-mono tabular-nums text-slate-600">
                            Recent negative: {alert.recentNegativePct}% ({alert.recentNegativeCount})
                            {alert.previousNegativePct !== null
                              ? ` · Earlier baseline: ${alert.previousNegativePct}%`
                              : ''}
                            {alert.deltaPct !== null
                              ? ` · Shift: ${alert.deltaPct >= 0 ? '+' : ''}${alert.deltaPct}%`
                              : ''}
                          </p>
                          <p className="text-xs text-slate-800 pt-0.5">
                            <span className="font-medium text-slate-900">Recommended action:</span>{' '}
                            {alert.recommendedAction}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setSelectedTrendTopicKey(alert.topicKey)}
                            className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Focus Topic Chart
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSentimentFilter('negative');
                              setActiveTab('inbox');
                            }}
                            className="px-3 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Inspect Negative Reviews
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="bg-white border border-slate-200 rounded-lg px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-slate-700">
                      <Check className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>
                        No significant negative sentiment trends detected across Food Quality, Service
                        Speed, or Ambiance for the current filter window.
                      </span>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500">
                      {trends?.totalAnalysedReviews ?? 0} reviews monitored · {granularityLabel} view
                    </span>
                  </div>
                )}

                {/* Primary Positive vs. Negative Sentiment Trend Chart */}
                <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Customer Sentiment Over Time{' '}
                        {activeTopic ? `— ${activeTopic.label}` : '— All Topics'}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                        {granularityLabel} buckets · Positive {activePosPct}% ({activePosCount}) ·
                        Negative {activeNegPct}% ({activeNegCount}) · Net{' '}
                        {activeNetScore >= 0 ? `+${activeNetScore}` : activeNetScore}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                      <button
                        type="button"
                        onClick={() => setSelectedTrendTopicKey('all')}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap shrink-0 border ${
                          selectedTrendTopicKey === 'all'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        All Topics
                      </button>
                      {topicList.map((topic) => (
                        <button
                          key={topic.topicKey}
                          type="button"
                          onClick={() => setSelectedTrendTopicKey(topic.topicKey)}
                          className={`px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap shrink-0 border ${
                            selectedTrendTopicKey === topic.topicKey
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {topic.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {activeTimeline.length === 0 ? (
                    <p className="text-xs text-slate-500 py-8 text-center">
                      No review sentiment history available for the selected filters.
                    </p>
                  ) : (
                    <div className="h-72">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={activeTimeline}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                          <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                          <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                          <Tooltip />
                          <Legend wrapperStyle={{ fontSize: 12 }} />
                          <Area
                            type="monotone"
                            dataKey="positive"
                            name="Positive"
                            stroke="#059669"
                            fill="#059669"
                            fillOpacity={0.14}
                            strokeWidth={2}
                          />
                          <Area
                            type="monotone"
                            dataKey="negative"
                            name="Negative"
                            stroke="#e11d48"
                            fill="#e11d48"
                            fillOpacity={0.16}
                            strokeWidth={2}
                          />
                          <Area
                            type="monotone"
                            dataKey="neutral"
                            name="Neutral"
                            stroke="#64748b"
                            fill="#64748b"
                            fillOpacity={0.08}
                            strokeWidth={1.5}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                {/* Core Key Topics Side-by-Side Trend Cards: Food Quality, Service Speed, Ambiance */}
                <div className="space-y-3">
                  <div className="flex items-baseline justify-between">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Key Topic Sentiment Trends
                    </h3>
                    <span className="text-xs text-slate-500">
                      Positive vs. negative trajectory for Food Quality, Service Speed, and Ambiance
                    </span>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {coreTopics.map((topic) => {
                      const hasAlert = negativeTrendAlerts.some(
                        (a) => a.topicKey === topic.topicKey
                      );
                      const isSelected = selectedTrendTopicKey === topic.topicKey;
                      return (
                        <div
                          key={topic.topicKey}
                          className={`bg-white border rounded-lg p-4 space-y-3 ${
                            hasAlert
                              ? 'border-rose-300'
                              : isSelected
                                ? 'border-slate-900'
                                : 'border-slate-200'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h4 className="text-sm font-semibold text-slate-900">
                                {topic.label}
                              </h4>
                              <p className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                                {topic.totalMentions} mention{topic.totalMentions === 1 ? '' : 's'}{' '}
                                · Pos {topic.positivePct}% · Neg {topic.negativePct}%
                              </p>
                            </div>
                            <div
                              className={`flex items-center gap-1 text-xs font-medium shrink-0 ${
                                topic.trendDirection === 'improving'
                                  ? 'text-emerald-700'
                                  : topic.trendDirection === 'declining'
                                    ? 'text-rose-700'
                                    : 'text-slate-600'
                              }`}
                            >
                              {topic.trendDirection === 'improving' ? (
                                <TrendingUp className="w-3.5 h-3.5" />
                              ) : topic.trendDirection === 'declining' ? (
                                <TrendingDown className="w-3.5 h-3.5" />
                              ) : (
                                <Minus className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {topic.trendDirection === 'improving'
                                  ? 'Improving'
                                  : topic.trendDirection === 'declining'
                                    ? 'Declining'
                                    : topic.trendDirection === 'stable'
                                      ? 'Stable'
                                      : 'Low data'}
                              </span>
                            </div>
                          </div>

                          {topic.timeline.length > 0 && topic.totalMentions > 0 ? (
                            <div className="h-36">
                              <ResponsiveContainer width="100%" height="100%">
                                <LineChart data={topic.timeline}>
                                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                                  <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={24} />
                                  <Tooltip />
                                  <Line
                                    type="monotone"
                                    dataKey="positive"
                                    name="Positive"
                                    stroke="#059669"
                                    strokeWidth={2}
                                    dot={{ r: 2.5 }}
                                  />
                                  <Line
                                    type="monotone"
                                    dataKey="negative"
                                    name="Negative"
                                    stroke="#e11d48"
                                    strokeWidth={2}
                                    dot={{ r: 2.5 }}
                                  />
                                </LineChart>
                              </ResponsiveContainer>
                            </div>
                          ) : (
                            <div className="h-36 flex items-center justify-center bg-slate-50 border border-slate-100 rounded text-xs text-slate-500">
                              No mentions logged for {topic.label} yet.
                            </div>
                          )}

                          <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px]">
                            <span className="font-mono tabular-nums text-slate-600">
                              Net:{' '}
                              <strong
                                className={
                                  topic.netSentimentScore > 0
                                    ? 'text-emerald-700'
                                    : topic.netSentimentScore < 0
                                      ? 'text-rose-700'
                                      : 'text-slate-700'
                                }
                              >
                                {topic.netSentimentScore >= 0
                                  ? `+${topic.netSentimentScore}`
                                  : topic.netSentimentScore}
                              </strong>
                              {topic.negativeDeltaPct !== null && (
                                <span
                                  className={`ml-2 ${
                                    topic.negativeDeltaPct >= 15
                                      ? 'text-rose-700'
                                      : topic.negativeDeltaPct <= -15
                                        ? 'text-emerald-700'
                                        : 'text-slate-500'
                                  }`}
                                >
                                  Neg Δ {topic.negativeDeltaPct >= 0 ? '+' : ''}
                                  {topic.negativeDeltaPct}%
                                </span>
                              )}
                            </span>
                            <button
                              type="button"
                              onClick={() => setSelectedTrendTopicKey(topic.topicKey)}
                              className="text-slate-700 hover:text-slate-950 font-medium underline underline-offset-2 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              {isSelected ? 'Focused' : 'Focus Chart'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Topic Sentiment Comparison Chart & Structured Breakdown Table */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Positive vs. Negative Sentiment by Topic
                    </h3>
                    {topicList.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        No topic sentiment breakdown available for current filters.
                      </p>
                    ) : (
                      <div className="h-64">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={topicList}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                            <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                            <Tooltip />
                            <Legend wrapperStyle={{ fontSize: 12 }} />
                            <Bar dataKey="positiveCount" name="Positive" fill="#059669" />
                            <Bar dataKey="neutralCount" name="Neutral" fill="#94a3b8" />
                            <Bar dataKey="negativeCount" name="Negative" fill="#e11d48" />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>

                  <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Topic Sentiment Trend Breakdown
                    </h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500">
                            <th className="py-2 pr-3 font-medium">Topic</th>
                            <th className="py-2 px-2 font-medium text-right">Mentions</th>
                            <th className="py-2 px-2 font-medium text-right">Pos %</th>
                            <th className="py-2 px-2 font-medium text-right">Neg %</th>
                            <th className="py-2 px-2 font-medium text-right">Neg Δ</th>
                            <th className="py-2 pl-2 font-medium text-right">Trend</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {topicList.map((t) => (
                            <tr
                              key={t.topicKey}
                              onClick={() => setSelectedTrendTopicKey(t.topicKey)}
                              className="hover:bg-slate-50 cursor-pointer"
                            >
                              <td className="py-2.5 pr-3 font-medium text-slate-900">{t.label}</td>
                              <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700">
                                {t.totalMentions}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono tabular-nums text-emerald-700">
                                {t.positivePct}%
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono tabular-nums text-rose-700">
                                {t.negativePct}%
                              </td>
                              <td
                                className={`py-2.5 px-2 text-right font-mono tabular-nums ${
                                  t.negativeDeltaPct !== null && t.negativeDeltaPct >= 15
                                    ? 'text-rose-700 font-semibold'
                                    : t.negativeDeltaPct !== null && t.negativeDeltaPct <= -15
                                      ? 'text-emerald-700 font-semibold'
                                      : 'text-slate-500'
                                }`}
                              >
                                {t.negativeDeltaPct !== null
                                  ? `${t.negativeDeltaPct >= 0 ? '+' : ''}${t.negativeDeltaPct}%`
                                  : '—'}
                              </td>
                              <td
                                className={`py-2.5 pl-2 text-right font-medium ${
                                  t.trendDirection === 'declining'
                                    ? 'text-rose-700'
                                    : t.trendDirection === 'improving'
                                      ? 'text-emerald-700'
                                      : 'text-slate-600'
                                }`}
                              >
                                {t.trendDirection === 'declining'
                                  ? 'Declining'
                                  : t.trendDirection === 'improving'
                                    ? 'Improving'
                                    : t.trendDirection === 'stable'
                                      ? 'Stable'
                                      : 'Low data'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                {/* Existing Topic Mention Volume Bar Chart */}
                <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                  <h3 className="text-sm font-semibold text-slate-900">Topic Mention Volume</h3>
                  {overview.recurringPatterns.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No topic data available for current filters.
                    </p>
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
              </>
            );
          })()}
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
              Automatic reply publishing is permanently disabled. Every AI-generated or template-inserted response requires explicit owner approval on the exact final text version and destination platform before release.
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
