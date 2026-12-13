import React, { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, BarChart3, TrendingDown, TrendingUp } from 'lucide-react';
import type { WorkspaceData } from '../lib/api';
import {
  buildDailySalesTrendSeries,
  type DailySalesTrendPoint,
  type SalesTrendWindowKey,
} from '../lib/dailySalesTrend';

interface DailySalesVolumeTrendChartProps {
  workspace: WorkspaceData;
  onNavigate: (moduleId: string) => void;
}

type TrendViewMode = 'combined' | 'revenue' | 'orders';

const WINDOW_OPTIONS: Array<{ id: SalesTrendWindowKey; label: string }> = [
  { id: '7d', label: '7D' },
  { id: '14d', label: '14D' },
  { id: '30d', label: '30D' },
  { id: 'all', label: 'All' },
];

const VIEW_MODES: Array<{ id: TrendViewMode; label: string }> = [
  { id: 'combined', label: 'Sales & Orders' },
  { id: 'revenue', label: 'Gross vs Net' },
  { id: 'orders', label: 'Orders & AOV' },
];

function formatInrCompact(value: number): string {
  if (!Number.isFinite(value)) return '₹0';
  if (Math.abs(value) >= 100000) {
    return `₹${(value / 100000).toFixed(1)}L`;
  }
  if (Math.abs(value) >= 1000) {
    return `₹${(value / 1000).toFixed(value >= 10000 ? 0 : 1)}k`;
  }
  return `₹${Math.round(value)}`;
}

