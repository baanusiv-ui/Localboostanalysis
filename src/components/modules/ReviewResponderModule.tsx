import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  MessageCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest, type WorkspaceData } from '../../lib/api';

type ReviewResponderSource = 'google_business' | 'facebook';
type ReviewResponderSentiment = 'positive' | 'neutral' | 'negative';
type ReviewResponderReplyStatus =
  | 'posted'
  | 'pending_approval'
  | 'manual_copy_needed'
  | 'rejected';

interface ReviewResponderReviewRecord {
  id: number;
  restaurantId: number;
  source: ReviewResponderSource;
  externalReviewId: string;
  dedupeKey: string;
  authorName: string;
  rating: number;
  sentiment: ReviewResponderSentiment;
  comment: string;
  reviewDate: string;
  mode: 'test' | 'live';
  replyStatus: ReviewResponderReplyStatus;
  apiPostingSupported: boolean;
  whatsappAlertStatus: 'not_needed' | 'sent_live' | 'simulated_test_mode' | 'failed';
  whatsappAlertSentAt?: string | null;
  whatsappAlertPreview?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ReviewResponderReplyRecord {
  id: number;
  restaurantId: number;
  reviewId: number;
  dedupeKey: string;
  source: ReviewResponderSource;
  rating: number;
  sentiment: ReviewResponderSentiment;
  replyTextTamil: string;
  replyTextEnglish: string;
  combinedReplyText: string;
  whatsappLink: string;
  status: ReviewResponderReplyStatus;
  deliveryChannel: 'google_api' | 'google_test_simulated' | 'facebook_manual_paste' | 'not_sent';
  manualCopyRequired: boolean;
  autoReplied: boolean;
  whatsappAlertSent: boolean;
  approvedByEmail?: string | null;
  approvedAt?: string | null;
  postedAt?: string | null;
  rejectedAt?: string | null;
  rejectionReason?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ReviewResponderSyncLogRecord {
  id: number;
  trigger: 'scheduled_15m' | 'manual_check' | 'test_seed' | 'simulate_review';
  mode: 'test' | 'live';
  checkedAt: string;
  newReviewsFound: number;
  autoRepliedCount: number;
  pendingApprovalCount: number;
  manualCopyCount: number;
  skippedDuplicatesCount: number;
  whatsappAlertsSent: number;
  status: 'success' | 'error';
  note?: string | null;
}

interface ReviewResponderItemView {
  review: ReviewResponderReviewRecord;
  reply: ReviewResponderReplyRecord | null;
}

interface ReviewResponderTemplateConfig {
  id: number;
  restaurantId: number;
  ownerUid: string;
  positiveTemplateTamil: string;
  positiveTemplateEnglish: string;
  neutralTemplateTamil: string;
  neutralTemplateEnglish: string;
  whatsappLink: string;
  useTemplatesForAutoReply: boolean;
  createdAt: string;
  updatedAt: string;
}

interface ReviewResponderStateResponse {
  restaurantId: number;
  mode: 'test' | 'live';
  pollIntervalMinutes: number;
  lastPolledAt: string | null;
  nextPollAt: string | null;
  whatsappSuggestionsLink: string;
  ownerWhatsappNumber: string;
  credentialsStatus: {
    mode: 'test' | 'live';
    googleBusinessConfigured: boolean;
    metaFacebookConfigured: boolean;
    facebookApiReplySupported: false;
    whatsappAlertsConfigured: boolean;
    geminiConfigured: boolean;
    whatsappSuggestionsLink: string;
    ownerWhatsappNumber: string;
  };
  templateConfig?: ReviewResponderTemplateConfig;
  summary: {
    totalReviews: number;
    postedCount: number;
    pendingApprovalCount: number;
    manualCopyCount: number;
    rejectedCount: number;
    positiveCount: number;
    neutralCount: number;
    negativeCount: number;
    whatsappAlertsSentCount: number;
  };
  items: ReviewResponderItemView[];
  syncLogs: ReviewResponderSyncLogRecord[];
}

interface ReviewResponderViewProps {
  workspace: WorkspaceData;
  userRole: 'owner' | 'manager' | 'operator';
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function sourceLabel(source: ReviewResponderSource): string {
  return source === 'google_business' ? 'Google Business Profile' : 'Meta (Facebook)';
}

function sentimentLabel(sentiment: ReviewResponderSentiment): string {
  if (sentiment === 'positive') return 'Positive';
  if (sentiment === 'neutral') return 'Neutral';
  return 'Negative';
}

function sentimentColorClass(sentiment: ReviewResponderSentiment): string {
  if (sentiment === 'positive') return 'text-emerald-700';
  if (sentiment === 'neutral') return 'text-amber-700';
  return 'text-rose-700';
}

function statusLabel(status: ReviewResponderReplyStatus): string {
  if (status === 'posted') return 'Posted';
  if (status === 'pending_approval') return 'Pending Approval';
  if (status === 'manual_copy_needed') return 'Manual Paste Needed';
  return 'Rejected';
}

function statusColorClass(status: ReviewResponderReplyStatus): string {
  if (status === 'posted') return 'text-emerald-700';
  if (status === 'pending_approval') return 'text-rose-700';
  if (status === 'manual_copy_needed') return 'text-indigo-700';
  return 'text-slate-500';
}

type TemplateFieldKey = 'posTamil' | 'posEnglish' | 'neuTamil' | 'neuEnglish';

const TEMPLATE_FIELD_LABELS: Record<TemplateFieldKey, string> = {
  posTamil: 'Positive (4–5★) — Tamil',
  posEnglish: 'Positive (4–5★) — English',
  neuTamil: 'Neutral (3★) — Tamil',
  neuEnglish: 'Neutral (3★) — English',
};

function hasWhatsappPlaceholder(text: string): boolean {
  return /\{\{\s*(?:whatsappLink|whatsapp_link)\s*\}\}/i.test(text);
}

export function insertTagAtCursor(
  currentValue: string,
  tag: string,
  selectionStart: number,
  selectionEnd: number,
  maxLength = 1500
): { nextValue: string; nextCursor: number } {
  const safeStart = Math.max(0, Math.min(selectionStart, currentValue.length));
  const safeEnd = Math.max(safeStart, Math.min(selectionEnd, currentValue.length));
  const before = currentValue.slice(0, safeStart);
  const after = currentValue.slice(safeEnd);
  const candidate = `${before}${tag}${after}`;
  if (candidate.length > maxLength) {
    return { nextValue: currentValue, nextCursor: safeStart };
  }
  return {
    nextValue: candidate,
    nextCursor: safeStart + tag.length,
  };
}

function renderPreviewTemplate(
  template: string,
  values: { restaurantName: string; whatsappLink: string; reviewerName: string }
): string {
  const link = values.whatsappLink.trim() || 'https://wa.me/917871797171';
  let rendered = template
    .replace(/\{\{\s*(?:restaurantName|restaurant_name)\s*\}\}/gi, values.restaurantName.trim() || 'Paanagam')
    .replace(/\{\{\s*(?:whatsappLink|whatsapp_link)\s*\}\}/gi, link)
    .replace(/\{\{\s*(?:reviewerName|reviewer_name)\s*\}\}/gi, values.reviewerName.trim() || 'Guest')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (rendered && !rendered.includes(link)) {
    rendered = `${rendered} ${link}`;
  }
  return rendered;
}

const TEMPLATE_PLACEHOLDERS = [
  { token: '{{restaurantName}}', label: 'Restaurant Name' },
  { token: '{{whatsappLink}}', label: 'WhatsApp Link' },
  { token: '{{reviewerName}}', label: 'Reviewer Name' },
] as const;

export function ReviewResponderView({ workspace, userRole }: ReviewResponderViewProps) {
  const restaurantId = workspace.restaurant.id;
  const restaurantName = workspace.restaurant.name || 'Paanagam';
  const [state, setState] = useState<ReviewResponderStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [checkingNow, setCheckingNow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'reviews' | 'templates'>('reviews');
  const [statusFilter, setStatusFilter] = useState<'all' | ReviewResponderReplyStatus>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | ReviewResponderSource>('all');
  const [showScheduleDetails, setShowScheduleDetails] = useState(false);
  const [showSimulateForm, setShowSimulateForm] = useState(false);

  const [busyReplyId, setBusyReplyId] = useState<number | null>(null);
  const [editingReplyId, setEditingReplyId] = useState<number | null>(null);
  const [editTamil, setEditTamil] = useState('');
  const [editEnglish, setEditEnglish] = useState('');
  const [copiedReplyId, setCopiedReplyId] = useState<number | null>(null);
  const [expandedAlertIds, setExpandedAlertIds] = useState<Record<number, boolean>>({});

  // Auto-reply template configuration state
  const [posTamil, setPosTamil] = useState('');
  const [posEnglish, setPosEnglish] = useState('');
  const [neuTamil, setNeuTamil] = useState('');
  const [neuEnglish, setNeuEnglish] = useState('');
  const [templateWhatsappLink, setTemplateWhatsappLink] = useState('https://wa.me/917871797171');
  const [useTemplatesForAutoReply, setUseTemplatesForAutoReply] = useState(true);
  const [previewReviewerName, setPreviewReviewerName] = useState('Karthik Subramanian');
  const [savingTemplates, setSavingTemplates] = useState(false);
  const [resettingTemplates, setResettingTemplates] = useState(false);
  const [activeTemplateField, setActiveTemplateField] = useState<TemplateFieldKey>('posEnglish');
  const textareaRefs = useRef<Record<TemplateFieldKey, HTMLTextAreaElement | null>>({
    posTamil: null,
    posEnglish: null,
    neuTamil: null,
    neuEnglish: null,
  });
  const selectionRef = useRef<Record<TemplateFieldKey, { start: number; end: number } | null>>({
    posTamil: null,
    posEnglish: null,
    neuTamil: null,
    neuEnglish: null,
  });

  // Test-mode review simulator state
  const [simSource, setSimSource] = useState<ReviewResponderSource>('google_business');
  const [simRating, setSimRating] = useState<number>(2);
  const [simAuthor, setSimAuthor] = useState('Vigneshwaran M');
  const [simComment, setSimComment] = useState(
    'Ordered Rose Milk and Falooda for takeaway, but the parcel took 25 minutes and was warm.'
  );
  const [simSubmitting, setSimSubmitting] = useState(false);

  const hydrateTemplateForm = useCallback((cfg: ReviewResponderTemplateConfig | undefined) => {
    if (!cfg) return;
    setPosTamil(cfg.positiveTemplateTamil);
    setPosEnglish(cfg.positiveTemplateEnglish);
    setNeuTamil(cfg.neutralTemplateTamil);
    setNeuEnglish(cfg.neutralTemplateEnglish);
    setTemplateWhatsappLink(cfg.whatsappLink || 'https://wa.me/917871797171');
    setUseTemplatesForAutoReply(Boolean(cfg.useTemplatesForAutoReply));
  }, []);

  const showNotice = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((current) => (current === message ? null : current));
    }, 4000);
  }, []);

