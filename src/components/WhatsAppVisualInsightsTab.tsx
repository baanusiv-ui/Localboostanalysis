import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Clock,
  MessageSquare,
  RefreshCw,
  Smile,
  TrendingUp,
} from 'lucide-react';
import {
  apiRequest,
  type WhatsappAutoReplyAnalytics,
  type WhatsappAutoReplyRecord,
} from '../lib/api';
import {
  buildWhatsappInboxChartMetrics,
  type WhatsappAiSuggestion,
  type WhatsappDeliveryMode,
  type WhatsappInboxDailyMetricPoint,
  type WhatsappMessageRecord,
  type WhatsappMessageStatus,
  type WhatsappMessageType,
} from '../lib/whatsapp-analytics';

export interface VisualInsightsInboxMessage {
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
  aiSuggestion?: {
    intent: string;
    sentiment: 'positive' | 'neutral' | 'negative';
    urgency: 'low' | 'medium' | 'high';
    escalateToHuman: boolean;
    replyTamil: string;
    replyEnglish: string;
    source: 'ai_provider' | 'deterministic_fallback';
    approvalStatus: 'pending_approval' | 'approved_sent' | 'dismissed' | 'auto_sent';
    generatedAt: string;
  } | null;
  repliedAt?: string | null;
  createdAt: string;
}

interface WhatsAppVisualInsightsTabProps {
  restaurantId: number;
  restaurantName: string;
  inboxMessages: VisualInsightsInboxMessage[];
  loadingInbox: boolean;
  onFetchChats: () => void | Promise<void>;
  onOpenInbox: () => void;
}

type WindowDays = 7 | 14 | 30;
type ChannelScope = 'all' | 'live';
type VolumeChartMode = 'bars' | 'area';
type SentimentChartMode = 'distribution' | 'score';

function formatDurationMinutes(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes)) return '—';
  if (minutes < 1) {
    return `${Math.max(1, Math.round(minutes * 60))}s`;
  }
  if (minutes < 60) {
    return `${minutes.toFixed(1)}m`;
  }
  const hrs = Math.floor(minutes / 60);
  const rem = Math.round(minutes % 60);
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

function VolumeTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: WhatsappInboxDailyMetricPoint }>;
}) {
  if (!active || !payload || !payload[0]?.payload) return null;
  const row = payload[0].payload;
  return (
    <div className="bg-white border border-slate-200 rounded-md px-3 py-2.5 shadow-sm text-xs space-y-1.5 min-w-[205px]">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-1">
        <span className="font-semibold text-slate-900">{row.label}</span>
        <span className="font-mono tabular-nums text-[11px] text-slate-400">{row.date}</span>
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-xs bg-slate-700 inline-block" />
            Inbound Messages
          </span>
          <span className="font-mono tabular-nums font-semibold text-slate-900">
            {row.inboundCount}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-xs bg-emerald-600 inline-block" />
            Outbound Replies
          </span>
          <span className="font-mono tabular-nums font-semibold text-emerald-700">
            {row.outboundCount}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-xs bg-sky-600 inline-block" />
            Auto-Replies Fired
          </span>
          <span className="font-mono tabular-nums font-semibold text-sky-700">
            {row.triggeredCount}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100">
          <span className="text-slate-500">Total Messages</span>
          <span className="font-mono tabular-nums font-semibold text-slate-950">
            {row.totalVolume}
          </span>
        </div>
      </div>
    </div>
  );
}

function SentimentTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: WhatsappInboxDailyMetricPoint }>;
}) {
  if (!active || !payload || !payload[0]?.payload) return null;
  const row = payload[0].payload;
  const dayTotal = row.positiveCount + row.neutralCount + row.negativeCount;
  return (
    <div className="bg-white border border-slate-200 rounded-md px-3 py-2.5 shadow-sm text-xs space-y-1.5 min-w-[200px]">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-1">
        <span className="font-semibold text-slate-900">{row.label}</span>
        <span className="font-mono tabular-nums text-[11px] text-slate-400">{row.date}</span>
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-xs bg-emerald-600 inline-block" />
            Positive
          </span>
          <span className="font-mono tabular-nums font-semibold text-emerald-700">
            {row.positiveCount}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-xs bg-slate-400 inline-block" />
            Neutral
          </span>
          <span className="font-mono tabular-nums font-semibold text-slate-700">
            {row.neutralCount}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-xs bg-red-600 inline-block" />
            Negative
          </span>
          <span className="font-mono tabular-nums font-semibold text-red-700">
            {row.negativeCount}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100">
          <span className="text-slate-500">Sentiment Index</span>
          <span className="font-mono tabular-nums font-semibold text-slate-950">
            {row.sentimentScore !== null ? `${row.sentimentScore}/100` : 'No inbound'}
          </span>
        </div>
        {dayTotal > 0 && (
          <p className="text-[10px] font-mono tabular-nums text-slate-400">
            {dayTotal} inbound message{dayTotal === 1 ? '' : 's'} scored
          </p>
        )}
      </div>
    </div>
  );
}

function ResponseTimeTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: WhatsappInboxDailyMetricPoint }>;
}) {
  if (!active || !payload || !payload[0]?.payload) return null;
  const row = payload[0].payload;
  return (
    <div className="bg-white border border-slate-200 rounded-md px-3 py-2.5 shadow-sm text-xs space-y-1.5 min-w-[205px]">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-1">
        <span className="font-semibold text-slate-900">{row.label}</span>
        <span className="font-mono tabular-nums text-[11px] text-slate-400">{row.date}</span>
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-xs bg-slate-700 inline-block" />
            Average Reply
          </span>
          <span className="font-mono tabular-nums font-semibold text-slate-900">
            {formatDurationMinutes(row.avgResponseMinutes)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-xs bg-amber-600 inline-block" />
            Median Reply
          </span>
          <span className="font-mono tabular-nums font-semibold text-amber-700">
            {formatDurationMinutes(row.medianResponseMinutes)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100">
          <span className="text-slate-500">Replied Threads</span>
          <span className="font-mono tabular-nums text-slate-800">
            {row.repliedCount} ({row.withinSlaCount} ≤ 15m)
          </span>
        </div>
      </div>
    </div>
  );
}

export function WhatsAppVisualInsightsTab({
  restaurantId,
  restaurantName,
  inboxMessages,
  loadingInbox,
  onFetchChats,
  onOpenInbox,
}: WhatsAppVisualInsightsTabProps) {
  const [windowDays, setWindowDays] = useState<WindowDays>(14);
  const [channelScope, setChannelScope] = useState<ChannelScope>('all');
  const [volumeMode, setVolumeMode] = useState<VolumeChartMode>('bars');
  const [sentimentMode, setSentimentMode] = useState<SentimentChartMode>('distribution');

  const [rules, setRules] = useState<WhatsappAutoReplyRecord[]>([]);
  const [serverAnalytics, setServerAnalytics] = useState<WhatsappAutoReplyAnalytics | null>(null);
  const [loadingContext, setLoadingContext] = useState(true);

  const loadAnalyticsContext = useCallback(async () => {
    setLoadingContext(true);
    try {
      const [analyticsRes, rulesRes] = await Promise.all([
        apiRequest<WhatsappAutoReplyAnalytics>(
          `/api/v1/restaurants/${restaurantId}/whatsapp/auto-replies/analytics?days=${windowDays}`
        ).catch(() => null),
        apiRequest<{ rules: WhatsappAutoReplyRecord[] }>(
          `/api/v1/restaurants/${restaurantId}/whatsapp/auto-replies`
        ).catch(() => null),
      ]);
      if (analyticsRes) setServerAnalytics(analyticsRes);
      if (rulesRes?.rules) setRules(rulesRes.rules);
    } finally {
      setLoadingContext(false);
    }
  }, [restaurantId, windowDays]);

  useEffect(() => {
    void loadAnalyticsContext();
  }, [loadAnalyticsContext]);

  const normalizedMessages = useMemo<WhatsappMessageRecord[]>(() => {
    return inboxMessages
      .filter((m) => {
        if (channelScope === 'live') {
          return m.deliveryMode === 'meta_cloud_api' || m.deliveryMode === 'meta_webhook';
        }
        return true;
      })
      .map((m) => ({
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
        aiSuggestion: (m.aiSuggestion as WhatsappAiSuggestion | null) || null,
        repliedAt: m.repliedAt || null,
        createdAt: m.createdAt,
      }));
  }, [inboxMessages, channelScope]);

  const triggerAuditLogs = useMemo(
    () =>
      (serverAnalytics?.recentTriggers || []).map((ev) => ({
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
      })),
    [serverAnalytics]
  );

  const metrics = useMemo(
    () =>
      buildWhatsappInboxChartMetrics({
        restaurantId,
        messages: normalizedMessages,
        rules,
        triggerAuditLogs,
        days: windowDays,
      }),
    [restaurantId, normalizedMessages, rules, triggerAuditLogs, windowDays]
  );

  const { dailySeries, volumeSummary, sentimentSummary, responseTimeSummary, responseTimeBuckets } =
    metrics;
  const hasAnyMessages = volumeSummary.totalVolume > 0;
  const hasSentimentData = sentimentSummary.totalScored > 0;
  const hasResponseData = responseTimeSummary.repliedCount > 0;

  const isBusy = loadingInbox || loadingContext;

  const handleRefreshAll = async () => {
    await Promise.all([Promise.resolve(onFetchChats()), loadAnalyticsContext()]);
  };

  return (
    <div className="space-y-5">
      {/* Primary Single-Elevation Visual Insights Surface */}
      <section
        aria-label="WhatsApp Visual Insights"
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-5"
      >
        {/* Top Control Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h2 className="text-base font-semibold text-slate-950 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Visual Insights &amp; Performance Trends</span>
            </h2>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span>{restaurantName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {normalizedMessages.length.toLocaleString()} messages analyzed
              </span>
              <span aria-hidden="true">·</span>
              <span>Last {windowDays} days</span>
              {volumeSummary.peakDay && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-700">
                    Peak {volumeSummary.peakDay.label} ({volumeSummary.peakDay.totalVolume})
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Timeframe Selector */}
            <div
              role="group"
              aria-label="Insights timeframe"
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

            {/* Channel Scope Filter */}
            <div
              role="group"
              aria-label="Message channel scope"
              className="inline-flex items-center p-0.5 bg-slate-100 rounded-md"
            >
              {(
                [
                  { id: 'all', label: 'All Channels' },
                  { id: 'live', label: 'Live Cloud Only' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setChannelScope(opt.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    channelScope === opt.id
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
              onClick={() => void handleRefreshAll()}
              disabled={isBusy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
              <span>{isBusy ? 'Syncing...' : 'Refresh Data'}</span>
            </button>
          </div>
        </div>

        {/* 4-Column Flat KPI Strip with Hairline Dividers */}
        <div className="grid grid-cols-2 lg:grid-cols-4 border-y border-slate-200 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="py-3.5 pr-4">
            <p className="text-xs text-slate-500">Message Volume ({windowDays}d)</p>
            <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-950">
              {volumeSummary.totalVolume.toLocaleString()}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
              {volumeSummary.totalInbound} in · {volumeSummary.totalOutbound} out ·{' '}
              {volumeSummary.avgDailyVolume.toFixed(1)}/day
            </p>
          </div>

          <div className="py-3.5 lg:px-4">
            <p className="text-xs text-slate-500">Customer Sentiment Index</p>
            <p
              className={`mt-1 text-2xl font-semibold font-mono tabular-nums ${
                sentimentSummary.avgSentimentScore === null
                  ? 'text-slate-950'
                  : sentimentSummary.avgSentimentScore >= 65
                    ? 'text-emerald-700'
                    : sentimentSummary.avgSentimentScore >= 40
                      ? 'text-amber-700'
                      : 'text-red-700'
              }`}
            >
              {sentimentSummary.avgSentimentScore !== null
                ? `${sentimentSummary.avgSentimentScore}/100`
                : '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
              {hasSentimentData
                ? `${sentimentSummary.positivePct ?? 0}% pos · ${sentimentSummary.neutralPct ?? 0}% neu · ${sentimentSummary.negativePct ?? 0}% neg`
                : 'Awaiting inbound messages'}
            </p>
          </div>

          <div className="py-3.5 pr-4 lg:px-4">
            <p className="text-xs text-slate-500">Median Response Time</p>
            <p
              className={`mt-1 text-2xl font-semibold font-mono tabular-nums ${
                responseTimeSummary.medianMinutes === null
                  ? 'text-slate-950'
                  : responseTimeSummary.medianMinutes <= 15
                    ? 'text-emerald-700'
                    : responseTimeSummary.medianMinutes <= 45
                      ? 'text-amber-700'
                      : 'text-red-700'
              }`}
            >
              {formatDurationMinutes(responseTimeSummary.medianMinutes)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
              Avg {formatDurationMinutes(responseTimeSummary.avgMinutes)} · P90{' '}
              {formatDurationMinutes(responseTimeSummary.p90Minutes)}
            </p>
          </div>

          <div className="py-3.5 lg:pl-4">
            <p className="text-xs text-slate-500">15-Min SLA Compliance</p>
            <p
              className={`mt-1 text-2xl font-semibold font-mono tabular-nums ${
                responseTimeSummary.slaWithin15mPct === null
                  ? 'text-slate-950'
                  : responseTimeSummary.slaWithin15mPct >= 80
                    ? 'text-emerald-700'
                    : responseTimeSummary.slaWithin15mPct >= 50
                      ? 'text-amber-700'
                      : 'text-red-700'
              }`}
            >
              {responseTimeSummary.slaWithin15mPct !== null
                ? `${responseTimeSummary.slaWithin15mPct}%`
                : '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
              {responseTimeSummary.repliedCount}/{responseTimeSummary.totalInboundInWindow} inbound
              replied ({responseTimeSummary.responseRatePct ?? 0}%)
            </p>
          </div>
        </div>

        {/* Chart 1 (Primary Focal Anchor): Daily Message Volume */}
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-950">
                Daily Message Volume (Inbound, Outbound &amp; Auto-Replies)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Daily two-way customer conversation flow over the last {windowDays} days with automated reply overlay.
              </p>
            </div>
            <div
              role="group"
              aria-label="Volume chart style"
              className="inline-flex items-center p-0.5 bg-slate-100 rounded-md shrink-0"
            >
              <button
                type="button"
                onClick={() => setVolumeMode('bars')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  volumeMode === 'bars'
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Grouped Bars
              </button>
              <button
                type="button"
                onClick={() => setVolumeMode('area')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  volumeMode === 'area'
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Volume Area
              </button>
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {volumeMode === 'bars' ? (
                <ComposedChart
                  data={dailySeries}
                  margin={{ top: 10, right: 16, left: -12, bottom: 8 }}
                  barGap={4}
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
                  <Tooltip content={<VolumeTooltip />} cursor={{ fill: '#f8fafc' }} />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                  <Bar
                    dataKey="inboundCount"
                    name="Inbound Messages"
                    fill="#334155"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={24}
                  />
                  <Bar
                    dataKey="outboundCount"
                    name="Outbound Replies"
                    fill="#059669"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={24}
                  />
                  <Line
                    type="monotone"
                    dataKey="triggeredCount"
                    name="Auto-Replies Fired"
                    stroke="#0284c7"
                    strokeWidth={2}
                    dot={{ r: 3, fill: '#0284c7' }}
                    activeDot={{ r: 5 }}
                  />
                </ComposedChart>
              ) : (
                <AreaChart
                  data={dailySeries}
                  margin={{ top: 10, right: 16, left: -12, bottom: 8 }}
                >
                  <defs>
                    <linearGradient id="waInboundGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#334155" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#334155" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="waOutboundGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#059669" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#059669" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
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
                  <Tooltip content={<VolumeTooltip />} />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                  <Area
                    type="monotone"
                    dataKey="inboundCount"
                    name="Inbound Messages"
                    stroke="#334155"
                    strokeWidth={2}
                    fill="url(#waInboundGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="outboundCount"
                    name="Outbound Replies"
                    stroke="#059669"
                    strokeWidth={2}
                    fill="url(#waOutboundGrad)"
                  />
                </AreaChart>
              )}
            </ResponsiveContainer>
          </div>

          {!isBusy && !hasAnyMessages && (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-3 border border-dashed border-slate-200 rounded-md bg-slate-50/60">
              <div className="space-y-0.5">
                <p className="text-xs font-medium text-slate-800">
                  No WhatsApp messages recorded in the last {windowDays} days.
                </p>
                <p className="text-[11px] text-slate-500">
                  Fetch queued webhook chats or wait for live customer messages to populate daily volume, sentiment trends, and response-time metrics.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleRefreshAll()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Fetch Chats</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenInbox}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Open Conversations</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Secondary 2-Column Analytical Grid: Sentiment Trends + Response Times */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Chart 2: Customer Sentiment Trends */}
        <section
          aria-label="Customer Sentiment Trends"
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 flex flex-col justify-between"
        >
          <div className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-950 flex items-center gap-1.5">
                  <Smile className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>Sentiment Trends</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Daily Tamil &amp; English inbound customer sentiment classified from AI suggestions and heuristics.
                </p>
              </div>

              <div
                role="group"
                aria-label="Sentiment view mode"
                className="inline-flex items-center p-0.5 bg-slate-100 rounded-md shrink-0"
              >
                <button
                  type="button"
                  onClick={() => setSentimentMode('distribution')}
                  className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    sentimentMode === 'distribution'
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Breakdown
                </button>
                <button
                  type="button"
                  onClick={() => setSentimentMode('score')}
                  className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    sentimentMode === 'score'
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Index (0–100)
                </button>
              </div>
            </div>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                {sentimentMode === 'distribution' ? (
                  <AreaChart
                    data={dailySeries}
                    margin={{ top: 10, right: 12, left: -14, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                      minTickGap={windowDays === 30 ? 18 : 6}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                    />
                    <Tooltip content={<SentimentTooltip />} />
                    <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                    <Area
                      type="monotone"
                      dataKey="positiveCount"
                      name="Positive"
                      stackId="sentiment"
                      stroke="#059669"
                      fill="#10b981"
                      fillOpacity={0.35}
                      strokeWidth={2}
                    />
                    <Area
                      type="monotone"
                      dataKey="neutralCount"
                      name="Neutral"
                      stackId="sentiment"
                      stroke="#64748b"
                      fill="#94a3b8"
                      fillOpacity={0.28}
                      strokeWidth={1.5}
                    />
                    <Area
                      type="monotone"
                      dataKey="negativeCount"
                      name="Negative"
                      stackId="sentiment"
                      stroke="#dc2626"
                      fill="#ef4444"
                      fillOpacity={0.35}
                      strokeWidth={2}
                    />
                  </AreaChart>
                ) : (
                  <LineChart
                    data={dailySeries}
                    margin={{ top: 10, right: 12, left: -14, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                      minTickGap={windowDays === 30 ? 18 : 6}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                    />
                    <Tooltip content={<SentimentTooltip />} />
                    <ReferenceLine
                      y={50}
                      stroke="#94a3b8"
                      strokeDasharray="4 4"
                      label={{ value: 'Neutral (50)', position: 'insideTopRight', fill: '#64748b', fontSize: 10 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="sentimentScore"
                      name="Daily Sentiment Score"
                      stroke="#059669"
                      strokeWidth={2.5}
                      connectNulls
                      dot={{ r: 3.5, fill: '#059669' }}
                      activeDot={{ r: 5 }}
                    />
                  </LineChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>

          {/* Compact Sentiment Proportion Strip */}
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-600">
              <span className="text-emerald-700 font-medium">
                Positive {sentimentSummary.positiveCount} ({sentimentSummary.positivePct ?? 0}%)
              </span>
              <span className="text-slate-600">
                Neutral {sentimentSummary.neutralCount} ({sentimentSummary.neutralPct ?? 0}%)
              </span>
              <span className="text-red-700 font-medium">
                Negative {sentimentSummary.negativeCount} ({sentimentSummary.negativePct ?? 0}%)
              </span>
            </div>
            <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden flex">
              {hasSentimentData ? (
                <>
                  <div
                    className="h-full bg-emerald-600 transition-all"
                    style={{ width: `${sentimentSummary.positivePct ?? 0}%` }}
                  />
                  <div
                    className="h-full bg-slate-400 transition-all"
                    style={{ width: `${sentimentSummary.neutralPct ?? 0}%` }}
                  />
                  <div
                    className="h-full bg-red-600 transition-all"
                    style={{ width: `${sentimentSummary.negativePct ?? 0}%` }}
                  />
                </>
              ) : (
                <div className="h-full w-full bg-slate-200/70" />
              )}
            </div>
          </div>
        </section>

        {/* Chart 3: Daily Response Times & Latency Buckets */}
        <section
          aria-label="WhatsApp Response Time Trends"
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 flex flex-col justify-between"
        >
          <div className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-950 flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Daily Response Times (Minutes)</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  First-reply latency between inbound customer messages and outbound replies against a 15-minute SLA target.
                </p>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                Fastest {formatDurationMinutes(responseTimeSummary.fastestMinutes)}
              </span>
            </div>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={dailySeries}
                  margin={{ top: 10, right: 12, left: -10, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#475569' }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                    minTickGap={windowDays === 30 ? 18 : 6}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#475569' }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                    unit="m"
                  />
                  <Tooltip content={<ResponseTimeTooltip />} cursor={{ fill: '#f8fafc' }} />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                  <ReferenceLine
                    y={15}
                    stroke="#059669"
                    strokeDasharray="4 4"
                    label={{ value: '15m SLA', position: 'insideTopRight', fill: '#059669', fontSize: 10 }}
                  />
                  <Bar
                    dataKey="avgResponseMinutes"
                    name="Average (min)"
                    fill="#334155"
                    fillOpacity={0.8}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={22}
                  />
                  <Line
                    type="monotone"
                    dataKey="medianResponseMinutes"
                    name="Median (min)"
                    stroke="#d97706"
                    strokeWidth={2.5}
                    connectNulls
                    dot={{ r: 3.5, fill: '#d97706' }}
                    activeDot={{ r: 5 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* 5-Bucket Latency Distribution Strip */}
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>Response Speed Distribution</span>
              <span className="font-mono tabular-nums">
                {hasResponseData
                  ? `${responseTimeSummary.repliedCount} paired replies`
                  : 'No paired replies yet'}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-2">
              {responseTimeBuckets.map((bucket) => (
                <div key={bucket.id} className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                    <span className="text-slate-600">{bucket.label}</span>
                    <span className="font-semibold text-slate-900">{bucket.count}</span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        bucket.id === 'under_2m' || bucket.id === '2_to_5m'
                          ? 'bg-emerald-600'
                          : bucket.id === '5_to_15m'
                            ? 'bg-sky-600'
                            : bucket.id === '15_to_60m'
                              ? 'bg-amber-600'
                              : 'bg-red-600'
                      }`}
                      style={{ width: `${bucket.sharePct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
