import React, { useEffect, useMemo, useState } from 'react';
import {
  apiRequest,
  type MetaContentCategory,
  type RtcfChannelGroup,
  type RtcfHistoryRecord,
  type RtcfModelAvailabilityReport,
  type RtcfWorkspaceResponse,
} from '../../lib/api';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';

const STATUS_STYLES: Record<
  RtcfHistoryRecord['status'],
  { label: string; dotClass: string; textClass: string }
> = {
  awaiting_approval: {
    label: 'Awaiting Owner Approval',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-800',
  },
  approved: {
    label: 'Approved (Ready to Publish)',
    dotClass: 'bg-blue-600',
    textClass: 'text-blue-800',
  },
  published: {
    label: 'Published Live',
    dotClass: 'bg-emerald-600',
    textClass: 'text-emerald-800',
  },
  rejected: {
    label: 'Rejected (Preserved)',
    dotClass: 'bg-rose-500',
    textClass: 'text-rose-800',
  },
  regenerated: {
    label: 'Superseded (Preserved)',
    dotClass: 'bg-slate-400',
    textClass: 'text-slate-600',
  },
};

const SIMILARITY_DIMENSION_LABELS: Array<{
  key: keyof RtcfHistoryRecord['similarityAudit']['breakdown'];
  label: string;
}> = [
  { key: 'caption', label: 'Caption' },
  { key: 'headline', label: 'Headline' },
  { key: 'openingHook', label: 'Opening Hook' },
  { key: 'keywords', label: 'Keywords' },
  { key: 'menuCombination', label: 'Menu Combo' },
  { key: 'imageConcept', label: 'Image Concept' },
  { key: 'campaignTheme', label: 'Campaign Theme' },
  { key: 'ctaWording', label: 'CTA Wording' },
];

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Immediate on explicit approval';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(dt);
}

function formatUsd(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `$${val.toFixed(4)}`;
}