  const loadState = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<ReviewResponderStateResponse>(
        `/api/v1/restaurants/${restaurantId}/review-responder/state`
      );
      setState(data);
      hydrateTemplateForm(data.templateConfig);
    } catch (err: any) {
      setError(err?.message || 'Unable to load Review Responder.');
    } finally {
      setLoading(false);
    }
  }, [restaurantId, hydrateTemplateForm]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const templatesDirty = useMemo(() => {
    const saved = state?.templateConfig;
    if (!saved) return false;
    return (
      posTamil !== saved.positiveTemplateTamil ||
      posEnglish !== saved.positiveTemplateEnglish ||
      neuTamil !== saved.neutralTemplateTamil ||
      neuEnglish !== saved.neutralTemplateEnglish ||
      templateWhatsappLink.trim() !== (saved.whatsappLink || '') ||
      useTemplatesForAutoReply !== Boolean(saved.useTemplatesForAutoReply)
    );
  }, [
    state?.templateConfig,
    posTamil,
    posEnglish,
    neuTamil,
    neuEnglish,
    templateWhatsappLink,
    useTemplatesForAutoReply,
  ]);

  const captureSelection = (fieldKey: TemplateFieldKey, el: HTMLTextAreaElement) => {
    setActiveTemplateField(fieldKey);
    selectionRef.current[fieldKey] = {
      start: el.selectionStart ?? el.value.length,
      end: el.selectionEnd ?? el.selectionStart ?? el.value.length,
    };
  };

  const insertPlaceholderAtCursor = (fieldKey: TemplateFieldKey, token: string) => {
    const fieldMap: Record<
      TemplateFieldKey,
      { value: string; setter: React.Dispatch<React.SetStateAction<string>> }
    > = {
      posTamil: { value: posTamil, setter: setPosTamil },
      posEnglish: { value: posEnglish, setter: setPosEnglish },
      neuTamil: { value: neuTamil, setter: setNeuTamil },
      neuEnglish: { value: neuEnglish, setter: setNeuEnglish },
    };

    const target = fieldMap[fieldKey];
    const el = textareaRefs.current[fieldKey];
    const isFocused = el !== null && document.activeElement === el;
    const savedRange = selectionRef.current[fieldKey];

    const start =
      isFocused && typeof el.selectionStart === 'number'
        ? el.selectionStart
        : savedRange
          ? savedRange.start
          : target.value.length;
    const end =
      isFocused && typeof el.selectionEnd === 'number'
        ? el.selectionEnd
        : savedRange
          ? savedRange.end
          : start;

    const { nextValue, nextCursor } = insertTagAtCursor(target.value, token, start, end, 1500);
    target.setter(nextValue);
    setActiveTemplateField(fieldKey);
    selectionRef.current[fieldKey] = { start: nextCursor, end: nextCursor };

    window.requestAnimationFrame(() => {
      const node = textareaRefs.current[fieldKey];
      if (node) {
        node.focus();
        node.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  const handleSaveTemplates = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTemplates(true);
    setError(null);
    try {
      const res = await apiRequest<{ templateConfig: ReviewResponderTemplateConfig }>(
        `/api/v1/restaurants/${restaurantId}/review-responder/templates`,
        {
          method: 'PUT',
          body: JSON.stringify({
            positiveTemplateTamil: posTamil.trim(),
            positiveTemplateEnglish: posEnglish.trim(),
            neutralTemplateTamil: neuTamil.trim(),
            neutralTemplateEnglish: neuEnglish.trim(),
            whatsappLink: templateWhatsappLink.trim(),
            useTemplatesForAutoReply,
          }),
        }
      );
      hydrateTemplateForm(res.templateConfig);
      setState((prev) =>
        prev
          ? {
              ...prev,
              whatsappSuggestionsLink: res.templateConfig.whatsappLink,
              templateConfig: res.templateConfig,
            }
          : prev
      );
      showNotice('Auto-reply templates saved. New positive and neutral reviews will use these templates.');
    } catch (err: any) {
      setError(err?.message || 'Failed to save auto-reply templates.');
    } finally {
      setSavingTemplates(false);
    }
  };

  const handleResetTemplates = async () => {
    setResettingTemplates(true);
    setError(null);
    try {
      const res = await apiRequest<{ templateConfig: ReviewResponderTemplateConfig }>(
        `/api/v1/restaurants/${restaurantId}/review-responder/templates/reset`,
        { method: 'POST' }
      );
      hydrateTemplateForm(res.templateConfig);
      setState((prev) =>
        prev
          ? {
              ...prev,
              whatsappSuggestionsLink: res.templateConfig.whatsappLink,
              templateConfig: res.templateConfig,
            }
          : prev
      );
      showNotice('Templates restored to defaults.');
    } catch (err: any) {
      setError(err?.message || 'Failed to reset auto-reply templates.');
    } finally {
      setResettingTemplates(false);
    }
  };

  const handleCheckNow = async () => {
    setCheckingNow(true);
    setError(null);
    try {
      const res = await apiRequest<{
        newItemsCreated: number;
        skippedDuplicatesCount: number;
        state: ReviewResponderStateResponse;
      }>(`/api/v1/restaurants/${restaurantId}/review-responder/check-now`, {
        method: 'POST',
      });
      setState(res.state);
      showNotice(
        res.newItemsCreated > 0
          ? `Checked sources: processed ${res.newItemsCreated} new review(s).`
          : `Checked Google Business & Facebook: no new reviews (${res.skippedDuplicatesCount} already handled).`
      );
    } catch (err: any) {
      setError(err?.message || 'Failed to check for new reviews.');
    } finally {
      setCheckingNow(false);
    }
  };

  const handleSimulateReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!simAuthor.trim() || !simComment.trim()) return;
    setSimSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<{
        created: ReviewResponderItemView | null;
        skippedDuplicate: boolean;
        state: ReviewResponderStateResponse;
      }>(`/api/v1/restaurants/${restaurantId}/review-responder/simulate-review`, {
        method: 'POST',
        body: JSON.stringify({
          source: simSource,
          rating: simRating,
          authorName: simAuthor.trim(),
          comment: simComment.trim(),
        }),
      });
      setState(res.state);
      setShowSimulateForm(false);
      if (res.created) {
        const st = res.created.review.replyStatus;
        if (st === 'posted') {
          showNotice('Test review auto-replied in Tamil & English.');
        } else if (st === 'pending_approval') {
          showNotice('Negative review saved as Pending Approval with WhatsApp alert preview.');
        } else if (st === 'manual_copy_needed') {
          showNotice('Facebook draft created for manual copy & paste.');
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to simulate test review.');
    } finally {
      setSimSubmitting(false);
    }
  };

  const startEdit = (reply: ReviewResponderReplyRecord) => {
    setEditingReplyId(reply.id);
    setEditTamil(reply.replyTextTamil);
    setEditEnglish(reply.replyTextEnglish);
  };

  const cancelEdit = () => {
    setEditingReplyId(null);
    setEditTamil('');
    setEditEnglish('');
  };

  const handleSaveEdit = async (replyId: number) => {
    setBusyReplyId(replyId);
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/review-responder/replies/${replyId}`, {
        method: 'PUT',
        body: JSON.stringify({
          replyTextTamil: editTamil.trim(),
          replyTextEnglish: editEnglish.trim(),
        }),
      });
      cancelEdit();
      await loadState();
      showNotice('Reply draft updated (WhatsApp suggestions link preserved).');
    } catch (err: any) {
      setError(err?.message || 'Failed to save draft changes.');
    } finally {
      setBusyReplyId(null);
    }
  };

  const handleApprove = async (replyId: number, source: ReviewResponderSource) => {
    setBusyReplyId(replyId);
    setError(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/review-responder/replies/${replyId}/approve`,
        { method: 'POST' }
      );
      await loadState();
      showNotice(
        source === 'facebook'
          ? 'Draft approved. Ready to copy and paste manually on Facebook.'
          : 'Draft approved and posted.'
      );
    } catch (err: any) {
      setError(err?.message || 'Failed to approve reply draft.');
    } finally {
      setBusyReplyId(null);
    }
  };

  const handleReject = async (replyId: number) => {
    setBusyReplyId(replyId);
    setError(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/review-responder/replies/${replyId}/reject`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: 'Rejected by owner on Reviews page' }),
        }
      );
      await loadState();
      showNotice('Draft rejected. Nothing was posted.');
    } catch (err: any) {
      setError(err?.message || 'Failed to reject reply draft.');
    } finally {
      setBusyReplyId(null);
    }
  };

  const handleCopyManualReply = async (reply: ReviewResponderReplyRecord) => {
    try {
      await navigator.clipboard.writeText(reply.combinedReplyText);
      setCopiedReplyId(reply.id);
      showNotice('Tamil + English reply copied. Paste it on Facebook, then click Mark as Pasted.');
      window.setTimeout(() => {
        setCopiedReplyId((cur) => (cur === reply.id ? null : cur));
      }, 2500);
    } catch {
      setError('Could not access clipboard. Please select and copy the reply text manually.');
    }
  };

  const handleMarkPasted = async (replyId: number) => {
    setBusyReplyId(replyId);
    setError(null);
    try {
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/review-responder/replies/${replyId}/mark-pasted`,
        { method: 'POST' }
      );
      await loadState();
      showNotice('Marked as pasted on Facebook and locked against duplicate replies.');
    } catch (err: any) {
      setError(err?.message || 'Failed to mark reply as pasted.');
    } finally {
      setBusyReplyId(null);
    }
  };

  const filteredItems = useMemo(() => {
    if (!state) return [];
    return state.items.filter((item) => {
      if (statusFilter !== 'all' && item.review.replyStatus !== statusFilter) return false;
      if (sourceFilter !== 'all' && item.review.source !== sourceFilter) return false;
      return true;
    });
  }, [state, statusFilter, sourceFilter]);

  if (userRole !== 'owner') {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <h2 className="text-base font-semibold text-slate-900">Owner Access Required</h2>
        <p className="text-sm text-slate-600 mt-1">
          Only the restaurant owner can view and approve Review Responder replies.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Review Responder
          </h1>
          <p className="text-xs text-slate-600 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-slate-900">
              {state?.mode === 'live' ? 'Live Mode' : 'Test Mode (Sample Reviews)'}
            </span>
            <span>·</span>
            <span>Checks Google Business &amp; Meta Facebook every {state?.pollIntervalMinutes ?? 15} min server-side</span>
            <span>·</span>
            <a
              href={state?.whatsappSuggestionsLink || 'https://wa.me/917871797171'}
              target="_blank"
              rel="noreferrer"
              className="text-emerald-700 hover:underline inline-flex items-center gap-1 font-medium"
            >
              {(state?.whatsappSuggestionsLink || 'https://wa.me/917871797171').replace(/^https?:\/\//, '')}
              <ExternalLink className="w-3 h-3" />
            </a>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {state?.mode === 'test' && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('reviews');
                setShowSimulateForm((v) => !v);
              }}
              className="px-3 py-2 text-xs font-medium bg-white text-slate-800 border border-slate-300 rounded-md hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Test New Review
            </button>
          )}
          <button
            type="button"
            onClick={handleCheckNow}
            disabled={checkingNow || loading}
            className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingNow ? 'animate-spin' : ''}`} />
            {checkingNow ? 'Checking...' : 'Check Now'}
          </button>
        </div>
      </div>

      {/* Primary View Switcher */}
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveTab('reviews')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              activeTab === 'reviews'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Reviews Queue ({state?.summary.totalReviews ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('templates')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'templates'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Auto-Reply Templates
            {templatesDirty && <span className="text-amber-600 font-semibold">· Unsaved</span>}
          </button>
        </div>
      </div>

      {/* Notices */}
      {toast && (
        <div className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900 flex items-center justify-between">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            {toast}
          </span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div className="px-4 py-2.5 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-900 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Auto-Reply Template Configuration Interface */}
      {activeTab === 'templates' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveTemplates}
            className="xl:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Positive &amp; Neutral Auto-Reply Templates
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Customize the Tamil and English replies sent automatically for 4–5★ positive and
                  3★ neutral reviews. Use placeholders below to insert your restaurant name and
                  WhatsApp link automatically.
                </p>
              </div>
            </div>

            {/* Placeholder & Link Settings */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Restaurant Name (<code className="font-mono text-[11px]">{'{{restaurantName}}'}</code>)
                </label>
                <input
                  type="text"
                  value={restaurantName}
                  readOnly
                  className="w-full px-3 py-2 text-xs bg-slate-50 text-slate-600 border border-slate-200 rounded-md"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Synced automatically from your active restaurant profile.
                </p>
              </div>

              <div>
                <label
                  htmlFor="rr-whatsapp-link"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  WhatsApp Link (<code className="font-mono text-[11px]">{'{{whatsappLink}}'}</code>)
                </label>
                <input
                  id="rr-whatsapp-link"
                  type="url"
                  value={templateWhatsappLink}
                  onChange={(e) => setTemplateWhatsappLink(e.target.value)}
                  placeholder="https://wa.me/917871797171"
                  required
                  className="w-full px-3 py-2 text-xs font-mono bg-white text-slate-900 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Must begin with <span className="font-mono">https://wa.me/</span> or{' '}
                  <span className="font-mono">https://api.whatsapp.com/</span>.
                </p>
              </div>
            </div>

            {/* Generation Mode */}
            <div className="pt-4 border-t border-slate-100 space-y-2">
              <div className="text-xs font-medium text-slate-700">Auto-Reply Behavior</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setUseTemplatesForAutoReply(true)}
                  className={`p-3 text-left rounded-md border transition-colors cursor-pointer ${
                    useTemplatesForAutoReply
                      ? 'border-slate-900 bg-slate-50'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900">
                    Use Exact Custom Templates
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    Fills placeholders verbatim for consistent, predictable replies every time.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setUseTemplatesForAutoReply(false)}
                  className={`p-3 text-left rounded-md border transition-colors cursor-pointer ${
                    !useTemplatesForAutoReply
                      ? 'border-slate-900 bg-slate-50'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900">
                    Use Templates as AI Fallback
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    Server-side Gemini writes tailored replies and falls back to your templates.
                  </p>
                </button>
              </div>
            </div>

            {/* Placeholder Helper Toolbar (Cursor-Aware Insertion) */}
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-900">Placeholder Helper</div>
                  <p className="text-[11px] text-slate-600">
                    Inserts tags at the current cursor position in{' '}
                    <span className="font-medium text-slate-900">
                      {TEMPLATE_FIELD_LABELS[activeTemplateField]}
                    </span>
                    .
                  </p>
                </div>
                <select
                  aria-label="Insert placeholder at cursor"
                  value=""
                  onChange={(e) => {
                    const token = e.target.value;
                    if (token) {
                      insertPlaceholderAtCursor(activeTemplateField, token);
                    }
                  }}
                  className="px-2.5 py-1.5 text-xs bg-white text-slate-800 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900/10 cursor-pointer"
                >
                  <option value="">Insert placeholder at cursor...</option>
                  {TEMPLATE_PLACEHOLDERS.map((p) => (
                    <option key={`helper-opt-${p.token}`} value={p.token}>
                      {p.label} — {p.token}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {TEMPLATE_PLACEHOLDERS.map((p) => (
                  <button
                    key={`helper-chip-${p.token}`}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => insertPlaceholderAtCursor(activeTemplateField, p.token)}
                    className="px-2.5 py-1 text-[11px] font-medium text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-md inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    title={`Insert ${p.token} at cursor in ${TEMPLATE_FIELD_LABELS[activeTemplateField]}`}
                  >
                    <Plus className="w-3 h-3 text-slate-500" />
                    <span>{p.label}</span>
                    <code className="font-mono text-[10px] text-slate-500">{p.token}</code>
                  </button>
                ))}
              </div>
            </div>

            {/* Positive (4-5 Star) Templates */}
            <div className="pt-4 border-t border-slate-100 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Positive Reviews (4–5 Stars)
                </h3>
                <p className="text-xs text-slate-500">
                  Short, polite thank-you asking for suggestions to improve (never promotional).
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="rr-pos-tamil"
                    className="text-xs font-medium text-slate-700"
                  >
                    Tamil (தமிழ்)
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {TEMPLATE_PLACEHOLDERS.map((p) => (
                      <button
                        key={`pos-ta-${p.token}`}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => insertPlaceholderAtCursor('posTamil', p.token)}
                        className="px-2 py-0.5 text-[11px] font-mono text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                        title={`Insert ${p.token} at cursor`}
                      >
                        + {p.token}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  ref={(node) => {
                    textareaRefs.current.posTamil = node;
                  }}
                  id="rr-pos-tamil"
                  rows={3}
                  maxLength={1500}
                  value={posTamil}
                  onChange={(e) => {
                    setPosTamil(e.target.value);
                    captureSelection('posTamil', e.target);
                  }}
                  onFocus={(e) => captureSelection('posTamil', e.target)}
                  onClick={(e) => captureSelection('posTamil', e.currentTarget)}
                  onKeyUp={(e) => captureSelection('posTamil', e.currentTarget)}
                  onSelect={(e) => captureSelection('posTamil', e.currentTarget)}
                  required
                  className={`w-full px-3 py-2 text-xs leading-relaxed bg-white border rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900/10 ${
                    activeTemplateField === 'posTamil' ? 'border-slate-900' : 'border-slate-300'
                  }`}
                />
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    {!hasWhatsappPlaceholder(posTamil)
                      ? 'Note: WhatsApp link will be appended automatically if omitted.'
                      : 'Includes {{whatsappLink}} placeholder.'}
                  </span>
                  <span className="font-mono tabular-nums">{posTamil.length}/1500</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="rr-pos-english"
                    className="text-xs font-medium text-slate-700"
                  >
                    English
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {TEMPLATE_PLACEHOLDERS.map((p) => (
                      <button
                        key={`pos-en-${p.token}`}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => insertPlaceholderAtCursor('posEnglish', p.token)}
                        className="px-2 py-0.5 text-[11px] font-mono text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                        title={`Insert ${p.token} at cursor`}
                      >
                        + {p.token}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  ref={(node) => {
                    textareaRefs.current.posEnglish = node;
                  }}
                  id="rr-pos-english"
                  rows={3}
                  maxLength={1500}
                  value={posEnglish}
                  onChange={(e) => {
                    setPosEnglish(e.target.value);
                    captureSelection('posEnglish', e.target);
                  }}
                  onFocus={(e) => captureSelection('posEnglish', e.target)}
                  onClick={(e) => captureSelection('posEnglish', e.currentTarget)}
                  onKeyUp={(e) => captureSelection('posEnglish', e.currentTarget)}
                  onSelect={(e) => captureSelection('posEnglish', e.currentTarget)}
                  required
                  className={`w-full px-3 py-2 text-xs leading-relaxed bg-white border rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900/10 ${
                    activeTemplateField === 'posEnglish' ? 'border-slate-900' : 'border-slate-300'
                  }`}
                />
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    {!hasWhatsappPlaceholder(posEnglish)
                      ? 'Note: WhatsApp link will be appended automatically if omitted.'
                      : 'Includes {{whatsappLink}} placeholder.'}
                  </span>
                  <span className="font-mono tabular-nums">{posEnglish.length}/1500</span>
                </div>
              </div>
            </div>

            {/* Neutral (3 Star) Templates */}
            <div className="pt-4 border-t border-slate-100 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Neutral Reviews (3 Stars)
                </h3>
                <p className="text-xs text-slate-500">
                  Thank the guest for their feedback and invite suggestions to improve.
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="rr-neu-tamil"
                    className="text-xs font-medium text-slate-700"
                  >
                    Tamil (தமிழ்)
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {TEMPLATE_PLACEHOLDERS.map((p) => (
                      <button
                        key={`neu-ta-${p.token}`}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => insertPlaceholderAtCursor('neuTamil', p.token)}
                        className="px-2 py-0.5 text-[11px] font-mono text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                        title={`Insert ${p.token} at cursor`}
                      >
                        + {p.token}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  ref={(node) => {
                    textareaRefs.current.neuTamil = node;
                  }}
                  id="rr-neu-tamil"
                  rows={3}
                  maxLength={1500}
                  value={neuTamil}
                  onChange={(e) => {
                    setNeuTamil(e.target.value);
                    captureSelection('neuTamil', e.target);
                  }}
                  onFocus={(e) => captureSelection('neuTamil', e.target)}
                  onClick={(e) => captureSelection('neuTamil', e.currentTarget)}
                  onKeyUp={(e) => captureSelection('neuTamil', e.currentTarget)}
                  onSelect={(e) => captureSelection('neuTamil', e.currentTarget)}
                  required
                  className={`w-full px-3 py-2 text-xs leading-relaxed bg-white border rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900/10 ${
                    activeTemplateField === 'neuTamil' ? 'border-slate-900' : 'border-slate-300'
                  }`}
                />
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    {!hasWhatsappPlaceholder(neuTamil)
                      ? 'Note: WhatsApp link will be appended automatically if omitted.'
                      : 'Includes {{whatsappLink}} placeholder.'}
                  </span>
                  <span className="font-mono tabular-nums">{neuTamil.length}/1500</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="rr-neu-english"
                    className="text-xs font-medium text-slate-700"
                  >
                    English
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {TEMPLATE_PLACEHOLDERS.map((p) => (
                      <button
                        key={`neu-en-${p.token}`}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => insertPlaceholderAtCursor('neuEnglish', p.token)}
                        className="px-2 py-0.5 text-[11px] font-mono text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                        title={`Insert ${p.token} at cursor`}
                      >
                        + {p.token}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  ref={(node) => {
                    textareaRefs.current.neuEnglish = node;
                  }}
                  id="rr-neu-english"
                  rows={3}
                  maxLength={1500}
                  value={neuEnglish}
                  onChange={(e) => {
                    setNeuEnglish(e.target.value);
                    captureSelection('neuEnglish', e.target);
                  }}
                  onFocus={(e) => captureSelection('neuEnglish', e.target)}
                  onClick={(e) => captureSelection('neuEnglish', e.currentTarget)}
                  onKeyUp={(e) => captureSelection('neuEnglish', e.currentTarget)}
                  onSelect={(e) => captureSelection('neuEnglish', e.currentTarget)}
                  required
                  className={`w-full px-3 py-2 text-xs leading-relaxed bg-white border rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900/10 ${
                    activeTemplateField === 'neuEnglish' ? 'border-slate-900' : 'border-slate-300'
                  }`}
                />
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    {!hasWhatsappPlaceholder(neuEnglish)
                      ? 'Note: WhatsApp link will be appended automatically if omitted.'
                      : 'Includes {{whatsappLink}} placeholder.'}
                  </span>
                  <span className="font-mono tabular-nums">{neuEnglish.length}/1500</span>
                </div>
              </div>
            </div>

            {/* Form Footer */}
            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleResetTemplates}
                disabled={resettingTemplates || savingTemplates}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {resettingTemplates ? 'Resetting...' : 'Reset to Defaults'}
              </button>

              <button
                type="submit"
                disabled={savingTemplates || resettingTemplates}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {savingTemplates ? 'Saving...' : 'Save Templates'}
              </button>
            </div>
          </form>

          {/* Live Rendered Preview Column */}
          <aside className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
            <div className="pb-4 border-b border-slate-100 space-y-2">
              <h2 className="text-sm font-semibold text-slate-900">Live Reply Preview</h2>
              <p className="text-xs text-slate-500">
                Preview how placeholders resolve before saving.
              </p>
              <div className="pt-1">
                <label
                  htmlFor="rr-preview-reviewer"
                  className="block text-[11px] font-medium text-slate-600 mb-1"
                >
                  Sample Reviewer Name
                </label>
                <input
                  id="rr-preview-reviewer"
                  type="text"
                  value={previewReviewerName}
                  onChange={(e) => setPreviewReviewerName(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-emerald-700">
                Positive Review (4–5 Stars)
              </div>
              <div className="space-y-2 text-xs text-slate-800 leading-relaxed bg-slate-50 border border-slate-200 rounded-md p-3.5">
                <p>
                  {renderPreviewTemplate(posTamil, {
                    restaurantName,
                    whatsappLink: templateWhatsappLink,
                    reviewerName: previewReviewerName,
                  })}
                </p>
                <p className="pt-2 border-t border-slate-200/80">
                  {renderPreviewTemplate(posEnglish, {
                    restaurantName,
                    whatsappLink: templateWhatsappLink,
                    reviewerName: previewReviewerName,
                  })}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-amber-700">
                Neutral Review (3 Stars)
              </div>
              <div className="space-y-2 text-xs text-slate-800 leading-relaxed bg-slate-50 border border-slate-200 rounded-md p-3.5">
                <p>
                  {renderPreviewTemplate(neuTamil, {
                    restaurantName,
                    whatsappLink: templateWhatsappLink,
                    reviewerName: previewReviewerName,
                  })}
                </p>
                <p className="pt-2 border-t border-slate-200/80">
                  {renderPreviewTemplate(neuEnglish, {
                    restaurantName,
                    whatsappLink: templateWhatsappLink,
                    reviewerName: previewReviewerName,
                  })}
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 text-[11px] text-slate-500 leading-relaxed">
              <span className="font-semibold text-slate-700">Safety rule:</span> 1–2 star negative
              reviews are never auto-replied. They always create an apology draft held under Pending
              Approval and trigger a WhatsApp alert to{' '}
              <span className="font-mono">{state?.ownerWhatsappNumber || '917871797171'}</span>.
            </div>
          </aside>
        </div>
      )}

      {activeTab === 'reviews' && (
        <>

      {/* Test Review Simulator Drawer */}
      {showSimulateForm && state?.mode === 'test' && (
        <form
          onSubmit={handleSimulateReview}
          className="bg-white border border-slate-200 rounded-lg p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Simulate Incoming Review (Test Mode)
              </h2>
              <p className="text-xs text-slate-500">
                Test 3–5★ auto-replies, 1–2★ negative draft + WhatsApp alert, or Facebook manual paste.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowSimulateForm(false)}
              className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Source</label>
              <select
                value={simSource}
                onChange={(e) => setSimSource(e.target.value as ReviewResponderSource)}
                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-md"
              >
                <option value="google_business">Google Business Profile</option>
                <option value="facebook">Meta (Facebook)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Star Rating</label>
              <select
                value={simRating}
                onChange={(e) => setSimRating(Number(e.target.value))}
                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-md"
              >
                <option value={5}>5 Stars (Positive — Auto-reply)</option>
                <option value={4}>4 Stars (Positive — Auto-reply)</option>
                <option value={3}>3 Stars (Neutral — Auto-reply)</option>
                <option value={2}>2 Stars (Negative — Draft + WhatsApp Alert)</option>
                <option value={1}>1 Star (Negative — Draft + WhatsApp Alert)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reviewer Name</label>
              <input
                type="text"
                value={simAuthor}
                onChange={(e) => setSimAuthor(e.target.value)}
                required
                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Review Comment</label>
            <textarea
              rows={2}
              value={simComment}
              onChange={(e) => setSimComment(e.target.value)}
              required
              className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-md"
            />
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowSimulateForm(false)}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={simSubmitting}
              className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              {simSubmitting ? 'Processing...' : 'Run Through Responder Rules'}
            </button>
          </div>
        </form>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Total Reviews
          </div>
          <div className="mt-1 font-mono tabular-nums text-2xl font-bold text-slate-900">
            {state ? state.summary.totalReviews : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {state
              ? `${state.summary.positiveCount} pos · ${state.summary.neutralCount} neu · ${state.summary.negativeCount} neg`
              : 'Loading...'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Posted Replies
          </div>
          <div className="mt-1 font-mono tabular-nums text-2xl font-bold text-emerald-700">
            {state ? state.summary.postedCount : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Single-reply lock active
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Pending Approval
          </div>
          <div className="mt-1 font-mono tabular-nums text-2xl font-bold text-rose-700">
            {state ? state.summary.pendingApprovalCount : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            1–2★ drafts held for owner
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Facebook Manual / Alerts
          </div>
          <div className="mt-1 font-mono tabular-nums text-2xl font-bold text-slate-900">
            {state ? state.summary.manualCopyCount : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {state
              ? `${state.summary.whatsappAlertsSentCount} WhatsApp alert(s) to ${state.ownerWhatsappNumber}`
              : 'Loading...'}
          </div>
        </div>
      </div>

      {/* Collapsible Rules, 15-Min Polling & Server Secrets Status */}
      <div className="bg-white border border-slate-200 rounded-lg">
        <button
          type="button"
          onClick={() => setShowScheduleDetails((v) => !v)}
          className="w-full px-4 py-3 flex items-center justify-between text-left cursor-pointer hover:bg-slate-50 rounded-lg"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700">
            <span className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-600" />
              15-Min Server Polling &amp; Credential Status
            </span>
            <span className="text-slate-400">·</span>
            <span className="font-mono tabular-nums text-slate-600">
              Last check: {formatDateTime(state?.lastPolledAt)}
            </span>
            <span className="text-slate-400">·</span>
            <span className="font-mono tabular-nums text-slate-600">
              Next check: {formatDateTime(state?.nextPollAt)}
            </span>
          </div>
          {showScheduleDetails ? (
            <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
          )}
        </button>

        {showScheduleDetails && state && (
          <div className="px-4 pb-4 pt-2 border-t border-slate-100 space-y-3 text-xs text-slate-600">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="font-semibold text-slate-900">Active Star-Rating Rules</div>
                <p>
                  <span className="font-medium text-emerald-700">4–5★ Positive &amp; 3★ Neutral:</span>{' '}
                  Short, polite Tamil &amp; English reply thanking the guest, asking for suggestions,
                  with <span className="font-mono">{state.whatsappSuggestionsLink}</span>. Auto-posts
                  on Google Business Profile; drafted for manual paste on Facebook.
                </p>
                <p>
                  <span className="font-medium text-rose-700">1–2★ Negative:</span> Never posted
                  automatically. Draft apology in Tamil &amp; English saved as Pending Approval +
                  WhatsApp alert sent to <span className="font-mono">{state.ownerWhatsappNumber}</span>.
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="font-semibold text-slate-900">
                  Server-Side Credentials (Never Exposed in Browser)
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                  <div>
                    Google Business Profile:{' '}
                    <span className="font-medium text-slate-900">
                      {state.credentialsStatus.googleBusinessConfigured
                        ? 'Configured'
                        : 'Placeholder (Test Mode)'}
                    </span>
                  </div>
                  <div>
                    Meta (Facebook):{' '}
                    <span className="font-medium text-slate-900">
                      {state.credentialsStatus.metaFacebookConfigured
                        ? 'Read Only (Manual Paste)'
                        : 'Placeholder (Manual Paste)'}
                    </span>
                  </div>
                  <div>
                    WhatsApp Alerts:{' '}
                    <span className="font-medium text-slate-900">
                      {state.credentialsStatus.whatsappAlertsConfigured
                        ? 'Configured'
                        : 'Placeholder (Preview Mode)'}
                    </span>
                  </div>
                  <div>
                    Isolated Collections:{' '}
                    <span className="font-medium text-slate-900">reviewResponder* only</span>
                  </div>
                </div>
              </div>
            </div>

            {state.syncLogs.length > 0 && (
              <div className="pt-2 border-t border-slate-100">
                <div className="font-semibold text-slate-900 mb-1.5">Recent Server Checks</div>
                <div className="space-y-1">
                  {state.syncLogs.slice(0, 4).map((log) => (
                    <div
                      key={log.id}
                      className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600"
                    >
                      <span className="font-mono tabular-nums text-slate-500">
                        {formatDateTime(log.checkedAt)} · {log.trigger}
                      </span>
                      <span>{log.note || `${log.newReviewsFound} new`}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', `All (${state?.summary.totalReviews ?? 0})`],
              ['pending_approval', `Pending Approval (${state?.summary.pendingApprovalCount ?? 0})`],
              ['posted', `Posted (${state?.summary.postedCount ?? 0})`],
              ['manual_copy_needed', `Manual Paste (${state?.summary.manualCopyCount ?? 0})`],
              ['rejected', `Rejected (${state?.summary.rejectedCount ?? 0})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                statusFilter === key
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {(
            [
              ['all', 'All Sources'],
              ['google_business', 'Google Business'],
              ['facebook', 'Meta Facebook'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSourceFilter(key)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                sourceFilter === key
                  ? 'bg-slate-100 text-slate-900 border-slate-400'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Review List */}
      {loading && !state ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
          Loading Review Responder...
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
          No reviews match this filter.
        </div>
      ) : (
        <div className="space-y-4">
          {filteredItems.map(({ review, reply }) => {
            const isEditing = reply ? editingReplyId === reply.id : false;
            const isBusy = reply ? busyReplyId === reply.id : false;
            const alertExpanded = Boolean(expandedAlertIds[review.id]);

            return (
              <article
                key={review.id}
                className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
              >
                {/* Review Header */}
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <h3 className="text-sm font-semibold text-slate-900">{review.authorName}</h3>
                      <div
                        className="inline-flex items-center gap-0.5 text-amber-500"
                        aria-label={`${review.rating} out of 5 stars`}
                      >
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Star
                            key={star}
                            className={`w-3.5 h-3.5 ${
                              star <= review.rating
                                ? 'fill-amber-400 text-amber-500'
                                : 'text-slate-200'
                            }`}
                          />
                        ))}
                        <span className="ml-1 font-mono tabular-nums text-xs font-semibold text-slate-700">
                          {review.rating}/5
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                      <span className="font-medium text-slate-700">{sourceLabel(review.source)}</span>
                      <span>·</span>
                      <span className={`font-semibold ${sentimentColorClass(review.sentiment)}`}>
                        {sentimentLabel(review.sentiment)}
                      </span>
                      <span>·</span>
                      <span className="font-mono tabular-nums">{formatDateTime(review.reviewDate)}</span>
                      {review.mode === 'test' && (
                        <>
                          <span>·</span>
                          <span>Sample / Test</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-xs font-semibold ${statusColorClass(review.replyStatus)}`}>
                      {statusLabel(review.replyStatus)}
                    </span>
                  </div>
                </div>

                {/* Original Review Comment */}
                <p className="text-sm text-slate-800 leading-relaxed">{review.comment}</p>

                {/* WhatsApp Owner Alert Box (for 1–2 star negative reviews) */}
                {review.sentiment === 'negative' && review.whatsappAlertPreview && (
                  <div className="bg-amber-50/70 border border-amber-200 rounded-md p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-medium text-amber-950 inline-flex items-center gap-1.5">
                        <MessageCircle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                        <span>
                          WhatsApp Alert to {state?.ownerWhatsappNumber || '917871797171'} ·{' '}
                          {review.whatsappAlertStatus === 'sent_live'
                            ? 'Sent Live'
                            : 'Simulated in Test Mode'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedAlertIds((prev) => ({
                            ...prev,
                            [review.id]: !prev[review.id],
                          }))
                        }
                        className="text-xs font-medium text-amber-900 hover:underline cursor-pointer"
                      >
                        {alertExpanded ? 'Hide Alert' : 'View Alert'}
                      </button>
                    </div>
                    {alertExpanded && (
                      <pre className="text-[11px] leading-relaxed text-amber-950 whitespace-pre-wrap font-sans bg-white/80 border border-amber-200/80 rounded p-2.5">
                        {review.whatsappAlertPreview}
                      </pre>
                    )}
                  </div>
                )}

                {/* Bilingual Reply / Draft Area */}
                {reply && (
                  <div className="bg-slate-50 border border-slate-200 rounded-md p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-800">
                        {reply.status === 'posted'
                          ? 'Published Bilingual Reply (Tamil & English)'
                          : reply.status === 'pending_approval'
                            ? 'Draft Apology — Not Posted (Awaiting Your Approval)'
                            : reply.status === 'manual_copy_needed'
                              ? 'Facebook Reply Draft — Copy & Paste Manually'
                              : 'Rejected Draft (Not Posted)'}
                      </div>
                      {reply.status === 'posted' && (
                        <span className="text-[11px] text-emerald-700 font-medium inline-flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {reply.autoReplied
                            ? 'Auto-replied · Locked'
                            : reply.deliveryChannel === 'facebook_manual_paste'
                              ? 'Pasted on Facebook · Locked'
                              : 'Approved & Posted · Locked'}
                        </span>
                      )}
                    </div>

                    {reply.status === 'manual_copy_needed' && (
                      <p className="text-xs text-indigo-800">
                        Meta&apos;s Facebook API does not allow posting replies directly to Page
                        reviews. Copy this reply and paste it on Facebook, then click Mark as
                        Pasted so it is never replied to twice.
                      </p>
                    )}

                    {isEditing ? (
                      <div className="space-y-3">
                        <div>
                          <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-600 mb-1">
                            Tamil (தமிழ்)
                          </label>
                          <textarea
                            rows={2}
                            value={editTamil}
                            onChange={(e) => setEditTamil(e.target.value)}
                            className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-600 mb-1">
                            English
                          </label>
                          <textarea
                            rows={2}
                            value={editEnglish}
                            onChange={(e) => setEditEnglish(e.target.value)}
                            className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
                          />
                        </div>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={cancelEdit}
                            disabled={isBusy}
                            className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(reply.id)}
                            disabled={isBusy || !editTamil.trim() || !editEnglish.trim()}
                            className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                          >
                            {isBusy ? 'Saving...' : 'Save Draft'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2.5 text-xs text-slate-800 leading-relaxed">
                        <div>
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-0.5">
                            Tamil (தமிழ்)
                          </div>
                          <p>{reply.replyTextTamil}</p>
                        </div>
                        <div className="pt-2 border-t border-slate-200/80">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-0.5">
                            English
                          </div>
                          <p>{reply.replyTextEnglish}</p>
                        </div>
                      </div>
                    )}

                    {/* Action Controls */}
                    {!isEditing && (
                      <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {reply.postedAt
                            ? `Posted ${formatDateTime(reply.postedAt)}`
                            : reply.rejectedAt
                              ? `Rejected ${formatDateTime(reply.rejectedAt)}`
                              : `Draft created ${formatDateTime(reply.createdAt)}`}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {reply.status === 'pending_approval' && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleApprove(reply.id, reply.source)}
                                className="px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded-md hover:bg-emerald-800 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                {reply.source === 'facebook'
                                  ? 'Approve for Manual Paste'
                                  : 'Approve & Post'}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => startEdit(reply)}
                                className="px-3 py-1.5 text-xs font-medium bg-white text-slate-800 border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleReject(reply.id)}
                                className="px-3 py-1.5 text-xs font-medium bg-white text-rose-700 border border-rose-200 rounded-md hover:bg-rose-50 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                Reject
                              </button>
                            </>
                          )}

                          {reply.status === 'manual_copy_needed' && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleCopyManualReply(reply)}
                                className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                {copiedReplyId === reply.id ? (
                                  <>
                                    <Check className="w-3.5 h-3.5" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    Copy Reply
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => startEdit(reply)}
                                className="px-3 py-1.5 text-xs font-medium bg-white text-slate-800 border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleMarkPasted(reply.id)}
                                className="px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded-md hover:bg-emerald-800 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Mark as Pasted
                              </button>
                            </>
                          )}

                          {reply.status === 'rejected' && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => startEdit(reply)}
                                className="px-3 py-1.5 text-xs font-medium bg-white text-slate-800 border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleApprove(reply.id, reply.source)}
                                className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Approve &amp; Post
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
        </>
      )}
    </div>
  );
}
