import React, { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CalendarClock, TrendingDown, TrendingUp } from 'lucide-react';
import type { WorkspaceData } from '../lib/api';
import {
  buildSevenDayDemandForecast,
  type DemandForecastPoint,
  type ForecastLookbackDays,
} from '../lib/demandForecast';

interface DemandForecastChartProps {
  workspace: WorkspaceData;
  onNavigate?: (moduleId: string) => void;
}

type ForecastMetricMode = 'orders' | 'revenue';

const LOOKBACK_OPTIONS: Array<{ days: ForecastLookbackDays; label: string }> = [
  { days: 7, label: '7D History' },
  { days: 14, label: '14D History' },
  { days: 30, label: '30D History' },
];

function formatInr(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

function formatInrCompact(val: number): string {
  if (!Number.isFinite(val)) return '₹0';
  if (Math.abs(val) >= 100000) return `₹${(val / 100000).toFixed(1)}L`;
  if (Math.abs(val) >= 1000) return `₹${(val / 1000).toFixed(val >= 10000 ? 0 : 1)}k`;
  return `₹${Math.round(val)}`;
}

function ForecastTooltip({
  active,
  payload,
  metricMode,
}: {
  active?: boolean;
  payload?: Array<{ payload?: DemandForecastPoint }>;
  metricMode: ForecastMetricMode;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-md shadow-md p-3 text-xs space-y-2 min-w-[220px]">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-1.5">
        <span className="font-semibold text-slate-900">{point.fullDateLabel}</span>
        <span
          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
            point.isForecast
              ? 'bg-blue-50 text-blue-800 border border-blue-200'
              : 'bg-slate-100 text-slate-700'
          }`}
        >
          {point.isForecast ? '7D FORECAST' : 'ACTUAL POS'}
        </span>
      </div>

      {!point.isForecast ? (
        <div className="space-y-1 font-mono tabular-nums">
          <div className="flex items-center justify-between gap-4">
            <span className="font-sans text-slate-600">Actual Order Volume</span>
            <span className="font-semibold text-slate-900">
              {(point.actualOrders ?? 0).toLocaleString('en-IN')} orders
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="font-sans text-slate-600">Verified Net Sales</span>
            <span className="font-semibold text-emerald-700">{formatInr(point.actualNetSales)}</span>
          </div>
        </div>
      ) : (
        <div className="space-y-1.5 font-mono tabular-nums">
          <div className="flex items-center justify-between gap-4">
            <span className="font-sans text-slate-600">Anticipated Orders</span>
            <span className="font-bold text-blue-700">
              {(point.predictedOrders ?? 0).toLocaleString('en-IN')} orders
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="font-sans text-slate-600">80% Confidence Band</span>
            <span className="text-slate-700">
              {metricMode === 'orders'
                ? `${point.lowerBoundOrders ?? 0} – ${point.upperBoundOrders ?? 0} orders`
                : `${formatInr(point.lowerBoundRevenue)} – ${formatInr(point.upperBoundRevenue)}`}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="font-sans text-slate-600">Projected Revenue</span>
            <span className="font-semibold text-emerald-700">{formatInr(point.predictedRevenue)}</span>
          </div>
          <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between text-[11px] font-sans">
            <span className="text-slate-500">
              {point.dayOfWeek} seasonality:{' '}
              <strong className="font-mono text-slate-800">
                {(point.seasonalIndex ?? 1).toFixed(2)}×
              </strong>
            </span>
            {point.prepHint && (
              <span className="font-semibold text-slate-800">{point.prepHint}</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function DemandForecastChart({ workspace, onNavigate }: DemandForecastChartProps) {
  const [lookbackDays, setLookbackDays] = useState<ForecastLookbackDays>(14);
  const [metricMode, setMetricMode] = useState<ForecastMetricMode>('orders');

  const forecast = useMemo(
    () => buildSevenDayDemandForecast(workspace.posSalesSummaries || [], lookbackDays),
    [workspace.posSalesSummaries, lookbackDays]
  );

  const confidenceBadge =
    forecast.confidence === 'high'
      ? { label: 'High Confidence', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' }
      : forecast.confidence === 'medium'
      ? { label: 'Medium Confidence', cls: 'bg-blue-50 text-blue-800 border-blue-200' }
      : forecast.confidence === 'low'
      ? { label: 'Low Sample Baseline', cls: 'bg-amber-50 text-amber-800 border-amber-200' }
      : { label: 'Awaiting POS History', cls: 'bg-slate-100 text-slate-700 border-slate-300' };

  return (
    <section
      aria-label="7-Day Demand Forecast"
      className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 shadow-xs"
    >
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Demand Forecast (7-Day Order Volume Prediction)
            </h2>
            <span
              className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold border ${confidenceBadge.cls}`}
            >
              {confidenceBadge.label}
            </span>
            {forecast.summary.trendDeltaPct !== null && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono font-semibold border ${
                  forecast.summary.trendDeltaPct >= 0
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {forecast.summary.trendDeltaPct >= 0 ? (
                  <TrendingUp className="w-3 h-3" />
                ) : (
                  <TrendingDown className="w-3 h-3" />
                )}
                <span>
                  {forecast.summary.trendDeltaPct >= 0 ? '+' : ''}
                  {forecast.summary.trendDeltaPct.toFixed(1)}% vs recent avg
                </span>
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">{forecast.methodologyNote}</p>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            className="inline-flex border border-slate-300 rounded-md overflow-hidden text-xs bg-slate-50"
            role="group"
            aria-label="Forecast Metric"
          >
            <button
              type="button"
              onClick={() => setMetricMode('orders')}
              className={`px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
                metricMode === 'orders'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              Order Volume
            </button>
            <button
              type="button"
              onClick={() => setMetricMode('revenue')}
              className={`px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
                metricMode === 'revenue'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              Projected Revenue (₹)
            </button>
          </div>

          <div
            className="inline-flex border border-slate-300 rounded-md overflow-hidden text-xs bg-slate-50"
            role="group"
            aria-label="Historical Lookback"
          >
            {LOOKBACK_OPTIONS.map((opt) => (
              <button
                key={opt.days}
                type="button"
                onClick={() => setLookbackDays(opt.days)}
                className={`px-2.5 py-1.5 font-mono font-medium cursor-pointer transition-colors ${
                  lookbackDays === opt.days
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-md">
          <p className="text-[11px] font-medium text-slate-500">Next 7 Days Anticipated Orders</p>
          <p className="font-mono tabular-nums text-xl font-bold text-blue-700 mt-0.5">
            {forecast.hasData ? forecast.summary.projected7DayOrders.toLocaleString('en-IN') : '—'}
          </p>
          <p className="text-[11px] text-slate-500 font-mono">
            {forecast.hasData && forecast.summary.avgDailyPredictedOrders !== null
              ? `Avg ${forecast.summary.avgDailyPredictedOrders.toLocaleString('en-IN')} orders/day`
              : 'Sync POS daily history'}
          </p>
        </div>

        <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-md">
          <p className="text-[11px] font-medium text-slate-500">Projected 7-Day Revenue</p>
          <p className="font-mono tabular-nums text-xl font-bold text-slate-900 mt-0.5">
            {forecast.hasData ? formatInr(forecast.summary.projected7DayRevenue) : '—'}
          </p>
          <p className="text-[11px] text-slate-500 font-mono">
            {forecast.summary.trailingAvgOrderValue !== null
              ? `At trailing AOV ${formatInr(forecast.summary.trailingAvgOrderValue)}`
              : 'Awaiting verified AOV'}
          </p>
        </div>

        <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-md">
          <p className="text-[11px] font-medium text-slate-500">Historical Daily Avg</p>
          <p className="font-mono tabular-nums text-xl font-bold text-slate-900 mt-0.5">
            {forecast.hasData && forecast.summary.historicalAvgDailyOrders !== null
              ? `${forecast.summary.historicalAvgDailyOrders.toLocaleString('en-IN')}`
              : '—'}
          </p>
          <p className="text-[11px] text-slate-500 font-mono">
            {forecast.hasData ? `Based on ${forecast.historyDaysUsed} POS days` : 'Unverified'}
          </p>
        </div>

        <div className="p-3.5 bg-blue-50/60 border border-blue-200 rounded-md">
          <p className="text-[11px] font-medium text-blue-900">Busiest Anticipated Day</p>
          <p className="font-mono tabular-nums text-xl font-bold text-blue-900 mt-0.5">
            {forecast.summary.peakForecastDay
              ? `${forecast.summary.peakForecastDay.predictedOrders.toLocaleString('en-IN')} orders`
              : '—'}
          </p>
          <p className="text-[11px] text-blue-800 font-mono">
            {forecast.summary.peakForecastDay
              ? `${forecast.summary.peakForecastDay.dayOfWeek}, ${forecast.summary.peakForecastDay.label} (up to ${forecast.summary.peakForecastDay.upperBoundOrders})`
              : 'Awaiting POS history'}
          </p>
        </div>
      </div>

      {/* Main Chart or Honest Empty State */}
      {!forecast.hasData ? (
        <div className="h-64 bg-slate-50 border border-dashed border-slate-300 rounded-lg flex flex-col items-center justify-center p-6 text-center space-y-3">
          <div className="w-10 h-10 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-500">
            <CalendarClock className="w-5 h-5" />
          </div>
          <div className="space-y-1 max-w-md">
            <p className="text-sm font-semibold text-slate-900">
              Historical Sales Volume Required for 7-Day Forecast
            </p>
            <p className="text-xs text-slate-500">
              Connect Paanagam POS in read-only GET mode or import historical daily sales summaries to plot anticipated order volume and kitchen prep capacity for the next 7 days.
            </p>
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('pos')}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
            >
              Open POS Sync Settings
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-800 inline-block" />
                <span>
                  Historical Actual {metricMode === 'orders' ? '(Orders)' : '(Net Sales ₹)'}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 border-t-2 border-dashed border-blue-600 inline-block" />
                <span>
                  7-Day Forecast {metricMode === 'orders' ? '(Anticipated Orders)' : '(Projected ₹)'}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-2.5 rounded-xs bg-blue-500/20 border border-blue-300 inline-block" />
                <span>80% Prediction Confidence Band</span>
              </span>
            </div>
            <span className="font-mono text-slate-400">
              History → Next 7 Days ({forecast.forecastDays[0]?.label} –{' '}
              {forecast.forecastDays[forecast.forecastDays.length - 1]?.label})
            </span>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={forecast.points}
                margin={{ top: 14, right: 16, left: 4, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                  minTickGap={12}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                  tickFormatter={(v) =>
                    metricMode === 'orders' ? `${Math.round(Number(v))}` : formatInrCompact(Number(v))
                  }
                  width={metricMode === 'orders' ? 46 : 58}
                />
                <Tooltip content={<ForecastTooltip metricMode={metricMode} />} />

                {/* Subtle Shaded Forecast Zone */}
                {forecast.forecastStartLabel && forecast.forecastEndLabel && (
                  <ReferenceArea
                    x1={forecast.forecastStartLabel}
                    x2={forecast.forecastEndLabel}
                    fill="#eff6ff"
                    fillOpacity={0.55}
                  />
                )}

                {forecast.forecastStartLabel && (
                  <ReferenceLine
                    x={forecast.forecastStartLabel}
                    stroke="#2563eb"
                    strokeDasharray="4 4"
                    label={{
                      value: 'Forecast Start',
                      position: 'insideTopRight',
                      fill: '#1d4ed8',
                      fontSize: 10,
                      fontWeight: 600,
                    }}
                  />
                )}

                {/* Stacked 80% Confidence Interval Band */}
                <Area
                  type="monotone"
                  dataKey={metricMode === 'orders' ? 'bandBase' : 'revenueBandBase'}
                  stackId="confidenceBand"
                  stroke="none"
                  fill="transparent"
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey={metricMode === 'orders' ? 'bandSpread' : 'revenueBandSpread'}
                  stackId="confidenceBand"
                  stroke="none"
                  fill="#3b82f6"
                  fillOpacity={0.18}
                  isAnimationActive={false}
                />

                {/* Historical Volume Bars (subtle context) */}
                <Bar
                  dataKey={metricMode === 'orders' ? 'actualOrders' : 'actualNetSales'}
                  fill="#0f172a"
                  fillOpacity={0.14}
                  radius={[3, 3, 0, 0]}
                  maxBarSize={24}
                />

                {/* Solid Historical Line */}
                <Line
                  type="monotone"
                  dataKey={metricMode === 'orders' ? 'actualOrders' : 'actualNetSales'}
                  name={metricMode === 'orders' ? 'Actual Orders' : 'Actual Net Sales'}
                  stroke="#0f172a"
                  strokeWidth={2.25}
                  dot={{ r: 2.5, fill: '#0f172a' }}
                  activeDot={{ r: 5, fill: '#0f172a', stroke: '#ffffff', strokeWidth: 2 }}
                  connectNulls={false}
                />

                {/* Dashed 7-Day Future Prediction Line */}
                <Line
                  type="monotone"
                  dataKey={metricMode === 'orders' ? 'predictedOrders' : 'predictedRevenue'}
                  name={metricMode === 'orders' ? 'Predicted Orders' : 'Projected Revenue'}
                  stroke="#2563eb"
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                  dot={{ r: 3.5, fill: '#2563eb', stroke: '#ffffff', strokeWidth: 1.5 }}
                  activeDot={{ r: 5.5, fill: '#1d4ed8', stroke: '#ffffff', strokeWidth: 2 }}
                  connectNulls={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* 7-Day Kitchen Prep & Order Volume Forecast Strip */}
          <div className="pt-3 border-t border-slate-100">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2.5">
              Next 7 Days Anticipated Order Volume &amp; Prep Load
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              {forecast.forecastDays.map((day) => {
                const hintStyle =
                  day.prepHint === 'Peak Prep'
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : day.prepHint === 'Elevated'
                    ? 'bg-blue-50 text-blue-800 border-blue-200'
                    : day.prepHint === 'Light'
                    ? 'bg-slate-100 text-slate-600 border-slate-200'
                    : 'bg-emerald-50 text-emerald-800 border-emerald-200';
                return (
                  <div
                    key={day.date}
                    className="p-2.5 bg-slate-50/80 border border-slate-200 rounded-md space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-semibold text-slate-900">{day.dayOfWeek}</span>
                      <span className="font-mono text-[10px] text-slate-500">{day.label}</span>
                    </div>
                    <p className="font-mono tabular-nums text-base font-bold text-blue-700">
                      {day.predictedOrders?.toLocaleString('en-IN')}
                      <span className="text-[10px] font-sans font-normal text-slate-500 ml-1">
                        orders
                      </span>
                    </p>
                    <p className="font-mono text-[10px] text-slate-500">
                      Range: {day.lowerBoundOrders}–{day.upperBoundOrders}
                    </p>
                    <div className="pt-0.5 flex items-center justify-between gap-1">
                      <span className="font-mono text-[10px] text-slate-700 font-medium">
                        {formatInr(day.predictedRevenue)}
                      </span>
                    </div>
                    {day.prepHint && (
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-medium border ${hintStyle}`}
                      >
                        {day.prepHint}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
