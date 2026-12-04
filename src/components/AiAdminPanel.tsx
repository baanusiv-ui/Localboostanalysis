import React, { useEffect, useState } from 'react';
import {
  apiRequest,
  type AiAdminStateResponse,
  type AiProviderHealthItem,
  type AiTaskCatalogItem,
  type AiTaskType,
  type FreeModelStatusInfo,
  type OpenRouterModelOption,
  type RtcfModelAvailabilityReport,
} from '../lib/api';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Layers,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import { ResponsiveTableContainer } from './ResponsiveTableContainer';

const DEFAULT_FREE_MODEL = 'openrouter/free';

function isFreeModelId(modelId: string): boolean {
  const normalized = String(modelId || '').trim().toLowerCase();
  return normalized === 'openrouter/free' || normalized.endsWith(':free');
}

const DEFAULT_TASK_CATALOG: AiTaskCatalogItem[] = [
  {
    code: 'A',
    taskType: 'caption_generation',
    label: 'Caption generation',
    description: 'Tamil-first social media captions, hooks, hashtags, and CTAs',
    recommendedOpenRouterModel: DEFAULT_FREE_MODEL,
  },
  {
    code: 'B',
    taskType: 'tamil_english_content',
    label: 'Tamil & English content & translations',
    description: 'Bilingual Tamil-first copy, English translations, and Growth Consultant responses',
    recommendedOpenRouterModel: DEFAULT_FREE_MODEL,
  },
  {
    code: 'C',
    taskType: 'review_analysis',
    label: 'Customer review analysis',
    description: 'Google & platform review sentiment, response drafting, and classification',
    recommendedOpenRouterModel: DEFAULT_FREE_MODEL,
  },
  {
    code: 'D',
    taskType: 'feedback_intelligence',
    label: 'Customer feedback intelligence',
    description: 'Aggregated review and guest feedback theme synthesis',
    recommendedOpenRouterModel: DEFAULT_FREE_MODEL,
  },
  {
    code: 'E',
    taskType: 'pain_point_identification',
    label: 'Customer pain-point identification',
    description: 'Recurring operational complaints and blocked deceptive claims',
    recommendedOpenRouterModel: DEFAULT_FREE_MODEL,
  },
  {
    code: 'F',
    taskType: 'daily_random_campaign',
    label: 'Daily random marketing campaigns',
    description: 'Weighted random dish selection and daily bilingual campaign copy',
    recommendedOpenRouterModel: DEFAULT_FREE_MODEL,
  },
  {
    code: 'G',
    taskType: 'menu_campaign_generation',
    label: 'Menu & marketing intelligence',
    description: 'Menu engineering angles, combo opportunities, and campaign strategies',
    recommendedOpenRouterModel: DEFAULT_FREE_MODEL,
  },
  {
    code: 'H',
    taskType: 'competitor_analysis',
    label: 'Competitor analysis',
    description: 'Local neighbourhood positioning and competitor benchmarking',
    recommendedOpenRouterModel: DEFAULT_FREE_MODEL,
  },
  {
    code: 'I',
    taskType: 'business_intelligence',
    label: 'Business & CRM intelligence',
    description: 'Executive business recommendations, CRM insights, and SEO keywords',
    recommendedOpenRouterModel: DEFAULT_FREE_MODEL,
  },
  {
    code: 'J',
    taskType: 'financial_intelligence',
    label: 'Financial intelligence',
    description: 'Prime cost, gross margin, BOM variance, and revenue run-rate analysis',
    recommendedOpenRouterModel: DEFAULT_FREE_MODEL,
  },
];

const DEFAULT_OPENROUTER_MODELS: OpenRouterModelOption[] = [
  { id: 'openrouter/free', label: 'OpenRouter Free Models Router (Default Free)', tier: 'free', isFree: true },
  { id: 'meta-llama/llama-3.3-70b-instruct:free', label: 'Meta Llama 3.3 70B Instruct (Free)', tier: 'free', isFree: true },
  { id: 'google/gemma-3-27b-it:free', label: 'Google Gemma 3 27B IT (Free)', tier: 'free', isFree: true },
  { id: 'qwen/qwen3-32b:free', label: 'Qwen 3 32B (Free)', tier: 'free', isFree: true },
  { id: 'mistralai/mistral-small-3.1-24b-instruct:free', label: 'Mistral Small 3.1 24B Instruct (Free)', tier: 'free', isFree: true },
];

