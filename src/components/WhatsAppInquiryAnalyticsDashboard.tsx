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
import { BarChart3, MessageSquareText, RefreshCw } from 'lucide-react';
import { apiRequest, type WhatsappAutoReplyAnalytics } from '../lib/api';
import { buildWhatsappAutoReplyAnalytics } from '../lib/whatsapp-analytics';
import { ResponsiveTableContainer } from './ResponsiveTableContainer';

interface WhatsAppInquiryAnalyticsDashboardProps {
  restaurantId: number;
  restaurantName: string;
  refreshSignal?: number;
}

type WindowDays = 7 | 14 | 30;
type TopicChartOrientation = 'vertical' | 'horizontal';

export function WhatsAppInquiryAnalyticsDashboard({
  restaurantId,
  restaurantName,
  refreshSignal,
}: WhatsAppInquiryAnalyticsDashboardProps) {
  const [windowDays, setWindowDays] = useState<WindowDays>(14);
  const [topicOrientation, setTopicOrientation] = useState<TopicChartOrientation>('vertical');
  const [analytics, setAnalytics] = useState<WhatsappAutoReplyAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<WhatsappAutoReplyAnalytics>(
        `/api/v1/restaurants/${restaurantId}/whatsapp/auto-replies/analytics?days=${windowDays}`
      );
      setAnalytics(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to load WhatsApp inquiry analytics.');
    } finally {
      setLoading(false);
    }
  }, [restaurantId, windowDays]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics, refreshSignal]);

  // Ensure a valid baseline analytics shape via buildWhatsappAutoReplyAnalytics when data is empty
  const resolvedAnalytics = useMemo<WhatsappAutoReplyAnalytics>(() => {
    if (analytics) return analytics;
    return buildWhatsappAutoReplyAnalytics({
      restaurantId,
      engineEnabled: false,
      rules: [],
      messages: [],
      triggerAuditLogs: [],
      days: windowDays,
    });
  }, [analytics, restaurantId, windowDays]);

  const dailyVolume = resolvedAnalytics.dailyVolume || [];
  const commonTopics = resolvedAnalytics.commonTopics || [];

  const windowInboundTotal = useMemo(
    () => dailyVolume.reduce((sum, day) => sum + day.inboundCount, 0),
    [dailyVolume]
  );

  const windowTriggeredTotal = useMemo(
    () => dailyVolume.reduce((sum, day) => sum + day.triggeredCount, 0),
    [dailyVolume]
  );

  const peakDay = useMemo(() => {
    if (dailyVolume.length === 0) return null;
    return dailyVolume.reduce(
      (best, cur) =>
        cur.inboundCount + cur.triggeredCount > best.inboundCount + best.triggeredCount
          ? cur
          : best,
      dailyVolume[0]
    );
  }, [dailyVolume]);

  const topicDistributionData = useMemo(
    () =>
      commonTopics.map((item) => ({
        topic: item.topic.length > 18 ? `${item.topic.slice(0, 16)}…` : item.topic,
        fullTopic: item.topic,
        category: item.category,
        inboundCount: item.inboundCount,
        triggeredCount: item.triggeredCount,
        totalActivity: item.inboundCount + item.triggeredCount,
      })),
    [commonTopics]
  );

  const totalTopicInbound = useMemo(
    () => commonTopics.reduce((sum, item) => sum + item.inboundCount, 0),
    [commonTopics]
  );

  const automationRatePct = useMemo(() => {
    if (windowInboundTotal === 0) return null;
    return Math.min(100, Math.round((windowTriggeredTotal / windowInboundTotal) * 100));
  }, [windowInboundTotal, windowTriggeredTotal]);

  const topTopic = commonTopics[0] || null;
  const hasDailyActivity = windowInboundTotal > 0 || windowTriggeredTotal > 0;

  return (
    <section
      aria-label="WhatsApp Inquiry Distribution and Daily Volume Analytics"
      className="bg-white border border-slate-200 rounded-lg p-6 space-y-6"
    >
      {/* Top Section Header */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>WhatsApp Inquiry Distribution &amp; Daily Volume</span>
          </h2>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <span>{restaurantName}</span>
            <span aria-hidden="true">·</span>
            <span className={resolvedAnalytics.engineEnabled ? 'text-emerald-700 font-medium' : 'text-slate-600'}>
              {resolvedAnalytics.engineEnabled ? 'Auto-Reply Engine Active' : 'Auto-Reply Engine Paused'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {resolvedAnalytics.activeRulesCount}/{resolvedAnalytics.totalRulesCount} rules active
            </span>
            {analytics?.generatedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Updated {new Date(analytics.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Interactive Controls: Timeframe Selector + Refresh */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Analytics time window"
            className="inline-flex items-center p-1 bg-slate-100 rounded-md"
          >
            {([7, 14, 30] as WindowDays[]).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setWindowDays(days)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  windowDays === days
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {days} Days
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void loadAnalytics()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-md border border-red-200 bg-red-50 text-xs text-red-800">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadAnalytics()}
            className="px-2.5 py-1 text-xs font-medium text-red-900 bg-white border border-red-200 rounded hover:bg-red-100 cursor-pointer whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* 4-Column Tabular KPI Strip (Flat hairline dividers, single elevation) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border-y border-slate-200 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="py-3.5 pr-4">
          <p className="text-xs text-slate-500">Inbound Inquiries ({windowDays}d)</p>
          <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">
            {loading && !analytics ? '—' : windowInboundTotal.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
            {resolvedAnalytics.inboundMessagesCount.toLocaleString()} all-time analyzed
          </p>
        </div>

        <div className="py-3.5 lg:px-4">
          <p className="text-xs text-slate-500">Auto-Replies Triggered ({windowDays}d)</p>
          <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-emerald-700">
            {loading && !analytics ? '—' : windowTriggeredTotal.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
            {resolvedAnalytics.totalTriggers.toLocaleString()} total triggers
          </p>
        </div>

        <div className="py-3.5 pr-4 lg:px-4">
          <p className="text-xs text-slate-500">Auto-Reply Coverage</p>
          <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900">
            {loading && !analytics
              ? '—'
              : automationRatePct !== null
                ? `${automationRatePct}%`
                : '0%'}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {automationRatePct !== null
              ? 'Matched within selected window'
              : 'Awaiting inbound messages'}
          </p>
        </div>

        <div className="py-3.5 lg:pl-4">
          <p className="text-xs text-slate-500">Top Inquiry Topic</p>
          <p className="mt-1 text-base font-semibold text-slate-900 truncate" title={topTopic?.topic || 'No topics yet'}>
            {loading && !analytics ? '—' : topTopic ? topTopic.topic : 'No topics yet'}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
            {topTopic
              ? `${topTopic.inboundCount} inbound · ${topTopic.triggeredCount} auto-replied`
              : `${commonTopics.length} topics detected`}
          </p>
        </div>
      </div>

      {/* Main Two-Column Bar Chart Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
        {/* Chart 1: Inquiry Distribution by Common Topic (commonTopics BarChart) */}
        <div className="space-y-3 min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Inquiry Distribution by Topic
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Common customer inquiry topics compared against automated reply triggers.
              </p>
            </div>
            <div
              role="group"
              aria-label="Topic chart layout"
              className="inline-flex items-center p-0.5 bg-slate-100 rounded-md shrink-0"
            >
              <button
                type="button"
                onClick={() => setTopicOrientation('vertical')}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  topicOrientation === 'vertical'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Vertical
              </button>
              <button
                type="button"
                onClick={() => setTopicOrientation('horizontal')}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  topicOrientation === 'horizontal'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Horizontal
              </button>
            </div>
          </div>

          <div className="h-72 w-full">
            {loading && !analytics ? (
              <div className="h-full flex items-end justify-around gap-3 px-4 py-6 border border-slate-100 rounded-md bg-slate-50/60">
                {[55, 82, 40, 68, 30].map((pct, idx) => (
                  <div
                    key={idx}
                    className="w-10 bg-slate-200 rounded-t animate-pulse"
                    style={{ height: `${pct}%` }}
                  />
                ))}
              </div>
            ) : topicDistributionData.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-6 py-8 border border-dashed border-slate-200 rounded-md bg-slate-50/40 space-y-2">
                <MessageSquareText className="w-6 h-6 text-slate-400" />
                <p className="text-xs font-medium text-slate-800">
                  No inquiry topics classified yet
                </p>
                <p className="text-xs text-slate-500 max-w-sm">
                  Incoming customer WhatsApp messages are automatically grouped into topics such as Table Reservations, Menu &amp; Specials, Hours &amp; Location, and Takeaway.
                </p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                {topicOrientation === 'horizontal' ? (
                  <BarChart
                    data={topicDistributionData}
                    layout="vertical"
                    margin={{ top: 8, right: 16, left: 16, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="topic"
                      width={122}
                      tick={{ fontSize: 11, fill: '#334155' }}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        fontSize: '12px',
                        borderRadius: '6px',
                        border: '1px solid #e2e8f0',
                        backgroundColor: '#ffffff',
                      }}
                      labelFormatter={(_label, payload) =>
                        payload?.[0]?.payload?.fullTopic || String(_label)
                      }
                    />
                    <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                    <Bar
                      dataKey="inboundCount"
                      name="Inbound Inquiries"
                      fill="#0f172a"
                      radius={[0, 4, 4, 0]}
                      maxBarSize={20}
                    />
                    <Bar
                      dataKey="triggeredCount"
                      name="Auto-Replies Triggered"
                      fill="#059669"
                      radius={[0, 4, 4, 0]}
                      maxBarSize={20}
                    />
                  </BarChart>
                ) : (
                  <BarChart
                    data={topicDistributionData}
                    margin={{ top: 8, right: 12, left: -12, bottom: 28 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="topic"
                      interval={0}
                      angle={-16}
                      textAnchor="end"
                      height={54}
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        fontSize: '12px',
                        borderRadius: '6px',
                        border: '1px solid #e2e8f0',
                        backgroundColor: '#ffffff',
                      }}
                      labelFormatter={(_label, payload) =>
                        payload?.[0]?.payload?.fullTopic || String(_label)
                      }
                    />
                    <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '4px' }} />
                    <Bar
                      dataKey="inboundCount"
                      name="Inbound Inquiries"
                      fill="#0f172a"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                    />
                    <Bar
                      dataKey="triggeredCount"
                      name="Auto-Replies Triggered"
                      fill="#059669"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                    />
                  </BarChart>
                )}
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Chart 2: Daily Volume Bar Chart (dailyVolume) */}
        <div className="space-y-3 min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Daily Message &amp; Auto-Reply Volume ({windowDays} Days)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Day-by-day inbound customer messages versus triggered automated replies.
              </p>
            </div>
            {peakDay && hasDailyActivity && (
              <span className="text-[11px] font-mono tabular-nums text-slate-600 shrink-0">
                Peak: {peakDay.label} ({peakDay.inboundCount} in / {peakDay.triggeredCount} auto)
              </span>
            )}
          </div>

          <div className="h-72 w-full">
            {loading && !analytics ? (
              <div className="h-full flex items-end justify-around gap-2 px-4 py-6 border border-slate-100 rounded-md bg-slate-50/60">
                {[30, 50, 42, 74, 62, 85, 45].map((pct, idx) => (
                  <div
                    key={idx}
                    className="w-6 bg-slate-200 rounded-t animate-pulse"
                    style={{ height: `${pct}%` }}
                  />
                ))}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={dailyVolume}
                  margin={{ top: 8, right: 12, left: -12, bottom: 16 }}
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
                  <Tooltip
                    contentStyle={{
                      fontSize: '12px',
                      borderRadius: '6px',
                      border: '1px solid #e2e8f0',
                      backgroundColor: '#ffffff',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '4px' }} />
                  <Bar
                    dataKey="inboundCount"
                    name="Inbound Messages"
                    fill="#475569"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={24}
                  />
                  <Bar
                    dataKey="triggeredCount"
                    name="Triggered Auto-Replies"
                    fill="#059669"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={24}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
          {!loading && !hasDailyActivity && (
            <p className="text-[11px] text-slate-500">
              No inbound inquiries or automated replies recorded in the last {windowDays} days. Connect Meta webhooks to receive and analyze live customer inquiries.
            </p>
          )}
        </div>
      </div>

      {/* Topic Breakdown Data Grid (Compact Tabular Ledger) */}
      {commonTopics.length > 0 && (
        <div className="pt-4 border-t border-slate-200 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-900">
              Inquiry Topic Breakdown
            </h3>
            <span className="text-[11px] text-slate-500 font-mono tabular-nums">
              {commonTopics.length} topic categor{commonTopics.length === 1 ? 'y' : 'ies'} tracked
            </span>
          </div>

          <ResponsiveTableContainer>
            <table className="w-full text-left text-xs">
              <thead className="text-[11px] text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2 pr-4 font-medium">Topic</th>
                  <th className="py-2 px-3 font-medium text-right">Inbound</th>
                  <th className="py-2 px-3 font-medium text-right">Auto-Replied</th>
                  <th className="py-2 pl-3 font-medium text-right">Inquiry Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {commonTopics.map((topic) => {
                  const sharePct =
                    totalTopicInbound > 0
                      ? Math.round((topic.inboundCount / totalTopicInbound) * 100)
                      : 0;
                  return (
                    <tr key={topic.category} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2.5 pr-4 font-medium text-slate-900">{topic.topic}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                        {topic.inboundCount}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 font-medium">
                        {topic.triggeredCount}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <div className="w-20 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-emerald-600 rounded-full"
                              style={{ width: `${sharePct}%` }}
                            />
                          </div>
                          <span className="font-mono tabular-nums text-slate-600 w-9 text-right">
                            {sharePct}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ResponsiveTableContainer>
        </div>
      )}
    </section>
  );
}
