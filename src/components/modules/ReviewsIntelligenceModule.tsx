import { useCallback, useEffect, useMemo, useState } from 'react';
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
  apiRequest,
  type CorrectiveActionItem,
  type CustomerExperienceReport,
  type FeedbackCategoryKey,
  type PlatformConnectionDiagnostic,
  type ReviewAnalysisItem,
  type ReviewExperienceSettings,
  type ReviewItem,
  type ReviewLanguageCode,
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
  BellRing,
  BookText,
  Check,
  ClipboardCheck,
  Copy,
  Download,
  FileBarChart2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings2,
  ShieldAlert,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

type ReviewsTab =
  | 'overview'
  | 'all_reviews'
  | 'reply_centre'
  | 'analytics'
  | 'complaints'
  | 'corrective_actions'
  | 'reports'
  | 'settings';

interface WebhookStatusSnapshot {
  endpointPath: string;
  appSecretConfigured: boolean;
  lastVerifiedAt: string | null;
  lastEventAt: string | null;
  eventsReceived: number;
  signatureRejectedCount: number;
  lastEventSummary: string | null;
}

interface ReviewsIntelPayload {
  reviews: ReviewItem[];
  allReviewsCount: number;
  analyses: ReviewAnalysisItem[];
  responses: ReviewResponseItem[];
  approvals: ReviewResponseApprovalItem[];
  sources: ReviewSourceItem[];
  syncLogs: ReviewSyncLogItem[];
  templates?: ReviewResponseTemplateItem[];
  correctiveActions?: CorrectiveActionItem[];
  settings?: ReviewExperienceSettings;
  platformDiagnostics?: PlatformConnectionDiagnostic[];
  webhookStatus?: WebhookStatusSnapshot;
  overview: ReviewsOverviewMetrics;
}

const PAANAGAM_DEFAULT_PRODUCTS = [
  'Filter Coffee',
  'Karupatti Coffee',
  'Sukku Coffee',
  'Ginger Tea',
  'Lemon Tea',
  'Bun Muska',
  'Pani Puri',
  'Chicken Pops',
  'Snacks',
];

const FEEDBACK_CATEGORY_LABELS: Record<FeedbackCategoryKey, string> = {
  taste: 'Taste',
  quality: 'Quality',
  pricing: 'Pricing',
  hygiene: 'Hygiene',
  staff_behaviour: 'Staff Behaviour',
  waiting_time: 'Waiting Time',
  ambience: 'Ambience',
  service: 'Service',
};

const LANGUAGE_LABELS: Record<ReviewLanguageCode, string> = {
  en: 'English',
  ta: 'தமிழ் (Tamil)',
  tanglish: 'Tanglish',
  bilingual: 'Bilingual (TA + EN)',
};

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
  bilingual: 'Bilingual (TA + EN)',
};

const TEMPLATE_PLACEHOLDERS = [
  { token: '{{customerName}}', label: 'Customer Name' },
  { token: '{{restaurantName}}', label: 'Restaurant Name' },
  { token: '{{rating}}', label: 'Star Rating' },
] as const;

const UNAPPROVED_OFFER_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /\b(full\s+refund|refund|money\s+back|cashback|reimburse|reimbursement)\b/i,
    reason: 'Mentions unapproved refund or reimbursement.',
  },
  {
    pattern: /\b(free\s+(?:coffee|tea|meal|drink|snack|item|order|dessert|voucher)|complimentary\s+(?:coffee|tea|meal|drink|snack|item)|on\s+the\s+house)\b/i,
    reason: 'Promises unapproved free/complimentary item.',
  },
  {
    pattern: /\b(\d{1,3}\s*%\s*(?:off|discount)|discount\s+(?:code|coupon|voucher)|gift\s+voucher|store\s+credit)\b/i,
    reason: 'Promises unapproved discount, coupon, or voucher.',
  },
];

function checkClientSafetyGuardrail(text: string): string | null {
  for (const rule of UNAPPROVED_OFFER_PATTERNS) {
    if (rule.pattern.test(text)) return rule.reason;
  }
  return null;
}

function applyTemplatePlaceholders(
  templateBody: string,
  context: {
    customerName?: string | null;
    restaurantName?: string | null;
    rating?: number | null;
  }
): string {
  const customerName = String(context.customerName || 'Valued Guest').trim() || 'Valued Guest';
  const restaurantName = String(context.restaurantName || 'Paanagam').trim() || 'Paanagam';
  const ratingText =
    typeof context.rating === 'number' && Number.isFinite(context.rating)
      ? `${context.rating}/5`
      : '';

  return String(templateBody || '')
    .replace(/\{\{\s*customerName\s*\}\}/gi, customerName)
    .replace(/\{\{\s*restaurantName\s*\}\}/gi, restaurantName)
    .replace(/\{\{\s*rating\s*\}\}/gi, ratingText);
}

