import React from 'react';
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
import { Activity, Bot, Clock, MessageSquareText, Phone, RefreshCw } from 'lucide-react';
import type { WhatsappAutoReplyAnalytics } from '../lib/api';

interface RecentAutoReplyTriggersWidgetProps {
  analytics: WhatsappAutoReplyAnalytics | null;
  loading?: boolean;
  onRefresh?: () => void;
  onOpenAnalytics?: () => void;
  onOpenSettings?: () => void;
}

export function RecentAutoReplyTriggersWidget({
  analytics,
  loading = false,
  onRefresh,
  onOpenAnalytics,
  onOpenSettings,
}: RecentAutoReplyTriggersWidgetProps) {
  const recent = analytics?.recentTriggers || [];

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-md bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
            <Bot className="w-4 h-4 text-emerald-700" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Recent Auto-Reply Triggers (Last 5)
            </h3>
            <p className="text-[11px] text-slate-500">
              Latest automated WhatsApp responses hit by incoming customer inquiries.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onOpenAnalytics && (
            <button
              type="button"
              onClick={onOpenAnalytics}
              className="px-2.5 py-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 cursor-pointer"
            >
              Auto-Reply Analytics
            </button>
          )}
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              aria-label="Refresh recent auto-reply triggers"
              className="p-1.5 text-slate-500 hover:text-slate-900 border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>
      </div>

      {loading && !analytics ? (
        <div className="py-6 text-center text-xs text-slate-500">
          Loading recent automated responses...
        </div>
      ) : recent.length === 0 ? (
        <div className="py-5 px-3 text-center border border-dashed border-slate-200 rounded-lg space-y-1.5">
          <p className="text-xs font-medium text-slate-700">
            No automated responses triggered yet.
          </p>
          <p className="text-[11px] text-slate-500">
            Enable the Auto-Reply Engine and rules in CRM Settings to automatically respond when live customer inquiries arrive via WhatsApp.
          </p>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="mt-1 inline-flex px-2.5 py-1 text-[11px] font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
            >
              Configure Auto-Replies
            </button>
          )}
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {recent.slice(0, 5).map((ev) => (
            <div
              key={ev.id}
              className="py-2.5 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 text-xs"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-slate-900 truncate">{ev.ruleTitle}</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                    {ev.deliveryMode === 'meta_cloud_api' ? 'Meta Live' : 'Inbox Sandbox'}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-slate-600 font-mono">
                  <span className="inline-flex items-center gap-1">
                    <Phone className="w-3 h-3 text-emerald-700" />
                    <span>{ev.customerPhone ? `+${ev.customerPhone}` : 'Unknown Phone'}</span>
                  </span>
                  {ev.customerName && (
                    <span className="font-sans text-slate-500">({ev.customerName})</span>
                  )}
                </div>
              </div>
              <div className="inline-flex items-center gap-1 text-[11px] text-slate-500 font-mono shrink-0">
                <Clock className="w-3 h-3 text-slate-400" />
                <span>
                  {new Date(ev.timestamp).toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface WhatsAppAutoReplyAnalyticsSectionProps {
  analytics: WhatsappAutoReplyAnalytics | null;
  loading?: boolean;
  onRefresh: () => void;
  onOpenSettings?: () => void;
}

export function WhatsAppAutoReplyAnalyticsSection({
  analytics,
  loading = false,
  onRefresh,
  onOpenSettings,
}: WhatsAppAutoReplyAnalyticsSectionProps) {
  const triggersPerRuleData = (analytics?.triggersPerRule || []).map((r) => ({
    name: r.ruleTitle.length > 22 ? `${r.ruleTitle.slice(0, 20)}…` : r.ruleTitle,
    fullName: r.ruleTitle,
    triggers: r.triggerCount,
    category: r.categoryLabel,
  }));

  const commonTopicsData = (analytics?.commonTopics || []).map((t) => ({
    topic: t.topic,
    inbound: t.inboundCount,
    autoReplied: t.triggeredCount,
  }));

  const dailyVolumeData = analytics?.dailyVolume || [];

  return (
    <div className="space-y-5">
      {/* Section Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4 text-emerald-700" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold text-slate-900">
                  Auto-Reply Analytics
                </h3>
                <span
                  className={`text-[10px] font-medium px-2 py-0.5 rounded border ${
                    analytics?.engineEnabled
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  {analytics?.engineEnabled ? 'Engine Active' : 'Engine Paused'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Trigger distribution per automated rule, customer conversation topics, and daily response volume.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                Manage Rules
              </button>
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-slate-500">Total Auto-Replies Triggered</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-700">
              {analytics ? analytics.totalTriggers : '—'}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-slate-500">Active Rules</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
              {analytics ? `${analytics.activeRulesCount} / ${analytics.totalRulesCount}` : '—'}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-slate-500">Inbound Inquiries Analyzed</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
              {analytics ? analytics.inboundMessagesCount : '—'}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-slate-500">Topics Detected</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
              {analytics ? analytics.commonTopics.length : '—'}
            </div>
          </div>
        </div>
      </div>

      {/* Charts Grid: Trigger Counts Per Rule + Common Conversation Topics */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* BarChart 1: Trigger Counts per Rule */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <div>
            <h4 className="text-sm font-semibold text-slate-900">
              Trigger Counts per Rule
            </h4>
            <p className="text-xs text-slate-500">
              Total times each configured WhatsApp auto-reply rule matched and responded.
            </p>
          </div>
          {triggersPerRuleData.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg p-6">
              <Bot className="w-7 h-7 text-slate-300 mb-2" />
              <p>No auto-reply rules configured yet.</p>
              <p className="text-[11px] text-slate-400 mt-1">
                Load presets or create a rule in CRM Settings to track per-rule trigger counts.
              </p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={triggersPerRuleData}
                  margin={{ top: 10, right: 16, left: -10, bottom: 24 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#475569' }}
                    interval={0}
                    angle={-15}
                    textAnchor="end"
                    height={52}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip
                    formatter={(value: any) => [`${value} triggers`, 'Triggers']}
                    labelFormatter={(_label, payload) =>
                      payload?.[0]?.payload?.fullName || String(_label)
                    }
                  />
                  <Bar dataKey="triggers" name="Triggers" fill="#059669" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* BarChart 2: Common Conversation Topics */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <div>
            <h4 className="text-sm font-semibold text-slate-900">
              Common Conversation Topics
            </h4>
            <p className="text-xs text-slate-500">
              Distribution of customer inquiry topics and automated responses across WhatsApp conversations.
            </p>
          </div>
          {commonTopicsData.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg p-6">
              <MessageSquareText className="w-7 h-7 text-slate-300 mb-2" />
              <p>No WhatsApp conversation topics recorded yet.</p>
              <p className="text-[11px] text-slate-400 mt-1">
                Incoming WhatsApp inquiries will automatically group by topic (Reservations, Menu, Hours, Takeaway, Catering).
              </p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={commonTopicsData}
                  margin={{ top: 10, right: 16, left: -10, bottom: 24 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="topic"
                    tick={{ fontSize: 11, fill: '#475569' }}
                    interval={0}
                    angle={-15}
                    textAnchor="end"
                    height={52}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar
                    dataKey="inbound"
                    name="Inbound Inquiries"
                    fill="#0f172a"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="autoReplied"
                    name="Auto-Replies"
                    fill="#10b981"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* LineChart 3: Daily Volume of Triggered Auto-Replies Over Time + Recent 5 Triggers Widget */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <div>
            <h4 className="text-sm font-semibold text-slate-900">
              Daily Volume of Triggered Auto-Replies (Last 14 Days)
            </h4>
            <p className="text-xs text-slate-500">
              Daily automated responses dispatched vs. total inbound WhatsApp customer messages over time.
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={dailyVolumeData}
                margin={{ top: 10, right: 20, left: -10, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip />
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
                  stroke="#0f172a"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  dot={{ r: 2.5, fill: '#0f172a' }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-1">
          <RecentAutoReplyTriggersWidget
            analytics={analytics}
            loading={loading}
            onRefresh={onRefresh}
            onOpenSettings={onOpenSettings}
          />
        </div>
      </div>
    </div>
  );
}
