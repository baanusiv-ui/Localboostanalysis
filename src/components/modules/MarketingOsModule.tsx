import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  Calendar,
  CheckCircle2,
  ClipboardCopy,
  Globe,
  Layers,
  MessageSquare,
  Play,
  RefreshCw,
  Send,
  Settings as SettingsIcon,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Workflow,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

type MarketingOsTab =
  | 'overview'
  | 'ai_skills'
  | 'content_studio'
  | 'calendar_campaigns'
  | 'customer_intelligence'
  | 'growth_intelligence'
  | 'analytics'
  | 'automation'
  | 'settings';

interface BrandGuardianResult {
  status: 'pass' | 'warning' | 'fail';
  blockingReasons: string[];
  warnings: string[];
  checksPerformed: string[];
  checkedAt: string;
}

interface MarketingSkillSummary {
  skillId: string;
  name: string;
  category: 'core_marketing_os' | 'paanagam_cafe_extension';
  description: string;
  triggerPhrases: string[];
  requiredInputs: string[];
  optionalInputs: string[];
  systemInstructions: string;
  executionMode: string;
  approvalRequirements: string;
  version: number;
  enabled: boolean;
  lastExecutionAt: string | null;
  executionStats: {
    totalRuns: number;
    successCount: number;
    failedCount: number;
    avgLatencyMs: number | null;
  };
}

interface MarketingContentItem {
  id: string;
  outletId: string;
  title: string;
  contentType: 'social_post' | 'blog_post' | 'landing_copy' | 'ad_copy' | 'whatsapp_campaign' | 'loyalty_winback';
  language: 'ta' | 'en' | 'tanglish' | 'bilingual';
  targetPlatforms: string[];
  primaryHook: string;
  alternativeHooks: string[];
  caption: string;
  tamilCaption: string;
  englishCaption: string;
  cta: string;
  hashtags: string[];
  creativePrompt: string;
  status: string;
  version: number;
  approvedVersion: number | null;
  approvedByEmail: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  brandGuardian: BrandGuardianResult | null;
  externalPostIds: Record<string, string>;
  updatedAt: string;
}

interface OutboxJob {
  id: string;
  contentId: string;
  scenarioKey: string;
  targetPlatforms: string[];
  scheduledForIst: string | null;
  dryRun: boolean;
  status: string;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  externalPostIds: Record<string, string>;
  createdAt: string;
}

interface IstSlot {
  slotKey: string;
  timeIst: string;
  cadence: string;
  label: string;
  actionSummary: string;
  enabled: boolean;
  modeScope: string;
}

interface ReadinessItem {
  capability: string;
  status:
    | 'Implemented and verified'
    | 'Implemented but awaiting external configuration'
    | 'Partially implemented'
    | 'Blocked'
    | 'Not implemented';
  detail: string;
  missingConfiguration: string[];
}

interface MarketingOsWorkspace {
  ok: boolean;
  outletId: string;
  todayIst: string;
  brandContext: {
    preLaunchMode: boolean;
    daysUntilOpening: number;
    profile: {
      brandNameEn: string;
      brandNameTa: string;
      tagline: string;
      address: string;
      tamilAddress: string;
      openingDateIso: string;
      openingHoursDisplay: string;
      phone: string;
      websiteUrl: string;
      aestheticMotif: string;
      toneOfVoice: string;
    };
    availableMenuItems: Array<{ sku: string; name: string; tamilName: string; priceInr: number }>;
    unavailableMenuItems: Array<{ sku: string; name: string }>;
    loyaltySummary: {
      totalMembers: number;
      vipMembers: number;
      inactiveCandidates: number;
      consentedWhatsappCount: number;
    };
  };
  skills: MarketingSkillSummary[];
  skillCount: number;
  aiUsage: {
    dateIst: string;
    dailyLimit: number;
    requestsUsed: number;
    tokensEstimated: number;
    quotaExceeded: boolean;
  };
  schedule: {
    timezone: string;
    slots: IstSlot[];
  };
  makeConfig: {
    webhookConfigured: boolean;
    freeTier: {
      planName: string;
      creditsUsedThisMonth: number;
      monthlyCreditsLimit: number;
      maxActiveScenarios: number;
    };
  };
  makeBlueprints: {
    scenarios: Array<{
      key: string;
      name: string;
      trigger: string;
      destination: string;
      callbackUrl: string;
      freePlanNote: string;
      blueprint: Record<string, unknown>;
    }>;
  };
  contentItems: MarketingContentItem[];
  outboxJobs: OutboxJob[];
  recentExecutions: Array<{
    executionId: string;
    skillId: string;
    status: string;
    latencyMs: number;
    createdAt: string;
  }>;
  orchestrations: Array<{
    orchestrationId: string;
    workflowKey: string;
    status: string;
    finalSummary: string;
    createdAt: string;
  }>;
  analytics: {
    dataStatus: string;
    observedImpressions: number | null;
    observedEngagements: number | null;
    confirmedPostsPublished: number;
    confirmedAttributionRevenueInr: number | null;
    attributionNotice: string;
  };
  integrations: Record<string, { connected: boolean; status: string }>;
  readinessReport: ReadinessItem[];
}

const SUBTABS: Array<{ id: MarketingOsTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'ai_skills', label: 'AI Skills' },
  { id: 'content_studio', label: 'Content Studio' },
  { id: 'calendar_campaigns', label: 'Calendar and Campaigns' },
  { id: 'customer_intelligence', label: 'Customer Intelligence' },
  { id: 'growth_intelligence', label: 'Growth Intelligence' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'automation', label: 'Automation' },
  { id: 'settings', label: 'Settings' },
];