function formatShortDate(value?: string | null): string {
  if (!value) return '—';
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return String(value).slice(0, 10);
  return new Date(parsed).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatShortDateTime(value?: string | null): string {
  if (!value) return '—';
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return String(value);
  return new Date(parsed).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function alertTypeLabel(type?: string | null): string {
  if (type === 'food_safety') return 'Food Safety';
  if (type === 'hygiene') return 'Hygiene';
  if (type === 'staff_misconduct') return 'Staff Misconduct';
  return 'Priority Alert';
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
  const isOwner = userRole === 'owner';
  const canEdit = userRole === 'owner' || userRole === 'manager';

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
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [languageFilter, setLanguageFilter] = useState('all');
  const [productFilter, setProductFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Log verified review form
  const [showAddReview, setShowAddReview] = useState(false);
  const [newAuthor, setNewAuthor] = useState('');
  const [newRating, setNewRating] = useState(5);
  const [newSource, setNewSource] = useState('Google Business');
  const [newComment, setNewComment] = useState('');

  // Reply Centre composer & inline template drawer
  const [selectedReviewId, setSelectedReviewId] = useState<number | null>(null);
  const [replyLanguage, setReplyLanguage] = useState<ReviewLanguageCode | 'match_customer'>(
    'match_customer'
  );
  const [editingDraftText, setEditingDraftText] = useState('');
  const [editingDestination, setEditingDestination] = useState('Google Business');
  const [rejectionReason, setRejectionReason] = useState('');
  const [manualCopyHint, setManualCopyHint] = useState<string | null>(null);
  const [lastAppliedTemplateId, setLastAppliedTemplateId] = useState<number | null>(null);
  const [showTemplatesDrawer, setShowTemplatesDrawer] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [editingTemplateId, setEditingTemplateId] = useState<number | null>(null);
  const [tplTitle, setTplTitle] = useState('');
  const [tplCategory, setTplCategory] = useState<ReviewResponseTemplateCategory>('positive');
  const [tplLanguage, setTplLanguage] = useState<ReviewResponseTemplateItem['language']>('bilingual');
  const [tplBody, setTplBody] = useState('');

  // Analytics timeframe
  const [analyticsTimeframe, setAnalyticsTimeframe] = useState<'daily' | 'weekly' | 'monthly'>('daily');

  // Corrective actions state
  const [actionStatusFilter, setActionStatusFilter] = useState<'all' | 'open' | 'in_progress' | 'resolved'>(
    'all'
  );
  const [caTitle, setCaTitle] = useState('');
  const [caCategory, setCaCategory] = useState<string>('hygiene');
  const [caSeverity, setCaSeverity] = useState<'critical' | 'high' | 'medium' | 'low'>('high');
  const [caAssignee, setCaAssignee] = useState('');
  const [caDueDate, setCaDueDate] = useState(() => {
    const d = new Date(Date.now() + 2 * 86400000);
    return d.toISOString().slice(0, 10);
  });
  const [caDescription, setCaDescription] = useState('');
  const [caLinkedReviewIds, setCaLinkedReviewIds] = useState<number[]>([]);
  const [resolvingActionId, setResolvingActionId] = useState<number | null>(null);
  const [resolutionNoteInput, setResolutionNoteInput] = useState('');

  // Daily & Weekly reports
  const [reportPeriod, setReportPeriod] = useState<'daily' | 'weekly'>('weekly');
  const [reportData, setReportData] = useState<CustomerExperienceReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);

  // Settings local draft
  const [settingsDraft, setSettingsDraft] = useState<Partial<ReviewExperienceSettings> | null>(null);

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
      if (categoryFilter !== 'all') qs.set('category', categoryFilter);
      if (languageFilter !== 'all') qs.set('language', languageFilter);
      if (productFilter !== 'all') qs.set('product', productFilter);
      if (searchQuery.trim()) qs.set('search', searchQuery.trim());

      const payload = await apiRequest<ReviewsIntelPayload>(
        `/api/v1/restaurants/${restaurantId}/reviews-intel?${qs.toString()}`
      );
      setData(payload);
      if (payload.settings) {
        setSettingsDraft(payload.settings);
      }
      if (payload.reviews.length > 0 && !selectedReviewId) {
        setSelectedReviewId(payload.reviews[0].id);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load Customer Sentiment & Review Management.');
    } finally {
      setLoading(false);
    }
  }, [
    restaurantId,
    range,
    startDate,
    endDate,
    sourceFilter,
    ratingFilter,
    sentimentFilter,
    statusFilter,
    categoryFilter,
    languageFilter,
    productFilter,
    searchQuery,
    selectedReviewId,
  ]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const loadReport = useCallback(
    async (period: 'daily' | 'weekly') => {
      setReportLoading(true);
      try {
        const res = await apiRequest<{ report: CustomerExperienceReport }>(
          `/api/v1/restaurants/${restaurantId}/reviews-intel/reports?period=${period}`
        );
        setReportData(res.report);
      } catch (err: any) {
        setError(err?.message || 'Failed to generate customer experience report.');
      } finally {
        setReportLoading(false);
      }
    },
    [restaurantId]
  );

  useEffect(() => {
    if (activeTab === 'reports') {
      void loadReport(reportPeriod);
    }
  }, [activeTab, reportPeriod, loadReport]);

  const analysesByReviewId = useMemo(() => {
    const m = new Map<number, ReviewAnalysisItem>();
    for (const a of data?.analyses || []) m.set(Number(a.reviewId), a);
    return m;
  }, [data?.analyses]);

  const responsesByReviewId = useMemo(() => {
    const m = new Map<number, ReviewResponseItem>();
    for (const rp of data?.responses || []) m.set(Number(rp.reviewId), rp);
    return m;
  }, [data?.responses]);

  const selectedReview = useMemo(() => {
    const list = data?.reviews || [];
    return list.find((r) => Number(r.id) === Number(selectedReviewId)) || list[0] || null;
  }, [data?.reviews, selectedReviewId]);

  const selectedAnalysis = selectedReview ? analysesByReviewId.get(selectedReview.id) || null : null;
  const selectedResponse = selectedReview ? responsesByReviewId.get(selectedReview.id) || null : null;

  useEffect(() => {
    if (!selectedReview) return;
    const resp = responsesByReviewId.get(selectedReview.id);
    setEditingDraftText(resp?.draftText || selectedReview.replyDraft || '');
    setEditingDestination(resp?.destinationPlatform || selectedReview.source || 'Google Business');
    setManualCopyHint(null);
    setLastAppliedTemplateId(null);
  }, [selectedReview, responsesByReviewId]);

  const productOptions = useMemo(() => {
    const set = new Set<string>(PAANAGAM_DEFAULT_PRODUCTS);
    for (const p of data?.overview?.customerExperience?.productSatisfaction || []) {
      set.add(p.productName);
    }
    return Array.from(set);
  }, [data?.overview?.customerExperience?.productSatisfaction]);

  const templates = useMemo(() => data?.templates || [], [data?.templates]);
  const sortedTemplatesForReview = useMemo(() => {
    const targetSentiment = String(
      selectedAnalysis?.sentiment || selectedReview?.sentiment || ''
    ).toLowerCase();
    return [...templates].sort((a, b) => {
      const aMatch =
        targetSentiment === 'negative'
          ? ['negative', 'apology', 'service_recovery'].includes(a.category)
          : targetSentiment === 'positive'
            ? a.category === 'positive'
            : a.category === 'neutral';
      const bMatch =
        targetSentiment === 'negative'
          ? ['negative', 'apology', 'service_recovery'].includes(b.category)
          : targetSentiment === 'positive'
            ? b.category === 'positive'
            : b.category === 'neutral';
      if (aMatch !== bMatch) return aMatch ? -1 : 1;
      return (b.usageCount || 0) - (a.usageCount || 0);
    });
  }, [templates, selectedAnalysis, selectedReview]);

  useEffect(() => {
    if (!sortedTemplatesForReview.length) {
      setSelectedTemplateId('');
      return;
    }
    if (!sortedTemplatesForReview.some((t) => String(t.id) === selectedTemplateId)) {
      setSelectedTemplateId(String(sortedTemplatesForReview[0].id));
    }
  }, [sortedTemplatesForReview, selectedTemplateId]);

  const cx = data?.overview?.customerExperience;
  const seriousAlerts = cx?.seriousAlerts || [];
  const recurringComplaints = cx?.recurringComplaints || [];
  const correctiveActions = data?.correctiveActions || [];
  const platformDiagnostics = data?.platformDiagnostics || [];

  const draftSafetyIssue = useMemo(
    () => checkClientSafetyGuardrail(editingDraftText),
    [editingDraftText]
  );

  // Handlers
  const handleSyncPlatform = async (
    platform: 'all' | 'google_business' | 'facebook' | 'instagram' | 'localboost_qr'
  ) => {
    setBusyKey(`sync-${platform}`);
    setError(null);
    setActionMsg(null);
    try {
      const result = await apiRequest<{
        synced: boolean;
        fetchedCount: number;
        importedCount: number;
        updatedCount: number;
        duplicatesSkipped: number;
        seriousAlertsCreated?: number;
        autoRepliedCount?: number;
        resultsByPlatform?: Array<{
          platform: string;
          status: string;
          importedCount: number;
          errorMessage: string | null;
        }>;
        message?: string;
      }>(`/api/v1/restaurants/${restaurantId}/reviews-intel/sync`, {
        method: 'POST',
        body: JSON.stringify({ platform }),
      });

      const warnings = (result.resultsByPlatform || [])
        .filter((r) => r.errorMessage)
        .map((r) => `${r.platform}: ${r.errorMessage}`);

      setActionMsg(
        result.message ||
          `Sync completed: ${result.importedCount} imported, ${result.updatedCount} updated, ${result.duplicatesSkipped} duplicate(s) skipped${
            result.seriousAlertsCreated ? `, ${result.seriousAlertsCreated} priority alert(s) raised` : ''
          }.${warnings.length ? ` Notes: ${warnings.join(' | ')}` : ''}`
      );
      await loadData();
    } catch (err: any) {
      setError(err?.message || `Failed to sync ${platform} feedback.`);
    } finally {
      setBusyKey(null);
    }
  };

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
      setActionMsg('Guest feedback recorded and queued for analysis.');
      await Promise.all([loadData(), onRefresh()]);
    } catch (err: any) {
      setError(err?.message || 'Failed to record feedback.');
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
      setActionMsg('Gemini AI sentiment analysis saved.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to run Gemini analysis.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAnalyseAll = async () => {
    setBusyKey('analyse-all');
    setError(null);
    try {
      const res = await apiRequest<{
        analysedCount: number;
        remainingCount: number;
        seriousAlertsCount?: number;
      }>(`/api/v1/restaurants/${restaurantId}/reviews-intel/analyse-all`, {
        method: 'POST',
      });
      setActionMsg(
        `Analysed ${res.analysedCount} review(s)${
          res.seriousAlertsCount ? ` · ${res.seriousAlertsCount} serious alert(s) flagged` : ''
        }. Remaining pending: ${res.remainingCount}.`
      );
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Batch Gemini analysis failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleGenerateDraft = async (reviewId: number) => {
    setBusyKey(`draft-${reviewId}`);
    setError(null);
    setManualCopyHint(null);
    try {
      const res = await apiRequest<{ response: ReviewResponseItem }>(
        `/api/v1/restaurants/${restaurantId}/reviews-intel/${reviewId}/response-draft`,
        {
          method: 'POST',
          body: JSON.stringify({
            language: replyLanguage,
            destinationPlatform: editingDestination,
          }),
        }
      );
      setEditingDraftText(res.response.draftText);
      setActionMsg(
        `Personalized ${res.response.language} draft v${res.response.version} generated. Review and approve before publishing.`
      );
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to generate Gemini reply draft.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveDraftEdit = async (reviewId: number) => {
    if (!editingDraftText.trim()) {
      setError('Reply draft cannot be empty.');
      return;
    }
    if (draftSafetyIssue) {
      setError(`Safety Guardrail: ${draftSafetyIssue} Remove unapproved compensation or offers.`);
      return;
    }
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
            language: replyLanguage === 'match_customer' ? undefined : replyLanguage,
            appliedTemplateId: lastAppliedTemplateId ?? undefined,
          }),
        }
      );
      setLastAppliedTemplateId(null);
      setActionMsg(
        res.approvalInvalidated
          ? `Draft v${res.response.version} saved. Prior approval invalidated — owner re-approval required.`
          : `Draft v${res.response.version} saved for approval.`
      );
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to save draft.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleApproveDecision = async (reviewId: number, decision: 'approve' | 'reject') => {
    if (!selectedResponse) {
      setError('Save or generate a reply draft before approving.');
      return;
    }
    if (decision === 'approve' && editingDraftText.trim() !== selectedResponse.draftText.trim()) {
      setError('You have unsaved edits in the composer. Save your draft changes before approving.');
      return;
    }
    setBusyKey(`approval-${reviewId}`);
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/reviews-intel/${reviewId}/response-approval`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          expectedVersion: selectedResponse.version,
          rejectionReason: decision === 'reject' ? rejectionReason.trim() : undefined,
        }),
      });
      setRejectionReason('');
      setActionMsg(
        decision === 'approve'
          ? `Exact draft v${selectedResponse.version} approved for ${selectedResponse.destinationPlatform}.`
          : 'Draft rejected and returned for editing.'
      );
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Approval update failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const handlePublish = async (reviewId: number, mode: 'api_publish' | 'manual_copy') => {
    setBusyKey(`publish-${reviewId}`);
    setError(null);
    setManualCopyHint(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/reviews-intel/${reviewId}/publish`, {
        method: 'POST',
        body: JSON.stringify({ mode }),
      });
      setActionMsg(
        mode === 'manual_copy'
          ? 'Marked as manually posted by administrator.'
          : 'Approved reply published directly to originating platform.'
      );
      await loadData();
    } catch (err: any) {
      const msg = err?.message || 'Failed to publish reply.';
      setError(msg);
      if (
        msg.toLowerCase().includes('recommendation') ||
        msg.toLowerCase().includes('mention') ||
        msg.toLowerCase().includes('manual')
      ) {
        setManualCopyHint(msg);
      }
      await loadData();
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
      setActionMsg('Review archived (original verbatim record preserved).');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to archive review.');
    } finally {
      setBusyKey(null);
    }
  };

  // Template handlers inside Reply Centre
  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplTitle.trim() || !tplBody.trim()) {
      setError('Template title and body are required.');
      return;
    }
    setBusyKey('save-template');
    setError(null);
    try {
      const endpoint = editingTemplateId
        ? `/api/v1/restaurants/${restaurantId}/reviews-intel/templates/${editingTemplateId}`
        : `/api/v1/restaurants/${restaurantId}/reviews-intel/templates`;
      await apiRequest(endpoint, {
        method: editingTemplateId ? 'PUT' : 'POST',
        body: JSON.stringify({
          title: tplTitle.trim(),
          category: tplCategory,
          language: tplLanguage,
          body: tplBody.trim(),
        }),
      });
      setEditingTemplateId(null);
      setTplTitle('');
      setTplBody('');
      setActionMsg('Response template saved.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to save template.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteTemplate = async (templateId: number) => {
    setBusyKey(`del-tpl-${templateId}`);
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/reviews-intel/templates/${templateId}`, {
        method: 'DELETE',
      });
      setActionMsg('Response template removed.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete template.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleApplyTemplateToComposer = () => {
    const tpl = templates.find((t) => String(t.id) === selectedTemplateId);
    if (!tpl || !selectedReview) return;
    const populated = applyTemplatePlaceholders(tpl.body, {
      customerName: selectedReview.authorName,
      restaurantName: workspace.restaurant.name,
      rating: selectedReview.rating,
    });
    setEditingDraftText(populated);
    setLastAppliedTemplateId(tpl.id);
    setActionMsg(`Applied template "${tpl.title}". Review before saving and approving.`);
  };

  // Corrective Action handlers
  const prefillCorrectiveAction = (params: {
    title: string;
    category: string;
    severity: 'critical' | 'high' | 'medium' | 'low';
    description: string;
    linkedReviewIds?: number[];
  }) => {
    setCaTitle(params.title.slice(0, 180));
    setCaCategory(params.category);
    setCaSeverity(params.severity);
    setCaDescription(params.description.slice(0, 1500));
    setCaLinkedReviewIds(params.linkedReviewIds || []);
    setActiveTab('corrective_actions');
  };

  const handleCreateCorrectiveAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!caTitle.trim() || !caAssignee.trim() || !caDueDate.trim()) {
      setError('Title, responsible assignee, and target deadline are required.');
      return;
    }
    setBusyKey('create-ca');
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/reviews-intel/corrective-actions`, {
        method: 'POST',
        body: JSON.stringify({
          title: caTitle.trim(),
          category: caCategory,
          severity: caSeverity,
          assignee: caAssignee.trim(),
          dueDate: caDueDate.trim(),
          description: caDescription.trim(),
          linkedReviewIds: caLinkedReviewIds,
        }),
      });
      setCaTitle('');
      setCaAssignee('');
      setCaDescription('');
      setCaLinkedReviewIds([]);
      setActionMsg('Corrective action task created with assignee and deadline.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to create corrective action.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleUpdateActionStatus = async (
    actionId: number,
    status: 'open' | 'in_progress' | 'resolved',
    resolutionNotes?: string
  ) => {
    setBusyKey(`ca-status-${actionId}`);
    setError(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/reviews-intel/corrective-actions/${actionId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            status,
            ...(resolutionNotes !== undefined ? { resolutionNotes } : {}),
          }),
        }
      );
      setResolvingActionId(null);
      setResolutionNoteInput('');
      setActionMsg(`Corrective action marked ${status.replace('_', ' ')}.`);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to update corrective action.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteCorrectiveAction = async (actionId: number) => {
    setBusyKey(`ca-del-${actionId}`);
    setError(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/reviews-intel/corrective-actions/${actionId}`,
        { method: 'DELETE' }
      );
      setActionMsg('Corrective action deleted.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete corrective action.');
    } finally {
      setBusyKey(null);
    }
  };

  // Settings handlers
  const handleSaveExperienceSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsDraft) return;
    setBusyKey('save-exp-settings');
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/reviews-intel/settings`, {
        method: 'PUT',
        body: JSON.stringify(settingsDraft),
      });
      setActionMsg('Customer experience automation and alert settings updated.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to save experience settings.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleUpdateSourceSettings = async (
    source: ReviewSourceItem,
    patch: { autoAnalyse?: boolean; defaultReplyLanguage?: string }
  ) => {
    setBusyKey(`src-${source.platform}`);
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
      setError(err?.message || 'Failed to update source settings.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadReport = () => {
    if (!reportData) return;
    const text = `${reportData.digestEnglish}\n\n${'='.repeat(48)}\n\n${reportData.digestTamil}`;
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `paanagam-cx-${reportData.period}-report-${reportData.windowEnd.slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const todayIso = new Date().toISOString().slice(0, 10);
  const openActionsCount = correctiveActions.filter((a) => a.status !== 'resolved').length;

  const tabs: Array<{ id: ReviewsTab; label: string; badge?: number }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'all_reviews', label: 'All Reviews', badge: data?.reviews.length },
    { id: 'reply_centre', label: 'Reply Centre', badge: cx?.replyPipeline.pendingCount },
    { id: 'analytics', label: 'Sentiment Analytics' },
    {
      id: 'complaints',
      label: 'Complaints',
      badge: seriousAlerts.length + recurringComplaints.length,
    },
    { id: 'corrective_actions', label: 'Corrective Actions', badge: openActionsCount },
    { id: 'reports', label: 'Reports' },
    { id: 'settings', label: 'Settings' },
  ];

  const activeTimeline = useMemo(() => {
    const trends = data?.overview?.sentimentTrends;
    if (!trends) return [];
    if (analyticsTimeframe === 'daily') return trends.dailyTimeline || trends.overallTimeline || [];
    if (analyticsTimeframe === 'weekly') return trends.weeklyTimeline || trends.overallTimeline || [];
    return trends.monthlyTimeline || trends.overallTimeline || [];
  }, [data?.overview?.sentimentTrends, analyticsTimeframe]);

  const filteredCorrectiveActions = useMemo(() => {
    if (actionStatusFilter === 'all') return correctiveActions;
    return correctiveActions.filter((a) => a.status === actionStatusFilter);
  }, [correctiveActions, actionStatusFilter]);

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-lg sm:text-xl font-semibold text-slate-900 tracking-tight">
            Customer Sentiment &amp; Review Management
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            {workspace.restaurant.name} · Unified Google Business Profile, Facebook &amp; Instagram feedback
            with Tamil, English &amp; Tanglish Gemini AI intelligence
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <button
              type="button"
              onClick={() => handleSyncPlatform('all')}
              disabled={busyKey === 'sync-all'}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs sm:text-sm font-medium hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busyKey === 'sync-all' ? 'animate-spin' : ''}`} />
              {busyKey === 'sync-all' ? 'Syncing Platforms...' : 'Sync All Platforms'}
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowAddReview((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs sm:text-sm font-medium hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {showAddReview ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {showAddReview ? 'Close Form' : 'Log Verified Review'}
            </button>
          )}
          <button
            type="button"
            onClick={() => loadData()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs sm:text-sm font-medium hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Banners */}
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-xl text-xs sm:text-sm flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" aria-label="Dismiss error" onClick={() => setError(null)} className="min-w-[44px] text-red-700 hover:text-red-900">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {actionMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 rounded-xl text-xs sm:text-sm flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <Check className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{actionMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionMsg(null)}
            className="text-emerald-700 hover:text-emerald-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Optional Log Verified Review Form */}
      {showAddReview && canEdit && (
        <form
          onSubmit={handleLogReview}
          className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Log Verified Guest Feedback</h3>
            <span className="text-xs text-slate-500">Original verbatim text cannot be overwritten by AI</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Guest Name</label>
              <input
                type="text"
                value={newAuthor}
                onChange={(e) => setNewAuthor(e.target.value)}
                required
                placeholder="e.g. Karthik R"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Platform Source</label>
              <select
                value={newSource}
                onChange={(e) => setNewSource(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white"
              >
                <option value="Google Business">Google Business</option>
                <option value="Facebook">Facebook</option>
                <option value="Instagram">Instagram</option>
                <option value="Dining Table QR">Dining Table QR</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Star Rating</label>
              <select
                value={newRating}
                onChange={(e) => setNewRating(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white"
              >
                <option value={5}>5 Stars</option>
                <option value={4}>4 Stars</option>
                <option value={3}>3 Stars</option>
                <option value={2}>2 Stars</option>
                <option value={1}>1 Star</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Verbatim Guest Comment (English / தமிழ் / Tanglish)
            </label>
            <textarea
              rows={3}
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
              required
              placeholder="Enter exact guest feedback..."
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddReview(false)}
              className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyKey === 'log-review'}
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50"
            >
              {busyKey === 'log-review' ? 'Saving...' : 'Save Verbatim Review'}
            </button>
          </div>
        </form>
      )}

      {/* 8-Tab Mobile-Friendly Navigation */}
      <div className="bg-white border border-slate-200 rounded-xl p-1.5 overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 ${
                  isActive
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.badge === 'number' && tab.badge > 0 && (
                  <span
                    className={`font-mono tabular-nums text-[11px] px-1.5 py-0.5 rounded ${
                      isActive ? 'bg-slate-700 text-slate-100' : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Unified Multi-Dimensional Filter Bar */}
      {(activeTab === 'overview' ||
        activeTab === 'all_reviews' ||
        activeTab === 'reply_centre' ||
        activeTab === 'analytics') && (
        <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
            <div className="col-span-2 relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search guest, quote, product..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs"
              />
            </div>
            <select
              value={range}
              onChange={(e) => setRange(e.target.value as any)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
            >
              <option value="all">All Dates</option>
              <option value="today">Today</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="90d">Last 90 Days</option>
              <option value="custom">Custom Range</option>
            </select>
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
            >
              <option value="all">All Platforms</option>
              <option value="Google Business">Google Business Profile</option>
              <option value="Facebook">Facebook Page</option>
              <option value="Instagram">Instagram</option>
              <option value="Dining Table QR">QR Feedback</option>
            </select>
            <select
              value={sentimentFilter}
              onChange={(e) => setSentimentFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
            >
              <option value="all">All Sentiments</option>
              <option value="Positive">Positive</option>
              <option value="Neutral">Neutral</option>
              <option value="Negative">Negative</option>
            </select>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
            >
              <option value="all">All 8 Categories</option>
              {Object.entries(FEEDBACK_CATEGORY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <select
              value={languageFilter}
              onChange={(e) => setLanguageFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
            >
              <option value="all">All Languages</option>
              <option value="en">English</option>
              <option value="ta">தமிழ் (Tamil)</option>
              <option value="tanglish">Tanglish</option>
              <option value="bilingual">Bilingual</option>
            </select>
            <select
              value={productFilter}
              onChange={(e) => setProductFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
            >
              <option value="all">All Products</option>
              {productOptions.map((prod) => (
                <option key={prod} value={prod}>
                  {prod}
                </option>
              ))}
            </select>
          </div>
          {range === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs text-slate-500">Custom range:</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-2.5 py-1 rounded border border-slate-200 text-xs"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-2.5 py-1 rounded border border-slate-200 text-xs"
              />
              <select
                value={ratingFilter}
                onChange={(e) => setRatingFilter(e.target.value)}
                className="px-2.5 py-1 rounded border border-slate-200 text-xs bg-white"
              >
                <option value="all">Any Star</option>
                {[5, 4, 3, 2, 1].map((s) => (
                  <option key={s} value={String(s)}>
                    {s} Star{s > 1 ? 's' : ''}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-2.5 py-1 rounded border border-slate-200 text-xs bg-white"
              >
                <option value="all">Any Status</option>
                {Object.entries(WORKFLOW_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {loading && !data ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Loading Customer Sentiment &amp; Review Management workspace...
        </div>
      ) : (
        <>
          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-4 sm:space-y-6">
              {/* Immediate Serious Alert Callout */}
              {seriousAlerts.length > 0 && (
                <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <ShieldAlert className="w-5 h-5 text-red-700 mt-0.5 shrink-0" />
                    <div>
                      <p className="text-sm font-semibold text-red-900">
                        {seriousAlerts.length} Serious Guest Complaint Alert
                        {seriousAlerts.length > 1 ? 's' : ''} Requiring Administrator Attention
                      </p>
                      <p className="text-xs text-red-700 mt-0.5">
                        Flags covering hygiene, food safety, or staff conduct require owner review and a
                        tracked corrective action.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('complaints')}
                    className="px-3 py-2 rounded-lg bg-red-700 text-white text-xs font-medium hover:bg-red-800 whitespace-nowrap shrink-0"
                  >
                    Inspect Alerts
                  </button>
                </div>
              )}

              {/* 4 Core KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500">Overall Sentiment Score</p>
                  <p className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
                    {cx?.overallSentimentScore !== null && cx?.overallSentimentScore !== undefined
                      ? `${cx.overallSentimentScore}/100`
                      : '—'}
                  </p>
                  <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                    Avg Gemini confidence:{' '}
                    {cx?.averageConfidenceScore !== null && cx?.averageConfidenceScore !== undefined
                      ? `${cx.averageConfidenceScore}%`
                      : '—'}
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500">Average Star Rating</p>
                  <div className="flex items-baseline gap-2 mt-1">
                    <p className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                      {data?.overview.averageRating !== null && data?.overview.averageRating !== undefined
                        ? `${data.overview.averageRating.toFixed(2)}`
                        : '—'}
                    </p>
                    <Star className="w-4 h-4 text-amber-500 fill-amber-400" />
                  </div>
                  <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                    {data?.overview.totalReviews ?? 0} verified records
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500">Positive / Neutral / Negative</p>
                  <p className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
                    {data ? `${data.overview.sentimentBreakdown.positivePct}%` : '—'}{' '}
                    <span className="text-sm font-normal text-slate-500">Positive</span>
                  </p>
                  <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                    +{data?.overview.sentimentBreakdown.positiveCount ?? 0} · ~
                    {data?.overview.sentimentBreakdown.neutralCount ?? 0} · -
                    {data?.overview.sentimentBreakdown.negativeCount ?? 0}
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs font-medium text-slate-500">Reply Completion</p>
                  <p className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
                    {cx?.replyPipeline.completedCount ?? '—'}{' '}
                    <span className="text-sm font-normal text-slate-500">
                      / {cx ? cx.replyPipeline.completedCount + cx.replyPipeline.pendingCount : '—'}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                    {cx?.replyPipeline.pendingCount ?? '—'} pending ·{' '}
                    {cx?.replyPipeline.awaitingApprovalCount ?? '—'} awaiting owner approval
                  </p>
                </div>
              </div>

              {/* Google Rating Trend + Star Distribution */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">Google Rating &amp; Volume Trend</h3>
                      <p className="text-xs text-slate-500">Historical daily star rating average</p>
                    </div>
                  </div>
                  {(cx?.googleRatingTrend?.length || 0) === 0 ? (
                    <div className="h-56 flex items-center justify-center text-xs text-slate-500">
                      No dated Google Business Profile reviews match current filters.
                    </div>
                  ) : (
                    <div className="h-56">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={cx?.googleRatingTrend || []}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                          <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                          <YAxis domain={[1, 5]} tick={{ fontSize: 11 }} />
                          <Tooltip />
                          <Line
                            type="monotone"
                            dataKey="avgRating"
                            name="Google Avg Rating"
                            stroke="#0f172a"
                            strokeWidth={2}
                            dot={{ r: 3 }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
                  <h3 className="text-sm font-semibold text-slate-900 mb-3">Star Distribution</h3>
                  <div className="space-y-2.5">
                    {(data?.overview.ratingDistribution || []).map((row) => (
                      <div key={row.star} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-700 font-mono tabular-nums">
                            {row.star} Star{row.star > 1 ? 's' : ''}
                          </span>
                          <span className="text-slate-500 font-mono tabular-nums">
                            {row.count} ({row.pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded bg-slate-100 overflow-hidden">
                          <div className="h-full bg-slate-800" style={{ width: `${row.pct}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-600 space-y-1">
                    <div className="flex justify-between">
                      <span>Complaints detected</span>
                      <span className="font-mono tabular-nums font-medium">
                        {cx?.intentBreakdown.complaints ?? 0}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Guest suggestions</span>
                      <span className="font-mono tabular-nums font-medium">
                        {cx?.intentBreakdown.suggestions ?? 0}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Purchase / catering intent</span>
                      <span className="font-mono tabular-nums font-medium">
                        {cx?.intentBreakdown.purchaseIntent ?? 0}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Platform-wise Customer Satisfaction */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Platform-Wise Customer Satisfaction
                </h3>
                <ResponsiveTableContainer>
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-4 font-medium">Platform</th>
                        <th className="py-2 pr-4 font-medium">Feedback</th>
                        <th className="py-2 pr-4 font-medium">Avg Rating</th>
                        <th className="py-2 pr-4 font-medium">Sentiment Score</th>
                        <th className="py-2 pr-4 font-medium">Positive %</th>
                        <th className="py-2 pr-4 font-medium">Pending Replies</th>
                        <th className="py-2 font-medium">Completed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(cx?.platformSatisfaction || []).length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-6 text-center text-slate-500 text-xs">
                            No platform feedback synced yet. Use Sync All Platforms or connect accounts in
                            Settings.
                          </td>
                        </tr>
                      ) : (
                        (cx?.platformSatisfaction || []).map((row) => (
                          <tr key={row.source}>
                            <td className="py-2.5 pr-4 font-medium text-slate-900">{row.source}</td>
                            <td className="py-2.5 pr-4 font-mono tabular-nums">{row.total}</td>
                            <td className="py-2.5 pr-4 font-mono tabular-nums">
                              {row.avgRating !== null ? row.avgRating.toFixed(2) : '—'}
                            </td>
                            <td className="py-2.5 pr-4 font-mono tabular-nums">
                              {row.sentimentScore !== null ? `${row.sentimentScore}/100` : '—'}
                            </td>
                            <td className="py-2.5 pr-4 font-mono tabular-nums text-emerald-700">
                              {row.positivePct}%
                            </td>
                            <td className="py-2.5 pr-4 font-mono tabular-nums text-amber-700">
                              {row.pendingReplies}
                            </td>
                            <td className="py-2.5 font-mono tabular-nums text-slate-700">
                              {row.completedReplies}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </ResponsiveTableContainer>
              </div>
            </div>
          )}

          {/* TAB 2: ALL REVIEWS */}
          {activeTab === 'all_reviews' && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Unified Multi-Platform Feedback ({data?.reviews.length ?? 0} of {data?.allReviewsCount ?? 0})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Verbatim guest feedback across Google Business Profile, Facebook, Instagram, and QR forms.
                  </p>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={handleAnalyseAll}
                    disabled={busyKey === 'analyse-all'}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {busyKey === 'analyse-all' ? 'Analysing Pending...' : 'Analyse Pending with Gemini'}
                  </button>
                )}
              </div>

              {!data?.reviews.length ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
                  No stored feedback matches the selected filters.
                </div>
              ) : (
                <div className="space-y-3">
                  {data.reviews.map((rev) => {
                    const analysis = analysesByReviewId.get(rev.id);
                    const wf = rev.workflowStatus || 'new';
                    const langCode = (analysis?.detectedLanguage || rev.language || 'en') as ReviewLanguageCode;
                    return (
                      <div
                        key={rev.id}
                        className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                              <span className="font-semibold text-slate-900">{rev.authorName}</span>
                              <span className="text-slate-300">·</span>
                              <span className="font-mono tabular-nums font-medium text-amber-700">
                                {rev.rating}/5 ★
                              </span>
                              <span className="text-slate-300">·</span>
                              <span className="text-xs text-slate-600">{rev.source}</span>
                              {rev.feedbackKind && (
                                <>
                                  <span className="text-slate-300">·</span>
                                  <span className="text-xs text-slate-500 capitalize">{rev.feedbackKind}</span>
                                </>
                              )}
                              <span className="text-slate-300">·</span>
                              <span className="text-xs text-slate-500 font-mono tabular-nums">
                                {formatShortDate(rev.reviewDate)}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mt-1">
                              <span>Language: {LANGUAGE_LABELS[langCode] || langCode}</span>
                              <span className="text-slate-300">·</span>
                              <span>Workflow: {WORKFLOW_LABELS[wf] || wf}</span>
                              {analysis && (
                                <>
                                  <span className="text-slate-300">·</span>
                                  <span
                                    className={`font-medium ${
                                      analysis.sentiment === 'Positive'
                                        ? 'text-emerald-700'
                                        : analysis.sentiment === 'Negative'
                                          ? 'text-red-700'
                                          : 'text-slate-700'
                                    }`}
                                  >
                                    {analysis.sentiment} ({analysis.sentimentScore ?? '—'}/100 · Conf{' '}
                                    {analysis.confidenceScore ?? '—'}%)
                                  </span>
                                  {analysis.intentType && (
                                    <>
                                      <span className="text-slate-300">·</span>
                                      <span className="capitalize">
                                        Intent: {analysis.intentType.replace('_', ' ')}
                                      </span>
                                    </>
                                  )}
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => handleAnalyseReview(rev.id)}
                                disabled={busyKey === `analyse-${rev.id}`}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                              >
                                {busyKey === `analyse-${rev.id}` ? 'Analysing...' : 'Analyse'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedReviewId(rev.id);
                                setActiveTab('reply_centre');
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 whitespace-nowrap"
                            >
                              Reply Centre
                            </button>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() =>
                                  prefillCorrectiveAction({
                                    title: `Follow up: ${rev.authorName} (${rev.source})`,
                                    category:
                                      analysis?.seriousAlertType === 'food_safety'
                                        ? 'food_safety'
                                        : analysis?.categories?.[0] || 'service',
                                    severity:
                                      analysis?.seriousAlertFlag || rev.rating <= 2 ? 'critical' : 'medium',
                                    description: rev.comment,
                                    linkedReviewIds: [rev.id],
                                  })
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                              >
                                Create Action
                              </button>
                            )}
                            {canEdit && wf !== 'archived' && (
                              <button
                                type="button"
                                onClick={() => handleArchiveReview(rev.id)}
                                title="Archive workflow (verbatim record preserved)"
                                className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-800"
                              >
                                <Archive className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {analysis?.seriousAlertFlag && (
                          <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-xs text-red-800 flex items-center gap-2">
                            <ShieldAlert className="w-4 h-4 shrink-0" />
                            <span>
                              <strong>{alertTypeLabel(analysis.seriousAlertType)} Alert:</strong>{' '}
                              {analysis.seriousAlertReason || 'Administrator review and corrective action required.'}
                            </span>
                          </div>
                        )}

                        <p className="text-sm text-slate-800 leading-relaxed bg-slate-50 border border-slate-100 rounded-lg p-3">
                          &ldquo;{rev.comment}&rdquo;
                        </p>

                        {analysis && (
                          <div className="text-xs text-slate-600 grid grid-cols-1 md:grid-cols-3 gap-2 pt-1">
                            <div>
                              <span className="font-medium text-slate-700">Categories: </span>
                              {(analysis.categories || []).length
                                ? (analysis.categories || [])
                                    .map((c) => FEEDBACK_CATEGORY_LABELS[c] || c)
                                    .join(', ')
                                : analysis.mainTopic}
                            </div>
                            <div>
                              <span className="font-medium text-slate-700">Menu / Products: </span>
                              {(analysis.mentionedProducts || []).length
                                ? (analysis.mentionedProducts || []).join(', ')
                                : 'General Café Experience'}
                            </div>
                            <div>
                              <span className="font-medium text-slate-700">Owner Action: </span>
                              {analysis.suggestedOwnerAction || analysis.operationalImprovement || '—'}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: REPLY CENTRE */}
          {activeTab === 'reply_centre' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Left Selector List */}
                <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-3 space-y-2 max-h-[680px] overflow-y-auto">
                  <div className="flex items-center justify-between px-1 pb-2 border-b border-slate-100">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Feedback Queue ({data?.reviews.length ?? 0})
                    </h3>
                  </div>
                  {(data?.reviews || []).map((rev) => {
                    const isSel = selectedReview?.id === rev.id;
                    const an = analysesByReviewId.get(rev.id);
                    return (
                      <button
                        key={rev.id}
                        type="button"
                        onClick={() => setSelectedReviewId(rev.id)}
                        className={`w-full text-left p-3 rounded-lg border transition-colors ${
                          isSel
                            ? 'border-slate-900 bg-slate-50'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-900 truncate">{rev.authorName}</span>
                          <span className="font-mono tabular-nums text-amber-700 shrink-0">
                            {rev.rating}/5 ★
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                          {rev.source} · {WORKFLOW_LABELS[rev.workflowStatus || 'new'] || 'New'}
                          {an?.seriousAlertFlag ? ' · Priority Alert' : ''}
                        </p>
                        <p className="text-xs text-slate-700 line-clamp-2 mt-1">{rev.comment}</p>
                      </button>
                    );
                  })}
                </div>

                {/* Right Composer & Approval Panel */}
                <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
                  {!selectedReview ? (
                    <div className="py-16 text-center text-sm text-slate-500">
                      Select a review on the left to compose, approve, or publish a reply.
                    </div>
                  ) : (
                    <>
                      <div className="border-b border-slate-100 pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <div>
                          <h3 className="text-base font-semibold text-slate-900">
                            {selectedReview.authorName} · {selectedReview.source}
                          </h3>
                          <p className="text-xs text-slate-500 font-mono tabular-nums">
                            {selectedReview.rating}/5 ★ · {formatShortDate(selectedReview.reviewDate)} · Detected{' '}
                            {LANGUAGE_LABELS[
                              (selectedAnalysis?.detectedLanguage ||
                                selectedReview.language ||
                                'en') as ReviewLanguageCode
                            ] || 'English'}
                          </p>
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => setShowTemplatesDrawer((v) => !v)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            <BookText className="w-3.5 h-3.5" />
                            {showTemplatesDrawer ? 'Hide Saved Templates' : `Saved Templates (${templates.length})`}
                          </button>
                        )}
                      </div>

                      {/* Original Verbatim Quote */}
                      <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5">
                        <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                          Original Guest Feedback (Read-Only)
                        </p>
                        <p className="text-sm text-slate-900">{selectedReview.comment}</p>
                        {selectedAnalysis && (
                          <p className="text-xs text-slate-600 pt-1">
                            <strong>Gemini Summary:</strong> {selectedAnalysis.summary}
                          </p>
                        )}
                      </div>

                      {/* Negative / Sensitive Admin Approval Required Warning */}
                      {(selectedAnalysis?.requiresAdminApproval ||
                        selectedAnalysis?.seriousAlertFlag ||
                        selectedReview.rating <= 3 ||
                        selectedAnalysis?.sentiment === 'Negative') && (
                        <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2.5 text-xs text-amber-900 flex items-start gap-2">
                          <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
                          <span>
                            <strong>Administrator Approval Mandatory:</strong> Negative feedback, complaints,
                            and sensitive reviews always require explicit owner approval before publishing.
                            Never promise unapproved refunds, discounts, or free items.
                          </span>
                        </div>
                      )}

                      {/* Inline Saved Templates Quick-Insert & CRUD Drawer */}
                      {showTemplatesDrawer && (
                        <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                            <select
                              value={selectedTemplateId}
                              onChange={(e) => setSelectedTemplateId(e.target.value)}
                              className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                            >
                              {sortedTemplatesForReview.length === 0 ? (
                                <option value="">No saved templates yet</option>
                              ) : (
                                sortedTemplatesForReview.map((tpl) => (
                                  <option key={tpl.id} value={tpl.id}>
                                    [{TEMPLATE_CATEGORY_LABELS[tpl.category]} · {tpl.language.toUpperCase()}] {tpl.title}
                                  </option>
                                ))
                              )}
                            </select>
                            <button
                              type="button"
                              disabled={!selectedTemplateId}
                              onClick={handleApplyTemplateToComposer}
                              className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium disabled:opacity-50 whitespace-nowrap"
                            >
                              Insert Into Reply
                            </button>
                          </div>

                          {canEdit && (
                            <form onSubmit={handleSaveTemplate} className="space-y-2 pt-2 border-t border-slate-200">
                              <p className="text-xs font-semibold text-slate-800">
                                {editingTemplateId ? 'Edit Template' : 'Add Saved Response Template'}
                              </p>
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <input
                                  type="text"
                                  value={tplTitle}
                                  onChange={(e) => setTplTitle(e.target.value)}
                                  placeholder="Template title"
                                  className="px-2.5 py-1.5 rounded border border-slate-200 bg-white text-xs"
                                />
                                <select
                                  value={tplCategory}
                                  onChange={(e) =>
                                    setTplCategory(e.target.value as ReviewResponseTemplateCategory)
                                  }
                                  className="px-2.5 py-1.5 rounded border border-slate-200 bg-white text-xs"
                                >
                                  {Object.entries(TEMPLATE_CATEGORY_LABELS).map(([k, lbl]) => (
                                    <option key={k} value={k}>
                                      {lbl}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  value={tplLanguage}
                                  onChange={(e) =>
                                    setTplLanguage(e.target.value as ReviewResponseTemplateItem['language'])
                                  }
                                  className="px-2.5 py-1.5 rounded border border-slate-200 bg-white text-xs"
                                >
                                  {Object.entries(TEMPLATE_LANGUAGE_LABELS).map(([k, lbl]) => (
                                    <option key={k} value={k}>
                                      {lbl}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <textarea
                                rows={2}
                                value={tplBody}
                                onChange={(e) => setTplBody(e.target.value)}
                                placeholder="Write reusable template (supports {{customerName}}, {{restaurantName}}, {{rating}})..."
                                className="w-full px-2.5 py-1.5 rounded border border-slate-200 bg-white text-xs"
                              />
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap gap-1.5">
                                  {TEMPLATE_PLACEHOLDERS.map((ph) => (
                                    <button
                                      key={ph.token}
                                      type="button"
                                      onClick={() => setTplBody((b) => `${b}${b ? ' ' : ''}${ph.token}`)}
                                      className="px-2 py-1 rounded border border-slate-200 bg-white text-[11px] text-slate-600 hover:bg-slate-100"
                                    >
                                      +{ph.token}
                                    </button>
                                  ))}
                                </div>
                                <div className="flex items-center gap-2">
                                  {editingTemplateId && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingTemplateId(null);
                                        setTplTitle('');
                                        setTplBody('');
                                      }}
                                      className="px-2.5 py-1 rounded border border-slate-200 bg-white text-xs"
                                    >
                                      Cancel
                                    </button>
                                  )}
                                  <button
                                    type="submit"
                                    disabled={busyKey === 'save-template'}
                                    className="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-medium"
                                  >
                                    {editingTemplateId ? 'Update Template' : 'Save New Template'}
                                  </button>
                                </div>
                              </div>
                            </form>
                          )}

                          {templates.length > 0 && (
                            <div className="max-h-40 overflow-y-auto divide-y divide-slate-200 border-t border-slate-200 pt-1">
                              {templates.map((t) => (
                                <div key={t.id} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                                  <div className="min-w-0">
                                    <span className="font-medium text-slate-800">{t.title}</span>{' '}
                                    <span className="text-slate-500">
                                      ({TEMPLATE_CATEGORY_LABELS[t.category]} · {t.language})
                                    </span>
                                  </div>
                                  {canEdit && (
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingTemplateId(t.id);
                                          setTplTitle(t.title);
                                          setTplCategory(t.category);
                                          setTplLanguage(t.language);
                                          setTplBody(t.body);
                                        }}
                                        className="p-1 text-slate-500 hover:text-slate-900"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteTemplate(t.id)}
                                        aria-label="Delete template"
                                        className="p-1 text-slate-500 hover:text-red-700"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Reply Generation Controls */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">
                            Reply Language
                          </label>
                          <select
                            value={replyLanguage}
                            onChange={(e) => setReplyLanguage(e.target.value as any)}
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-200 text-xs bg-white"
                          >
                            <option value="match_customer">Match Guest Language (Recommended)</option>
                            <option value="en">English</option>
                            <option value="ta">Tamil (தமிழ்)</option>
                            <option value="tanglish">Tanglish</option>
                            <option value="bilingual">Bilingual (Tamil + English)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">
                            Destination Platform
                          </label>
                          <select
                            value={editingDestination}
                            onChange={(e) => setEditingDestination(e.target.value)}
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-200 text-xs bg-white"
                          >
                            <option value="Google Business">Google Business Profile</option>
                            <option value="Facebook">Facebook</option>
                            <option value="Instagram">Instagram</option>
                            <option value="Dining Table QR">Dining Table QR</option>
                          </select>
                        </div>
                        <div className="flex items-end">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => handleGenerateDraft(selectedReview.id)}
                              disabled={busyKey === `draft-${selectedReview.id}`}
                              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              {busyKey === `draft-${selectedReview.id}`
                                ? 'Drafting...'
                                : 'Generate Personalized Draft'}
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Draft Textarea */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-xs font-medium text-slate-700">
                            Editable Reply Draft{' '}
                            {selectedResponse ? `(v${selectedResponse.version} · ${selectedResponse.status})` : ''}
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(editingDraftText);
                              setActionMsg('Reply draft copied to clipboard.');
                            }}
                            className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900"
                          >
                            <Copy className="w-3 h-3" />
                            Copy
                          </button>
                        </div>
                        <textarea
                          rows={5}
                          value={editingDraftText}
                          onChange={(e) => setEditingDraftText(e.target.value)}
                          placeholder="Generate a personalized Gemini reply or type your custom response..."
                          className="w-full px-3 py-2.5 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-slate-400"
                        />
                        {draftSafetyIssue && (
                          <p className="text-xs text-red-700 mt-1 font-medium">
                            Safety Guardrail Block: {draftSafetyIssue} Never invent refunds, vouchers, or freebies.
                          </p>
                        )}
                      </div>

                      {/* Save / Approve / Reject / Publish Bar */}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {canEdit && (
                          <button
                            type="button"
                            disabled={busyKey === `save-draft-${selectedReview.id}` || Boolean(draftSafetyIssue)}
                            onClick={() => handleSaveDraftEdit(selectedReview.id)}
                            className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                          >
                            Save Draft Edit
                          </button>
                        )}
                        {isOwner && selectedResponse && selectedResponse.status !== 'published' && (
                          <>
                            <button
                              type="button"
                              disabled={
                                busyKey === `approval-${selectedReview.id}` || Boolean(draftSafetyIssue)
                              }
                              onClick={() => handleApproveDecision(selectedReview.id, 'approve')}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 disabled:opacity-50"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Approve Exact v{selectedResponse.version}
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === `approval-${selectedReview.id}`}
                              onClick={() => handleApproveDecision(selectedReview.id, 'reject')}
                              className="px-3 py-2 rounded-lg border border-red-200 text-red-700 text-xs font-medium hover:bg-red-50 disabled:opacity-50"
                            >
                              Reject Draft
                            </button>
                          </>
                        )}
                        {isOwner &&
                          selectedResponse?.status === 'approved' &&
                          Number(selectedResponse.approvedVersion) === Number(selectedResponse.version) && (
                            <button
                              type="button"
                              disabled={busyKey === `publish-${selectedReview.id}`}
                              onClick={() => handlePublish(selectedReview.id, 'api_publish')}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50"
                            >
                              <Send className="w-3.5 h-3.5" />
                              Publish via {selectedResponse.destinationPlatform} API
                            </button>
                          )}
                      </div>

                      {manualCopyHint && isOwner && selectedResponse?.status === 'approved' && (
                        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-700 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                          <span>
                            Direct API reply is restricted by the platform for this feedback format. Copy the
                            approved text and post manually, then confirm below.
                          </span>
                          <button
                            type="button"
                            onClick={() => handlePublish(selectedReview.id, 'manual_copy')}
                            className="px-3 py-1.5 rounded-lg bg-slate-800 text-white font-medium whitespace-nowrap shrink-0"
                          >
                            Confirm Manual Portal Publish
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Approval & Publish Audit History */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Approval &amp; Publish Audit Log
                </h3>
                <ResponsiveTableContainer>
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Timestamp</th>
                        <th className="py-2 pr-3 font-medium">Review ID</th>
                        <th className="py-2 pr-3 font-medium">Version</th>
                        <th className="py-2 pr-3 font-medium">Platform</th>
                        <th className="py-2 pr-3 font-medium">Action</th>
                        <th className="py-2 font-medium">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(data?.approvals || []).length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-5 text-center text-slate-500">
                            No reply approvals or publishing events recorded yet.
                          </td>
                        </tr>
                      ) : (
                        (data?.approvals || []).slice(0, 15).map((app) => (
                          <tr key={app.id}>
                            <td className="py-2 pr-3 font-mono tabular-nums text-slate-500">
                              {formatShortDateTime(app.createdAt)}
                            </td>
                            <td className="py-2 pr-3 font-mono tabular-nums">#{app.reviewId}</td>
                            <td className="py-2 pr-3 font-mono tabular-nums">v{app.responseVersion}</td>
                            <td className="py-2 pr-3">{app.destinationPlatform}</td>
                            <td className="py-2 pr-3 font-medium capitalize">
                              {app.action.replace(/_/g, ' ')}
                            </td>
                            <td className="py-2 text-slate-600">{app.notes || '—'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </ResponsiveTableContainer>
              </div>
            </div>
          )}

          {/* TAB 4: SENTIMENT ANALYTICS */}
          {activeTab === 'analytics' && (
            <div className="space-y-4 sm:space-y-6">
              {/* Timeframe Sentiment Trends (Daily / Weekly / Monthly) */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Daily, Weekly &amp; Monthly Sentiment Trends
                    </h3>
                    <p className="text-xs text-slate-500">
                      Positive, neutral, and negative review volume across selected granularity.
                    </p>
                  </div>
                  <div className="inline-flex border border-slate-200 rounded-lg p-0.5 bg-slate-50">
                    {(['daily', 'weekly', 'monthly'] as const).map((tf) => (
                      <button
                        key={tf}
                        type="button"
                        onClick={() => setAnalyticsTimeframe(tf)}
                        className={`px-3 py-1 rounded-md text-xs font-medium capitalize ${
                          analyticsTimeframe === tf
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tf}
                      </button>
                    ))}
                  </div>
                </div>

                {activeTimeline.length === 0 ? (
                  <div className="h-60 flex items-center justify-center text-xs text-slate-500">
                    No sentiment timeline points available for current filters.
                  </div>
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={activeTimeline}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Legend />
                        <Bar dataKey="positive" name="Positive" stackId="s" fill="#15803d" />
                        <Bar dataKey="neutral" name="Neutral" stackId="s" fill="#94a3b8" />
                        <Bar dataKey="negative" name="Negative" stackId="s" fill="#b91c1c" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* 8-Category Breakdown */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  8-Category Experience Satisfaction
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {(cx?.categoryBreakdown || []).map((cat) => (
                    <div key={cat.category} className="border border-slate-200 rounded-lg p-3 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800">{cat.label}</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900">
                          {cat.satisfactionScore}%
                        </span>
                      </div>
                      <div className="h-1.5 rounded bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full ${
                            cat.satisfactionScore >= 75
                              ? 'bg-emerald-600'
                              : cat.satisfactionScore >= 50
                                ? 'bg-amber-500'
                                : 'bg-red-600'
                          }`}
                          style={{ width: `${cat.satisfactionScore}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {cat.total} mentions · +{cat.positive} · ~{cat.neutral} · -{cat.negative}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Paanagam Product-Wise Satisfaction */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Paanagam Product-Wise Customer Satisfaction
                </h3>
                <ResponsiveTableContainer>
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-4 font-medium">Menu Product</th>
                        <th className="py-2 pr-4 font-medium">Mentions</th>
                        <th className="py-2 pr-4 font-medium">Satisfaction</th>
                        <th className="py-2 pr-4 font-medium">Avg Rating</th>
                        <th className="py-2 pr-4 font-medium">Split (+ / ~ / -)</th>
                        <th className="py-2 font-medium">Guest Highlight</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(cx?.productSatisfaction || []).map((prod) => (
                        <tr key={prod.productName}>
                          <td className="py-2.5 pr-4 font-medium text-slate-900">{prod.productName}</td>
                          <td className="py-2.5 pr-4 font-mono tabular-nums">{prod.totalMentions}</td>
                          <td className="py-2.5 pr-4 font-mono tabular-nums font-medium">
                            {prod.totalMentions > 0 ? `${prod.satisfactionScore}%` : '—'}
                          </td>
                          <td className="py-2.5 pr-4 font-mono tabular-nums">
                            {prod.avgRating !== null ? prod.avgRating.toFixed(2) : '—'}
                          </td>
                          <td className="py-2.5 pr-4 font-mono tabular-nums text-xs text-slate-600">
                            +{prod.positiveCount} / ~{prod.neutralCount} / -{prod.negativeCount}
                          </td>
                          <td className="py-2.5 text-xs text-slate-600 max-w-xs truncate">
                            {prod.topComplaintQuote
                              ? `Concern: "${prod.topComplaintQuote}"`
                              : prod.topPraiseQuote
                                ? `Praise: "${prod.topPraiseQuote}"`
                                : 'No mentions yet'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ResponsiveTableContainer>
              </div>

              {/* Campaign Recommendations & Operational Improvements */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Marketing Campaigns Recommended from Positive Feedback
                  </h3>
                  {(cx?.campaignRecommendations || []).length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Campaign ideas appear automatically as positive product mentions accumulate.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {(cx?.campaignRecommendations || []).map((rec) => (
                        <div key={rec.id} className="border border-slate-200 rounded-lg p-3 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-slate-900">{rec.title}</p>
                            <span className="text-[11px] font-mono tabular-nums text-emerald-700">
                              {rec.positiveMentions} positive
                            </span>
                          </div>
                          <p className="text-xs text-slate-700">{rec.tamilHeadline}</p>
                          <p className="text-xs text-slate-500">{rec.rationale}</p>
                          {onNavigate && (
                            <button
                              type="button"
                              onClick={() => onNavigate('marketing_studio')}
                              className="text-xs font-medium text-slate-900 underline pt-1"
                            >
                              Open in Marketing Studio
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Operational Improvement Suggestions from Recurring Complaints
                  </h3>
                  {(cx?.operationalSuggestions || []).length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No recurring negative complaints currently require operational intervention.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {(cx?.operationalSuggestions || []).map((sug) => (
                        <div key={sug.id} className="border border-slate-200 rounded-lg p-3 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-slate-900">
                              {sug.categoryLabel} · {sug.suggestedOwnerRole}
                            </p>
                            <span className="text-[11px] font-mono tabular-nums text-red-700 uppercase">
                              {sug.priority}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600">{sug.issueSummary}</p>
                          <p className="text-xs text-slate-800">{sug.recommendedAction}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: COMPLAINTS & ALERTS */}
          {activeTab === 'complaints' && (
            <div className="space-y-4 sm:space-y-6">
              {/* Serious Complaint Alerts */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <BellRing className="w-4 h-4 text-red-700" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    Immediate Serious Complaint Alerts ({seriousAlerts.length})
                  </h3>
                </div>
                <p className="text-xs text-slate-500">
                  Critical triggers covering hygiene, food safety, or staff misconduct. Immediate owner
                  review and corrective action tracking recommended.
                </p>
                {seriousAlerts.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                    No hygiene, food safety, or staff misconduct complaints detected.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {seriousAlerts.map((alert) => (
                      <div
                        key={alert.reviewId}
                        className="border border-red-200 bg-red-50/40 rounded-lg p-3.5 space-y-2"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                          <div className="text-xs">
                            <span className="font-semibold text-red-900">
                              {alertTypeLabel(alert.alertType)} ({alert.severity.toUpperCase()})
                            </span>
                            <span className="text-slate-400 mx-1.5">·</span>
                            <span className="font-medium text-slate-900">{alert.authorName}</span>
                            <span className="text-slate-400 mx-1.5">·</span>
                            <span className="text-slate-600">
                              {alert.source} ({alert.rating}/5 ★)
                            </span>
                            <span className="text-slate-400 mx-1.5">·</span>
                            <span className="font-mono tabular-nums text-slate-500">
                              {formatShortDate(alert.reviewDate)}
                            </span>
                          </div>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() =>
                                prefillCorrectiveAction({
                                  title: `${alertTypeLabel(alert.alertType)} resolution (${alert.authorName})`,
                                  category:
                                    alert.alertType === 'food_safety'
                                      ? 'food_safety'
                                      : alert.alertType === 'hygiene'
                                        ? 'hygiene'
                                        : 'staff_behaviour',
                                  severity: alert.severity,
                                  description: `${alert.reason} Guest excerpt: "${alert.excerpt}"`,
                                  linkedReviewIds: [alert.reviewId],
                                })
                              }
                              className="px-3 py-1.5 rounded-lg bg-red-700 text-white text-xs font-medium hover:bg-red-800 whitespace-nowrap shrink-0"
                            >
                              {alert.hasCorrectiveAction
                                ? 'Action Tracked — Add Follow-Up'
                                : 'Assign Corrective Action'}
                            </button>
                          )}
                        </div>
                        <p className="text-xs text-red-800">{alert.reason}</p>
                        <p className="text-xs text-slate-700 bg-white border border-red-100 rounded p-2">
                          &ldquo;{alert.excerpt}&rdquo;
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Recurring Complaint Clusters */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  Frequently Reported Recurring Complaint Clusters ({recurringComplaints.length})
                </h3>
                {recurringComplaints.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                    No recurring complaint threshold reached across analysed feedback.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {recurringComplaints.map((cluster) => (
                      <div key={cluster.clusterKey} className="border border-slate-200 rounded-lg p-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-sm font-semibold text-slate-900">{cluster.categoryLabel}</h4>
                          <span className="font-mono tabular-nums text-xs font-semibold text-red-700">
                            {cluster.count} reports
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          Platforms: {cluster.platforms.join(', ')} · Latest {formatShortDate(cluster.latestDate)}
                        </p>
                        <p className="text-xs text-slate-700">{cluster.recommendedOperationalFix}</p>
                        {cluster.sampleQuotes.length > 0 && (
                          <div className="text-xs text-slate-600 bg-slate-50 rounded p-2 space-y-1">
                            {cluster.sampleQuotes.slice(0, 2).map((q, i) => (
                              <p key={i} className="truncate">
                                &ldquo;{q}&rdquo;
                              </p>
                            ))}
                          </div>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() =>
                              prefillCorrectiveAction({
                                title: `Resolve recurring ${cluster.categoryLabel.toLowerCase()} complaints`,
                                category: cluster.category,
                                severity: cluster.count >= 4 ? 'critical' : 'high',
                                description: cluster.recommendedOperationalFix,
                                linkedReviewIds: cluster.reviewIds,
                              })
                            }
                            className="text-xs font-medium text-slate-900 underline"
                          >
                            Create Corrective Action Task
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 6: CORRECTIVE ACTIONS */}
          {activeTab === 'corrective_actions' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {canEdit && (
                <form
                  onSubmit={handleCreateCorrectiveAction}
                  className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3 self-start"
                >
                  <div className="flex items-center gap-2">
                    <ClipboardCheck className="w-4 h-4 text-slate-800" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Assign Corrective Action Task
                    </h3>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Task Title</label>
                    <input
                      type="text"
                      required
                      value={caTitle}
                      onChange={(e) => setCaTitle(e.target.value)}
                      placeholder="e.g. Sanitize espresso & filter station every 2 hours"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">Category</label>
                      <select
                        value={caCategory}
                        onChange={(e) => setCaCategory(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-200 text-xs bg-white"
                      >
                        <option value="hygiene">Hygiene</option>
                        <option value="food_safety">Food Safety</option>
                        <option value="staff_behaviour">Staff Behaviour</option>
                        <option value="taste">Taste</option>
                        <option value="quality">Quality</option>
                        <option value="waiting_time">Waiting Time</option>
                        <option value="pricing">Pricing</option>
                        <option value="ambience">Ambience</option>
                        <option value="service">Service</option>
                        <option value="general">General</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">Severity</label>
                      <select
                        value={caSeverity}
                        onChange={(e) => setCaSeverity(e.target.value as any)}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-200 text-xs bg-white"
                      >
                        <option value="critical">Critical</option>
                        <option value="high">High</option>
                        <option value="medium">Medium</option>
                        <option value="low">Low</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Responsible Person (Assignee)
                      </label>
                      <input
                        type="text"
                        required
                        value={caAssignee}
                        onChange={(e) => setCaAssignee(e.target.value)}
                        placeholder="e.g. Shift Supervisor"
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Target Deadline
                      </label>
                      <input
                        type="date"
                        required
                        value={caDueDate}
                        onChange={(e) => setCaDueDate(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Action Plan &amp; Root Cause Notes
                    </label>
                    <textarea
                      rows={3}
                      value={caDescription}
                      onChange={(e) => setCaDescription(e.target.value)}
                      placeholder="Steps required to resolve and prevent recurrence..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                    />
                  </div>
                  {caLinkedReviewIds.length > 0 && (
                    <p className="text-[11px] text-slate-500 font-mono">
                      Linked Review ID(s): {caLinkedReviewIds.map((id) => `#${id}`).join(', ')}
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={busyKey === 'create-ca'}
                    className="w-full py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50"
                  >
                    {busyKey === 'create-ca' ? 'Creating Task...' : 'Create Corrective Action'}
                  </button>
                </form>
              )}

              <div
                className={`${
                  canEdit ? 'lg:col-span-7' : 'lg:col-span-12'
                } bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Corrective Action Tracker ({filteredCorrectiveActions.length})
                  </h3>
                  <div className="inline-flex border border-slate-200 rounded-lg p-0.5 bg-slate-50">
                    {(['all', 'open', 'in_progress', 'resolved'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setActionStatusFilter(st)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize ${
                          actionStatusFilter === st
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {st.replace('_', ' ')}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredCorrectiveActions.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                    No corrective actions match this status filter.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredCorrectiveActions.map((act) => {
                      const isOverdue = act.status !== 'resolved' && act.dueDate < todayIso;
                      return (
                        <div key={act.id} className="border border-slate-200 rounded-lg p-3.5 space-y-2">
                          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                            <div>
                              <h4 className="text-sm font-semibold text-slate-900">{act.title}</h4>
                              <p className="text-xs text-slate-500 mt-0.5">
                                Assignee: <strong className="text-slate-700">{act.assignee}</strong> · Due:{' '}
                                <span
                                  className={`font-mono tabular-nums ${
                                    isOverdue ? 'text-red-700 font-semibold' : 'text-slate-700'
                                  }`}
                                >
                                  {act.dueDate}
                                  {isOverdue ? ' (OVERDUE)' : ''}
                                </span>{' '}
                                · {act.category.replace('_', ' ')} ·{' '}
                                <span className="uppercase">{act.severity}</span> · Status:{' '}
                                <span className="font-medium text-slate-800">
                                  {act.status.replace('_', ' ')}
                                </span>
                              </p>
                            </div>
                            {canEdit && (
                              <div className="flex items-center gap-1.5 shrink-0">
                                {act.status === 'open' && (
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateActionStatus(act.id, 'in_progress')}
                                    className="px-2.5 py-1 rounded border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                  >
                                    Start
                                  </button>
                                )}
                                {act.status !== 'resolved' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setResolvingActionId(act.id);
                                      setResolutionNoteInput(act.resolutionNotes || '');
                                    }}
                                    className="px-2.5 py-1 rounded bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                                  >
                                    Resolve
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCorrectiveAction(act.id)}
                                  className="p-1 text-slate-400 hover:text-red-700"
                                  title="Delete action"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>

                          {act.description && <p className="text-xs text-slate-700">{act.description}</p>}
                          {act.resolutionNotes && (
                            <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded p-2">
                              <strong>Resolution Notes:</strong> {act.resolutionNotes}
                            </p>
                          )}

                          {resolvingActionId === act.id && (
                            <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 space-y-2">
                              <input
                                type="text"
                                value={resolutionNoteInput}
                                onChange={(e) => setResolutionNoteInput(e.target.value)}
                                placeholder="Add brief verification / resolution note..."
                                className="w-full px-2.5 py-1.5 rounded border border-slate-200 bg-white text-xs"
                              />
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setResolvingActionId(null)}
                                  className="px-2.5 py-1 rounded border border-slate-200 bg-white text-xs"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdateActionStatus(act.id, 'resolved', resolutionNoteInput)
                                  }
                                  className="px-3 py-1 rounded bg-emerald-700 text-white text-xs font-medium"
                                >
                                  Confirm Resolved
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 7: DAILY & WEEKLY REPORTS */}
          {activeTab === 'reports' && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center gap-2">
                  <FileBarChart2 className="w-4 h-4 text-slate-800" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Daily &amp; Weekly Customer Experience Reports
                    </h3>
                    <p className="text-xs text-slate-500">
                      Automated English and Tamil executive digests with metrics, alerts, and action items.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex border border-slate-200 rounded-lg p-0.5 bg-slate-50">
                    {(['daily', 'weekly'] as const).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setReportPeriod(p)}
                        className={`px-3 py-1 rounded-md text-xs font-medium capitalize ${
                          reportPeriod === p ? 'bg-slate-900 text-white' : 'text-slate-600'
                        }`}
                      >
                        {p} Report
                      </button>
                    ))}
                  </div>
                  {reportData && (
                    <button
                      type="button"
                      onClick={handleDownloadReport}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download (.txt)
                    </button>
                  )}
                </div>
              </div>

              {reportLoading || !reportData ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
                  Generating {reportPeriod} customer experience digest...
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                      <p className="text-xs text-slate-500">Total Feedback</p>
                      <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                        {reportData.totalFeedback}
                      </p>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                      <p className="text-xs text-slate-500">Sentiment Score</p>
                      <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                        {reportData.overallSentimentScore !== null
                          ? `${reportData.overallSentimentScore}/100`
                          : '—'}
                      </p>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                      <p className="text-xs text-slate-500">Google Avg Rating</p>
                      <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                        {reportData.googleAverageRating !== null
                          ? reportData.googleAverageRating.toFixed(2)
                          : '—'}
                      </p>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                      <p className="text-xs text-slate-500">Open / Overdue Actions</p>
                      <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                        {reportData.correctiveActionsSummary.open} /{' '}
                        <span className="text-red-700">{reportData.correctiveActionsSummary.overdue}</span>
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                          English Executive Digest
                        </h4>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(reportData.digestEnglish);
                            setActionMsg('English digest copied.');
                          }}
                          className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900"
                        >
                          <Copy className="w-3 h-3" /> Copy
                        </button>
                      </div>
                      <pre className="whitespace-pre-wrap font-sans text-xs text-slate-800 bg-slate-50 border border-slate-100 rounded-lg p-3 leading-relaxed">
                        {reportData.digestEnglish}
                      </pre>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                          Tamil Digest (தமிழ் அறிக்கை)
                        </h4>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(reportData.digestTamil);
                            setActionMsg('Tamil digest copied.');
                          }}
                          className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900"
                        >
                          <Copy className="w-3 h-3" /> Copy
                        </button>
                      </div>
                      <pre className="whitespace-pre-wrap font-sans text-xs text-slate-800 bg-slate-50 border border-slate-100 rounded-lg p-3 leading-relaxed">
                        {reportData.digestTamil}
                      </pre>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 8: SETTINGS & CONNECTIONS */}
          {activeTab === 'settings' && (
            <div className="space-y-4 sm:space-y-6">
              {/* Customer Experience Automation & Alert Controls */}
              {settingsDraft && (
                <form
                  onSubmit={handleSaveExperienceSettings}
                  className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Settings2 className="w-4 h-4 text-slate-800" />
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Review Automation, Auto-Reply Guardrails &amp; Alerts
                        </h3>
                        <p className="text-xs text-slate-500">
                          Auto-reply is strictly disabled by default. Negative and sensitive complaints always
                          require administrator approval.
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <label className="border border-slate-200 rounded-lg p-3.5 flex items-start gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!isOwner}
                        checked={Boolean(settingsDraft.autoReplyLowRiskPositive)}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({
                            ...s,
                            autoReplyLowRiskPositive: e.target.checked,
                          }))
                        }
                        className="mt-1"
                      />
                      <div>
                        <p className="text-xs font-semibold text-slate-900">
                          Optional Auto-Reply for Low-Risk Positive Feedback (Default: OFF)
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Applies ONLY to non-complaint positive feedback rated {settingsDraft.autoReplyMinRating ?? 4}
                          ★+ where direct platform API reply is supported. Negative reviews, complaints,
                          suggestions, and safety/staff issues ALWAYS require owner approval.
                        </p>
                      </div>
                    </label>

                    <div className="border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                      <label className="flex items-center gap-2 text-xs text-slate-800">
                        <input
                          type="checkbox"
                          disabled={!isOwner}
                          checked={settingsDraft.autoAnalyseOnSync !== false}
                          onChange={(e) =>
                            setSettingsDraft((s) => ({ ...s, autoAnalyseOnSync: e.target.checked }))
                          }
                        />
                        Auto-analyse new feedback on sync with built-in Gemini AI
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-800">
                        <input
                          type="checkbox"
                          disabled={!isOwner}
                          checked={settingsDraft.alertOnHygieneFoodSafety !== false}
                          onChange={(e) =>
                            setSettingsDraft((s) => ({
                              ...s,
                              alertOnHygieneFoodSafety: e.target.checked,
                            }))
                          }
                        />
                        Immediate administrator alert for hygiene &amp; food safety complaints
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-800">
                        <input
                          type="checkbox"
                          disabled={!isOwner}
                          checked={settingsDraft.alertOnStaffMisconduct !== false}
                          onChange={(e) =>
                            setSettingsDraft((s) => ({
                              ...s,
                              alertOnStaffMisconduct: e.target.checked,
                            }))
                          }
                        />
                        Immediate administrator alert for staff misconduct complaints
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Default Reply Language
                      </label>
                      <select
                        disabled={!isOwner}
                        value={settingsDraft.defaultReplyLanguage || 'match_customer'}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({ ...s, defaultReplyLanguage: e.target.value as any }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white"
                      >
                        <option value="match_customer">Match Guest Language</option>
                        <option value="en">English</option>
                        <option value="ta">Tamil (தமிழ்)</option>
                        <option value="tanglish">Tanglish</option>
                        <option value="bilingual">Bilingual</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Auto-Reply Minimum Star Rating
                      </label>
                      <select
                        disabled={!isOwner}
                        value={settingsDraft.autoReplyMinRating ?? 4}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({ ...s, autoReplyMinRating: Number(e.target.value) }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white"
                      >
                        <option value={4}>4 Stars &amp; Above</option>
                        <option value={5}>5 Stars Only</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Recurring Complaint Alert Threshold
                      </label>
                      <input
                        type="number"
                        min={2}
                        max={20}
                        disabled={!isOwner}
                        value={settingsDraft.recurringComplaintThreshold ?? 2}
                        onChange={(e) =>
                          setSettingsDraft((s) => ({
                            ...s,
                            recurringComplaintThreshold: Number(e.target.value),
                          }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono tabular-nums"
                      />
                    </div>
                  </div>

                  {isOwner && (
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={busyKey === 'save-exp-settings'}
                        className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50"
                      >
                        {busyKey === 'save-exp-settings' ? 'Saving...' : 'Save Experience Settings'}
                      </button>
                    </div>
                  )}
                </form>
              )}

              {/* Platform Connection Diagnostics & Permissions */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Platform Connections, Permissions &amp; Webhook Status
                    </h3>
                    <p className="text-xs text-slate-500">
                      Real-time verification of connected Google Business Profile and Meta credentials.
                    </p>
                  </div>
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate('channel_connections')}
                      className="text-xs font-medium text-slate-900 underline whitespace-nowrap"
                    >
                      Manage OAuth &amp; Meta Tokens
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {platformDiagnostics.map((diag) => (
                    <div key={diag.platform} className="border border-slate-200 rounded-lg p-3.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-900">{diag.label}</span>
                        <span
                          className={`text-[11px] font-medium uppercase ${
                            diag.status === 'connected'
                              ? 'text-emerald-700'
                              : diag.status === 'expired' || diag.status === 'error'
                                ? 'text-red-700'
                                : 'text-slate-500'
                          }`}
                        >
                          {diag.status.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">
                        Account: {diag.accountIdentity || 'Not linked'}
                      </p>
                      <p className="text-[11px] text-slate-500">{diag.replyCapabilityNote}</p>
                      {diag.tokenExpiresAt && (
                        <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                          Token expires: {formatShortDateTime(diag.tokenExpiresAt)}
                        </p>
                      )}
                      {diag.missingPermissions.length > 0 && (
                        <p className="text-[11px] text-red-700">
                          Missing permissions/prereqs: {diag.missingPermissions.join(', ')}
                        </p>
                      )}
                      {diag.lastError && (
                        <p className="text-[11px] text-red-700 bg-red-50 rounded p-1.5">{diag.lastError}</p>
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => handleSyncPlatform(diag.platform)}
                          disabled={busyKey === `sync-${diag.platform}`}
                          className="w-full mt-1 py-1.5 rounded border border-slate-200 text-xs font-medium text-slate-800 hover:bg-slate-50"
                        >
                          {busyKey === `sync-${diag.platform}` ? 'Syncing...' : `Sync ${diag.label}`}
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {/* Source Preferences & Webhook Telemetry */}
                {data?.webhookStatus && (
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-700 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <strong>Meta Feedback Webhook:</strong>{' '}
                      <code className="font-mono text-[11px]">{data.webhookStatus.endpointPath}</code> · App
                      Secret {data.webhookStatus.appSecretConfigured ? 'Configured' : 'Not Configured'} · Events
                      received: <span className="font-mono">{data.webhookStatus.eventsReceived}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      Last event: {formatShortDateTime(data.webhookStatus.lastEventAt)}
                    </div>
                  </div>
                )}

                {/* Per-Source Language Defaults */}
                {(data?.sources || []).length > 0 && (
                  <ResponsiveTableContainer className="pt-2">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-3 font-medium">Source</th>
                          <th className="py-2 pr-3 font-medium">Status</th>
                          <th className="py-2 pr-3 font-medium">Total Synced</th>
                          <th className="py-2 pr-3 font-medium">Auto-Analyse</th>
                          <th className="py-2 font-medium">Default Reply Language</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(data?.sources || []).map((src) => (
                          <tr key={src.id}>
                            <td className="py-2 pr-3 font-medium text-slate-800">{src.displayName}</td>
                            <td className="py-2 pr-3">{src.connectionStatus}</td>
                            <td className="py-2 pr-3 font-mono tabular-nums">{src.totalSynced}</td>
                            <td className="py-2 pr-3">
                              <input
                                type="checkbox"
                                disabled={!canEdit}
                                checked={src.autoAnalyse}
                                onChange={(e) =>
                                  handleUpdateSourceSettings(src, { autoAnalyse: e.target.checked })
                                }
                              />
                            </td>
                            <td className="py-2">
                              <select
                                disabled={!canEdit}
                                value={src.defaultReplyLanguage}
                                onChange={(e) =>
                                  handleUpdateSourceSettings(src, {
                                    defaultReplyLanguage: e.target.value,
                                  })
                                }
                                className="px-2 py-1 rounded border border-slate-200 bg-white text-xs"
                              >
                                <option value="match_customer">Match Customer</option>
                                <option value="en">English</option>
                                <option value="ta">Tamil</option>
                                <option value="tanglish">Tanglish</option>
                                <option value="bilingual">Bilingual</option>
                              </select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </ResponsiveTableContainer>
                )}
              </div>

              {/* Sync History Table */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
                <h3 className="text-sm font-semibold text-slate-900 mb-3">Recent Platform Sync Logs</h3>
                <ResponsiveTableContainer>
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Time</th>
                        <th className="py-2 pr-3 font-medium">Platform</th>
                        <th className="py-2 pr-3 font-medium">Status</th>
                        <th className="py-2 pr-3 font-medium">Fetched / New / Updated / Dupes</th>
                        <th className="py-2 font-medium">Notes / Errors</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(data?.syncLogs || []).length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-5 text-center text-slate-500">
                            No platform sync logs recorded yet.
                          </td>
                        </tr>
                      ) : (
                        (data?.syncLogs || []).slice(0, 15).map((log) => (
                          <tr key={log.id}>
                            <td className="py-2 pr-3 font-mono tabular-nums text-slate-500">
                              {formatShortDateTime(log.createdAt)}
                            </td>
                            <td className="py-2 pr-3 font-medium">{log.platform}</td>
                            <td
                              className={`py-2 pr-3 font-medium uppercase ${
                                log.status === 'success'
                                  ? 'text-emerald-700'
                                  : log.status === 'error'
                                    ? 'text-red-700'
                                    : 'text-amber-700'
                              }`}
                            >
                              {log.status}
                            </td>
                            <td className="py-2 pr-3 font-mono tabular-nums">
                              {log.fetchedCount} / {log.importedCount} / {log.updatedCount} /{' '}
                              {log.duplicatesSkipped}
                            </td>
                            <td className="py-2 text-slate-600">{log.errorMessage || 'OK'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </ResponsiveTableContainer>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