export function RtcfEngineSection({
  restaurantId,
  restaurantName,
  userRole,
  onRefreshParent,
  onNavigate,
}: {
  restaurantId: number;
  restaurantName: string;
  userRole: 'owner' | 'manager' | 'operator';
  onRefreshParent: () => Promise<void>;
  onNavigate?: (moduleId: string) => void;
}) {
  const canApproveOrConfigure = userRole === 'owner' || userRole === 'manager';

  const [workspace, setWorkspace] = useState<RtcfWorkspaceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Active Channel Group ('google' | 'meta')
  const [channelGroup, setChannelGroup] = useState<RtcfChannelGroup>('google');

  // OpenRouter Model Availability Check State
  const [availability, setAvailability] = useState<RtcfModelAvailabilityReport | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  // Settings form state
  const [textModel, setTextModel] = useState('openai/gpt-6.2-sol');
  const [imageModel, setImageModel] = useState('openai/gpt-image-2.6-flare');
  const [premiumImageModel, setPremiumImageModel] = useState('openai/gpt-image-2.6-sunburst');
  const [defaultAspectRatio, setDefaultAspectRatio] = useState('4:5');
  const [imageQuality, setImageQuality] = useState('high');
  const [imageOutputFormat, setImageOutputFormat] = useState('png');
  const [menuRotationDays, setMenuRotationDays] = useState(14);
  const [contentHistoryDays, setContentHistoryDays] = useState(30);
  const [similarityThresholdPct, setSimilarityThresholdPct] = useState(70);
  const [requireLiveCheck, setRequireLiveCheck] = useState(false);
  const [useSunburstDefault, setUseSunburstDefault] = useState(false);

  // Generation Form State
  const [metaPlatform, setMetaPlatform] = useState<'Instagram' | 'Facebook'>('Instagram');
  const [metaCategory, setMetaCategory] = useState<MetaContentCategory>('daily_campaign');
  const [selectedMenuIds, setSelectedMenuIds] = useState<number[]>([]);
  const [offerDetails, setOfferDetails] = useState('');
  const [scheduledAtInput, setScheduledAtInput] = useState('');
  const [customFocusNote, setCustomFocusNote] = useState('');
  const [genAspectRatio, setGenAspectRatio] = useState('4:5');
  const [genUseSunburst, setGenUseSunburst] = useState(false);

  // Selected Draft Inspector State
  const [selectedRecordId, setSelectedRecordId] = useState<number | null>(null);
  const [imgBroken, setImgBroken] = useState(false);
  const [showRtcfAudit, setShowRtcfAudit] = useState(false);
  const [showWorkflowDetails, setShowWorkflowDetails] = useState(false);

  // Reject / Regen Image / Edit Inline Controls
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [showImageRegenPanel, setShowImageRegenPanel] = useState(false);
  const [regenUseCurrentAsRef, setRegenUseCurrentAsRef] = useState(true);
  const [regenUseSunburst, setRegenUseSunburst] = useState(false);
  const [regenCustomImagePrompt, setRegenCustomImagePrompt] = useState('');

  const [editing, setEditing] = useState(false);
  const [editHeadline, setEditHeadline] = useState('');
  const [editOpeningHook, setEditOpeningHook] = useState('');
  const [editTamilCaption, setEditTamilCaption] = useState('');
  const [editEnglishCaption, setEditEnglishCaption] = useState('');
  const [editCta, setEditCta] = useState('');
  const [editHashtags, setEditHashtags] = useState('');
  const [editKeywords, setEditKeywords] = useState('');
  const [editScheduledAt, setEditScheduledAt] = useState('');

  const syncSettingsForm = (data: RtcfWorkspaceResponse) => {
    const s = data.settings;
    setTextModel(s.textModel);
    setImageModel(s.imageModel);
    setPremiumImageModel(s.premiumImageModel);
    setDefaultAspectRatio(s.defaultSocialAspectRatio);
    setGenAspectRatio(s.defaultSocialAspectRatio);
    setImageQuality(s.imageQuality);
    setImageOutputFormat(s.imageOutputFormat);
    setMenuRotationDays(s.menuRotationDays);
    setContentHistoryDays(s.contentHistoryDays);
    setSimilarityThresholdPct(s.similarityThresholdPct);
    setRequireLiveCheck(Boolean(s.requireLiveModelAvailabilityCheck));
    setUseSunburstDefault(Boolean(s.usePremiumSunburstByDefault));
    setGenUseSunburst(Boolean(s.usePremiumSunburstByDefault));
  };

  const loadWorkspace = async (preserveSelectedId?: number | null) => {
    setLoading(true);
    try {
      const data = await apiRequest<RtcfWorkspaceResponse>(
        `/api/v1/restaurants/${restaurantId}/rtcf/workspace`
      );
      setWorkspace(data);
      syncSettingsForm(data);

      const list = channelGroup === 'google' ? data.googleHistory : data.metaHistory;
      setSelectedRecordId((prev) => {
        const target = preserveSelectedId ?? prev;
        if (target && list.some((r) => r.id === target)) return target;
        return list[0]?.id ?? null;
      });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Unable to load LocalBoost RTCF workspace.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setFeedback(null);
    setSelectedRecordId(null);
    loadWorkspace();
  }, [restaurantId]);

  const activeHistory = useMemo(() => {
    if (!workspace) return [];
    return channelGroup === 'google' ? workspace.googleHistory : workspace.metaHistory;
  }, [workspace, channelGroup]);

  useEffect(() => {
    setSelectedRecordId((prev) => {
      if (prev && activeHistory.some((r) => r.id === prev)) return prev;
      return activeHistory[0]?.id ?? null;
    });
    setEditing(false);
    setShowRejectBox(false);
    setShowImageRegenPanel(false);
  }, [channelGroup, activeHistory]);

  const activeRecord: RtcfHistoryRecord | null = useMemo(() => {
    if (activeHistory.length === 0) return null;
    return activeHistory.find((r) => r.id === selectedRecordId) || activeHistory[0];
  }, [activeHistory, selectedRecordId]);

  useEffect(() => {
    setImgBroken(false);
    setEditing(false);
    setShowRejectBox(false);
    setShowImageRegenPanel(false);
    if (activeRecord) {
      setRegenUseSunburst(activeRecord.usedPremiumSunburst);
      setRegenCustomImagePrompt(activeRecord.imagePrompt || '');
    }
  }, [activeRecord?.id, activeRecord?.imageUrl]);

  const startEditingDraft = (rec: RtcfHistoryRecord) => {
    setEditHeadline(rec.headline);
    setEditOpeningHook(rec.openingHook);
    setEditTamilCaption(rec.tamilCaption);
    setEditEnglishCaption(rec.englishCaption);
    setEditCta(rec.cta);
    setEditHashtags((rec.hashtags || []).join(' '));
    setEditKeywords((rec.keywords || []).join(', '));
    setEditScheduledAt(rec.scheduledAt ? rec.scheduledAt.slice(0, 16) : '');
    setEditing(true);
    setShowRejectBox(false);
    setShowImageRegenPanel(false);
  };

  const toggleMenuSelection = (menuId: number) => {
    setSelectedMenuIds((prev) => {
      if (prev.includes(menuId)) return prev.filter((id) => id !== menuId);
      if (prev.length >= 2) return [prev[1], menuId];
      return [...prev, menuId];
    });
  };

  const handleVerifyModels = async () => {
    setBusy('verify');
    setFeedback(null);
    try {
      const res = await apiRequest<{ availability: RtcfModelAvailabilityReport }>(
        `/api/v1/restaurants/${restaurantId}/rtcf/models/verify`,
        {
          method: 'POST',
          body: JSON.stringify({
            forceRefresh: true,
            textModel: textModel.trim(),
            imageModel: imageModel.trim(),
            premiumImageModel: premiumImageModel.trim(),
          }),
        }
      );
      setAvailability(res.availability);
      setFeedback({
        type: res.availability.allRequestedAvailable ? 'ok' : 'err',
        text: res.availability.allRequestedAvailable
          ? `OpenRouter verified all 3 RTCF models (${res.availability.catalogueSource}, ${res.availability.totalCatalogModels} models indexed).`
          : 'One or more RTCF models were not found in the live OpenRouter catalogue. Strict non-substitution prevents silent replacement with Gemini, FLUX, or Nano Banana.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'OpenRouter model availability verification failed.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canApproveOrConfigure) return;
    setBusy('settings');
    setFeedback(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/rtcf/settings`, {
        method: 'PUT',
        body: JSON.stringify({
          textModel: textModel.trim(),
          imageModel: imageModel.trim(),
          premiumImageModel: premiumImageModel.trim(),
          defaultSocialAspectRatio: defaultAspectRatio,
          imageQuality,
          imageOutputFormat,
          menuRotationDays: Number(menuRotationDays),
          contentHistoryDays: Number(contentHistoryDays),
          similarityThresholdPct: Number(similarityThresholdPct),
          requireLiveModelAvailabilityCheck: requireLiveCheck,
          usePremiumSunburstByDefault: useSunburstDefault,
        }),
      });
      await loadWorkspace();
      setFeedback({
        type: 'ok',
        text: 'Saved RTCF OpenRouter model & anti-repetition configuration.',
      });
      setShowSettings(false);
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Failed to save RTCF configuration.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleGenerate = async () => {
    setBusy('generate');
    setFeedback(null);
    try {
      const scheduledIso = scheduledAtInput ? new Date(scheduledAtInput).toISOString() : null;
      if (channelGroup === 'google') {
        const res = await apiRequest<{ record: RtcfHistoryRecord }>(
          `/api/v1/restaurants/${restaurantId}/rtcf/gbp-seo/generate`,
          {
            method: 'POST',
            body: JSON.stringify({
              preferredMenuItemIds: selectedMenuIds.length > 0 ? selectedMenuIds : undefined,
              offerDetails: offerDetails.trim(),
              aspectRatio: genAspectRatio,
              usePremiumSunburst: genUseSunburst,
              customFocusNote: customFocusNote.trim() || undefined,
              scheduledAt: scheduledIso,
            }),
          }
        );
        await Promise.all([loadWorkspace(res.record.id), onRefreshParent()]);
        setFeedback({
          type: 'ok',
          text: `Generated Google Business Profile SEO draft #${res.record.id} (Campaign #${res.record.campaignId ?? '—'}, max similarity ${res.record.similarityAudit.maxSimilarityPct}% < ${res.record.similarityAudit.thresholdPct}%). Explicit owner approval required before publishing.`,
        });
      } else {
        const res = await apiRequest<{ record: RtcfHistoryRecord }>(
          `/api/v1/restaurants/${restaurantId}/rtcf/meta/generate`,
          {
            method: 'POST',
            body: JSON.stringify({
              platform: metaPlatform,
              contentCategory: metaCategory,
              preferredMenuItemIds: selectedMenuIds.length > 0 ? selectedMenuIds : undefined,
              offerDetails: offerDetails.trim(),
              aspectRatio: genAspectRatio,
              usePremiumSunburst: genUseSunburst,
              customFocusNote: customFocusNote.trim() || undefined,
              scheduledAt: scheduledIso,
            }),
          }
        );
        await Promise.all([loadWorkspace(res.record.id), onRefreshParent()]);
        setFeedback({
          type: 'ok',
          text: `Generated ${metaPlatform} draft #${res.record.id} via Shared Brief #${res.record.briefId ?? '—'} (Campaign #${res.record.campaignId ?? '—'}, max similarity ${res.record.similarityAudit.maxSimilarityPct}%). Explicit owner approval required.`,
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'RTCF content generation failed.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleRegenerateCaption = async () => {
    if (!activeRecord || !canApproveOrConfigure) return;
    setBusy('regen_caption');
    setFeedback(null);
    try {
      const res = await apiRequest<{
        record: RtcfHistoryRecord;
        reusedExistingImage: boolean;
      }>(`/api/v1/restaurants/${restaurantId}/rtcf/drafts/${activeRecord.id}/regenerate-caption`, {
        method: 'POST',
        body: JSON.stringify({
          channelGroup: activeRecord.channelGroup,
          customFocusNote: customFocusNote.trim() || undefined,
        }),
      });
      await Promise.all([loadWorkspace(res.record.id), onRefreshParent()]);
      setFeedback({
        type: 'ok',
        text: res.reusedExistingImage
          ? `Regenerated caption as draft #${res.record.id}. Reused already-succeeded Asset #${res.record.assetId} without triggering duplicate image API billing. Previous draft #${activeRecord.id} preserved in history.`
          : `Regenerated caption as draft #${res.record.id}. Previous draft #${activeRecord.id} preserved in history.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Caption regeneration failed.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleRegenerateImage = async () => {
    if (!activeRecord || !canApproveOrConfigure) return;
    setBusy('regen_image');
    setFeedback(null);
    try {
      const res = await apiRequest<{
        record: RtcfHistoryRecord;
        assetId: number;
      }>(`/api/v1/restaurants/${restaurantId}/rtcf/drafts/${activeRecord.id}/regenerate-image`, {
        method: 'POST',
        body: JSON.stringify({
          channelGroup: activeRecord.channelGroup,
          useCurrentImageAsReference: regenUseCurrentAsRef,
          usePremiumSunburst: regenUseSunburst,
          customImagePrompt: regenCustomImagePrompt.trim() || undefined,
          aspectRatio: activeRecord.aspectRatio,
        }),
      });
      setShowImageRegenPanel(false);
      await Promise.all([loadWorkspace(res.record.id), onRefreshParent()]);
      setFeedback({
        type: 'ok',
        text: `${regenUseCurrentAsRef ? 'Reference-edited' : 'Regenerated'} image as Asset #${res.assetId} (${res.record.imageModelUsed}) on Campaign #${res.record.campaignId ?? '—'}. Draft incremented to v${res.record.version} and requires fresh owner approval.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Image regeneration failed.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRecord || !canApproveOrConfigure) return;
    setBusy('edit');
    setFeedback(null);
    try {
      const hashtagsList = editHashtags
        .split(/[\s,]+/)
        .map((h) => h.trim())
        .filter(Boolean);
      const keywordsList = editKeywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);
      const res = await apiRequest<{ record: RtcfHistoryRecord }>(
        `/api/v1/restaurants/${restaurantId}/rtcf/drafts/${activeRecord.id}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            channelGroup: activeRecord.channelGroup,
            headline: editHeadline,
            openingHook: editOpeningHook,
            tamilCaption: editTamilCaption,
            englishCaption: editEnglishCaption,
            cta: editCta,
            hashtags: hashtagsList,
            keywords: keywordsList,
            scheduledAt: editScheduledAt ? new Date(editScheduledAt).toISOString() : null,
          }),
        }
      );
      setEditing(false);
      await Promise.all([loadWorkspace(res.record.id), onRefreshParent()]);
      setFeedback({
        type: 'ok',
        text: `Saved edits as v${res.record.version}. Prior approval was cleared — explicit owner re-approval is required before publishing.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Failed to save draft edits.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleDecision = async (action: 'approve' | 'reject') => {
    if (!activeRecord || !canApproveOrConfigure) return;
    setBusy(action);
    setFeedback(null);
    try {
      const res = await apiRequest<{ record: RtcfHistoryRecord }>(
        `/api/v1/restaurants/${restaurantId}/rtcf/drafts/${activeRecord.id}/decision`,
        {
          method: 'POST',
          body: JSON.stringify({
            channelGroup: activeRecord.channelGroup,
            action,
            rejectionReason: action === 'reject' ? rejectionReason.trim() : undefined,
          }),
        }
      );
      setShowRejectBox(false);
      setRejectionReason('');
      await Promise.all([loadWorkspace(res.record.id), onRefreshParent()]);
      setFeedback({
        type: 'ok',
        text:
          action === 'approve'
            ? `Explicitly approved Draft #${res.record.id} (v${res.record.version}) for ${res.record.channel}. This approval applies ONLY to this draft version.`
            : `Rejected Draft #${res.record.id} and preserved it in ${res.record.channelGroup === 'google' ? 'Google' : 'Meta'} 30-day anti-repetition history.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || `Failed to ${action} draft.`,
      });
    } finally {
      setBusy(null);
    }
  };

  const handlePublish = async () => {
    if (!activeRecord || !canApproveOrConfigure) return;
    if (
      activeRecord.status !== 'approved' ||
      activeRecord.approvedVersion !== activeRecord.version ||
      !activeRecord.contentItemId
    ) {
      setFeedback({
        type: 'err',
        text: 'Publishing is locked until the current version of this draft is explicitly approved by the owner.',
      });
      return;
    }

    setBusy('publish');
    setFeedback(null);
    try {
      const pubRes = await apiRequest<{
        status?: string;
        publishedPostUrl?: string;
        message?: string;
      }>(`/api/v1/publishing/${activeRecord.contentItemId}/publish`, {
        method: 'POST',
        body: JSON.stringify({}),
      });

      const publishedUrl = pubRes.publishedPostUrl || null;
      await apiRequest(
        `/api/v1/restaurants/${restaurantId}/rtcf/drafts/${activeRecord.id}/decision`,
        {
          method: 'POST',
          body: JSON.stringify({
            channelGroup: activeRecord.channelGroup,
            action: 'mark_published',
            publishedPostUrl: publishedUrl,
          }),
        }
      );

      await Promise.all([loadWorkspace(activeRecord.id), onRefreshParent()]);
      setFeedback({
        type: 'ok',
        text: publishedUrl
          ? `Published live to ${activeRecord.channel}: ${publishedUrl}`
          : `Published live to ${activeRecord.channel}.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text:
          err?.message ||
          `Live publish to ${activeRecord.channel} did not complete. Verify account OAuth connection and publishing permissions in Connections.`,
      });
    } finally {
      setBusy(null);
    }
  };

  if (loading && !workspace) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-xs text-slate-500">
        Loading LocalBoost RTCF – Unified Google SEO + Meta Content Engine...
      </div>
    );
  }

  if (!workspace) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-6 text-xs text-rose-700">
        {feedback?.text || 'Unable to load RTCF Engine workspace.'}
      </div>
    );
  }

  const lockedMenuIds =
    channelGroup === 'google'
      ? workspace.menuRotation.googleLockedMenuItemIds
      : workspace.menuRotation.metaLockedMenuItemIds;
  const freshCount =
    channelGroup === 'google'
      ? workspace.menuRotation.freshGoogleMenuCount
      : workspace.menuRotation.freshMetaMenuCount;

  const canPublishActive =
    Boolean(activeRecord) &&
    canApproveOrConfigure &&
    activeRecord?.status === 'approved' &&
    activeRecord?.approvedVersion === activeRecord?.version &&
    Boolean(activeRecord?.contentItemId);

  const dailyUsage = workspace.usageSummary?.daily;
  const monthlyUsage = workspace.usageSummary?.monthly;
  const recentUsageEvents = workspace.usageSummary?.recentEvents || [];

  return (
    <div className="space-y-6">
      {/* Header & OpenRouter Model Governance Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg font-semibold text-slate-900">
                LocalBoost RTCF — Unified Google SEO + Meta Content Engine
              </h2>
              <span className="text-[11px] font-mono text-slate-500">
                ROLE · TASK · CONTEXT · FORMAT
              </span>
            </div>
            <p className="text-xs text-slate-600">
              Central OpenRouter engine for <span className="font-medium text-slate-800">{restaurantName}</span> · Text{' '}
              <span className="font-mono text-slate-800">{workspace.settings.textModel}</span> · Image{' '}
              <span className="font-mono text-slate-800">{workspace.settings.imageModel}</span> · Premium{' '}
              <span className="font-mono text-slate-800">{workspace.settings.premiumImageModel}</span> ·{' '}
              <span className="font-mono tabular-nums">
                {workspace.settings.defaultSocialAspectRatio} {workspace.settings.imageOutputFormat.toUpperCase()} ({workspace.settings.imageQuality})
              </span>
            </p>
            <p className="text-[11px] text-slate-500">
              Strict non-substitution active: failed OpenRouter models are never silently replaced with Gemini, FLUX, or Nano Banana. Every external post requires explicit owner approval.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleVerifyModels}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer disabled:opacity-60"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
              <span>{busy === 'verify' ? 'Verifying...' : 'Verify OpenRouter Models'}</span>
            </button>
            {canApproveOrConfigure && (
              <button
                type="button"
                onClick={() => setShowSettings((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>{showSettings ? 'Close Settings' : 'Model & Policy Settings'}</span>
              </button>
            )}
            <button
              type="button"
              disabled={loading || busy !== null}
              onClick={() => loadWorkspace()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Live Model Verification Report */}
        {availability && (
          <div className="pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-3 gap-3">
            {availability.models.map((m) => (
              <div
                key={`${m.role}-${m.modelId}`}
                className="px-3 py-2.5 rounded-md border border-slate-200 bg-slate-50/70 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    {m.role.replace('_', ' ')}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                      m.available ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        m.available ? 'bg-emerald-600' : 'bg-rose-600'
                      }`}
                    />
                    {m.available ? 'Available' : 'Unavailable'}
                  </span>
                </div>
                <p className="font-mono text-xs text-slate-900 truncate">{m.modelId}</p>
                <p className="text-[11px] text-slate-600 leading-snug">{m.message}</p>
              </div>
            ))}
          </div>
        )}

        {/* Collapsible RTCF Configuration Form */}
        {showSettings && canApproveOrConfigure && (
          <form onSubmit={handleSaveSettings} className="pt-4 border-t border-slate-200 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  OpenRouter Caption Model
                </label>
                <input
                  type="text"
                  value={textModel}
                  onChange={(e) => setTextModel(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  OpenRouter Default Image Model
                </label>
                <input
                  type="text"
                  value={imageModel}
                  onChange={(e) => setImageModel(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  OpenRouter Premium Creative Model
                </label>
                <input
                  type="text"
                  value={premiumImageModel}
                  onChange={(e) => setPremiumImageModel(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Default Ratio
                </label>
                <select
                  value={defaultAspectRatio}
                  onChange={(e) => setDefaultAspectRatio(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                >
                  <option value="4:5">4:5 (Social Portrait)</option>
                  <option value="1:1">1:1 (Square)</option>
                  <option value="16:9">16:9 (Landscape)</option>
                  <option value="9:16">9:16 (Reels/Stories)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Image Quality
                </label>
                <select
                  value={imageQuality}
                  onChange={(e) => setImageQuality(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="high">high</option>
                  <option value="medium">medium</option>
                  <option value="low">low</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Output Format
                </label>
                <select
                  value={imageOutputFormat}
                  onChange={(e) => setImageOutputFormat(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                >
                  <option value="png">PNG</option>
                  <option value="webp">WEBP</option>
                  <option value="jpeg">JPEG</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Menu Repeat (Days)
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={menuRotationDays}
                  onChange={(e) => setMenuRotationDays(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  History Window (Days)
                </label>
                <input
                  type="number"
                  min={7}
                  max={90}
                  value={contentHistoryDays}
                  onChange={(e) => setContentHistoryDays(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Similarity Cap (%)
                </label>
                <input
                  type="number"
                  min={30}
                  max={95}
                  value={similarityThresholdPct}
                  onChange={(e) => setSimilarityThresholdPct(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-5 text-xs text-slate-700">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useSunburstDefault}
                    onChange={(e) => setUseSunburstDefault(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Use GPT Image 2.6 Sunburst by default</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requireLiveCheck}
                    onChange={(e) => setRequireLiveCheck(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Require live OpenRouter catalogue check before every generation</span>
                </label>
              </div>
              <button
                type="submit"
                disabled={busy === 'settings'}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{busy === 'settings' ? 'Saving...' : 'Save RTCF Settings'}</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-3.5 rounded-md border text-xs flex items-start justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span className="leading-relaxed">{feedback.text}</span>
          {feedback.type === 'err' && onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('connections')}
              className="text-[11px] font-medium underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Check Connections →
            </button>
          )}
        </div>
      )}

      {/* Channel Switcher + KPI Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-2 flex gap-2">
          <button
            type="button"
            onClick={() => setChannelGroup('google')}
            className={`flex-1 px-3.5 py-2.5 rounded-md text-left transition-colors cursor-pointer ${
              channelGroup === 'google'
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            <p className="text-xs font-semibold">Google Business Profile SEO</p>
            <p
              className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                channelGroup === 'google' ? 'text-slate-300' : 'text-slate-500'
              }`}
            >
              {workspace.metrics.googleTotal} total · {workspace.metrics.googleAwaitingApproval} pending ·{' '}
              {workspace.metrics.googlePublished} live
            </p>
          </button>
          <button
            type="button"
            onClick={() => setChannelGroup('meta')}
            className={`flex-1 px-3.5 py-2.5 rounded-md text-left transition-colors cursor-pointer ${
              channelGroup === 'meta'
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            <p className="text-xs font-semibold">Meta Content Engine (IG &amp; FB)</p>
            <p
              className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                channelGroup === 'meta' ? 'text-slate-300' : 'text-slate-500'
              }`}
            >
              {workspace.metrics.metaTotal} total · {workspace.metrics.metaAwaitingApproval} pending ·{' '}
              {workspace.metrics.metaPublished} live
            </p>
          </button>
        </div>

        <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5">
            <p className="text-[11px] text-slate-500">Fresh Menu Pool ({workspace.menuRotation.rotationDays}d)</p>
            <p className="font-mono tabular-nums text-base font-semibold text-slate-900 mt-0.5">
              {freshCount} / {workspace.menuRotation.availableMenuCount}
            </p>
            <p className="text-[11px] text-slate-500">{lockedMenuIds.length} in cooldown</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5">
            <p className="text-[11px] text-slate-500">Anti-Repetition Gate</p>
            <p className="font-mono tabular-nums text-base font-semibold text-slate-900 mt-0.5">
              &lt; {workspace.settings.similarityThresholdPct}%
            </p>
            <p className="text-[11px] text-slate-500">{workspace.settings.contentHistoryDays}-day history</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5">
            <p className="text-[11px] text-slate-500">Today Usage</p>
            <p className="font-mono tabular-nums text-base font-semibold text-slate-900 mt-0.5">
              {dailyUsage?.textCalls ?? 0} txt · {dailyUsage?.imageGenerations ?? 0} img
            </p>
            <p className="text-[11px] font-mono tabular-nums text-slate-500">
              {formatUsd(dailyUsage?.estimatedCostUsd)}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5">
            <p className="text-[11px] text-slate-500">Monthly Usage</p>
            <p className="font-mono tabular-nums text-base font-semibold text-slate-900 mt-0.5">
              {(monthlyUsage?.totalTokens ?? 0).toLocaleString()} tok
            </p>
            <p className="text-[11px] font-mono tabular-nums text-slate-500">
              {monthlyUsage?.imageGenerations ?? 0} img · {formatUsd(monthlyUsage?.estimatedCostUsd)}
            </p>
          </div>
        </div>
      </div>

      {/* Generator Panel */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              {channelGroup === 'google'
                ? 'Generate Daily Google Business Profile SEO Draft (9-Step Workflow)'
                : 'Generate Meta Campaign Draft (Shared Brief + Independent Caption & Image Prompt Agents)'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {channelGroup === 'google'
                ? 'Auto-rotates verified available menu items outside the 14-day Google history window, writes Tamil-first + English copy, and creates a matching 4:5 PNG food image.'
                : 'Builds a Shared Campaign Brief, runs independent OpenRouter GPT calls for caption and image art direction, and generates authentic Paanagam imagery.'}
            </p>
          </div>
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleGenerate}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              {busy === 'generate'
                ? 'Generating via OpenRouter...'
                : channelGroup === 'google'
                  ? 'Generate GBP SEO Draft'
                  : `Generate ${metaPlatform} Draft`}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
          {channelGroup === 'meta' && (
            <>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Meta Platform
                </label>
                <select
                  value={metaPlatform}
                  onChange={(e) =>
                    setMetaPlatform(e.target.value === 'Facebook' ? 'Facebook' : 'Instagram')
                  }
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="Instagram">Instagram</option>
                  <option value="Facebook">Facebook</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Content Format (9 Meta Types)
                </label>
                <select
                  value={metaCategory}
                  onChange={(e) => setMetaCategory(e.target.value as MetaContentCategory)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  {workspace.categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Publishing Schedule (Optional)
            </label>
            <input
              type="datetime-local"
              value={scheduledAtInput}
              onChange={(e) => setScheduledAtInput(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Verified Offer Details (Leave blank if none)
            </label>
            <input
              type="text"
              value={offerDetails}
              onChange={(e) => setOfferDetails(e.target.value)}
              placeholder="e.g. Verified weekend family combo — never invented"
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Image Ratio &amp; Model Tier
            </label>
            <div className="flex items-center gap-2">
              <select
                value={genAspectRatio}
                onChange={(e) => setGenAspectRatio(e.target.value)}
                className="w-24 px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
              >
                <option value="4:5">4:5</option>
                <option value="1:1">1:1</option>
                <option value="16:9">16:9</option>
                <option value="9:16">9:16</option>
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={genUseSunburst}
                  onChange={(e) => setGenUseSunburst(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Premium Sunburst</span>
              </label>
            </div>
          </div>

          <div className={channelGroup === 'google' ? 'md:col-span-2 lg:col-span-1' : 'md:col-span-2'}>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Owner Focus Note (Optional)
            </label>
            <input
              type="text"
              value={customFocusNote}
              onChange={(e) => setCustomFocusNote(e.target.value)}
              placeholder="e.g. Rainy evening comfort food angle, weekend family breakfast"
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
            />
          </div>
        </div>

        {/* Verified Menu Selector (Optional override; empty = automatic 14-day rotation) */}
        <div className="pt-2 border-t border-slate-100 space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-medium text-slate-600">
              Verified Available Menu Override (leave unselected for automatic {workspace.menuRotation.rotationDays}-day rotation)
            </span>
            {selectedMenuIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedMenuIds([])}
                className="text-blue-700 hover:underline cursor-pointer"
              >
                Clear override ({selectedMenuIds.length} selected)
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
            {workspace.availableMenuItems.map((m) => {
              const selected = selectedMenuIds.includes(m.id);
              const inCooldown = lockedMenuIds.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  disabled={!m.isAvailable}
                  onClick={() => toggleMenuSelection(m.id)}
                  className={`px-2.5 py-1 rounded text-[11px] border transition-colors ${
                    !m.isAvailable
                      ? 'bg-slate-50 border-slate-200 text-slate-400 line-through cursor-not-allowed'
                      : selected
                        ? 'bg-slate-900 border-slate-900 text-white cursor-pointer'
                        : inCooldown
                          ? 'bg-amber-50/70 border-amber-200 text-amber-900 hover:bg-amber-100 cursor-pointer'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer'
                  }`}
                >
                  {m.name} {m.priceDisplay ? `· ${m.priceDisplay}` : ''}{' '}
                  {inCooldown ? `(${workspace.menuRotation.rotationDays}d cooldown)` : ''}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Active Draft Owner Approval Inspector */}
      {activeRecord ? (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          {/* Top Status & Action Bar */}
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-slate-900">{activeRecord.channel}</span>
                <span className="text-slate-300">·</span>
                <span className="font-mono text-[11px] text-slate-600">
                  Draft #{activeRecord.id} (v{activeRecord.version})
                </span>
                <span className="text-slate-300">·</span>
                <span className="font-mono text-[11px] text-slate-600">
                  Campaign #{activeRecord.campaignId ?? '—'} · Item #{activeRecord.contentItemId ?? '—'} · Asset #{activeRecord.assetId ?? '—'}
                </span>
                <span className="text-slate-300">·</span>
                <span
                  className={`inline-flex items-center gap-1.5 font-medium ${
                    STATUS_STYLES[activeRecord.status].textClass
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${STATUS_STYLES[activeRecord.status].dotClass}`}
                  />
                  {STATUS_STYLES[activeRecord.status].label}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Schedule:{' '}
                <span className="font-mono text-slate-700">
                  {formatDateTime(activeRecord.scheduledAt)}
                </span>{' '}
                · Selected Menu:{' '}
                <span className="font-medium text-slate-800">
                  {activeRecord.menuItemNames.join(' + ')}
                </span>{' '}
                · Category:{' '}
                <span className="font-mono text-slate-700">{activeRecord.contentCategory}</span>
              </p>
            </div>

            {/* Required Owner Action Buttons: Regenerate Caption, Regenerate Image, Edit, Approve, Publish, Reject */}
            {canApproveOrConfigure && (
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={busy !== null || activeRecord.status === 'published'}
                  onClick={handleRegenerateCaption}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{busy === 'regen_caption' ? 'Regenerating...' : 'Regenerate Caption'}</span>
                </button>
                <button
                  type="button"
                  disabled={busy !== null || activeRecord.status === 'published'}
                  onClick={() => {
                    setShowImageRegenPanel((v) => !v);
                    setEditing(false);
                    setShowRejectBox(false);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Regenerate Image</span>
                </button>
                <button
                  type="button"
                  disabled={busy !== null || activeRecord.status === 'published'}
                  onClick={() =>
                    editing ? setEditing(false) : startEditingDraft(activeRecord)
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{editing ? 'Cancel Edit' : 'Edit'}</span>
                </button>
                <button
                  type="button"
                  disabled={
                    busy !== null ||
                    activeRecord.status === 'published' ||
                    activeRecord.status === 'regenerated' ||
                    (activeRecord.status === 'approved' &&
                      activeRecord.approvedVersion === activeRecord.version)
                  }
                  onClick={() => handleDecision('approve')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-md cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{busy === 'approve' ? 'Approving...' : 'Approve'}</span>
                </button>
                <button
                  type="button"
                  disabled={busy !== null || !canPublishActive}
                  onClick={handlePublish}
                  title={
                    canPublishActive
                      ? `Publish approved v${activeRecord.version} to ${activeRecord.channel}`
                      : 'Explicit owner approval for the current version is required before publishing'
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer"
                >
                  {canPublishActive ? (
                    <Send className="w-3.5 h-3.5" />
                  ) : (
                    <Lock className="w-3.5 h-3.5" />
                  )}
                  <span>{busy === 'publish' ? 'Publishing...' : 'Publish'}</span>
                </button>
                <button
                  type="button"
                  disabled={busy !== null || activeRecord.status === 'published'}
                  onClick={() => {
                    setShowRejectBox((v) => !v);
                    setEditing(false);
                    setShowImageRegenPanel(false);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 bg-white border border-rose-300 hover:bg-rose-50 disabled:opacity-50 rounded-md cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Reject</span>
                </button>
              </div>
            )}
          </div>

          {/* Inline Reject Reason Drawer */}
          {showRejectBox && canApproveOrConfigure && (
            <div className="px-5 py-3 bg-rose-50/70 border-b border-rose-200 flex flex-col sm:flex-row sm:items-center gap-2">
              <input
                type="text"
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="Reason for rejecting this draft (preserved in 30-day anti-repetition history)..."
                className="flex-1 px-3 py-1.5 text-xs bg-white border border-rose-300 rounded-md"
              />
              <button
                type="button"
                disabled={busy === 'reject'}
                onClick={() => handleDecision('reject')}
                className="px-3.5 py-1.5 text-xs font-medium text-white bg-rose-700 hover:bg-rose-800 rounded-md cursor-pointer whitespace-nowrap"
              >
                {busy === 'reject' ? 'Rejecting...' : 'Confirm Reject'}
              </button>
            </div>
          )}

          {/* Inline Image Regeneration / Reference Editing Drawer */}
          {showImageRegenPanel && canApproveOrConfigure && (
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-900">
                  Regenerate or Reference-Edit Image via OpenRouter POST /api/v1/images
                </p>
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={regenUseCurrentAsRef}
                      onChange={(e) => setRegenUseCurrentAsRef(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>Edit current image as reference</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={regenUseSunburst}
                      onChange={(e) => setRegenUseSunburst(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>Use GPT Image 2.6 Sunburst (Premium)</span>
                  </label>
                </div>
              </div>
              <textarea
                rows={2}
                value={regenCustomImagePrompt}
                onChange={(e) => setRegenCustomImagePrompt(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
                placeholder="Adjust authentic South Indian food photography prompt..."
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowImageRegenPanel(false)}
                  className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy === 'regen_image'}
                  onClick={handleRegenerateImage}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer disabled:opacity-60"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>
                    {busy === 'regen_image'
                      ? 'Generating Image...'
                      : regenUseCurrentAsRef
                        ? 'Apply Reference Image Edit'
                        : 'Generate Fresh Image'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Main 2-Column Content & Visual Inspector */}
          <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left 7 Columns: Caption, Editor, Keywords, Reels/Voiceover */}
            <div className="lg:col-span-7 space-y-4">
              {editing ? (
                <form onSubmit={handleSaveEdit} className="space-y-3">
                  <div className="p-2.5 rounded-md bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                    Editing increments the draft version and clears prior approval. Explicit owner approval will be required again before publishing.
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Headline
                      </label>
                      <input
                        type="text"
                        value={editHeadline}
                        onChange={(e) => setEditHeadline(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Publishing Schedule
                      </label>
                      <input
                        type="datetime-local"
                        value={editScheduledAt}
                        onChange={(e) => setEditScheduledAt(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Opening Hook
                    </label>
                    <input
                      type="text"
                      value={editOpeningHook}
                      onChange={(e) => setEditOpeningHook(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Tamil Caption (Required First)
                    </label>
                    <textarea
                      rows={4}
                      value={editTamilCaption}
                      onChange={(e) => setEditTamilCaption(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      English Caption (Second)
                    </label>
                    <textarea
                      rows={4}
                      value={editEnglishCaption}
                      onChange={(e) => setEditEnglishCaption(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Call to Action (CTA)
                      </label>
                      <input
                        type="text"
                        value={editCta}
                        onChange={(e) => setEditCta(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        SEO Keywords (comma separated)
                      </label>
                      <input
                        type="text"
                        value={editKeywords}
                        onChange={(e) => setEditKeywords(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Hashtags
                    </label>
                    <input
                      type="text"
                      value={editHashtags}
                      onChange={(e) => setEditHashtags(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busy === 'edit'}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{busy === 'edit' ? 'Saving...' : 'Save Changes'}</span>
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="space-y-1">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                      Headline &amp; Opening Hook
                    </p>
                    <h4 className="text-base font-semibold text-slate-900">
                      {activeRecord.headline}
                    </h4>
                    <p className="text-xs text-slate-600">{activeRecord.openingHook}</p>
                  </div>

                  <div className="space-y-3 pt-3 border-t border-slate-100">
                    <div>
                      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500 mb-1">
                        1. Tamil Caption (Primary)
                      </p>
                      <p className="text-sm text-slate-900 whitespace-pre-line leading-relaxed">
                        {activeRecord.tamilCaption}
                      </p>
                    </div>
                    <div className="pt-2 border-t border-slate-100">
                      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500 mb-1">
                        2. English Caption (Secondary)
                      </p>
                      <p className="text-sm text-slate-800 whitespace-pre-line leading-relaxed">
                        {activeRecord.englishCaption}
                      </p>
                    </div>
                    <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                          CTA Wording
                        </p>
                        <p className="text-slate-800 mt-0.5">{activeRecord.cta}</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                          SEO Keywords
                        </p>
                        <p className="text-slate-700 mt-0.5">
                          {(activeRecord.keywords || []).length > 0
                            ? activeRecord.keywords.join(' · ')
                            : '—'}
                        </p>
                      </div>
                    </div>
                    {(activeRecord.hashtags || []).length > 0 && (
                      <p className="text-xs font-mono text-blue-700 pt-1">
                        {activeRecord.hashtags.join(' ')}
                      </p>
                    )}
                  </div>

                  {/* Reels Script & Tamil Voiceover Script (when present) */}
                  {(activeRecord.reelsScript || activeRecord.tamilVoiceoverScript) && (
                    <div className="pt-3 border-t border-slate-200 space-y-2.5">
                      {activeRecord.reelsScript && (
                        <div>
                          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                            Reels Scene Beats &amp; Hook
                          </p>
                          <p className="text-xs text-slate-800 whitespace-pre-line mt-1">
                            {activeRecord.reelsScript}
                          </p>
                        </div>
                      )}
                      {activeRecord.tamilVoiceoverScript && (
                        <div>
                          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                            Tamil Voiceover Script
                          </p>
                          <p className="text-xs text-slate-900 whitespace-pre-line mt-1">
                            {activeRecord.tamilVoiceoverScript}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Published Link or Rejection Note */}
                  {activeRecord.publishedPostUrl && (
                    <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs text-emerald-900">
                      <span>Published live on {formatDateTime(activeRecord.publishedAt)}</span>
                      <a
                        href={activeRecord.publishedPostUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium underline"
                      >
                        <span>View Live Post</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  )}
                  {activeRecord.rejectionReason && (
                    <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-900">
                      <span className="font-medium">History Note: </span>
                      {activeRecord.rejectionReason}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Right 5 Columns: Generated Image + Similarity Score Breakdown */}
            <div className="lg:col-span-5 space-y-4">
              {/* Generated Image Preview */}
              <div className="border border-slate-200 rounded-md overflow-hidden bg-slate-50">
                {activeRecord.imageUrl && !imgBroken ? (
                  <img
                    src={activeRecord.imageUrl}
                    alt={activeRecord.imageConcept || activeRecord.headline}
                    onError={() => setImgBroken(true)}
                    className="w-full max-h-96 object-cover bg-slate-100"
                  />
                ) : (
                  <div className="h-56 flex flex-col items-center justify-center text-slate-400 text-xs gap-1.5 px-4 text-center">
                    <ImageIcon className="w-6 h-6" />
                    <span>
                      {activeRecord.imageUrl
                        ? 'Image preview unavailable for this record.'
                        : 'No generated image attached to this superseded attempt.'}
                    </span>
                  </div>
                )}
                <div className="px-3 py-2 bg-white border-t border-slate-200 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-slate-800">{activeRecord.imageModelUsed}</span>
                  <span className="font-mono tabular-nums">
                    {activeRecord.aspectRatio} · {activeRecord.imageQuality} ·{' '}
                    {activeRecord.imageOutputFormat.toUpperCase()}
                  </span>
                </div>
              </div>

              {/* 8-Dimension Similarity Audit */}
              <div className="border border-slate-200 rounded-md p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900">
                    30-Day Anti-Repetition Audit
                  </span>
                  <span
                    className={`font-mono tabular-nums text-xs font-semibold ${
                      activeRecord.similarityAudit.passed ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {activeRecord.similarityAudit.maxSimilarityPct}% max / &lt;
                    {activeRecord.similarityAudit.thresholdPct}% limit
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">
                  Checked against {activeRecord.similarityAudit.comparedRecordsCount}{' '}
                  {activeRecord.channelGroup === 'google' ? 'Google' : 'Meta'} historical record(s) · Attempt{' '}
                  <span className="font-mono tabular-nums">
                    {activeRecord.attemptNumber}/{activeRecord.maxAttempts}
                  </span>{' '}
                  · Exact duplicate:{' '}
                  <span className="font-mono">
                    {activeRecord.similarityAudit.exactDuplicateDetected ? 'YES' : 'NO'}
                  </span>
                </p>

                <div className="grid grid-cols-2 gap-x-4 gap-y-2 pt-1">
                  {SIMILARITY_DIMENSION_LABELS.map((dim) => {
                    const pct = activeRecord.similarityAudit.breakdown[dim.key] ?? 0;
                    const over = pct >= activeRecord.similarityAudit.thresholdPct;
                    return (
                      <div key={dim.key} className="space-y-0.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-600">{dim.label}</span>
                          <span
                            className={`font-mono tabular-nums ${
                              over ? 'text-rose-700 font-semibold' : 'text-slate-800'
                            }`}
                          >
                            {pct}%
                          </span>
                        </div>
                        <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              over ? 'bg-rose-500' : pct >= 50 ? 'bg-amber-500' : 'bg-emerald-600'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(2, pct))}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Per-Draft Cost & Token Telemetry */}
              {activeRecord.usage && (
                <div className="border border-slate-200 rounded-md px-3.5 py-2.5 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Tokens:{' '}
                    <strong className="font-mono tabular-nums text-slate-900">
                      {activeRecord.usage.totalTokens.toLocaleString()}
                    </strong>{' '}
                    · Images:{' '}
                    <strong className="font-mono tabular-nums text-slate-900">
                      {activeRecord.usage.imageGenerationsCount}
                    </strong>
                    {activeRecord.usage.reusedExistingImage ? ' (reused)' : ''}
                  </span>
                  <span className="font-mono tabular-nums text-slate-800">
                    Cost: {formatUsd(activeRecord.usage.totalCostUsd)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Expandable Workflow Trace / Shared Brief & Explicit RTCF Prompt Audit */}
          <div className="px-5 py-3 bg-slate-50/70 border-t border-slate-200 flex flex-wrap items-center gap-4 text-xs">
            <button
              type="button"
              onClick={() => setShowWorkflowDetails((v) => !v)}
              className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
            >
              {showWorkflowDetails ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              <span>
                {activeRecord.sharedBrief
                  ? `Shared Meta Campaign Brief #${activeRecord.sharedBrief.id} & Steps (${activeRecord.workflowSteps.length})`
                  : `9-Step GBP SEO Workflow Trace (${activeRecord.workflowSteps.length})`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowRtcfAudit((v) => !v)}
              className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
            >
              {showRtcfAudit ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              <span>Inspect Explicit RTCF Prompt Envelope (ROLE / TASK / CONTEXT / FORMAT)</span>
            </button>
          </div>

          {showWorkflowDetails && (
            <div className="px-5 py-4 border-t border-slate-200 space-y-3 text-xs">
              {activeRecord.sharedBrief && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Campaign Theme</p>
                    <p className="text-slate-900 mt-0.5">{activeRecord.sharedBrief.campaignTheme}</p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Visual Mood</p>
                    <p className="text-slate-800 mt-0.5">{activeRecord.sharedBrief.visualMood}</p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Key Message Angle</p>
                    <p className="text-slate-800 mt-0.5">{activeRecord.sharedBrief.keyMessageAngle}</p>
                  </div>
                </div>
              )}
              <ol className="space-y-1.5">
                {activeRecord.workflowSteps.map((s) => (
                  <li key={s.step} className="flex items-start gap-2">
                    <span className="font-mono tabular-nums text-[11px] text-slate-500 w-5 shrink-0">
                      {String(s.step).padStart(2, '0')}.
                    </span>
                    <span className="font-medium text-slate-800">{s.name}:</span>
                    <span className="text-slate-600">{s.summary}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {showRtcfAudit && (
            <div className="px-5 py-4 border-t border-slate-200 space-y-4 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(['role', 'task', 'context', 'format'] as const).map((field) => (
                  <div key={field} className="border border-slate-200 rounded-md p-3 bg-slate-50/50">
                    <p className="font-mono text-[11px] font-semibold uppercase text-slate-700 mb-1">
                      CAPTION AGENT · {field}
                    </p>
                    <pre className="text-[11px] text-slate-700 whitespace-pre-wrap font-sans max-h-36 overflow-y-auto">
                      {activeRecord.rtcfEnvelope[field]}
                    </pre>
                  </div>
                ))}
              </div>
              {activeRecord.imagePromptRtcfEnvelope && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                  {(['role', 'task', 'context', 'format'] as const).map((field) => (
                    <div key={field} className="border border-slate-200 rounded-md p-3 bg-slate-50/50">
                      <p className="font-mono text-[11px] font-semibold uppercase text-blue-800 mb-1">
                        INDEPENDENT IMAGE PROMPT AGENT · {field}
                      </p>
                      <pre className="text-[11px] text-slate-700 whitespace-pre-wrap font-sans max-h-36 overflow-y-auto">
                        {activeRecord.imagePromptRtcfEnvelope![field]}
                      </pre>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center space-y-2">
          <p className="text-sm font-medium text-slate-900">
            No {channelGroup === 'google' ? 'Google Business Profile SEO' : 'Meta'} RTCF drafts yet
          </p>
          <p className="text-xs text-slate-500">
            Use the generator above to create an approval-gated draft using verified menu items and OpenRouter GPT models.
          </p>
        </div>
      )}

      {/* Separate Immutable 30-Day Channel History Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              {channelGroup === 'google'
                ? `Google Business Profile 30-Day Immutable History (${workspace.googleHistory.length})`
                : `Meta (Instagram & Facebook) 30-Day Immutable History (${workspace.metaHistory.length})`}
            </h3>
            <p className="text-[11px] text-slate-500">
              Every approved, rejected, published, and superseded regeneration draft is preserved permanently for anti-repetition enforcement.
            </p>
          </div>
        </div>
        {activeHistory.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Draft / Campaign</th>
                  <th className="py-2.5 px-3 font-medium">Platform &amp; Menu</th>
                  <th className="py-2.5 px-3 font-medium">Headline</th>
                  <th className="py-2.5 px-3 font-medium">Similarity</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeHistory.map((item) => {
                  const selected = activeRecord?.id === item.id;
                  const st = STATUS_STYLES[item.status];
                  return (
                    <tr
                      key={item.id}
                      onClick={() => setSelectedRecordId(item.id)}
                      className={`cursor-pointer transition-colors ${
                        selected ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[11px] text-slate-800 whitespace-nowrap">
                        #{item.id} v{item.version}
                        {item.campaignId ? ` · C#${item.campaignId}` : ''}
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="font-medium text-slate-800">{item.channel}</p>
                        <p className="text-[11px] text-slate-500 truncate max-w-[180px]">
                          {item.menuItemNames.join(' + ')}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 max-w-xs truncate text-slate-900">
                        {item.headline}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                        <span
                          className={
                            item.similarityAudit.passed ? 'text-emerald-700' : 'text-rose-700'
                          }
                        >
                          {item.similarityAudit.maxSimilarityPct}%
                        </span>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 font-medium ${st.textClass}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${st.dotClass}`} />
                          {st.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
                        {formatDateTime(item.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-6 text-xs text-slate-500 text-center">
            No historical records logged for this channel yet.
          </div>
        )}
      </div>

      {/* Cost & Usage Tracking — Daily & Monthly Summaries + Recent Events */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              OpenRouter RTCF Cost &amp; Usage Tracking
            </h3>
            <p className="text-[11px] text-slate-500">
              Tracks OpenRouter text/image models, token counts, image generations, reused-image savings, API costs, campaign IDs, and failure reasons.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
            <Clock className="w-3.5 h-3.5" />
            <span>Duplicate-image retry guard enabled</span>
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[dailyUsage, monthlyUsage].filter(Boolean).map((period) => (
            <div
              key={period!.periodLabel}
              className="border border-slate-200 rounded-md p-3.5 grid grid-cols-3 gap-3 text-xs"
            >
              <div className="col-span-3 flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="font-semibold text-slate-900">{period!.periodLabel}</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {formatUsd(period!.estimatedCostUsd)}
                </span>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Text Calls / Tokens</p>
                <p className="font-mono tabular-nums text-slate-900 font-medium mt-0.5">
                  {period!.textCalls} · {period!.totalTokens.toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Images / Reused</p>
                <p className="font-mono tabular-nums text-slate-900 font-medium mt-0.5">
                  {period!.imageGenerations} gen · {period!.reusedImageCount} reused
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Failed Calls</p>
                <p
                  className={`font-mono tabular-nums font-medium mt-0.5 ${
                    period!.failedCalls > 0 ? 'text-rose-700' : 'text-emerald-700'
                  }`}
                >
                  {period!.failedCalls}
                </p>
              </div>
            </div>
          ))}
        </div>

        {recentUsageEvents.length > 0 && (
          <div className="overflow-x-auto border border-slate-200 rounded-md">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-3 font-medium">Campaign</th>
                  <th className="py-2 px-3 font-medium">Channel</th>
                  <th className="py-2 px-3 font-medium">Models</th>
                  <th className="py-2 px-3 font-medium">Tokens</th>
                  <th className="py-2 px-3 font-medium">Images</th>
                  <th className="py-2 px-3 font-medium">Cost</th>
                  <th className="py-2 px-3 font-medium">Status / Failure Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[11px]">
                {recentUsageEvents.slice(0, 12).map((ev) => (
                  <tr key={`${ev.modality}-${ev.id}-${ev.createdAt}`}>
                    <td className="py-2 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {ev.campaignId ? `#${ev.campaignId}` : '—'}
                    </td>
                    <td className="py-2 px-3 text-slate-700 whitespace-nowrap">{ev.channel}</td>
                    <td className="py-2 px-3 font-mono text-slate-800 max-w-xs truncate">
                      {ev.model}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-slate-700">
                      {ev.tokensUsed.toLocaleString()}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-slate-700">
                      {ev.imageGenerations}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-slate-800">
                      {formatUsd(ev.costUsd)}
                    </td>
                    <td className="py-2 px-3">
                      {ev.status === 'failed' ? (
                        <span className="inline-flex items-center gap-1 text-rose-700">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span>{ev.failureReason || 'Failed'}</span>
                        </span>
                      ) : ev.status === 'reused_existing_image' ? (
                        <span className="text-blue-700">Reused Succeeded Image</span>
                      ) : (
                        <span className="text-emerald-700">
                          Succeeded{ev.failureReason ? ` · ${ev.failureReason}` : ''}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
