import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Moon,
  RefreshCw,
  Sparkles,
  Sun,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { ThemeMode } from '../../hooks/useTheme';
import {
  ConnectionStatusBadge,
  type CanonicalConnectionState,
} from '../ConnectionStatusBadge';

interface AIRouterModelEntry {
  id: string;
  label: string;
  ownedBy?: string;
}

interface PreferencesResponse {
  preferences: {
    theme: 'light' | 'dark';
    aiLanguage: 'bilingual' | 'tamil' | 'english';
    openingDateIso: string | null;
    backupScheduleIst: string;
    autoBackupEnabled: boolean;
    retentionPolicy: { dailyCount: number; weeklyCount: number; monthlyCount: number };
  };
  aiEngine: {
    primaryProvider: 'airouter' | 'gemini' | 'openrouter' | 'openai' | string;
    textModel: string;
    imageModel: string;
    serverSideOnly: boolean;
    baseUrl?: string;
    airouterKeyStatus?: 'connected' | 'missing' | 'invalid';
    airouterModel?: string;
    availableAIRouterModels?: AIRouterModelEntry[];
    airouterFetchedAt?: string;
    airouterError?: string | null;
    canonicalState?: CanonicalConnectionState;
    operationalHealth?: string;
    healthMessage?: string;
    quotaExhausted?: boolean;
    geminiQuotaExhausted?: boolean;
    lastSuccessfulAiRequestAt?: string | null;
    recentFailureCount?: number;
    lastError?: string | null;
  };
}