function formatInrFull(value: number | null | undefined, decimals = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `₹${value.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function CustomSalesTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: DailySalesTrendPoint }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-md shadow-md p-3 text-xs space-y-2 min-w-[200px]">
      <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-1.5">
        <span className="font-semibold text-slate-900">{point.fullDateLabel}</span>
        <span className="font-mono text-[10px] text-slate-500">{point.date}</span>
      </div>
      <div className="space-y-1 font-mono tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="font-sans text-slate-600">Net Sales</span>
          <span className="font-semibold text-emerald-700">{formatInrFull(point.netSales)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="font-sans text-slate-600">Gross Sales</span>
          <span className="font-medium text-slate-900">{formatInrFull(point.grossSales)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="font-sans text-slate-600">Order Volume</span>
          <span className="font-semibold text-blue-700">{point.orderCount.toLocaleString('en-IN')} orders</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="font-sans text-slate-600">Avg Ticket (AOV)</span>
          <span className="font-medium text-slate-900">{formatInrFull(point.avgOrderValue, 2)}</span>
        </div>
      </div>
      {(point.dineInOrders !== null || point.takeawayOrders !== null || point.deliveryOrders !== null) && (
        <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500 font-mono">
          <span>Dine-in {point.dineInOrders ?? '—'}</span>
          <span>·</span>
          <span>Takeaway {point.takeawayOrders ?? '—'}</span>
          <span>·</span>
          <span>Deliv {point.deliveryOrders ?? '—'}</span>
        </div>
      )}
    </div>
  );
}

export function DailySalesVolumeTrendChart({
  workspace,
  onNavigate,
}: DailySalesVolumeTrendChartProps) {
  const [windowKey, setWindowKey] = useState<SalesTrendWindowKey>('30d');
  const [viewMode, setViewMode] = useState<TrendViewMode>('combined');

  const trend = useMemo(
    () => buildDailySalesTrendSeries(
      (workspace.posSalesSummaries || []).filter(row =>
        row.periodType === 'daily' && Boolean(row.sourceProvider?.trim()) &&
        row.sourceProvider.trim().toLowerCase() !== 'pbos_orders'),
      windowKey
    ),
    [workspace.posSalesSummaries, windowKey]
  );

  return (
    <section
      aria-label="Daily Sales Volume Trend"
      className="bg-white border border-slate-200 rounded-lg p-5 space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Daily Sales Volume Trend
            </h2>
            {trend.deltaPctVsPrior !== null && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono font-semibold border ${
                  trend.deltaPctVsPrior >= 0
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-red-50 text-red-800 border-red-200'
                }`}
              >
                {trend.deltaPctVsPrior >= 0 ? (
                  <TrendingUp className="w-3 h-3" />
                ) : (
                  <TrendingDown className="w-3 h-3" />
                )}
                <span>
                  {trend.deltaPctVsPrior >= 0 ? '+' : ''}
                  {trend.deltaPctVsPrior.toFixed(1)}% vs prior
                </span>
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Reported daily POS net revenue and order throughput for {workspace.restaurant.name} · Currency: INR (₹)
          </p>
        </div>

        {/* Right Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex border border-slate-200 rounded-md overflow-hidden text-xs bg-slate-50"
            role="group"
            aria-label="Chart Metric Mode"
          >
            {VIEW_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setViewMode(m.id)}
                className={`px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
                  viewMode === m.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div
            className="inline-flex border border-slate-200 rounded-md overflow-hidden text-xs bg-slate-50"
            role="group"
            aria-label="Sales Trend Window"
          >
            {WINDOW_OPTIONS.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => setWindowKey(w.id)}
                className={`px-2.5 py-1.5 font-mono font-medium cursor-pointer transition-colors ${
                  windowKey === w.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('business_intelligence')}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap"
          >
            <span>Unit Economics</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Inline Performance Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-md">
          <p className="text-[11px] font-medium text-slate-500">
            Window Net Sales ({windowKey.toUpperCase()})
          </p>
          <p className="font-mono tabular-nums text-lg font-semibold text-slate-900 mt-0.5">
            {trend.hasData ? formatInrFull(trend.totalNetSales) : '—'}
          </p>
          <p className="text-[11px] text-slate-500 font-mono">
            {trend.hasData ? `Gross: ${formatInrFull(trend.totalGrossSales)}` : 'Sync POS ledger'}
          </p>
        </div>

        <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-md">
          <p className="text-[11px] font-medium text-slate-500">Daily Avg Net Sales</p>
          <p className="font-mono tabular-nums text-lg font-semibold text-slate-900 mt-0.5">
            {trend.hasData ? formatInrFull(trend.avgDailyNetSales) : '—'}
          </p>
          <p className="text-[11px] text-slate-500 font-mono">
            {trend.hasData ? `Across ${trend.points.length} active days` : 'Unverified'}
          </p>
        </div>

        <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-md">
          <p className="text-[11px] font-medium text-slate-500">Total Orders &amp; AOV</p>
          <p className="font-mono tabular-nums text-lg font-semibold text-slate-900 mt-0.5">
            {trend.hasData ? trend.totalOrders.toLocaleString('en-IN') : '—'}
          </p>
          <p className="text-[11px] text-slate-500 font-mono">
            {trend.hasData && trend.avgTicketSize !== null
              ? `Avg Ticket: ${formatInrFull(trend.avgTicketSize, 2)}`
              : 'No order telemetry'}
          </p>
        </div>

        <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-md">
          <p className="text-[11px] font-medium text-slate-500">Peak Sales Day</p>
          <p className="font-mono tabular-nums text-lg font-semibold text-emerald-700 mt-0.5">
            {trend.peakDay ? formatInrFull(trend.peakDay.netSales) : '—'}
          </p>
          <p className="text-[11px] text-slate-500 font-mono">
            {trend.peakDay
              ? `${trend.peakDay.label} · ${trend.peakDay.orderCount.toLocaleString('en-IN')} orders`
              : 'Awaiting POS sync'}
          </p>
        </div>
      </div>

      {/* Main Recharts Visualization or Zero-Fabrication Empty State */}
      {!trend.hasData ? (
        <div className="h-64 bg-slate-50 border border-dashed border-slate-300 rounded-md flex flex-col items-center justify-center p-6 text-center space-y-3">
          <div className="w-10 h-10 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-500">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div className="space-y-1 max-w-md">
            <p className="text-sm font-semibold text-slate-900">
              No Daily POS Sales Telemetry Available Yet
            </p>
            <p className="text-xs text-slate-500">
              Check the authenticated POS connection. Historical summaries are reported data, not certified authoritative exports.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('ecosystem:registry')}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
            >
              Check POS Connection
            </button>
            <button
              type="button"
              onClick={() => onNavigate('business_intelligence')}
              className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
            >
              Open Business Intelligence
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
            <div className="flex flex-wrap items-center gap-4">
              {viewMode === 'combined' && (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
                    <span>Daily Net Sales (₹)</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-blue-500/75 inline-block" />
                    <span>Daily Orders (Count)</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 border-t border-dashed border-slate-500 inline-block" />
                    <span>Period Avg ({formatInrFull(trend.avgDailyNetSales)})</span>
                  </span>
                </>
              )}
              {viewMode === 'revenue' && (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-slate-800 inline-block" />
                    <span>Gross Sales (₹)</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
                    <span>Net Sales (₹)</span>
                  </span>
                </>
              )}
              {viewMode === 'orders' && (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 inline-block" />
                    <span>Daily Orders</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" />
                    <span>Avg Order Value (₹)</span>
                  </span>
                </>
              )}
            </div>
            <span className="font-mono text-slate-400">
              {trend.points[0]?.label} – {trend.points[trend.points.length - 1]?.label}
            </span>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={trend.points}
                margin={{ top: 12, right: 12, left: 4, bottom: 4 }}
              >
                <defs>
                  <linearGradient id="dailyNetSalesGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#059669" stopOpacity={0.24} />
                    <stop offset="95%" stopColor="#059669" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="dailyGrossSalesGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0f172a" stopOpacity={0.14} />
                    <stop offset="95%" stopColor="#0f172a" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                  minTickGap={16}
                />

                {viewMode === 'combined' && (
                  <>
                    <YAxis
                      yAxisId="sales"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v) => formatInrCompact(Number(v))}
                      width={56}
                    />
                    <YAxis
                      yAxisId="orders"
                      orientation="right"
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      tickLine={false}
                      axisLine={false}
                      width={42}
                    />
                    <Tooltip content={<CustomSalesTooltip />} />
                    {trend.avgDailyNetSales !== null && (
                      <ReferenceLine
                        yAxisId="sales"
                        y={trend.avgDailyNetSales}
                        stroke="#64748b"
                        strokeDasharray="4 4"
                      />
                    )}
                    <Bar
                      yAxisId="orders"
                      dataKey="orderCount"
                      name="Orders"
                      fill="#3b82f6"
                      fillOpacity={0.28}
                      radius={[3, 3, 0, 0]}
                      maxBarSize={28}
                    />
                    <Area
                      yAxisId="sales"
                      type="monotone"
                      dataKey="netSales"
                      name="Net Sales (₹)"
                      stroke="#059669"
                      strokeWidth={2.25}
                      fill="url(#dailyNetSalesGrad)"
                      activeDot={{ r: 5, fill: '#059669', stroke: '#ffffff', strokeWidth: 2 }}
                    />
                  </>
                )}

                {viewMode === 'revenue' && (
                  <>
                    <YAxis
                      yAxisId="sales"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v) => formatInrCompact(Number(v))}
                      width={56}
                    />
                    <Tooltip content={<CustomSalesTooltip />} />
                    <Area
                      yAxisId="sales"
                      type="monotone"
                      dataKey="grossSales"
                      name="Gross Sales (₹)"
                      stroke="#0f172a"
                      strokeWidth={1.75}
                      fill="url(#dailyGrossSalesGrad)"
                    />
                    <Area
                      yAxisId="sales"
                      type="monotone"
                      dataKey="netSales"
                      name="Net Sales (₹)"
                      stroke="#059669"
                      strokeWidth={2.25}
                      fill="url(#dailyNetSalesGrad)"
                      activeDot={{ r: 5, fill: '#059669', stroke: '#ffffff', strokeWidth: 2 }}
                    />
                  </>
                )}

                {viewMode === 'orders' && (
                  <>
                    <YAxis
                      yAxisId="orders"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      tickLine={false}
                      axisLine={false}
                      width={46}
                    />
                    <YAxis
                      yAxisId="aov"
                      orientation="right"
                      tick={{ fontSize: 11, fill: '#b45309' }}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v) => `₹${Math.round(Number(v))}`}
                      width={52}
                    />
                    <Tooltip content={<CustomSalesTooltip />} />
                    <Bar
                      yAxisId="orders"
                      dataKey="orderCount"
                      name="Daily Orders"
                      fill="#2563eb"
                      radius={[3, 3, 0, 0]}
                      maxBarSize={28}
                    />
                    <Line
                      yAxisId="aov"
                      type="monotone"
                      dataKey="avgOrderValue"
                      name="Avg Ticket (₹)"
                      stroke="#d97706"
                      strokeWidth={2.25}
                      dot={{ r: 3, fill: '#d97706' }}
                      activeDot={{ r: 5, fill: '#d97706', stroke: '#ffffff', strokeWidth: 2 }}
                    />
                  </>
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </section>
  );
}