export function AiAdminPanel({
  restaurantId,
  userRole,
  onUpdated,
}: {
  restaurantId: number;
  userRole: 'owner' | 'manager' | 'operator';
  onUpdated?: () => Promise<void>;
}) {
  const canConfigure = userRole === 'owner' || userRole === 'manager';
  const [adminState, setAdminState] = useState<AiAdminStateResponse | null>(null);
  const [healthList, setHealthList] = useState<AiProviderHealthItem[]>([]);
  const [liveFreeStatus, setLiveFreeStatus] = useState<FreeModelStatusInfo | null>(null);
  const [healthCheckedAt, setHealthCheckedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [primaryProvider, setPrimaryProvider] = useState<'airouter' | 'openrouter' | 'gemini' | 'openai'>('airouter');
  const [alternateProvider, setAlternateProvider] = useState<'airouter' | 'openrouter' | 'gemini' | 'openai' | 'none'>('none');
  const [airouterModel, setAirouterModel] = useState('');
  const [openrouterModel, setOpenrouterModel] = useState(DEFAULT_FREE_MODEL);
  const [geminiModel, setGeminiModel] = useState('gemini-4-hydrogen');
  const [openaiModel, setOpenaiModel] = useState('gpt-4o-mini');
  const [fallbackEnabled, setFallbackEnabled] = useState(false);
  const [approvePaidFallback, setApprovePaidFallback] = useState(false);
  const [approvePaidModel, setApprovePaidModel] = useState(false);
  const [defaultImageProvider, setDefaultImageProvider] = useState<'openrouter' | 'poyo' | 'gemini'>('openrouter');
  const [defaultImageModel, setDefaultImageModel] = useState('openai/gpt-image-2.6-sunburst');
  const [imageFallbackEnabled, setImageFallbackEnabled] = useState(false);
  const [imageFallbackProvider, setImageFallbackProvider] = useState<'openrouter' | 'poyo' | 'gemini' | 'none'>('none');
  const [refreshingCatalogue, setRefreshingCatalogue] = useState(false);
  const [verifyingRtcfModels, setVerifyingRtcfModels] = useState(false);
  const [rtcfAvailability, setRtcfAvailability] = useState<RtcfModelAvailabilityReport | null>(null);
  const [runningDiag, setRunningDiag] = useState<'text' | 'image' | 'fallback' | 'poyo' | null>(null);
  const [diagResult, setDiagResult] = useState<{ type: string; title: string; output: string; dataUrl?: string; latencyMs?: number; meta?: any } | null>(null);
  const [taskRouting, setTaskRouting] = useState<Record<AiTaskType, string>>({
    caption_generation: DEFAULT_FREE_MODEL,
    tamil_english_content: DEFAULT_FREE_MODEL,
    review_analysis: DEFAULT_FREE_MODEL,
    feedback_intelligence: DEFAULT_FREE_MODEL,
    pain_point_identification: DEFAULT_FREE_MODEL,
    daily_random_campaign: DEFAULT_FREE_MODEL,
    menu_campaign_generation: DEFAULT_FREE_MODEL,
    competitor_analysis: DEFAULT_FREE_MODEL,
    business_intelligence: DEFAULT_FREE_MODEL,
    financial_intelligence: DEFAULT_FREE_MODEL,
  });

  const syncForm = (data: AiAdminStateResponse) => {
    setAdminState(data);
    if (data.freeModelStatus) {
      setLiveFreeStatus(data.freeModelStatus);
    }
    setPrimaryProvider(data.config.primaryProvider || 'airouter');
    setAlternateProvider(data.config.alternateProvider || 'none');
    setAirouterModel(
      data.config.airouterModel ||
        data.availableAIRouterModels?.[0]?.id ||
        data.providers?.airouter?.defaultModel ||
        ''
    );
    const defaultModel = data.config.openrouterModel || DEFAULT_FREE_MODEL;
    setOpenrouterModel(defaultModel);
    setGeminiModel(data.config.geminiModel || 'gemini-4-hydrogen');
    setOpenaiModel(data.config.openaiModel || 'gpt-4o-mini');
    setFallbackEnabled(Boolean(data.config.fallbackEnabled));
    setApprovePaidFallback(Boolean(data.config.approvePaidFallback));
    setDefaultImageProvider(data.config.defaultImageProvider || 'openrouter');
    setDefaultImageModel(data.config.defaultImageModel || 'openai/gpt-image-2.6-sunburst');
    setImageFallbackEnabled(Boolean(data.config.imageFallbackEnabled));
    setImageFallbackProvider(data.config.imageFallbackProvider || 'none');
    const incomingTasks = data.config.taskRouting || ({} as Record<AiTaskType, string>);
    setTaskRouting({
      caption_generation: incomingTasks.caption_generation || defaultModel,
      tamil_english_content: incomingTasks.tamil_english_content || defaultModel,
      review_analysis: incomingTasks.review_analysis || defaultModel,
      feedback_intelligence: incomingTasks.feedback_intelligence || defaultModel,
      pain_point_identification: incomingTasks.pain_point_identification || defaultModel,
      daily_random_campaign: incomingTasks.daily_random_campaign || defaultModel,
      menu_campaign_generation: incomingTasks.menu_campaign_generation || defaultModel,
      competitor_analysis: incomingTasks.competitor_analysis || defaultModel,
      business_intelligence: incomingTasks.business_intelligence || defaultModel,
      financial_intelligence: incomingTasks.financial_intelligence || defaultModel,
    });
  };

  const loadState = async () => {
    if (!canConfigure) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await apiRequest<AiAdminStateResponse>(
        `/api/v1/restaurants/${restaurantId}/ai-admin`
      );
      syncForm(data);
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Unable to load central AI provider configuration.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadState();
  }, [restaurantId, canConfigure]);

  const handleDefaultOpenRouterModelChange = (nextModel: string) => {
    const prevModel = openrouterModel;
    setOpenrouterModel(nextModel);
    setTaskRouting((prev) => {
      const updated = { ...prev };
      (Object.keys(updated) as AiTaskType[]).forEach((key) => {
        if (!updated[key] || updated[key] === prevModel) {
          updated[key] = nextModel;
        }
      });
      return updated;
    });
  };

  const hasPaidModelSelected =
    primaryProvider === 'openrouter' &&
    (!isFreeModelId(openrouterModel) ||
      Object.values(taskRouting).some((m) => m && !isFreeModelId(m)));

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canConfigure) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ config: AiAdminStateResponse['config'] }>(
        `/api/v1/restaurants/${restaurantId}/ai-admin/config`,
        {
          method: 'PUT',
          body: JSON.stringify({
            primaryProvider,
            alternateProvider,
            airouterModel: airouterModel.trim(),
            openrouterModel: openrouterModel.trim(),
            geminiModel: geminiModel.trim(),
            openaiModel: openaiModel.trim(),
            fallbackEnabled,
            approvePaidFallback,
            defaultImageProvider,
            defaultImageModel: defaultImageModel.trim(),
            imageFallbackEnabled,
            imageFallbackProvider,
            taskRouting,
            approvePaidModel,
          }),
        }
      );
      await loadState();
      await onUpdated?.();
      setFeedback({
        type: 'ok',
        text: `Saved Paanagam AI Gateway configuration (Primary: ${res.config.primaryProvider.toUpperCase()} · Image Engine: ${res.config.defaultImageProvider?.toUpperCase()} · Fallback: ${res.config.fallbackEnabled ? res.config.alternateProvider.toUpperCase() : 'DISABLED'}).`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Failed to update AI provider configuration.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRefreshCatalogue = async () => {
    if (!canConfigure) return;
    setRefreshingCatalogue(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        success: boolean;
        totalDiscovered: number;
        models: OpenRouterModelOption[];
        airouter?: { totalDiscovered: number; keyStatus: string; error: string | null };
      }>(
        `/api/v1/restaurants/${restaurantId}/ai-admin/models/refresh`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      await loadState();
      setFeedback({
        type: 'ok',
        text: `Refreshed live models (AIRouter: ${res.airouter?.totalDiscovered ?? 0} [${res.airouter?.keyStatus || 'checked'}] · OpenRouter: ${res.totalDiscovered}).`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Failed to refresh AI model catalogue.',
      });
    } finally {
      setRefreshingCatalogue(false);
    }
  };

  const handleTestText = async () => {
    setRunningDiag('text');
    setDiagResult(null);
    try {
      const res = await apiRequest<{ success: boolean; provider: string; model: string; output: string; latencyMs: number; tokensUsed: number }>(
        `/api/v1/restaurants/${restaurantId}/ai-admin/test-text`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setDiagResult({
        type: 'text',
        title: `Test Text Generation (${res.provider.toUpperCase()} · ${res.model})`,
        output: res.output,
        latencyMs: res.latencyMs,
        meta: { tokensUsed: res.tokensUsed },
      });
    } catch (err: any) {
      setDiagResult({
        type: 'text',
        title: 'Test Text Generation Failed',
        output: err?.message || 'Diagnostic text generation request failed.',
      });
    } finally {
      setRunningDiag(null);
    }
  };

  const handleTestImage = async () => {
    setRunningDiag('image');
    setDiagResult(null);
    try {
      const res = await apiRequest<{ success: boolean; provider: string; model: string; promptUsed: string; dataUrl: string; generationTimeMs: number; estimatedCostUsd: number }>(
        `/api/v1/restaurants/${restaurantId}/ai-admin/test-image`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setDiagResult({
        type: 'image',
        title: `Test Image Generation (${res.provider.toUpperCase()} · ${res.model})`,
        output: `Prompt: ${res.promptUsed} (Cost: $${res.estimatedCostUsd ?? 0})`,
        dataUrl: res.dataUrl,
        latencyMs: res.generationTimeMs,
      });
    } catch (err: any) {
      setDiagResult({
        type: 'image',
        title: 'Test Image Generation Failed',
        output: err?.message || 'Diagnostic image generation request failed.',
      });
    } finally {
      setRunningDiag(null);
    }
  };

  const handleTestFallback = async () => {
    setRunningDiag('fallback');
    setDiagResult(null);
    try {
      const res = await apiRequest<{ success: boolean; primaryProvider: string; fallbackProvider: string; modelUsed: string; output: string; latencyMs: number }>(
        `/api/v1/restaurants/${restaurantId}/ai-admin/test-fallback`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setDiagResult({
        type: 'fallback',
        title: `Test Gemini Fallback (${res.fallbackProvider.toUpperCase()} · ${res.modelUsed})`,
        output: res.output,
        latencyMs: res.latencyMs,
      });
    } catch (err: any) {
      setDiagResult({
        type: 'fallback',
        title: 'Test Gemini Fallback Failed / Blocked',
        output: err?.message || 'Gemini fallback test failed or disabled by policy consent.',
      });
    } finally {
      setRunningDiag(null);
    }
  };

  const handleTestPoyo = async () => {
    setRunningDiag('poyo');
    setDiagResult(null);
    try {
      const res = await apiRequest<{ success: boolean; provider: string; model: string; poyoTaskId: string; dataUrl: string; generationTimeMs: number }>(
        `/api/v1/restaurants/${restaurantId}/ai-admin/test-poyo`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setDiagResult({
        type: 'poyo',
        title: `Test PoYo Image Intelligence (${res.model})`,
        output: `Task ID: ${res.poyoTaskId}`,
        dataUrl: res.dataUrl,
        latencyMs: res.generationTimeMs,
      });
    } catch (err: any) {
      setDiagResult({
        type: 'poyo',
        title: 'Test PoYo Failed',
        output: err?.message || 'PoYo test generation failed.',
      });
    } finally {
      setRunningDiag(null);
    }
  };

  const handleResetConfig = async () => {
    if (!canConfigure) return;
    setResetting(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ config: AiAdminStateResponse['config'] }>(
        `/api/v1/restaurants/${restaurantId}/ai-admin/reset`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        }
      );
      setApprovePaidModel(false);
      await loadState();
      await onUpdated?.();
      setFeedback({
        type: 'ok',
        text: `Reset AI configuration to free-tier defaults (Primary: ${res.config.primaryProvider.toUpperCase()}, Default Model: ${res.config.openrouterModel}).`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Failed to reset AI provider configuration.',
      });
    } finally {
      setResetting(false);
    }
  };

  const handleLiveHealthCheck = async (targetProvider?: 'airouter' | 'openrouter' | 'gemini' | 'openai') => {
    if (!canConfigure) return;
    setCheckingHealth(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        checkedAt: string;
        freeModelStatus?: FreeModelStatusInfo;
        providers: AiProviderHealthItem[] | Record<string, AiProviderHealthItem>;
      }>(`/api/v1/restaurants/${restaurantId}/ai-admin/health-check`, {
        method: 'POST',
        body: JSON.stringify(
          targetProvider
            ? {
                provider: targetProvider,
                model:
                  targetProvider === 'airouter'
                    ? airouterModel.trim() || undefined
                    : targetProvider === 'openrouter'
                      ? openrouterModel.trim()
                      : targetProvider === 'gemini'
                        ? geminiModel.trim()
                        : openaiModel.trim(),
              }
            : {}
        ),
      });
      const list = Array.isArray(res.providers)
        ? res.providers
        : Object.values(res.providers || {});
      setHealthList(list);
      setHealthCheckedAt(res.checkedAt);
      if (res.freeModelStatus) {
        setLiveFreeStatus(res.freeModelStatus);
      }

      const primaryStatus = list.find((h) => h.provider === (targetProvider || primaryProvider));
      if (primaryStatus) {
        setFeedback({
          type: primaryStatus.status === 'healthy' ? 'ok' : 'err',
          text: `Test Connection (${primaryStatus.provider.toUpperCase()} · ${primaryStatus.model}): ${primaryStatus.status.toUpperCase()} — ${primaryStatus.message}`,
        });
      } else {
        setFeedback({
          type: 'ok',
          text: `Provider connection check completed at ${new Date(res.checkedAt).toLocaleTimeString()}.`,
        });
      }
      await loadState();
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Provider connection test failed.',
      });
    } finally {
      setCheckingHealth(false);
    }
  };

  if (!canConfigure) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
          <Cpu className="w-4 h-4 text-blue-700" />
          <span>AI Provider Settings &amp; OpenRouter Free Gateway</span>
        </h2>
        <p className="text-xs text-slate-500 mt-1">
          Central AI provider routing, OpenRouter free-model settings, and connection tests are managed by Owner or Manager roles.
        </p>
      </div>
    );
  }

  const activeModelDisplay =
    primaryProvider === 'airouter'
      ? airouterModel || adminState?.availableAIRouterModels?.[0]?.id || 'Auto (/v1/models)'
      : primaryProvider === 'openrouter'
        ? openrouterModel
        : primaryProvider === 'gemini'
          ? geminiModel
          : openaiModel;

  const activeProviderCred = adminState?.providers?.[primaryProvider];
  const activeLiveHealth = healthList.find((h) => h.provider === primaryProvider);
  const envMode = adminState?.environmentProfile?.environment || adminState?.config?.environment || 'local';
  const freeStatus = liveFreeStatus || adminState?.freeModelStatus;
  const requestCount = adminState?.telemetry?.requestCount ?? adminState?.telemetry?.totalCalls ?? 0;
  const taskCatalog = adminState?.taskCatalog?.length ? adminState.taskCatalog : DEFAULT_TASK_CATALOG;
  const airouterModels = adminState?.availableAIRouterModels || [];
  const modelOptions = adminState?.availableOpenRouterModels?.length
    ? adminState.availableOpenRouterModels
    : DEFAULT_OPENROUTER_MODELS;

  const freeStatusColorClass =
    freeStatus?.status === 'active'
      ? 'text-emerald-700'
      : freeStatus?.status === 'rate_limited' || freeStatus?.status === 'quota_exhausted'
        ? 'text-amber-700'
        : freeStatus?.status === 'unavailable'
          ? 'text-red-700'
          : 'text-slate-700';

  const connectionStatusText = activeLiveHealth
    ? activeLiveHealth.status === 'healthy'
      ? `Connected (${activeLiveHealth.latencyMs ?? 0}ms)`
      : activeLiveHealth.errorCode
        ? `${activeLiveHealth.status.toUpperCase()} · ${activeLiveHealth.errorCode}`
        : activeLiveHealth.status.toUpperCase()
    : primaryProvider === 'airouter'
      ? adminState?.airouterMeta?.keyStatus === 'connected'
        ? 'Connected'
        : adminState?.airouterMeta?.keyStatus === 'invalid'
          ? 'Invalid API Key'
          : 'API Key Missing'
      : activeProviderCred?.configured
        ? 'Key Configured (Run Test)'
        : 'API Key Missing';

  const connectionStatusColorClass = activeLiveHealth
    ? activeLiveHealth.status === 'healthy'
      ? 'text-emerald-700'
      : activeLiveHealth.status === 'degraded'
        ? 'text-amber-700'
        : activeLiveHealth.status === 'unconfigured'
          ? 'text-slate-600'
          : 'text-red-700'
    : activeProviderCred?.configured
      ? 'text-emerald-700'
      : 'text-amber-700';

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-6">
      {/* Header & Primary Test Connection Action */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-slate-900">
            Paanagam Intelligence — AI Provider Gateway
          </h2>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <span>{envMode === 'production' ? 'Production' : 'Development'}</span>
            <span aria-hidden="true">·</span>
            <span>AIRouter ({adminState?.environmentProfile?.airouterBaseUrl || 'https://api.airouter.in/v1'}) + Built-in Gemini</span>
            <span aria-hidden="true">·</span>
            <span>Fallback: {fallbackEnabled && alternateProvider !== 'none' ? alternateProvider.toUpperCase() : 'Disabled'}</span>
            <span aria-hidden="true">·</span>
            <span>Secrets Server-Side Only</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={checkingHealth || loading}
            onClick={() => handleLiveHealthCheck(primaryProvider)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingHealth ? 'animate-spin' : ''}`} />
            <span>{checkingHealth ? 'Testing Connection...' : 'Test Connection'}</span>
          </button>
          <button
            type="button"
            disabled={checkingHealth || loading}
            onClick={() => handleLiveHealthCheck()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap transition-colors"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Probe All</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-md border text-xs flex items-start gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          )}
          <span className="break-words">{feedback.text}</span>
        </div>
      )}

      {/* Diagnostic Actions Toolbar */}
      <div className="flex flex-wrap items-center gap-2 pt-1 pb-2 border-b border-slate-100">
        <span className="text-xs font-semibold text-slate-700 mr-1">Unified Gateway Diagnostics:</span>
        <button
          type="button"
          disabled={runningDiag !== null}
          onClick={handleTestText}
          className="px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 rounded border border-blue-200 cursor-pointer"
        >
          {runningDiag === 'text' ? 'Running Text Test...' : 'Test Text Gen'}
        </button>
        <button
          type="button"
          disabled={runningDiag !== null}
          onClick={handleTestImage}
          className="px-2.5 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 rounded border border-emerald-200 cursor-pointer"
        >
          {runningDiag === 'image' ? 'Generating Sunburst Image...' : 'Test Image (Sunburst)'}
        </button>
        <button
          type="button"
          disabled={runningDiag !== null}
          onClick={handleTestFallback}
          className="px-2.5 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 rounded border border-indigo-200 cursor-pointer"
        >
          {runningDiag === 'fallback' ? 'Testing Fallback...' : 'Test Gemini Fallback'}
        </button>
        <button
          type="button"
          disabled={runningDiag !== null}
          onClick={handleTestPoyo}
          className="px-2.5 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 rounded border border-amber-200 cursor-pointer"
        >
          {runningDiag === 'poyo' ? 'Testing PoYo...' : 'Test PoYo'}
        </button>
        <button
          type="button"
          disabled={refreshingCatalogue}
          onClick={handleRefreshCatalogue}
          className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded border border-slate-300 cursor-pointer"
        >
          {refreshingCatalogue ? 'Refreshing Catalogue...' : 'Refresh Catalogue'}
        </button>
      </div>

      {diagResult && (
        <div className="p-4 rounded-md border border-slate-300 bg-slate-50 space-y-3 text-xs">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <span className="font-semibold text-slate-900 flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-blue-700" />
              <span>{diagResult.title}</span>
            </span>
            <div className="flex items-center gap-2">
              {diagResult.latencyMs && (
                <span className="font-mono tabular-nums text-slate-500">{diagResult.latencyMs} ms</span>
              )}
              <button
                type="button"
                onClick={() => setDiagResult(null)}
                className="text-slate-500 hover:text-slate-800 font-semibold px-1.5 py-0.5 rounded"
              >
                ✕
              </button>
            </div>
          </div>
          {diagResult.dataUrl && (
            <div className="flex justify-center bg-white p-2 border border-slate-200 rounded max-w-sm mx-auto">
              <img
                src={diagResult.dataUrl}
                alt="Diagnostic Test Result"
                className="max-h-60 rounded object-contain shadow-sm"
              />
            </div>
          )}
          <pre className="font-mono text-[11px] text-slate-800 whitespace-pre-wrap bg-white p-3 rounded border border-slate-200 max-h-48 overflow-y-auto">
            {diagResult.output}
          </pre>
        </div>
      )}

      {loading && !adminState ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 py-2">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-14 rounded bg-slate-100 animate-pulse" />
          ))}
        </div>
      ) : adminState ? (
        <>
          {/* Section 6: Core Provider Status Strip (Single-Elevation, Zero-Pill, Tabular Numerals) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-x-4 gap-y-4 border-b border-slate-200 pb-5">
            <div>
              <p className="text-xs text-slate-500">Active Provider</p>
              <p className="text-sm font-semibold text-slate-900 mt-1">
                {primaryProvider === 'airouter'
                  ? 'AIRouter'
                  : primaryProvider === 'openrouter'
                    ? 'OpenRouter'
                    : primaryProvider === 'gemini'
                      ? 'Google Gemini'
                      : 'OpenAI'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Active Model</p>
              <p className="text-xs font-semibold font-mono text-slate-900 mt-1.5 truncate" title={activeModelDisplay}>
                {activeModelDisplay}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Free Model Status</p>
              <p className={`text-xs font-semibold mt-1.5 ${freeStatusColorClass}`}>
                {freeStatus?.label || (isFreeModelId(activeModelDisplay) ? 'Free Tier Active' : 'Paid Model')}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">API Connection</p>
              <p className={`text-xs font-semibold font-mono mt-1.5 ${connectionStatusColorClass}`}>
                {connectionStatusText}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Request Count</p>
              <p className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {requestCount.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Image Generations</p>
              <p className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {(adminState.telemetry.imageGenerationCount ?? 0).toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Avg Latency</p>
              <p className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {adminState.telemetry.avgLatencyMs ?? 0} ms
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Token Usage</p>
              <p className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {adminState.telemetry.totalTokens.toLocaleString()}
                <span className="text-[10px] text-slate-500 ml-1">
                  (${adminState.telemetry.estimatedTotalCostUsd.toFixed(4)})
                </span>
              </p>
            </div>
          </div>

          {/* Free Model Unavailable / Rate-Limit Alert Banner (No Silent Paid Fallback) */}
          {freeStatus &&
            (freeStatus.status === 'rate_limited' ||
              freeStatus.status === 'quota_exhausted' ||
              freeStatus.status === 'unavailable') && (
              <div className="p-3.5 rounded-md border border-amber-200 bg-amber-50 text-xs text-amber-950 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold">
                    {freeStatus.label} — Provider Temporarily Unavailable
                  </p>
                  <p className="text-amber-900">{freeStatus.detail}</p>
                </div>
              </div>
            )}

          {/* Last Successful Request & Last Error Row */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 border-b border-slate-200 pb-5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Last Successful Request</span>
                </span>
                {adminState.telemetry.lastSuccessfulRequest && (
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {new Date(adminState.telemetry.lastSuccessfulRequest.createdAt).toLocaleString()}
                  </span>
                )}
              </div>
              {adminState.telemetry.lastSuccessfulRequest ? (
                <div className="text-xs text-slate-700 space-y-0.5">
                  <p className="font-mono text-[11px] text-slate-900">
                    {adminState.telemetry.lastSuccessfulRequest.provider.toUpperCase()} ·{' '}
                    {adminState.telemetry.lastSuccessfulRequest.model}
                  </p>
                  <p className="text-xs text-slate-600 font-mono tabular-nums">
                    {adminState.telemetry.lastSuccessfulRequest.agentName} ·{' '}
                    {adminState.telemetry.lastSuccessfulRequest.durationMs}ms ·{' '}
                    {adminState.telemetry.lastSuccessfulRequest.tokensUsed} tokens
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  No completed text AI requests recorded yet in this workspace.
                </p>
              )}
            </div>

            <div className="space-y-1.5 md:border-l md:border-slate-200 md:pl-6">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                  <span>Last Error</span>
                </span>
                {adminState.telemetry.lastError && (
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {new Date(adminState.telemetry.lastError.createdAt).toLocaleString()}
                  </span>
                )}
              </div>
              {adminState.telemetry.lastError ? (
                <div className="text-xs text-red-700 space-y-0.5">
                  <p className="font-mono text-[11px]">
                    {adminState.telemetry.lastError.provider.toUpperCase()} ·{' '}
                    {adminState.telemetry.lastError.model} ({adminState.telemetry.lastError.agentName})
                  </p>
                  <p className="text-xs text-red-700 break-words">
                    {adminState.telemetry.lastError.errorMessage}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-emerald-700">
                  No provider errors recorded.
                </p>
              )}
            </div>
          </div>

          {/* Separate Image Generation Confirmation Strip (PoYo Nano Banana & FLUX) */}
          {adminState.imageProvider && (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-200 pb-4 text-xs">
              <div className="flex items-center gap-2 text-slate-800">
                <ImageIcon className="w-4 h-4 text-slate-500 shrink-0" />
                <span className="font-semibold">Separate Image Provider: PoYo Image Intelligence</span>
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span className="text-slate-600">Independent of OpenRouter Text AI</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-slate-600">
                <span>Nano Banana: {adminState.imageProvider.nanoBananaModelId}</span>
                <span aria-hidden="true">·</span>
                <span>FLUX: {adminState.imageProvider.fluxModelId}</span>
                <span aria-hidden="true">·</span>
                <span className={adminState.imageProvider.configured ? 'text-emerald-700 font-semibold' : 'text-slate-500'}>
                  {adminState.imageProvider.configured ? 'POYO_API_KEY Ready' : 'POYO_API_KEY Unconfigured'}
                </span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Provider Adapters & Masked Server Key Status */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <Server className="w-3.5 h-3.5 text-slate-500" />
                  <span>Server Provider Credentials (Masked)</span>
                </h3>
                {healthCheckedAt && (
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    Checked {new Date(healthCheckedAt).toLocaleTimeString()}
                  </span>
                )}
              </div>

              <div className="divide-y divide-slate-200 border-t border-b border-slate-200 text-xs">
                {(['airouter', 'openrouter', 'gemini', 'openai'] as const).map((key) => {
                  const cred = adminState.providers[key];
                  if (!cred) return null;
                  const live = healthList.find((h) => h.provider === key);
                  const providerUsage = adminState.telemetry.byProvider[key] || {
                    calls: 0,
                    tokens: 0,
                    errors: 0,
                    avgLatencyMs: 0,
                  };
                  const roleLabel =
                    primaryProvider === key
                      ? 'Primary'
                      : fallbackEnabled && alternateProvider === key
                        ? 'Fallback'
                        : 'Standby';
                  const providerTitle =
                    key === 'airouter'
                      ? 'AIRouter'
                      : key === 'openrouter'
                        ? 'OpenRouter'
                        : key === 'gemini'
                          ? 'Google Gemini'
                          : 'OpenAI';
                  return (
                    <div key={key} className="py-3 flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-semibold text-slate-900">{providerTitle}</span>
                          <span className="text-slate-400" aria-hidden="true">·</span>
                          <span className={primaryProvider === key ? 'font-medium text-blue-700' : 'text-slate-500'}>
                            {roleLabel}
                          </span>
                          <span className="text-slate-400" aria-hidden="true">·</span>
                          <span className="font-mono text-[11px] text-slate-600 truncate">
                            {cred.defaultModel || 'Select from /v1/models'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 flex items-center gap-1.5">
                          <KeyRound className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>
                            {cred.keyEnvVar}:{' '}
                            <code className="font-mono text-[11px] text-slate-800">
                              {cred.maskedKey || (cred.configured ? '•••••••• (Configured)' : 'Not Configured')}
                            </code>
                          </span>
                        </p>
                        {key === 'airouter' && (
                          <p className="text-[11px] text-slate-500 font-mono truncate">
                            Base URL: {'baseUrl' in cred && cred.baseUrl ? cred.baseUrl : 'https://api.airouter.in/v1'} · Models:{' '}
                            {airouterModels.length}
                          </p>
                        )}
                        {key === 'openrouter' && adminState.environmentProfile && (
                          <p className="text-[11px] text-slate-500 font-mono truncate">
                            POST {adminState.environmentProfile.openrouterBaseUrl}/chat/completions · Referer:{' '}
                            {adminState.environmentProfile.openrouterSiteUrl}
                          </p>
                        )}
                        <p className="text-[11px] font-mono tabular-nums text-slate-500">
                          Requests: {providerUsage.calls} · Tokens: {providerUsage.tokens.toLocaleString()} · Avg:{' '}
                          {providerUsage.avgLatencyMs}ms · Errors: {providerUsage.errors}
                        </p>
                        {live?.message && (
                          <p
                            className={`text-[11px] mt-1 flex items-center gap-1 ${
                              live.status === 'healthy' ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {live.status === 'healthy' ? (
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                            ) : (
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                            )}
                            <span className="break-words">{live.message}</span>
                          </p>
                        )}
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0 flex flex-col items-end gap-1">
                        <span
                          className={`text-[11px] font-semibold ${
                            live
                              ? live.status === 'healthy'
                                ? 'text-emerald-700'
                                : live.status === 'degraded'
                                  ? 'text-amber-700'
                                  : live.status === 'unconfigured'
                                    ? 'text-slate-500'
                                    : 'text-red-700'
                              : key === 'airouter' && adminState.providers.airouter?.keyStatus === 'invalid'
                                ? 'text-red-700'
                                : cred.configured
                                  ? 'text-emerald-700'
                                  : 'text-slate-500'
                          }`}
                        >
                          {live
                            ? live.status.toUpperCase()
                            : key === 'airouter'
                              ? adminState.providers.airouter?.keyStatus === 'connected'
                                ? 'CONNECTED'
                                : adminState.providers.airouter?.keyStatus === 'invalid'
                                  ? 'INVALID'
                                  : 'MISSING'
                              : cred.configured
                                ? 'CONFIGURED'
                                : 'MISSING'}
                        </span>
                        {live && live.latencyMs !== null && (
                          <span className="text-[11px] text-slate-500">{live.latencyMs} ms</span>
                        )}
                        <button
                          type="button"
                          disabled={checkingHealth}
                          onClick={() => handleLiveHealthCheck(key)}
                          className="text-[11px] font-sans font-medium text-blue-700 hover:underline cursor-pointer disabled:opacity-50"
                        >
                          Test {providerTitle}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {adminState.environmentProfile && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 font-mono tabular-nums">
                  <span className="flex items-center gap-1">
                    <Globe className="w-3 h-3 text-slate-400" />
                    X-Title: {adminState.environmentProfile.openrouterAppName}
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3 text-slate-400" />
                    Timeout: {adminState.environmentProfile.requestTimeoutMs}ms · Temp:{' '}
                    {adminState.environmentProfile.temperature} · MaxTokens:{' '}
                    {adminState.environmentProfile.maxTokens}
                  </span>
                </div>
              )}
            </div>

            {/* Provider Routing & Safe Free-Model Configuration Form */}
            <form onSubmit={handleSaveConfig} className="space-y-3 lg:border-l lg:border-slate-200 lg:pl-6">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-slate-500" />
                  <span>Provider &amp; Free-Model Policy</span>
                </h3>
                <span className="text-[11px] font-mono text-slate-500">
                  Fallback: {fallbackEnabled ? alternateProvider.toUpperCase() : 'NONE'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Active Primary Provider
                  </label>
                  <select
                    disabled={saving || resetting}
                    value={primaryProvider}
                    onChange={(e) =>
                      setPrimaryProvider(e.target.value as 'airouter' | 'openrouter' | 'gemini' | 'openai')
                    }
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-md bg-white"
                  >
                    <option value="airouter">AIRouter (https://api.airouter.in/v1)</option>
                    <option value="gemini">Google Gemini Direct</option>
                    <option value="openrouter">OpenRouter</option>
                    <option value="openai">OpenAI Direct</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Fallback Provider
                  </label>
                  <select
                    disabled={saving || resetting}
                    value={alternateProvider}
                    onChange={(e) => {
                      const val = e.target.value as 'airouter' | 'openrouter' | 'gemini' | 'openai' | 'none';
                      setAlternateProvider(val);
                      if (val === 'none') setFallbackEnabled(false);
                    }}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-md bg-white"
                  >
                    <option value="none">None (Disabled)</option>
                    {primaryProvider !== 'airouter' && (
                      <option value="airouter">AIRouter (Fallback)</option>
                    )}
                    {primaryProvider !== 'gemini' && (
                      <option value="gemini">Google Gemini (Built-in Fallback)</option>
                    )}
                    {primaryProvider !== 'openai' && (
                      <option value="openai">OpenAI (Only if funded)</option>
                    )}
                    {primaryProvider !== 'openrouter' && (
                      <option value="openrouter">OpenRouter (Fallback)</option>
                    )}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    AIRouter Text Model (Dynamic from GET /v1/models)
                  </label>
                  <select
                    disabled={saving || resetting || airouterModels.length === 0}
                    value={airouterModel}
                    onChange={(e) => setAirouterModel(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-md bg-white text-xs font-mono disabled:opacity-60"
                  >
                    {airouterModels.length === 0 ? (
                      <option value="">
                        {adminState.providers.airouter?.keyStatus === 'missing'
                          ? 'Configure AIROUTER_API_KEY on server to load models'
                          : 'Click Refresh Catalogue to load AIRouter /v1/models'}
                      </option>
                    ) : (
                      airouterModels.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.id}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    OpenRouter Default Model (OPENROUTER_DEFAULT_MODEL)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      disabled={saving || resetting}
                      value={
                        modelOptions.some((m) => m.id === openrouterModel)
                          ? openrouterModel
                          : '__custom__'
                      }
                      onChange={(e) => {
                        if (e.target.value !== '__custom__') {
                          handleDefaultOpenRouterModelChange(e.target.value);
                        }
                      }}
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-md bg-white text-xs"
                    >
                      {modelOptions.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                      <option value="__custom__">Custom OpenRouter Model ID...</option>
                    </select>
                    <input
                      type="text"
                      disabled={saving || resetting}
                      value={openrouterModel}
                      onChange={(e) => handleDefaultOpenRouterModelChange(e.target.value)}
                      placeholder="openrouter/free"
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-md font-mono text-[11px]"
                    />
                  </div>
                </div>
              </div>

              {hasPaidModelSelected && (
                <label className="flex items-start gap-2 p-2.5 rounded-md border border-amber-200 bg-amber-50 text-xs text-amber-950 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={approvePaidModel}
                    onChange={(e) => setApprovePaidModel(e.target.checked)}
                    className="mt-0.5 rounded border-amber-400 text-amber-700"
                  />
                  <span>
                    I explicitly approve using a paid OpenRouter model instead of the free tier (
                    <code className="font-mono">openrouter/free</code>).
                  </span>
                </label>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={saving || resetting || alternateProvider === 'none'}
                    checked={fallbackEnabled}
                    onChange={(e) => setFallbackEnabled(e.target.checked)}
                    className="rounded border-slate-300 text-blue-700 disabled:opacity-40"
                  />
                  <span>Enable explicit alternate provider fallback</span>
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={saving || resetting}
                    onClick={handleResetConfig}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{resetting ? 'Resetting...' : 'Reset to Free Default'}</span>
                  </button>
                  <button
                    type="submit"
                    disabled={saving || resetting || (hasPaidModelSelected && !approvePaidModel)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{saving ? 'Saving...' : 'Save Configuration'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>

          {/* 10-Task AI Model Routing Table (Tasks A through J) */}
          <div className="border-t border-slate-200 pt-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-blue-700" />
                  <span>Text Intelligence Task Routing (All Tasks Routed via OpenRouter)</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Every text intelligence workflow defaults to <code className="font-mono">openrouter/free</code>. Click &ldquo;Save Configuration&rdquo; after changes.
                </p>
              </div>
              <button
                type="button"
                disabled={saving || resetting}
                onClick={() => {
                  const next: Record<AiTaskType, string> = { ...taskRouting };
                  taskCatalog.forEach((t) => {
                    next[t.taskType] = openrouterModel;
                  });
                  setTaskRouting(next);
                }}
                className="text-xs font-medium text-blue-700 hover:underline cursor-pointer self-start sm:self-auto whitespace-nowrap"
              >
                Apply {openrouterModel} to All Tasks
              </button>
            </div>

            <ResponsiveTableContainer>
              <table className="w-full text-left text-xs">
                <thead className="text-[11px] text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Code</th>
                    <th className="py-2 pr-3 font-medium">AI Task Category</th>
                    <th className="py-2 pr-3 font-medium">Workload Scope</th>
                    <th className="py-2 font-medium">Assigned OpenRouter Model</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {taskCatalog.map((task) => {
                    const currentModel = taskRouting[task.taskType] || openrouterModel;
                    return (
                      <tr key={task.taskType} className="hover:bg-slate-50/70">
                        <td className="py-2 pr-3 font-mono font-semibold text-blue-700">
                          {task.code}
                        </td>
                        <td className="py-2 pr-3 font-medium text-slate-900 whitespace-nowrap">
                          {task.label}
                        </td>
                        <td className="py-2 pr-3 text-[11px] text-slate-500">
                          {task.description}
                        </td>
                        <td className="py-2 min-w-[260px]">
                          <div className="flex items-center gap-1.5">
                            <select
                              disabled={saving || resetting}
                              value={
                                modelOptions.some((m) => m.id === currentModel)
                                  ? currentModel
                                  : '__custom__'
                              }
                              onChange={(e) => {
                                if (e.target.value !== '__custom__') {
                                  setTaskRouting((prev) => ({
                                    ...prev,
                                    [task.taskType]: e.target.value,
                                  }));
                                }
                              }}
                              className="px-2 py-1 border border-slate-300 rounded bg-white text-[11px] font-mono"
                            >
                              {modelOptions.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.id} {m.isFree ? '(free)' : '(paid)'}
                                </option>
                              ))}
                              <option value="__custom__">Custom...</option>
                            </select>
                            <input
                              type="text"
                              disabled={saving || resetting}
                              value={currentModel}
                              onChange={(e) =>
                                setTaskRouting((prev) => ({
                                  ...prev,
                                  [task.taskType]: e.target.value,
                                }))
                              }
                              className="w-40 px-2 py-1 border border-slate-300 rounded font-mono text-[11px]"
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          </div>

          {/* RTCF Unified Google SEO + Meta OpenRouter Configuration */}
          {adminState.rtcfConfig && (
            <div className="border border-slate-200 rounded-md p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-blue-700" />
                    <span>RTCF Unified Google SEO + Meta OpenRouter Configuration</span>
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Strict non-substitution policy: failed RTCF models never silently fall back to Gemini, FLUX, or Nano Banana.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={verifyingRtcfModels}
                  onClick={async () => {
                    setVerifyingRtcfModels(true);
                    setFeedback(null);
                    try {
                      const res = await apiRequest<{ availability: RtcfModelAvailabilityReport }>(
                        `/api/v1/restaurants/${restaurantId}/rtcf/models/verify`,
                        { method: 'POST', body: JSON.stringify({ forceRefresh: true }) }
                      );
                      setRtcfAvailability(res.availability);
                      setFeedback({
                        type: res.availability.allRequestedAvailable ? 'ok' : 'err',
                        text: res.availability.allRequestedAvailable
                          ? `Verified all 3 RTCF OpenRouter models (${res.availability.catalogueSource}).`
                          : 'One or more RTCF models are not currently listed in the live OpenRouter catalogue.',
                      });
                    } catch (err: any) {
                      setFeedback({
                        type: 'err',
                        text: err?.message || 'RTCF model verification failed.',
                      });
                    } finally {
                      setVerifyingRtcfModels(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                  <span>{verifyingRtcfModels ? 'Verifying...' : 'Verify RTCF Models'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs pt-2 border-t border-slate-100">
                <div>
                  <p className="text-[11px] text-slate-500">RTCF Caption Model</p>
                  <p className="font-mono text-slate-900 mt-0.5">{adminState.rtcfConfig.textModel}</p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">RTCF Default Image Model</p>
                  <p className="font-mono text-slate-900 mt-0.5">{adminState.rtcfConfig.imageModel}</p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">RTCF Premium Image Model</p>
                  <p className="font-mono text-slate-900 mt-0.5">{adminState.rtcfConfig.premiumImageModel}</p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Image Spec &amp; Anti-Repetition</p>
                  <p className="font-mono tabular-nums text-slate-900 mt-0.5">
                    {adminState.rtcfConfig.defaultSocialAspectRatio} {adminState.rtcfConfig.imageOutputFormat.toUpperCase()} ({adminState.rtcfConfig.imageQuality}) · {adminState.rtcfConfig.menuRotationDays}d / {adminState.rtcfConfig.contentHistoryDays}d / &lt;{adminState.rtcfConfig.similarityThresholdPct}%
                  </p>
                </div>
              </div>

              {rtcfAvailability && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100">
                  {rtcfAvailability.models.map((m) => (
                    <div key={`${m.role}-${m.modelId}`} className="px-3 py-2 rounded border border-slate-200 bg-slate-50/70 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-slate-900 truncate">{m.modelId}</span>
                        <span className={m.available ? 'text-emerald-700 font-medium' : 'text-rose-700 font-medium'}>
                          {m.available ? 'Available' : 'Unavailable'}
                        </span>
                      </div>
                      <p className="text-slate-600 mt-0.5">{m.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Versioned Prompt Registry */}
          <div className="border border-slate-200 rounded-md p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                <span>Central Versioned Prompt Registry ({adminState.prompts.length})</span>
              </h3>
              <span className="text-[11px] text-slate-500 flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                <span>PII redaction, secret masking &amp; JSON validation enforced</span>
              </span>
            </div>
            <ResponsiveTableContainer scrollClassName="max-h-48 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-[11px] text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-1.5 pr-3 font-medium">Prompt ID</th>
                    <th className="py-1.5 pr-3 font-medium">Module</th>
                    <th className="py-1.5 pr-3 font-medium">Agent</th>
                    <th className="py-1.5 pr-3 font-medium">Version</th>
                    <th className="py-1.5 font-medium">Schema Contract</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {adminState.prompts.map((tpl) => (
                    <tr key={tpl.promptId}>
                      <td className="py-1.5 pr-3 font-mono text-[11px] text-slate-900">{tpl.promptId}</td>
                      <td className="py-1.5 pr-3 text-slate-600">{tpl.moduleId}</td>
                      <td className="py-1.5 pr-3 text-slate-700">{tpl.agentName}</td>
                      <td className="py-1.5 pr-3 font-mono tabular-nums text-slate-600">{tpl.version}</td>
                      <td className="py-1.5 font-mono text-[11px] text-slate-500">{tpl.outputSchemaSummary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          </div>

          {/* Error History & Fallback History */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
            <div className="border border-slate-200 rounded-md p-4 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                <span>Error History ({adminState.telemetry.errorHistory?.length || 0})</span>
              </h3>
              {adminState.telemetry.errorHistory && adminState.telemetry.errorHistory.length > 0 ? (
                <ResponsiveTableContainer scrollClassName="max-h-40 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-[11px] text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-1 pr-2 font-medium">Time</th>
                        <th className="py-1 pr-2 font-medium">Provider / Model</th>
                        <th className="py-1 font-medium">Error</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                      {adminState.telemetry.errorHistory.map((errItem, idx) => (
                        <tr key={idx}>
                          <td className="py-1 pr-2 text-slate-500 whitespace-nowrap">{new Date(errItem.createdAt).toLocaleTimeString()}</td>
                          <td className="py-1 pr-2 text-slate-800 whitespace-nowrap">{errItem.provider}/{errItem.model}</td>
                          <td className="py-1 text-red-700 break-words">{errItem.errorMessage}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ResponsiveTableContainer>
              ) : (
                <p className="text-xs text-slate-500 py-2">No errors recorded in telemetry history.</p>
              )}
            </div>

            <div className="border border-slate-200 rounded-md p-4 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-blue-700" />
                <span>Fallback History ({adminState.telemetry.fallbackHistory?.length || 0})</span>
              </h3>
              {adminState.telemetry.fallbackHistory && adminState.telemetry.fallbackHistory.length > 0 ? (
                <ResponsiveTableContainer scrollClassName="max-h-40 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-[11px] text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-1 pr-2 font-medium">Time</th>
                        <th className="py-1 pr-2 font-medium">Provider / Model</th>
                        <th className="py-1 font-medium">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                      {adminState.telemetry.fallbackHistory.map((fb, idx) => (
                        <tr key={idx}>
                          <td className="py-1 pr-2 text-slate-500 whitespace-nowrap">{new Date(fb.createdAt).toLocaleTimeString()}</td>
                          <td className="py-1 pr-2 text-slate-800 whitespace-nowrap">{fb.provider}/{fb.model}</td>
                          <td className="py-1 text-slate-700 break-words">{fb.fallbackReason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ResponsiveTableContainer>
              ) : (
                <p className="text-xs text-slate-500 py-2">No fallback events triggered yet.</p>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

