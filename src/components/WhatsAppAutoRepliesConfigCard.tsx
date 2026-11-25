import React, { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Edit3,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import {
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
  type WhatsappAutoReplyAnalytics,
  type WhatsappAutoReplyRecord,
  type WhatsappAutoReplySettings,
} from '../lib/api';

interface WhatsAppAutoRepliesConfigCardProps {
  restaurantId: number;
  restaurantName: string;
  canManage: boolean;
  refreshSignal?: number;
}

const CATEGORY_OPTIONS: Array<{
  value: WhatsappAutoReplyRecord['category'];
  label: string;
}> = [
  { value: 'reservations', label: 'Table Reservations' },
  { value: 'hours_location', label: 'Hours & Location' },
  { value: 'menu_specials', label: 'Menu & Specials' },
  { value: 'takeaway_delivery', label: 'Takeaway & Delivery' },
  { value: 'catering', label: 'Catering & Events' },
  { value: 'support', label: 'Guest Support' },
  { value: 'custom', label: 'Custom Inquiry' },
];

const MATCH_TYPE_OPTIONS: Array<{
  value: WhatsappAutoReplyRecord['matchType'];
  label: string;
  hint: string;
}> = [
  { value: 'keywords', label: 'Any Keyword Match', hint: 'Triggers if customer message contains any listed keyword' },
  { value: 'contains_all', label: 'All Keywords Match', hint: 'Triggers only when every listed keyword appears' },
  { value: 'exact', label: 'Exact Phrase Match', hint: 'Triggers when trimmed message exactly matches a keyword' },
  { value: 'fallback', label: 'Default Fallback', hint: 'Triggers when no other active rule matches' },
];

export function WhatsAppAutoRepliesConfigCard({
  restaurantId,
  restaurantName,
  canManage,
  refreshSignal,
}: WhatsAppAutoRepliesConfigCardProps) {
  const [settings, setSettings] = useState<WhatsappAutoReplySettings>({
    enabled: false,
    cooldownMinutes: 15,
    fallbackEnabled: true,
  });
  const [rules, setRules] = useState<WhatsappAutoReplyRecord[]>([]);
  const [analytics, setAnalytics] = useState<WhatsappAutoReplyAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [savingRule, setSavingRule] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Rule Editor form state
  const [showForm, setShowForm] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<number | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState<WhatsappAutoReplyRecord['category']>('reservations');
  const [formMatchType, setFormMatchType] = useState<WhatsappAutoReplyRecord['matchType']>('keywords');
  const [formKeywords, setFormKeywords] = useState('');
  const [formReplyBody, setFormReplyBody] = useState('');
  const [formLanguage, setFormLanguage] = useState<'en' | 'ta' | 'bilingual'>('bilingual');
  const [formPriority, setFormPriority] = useState(25);
  const [formActive, setFormActive] = useState(true);
  const [formRequireManualReview, setFormRequireManualReview] = useState(false);
  const [generatingKeywords, setGeneratingKeywords] = useState(false);
  const [keywordGenError, setKeywordGenError] = useState<string | null>(null);
  const [suggestedKeywords, setSuggestedKeywords] = useState<{
    englishKeywords: string[];
    tamilKeywords: string[];
    combinedKeywords: string[];
    rationale: string;
    model: string;
  } | null>(null);

  // Dry-run Inquiry Matcher Tester
  const [testSampleMessage, setTestSampleMessage] = useState('Vanakkam! Can we book a table for 4 tonight?');
  const [testingMatch, setTestingMatch] = useState(false);
  const [testResult, setTestResult] = useState<{
    matched: boolean;
    rule: WhatsappAutoReplyRecord | null;
    matchedKeywords: string[];
    renderedReply: string | null;
    engineEnabled: boolean;
    wouldAutoSend: boolean;
    reason: string;
  } | null>(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const [configRes, analyticsRes] = await Promise.all([
        apiRequest<{
          settings: WhatsappAutoReplySettings;
          rules: WhatsappAutoReplyRecord[];
        }>(`/api/v1/restaurants/${restaurantId}/whatsapp/auto-replies`),
        apiRequest<WhatsappAutoReplyAnalytics>(
          `/api/v1/restaurants/${restaurantId}/whatsapp/auto-replies/analytics`
        ).catch(() => null),
      ]);
      if (configRes?.settings) setSettings(configRes.settings);
      setRules(Array.isArray(configRes?.rules) ? configRes.rules : []);
      if (analyticsRes) setAnalytics(analyticsRes);
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Failed to load automated WhatsApp responses.' });
    } finally {
      setLoading(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig, refreshSignal]);

  const resetForm = () => {
    setEditingRuleId(null);
    setFormTitle('');
    setFormCategory('reservations');
    setFormMatchType('keywords');
    setFormKeywords('');
    setFormReplyBody('');
    setFormLanguage('bilingual');
    setFormPriority(25);
    setFormActive(true);
    setFormRequireManualReview(false);
    setKeywordGenError(null);
    setSuggestedKeywords(null);
  };

  const openCreateForm = () => {
    resetForm();
    setShowForm(true);
  };

  const openEditForm = (rule: WhatsappAutoReplyRecord) => {
    setEditingRuleId(rule.id);
    setFormTitle(rule.title);
    setFormCategory(rule.category);
    setFormMatchType(rule.matchType);
    setFormKeywords(rule.keywords.join(', '));
    setFormReplyBody(rule.replyBody);
    setFormLanguage(rule.language);
    setFormPriority(rule.priority);
    setFormActive(rule.active);
    setFormRequireManualReview(rule.requireManualReview);
    setKeywordGenError(null);
    setSuggestedKeywords(null);
    setShowForm(true);
  };

  const parseFormKeywordList = (raw: string): string[] =>
    raw
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);

  const mergeKeywordsIntoInput = (incoming: string[], replaceAll = false) => {
    const base = replaceAll ? [] : parseFormKeywordList(formKeywords);
    const seen = new Set(base.map((k) => k.toLowerCase()));
    const merged = [...base];
    for (const kw of incoming) {
      const cleaned = kw.trim();
      if (!cleaned) continue;
      const lower = cleaned.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      merged.push(cleaned);
      if (merged.length >= 20) break;
    }
    setFormKeywords(merged.join(', '));
  };

  const toggleSingleSuggestedKeyword = (kw: string) => {
    const current = parseFormKeywordList(formKeywords);
    const targetLower = kw.trim().toLowerCase();
    const exists = current.some((k) => k.toLowerCase() === targetLower);
    if (exists) {
      setFormKeywords(current.filter((k) => k.toLowerCase() !== targetLower).join(', '));
    } else if (current.length < 20) {
      setFormKeywords([...current, kw.trim()].join(', '));
    }
  };

  const handleGenerateKeywords = async () => {
    if (!canManage || formMatchType === 'fallback') return;
    if (!formReplyBody.trim()) {
      setKeywordGenError(
        'Enter an Automated Response Message below first so Gemini can suggest relevant Tamil & English keywords.'
      );
      return;
    }

    setGeneratingKeywords(true);
    setKeywordGenError(null);
    try {
      const existingKeywords = parseFormKeywordList(formKeywords);
      const res = await apiRequest<{
        englishKeywords: string[];
        tamilKeywords: string[];
        combinedKeywords: string[];
        rationale: string;
        execution: { model: string; fallbackUsed: boolean; durationMs: number };
      }>(`/api/v1/restaurants/${restaurantId}/whatsapp/auto-replies/suggest-keywords`, {
        method: 'POST',
        body: JSON.stringify({
          replyBody: formReplyBody.trim(),
          title: formTitle.trim(),
          category: formCategory,
          matchType: formMatchType,
          language: formLanguage,
          existingKeywords,
        }),
      });

      setSuggestedKeywords({
        englishKeywords: res.englishKeywords || [],
        tamilKeywords: res.tamilKeywords || [],
        combinedKeywords: res.combinedKeywords || [],
        rationale: res.rationale || '',
        model: res.execution?.model || 'gemini-4-hydrogen',
      });
      mergeKeywordsIntoInput(res.combinedKeywords || [], false);
    } catch (err: any) {
      setKeywordGenError(
        err?.message || 'Failed to generate Tamil and English keywords with Gemini AI.'
      );
    } finally {
      setGeneratingKeywords(false);
    }
  };

  const handleSaveSettings = async (next: WhatsappAutoReplySettings) => {
    if (!canManage) return;
    setSavingSettings(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ settings: WhatsappAutoReplySettings }>(
        `/api/v1/restaurants/${restaurantId}/whatsapp/auto-replies/settings`,
        {
          method: 'PUT',
          body: JSON.stringify(next),
        }
      );
      setSettings(res.settings);
      setNotice({
        type: 'ok',
        text: res.settings.enabled
          ? `WhatsApp Auto-Reply Engine enabled (cooldown: ${res.settings.cooldownMinutes} mins).`
          : 'WhatsApp Auto-Reply Engine paused.',
      });
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Failed to update automated reply settings.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSeedPresets = async () => {
    if (!canManage) return;
    setSeeding(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ createdCount: number }>(
        `/api/v1/restaurants/${restaurantId}/whatsapp/auto-replies/seed-presets`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      await loadConfig();
      setNotice({
        type: 'ok',
        text:
          res.createdCount > 0
            ? `Loaded ${res.createdCount} restaurant inquiry response rule(s). Review and enable Auto-Reply Engine when ready.`
            : 'All default restaurant inquiry presets are already configured.',
      });
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Failed to load starter inquiry presets.' });
    } finally {
      setSeeding(false);
    }
  };

  const handleSubmitRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setSavingRule(true);
    setNotice(null);
    try {
      const payload = {
        title: formTitle.trim(),
        category: formCategory,
        matchType: formMatchType,
        keywords:
          formMatchType === 'fallback'
            ? []
            : formKeywords
                .split(',')
                .map((k) => k.trim())
                .filter(Boolean),
        replyBody: formReplyBody.trim(),
        language: formLanguage,
        priority: Number(formPriority) || 50,
        active: formActive,
        requireManualReview: formRequireManualReview,
      };

      if (editingRuleId) {
        await apiRequest(`/api/v1/restaurants/${restaurantId}/whatsapp/auto-replies/${editingRuleId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setNotice({ type: 'ok', text: `Updated automated response rule "${payload.title}".` });
      } else {
        await apiRequest(`/api/v1/restaurants/${restaurantId}/whatsapp/auto-replies`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setNotice({ type: 'ok', text: `Created automated response rule "${payload.title}".` });
      }

      setShowForm(false);
      resetForm();
      await loadConfig();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Failed to save automated response rule.' });
    } finally {
      setSavingRule(false);
    }
  };

  const handleToggleRuleActive = async (rule: WhatsappAutoReplyRecord) => {
    if (!canManage) return;
    setNotice(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/whatsapp/auto-replies/${rule.id}`, {
        method: 'PUT',
        body: JSON.stringify({ active: !rule.active }),
      });
      await loadConfig();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Failed to toggle rule status.' });
    }
  };

  const handleDeleteRule = async (rule: WhatsappAutoReplyRecord) => {
    if (!canManage) return;
    setNotice(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurantId}/whatsapp/auto-replies/${rule.id}`, {
        method: 'DELETE',
      });
      setNotice({ type: 'ok', text: `Deleted rule "${rule.title}".` });
      await loadConfig();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Failed to delete automated response rule.' });
    }
  };

  const handleTestMatcher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testSampleMessage.trim()) return;
    setTestingMatch(true);
    setTestResult(null);
    try {
      const res = await apiRequest<NonNullable<typeof testResult>>(
        `/api/v1/restaurants/${restaurantId}/whatsapp/auto-replies/test-match`,
        {
          method: 'POST',
          body: JSON.stringify({
            sampleMessage: testSampleMessage.trim(),
            customerName: 'Karthik',
          }),
        }
      );
      setTestResult(res);
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Matcher dry-run failed.' });
    } finally {
      setTestingMatch(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 shadow-xs">
      {/* Header & Engine Master Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0">
            <Bot className="w-5 h-5 text-emerald-700" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-950">
                WhatsApp Automated Inquiry Responses
              </h3>
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium border ${
                  settings.enabled
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {settings.enabled ? 'Auto-Reply Active' : 'Auto-Reply Paused'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Define keyword-matched &amp; fallback automated responses for common guest inquiries at {restaurantName} (table bookings, hours, menu, takeaway, catering).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => handleSaveSettings({ ...settings, enabled: !settings.enabled })}
                disabled={savingSettings}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap ${
                  settings.enabled
                    ? 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'
                    : 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {savingSettings
                  ? 'Saving...'
                  : settings.enabled
                    ? 'Pause Auto-Replies'
                    : 'Enable Auto-Replies'}
              </button>
              <button
                type="button"
                onClick={handleSeedPresets}
                disabled={seeding}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                <span>{seeding ? 'Loading...' : 'Load Presets'}</span>
              </button>
              <button
                type="button"
                onClick={openCreateForm}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Response Rule</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => loadConfig()}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Cooldown & Fallback Governance Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex items-center gap-2 text-slate-700">
            <span className="font-medium">Repeat Cooldown:</span>
            <input
              type="number"
              min={0}
              max={1440}
              disabled={!canManage || savingSettings}
              value={settings.cooldownMinutes}
              onChange={(e) =>
                setSettings((prev) => ({
                  ...prev,
                  cooldownMinutes: Math.max(0, Math.min(1440, Number(e.target.value) || 0)),
                }))
              }
              className="w-16 px-2 py-1 text-xs font-mono border border-slate-300 rounded bg-white"
            />
            <span className="text-slate-500">min per guest/rule</span>
          </label>
          <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              disabled={!canManage || savingSettings}
              checked={settings.fallbackEnabled}
              onChange={(e) =>
                setSettings((prev) => ({ ...prev, fallbackEnabled: e.target.checked }))
              }
            />
            <span>Allow Fallback Rule when no keyword matches</span>
          </label>
        </div>
        {canManage && (
          <button
            type="button"
            disabled={savingSettings}
            onClick={() => handleSaveSettings(settings)}
            className="px-2.5 py-1 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
          >
            Save Policy
          </button>
        )}
      </div>

      {notice && (
        <div
          className={`p-2.5 rounded-md border text-xs flex items-center justify-between gap-2 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[10px] underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Trigger Trend Line Chart (dailyVolume from buildWhatsappAutoReplyAnalytics) */}
      <div className="bg-slate-50/70 border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-md bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4 text-emerald-700" />
            </div>
            <div>
              <h4 className="text-xs font-semibold text-slate-900">
                Trigger Trend — Daily Automated Replies (Last 14 Days)
              </h4>
              <p className="text-[11px] text-slate-500">
                Daily volume of triggered automated responses compared against inbound WhatsApp customer messages.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="px-2.5 py-1 rounded border border-emerald-200 bg-white flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-600" />
              <span className="text-slate-500">14d Triggered:</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {(analytics?.dailyVolume ?? []).reduce((acc, d) => acc + d.triggeredCount, 0)}
              </span>
            </div>
            <div className="px-2.5 py-1 rounded border border-slate-200 bg-white flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-slate-500" />
              <span className="text-slate-500">14d Inbound:</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {(analytics?.dailyVolume ?? []).reduce((acc, d) => acc + d.inboundCount, 0)}
              </span>
            </div>
            <div className="px-2.5 py-1 rounded border border-slate-200 bg-white flex items-center gap-1.5">
              <span className="text-slate-500">All-Time Triggers:</span>
              <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                {analytics?.totalTriggers ?? rules.reduce((acc, r) => acc + (r.triggerCount || 0), 0)}
              </span>
            </div>
          </div>
        </div>

        <div className="h-52 w-full bg-white border border-slate-200/80 rounded-md p-2.5">
          {analytics && analytics.dailyVolume && analytics.dailyVolume.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={analytics.dailyVolume}
                margin={{ top: 8, right: 14, left: -16, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10, fill: '#64748b' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 10, fill: '#64748b' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    fontSize: '11px',
                    borderRadius: '6px',
                    border: '1px solid #e2e8f0',
                    backgroundColor: '#ffffff',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Line
                  type="monotone"
                  dataKey="triggeredCount"
                  name="Triggered Auto-Replies"
                  stroke="#059669"
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: '#059669' }}
                  activeDot={{ r: 5 }}
                />
                <Line
                  type="monotone"
                  dataKey="inboundCount"
                  name="Inbound Inquiries"
                  stroke="#64748b"
                  strokeWidth={1.75}
                  strokeDasharray="4 4"
                  dot={{ r: 2, fill: '#64748b' }}
                />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-slate-400">
              {loading
                ? 'Loading daily trigger trend data...'
                : 'No daily trigger activity recorded in the last 14 days.'}
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit Rule Form */}
      {showForm && canManage && (
        <form
          onSubmit={handleSubmitRule}
          className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between">
            <h4 className="font-semibold text-slate-900">
              {editingRuleId ? 'Edit Automated Response Rule' : 'New Automated Response Rule'}
            </h4>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="md:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Inquiry Rule Title *</label>
              <input
                type="text"
                required
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="e.g. Table Reservation Confirmation"
                className="w-full px-3 py-1.5 border border-slate-300 rounded-md bg-white"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Inquiry Category</label>
              <select
                value={formCategory}
                onChange={(e) =>
                  setFormCategory(e.target.value as WhatsappAutoReplyRecord['category'])
                }
                className="w-full px-3 py-1.5 border border-slate-300 rounded-md bg-white"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Language</label>
              <select
                value={formLanguage}
                onChange={(e) => setFormLanguage(e.target.value as 'en' | 'ta' | 'bilingual')}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-md bg-white"
              >
                <option value="bilingual">Bilingual (EN + தமிழ்)</option>
                <option value="en">English</option>
                <option value="ta">Tamil (தமிழ்)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Match Mode</label>
              <select
                value={formMatchType}
                onChange={(e) =>
                  setFormMatchType(e.target.value as WhatsappAutoReplyRecord['matchType'])
                }
                className="w-full px-3 py-1.5 border border-slate-300 rounded-md bg-white"
              >
                {MATCH_TYPE_OPTIONS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">
                Trigger Keywords (comma-separated, English or தமிழ்)
              </label>
              <div className="flex items-stretch gap-2">
                <input
                  type="text"
                  disabled={formMatchType === 'fallback'}
                  required={formMatchType !== 'fallback'}
                  value={formKeywords}
                  onChange={(e) => setFormKeywords(e.target.value)}
                  placeholder={
                    formMatchType === 'fallback'
                      ? 'Matches automatically when no keyword rule matches'
                      : 'table, book, reserve, guests, முன்பதிவு'
                  }
                  className="flex-1 min-w-0 px-3 py-1.5 border border-slate-300 rounded-md bg-white disabled:bg-slate-100"
                />
                <button
                  type="button"
                  disabled={formMatchType === 'fallback' || generatingKeywords}
                  onClick={() => void handleGenerateKeywords()}
                  title={
                    formMatchType === 'fallback'
                      ? 'Fallback rules match without keywords'
                      : 'Suggest relevant Tamil & English trigger keywords from the reply body using Gemini AI'
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50 disabled:cursor-not-allowed rounded-md cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sparkles className={`w-3.5 h-3.5 ${generatingKeywords ? 'animate-pulse' : ''}`} />
                  <span>{generatingKeywords ? 'Generating...' : 'Generate Keywords'}</span>
                </button>
              </div>
              {keywordGenError && (
                <p className="mt-1.5 text-[11px] text-red-700">{keywordGenError}</p>
              )}
              {suggestedKeywords && formMatchType !== 'fallback' && (() => {
                const activeSet = new Set(
                  parseFormKeywordList(formKeywords).map((k) => k.toLowerCase())
                );
                return (
                  <div className="mt-2 p-2.5 rounded-md bg-white border border-slate-200 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-slate-800">
                        Gemini Suggested Keywords (click to toggle)
                      </span>
                      <div className="flex items-center gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() =>
                            mergeKeywordsIntoInput(suggestedKeywords.combinedKeywords, true)
                          }
                          className="font-medium text-emerald-700 hover:underline cursor-pointer"
                        >
                          Replace all
                        </button>
                        <button
                          type="button"
                          onClick={() => setSuggestedKeywords(null)}
                          className="text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>

                    {suggestedKeywords.englishKeywords.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-medium text-slate-500 mr-0.5">EN:</span>
                        {suggestedKeywords.englishKeywords.map((kw) => {
                          const selected = activeSet.has(kw.toLowerCase());
                          return (
                            <button
                              key={`en-${kw}`}
                              type="button"
                              onClick={() => toggleSingleSuggestedKeyword(kw)}
                              className={`px-2 py-0.5 text-[11px] font-mono rounded border cursor-pointer transition-colors ${
                                selected
                                  ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {selected ? '✓ ' : '+ '}
                              {kw}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {suggestedKeywords.tamilKeywords.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-medium text-slate-500 mr-0.5">தமிழ்:</span>
                        {suggestedKeywords.tamilKeywords.map((kw) => {
                          const selected = activeSet.has(kw.toLowerCase());
                          return (
                            <button
                              key={`ta-${kw}`}
                              type="button"
                              onClick={() => toggleSingleSuggestedKeyword(kw)}
                              className={`px-2 py-0.5 text-[11px] rounded border cursor-pointer transition-colors ${
                                selected
                                  ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {selected ? '✓ ' : '+ '}
                              {kw}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {suggestedKeywords.rationale && (
                      <p className="text-[11px] text-slate-500">
                        {suggestedKeywords.rationale}
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Priority (1 = highest)</label>
              <input
                type="number"
                min={1}
                max={999}
                value={formPriority}
                onChange={(e) => setFormPriority(Math.max(1, Math.min(999, Number(e.target.value) || 1)))}
                className="w-full px-3 py-1.5 font-mono border border-slate-300 rounded-md bg-white"
              />
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <label className="font-medium text-slate-700">Automated Response Message *</label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFormReplyBody((b) => `${b}${b ? ' ' : ''}{{customerName}}`)}
                  className="px-2 py-0.5 text-[10px] font-mono bg-white border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                >
                  + {'{{customerName}}'}
                </button>
                <button
                  type="button"
                  onClick={() => setFormReplyBody((b) => `${b}${b ? ' ' : ''}{{restaurantName}}`)}
                  className="px-2 py-0.5 text-[10px] font-mono bg-white border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                >
                  + {'{{restaurantName}}'}
                </button>
              </div>
            </div>
            <textarea
              required
              rows={3}
              value={formReplyBody}
              onChange={(e) => setFormReplyBody(e.target.value)}
              placeholder="Vanakkam {{customerName}}! Thank you for contacting {{restaurantName}}..."
              className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formActive}
                  onChange={(e) => setFormActive(e.target.checked)}
                />
                <span>Rule Active</span>
              </label>
              <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formRequireManualReview}
                  onChange={(e) => setFormRequireManualReview(e.target.checked)}
                />
                <span>Require manual staff review (do not auto-dispatch)</span>
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  resetForm();
                }}
                className="px-3 py-1.5 text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingRule}
                className="px-4 py-1.5 font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md cursor-pointer"
              >
                {savingRule ? 'Saving...' : editingRuleId ? 'Update Rule' : 'Save Rule'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Interactive Rule Matcher Dry-Run Tester */}
      <form onSubmit={handleTestMatcher} className="border border-slate-200 rounded-md p-3 space-y-2.5 bg-slate-50/60">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={testSampleMessage}
              onChange={(e) => setTestSampleMessage(e.target.value)}
              placeholder="Test sample customer inquiry (e.g. 'What time do you close?' or 'Today biryani specials?')"
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            />
          </div>
          <button
            type="submit"
            disabled={testingMatch || !testSampleMessage.trim()}
            className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer whitespace-nowrap"
          >
            {testingMatch ? 'Testing...' : 'Test Inquiry Match'}
          </button>
        </div>

        {testResult && (
          <div
            className={`p-2.5 rounded border text-xs space-y-1 ${
              testResult.matched
                ? 'bg-emerald-50/70 border-emerald-200 text-slate-800'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold flex items-center gap-1.5">
                {testResult.matched && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />}
                {testResult.matched && testResult.rule
                  ? `Matched Rule: "${testResult.rule.title}" (keywords: ${testResult.matchedKeywords.join(', ')})`
                  : 'No Rule Matched'}
              </span>
              <span className="text-[11px] font-medium text-slate-600">{testResult.reason}</span>
            </div>
            {testResult.renderedReply && (
              <p className="text-xs text-slate-700 bg-white border border-slate-200 rounded p-2 whitespace-pre-wrap">
                {testResult.renderedReply}
              </p>
            )}
          </div>
        )}
      </form>

      {/* Rules List */}
      <div className="space-y-2">
        {loading && rules.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            Loading automated inquiry response rules...
          </div>
        ) : rules.length === 0 ? (
          <div className="p-6 text-center border border-dashed border-slate-300 rounded-lg space-y-2">
            <p className="text-xs font-medium text-slate-800">
              No automated WhatsApp response rules configured yet.
            </p>
            <p className="text-xs text-slate-500">
              Load our 5 restaurant inquiry presets (Table Reservations, Hours, Specials, Takeaway, Catering) or add a custom keyword rule.
            </p>
          </div>
        ) : (
          rules.map((rule) => (
            <div
              key={rule.id}
              className={`border rounded-lg p-3.5 space-y-2 transition-colors ${
                rule.active ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50 opacity-75'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                    P{rule.priority}
                  </span>
                  <h4 className="text-xs font-semibold text-slate-900">{rule.title}</h4>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                    {CATEGORY_OPTIONS.find((c) => c.value === rule.category)?.label || rule.category}
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 uppercase">
                    {rule.language}
                  </span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded border ${
                      rule.requireManualReview
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    }`}
                  >
                    {rule.requireManualReview ? 'Manual Review Only' : 'Auto-Dispatch'}
                  </span>
                </div>

                {canManage && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleRuleActive(rule)}
                      className={`px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                        rule.active
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                          : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {rule.active ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(rule)}
                      className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                      title="Edit rule"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteRule(rule)}
                      className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      title="Delete rule"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-slate-500 font-medium">
                  {MATCH_TYPE_OPTIONS.find((m) => m.value === rule.matchType)?.label}:
                </span>
                {rule.matchType === 'fallback' ? (
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">
                    * (unmatched inquiries)
                  </span>
                ) : (
                  rule.keywords.map((kw) => (
                    <span
                      key={kw}
                      className="px-1.5 py-0.5 rounded bg-emerald-50/80 text-emerald-900 border border-emerald-200 font-mono"
                    >
                      {kw}
                    </span>
                  ))
                )}
              </div>

              <p className="text-xs text-slate-700 bg-slate-50 border border-slate-100 rounded p-2.5 whitespace-pre-wrap leading-relaxed">
                {rule.replyBody}
              </p>

              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>Triggered {rule.triggerCount} time(s)</span>
                <span>
                  {rule.lastTriggeredAt
                    ? `Last triggered ${new Date(rule.lastTriggeredAt).toLocaleString()}`
                    : 'Not triggered yet'}
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
