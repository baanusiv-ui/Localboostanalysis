import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  BarChart3,
  Bot,
  Clock,
  MessageSquareText,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import {
  apiRequest,
  type WhatsappAutoReplyAnalytics,
  type WhatsappAutoReplyRecord,
  type WhatsappAutoReplySettings,
} from '../lib/api';
import {
  buildWhatsappAutoReplyAnalytics,
  type WhatsappDeliveryMode,
  type WhatsappMessageRecord,
  type WhatsappMessageStatus,
  type WhatsappMessageType,
} from '../lib/whatsapp';
import { ResponsiveTableContainer } from './ResponsiveTableContainer';

export interface WhatsAppAnalyticsInboxMessage {
  id: number;
  restaurantId: number;
  customerPhone: string;
  customerName: string;
  direction: 'inbound' | 'outbound';
  messageType: WhatsappMessageType;
  body: string;
  wamid: string | null;
  deliveryMode: string;
  status: WhatsappMessageStatus;
  createdAt: string;
}

interface WhatsAppAnalyticsViewProps {
  restaurantId: number;
  restaurantName: string;
  inboxMessages: WhatsAppAnalyticsInboxMessage[];
  canManage: boolean;
  onOpenAutomations?: () => void;
  onOpenCrmSettings?: () => void;
}

type WindowDays = 7 | 14 | 30;
type RuleStatusFilter = 'all' | 'active' | 'paused';

interface DailyChartDatum {
  date: string;
  label: string;
  inboundCount: number;
  triggeredCount: number;
  unhandledCount: number;
  effectivenessPct: number | null;
}

function formatShortDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDeliveryMode(mode: string): string {
  if (mode === 'meta_cloud_api') return 'Meta Cloud Live';
  if (mode === 'meta_webhook') return 'Meta Webhook';
  if (mode === 'simulated_inbound') return 'Simulated';
  return 'Inbox Sandbox';
}

function DailyVolumeTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: DailyChartDatum }>;
}) {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) {
    return null;
  }
  const row = payload[0].payload;
  return (
    <div className="bg-white border border-slate-200 rounded-md px-3 py-2.5 shadow-sm text-xs space-y-1.5 min-w-[200px]">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-1">
        <span className="font-semibold text-slate-900">{row.label}</span>
        <span className="font-mono tabular-nums text-[11px] text-slate-400">{row.date}</span>
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-xs bg-slate-700 inline-block" />
            Inbound Volume
          </span>
          <span className="font-mono tabular-nums font-semibold text-slate-900">
            {row.inboundCount}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-xs bg-emerald-600 inline-block" />
            Triggered Responses
          </span>
          <span className="font-mono tabular-nums font-semibold text-emerald-700">
            {row.triggeredCount}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100">
          <span className="text-slate-500">Human / Unhandled</span>
          <span className="font-mono tabular-nums text-slate-700">{row.unhandledCount}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500">Auto-Reply Rate</span>
          <span className="font-mono tabular-nums font-semibold text-slate-900">
            {row.effectivenessPct !== null ? `${row.effectivenessPct}%` : '—'}
          </span>
        </div>
      </div>
    </div>
  );
}