function StatusBadge({ status }: { status: string }) {
  const s = status.toLowerCase();
  const cls =
    s.includes('verified') || s === 'pass' || s === 'published' || s === 'approved' || s === 'succeeded' || s === 'connected' || s === 'dry_run_passed'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : s.includes('awaiting') || s === 'warning' || s === 'scheduled' || s === 'queued' || s === 'processing' || s === 'retry_scheduled' || s === 'partially implemented'
        ? 'bg-amber-50 text-amber-800 border-amber-200'
        : s === 'fail' || s.includes('blocked') || s.includes('failed') || s === 'rejected' || s === 'quota_exceeded' || s === 'unknown_delivery_status'
          ? 'bg-red-50 text-red-800 border-red-200'
          : 'bg-stone-100 text-stone-700 border-stone-200';
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border ${cls}`}>
      {status}
    </span>
  );
}

export function MarketingOsModule({
  outletId,
  onNavigate,
}: {
  outletId?: string;
  onNavigate?: (section: string, subTab?: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<MarketingOsTab>('overview');
  const [workspace, setWorkspace] = useState<MarketingOsWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // AI Skills tab state
  const [intentQuery, setIntentQuery] = useState('');
  const [selectedSkillId, setSelectedSkillId] = useState<string>('social-media-post-writer');
  const [skillInputsJson, setSkillInputsJson] = useState('{}');
  const [skillOutput, setSkillOutput] = useState<Record<string, any> | null>(null);
  const [editingPromptText, setEditingPromptText] = useState('');

  // Content Studio tab state
  const [draftTitle, setDraftTitle] = useState('');
  const [draftType, setDraftType] = useState<MarketingContentItem['contentType']>('social_post');
  const [draftLanguage, setDraftLanguage] = useState<MarketingContentItem['language']>('bilingual');
  const [draftCaption, setDraftCaption] = useState('');
  const [draftTaCaption, setDraftTaCaption] = useState('');
  const [draftEnCaption, setDraftEnCaption] = useState('');
  const [draftHook, setDraftHook] = useState('');

  // WhatsApp Order Intelligence intake state
  const [waCustomerName, setWaCustomerName] = useState('');
  const [waCustomerPhone, setWaCustomerPhone] = useState('');
  const [waMessageText, setWaMessageText] = useState('');
  const [waOrderResult, setWaOrderResult] = useState<Record<string, any> | null>(null);

  // Brand Settings state
  const [brandPhone, setBrandPhone] = useState('');
  const [brandHours, setBrandHours] = useState('');
  const [brandTagline, setBrandTagline] = useState('');
  const [brandTone, setBrandTone] = useState('');

  const effectiveOutlet = outletId || 'valayapatty-main';

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await apiRequest<MarketingOsWorkspace>(
        `/api/v1/pbos/marketing-os/workspace?outletId=${encodeURIComponent(effectiveOutlet)}`
      );
      setWorkspace(data);
      setBrandPhone(data.brandContext.profile.phone);
      setBrandHours(data.brandContext.profile.openingHoursDisplay);
      setBrandTagline(data.brandContext.profile.tagline);
      setBrandTone(data.brandContext.profile.toneOfVoice);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load Marketing OS workspace.');
    } finally {
      setLoading(false);
    }
  }, [effectiveOutlet]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const selectedSkill = useMemo(
    () => workspace?.skills.find((s) => s.skillId === selectedSkillId) || null,
    [workspace, selectedSkillId]
  );

  useEffect(() => {
    if (selectedSkill) {
      setEditingPromptText(selectedSkill.systemInstructions);
    }
  }, [selectedSkill]);

  async function handleAutoRoute() {
    if (!intentQuery.trim()) return;
    setBusyAction('route');
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ ok: boolean; skillId: string; confidence: string; matchedTrigger: string }>(
        '/api/v1/pbos/marketing-os/skills/route',
        {
          method: 'POST',
          body: JSON.stringify({ outletId: effectiveOutlet, query: intentQuery }),
        }
      );
      setSelectedSkillId(res.skillId);
      setNoticeMsg(`Intent routed to '${res.skillId}' (${res.confidence} match via "${res.matchedTrigger}").`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Auto-route failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleExecuteSkill() {
    setBusyAction('execute_skill');
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const parsedInputs = JSON.parse(skillInputsJson || '{}');
      const res = await apiRequest<{ ok: boolean; result: Record<string, any> }>(
        '/api/v1/pbos/marketing-os/skills/execute',
        {
          method: 'POST',
          body: JSON.stringify({
            outletId: effectiveOutlet,
            skillId: selectedSkillId,
            inputs: parsedInputs,
          }),
        }
      );
      setSkillOutput(res.result);
      await loadWorkspace();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Skill execution failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveSkillPrompt() {
    setBusyAction('save_prompt');
    setErrorMsg(null);
    try {
      await apiRequest(`/api/v1/pbos/marketing-os/skills/${encodeURIComponent(selectedSkillId)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          outletId: effectiveOutlet,
          systemInstructions: editingPromptText,
          changeNote: 'Updated from Marketing OS UI',
        }),
      });
      setNoticeMsg(`Saved new prompt version for '${selectedSkillId}'.`);
      await loadWorkspace();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save prompt version.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRunOrchestrator(workflowKey: string) {
    setBusyAction(`orch_${workflowKey}`);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ ok: boolean; trace: Record<string, any> }>(
        '/api/v1/pbos/marketing-os/orchestrate',
        {
          method: 'POST',
          body: JSON.stringify({ outletId: effectiveOutlet, workflowKey }),
        }
      );
      setSkillOutput(res.trace);
      setNoticeMsg(`Orchestrated workflow '${workflowKey}' completed.`);
      await loadWorkspace();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Orchestration run failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCreateDraft() {
    setBusyAction('create_draft');
    setErrorMsg(null);
    try {
      await apiRequest('/api/v1/pbos/marketing-os/content', {
        method: 'POST',
        body: JSON.stringify({
          outletId: effectiveOutlet,
          title: draftTitle || 'Paanagam Café Filter Coffee Highlight',
          contentType: draftType,
          language: draftLanguage,
          targetPlatforms: draftType === 'blog_post' || draftType === 'landing_copy' ? ['website'] : ['facebook', 'instagram', 'google_business'],
          primaryHook: draftHook,
          caption: draftCaption || draftTaCaption || draftEnCaption,
          tamilCaption: draftTaCaption,
          englishCaption: draftEnCaption,
        }),
      });
      setDraftTitle('');
      setDraftCaption('');
      setDraftTaCaption('');
      setDraftEnCaption('');
      setDraftHook('');
      setNoticeMsg('Content draft created & evaluated by Brand Guardian.');
      await loadWorkspace();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to create content draft.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleContentDecision(contentId: string, decision: 'approve' | 'reject' | 'cancel') {
    setBusyAction(`dec_${contentId}`);
    setErrorMsg(null);
    try {
      await apiRequest(`/api/v1/pbos/marketing-os/content/${encodeURIComponent(contentId)}/decision`, {
        method: 'POST',
        body: JSON.stringify({ outletId: effectiveOutlet, decision }),
      });
      setNoticeMsg(`Content decision '${decision}' recorded.`);
      await loadWorkspace();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Approval decision failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleQueueOutbox(contentId: string, dryRun: boolean) {
    setBusyAction(`queue_${contentId}`);
    setErrorMsg(null);
    try {
      await apiRequest(`/api/v1/pbos/marketing-os/content/${encodeURIComponent(contentId)}/queue`, {
        method: 'POST',
        body: JSON.stringify({ outletId: effectiveOutlet, dryRun }),
      });
      setNoticeMsg(dryRun ? 'Queued Dry-Run job in Transactional Outbox.' : 'Queued Live Outbox job.');
      await loadWorkspace();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to queue outbox job.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePublishWebsite(contentId: string) {
    setBusyAction(`web_${contentId}`);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ syncedOfferDocId: string }>(
        `/api/v1/pbos/marketing-os/content/${encodeURIComponent(contentId)}/publish-website`,
        {
          method: 'POST',
          body: JSON.stringify({ outletId: effectiveOutlet }),
        }
      );
      setNoticeMsg(`Synced approved website copy to Firebase (${res.syncedOfferDocId}).`);
      await loadWorkspace();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Website sync failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleOutboxAction(jobId: string, action: 'dispatch' | 'reconcile' | 'cancel') {
    setBusyAction(`${action}_${jobId}`);
    setErrorMsg(null);
    try {
      await apiRequest(`/api/v1/pbos/marketing-os/outbox/${encodeURIComponent(jobId)}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ outletId: effectiveOutlet }),
      });
      setNoticeMsg(`Outbox job '${action}' executed.`);
      await loadWorkspace();
    } catch (err: any) {
      setErrorMsg(err?.message || `Outbox ${action} failed.`);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleScheduleSlot(slotKey: string, nextEnabled: boolean) {
    setBusyAction(`sched_${slotKey}`);
    try {
      await apiRequest('/api/v1/pbos/marketing-os/schedule', {
        method: 'PATCH',
        body: JSON.stringify({
          outletId: effectiveOutlet,
          slots: [{ slotKey, enabled: nextEnabled }],
        }),
      });
      await loadWorkspace();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to update schedule.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleWhatsappOrderExtract() {
    if (!waMessageText.trim()) {
      setErrorMsg('Enter a customer WhatsApp message to extract and validate against the live POS menu.');
      return;
    }
    setBusyAction('wa_extract');
    setErrorMsg(null);
    try {
      const res = await apiRequest<Record<string, any>>(
        '/api/v1/pbos/marketing-os/whatsapp-order-extract',
        {
          method: 'POST',
          body: JSON.stringify({
            outletId: effectiveOutlet,
            customerName: waCustomerName,
            customerPhone: waCustomerPhone,
            messageText: waMessageText,
          }),
        }
      );
      setWaOrderResult(res);
      setNoticeMsg('WhatsApp Order Intelligence evaluated order against live POS catalog.');
      await loadWorkspace();
    } catch (err: any) {
      setErrorMsg(err?.message || 'WhatsApp order extraction failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveBrandProfile() {
    setBusyAction('save_brand');
    setErrorMsg(null);
    try {
      await apiRequest('/api/v1/pbos/marketing-os/brand', {
        method: 'PATCH',
        body: JSON.stringify({
          outletId: effectiveOutlet,
          phone: brandPhone,
          openingHoursDisplay: brandHours,
          tagline: brandTagline,
          toneOfVoice: brandTone,
        }),
      });
      setNoticeMsg('Paanagam Brand Knowledge profile saved to Firebase.');
      await loadWorkspace();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save Brand Knowledge.');
    } finally {
      setBusyAction(null);
    }
  }

  if (loading && !workspace) {
    return (
      <div className="rounded-xl border border-[#3E2723]/15 bg-white p-8 text-center text-[#3E2723]">
        Loading Paanagam AI Marketing Operating System...
      </div>
    );
  }

  return (
    <div className="space-y-6 text-[#3E2723]">
      {/* Header Banner */}
      <div className="rounded-xl border border-[#3E2723]/15 bg-white p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-[#D97706]" />
              <h2 className="text-xl font-semibold tracking-tight">
                Paanagam Intelligence — AI Marketing Operating System
              </h2>
            </div>
            <p className="mt-1 text-sm text-[#3E2723]/75">
              Central Gemini 20-Skill Router • Brand Guardian Gate • Make.com Execution Layer • Firebase Authoritative Store ({effectiveOutlet})
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {workspace?.brandContext.preLaunchMode ? (
              <span className="rounded border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900 tabular-nums">
                Pre-Launch Countdown: {workspace.brandContext.daysUntilOpening} days until {workspace.brandContext.profile.openingDateIso}
              </span>
            ) : (
              <span className="rounded border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900">
                Post-Opening Live Café Mode
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadWorkspace()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#3E2723]/20 bg-[#FFF8E7] px-3 py-1.5 text-xs font-medium hover:bg-amber-100/70"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        </div>

        {/* 9 Marketing OS Subtabs */}
        <div className="mt-4 flex flex-wrap gap-1.5 border-t border-[#3E2723]/10 pt-4">
          {SUBTABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === t.id
                  ? 'bg-[#3E2723] text-[#FFF8E7]'
                  : 'bg-[#FFF8E7] text-[#3E2723] hover:bg-amber-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {noticeMsg && (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{noticeMsg}</span>
        </div>
      )}

      {/* TAB 1: OVERVIEW + PRODUCTION READINESS REPORT */}
      {activeTab === 'overview' && workspace && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-[#3E2723]/15 bg-white p-4">
              <div className="text-xs font-medium text-[#3E2723]/65">Registered AI Skills</div>
              <div className="mt-1 text-2xl font-bold tabular-nums">{workspace.skillCount}</div>
              <div className="mt-1 text-xs text-[#3E2723]/70">10 Core Marketing OS + 10 Paanagam Extensions</div>
            </div>
            <div className="rounded-xl border border-[#3E2723]/15 bg-white p-4">
              <div className="text-xs font-medium text-[#3E2723]/65">Content Approval Pipeline</div>
              <div className="mt-1 text-2xl font-bold tabular-nums">
                {workspace.contentItems.filter((c) => c.status === 'awaiting_approval').length} Pending
              </div>
              <div className="mt-1 text-xs text-[#3E2723]/70 tabular-nums">
                {workspace.contentItems.filter((c) => c.status === 'approved' || c.status === 'scheduled').length} Approved •{' '}
                {workspace.contentItems.filter((c) => c.status === 'validation_failed').length} Blocked
              </div>
            </div>
            <div className="rounded-xl border border-[#3E2723]/15 bg-white p-4">
              <div className="text-xs font-medium text-[#3E2723]/65">Transactional Outbox</div>
              <div className="mt-1 text-2xl font-bold tabular-nums">{workspace.outboxJobs.length} Jobs</div>
              <div className="mt-1 text-xs text-[#3E2723]/70 tabular-nums">
                {workspace.outboxJobs.filter((j) => j.status === 'published').length} Published •{' '}
                {workspace.outboxJobs.filter((j) => j.status === 'unknown_delivery_status').length} Needs Reconcile
              </div>
            </div>
            <div className="rounded-xl border border-[#3E2723]/15 bg-white p-4">
              <div className="text-xs font-medium text-[#3E2723]/65">Daily Gemini Quota ({workspace.aiUsage.dateIst})</div>
              <div className="mt-1 text-2xl font-bold tabular-nums">
                {workspace.aiUsage.requestsUsed} / {workspace.aiUsage.dailyLimit}
              </div>
              <div className="mt-1 text-xs text-[#3E2723]/70">
                Make Free Plan: {workspace.makeConfig.freeTier.creditsUsedThisMonth} / {workspace.makeConfig.freeTier.monthlyCreditsLimit} ops
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#3E2723]/15 bg-white p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-semibold">Production Readiness Report (Zero-Fabrication Audit)</h3>
              <span className="text-xs text-[#3E2723]/65">Asia/Kolkata: {workspace.todayIst}</span>
            </div>
            <ResponsiveTableContainer ariaLabel="Production readiness report table">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#3E2723]/15 text-xs uppercase text-[#3E2723]/65">
                    <th className="py-2 pr-4">Capability</th>
                    <th className="py-2 pr-4">Readiness Status</th>
                    <th className="py-2 pr-4">Operational Detail</th>
                    <th className="py-2">Missing Configuration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#3E2723]/10">
                  {workspace.readinessReport.map((item) => (
                    <tr key={item.capability}>
                      <td className="py-2.5 pr-4 font-medium">{item.capability}</td>
                      <td className="py-2.5 pr-4">
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-[#3E2723]/80">{item.detail}</td>
                      <td className="py-2.5 text-xs font-mono text-[#3E2723]/75">
                        {item.missingConfiguration.length ? item.missingConfiguration.join(', ') : 'None'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          </div>
        </div>
      )}

      {/* TAB 2: AI SKILLS (20 SKILLS, AUTO-ROUTER, PROMPT VERSIONING, ORCHESTRATOR) */}
      {activeTab === 'ai_skills' && workspace && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#3E2723]/15 bg-white p-5 space-y-4">
            <h3 className="flex items-center gap-2 text-base font-semibold">
              <Bot className="h-4 w-4 text-[#D97706]" />
              Natural Language Intent Auto-Router & Multi-Skill Orchestrator
            </h3>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={intentQuery}
                onChange={(e) => setIntentQuery(e.target.value)}
                placeholder="Ask e.g. 'Write a bilingual Instagram post for morning filter coffee' or 'Run SWOT analysis'..."
                className="flex-1 rounded-lg border border-[#3E2723]/20 bg-[#FFF8E7]/50 px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={() => void handleAutoRoute()}
                disabled={busyAction === 'route'}
                className="rounded-lg bg-[#D97706] px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                Auto-Route Intent
              </button>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              {[
                { key: 'daily_menu_promotion', label: 'Run Daily Menu Promotion Chain' },
                { key: 'customer_complaint', label: 'Run Customer Complaint Chain' },
                { key: 'weekly_growth_report', label: 'Run Weekly Growth Report Chain' },
                { key: 'website_visibility_improvement', label: 'Run Website Visibility Chain' },
              ].map((wf) => (
                <button
                  key={wf.key}
                  type="button"
                  onClick={() => void handleRunOrchestrator(wf.key)}
                  disabled={Boolean(busyAction)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#3E2723]/20 bg-[#FFF8E7] px-3 py-1.5 text-xs font-medium hover:bg-amber-100"
                >
                  <Workflow className="h-3.5 w-3.5 text-[#D97706]" />
                  {wf.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-5 rounded-xl border border-[#3E2723]/15 bg-white p-4">
              <h4 className="mb-3 text-sm font-semibold">Registered 20 AI Skills</h4>
              <div className="max-h-[480px] space-y-2 overflow-y-auto pr-1">
                {workspace.skills.map((skill) => (
                  <button
                    key={skill.skillId}
                    type="button"
                    onClick={() => setSelectedSkillId(skill.skillId)}
                    className={`w-full rounded-lg border p-3 text-left transition-colors ${
                      selectedSkillId === skill.skillId
                        ? 'border-[#D97706] bg-amber-50/70'
                        : 'border-[#3E2723]/10 bg-[#FFF8E7]/40 hover:bg-[#FFF8E7]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{skill.name}</span>
                      <span className="text-[11px] font-mono text-[#3E2723]/65">v{skill.version}</span>
                    </div>
                    <p className="mt-1 text-xs text-[#3E2723]/75">{skill.description}</p>
                    <div className="mt-1.5 flex items-center gap-2 text-[11px] text-[#3E2723]/65">
                      <span className="rounded bg-white px-1.5 py-0.5 border border-[#3E2723]/10">{skill.executionMode}</span>
                      <span className="tabular-nums">Runs: {skill.executionStats.totalRuns}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7 space-y-4">
              {selectedSkill && (
                <div className="rounded-xl border border-[#3E2723]/15 bg-white p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-base font-semibold">{selectedSkill.name}</h4>
                      <p className="text-xs text-[#3E2723]/70">{selectedSkill.approvalRequirements}</p>
                    </div>
                    <span className="rounded bg-[#FFF8E7] px-2 py-1 text-xs font-mono">v{selectedSkill.version}</span>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#3E2723]/75">
                      System Instructions (Admin/Manager Editable & Versioned)
                    </label>
                    <textarea
                      rows={3}
                      value={editingPromptText}
                      onChange={(e) => setEditingPromptText(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#3E2723]/20 bg-[#FFF8E7]/40 p-2.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveSkillPrompt()}
                      disabled={busyAction === 'save_prompt'}
                      className="mt-2 rounded-lg border border-[#3E2723]/25 px-3 py-1.5 text-xs font-medium hover:bg-[#FFF8E7]"
                    >
                      Save New Prompt Version
                    </button>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#3E2723]/75">
                      Manual Execution Inputs (JSON — required: {selectedSkill.requiredInputs.join(', ')})
                    </label>
                    <textarea
                      rows={3}
                      value={skillInputsJson}
                      onChange={(e) => setSkillInputsJson(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#3E2723]/20 bg-white p-2.5 font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void handleExecuteSkill()}
                      disabled={busyAction === 'execute_skill'}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#3E2723] px-4 py-2 text-xs font-semibold text-[#FFF8E7] hover:bg-[#3E2723]/90"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Execute Skill
                    </button>
                  </div>

                  {skillOutput && (
                    <div className="rounded-lg border border-[#3E2723]/15 bg-[#FFF8E7]/60 p-3">
                      <div className="mb-1 text-xs font-semibold">Latest Execution Output</div>
                      <pre className="max-h-60 overflow-auto whitespace-pre-wrap font-mono text-xs">
                        {JSON.stringify(skillOutput, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: CONTENT STUDIO + BRAND GUARDIAN GATE */}
      {activeTab === 'content_studio' && workspace && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#3E2723]/15 bg-white p-5 space-y-4">
            <h3 className="flex items-center gap-2 text-base font-semibold">
              <Layers className="h-4 w-4 text-[#D97706]" />
              Create Approval-Gated Bilingual Content Draft
            </h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <input
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder="Campaign Title (e.g. Morning Brass Filter Coffee)"
                className="rounded-lg border border-[#3E2723]/20 px-3 py-2 text-sm"
              />
              <select
                value={draftType}
                onChange={(e) => setDraftType(e.target.value as MarketingContentItem['contentType'])}
                className="rounded-lg border border-[#3E2723]/20 px-3 py-2 text-sm bg-white"
              >
                <option value="social_post">Social Post (FB/IG/GBP)</option>
                <option value="blog_post">Blog Post (Website Bridge)</option>
                <option value="landing_copy">Landing Copy (Website Bridge)</option>
                <option value="ad_copy">Ad Copy</option>
                <option value="whatsapp_campaign">WhatsApp Campaign</option>
                <option value="loyalty_winback">Loyalty Win-Back</option>
              </select>
              <select
                value={draftLanguage}
                onChange={(e) => setDraftLanguage(e.target.value as MarketingContentItem['language'])}
                className="rounded-lg border border-[#3E2723]/20 px-3 py-2 text-sm bg-white"
              >
                <option value="bilingual">Bilingual (Tamil + English)</option>
                <option value="ta">Tamil Only</option>
                <option value="en">English Only</option>
                <option value="tanglish">Tanglish</option>
              </select>
            </div>
            <input
              type="text"
              value={draftHook}
              onChange={(e) => setDraftHook(e.target.value)}
              placeholder="Primary Hook"
              className="w-full rounded-lg border border-[#3E2723]/20 px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <textarea
                rows={3}
                value={draftTaCaption}
                onChange={(e) => setDraftTaCaption(e.target.value)}
                placeholder="Tamil Caption (தமிழ் உரை)..."
                className="rounded-lg border border-[#3E2723]/20 p-2.5 text-sm"
              />
              <textarea
                rows={3}
                value={draftEnCaption}
                onChange={(e) => setDraftEnCaption(e.target.value)}
                placeholder="English Caption..."
                className="rounded-lg border border-[#3E2723]/20 p-2.5 text-sm"
              />
            </div>
            <textarea
              rows={2}
              value={draftCaption}
              onChange={(e) => setDraftCaption(e.target.value)}
              placeholder="Combined formatted caption (optional if Tamil/English entered)..."
              className="w-full rounded-lg border border-[#3E2723]/20 p-2.5 text-sm"
            />
            <button
              type="button"
              onClick={() => void handleCreateDraft()}
              disabled={busyAction === 'create_draft'}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#D97706] px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
            >
              <ShieldCheck className="h-4 w-4" />
              Run Brand Guardian & Save Draft
            </button>
          </div>

          <div className="rounded-xl border border-[#3E2723]/15 bg-white p-5">
            <h3 className="mb-3 text-base font-semibold">Content Approval & Publishing Queue</h3>
            <ResponsiveTableContainer ariaLabel="Content approval queue">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#3E2723]/15 text-xs uppercase text-[#3E2723]/65">
                    <th className="py-2 pr-3">Title & Type</th>
                    <th className="py-2 pr-3">Brand Guardian</th>
                    <th className="py-2 pr-3">Lifecycle</th>
                    <th className="py-2 pr-3">Version</th>
                    <th className="py-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#3E2723]/10">
                  {workspace.contentItems.map((item) => (
                    <tr key={item.id}>
                      <td className="py-3 pr-3">
                        <div className="font-medium">{item.title}</div>
                        <div className="text-xs text-[#3E2723]/70">
                          {item.contentType} • {item.language} • {item.targetPlatforms.join(', ')}
                        </div>
                        {item.brandGuardian?.blockingReasons?.length ? (
                          <div className="mt-1 text-xs text-red-700">
                            Blocked: {item.brandGuardian.blockingReasons.join(' | ')}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3 pr-3">
                        <StatusBadge status={item.brandGuardian?.status || 'unchecked'} />
                      </td>
                      <td className="py-3 pr-3">
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="py-3 pr-3 font-mono text-xs">v{item.version}</td>
                      <td className="py-3">
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleContentDecision(item.id, 'approve')}
                            className="rounded border border-emerald-300 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-900 hover:bg-emerald-100"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleContentDecision(item.id, 'reject')}
                            className="rounded border border-red-300 bg-red-50 px-2 py-1 text-xs font-medium text-red-900 hover:bg-red-100"
                          >
                            Reject
                          </button>
                          {(item.status === 'approved' || item.status === 'scheduled') && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleQueueOutbox(item.id, true)}
                                className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100"
                              >
                                Queue Dry-Run
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleQueueOutbox(item.id, false)}
                                className="rounded border border-[#3E2723]/30 bg-[#FFF8E7] px-2 py-1 text-xs font-medium hover:bg-amber-100"
                              >
                                Queue Make Live
                              </button>
                              {(item.contentType === 'blog_post' || item.contentType === 'landing_copy') && (
                                <button
                                  type="button"
                                  onClick={() => void handlePublishWebsite(item.id)}
                                  className="rounded border border-emerald-400 bg-emerald-600 px-2 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                                >
                                  Sync Website
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {workspace.contentItems.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-xs text-[#3E2723]/65">
                        No content drafts yet. Generate via AI Skills or compose a draft above.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          </div>
        </div>
      )}

      {/* TAB 4: CALENDAR AND CAMPAIGNS (IST WORKFLOW SCHEDULE) */}
      {activeTab === 'calendar_campaigns' && workspace && (
        <div className="rounded-xl border border-[#3E2723]/15 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-base font-semibold">
                <Calendar className="h-4 w-4 text-[#D97706]" />
                Automated IST Workflow Schedule ({workspace.schedule.timezone})
              </h3>
              <p className="text-xs text-[#3E2723]/70">
                Opening target: {workspace.brandContext.profile.openingDateIso} ({workspace.brandContext.preLaunchMode ? 'Pre-Launch Countdown Active' : 'Post-Opening Live Mode'})
              </p>
            </div>
          </div>
          <ResponsiveTableContainer ariaLabel="Automated IST schedule table">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#3E2723]/15 text-xs uppercase text-[#3E2723]/65">
                  <th className="py-2 pr-3">Window</th>
                  <th className="py-2 pr-3">Cadence</th>
                  <th className="py-2 pr-3">Mode Scope</th>
                  <th className="py-2 pr-3">Action Summary</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#3E2723]/10">
                {workspace.schedule.slots.map((slot) => (
                  <tr key={slot.slotKey}>
                    <td className="py-2.5 pr-3 font-medium">{slot.label}</td>
                    <td className="py-2.5 pr-3 text-xs font-mono">{slot.cadence}</td>
                    <td className="py-2.5 pr-3 text-xs">{slot.modeScope}</td>
                    <td className="py-2.5 pr-3 text-xs text-[#3E2723]/80">{slot.actionSummary}</td>
                    <td className="py-2.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleScheduleSlot(slot.slotKey, !slot.enabled)}
                        className={`rounded border px-2.5 py-1 text-xs font-medium ${
                          slot.enabled
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                            : 'border-stone-300 bg-stone-100 text-stone-700'
                        }`}
                      >
                        {slot.enabled ? 'Enabled' : 'Paused'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTableContainer>
        </div>
      )}

      {/* TAB 5: CUSTOMER INTELLIGENCE (WHATSAPP ORDER INTELLIGENCE & LOYALTY) */}
      {activeTab === 'customer_intelligence' && workspace && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="rounded-xl border border-[#3E2723]/15 bg-white p-4">
              <div className="text-xs text-[#3E2723]/65">CRM Loyalty Members</div>
              <div className="mt-1 text-2xl font-bold tabular-nums">{workspace.brandContext.loyaltySummary.totalMembers}</div>
            </div>
            <div className="rounded-xl border border-[#3E2723]/15 bg-white p-4">
              <div className="text-xs text-[#3E2723]/65">VIP Guests (5+ visits)</div>
              <div className="mt-1 text-2xl font-bold tabular-nums">{workspace.brandContext.loyaltySummary.vipMembers}</div>
            </div>
            <div className="rounded-xl border border-[#3E2723]/15 bg-white p-4">
              <div className="text-xs text-[#3E2723]/65">Inactive Win-Back Candidates</div>
              <div className="mt-1 text-2xl font-bold tabular-nums">{workspace.brandContext.loyaltySummary.inactiveCandidates}</div>
            </div>
            <div className="rounded-xl border border-[#3E2723]/15 bg-white p-4">
              <div className="text-xs text-[#3E2723]/65">Consented WhatsApp Opt-In</div>
              <div className="mt-1 text-2xl font-bold tabular-nums">{workspace.brandContext.loyaltySummary.consentedWhatsappCount}</div>
            </div>
          </div>

          <div className="rounded-xl border border-[#3E2723]/15 bg-white p-5 space-y-4">
            <h3 className="flex items-center gap-2 text-base font-semibold">
              <MessageSquare className="h-4 w-4 text-[#D97706]" />
              WhatsApp Order Intelligence -&gt; Pending POS Order Intake (EN / TA / Tanglish)
            </h3>
            <p className="text-xs text-[#3E2723]/75">
              Validates extracted items strictly against live Firebase POS menu &amp; stock availability (`pbosMenuCatalog`), blocks sold-out or expired offers, and deduplicates repeat messages.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={waCustomerName}
                onChange={(e) => setWaCustomerName(e.target.value)}
                placeholder="Customer Name"
                className="rounded-lg border border-[#3E2723]/20 px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={waCustomerPhone}
                onChange={(e) => setWaCustomerPhone(e.target.value)}
                placeholder="Customer Phone"
                className="rounded-lg border border-[#3E2723]/20 px-3 py-2 text-sm"
              />
            </div>
            <textarea
              rows={2}
              value={waMessageText}
              onChange={(e) => setWaMessageText(e.target.value)}
              placeholder="Paste incoming customer WhatsApp order message (EN / TA / Tanglish)..."
              className="w-full rounded-lg border border-[#3E2723]/20 p-2.5 text-sm"
            />
            <button
              type="button"
              onClick={() => void handleWhatsappOrderExtract()}
              disabled={busyAction === 'wa_extract' || !waMessageText.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#3E2723] px-4 py-2 text-xs font-semibold text-[#FFF8E7] hover:bg-[#3E2723]/90 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              Extract &amp; Validate Against Live POS Menu
            </button>
            {waOrderResult && (
              <pre className="max-h-60 overflow-auto rounded-lg border border-[#3E2723]/15 bg-[#FFF8E7]/60 p-3 font-mono text-xs">
                {JSON.stringify(waOrderResult, null, 2)}
              </pre>
            )}
          </div>
        </div>
      )}

      {/* TAB 6: GROWTH INTELLIGENCE */}
      {activeTab === 'growth_intelligence' && workspace && (
        <div className="rounded-xl border border-[#3E2723]/15 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-base font-semibold">
                <Globe className="h-4 w-4 text-[#D97706]" />
                Website Content Bridge, Local SEO &amp; GEO Readiness
              </h3>
              <p className="text-xs text-[#3E2723]/75">
                Approved blog &amp; landing copy syncs safely into Firebase without modifying POS prices, inventory, or unrelated storefront pages.
              </p>
            </div>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('seo_geo', 'digital_growth')}
                className="rounded-lg border border-[#3E2723]/20 bg-[#FFF8E7] px-3 py-1.5 text-xs font-medium hover:bg-amber-100"
              >
                Open 19-Discipline Digital Growth Hub
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-lg border border-[#3E2723]/15 bg-[#FFF8E7]/40 p-4">
              <div className="text-xs font-semibold uppercase text-[#3E2723]/65">Live POS Menu Items Available to Promote</div>
              <div className="mt-2 space-y-1 text-sm">
                {workspace.brandContext.availableMenuItems.slice(0, 6).map((item) => (
                  <div key={item.sku} className="flex justify-between">
                    <span>{item.name} ({item.tamilName})</span>
                    <span className="font-mono tabular-nums">₹{item.priceInr}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-lg border border-[#3E2723]/15 bg-[#FFF8E7]/40 p-4">
              <div className="text-xs font-semibold uppercase text-[#3E2723]/65">Excluded Sold-Out POS Items</div>
              <div className="mt-2 text-sm text-[#3E2723]/80">
                {workspace.brandContext.unavailableMenuItems.length === 0
                  ? 'All live POS catalog items are currently in stock.'
                  : workspace.brandContext.unavailableMenuItems.map((m) => m.name).join(', ')}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: ANALYTICS (ZERO FABRICATION) */}
      {activeTab === 'analytics' && workspace && (
        <div className="rounded-xl border border-[#3E2723]/15 bg-white p-5 space-y-4">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-[#D97706]" />
            <h3 className="text-base font-semibold">Observed Performance Analytics</h3>
            <StatusBadge status={workspace.analytics.dataStatus} />
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
            {workspace.analytics.attributionNotice}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="rounded-lg border border-[#3E2723]/15 p-4">
              <div className="text-xs text-[#3E2723]/65">Observed Impressions</div>
              <div className="mt-1 text-xl font-bold tabular-nums">
                {workspace.analytics.observedImpressions !== null ? workspace.analytics.observedImpressions : 'Not Connected / Null'}
              </div>
            </div>
            <div className="rounded-lg border border-[#3E2723]/15 p-4">
              <div className="text-xs text-[#3E2723]/65">Observed Engagements</div>
              <div className="mt-1 text-xl font-bold tabular-nums">
                {workspace.analytics.observedEngagements !== null ? workspace.analytics.observedEngagements : 'Not Connected / Null'}
              </div>
            </div>
            <div className="rounded-lg border border-[#3E2723]/15 p-4">
              <div className="text-xs text-[#3E2723]/65">Confirmed Outbox Publishes</div>
              <div className="mt-1 text-xl font-bold tabular-nums">{workspace.analytics.confirmedPostsPublished}</div>
            </div>
            <div className="rounded-lg border border-[#3E2723]/15 p-4">
              <div className="text-xs text-[#3E2723]/65">Confirmed Attribution Revenue</div>
              <div className="mt-1 text-xl font-bold tabular-nums">
                {workspace.analytics.confirmedAttributionRevenueInr !== null
                  ? `₹${workspace.analytics.confirmedAttributionRevenueInr}`
                  : 'Unverified (Null)'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 8: AUTOMATION (10 MAKE SCENARIOS + PERSISTENT OUTBOX) */}
      {activeTab === 'automation' && workspace && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#3E2723]/15 bg-white p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-base font-semibold">
                <Activity className="h-4 w-4 text-[#D97706]" />
                Persistent Transactional Outbox &amp; Delivery Reconciliation
              </h3>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('automations', 'make_automation')}
                  className="rounded-lg border border-[#3E2723]/20 bg-[#FFF8E7] px-3 py-1.5 text-xs font-medium hover:bg-amber-100"
                >
                  Open Make.com Webhook Settings
                </button>
              )}
            </div>
            <ResponsiveTableContainer ariaLabel="Transactional outbox jobs table">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#3E2723]/15 text-xs uppercase text-[#3E2723]/65">
                    <th className="py-2 pr-3">Job &amp; Scenario</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Attempts</th>
                    <th className="py-2 pr-3">Error / Post IDs</th>
                    <th className="py-2">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#3E2723]/10">
                  {workspace.outboxJobs.map((job) => (
                    <tr key={job.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-mono text-xs font-medium">{job.id}</div>
                        <div className="text-xs text-[#3E2723]/70">
                          {job.scenarioKey} • {job.dryRun ? 'DRY RUN' : 'LIVE'} • {job.targetPlatforms.join(', ')}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <StatusBadge status={job.status} />
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs tabular-nums">
                        {job.attempts} / {job.maxAttempts}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-[#3E2723]/75">
                        {job.lastError || JSON.stringify(job.externalPostIds)}
                      </td>
                      <td className="py-2.5">
                        <div className="flex flex-wrap gap-1.5">
                          {(job.status === 'queued' || job.status === 'retry_scheduled' || job.status === 'config_required') && (
                            <button
                              type="button"
                              onClick={() => void handleOutboxAction(job.id, 'dispatch')}
                              className="rounded border border-[#3E2723]/25 bg-[#FFF8E7] px-2 py-1 text-xs font-medium hover:bg-amber-100"
                            >
                              Dispatch
                            </button>
                          )}
                          {job.status === 'unknown_delivery_status' && (
                            <button
                              type="button"
                              onClick={() => void handleOutboxAction(job.id, 'reconcile')}
                              className="rounded border border-amber-400 bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-950"
                            >
                              Reconcile Status
                            </button>
                          )}
                          {job.status !== 'published' && job.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => void handleOutboxAction(job.id, 'cancel')}
                              className="rounded border border-red-300 bg-red-50 px-2 py-1 text-xs font-medium text-red-900"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {workspace.outboxJobs.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-xs text-[#3E2723]/65">
                        Outbox queue empty. Approve a draft in Content Studio and click Queue.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          </div>

          <div className="rounded-xl border border-[#3E2723]/15 bg-white p-5">
            <h3 className="mb-3 text-base font-semibold">10 Importable Make.com Scenario Blueprints</h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {workspace.makeBlueprints.scenarios.map((sc) => (
                <div key={sc.key} className="rounded-lg border border-[#3E2723]/15 bg-[#FFF8E7]/40 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-sm font-semibold">{sc.name}</div>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(JSON.stringify(sc.blueprint, null, 2));
                        setNoticeMsg(`Copied blueprint JSON for '${sc.name}'.`);
                      }}
                      className="inline-flex items-center gap-1 rounded border border-[#3E2723]/20 bg-white px-2 py-1 text-[11px] font-medium hover:bg-amber-50"
                    >
                      <ClipboardCopy className="h-3 w-3" />
                      Copy JSON
                    </button>
                  </div>
                  <div className="mt-1 text-xs text-[#3E2723]/75">Trigger: {sc.trigger}</div>
                  <div className="text-xs text-[#3E2723]/75">Destination: {sc.destination}</div>
                  <div className="mt-1 text-[11px] text-amber-900">{sc.freePlanNote}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 9: SETTINGS (BRAND KNOWLEDGE & CREDENTIAL CHECKLIST) */}
      {activeTab === 'settings' && workspace && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7 rounded-xl border border-[#3E2723]/15 bg-white p-5 space-y-4">
            <h3 className="flex items-center gap-2 text-base font-semibold">
              <SettingsIcon className="h-4 w-4 text-[#D97706]" />
              Paanagam Café Valayapatty Brand Knowledge Profile
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[#3E2723]/70">Official Contact Phone</label>
                <input
                  type="text"
                  value={brandPhone}
                  onChange={(e) => setBrandPhone(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#3E2723]/20 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3E2723]/70">Opening Hours (IST)</label>
                <input
                  type="text"
                  value={brandHours}
                  onChange={(e) => setBrandHours(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#3E2723]/20 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E2723]/70">Tamil Tagline</label>
              <input
                type="text"
                value={brandTagline}
                onChange={(e) => setBrandTagline(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#3E2723]/20 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E2723]/70">Brand Voice &amp; Compliance Rules</label>
              <textarea
                rows={3}
                value={brandTone}
                onChange={(e) => setBrandTone(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#3E2723]/20 p-2.5 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleSaveBrandProfile()}
              disabled={busyAction === 'save_brand'}
              className="rounded-lg bg-[#3E2723] px-4 py-2 text-xs font-semibold text-[#FFF8E7] hover:bg-[#3E2723]/90"
            >
              Save Brand Knowledge to Firebase
            </button>
          </div>

          <div className="lg:col-span-5 rounded-xl border border-[#3E2723]/15 bg-white p-5 space-y-3">
            <h3 className="flex items-center gap-2 text-base font-semibold">
              <ShieldAlert className="h-4 w-4 text-[#D97706]" />
              Connected Integrations (Server-Side Secrets Masked)
            </h3>
            {Object.entries(workspace.integrations).map(([key, val]) => (
              <div key={key} className="flex items-center justify-between rounded-lg border border-[#3E2723]/10 bg-[#FFF8E7]/40 px-3 py-2">
                <span className="text-sm font-medium capitalize">{key}</span>
                <StatusBadge status={val.status} />
              </div>
            ))}
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="mb-1 inline h-3.5 w-3.5 mr-1" />
              API keys &amp; OAuth secrets remain strictly in server-side Cloud Run / encrypted Firebase vault and are never exposed to browser JS.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