export function MasterAiPreferencesView({
  restaurantId,
  theme,
  onChangeTheme,
}: {
  restaurantId: number;
  theme: ThemeMode;
  onChangeTheme: (next: ThemeMode) => void;
}) {
  const [aiLanguage, setAiLanguage] = useState<'bilingual' | 'tamil' | 'english'>('bilingual');
  const [openingDateIso, setOpeningDateIso] = useState('');
  const [backupScheduleIst, setBackupScheduleIst] = useState('02:00');
  const [autoBackupEnabled, setAutoBackupEnabled] = useState(true);
  const [dailyCount, setDailyCount] = useState(7);
  const [weeklyCount, setWeeklyCount] = useState(4);
  const [monthlyCount, setMonthlyCount] = useState(12);
  const [aiEngine, setAiEngine] = useState<PreferencesResponse['aiEngine'] | null>(null);
  const [selectedProvider, setSelectedProvider] = useState<'airouter' | 'gemini' | 'openrouter' | 'openai'>('airouter');
  const [selectedAirouterModel, setSelectedAirouterModel] = useState('');
  const [refreshingModels, setRefreshingModels] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    latencyMs?: number | null;
    model?: string | null;
  } | null>(null);
  const [showAdvancedAi, setShowAdvancedAi] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [saveError, setSaveError] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [prefsLoading, setPrefsLoading] = useState(true);

  const loadPrefs = useCallback(async (forceRefreshModels = false) => {
    setPrefsLoading(true);
    setLoadError(false);
    try {
      const qs = forceRefreshModels ? '?refreshModels=1' : '';
      const res = await apiRequest<PreferencesResponse>(
        `/api/v1/restaurants/${restaurantId}/master/preferences${qs}`
      );
      if (res.preferences) {
        setAiLanguage(res.preferences.aiLanguage || 'bilingual');
        setOpeningDateIso(res.preferences.openingDateIso ? res.preferences.openingDateIso.slice(0, 10) : '');
        setBackupScheduleIst(res.preferences.backupScheduleIst || '02:00');
        setAutoBackupEnabled(res.preferences.autoBackupEnabled !== false);
        setDailyCount(res.preferences.retentionPolicy?.dailyCount ?? 7);
        setWeeklyCount(res.preferences.retentionPolicy?.weeklyCount ?? 4);
        setMonthlyCount(res.preferences.retentionPolicy?.monthlyCount ?? 12);
      }
      if (res.aiEngine) {
        setAiEngine(res.aiEngine);
        const prov = res.aiEngine.primaryProvider;
        if (prov === 'airouter' || prov === 'gemini' || prov === 'openrouter' || prov === 'openai') {
          setSelectedProvider(prov);
        }
        if (res.aiEngine.airouterModel) {
          setSelectedAirouterModel(res.aiEngine.airouterModel);
        } else if (res.aiEngine.availableAIRouterModels?.length) {
          setSelectedAirouterModel(res.aiEngine.availableAIRouterModels[0].id);
        }
      }
    } catch {
      setLoadError(true);
    } finally {
      setPrefsLoading(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    void loadPrefs(false);
  }, [loadPrefs]);

  const handleRefreshModels = async () => {
    setRefreshingModels(true);
    setTestResult(null);
    try {
      await loadPrefs(true);
    } finally {
      setRefreshingModels(false);
    }
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setTestResult(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        provider: string;
        keyStatus: 'connected' | 'missing' | 'invalid';
        model: string | null;
        latencyMs: number | null;
        modelsCount: number;
        models?: AIRouterModelEntry[];
        message: string;
        error?: string | null;
      }>(`/api/v1/restaurants/${restaurantId}/master/ai/test-connection`, {
        method: 'POST',
        body: JSON.stringify({
          provider: selectedProvider,
          model: selectedProvider === 'airouter' ? selectedAirouterModel || undefined : undefined,
        }),
      });
      setTestResult({
        ok: res.ok,
        message: res.ok ? res.message : res.error || res.message,
        latencyMs: res.latencyMs,
        model: res.model,
      });
      await loadPrefs(false);
    } catch (err: any) {
      setTestResult({
        ok: false,
        message: err?.message || 'AI connection test failed.',
      });
    } finally {
      setTestingConn(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setSavedMsg(null);
    setSaveError(false);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/master/preferences`, {
        method: 'PUT',
        body: JSON.stringify({
          theme,
          aiLanguage,
          openingDateIso: openingDateIso ? `${openingDateIso}T00:00:00.000Z` : null,
          backupScheduleIst,
          autoBackupEnabled,
          retentionPolicy: { dailyCount, weeklyCount, monthlyCount },
          primaryProvider: selectedProvider,
          airouterModel: selectedAirouterModel,
        }),
      });
      await loadPrefs(false);
      setSavedMsg('AI provider & workspace preferences saved to Paanagam Intelligence.');
    } catch (err: any) {
      setSaveError(true);
      setSavedMsg('Unable to save preferences. Please retry.');
    } finally {
      setSaving(false);
    }
  };

  const airouterKeyStatus = aiEngine?.airouterKeyStatus || 'missing';
  const airouterModels = aiEngine?.availableAIRouterModels || [];
  const airouterStatusLabel =
    airouterKeyStatus === 'connected'
      ? 'Connected'
      : airouterKeyStatus === 'invalid'
        ? 'Invalid'
        : 'Missing';
  const airouterStatusColor =
    airouterKeyStatus === 'connected'
      ? 'text-emerald-700 dark:text-emerald-400'
      : airouterKeyStatus === 'invalid'
        ? 'text-rose-700 dark:text-rose-400'
        : 'text-amber-700 dark:text-amber-400';

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#3B261C] dark:text-[#FFF8E7] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437]" />
              <span>AI Provider Settings &amp; Workspace Preferences</span>
            </h2>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
              Text intelligence (captions, Growth Intelligence, GBP review replies, Daily Briefings, Owner Chat) routes via AIRouter with Built-in Gemini retained for images &amp; fallback.
            </p>
          </div>
          {aiEngine && (
            <ConnectionStatusBadge
              canonicalState={aiEngine.canonicalState}
              legacyState={aiEngine.quotaExhausted ? 'DEGRADED' : 'CONNECTED'}
            />
          )}
        </div>

        {prefsLoading && <p role="status" className="text-xs">Loading AI preferences…</p>}
        {loadError && <div role="alert" className="text-xs text-red-700 dark:text-red-300">Unable to load AI preferences. <button type="button" onClick={()=>void loadPrefs(false)} className="underline">Retry</button></div>}
        {/* AIRouter Provider Configuration */}
        <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/70 dark:bg-[#2C1E17] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                Text AI Provider Configuration (Server-Side Secrets Only)
              </h3>
              <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
                API key <code className="font-mono">AIROUTER_API_KEY</code> is stored exclusively on the server and never exposed in the browser.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={refreshingModels}
                onClick={() => void handleRefreshModels()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#17100C] text-xs font-medium text-[#3B261C] dark:text-[#FFF8E7] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingModels ? 'animate-spin' : ''}`} />
                <span>{refreshingModels ? 'Refreshing...' : 'Refresh Models'}</span>
              </button>
              <button
                type="button"
                disabled={testingConn}
                onClick={() => void handleTestConnection()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[34px] rounded-lg bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{testingConn ? 'Testing...' : 'Test Connection'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
            <label className="block space-y-1">
              <span className="font-medium text-[#3B261C] dark:text-[#FFF8E7]">Provider</span>
              <select
                value={selectedProvider}
                onChange={(e) => setSelectedProvider(e.target.value as any)}
                className="w-full px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#17100C] text-[#3B261C] dark:text-[#FFF8E7]"
              >
                <option value="airouter">AIRouter (Recommended)</option>
                <option value="gemini">Built-in Gemini</option>
                <option value="openrouter">OpenRouter</option>
                <option value="openai">OpenAI</option>
              </select>
            </label>

            <div className="space-y-1">
              <span className="block font-medium text-[#3B261C] dark:text-[#FFF8E7]">Base URL</span>
              <div className="px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white/80 dark:bg-[#17100C] font-mono text-[11px] text-[#6B5142] dark:text-[#D4C2AD] truncate">
                {aiEngine?.baseUrl || 'https://api.airouter.in/v1'}
              </div>
            </div>

            <div className="space-y-1">
              <span className="block font-medium text-[#3B261C] dark:text-[#FFF8E7]">API Key Status</span>
              <div className="px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white/80 dark:bg-[#17100C] flex items-center justify-between gap-2">
                <span className={`font-semibold ${airouterStatusColor}`}>{airouterStatusLabel}</span>
                <span className="font-mono text-[10px] text-[#6B5142] dark:text-[#D4C2AD]">
                  {airouterModels.length} model(s)
                </span>
              </div>
            </div>

            <label className="block space-y-1">
              <span className="font-medium text-[#3B261C] dark:text-[#FFF8E7]">Model (Live /v1/models)</span>
              <select
                value={selectedAirouterModel}
                disabled={selectedProvider !== 'airouter' || airouterModels.length === 0}
                onChange={(e) => setSelectedAirouterModel(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#17100C] font-mono text-[11px] text-[#3B261C] dark:text-[#FFF8E7] disabled:opacity-60"
              >
                {airouterModels.length === 0 ? (
                  <option value="">
                    {airouterKeyStatus === 'missing'
                      ? 'Configure AIROUTER_API_KEY to load models'
                      : 'No models returned by /v1/models'}
                  </option>
                ) : (
                  airouterModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id}
                    </option>
                  ))
                )}
              </select>
            </label>
          </div>

          {testResult && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs flex items-start gap-2 ${
                testResult.ok
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                  : 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5">
                <p className="font-medium">{testResult.message}</p>
                {(testResult.model || testResult.latencyMs !== null) && (
                  <p className="font-mono text-[11px] opacity-80 tabular-nums">
                    {testResult.model ? `Model: ${testResult.model}` : ''}
                    {testResult.model && testResult.latencyMs != null ? ' · ' : ''}
                    {testResult.latencyMs != null ? `Latency: ${testResult.latencyMs}ms` : ''}
                  </p>
                )}
              </div>
            </div>
          )}

          {aiEngine?.airouterError && !testResult && (
            <p className="text-[11px] text-amber-800 dark:text-amber-300">
              {aiEngine.airouterError}
            </p>
          )}
        </div>

        {aiEngine?.quotaExhausted && (
          <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Built-in Gemini Quota / Rate Limit Active</p>
              <p className="mt-0.5">
                {aiEngine.lastError ||
                  'Recent Gemini requests returned HTTP 429 quota exhaustion. Switch Provider to AIRouter or wait for quota reset.'}
              </p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="rounded-lg bg-[#FFF8E7]/70 dark:bg-[#2C1E17] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                Active Engine Summary ({selectedProvider.toUpperCase()})
              </p>
              <button
                type="button"
                onClick={() => setShowAdvancedAi((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#C66A32] dark:text-[#D6A437] cursor-pointer"
              >
                <span>Advanced</span>
                {showAdvancedAi ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>
            <p className="text-[#6B5142] dark:text-[#D4C2AD]">
              Operational Health:{' '}
              <strong className="text-[#3B261C] dark:text-[#FFF8E7]">
                {aiEngine?.operationalHealth || 'Checking...'}
              </strong>
            </p>
            <p className="text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
              Last Successful AI Request:{' '}
              {aiEngine?.lastSuccessfulAiRequestAt
                ? new Date(aiEngine.lastSuccessfulAiRequestAt).toLocaleString()
                : 'No completed run recorded yet'}
            </p>
            {showAdvancedAi && (
              <div className="pt-2 border-t border-[#E8DEC8] dark:border-[#3E2B21] space-y-1 text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                <p>
                  Text &amp; Reasoning: <span className="font-mono">{aiEngine?.textModel || selectedAirouterModel || 'Auto'}</span>
                </p>
                <p>
                  Image Generation: <span className="font-mono">{aiEngine?.imageModel || 'gemini-3.1-flash-lite-image'}</span>
                </p>
                <p>
                  Recent Gemini Failures: <span className="font-mono">{aiEngine?.recentFailureCount ?? 0}</span> · Server-side credentials only.
                </p>
              </div>
            )}
          </div>

          <div className="rounded-lg bg-[#FFF8E7]/70 dark:bg-[#2C1E17] p-3.5 space-y-2">
            <p className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">Appearance Theme</p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onChangeTheme('light')}
                className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg text-xs font-medium cursor-pointer ${
                  theme === 'light'
                    ? 'bg-[#3B261C] text-[#FFF8E7]'
                    : 'border border-[#E8DEC8] dark:border-[#3E2B21] text-[#6B5142] dark:text-[#D4C2AD]'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>Warm Ivory (Light)</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeTheme('dark')}
                className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg text-xs font-medium cursor-pointer ${
                  theme === 'dark'
                    ? 'bg-[#D6A437] text-[#17100C]'
                    : 'border border-[#E8DEC8] dark:border-[#3E2B21] text-[#6B5142] dark:text-[#D4C2AD]'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                <span>Dark Walnut</span>
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <label className="block space-y-1">
            <span className="font-medium text-[#3B261C] dark:text-[#FFF8E7]">AI Reply &amp; Briefing Language</span>
            <select
              value={aiLanguage}
              onChange={(e) => setAiLanguage(e.target.value as any)}
              className="w-full px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C]"
            >
              <option value="bilingual">Tamil + English (Recommended)</option>
              <option value="tamil">Tamil First</option>
              <option value="english">English</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="font-medium text-[#3B261C] dark:text-[#FFF8E7]">Opening Day Countdown Date</span>
            <input
              type="date"
              value={openingDateIso}
              onChange={(e) => setOpeningDateIso(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C]"
            />
          </label>

          <label className="block space-y-1">
            <span className="font-medium text-[#3B261C] dark:text-[#FFF8E7]">Daily Backup Window (IST)</span>
            <input
              type="time"
              value={backupScheduleIst}
              onChange={(e) => setBackupScheduleIst(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C]"
            />
          </label>
        </div>

        <div className="grid grid-cols-3 gap-3 text-xs">
          <label className="block space-y-1">
            <span className="text-[#6B5142] dark:text-[#D4C2AD]">Daily Retention</span>
            <input
              type="number"
              min={1}
              max={30}
              value={dailyCount}
              onChange={(e) => setDailyCount(Number(e.target.value) || 7)}
              className="w-full px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C] tabular-nums"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[#6B5142] dark:text-[#D4C2AD]">Weekly Retention</span>
            <input
              type="number"
              min={1}
              max={24}
              value={weeklyCount}
              onChange={(e) => setWeeklyCount(Number(e.target.value) || 4)}
              className="w-full px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C] tabular-nums"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[#6B5142] dark:text-[#D4C2AD]">Monthly Retention</span>
            <input
              type="number"
              min={1}
              max={36}
              value={monthlyCount}
              onChange={(e) => setMonthlyCount(Number(e.target.value) || 12)}
              className="w-full px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C] tabular-nums"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <label className="inline-flex items-center gap-2 text-xs text-[#6B5142] dark:text-[#D4C2AD] cursor-pointer">
            <input
              type="checkbox"
              checked={autoBackupEnabled}
              onChange={(e) => setAutoBackupEnabled(e.target.checked)}
            />
            <span>Track daily encrypted backup schedule health at {backupScheduleIst} IST</span>
          </label>

          <button
            type="button"
            disabled={saving || prefsLoading || loadError}
            onClick={() => void handleSave()}
            className="px-4 py-2 min-h-[40px] rounded-lg bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
          >
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
        </div>

        {savedMsg && (
          <p role={saveError?"alert":"status"} className={`text-xs flex items-center gap-1.5 ${saveError?"text-red-700 dark:text-red-300":"text-emerald-700 dark:text-emerald-400"}`}>
            {!saveError && <CheckCircle2 className="w-3.5 h-3.5" />}
            <span>{savedMsg}</span>
          </p>
        )}
      </div>
    </div>
  );
}

interface ScheduledJob {
  id: string;
  channel: 'facebook' | 'instagram' | 'google_business_profile' | 'whatsapp';
  title: string;
  caption: string;
  scheduledAtIst: string;
  idempotencyKey: string;
  status: string;
  attempts: number;
}

export function MasterScheduledPostsView({ restaurantId }: { restaurantId: number }) {
  const [jobs, setJobs] = useState<ScheduledJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [jobsError, setJobsError] = useState(false);
  const [channel, setChannel] = useState<ScheduledJob['channel']>('instagram');
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [scheduledLocal, setScheduledLocal] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setJobsError(false);
    try {
      const res = await apiRequest<{ jobs: ScheduledJob[] }>(
        `/api/v1/restaurants/${restaurantId}/master/publishing-jobs`
      );
      setJobs(res.jobs || []);
    } catch {
      setJobsError(true);
    } finally {
      setLoading(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  const handleSchedule = async () => {
    if (!title.trim() || !caption.trim() || !scheduledLocal) {
      setMsg('Enter a post title, caption, and Asia/Kolkata schedule time.');
      return;
    }
    setMsg(null);
    try {
      const res = await apiRequest<{ job: ScheduledJob; deduplicated: boolean }>(
        `/api/v1/restaurants/${restaurantId}/master/publishing-jobs`,
        {
          method: 'POST',
          body: JSON.stringify({
            channel,
            title,
            caption,
            scheduledAtIst: new Date(scheduledLocal).toISOString(),
          }),
        }
      );
      setTitle('');
      setCaption('');
      setMsg(
        res.deduplicated
          ? 'Duplicate post prevented by idempotency key — existing scheduled job preserved.'
          : 'Post queued in Asia/Kolkata durable publishing pipeline.'
      );
      await loadJobs();
    } catch (err: any) {
      setMsg(err?.message || 'Unable to schedule post.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-[#3B261C] dark:text-[#FFF8E7] flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437]" />
              <span>Durable Scheduled Posts (Asia/Kolkata)</span>
            </h2>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
              SHA-256 idempotency keys guarantee zero duplicate publishing even across retries or restarts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadJobs()}
            className="inline-flex items-center gap-1 text-xs text-[#C66A32] dark:text-[#D6A437] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value as any)}
            className="px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C]"
          >
            <option value="instagram">Instagram Business</option>
            <option value="facebook">Facebook Page</option>
            <option value="google_business_profile">Google Business Profile</option>
            <option value="whatsapp">WhatsApp Broadcast</option>
          </select>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Campaign / post title"
            className="px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C]"
          />
          <input
            type="datetime-local"
            value={scheduledLocal}
            onChange={(e) => setScheduledLocal(e.target.value)}
            className="px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C]"
          />
        </div>
        <textarea
          rows={2}
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder="Tamil & English post caption..."
          className="w-full px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#17100C] text-xs"
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">{msg || ''}</span>
          <button
            type="button"
            onClick={() => void handleSchedule()}
            className="px-4 py-2 min-h-[40px] rounded-lg bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] text-xs font-medium cursor-pointer"
          >
            Queue Scheduled Post
          </button>
        </div>

        <div className="divide-y divide-[#E8DEC8] dark:divide-[#3E2B21] pt-2">
          {loading ? (
            <p role="status" className="py-4 text-xs">Loading publishing jobs…</p>
          ) : jobsError ? (
            <p role="alert" className="py-4 text-xs text-red-700 dark:text-red-300">Unable to load publishing jobs. Use Refresh to retry.</p>
          ) : jobs.length === 0 ? (
            <p className="py-4 text-xs text-[#6B5142] dark:text-[#D4C2AD]">No scheduled publishing jobs queued yet.</p>
          ) : (
            jobs.map((j) => (
              <div key={j.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                    {j.title} · <span className="font-mono text-[11px]">{j.channel}</span>
                  </p>
                  <p className="text-[#6B5142] dark:text-[#D4C2AD] line-clamp-1">{j.caption}</p>
                </div>
                <div className="text-[11px] font-mono text-[#6B5142] dark:text-[#D4C2AD] tabular-nums shrink-0">
                  {new Date(j.scheduledAtIst).toLocaleString()} · {j.status}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