export function WhatsAppAnalyticsView({
  restaurantId,
  restaurantName,
  inboxMessages,
  canManage,
  onOpenAutomations,
  onOpenCrmSettings,
}: WhatsAppAnalyticsViewProps) {
  const [windowDays, setWindowDays] = useState<WindowDays>(14);
  const [ruleStatusFilter, setRuleStatusFilter] = useState<RuleStatusFilter>('all');
  const [ruleSearch, setRuleSearch] = useState('');

  const [serverAnalytics, setServerAnalytics] = useState<WhatsappAutoReplyAnalytics | null>(null);
  const [rules, setRules] = useState<WhatsappAutoReplyRecord[]>([]);
  const [settings, setSettings] = useState<WhatsappAutoReplySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalyticsData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [analyticsRes, rulesRes] = await Promise.all([
        apiRequest<WhatsappAutoReplyAnalytics>(
          `/api/v1/restaurants/${restaurantId}/whatsapp/auto-replies/analytics?days=${windowDays}`
        ),
        apiRequest<{ settings: WhatsappAutoReplySettings; rules: WhatsappAutoReplyRecord[] }>(
          `/api/v1/restaurants/${restaurantId}/whatsapp/auto-replies`
        ).catch(() => null),
      ]);

      setServerAnalytics(analyticsRes);
      if (rulesRes) {
        setRules(rulesRes.rules || []);
        setSettings(rulesRes.settings || null);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load WhatsApp auto-reply analytics.');
    } finally {
      setLoading(false);
    }
  }, [restaurantId, windowDays]);

  useEffect(() => {
    void loadAnalyticsData();
  }, [loadAnalyticsData]);

  // Keep server rule counters & audit logs synced whenever new SSE/simulated messages arrive
  const prevInboxCountRef = React.useRef<number>(inboxMessages.length);
  useEffect(() => {
    if (inboxMessages.length !== prevInboxCountRef.current) {
      prevInboxCountRef.current = inboxMessages.length;
      void loadAnalyticsData();
    }
  }, [inboxMessages.length, loadAnalyticsData]);

  // Map live inbox messages into WhatsappMessageRecord format for buildWhatsappAutoReplyAnalytics
  const normalizedInboxMessages = useMemo<WhatsappMessageRecord[]>(
    () =>
      inboxMessages.map((m) => ({
        id: m.id,
        restaurantId: m.restaurantId,
        ownerUid: '',
        customerPhone: m.customerPhone,
        customerName: m.customerName,
        direction: m.direction,
        messageType: m.messageType,
        body: m.body,
        wamid: m.wamid,
        deliveryMode: (m.deliveryMode || 'inbox_sandbox') as WhatsappDeliveryMode,
        status: m.status,
        createdAt: m.createdAt,
      })),
    [inboxMessages]
  );

  // Use buildWhatsappAutoReplyAnalytics to compute filtered/live analytics and baseline views
  const analytics = useMemo<WhatsappAutoReplyAnalytics>(() => {
    const filteredRules =
      ruleStatusFilter === 'all'
        ? rules
        : rules.filter((r) => (ruleStatusFilter === 'active' ? r.active : !r.active));

    // When no client-side rule status filter is active and server analytics succeeded
    // without newer unsynced local messages, use the authoritative server payload (computed by buildWhatsappAutoReplyAnalytics).
    const hasNewerLocalMessages =
      serverAnalytics !== null &&
      normalizedInboxMessages.filter((m) => m.direction === 'inbound').length >
        serverAnalytics.inboundMessagesCount;

    if (serverAnalytics && ruleStatusFilter === 'all' && !hasNewerLocalMessages) {
      return serverAnalytics;
    }

    const triggerAuditLogs = (serverAnalytics?.recentTriggers || [])
      .filter((ev) => {
        if (ruleStatusFilter === 'all') return true;
        if (!ev.ruleId) return false;
        return filteredRules.some((r) => Number(r.id) === Number(ev.ruleId));
      })
      .map((ev) => ({
        id: ev.id,
        entityId: ev.ruleId ? String(ev.ruleId) : undefined,
        metadata: {
          ruleId: ev.ruleId,
          ruleTitle: ev.ruleTitle,
          category: ev.category,
          customerPhone: ev.customerPhone,
          customerName: ev.customerName,
          deliveryMode: ev.deliveryMode,
        },
        createdAt: ev.timestamp,
      }));

    return buildWhatsappAutoReplyAnalytics({
      restaurantId,
      engineEnabled: settings?.enabled ?? serverAnalytics?.engineEnabled ?? false,
      rules: filteredRules,
      messages: normalizedInboxMessages,
      triggerAuditLogs,
      days: windowDays,
    });
  }, [
    serverAnalytics,
    ruleStatusFilter,
    rules,
    normalizedInboxMessages,
    restaurantId,
    settings,
    windowDays,
  ]);

  const dailyChartData = useMemo<DailyChartDatum[]>(
    () =>
      (analytics.dailyVolume || []).map((day) => {
        const unhandledCount = Math.max(0, day.inboundCount - day.triggeredCount);
        const effectivenessPct =
          day.inboundCount > 0
            ? Math.min(100, Math.round((day.triggeredCount / day.inboundCount) * 100))
            : null;
        return {
          ...day,
          unhandledCount,
          effectivenessPct,
        };
      }),
    [analytics.dailyVolume]
  );

  const windowInboundTotal = useMemo(
    () => dailyChartData.reduce((sum, d) => sum + d.inboundCount, 0),
    [dailyChartData]
  );

  const windowTriggeredTotal = useMemo(
    () => dailyChartData.reduce((sum, d) => sum + d.triggeredCount, 0),
    [dailyChartData]
  );

  const effectivenessRatePct = useMemo(() => {
    if (windowInboundTotal > 0) {
      return Math.min(100, Math.round((windowTriggeredTotal / windowInboundTotal) * 100));
    }
    if (analytics.inboundMessagesCount > 0) {
      return Math.min(
        100,
        Math.round((analytics.totalTriggers / analytics.inboundMessagesCount) * 100)
      );
    }
    return null;
  }, [windowInboundTotal, windowTriggeredTotal, analytics.inboundMessagesCount, analytics.totalTriggers]);

  const avgDailyInbound = useMemo(
    () => (windowDays > 0 ? windowInboundTotal / windowDays : 0),
    [windowInboundTotal, windowDays]
  );

  const peakDay = useMemo(() => {
    if (dailyChartData.length === 0) return null;
    const best = dailyChartData.reduce(
      (acc, cur) =>
        cur.inboundCount + cur.triggeredCount > acc.inboundCount + acc.triggeredCount ? cur : acc,
      dailyChartData[0]
    );
    return best.inboundCount + best.triggeredCount > 0 ? best : null;
  }, [dailyChartData]);

  const hasDailyActivity = windowInboundTotal > 0 || windowTriggeredTotal > 0;

  const filteredRuleRows = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    return (analytics.triggersPerRule || []).filter((rule) => {
      if (!q) return true;
      return (
        rule.ruleTitle.toLowerCase().includes(q) ||
        rule.categoryLabel.toLowerCase().includes(q)
      );
    });
  }, [analytics.triggersPerRule, ruleSearch]);

  const totalRuleTriggers = useMemo(
    () => (analytics.triggersPerRule || []).reduce((sum, r) => sum + r.triggerCount, 0),
    [analytics.triggersPerRule]
  );

  const coveredTopicsCount = useMemo(
    () => (analytics.commonTopics || []).filter((t) => t.triggeredCount > 0).length,
    [analytics.commonTopics]
  );

  const effectivenessToneClass =
    effectivenessRatePct === null
      ? 'text-slate-900'
      : effectivenessRatePct >= 50
        ? 'text-emerald-700'
        : effectivenessRatePct >= 20
          ? 'text-amber-700'
          : 'text-slate-900';

  return (
    <div className="space-y-5">
      {/* Main Single-Elevation Analytics Surface */}
      <section
        aria-label="WhatsApp Auto-Reply Effectiveness Analytics"
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-5"
      >
        {/* Top Bar Contract: Context Left, Controls Right */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h2 className="text-base font-semibold text-slate-950 flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>WhatsApp Analytics</span>
            </h2>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span>{restaurantName}</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  analytics.engineEnabled ? 'text-emerald-700 font-medium' : 'text-slate-600'
                }
              >
                {analytics.engineEnabled ? 'Auto-Reply Engine Active' : 'Auto-Reply Engine Paused'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {analytics.activeRulesCount}/{analytics.totalRulesCount} rules active
              </span>
              {analytics.generatedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Updated {formatShortDateTime(analytics.generatedAt)}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Window Selector */}
            <div
              role="group"
              aria-label="Analytics time window"
              className="inline-flex items-center p-0.5 bg-slate-100 rounded-md"
            >
              {([7, 14, 30] as WindowDays[]).map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setWindowDays(days)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    windowDays === days
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {days}d
                </button>
              ))}
            </div>

            {/* Rule Status Filter */}
            <div
              role="group"
              aria-label="Filter rules by status"
              className="inline-flex items-center p-0.5 bg-slate-100 rounded-md"
            >
              {(
                [
                  { id: 'all', label: 'All Rules' },
                  { id: 'active', label: 'Active' },
                  { id: 'paused', label: 'Paused' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRuleStatusFilter(opt.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    ruleStatusFilter === opt.id
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void loadAnalyticsData()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {/* Error Banner */}
        {error && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-md border border-red-200 bg-red-50 text-xs text-red-800">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadAnalyticsData()}
              className="px-2.5 py-1 text-xs font-medium text-red-900 bg-white border border-red-200 rounded hover:bg-red-100 cursor-pointer whitespace-nowrap shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {/* 4-Column Flat KPI Strip with Hairline Dividers */}
        <div className="grid grid-cols-2 lg:grid-cols-4 border-y border-slate-200 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="py-3.5 pr-4">
            <p className="text-xs text-slate-500">Auto-Reply Effectiveness</p>
            <p className={`mt-1 text-2xl font-semibold font-mono tabular-nums ${effectivenessToneClass}`}>
              {loading && !serverAnalytics
                ? '—'
                : effectivenessRatePct !== null
                  ? `${effectivenessRatePct}%`
                  : '0%'}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
              {windowTriggeredTotal.toLocaleString()} triggered / {windowInboundTotal.toLocaleString()} inbound ({windowDays}d)
            </p>
          </div>

          <div className="py-3.5 lg:px-4">
            <p className="text-xs text-slate-500">Daily Inbound Volume ({windowDays}d)</p>
            <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-950">
              {loading && !serverAnalytics ? '—' : windowInboundTotal.toLocaleString()}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
              {avgDailyInbound.toFixed(1)} avg/day · {analytics.inboundMessagesCount.toLocaleString()} total
            </p>
          </div>

          <div className="py-3.5 pr-4 lg:px-4">
            <p className="text-xs text-slate-500">Triggered Auto-Replies ({windowDays}d)</p>
            <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-emerald-700">
              {loading && !serverAnalytics ? '—' : windowTriggeredTotal.toLocaleString()}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
              {analytics.totalTriggers.toLocaleString()} all-time responses
            </p>
          </div>

          <div className="py-3.5 lg:pl-4">
            <p className="text-xs text-slate-500">Active Rules &amp; Topic Coverage</p>
            <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-950">
              {loading && !serverAnalytics
                ? '—'
                : `${analytics.activeRulesCount}/${analytics.totalRulesCount}`}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
              {coveredTopicsCount}/{analytics.commonTopics.length} inquiry topics automated
            </p>
          </div>
        </div>

        {/* Primary Focal Anchor: Daily Inbound Volume vs. Triggered Responses Bar Chart */}
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-950">
                Daily Inbound Volume vs. Triggered Auto-Reply Responses
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Day-by-day comparison of incoming customer WhatsApp messages against automated responses dispatched over the last {windowDays} days.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-slate-600 shrink-0">
              {peakDay ? (
                <span>
                  Peak: {peakDay.label} ({peakDay.inboundCount} in · {peakDay.triggeredCount} triggered)
                </span>
              ) : (
                <span>No daily volume yet</span>
              )}
            </div>
          </div>

          <div className="h-80 w-full">
            {loading && !serverAnalytics ? (
              <div className="h-full flex items-end justify-around gap-3 px-6 py-8 border border-slate-100 rounded-md bg-slate-50/60">
                {[38, 64, 48, 82, 56, 74, 44, 68, 52, 78].map((pct, idx) => (
                  <div key={idx} className="flex items-end gap-1 h-full">
                    <div
                      className="w-3.5 bg-slate-200 rounded-t animate-pulse"
                      style={{ height: `${pct}%` }}
                    />
                    <div
                      className="w-3.5 bg-emerald-100 rounded-t animate-pulse"
                      style={{ height: `${Math.round(pct * 0.65)}%` }}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={dailyChartData}
                  margin={{ top: 12, right: 16, left: -12, bottom: 8 }}
                  barGap={4}
                  barCategoryGap="24%"
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#475569' }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                    minTickGap={windowDays === 30 ? 16 : 4}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#475569' }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <Tooltip
                    content={<DailyVolumeTooltip />}
                    cursor={{ fill: '#f8fafc' }}
                  />
                  <Legend
                    wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                    iconType="square"
                  />
                  <Bar
                    dataKey="inboundCount"
                    name="Daily Inbound Volume"
                    fill="#334155"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                  <Bar
                    dataKey="triggeredCount"
                    name="Triggered Responses"
                    fill="#059669"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Empty State Action Strip when no inbound or triggered activity exists */}
          {!loading && !hasDailyActivity && (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-3 border border-dashed border-slate-200 rounded-md bg-slate-50/60">
              <div className="space-y-0.5">
                <p className="text-xs font-medium text-slate-800">
                  No inbound messages or triggered auto-replies recorded in the last {windowDays} days.
                </p>
                <p className="text-[11px] text-slate-500">
                  Once guests message your connected WhatsApp Business number, daily inbound vs. auto-reply bars populate here automatically.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {canManage && onOpenAutomations && (
                  <button
                    type="button"
                    onClick={onOpenAutomations}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    Review Triggers
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Secondary Grid: Per-Rule Effectiveness & Topic Coverage Gaps */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left 7 Cols: Rule Effectiveness Table */}
        <section
          aria-label="Auto-Reply Rule Effectiveness"
          className="xl:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-950">
                Auto-Reply Rule Effectiveness
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Trigger counts, share of automated volume, and recency across configured rules.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={ruleSearch}
                  onChange={(e) => setRuleSearch(e.target.value)}
                  placeholder="Filter rules..."
                  aria-label="Filter auto-reply rules"
                  className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-hidden focus:ring-2 focus:ring-emerald-500 w-44"
                />
              </div>
              {onOpenCrmSettings && (
                <button
                  type="button"
                  onClick={onOpenCrmSettings}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  <span>Edit Rules</span>
                </button>
              )}
            </div>
          </div>

          {loading && !serverAnalytics ? (
            <div className="space-y-2">
              {[0, 1, 2, 3].map((row) => (
                <div key={row} className="h-10 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : filteredRuleRows.length === 0 ? (
            <div className="py-10 px-4 text-center border border-dashed border-slate-200 rounded-md space-y-2">
              <Bot className="w-6 h-6 text-slate-300 mx-auto" />
              <p className="text-xs font-medium text-slate-800">
                {ruleSearch.trim()
                  ? 'No auto-reply rules match your filter'
                  : 'No auto-reply rules configured yet'}
              </p>
              <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
                Configure keyword or fallback rules in CRM Auto-Reply Settings to track per-rule trigger performance.
              </p>
            </div>
          ) : (
            <ResponsiveTableContainer>
              <table className="w-full text-left text-xs">
                <thead className="text-[11px] text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Rule</th>
                    <th className="py-2 px-3 font-medium">Status</th>
                    <th className="py-2 px-3 font-medium text-right">Triggers</th>
                    <th className="py-2 px-3 font-medium text-right">Share</th>
                    <th className="py-2 pl-3 font-medium text-right">Last Triggered</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRuleRows.map((rule) => {
                    const sharePct =
                      totalRuleTriggers > 0
                        ? Math.round((rule.triggerCount / totalRuleTriggers) * 100)
                        : 0;
                    return (
                      <tr key={rule.ruleId} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-slate-900">{rule.ruleTitle}</div>
                          <div className="text-[11px] text-slate-500">{rule.categoryLabel}</div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`text-xs font-medium ${
                              rule.active ? 'text-emerald-700' : 'text-slate-400'
                            }`}
                          >
                            {rule.active ? 'Active' : 'Paused'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {rule.triggerCount.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-2">
                            <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-emerald-600 rounded-full"
                                style={{ width: `${sharePct}%` }}
                              />
                            </div>
                            <span className="font-mono tabular-nums text-slate-600 w-8 text-right">
                              {sharePct}%
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
                          {formatShortDateTime(rule.lastTriggeredAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          )}
        </section>

        {/* Right 5 Cols: Inquiry Topics & Coverage Breakdown */}
        <section
          aria-label="Customer Inquiry Topics and Coverage"
          className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-950">
                Inquiry Topic Coverage
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Inbound demand per topic versus automated replies to spot uncovered guest questions.
              </p>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
              {analytics.commonTopics.length} topics
            </span>
          </div>

          {loading && !serverAnalytics ? (
            <div className="space-y-2">
              {[0, 1, 2, 3].map((row) => (
                <div key={row} className="h-10 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : analytics.commonTopics.length === 0 ? (
            <div className="py-10 px-4 text-center border border-dashed border-slate-200 rounded-md space-y-2">
              <MessageSquareText className="w-6 h-6 text-slate-300 mx-auto" />
              <p className="text-xs font-medium text-slate-800">No inquiry topics classified yet</p>
              <p className="text-[11px] text-slate-500">
                Guest questions are automatically classified into Reservations, Menu &amp; Specials, Hours &amp; Location, Takeaway, and Catering.
              </p>
            </div>
          ) : (
            <ResponsiveTableContainer>
              <table className="w-full text-left text-xs">
                <thead className="text-[11px] text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Topic</th>
                    <th className="py-2 px-2.5 font-medium text-right">Inbound</th>
                    <th className="py-2 px-2.5 font-medium text-right">Triggered</th>
                    <th className="py-2 pl-2.5 font-medium text-right">Coverage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analytics.commonTopics.map((topic) => {
                    const coveragePct =
                      topic.inboundCount > 0
                        ? Math.min(100, Math.round((topic.triggeredCount / topic.inboundCount) * 100))
                        : topic.triggeredCount > 0
                          ? 100
                          : 0;
                    const isGap = topic.inboundCount > 0 && topic.triggeredCount === 0;
                    return (
                      <tr key={topic.category} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-slate-900">{topic.topic}</div>
                          {isGap && (
                            <div className="text-[11px] text-amber-700">
                              Needs auto-reply rule
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700">
                          {topic.inboundCount}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-medium text-emerald-700">
                          {topic.triggeredCount}
                        </td>
                        <td className="py-2.5 pl-2.5 text-right whitespace-nowrap">
                          <span
                            className={`font-mono tabular-nums font-medium ${
                              isGap
                                ? 'text-amber-700'
                                : coveragePct >= 50
                                  ? 'text-emerald-700'
                                  : 'text-slate-700'
                            }`}
                          >
                            {coveragePct}%
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          )}
        </section>
      </div>

      {/* Bottom Ledger: Recent Auto-Reply Triggers */}
      <section
        aria-label="Recent Auto-Reply Triggers"
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-950">
              Recent Auto-Reply Triggers
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Latest automated WhatsApp responses dispatched to incoming customer inquiries.
            </p>
          </div>
          <span className="text-[11px] font-mono tabular-nums text-slate-500">
            Showing {analytics.recentTriggers.length} most recent
          </span>
        </div>

        {loading && !serverAnalytics ? (
          <div className="space-y-2">
            {[0, 1, 2].map((row) => (
              <div key={row} className="h-9 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : analytics.recentTriggers.length === 0 ? (
          <div className="py-7 px-4 text-center border border-dashed border-slate-200 rounded-md space-y-1">
            <p className="text-xs font-medium text-slate-700">
              No automated responses have fired yet.
            </p>
            <p className="text-[11px] text-slate-500">
              Triggered events appear here with matched rule title, guest number, delivery mode, and timestamp.
            </p>
          </div>
        ) : (
          <ResponsiveTableContainer>
            <table className="w-full text-left text-xs">
              <thead className="text-[11px] text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2 pr-3 font-medium">Rule Triggered</th>
                  <th className="py-2 px-3 font-medium">Guest</th>
                  <th className="py-2 px-3 font-medium">Delivery Channel</th>
                  <th className="py-2 pl-3 font-medium text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analytics.recentTriggers.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-2.5 pr-3 font-medium text-slate-900">{ev.ruleTitle}</td>
                    <td className="py-2.5 px-3 text-slate-700">
                      <span>{ev.customerName || 'Guest'}</span>
                      {ev.customerPhone && (
                        <span className="ml-2 font-mono tabular-nums text-[11px] text-slate-500">
                          +{ev.customerPhone}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">
                      {formatDeliveryMode(ev.deliveryMode)}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-400" />
                        <span>{formatShortDateTime(ev.timestamp)}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTableContainer>
        )}
      </section>
    </div>
  );
}
