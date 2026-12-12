import { useMemo, useState } from 'react';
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
import { ArrowUpRight, CalendarClock, TrendingDown, TrendingUp } from 'lucide-react';
import type { PosSalesSummary, WorkspaceData } from '../lib/api';
import {
  buildSevenDayDemandForecast,
  type DemandForecastPoint,
  type ForecastLookbackDays,
} from '../lib/demandForecast';

export interface DemandForecastChartProps {
  workspace?: WorkspaceData;
  salesSummaries?: PosSalesSummary[];
  onNavigate?: (moduleId: string) => void;
  onNavigateTarget?: (section: string, subTab?: string) => void;
  sectionHeading?: string;
}

type ForecastMetricMode = 'orders' | 'revenue';

const LOOKBACK_OPTIONS: Array<{ days: ForecastLookbackDays; label: string }> = [
  { days: 7, label: '7D' },
  { days: 14, label: '14D' },
  { days: 30, label: '30D' },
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
    <div className="bg-white dark:bg-[#1C130E] border border-[#E8DEC8] dark:border-[#3E2B21] rounded-lg shadow-lg p-3.5 text-xs space-y-2 min-w-[232px]">
      <div className="flex items-center justify-between gap-3 border-b border-[#E8DEC8] dark:border-[#3E2B21] pb-1.5">
        <span className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
          {point.fullDateLabel}
        </span>
        <span
          className={`text-[11px] font-medium ${
            point.isForecast
              ? 'text-[#C66A32] dark:text-[#D6A437]'
              : 'text-[#6B5142] dark:text-[#D4C2AD]'
          }`}
        >
          {point.isForecast ? '7-Day Forecast' : 'Reported Actual'}
        </span>
      </div>

      {!point.isForecast ? (
        <div className="space-y-1 font-mono tabular-nums">
          <div className="flex items-center justify-between gap-4">
            <span className="font-sans text-[#6B5142] dark:text-[#D4C2AD]">Actual Orders</span>
            <span className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
              {(point.actualOrders ?? 0).toLocaleString('en-IN')} orders
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="font-sans text-[#6B5142] dark:text-[#D4C2AD]">Reported Net Sales</span>
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
              {formatInr(point.actualNetSales)}
            </span>
          </div>
        </div>
      ) : (
        <div className="space-y-1.5 font-mono tabular-nums">
          <div className="flex items-center justify-between gap-4">
            <span className="font-sans text-[#6B5142] dark:text-[#D4C2AD]">Anticipated Orders</span>
            <span className="font-bold text-[#C66A32] dark:text-[#D6A437]">
              {(point.predictedOrders ?? 0).toLocaleString('en-IN')} orders
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="font-sans text-[#6B5142] dark:text-[#D4C2AD]">80% Confidence Band</span>
            <span className="text-[#3B261C] dark:text-[#FFF8E7]">
              {metricMode === 'orders'
                ? `${point.lowerBoundOrders ?? 0}–${point.upperBoundOrders ?? 0} orders`
                : `${formatInr(point.lowerBoundRevenue)}–${formatInr(point.upperBoundRevenue)}`}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="font-sans text-[#6B5142] dark:text-[#D4C2AD]">Projected Revenue</span>
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
              {formatInr(point.predictedRevenue)}
            </span>
          </div>
          <div className="pt-1.5 border-t border-[#E8DEC8] dark:border-[#3E2B21] flex items-center justify-between text-[11px] font-sans">
            <span className="text-[#6B5142] dark:text-[#D4C2AD]">
              {point.dayOfWeek} seasonality:{' '}
              <strong className="font-mono text-[#3B261C] dark:text-[#FFF8E7]">
                {(point.seasonalIndex ?? 1).toFixed(2)}×
              </strong>
            </span>
            {point.prepHint && (
              <span className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                {point.prepHint}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function DemandForecastChart({
  workspace,
  salesSummaries,
  onNavigate,
  onNavigateTarget,
  sectionHeading = '7-Day Predictive Demand Forecast',
}: DemandForecastChartProps) {
  const [lookbackDays, setLookbackDays] = useState<ForecastLookbackDays>(14);
  const [metricMode, setMetricMode] = useState<ForecastMetricMode>('orders');

  const effectiveSummaries = useMemo<PosSalesSummary[]>(() => {
    const primary = Array.isArray(salesSummaries) ? salesSummaries : [];
    const fallback = Array.isArray(workspace?.posSalesSummaries) ? workspace.posSalesSummaries : [];
    if (primary.length === 0) return fallback;
    if (fallback.length === 0) return primary;

    const byDate = new Map<string, PosSalesSummary>();
    for (const row of fallback) {
      const key = String(row.periodDate || '').slice(0, 10);
      if (key) byDate.set(key, row);
    }
    for (const row of primary) {
      const key = String(row.periodDate || '').slice(0, 10);
      if (key) byDate.set(key, row);
    }
    return Array.from(byDate.values()).sort((a, b) =>
      String(a.periodDate || '').localeCompare(String(b.periodDate || ''))
    );
  }, [salesSummaries, workspace?.posSalesSummaries]);

  const forecast = useMemo(
    () => buildSevenDayDemandForecast(effectiveSummaries, lookbackDays),
    [effectiveSummaries, lookbackDays]
  );

  const confidenceMeta =
    forecast.confidence === 'high'
      ? { label: 'High confidence', cls: 'text-emerald-700 dark:text-emerald-400' }
      : forecast.confidence === 'medium'
        ? { label: 'Medium confidence', cls: 'text-[#C66A32] dark:text-[#D6A437]' }
        : forecast.confidence === 'low'
          ? { label: 'Low-sample baseline', cls: 'text-amber-700 dark:text-amber-400' }
          : { label: 'Awaiting POS history', cls: 'text-[#6B5142] dark:text-[#D4C2AD]' };

  const handleOpenPosSync = () => {
    if (onNavigateTarget) {
      onNavigateTarget('automations', 'active_workflows');
    } else if (onNavigate) {
      onNavigate('ecosystem:registry');
    }
  };

  return (
    <section
      aria-label="7-Day Predictive Demand Forecast"
      className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-5"
    >
      <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">Based on reported historical summaries; authoritative POS export has not been verified. Forecasts are estimates, not confirmed sales.</p>
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h2 className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7] flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#C66A32] dark:text-[#D6A437] shrink-0" />
            <span>{sectionHeading}</span>
          </h2>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#6B5142] dark:text-[#D4C2AD]">
            <span className={`font-medium ${confidenceMeta.cls}`}>{confidenceMeta.label}</span>
            {forecast.summary.trendDeltaPct !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className={`inline-flex items-center gap-1 font-mono tabular-nums font-medium ${
                    forecast.summary.trendDeltaPct >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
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
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{forecast.methodologyNote}</span>
          </div>
        </div>

        {/* Interactive Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#FFF8E7] dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21]"
            role="group"
            aria-label="Forecast metric"
          >
            <button
              type="button"
              onClick={() => setMetricMode('orders')}
              className={`px-3 py-1.5 min-h-[32px] text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C66A32] ${
                metricMode === 'orders'
                  ? 'bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C]'
                  : 'text-[#6B5142] dark:text-[#D4C2AD] hover:text-[#3B261C] dark:hover:text-[#FFF8E7]'
              }`}
            >
              Order Volume
            </button>
            <button
              type="button"
              onClick={() => setMetricMode('revenue')}
              className={`px-3 py-1.5 min-h-[32px] text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C66A32] ${
                metricMode === 'revenue'
                  ? 'bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C]'
                  : 'text-[#6B5142] dark:text-[#D4C2AD] hover:text-[#3B261C] dark:hover:text-[#FFF8E7]'
              }`}
            >
              Projected Revenue (₹)
            </button>
          </div>

          <div
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#FFF8E7] dark:bg-[#17100C] border border-[#E8DEC8] dark:border-[#3E2B21]"
            role="group"
            aria-label="Historical lookback window"
          >
            {LOOKBACK_OPTIONS.map((opt) => (
              <button
                key={opt.days}
                type="button"
                onClick={() => setLookbackDays(opt.days)}
                className={`px-2.5 py-1.5 min-h-[32px] text-xs font-mono font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C66A32] ${
                  lookbackDays === opt.days
                    ? 'bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C]'
                    : 'text-[#6B5142] dark:text-[#D4C2AD] hover:text-[#3B261C] dark:hover:text-[#FFF8E7]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Flat 4-Column Executive KPI Summary Strip (single-elevation hairline separation) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-[#E8DEC8] dark:border-[#3E2B21]">
        <div>
          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">Next 7 Days Orders</p>
          <p className="font-mono tabular-nums text-xl font-bold text-[#C66A32] dark:text-[#D6A437] mt-0.5">
            {forecast.hasData ? forecast.summary.projected7DayOrders.toLocaleString('en-IN') : '—'}
          </p>
          <p className="text-[11px] text-[#8E7463] dark:text-[#A89080] font-mono tabular-nums mt-0.5">
            {forecast.hasData && forecast.summary.avgDailyPredictedOrders !== null
              ? `Avg ${forecast.summary.avgDailyPredictedOrders.toLocaleString('en-IN')} orders/day`
              : 'Sync POS daily history'}
          </p>
        </div>

        <div>
          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">Projected 7-Day Revenue</p>
          <p className="font-mono tabular-nums text-xl font-bold text-[#3B261C] dark:text-[#FFF8E7] mt-0.5">
            {forecast.hasData ? formatInr(forecast.summary.projected7DayRevenue) : '—'}
          </p>
          <p className="text-[11px] text-[#8E7463] dark:text-[#A89080] font-mono tabular-nums mt-0.5">
            {forecast.summary.trailingAvgOrderValue !== null
              ? `At trailing AOV ${formatInr(forecast.summary.trailingAvgOrderValue)}`
              : 'Awaiting reported AOV'}
          </p>
        </div>

        <div>
          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">Historical Daily Avg</p>
          <p className="font-mono tabular-nums text-xl font-bold text-[#3B261C] dark:text-[#FFF8E7] mt-0.5">
            {forecast.hasData && forecast.summary.historicalAvgDailyOrders !== null
              ? forecast.summary.historicalAvgDailyOrders.toLocaleString('en-IN')
              : '—'}
          </p>
          <p className="text-[11px] text-[#8E7463] dark:text-[#A89080] font-mono tabular-nums mt-0.5">
            {forecast.hasData
              ? `Calibrated on ${forecast.historyDaysUsed} POS day(s)`
              : 'No historical days yet'}
          </p>
        </div>

        <div>
          <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">Busiest Anticipated Day</p>
          <p className="font-mono tabular-nums text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
            {forecast.summary.peakForecastDay
              ? `${forecast.summary.peakForecastDay.predictedOrders.toLocaleString('en-IN')} orders`
              : '—'}
          </p>
          <p className="text-[11px] text-[#8E7463] dark:text-[#A89080] font-mono tabular-nums mt-0.5">
            {forecast.summary.peakForecastDay
              ? `${forecast.summary.peakForecastDay.dayOfWeek}, ${forecast.summary.peakForecastDay.label} · up to ${forecast.summary.peakForecastDay.upperBoundOrders}`
              : 'Awaiting POS history'}
          </p>
        </div>
      </div>

      {/* Main Recharts Visualization or Honest Empty State */}
      {!forecast.hasData ? (
        <div className="h-60 rounded-lg border border-dashed border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFFBF2] dark:bg-[#1C130E] flex flex-col items-center justify-center p-6 text-center space-y-3">
          <CalendarClock className="w-6 h-6 text-[#C66A32] dark:text-[#D6A437]" />
          <div className="space-y-1 max-w-md">
            <p className="text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
              Historical Sales Volume Required for 7-Day Forecast
            </p>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
              Connect Paanagam POS or record completed daily orders to plot 7-day predictive order volume, revenue projections, and kitchen prep capacity.
            </p>
          </div>
          {(onNavigateTarget || onNavigate) && (
            <button
              type="button"
              onClick={handleOpenPosSync}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] text-xs font-medium rounded-lg bg-[#3B261C] hover:bg-[#4F3528] dark:bg-[#D6A437] dark:hover:bg-[#C6922B] text-[#FFF8E7] dark:text-[#17100C] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Open POS Connection</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Chart Legend Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-[#3B261C] dark:bg-[#FFF8E7] inline-block" />
                <span>
                  Reported Actual {metricMode === 'orders' ? '(Orders)' : '(Net Sales ₹)'}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 border-t-2 border-dashed border-[#C66A32] dark:border-[#D6A437] inline-block" />
                <span>
                  7-Day Forecast {metricMode === 'orders' ? '(Anticipated Orders)' : '(Projected ₹)'}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-2.5 rounded-xs bg-[#C66A32]/20 border border-[#C66A32]/40 inline-block" />
                <span>80% Confidence Band</span>
              </span>
            </div>
            <span className="font-mono tabular-nums text-[#8E7463] dark:text-[#A89080]">
              Forecast window: {forecast.forecastDays[0]?.label} –{' '}
              {forecast.forecastDays[forecast.forecastDays.length - 1]?.label}
            </span>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={forecast.points}
                margin={{ top: 14, right: 16, left: 4, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E8DEC8" opacity={0.5} vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#8E7463' }}
                  tickLine={false}
                  axisLine={{ stroke: '#E8DEC8' }}
                  minTickGap={12}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#8E7463' }}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                  tickFormatter={(v) =>
                    metricMode === 'orders' ? `${Math.round(Number(v))}` : formatInrCompact(Number(v))
                  }
                  width={metricMode === 'orders' ? 44 : 58}
                />
                <Tooltip content={<ForecastTooltip metricMode={metricMode} />} />

                {/* Subtle Forecast Horizon Shading */}
                {forecast.forecastStartLabel && forecast.forecastEndLabel && (
                  <ReferenceArea
                    x1={forecast.forecastStartLabel}
                    x2={forecast.forecastEndLabel}
                    fill="#D6A437"
                    fillOpacity={0.09}
                  />
                )}

                {forecast.forecastStartLabel && (
                  <ReferenceLine
                    x={forecast.forecastStartLabel}
                    stroke="#C66A32"
                    strokeDasharray="4 4"
                    label={{
                      value: 'Forecast Start',
                      position: 'insideTopRight',
                      fill: '#C66A32',
                      fontSize: 10,
                      fontWeight: 600,
                    }}
                  />
                )}

                {/* Stacked 80% Prediction Confidence Band */}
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
                  fill="#C66A32"
                  fillOpacity={0.18}
                  isAnimationActive={false}
                />

                {/* Subtle Historical Volume Bars */}
                <Bar
                  dataKey={metricMode === 'orders' ? 'actualOrders' : 'actualNetSales'}
                  fill="#3B261C"
                  fillOpacity={0.14}
                  radius={[3, 3, 0, 0]}
                  maxBarSize={22}
                />

                {/* Solid Historical Actual Line */}
                <Line
                  type="monotone"
                  dataKey={metricMode === 'orders' ? 'actualOrders' : 'actualNetSales'}
                  name={metricMode === 'orders' ? 'Actual Orders' : 'Actual Net Sales'}
                  stroke="#3B261C"
                  strokeWidth={2.25}
                  dot={{ r: 2.5, fill: '#3B261C' }}
                  activeDot={{ r: 5, fill: '#3B261C', stroke: '#FFF8E7', strokeWidth: 2 }}
                  connectNulls={false}
                />

                {/* Dashed 7-Day Predictive Line */}
                <Line
                  type="monotone"
                  dataKey={metricMode === 'orders' ? 'predictedOrders' : 'predictedRevenue'}
                  name={metricMode === 'orders' ? 'Predicted Orders' : 'Projected Revenue'}
                  stroke="#C66A32"
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                  dot={{ r: 3.5, fill: '#C66A32', stroke: '#FFF8E7', strokeWidth: 1.5 }}
                  activeDot={{ r: 5.5, fill: '#D6A437', stroke: '#3B261C', strokeWidth: 2 }}
                  connectNulls={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* 7-Day Daily Breakdown Strip (clean tabular layout, zero nested card borders) */}
          <div className="pt-4 border-t border-[#E8DEC8] dark:border-[#3E2B21]">
            <p className="text-xs font-semibold text-[#3B261C] dark:text-[#FFF8E7] mb-3">
              Next 7 Days Anticipated Volume &amp; Prep Load
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
              {forecast.forecastDays.map((day) => {
                const prepColor =
                  day.prepHint === 'Peak Prep'
                    ? 'text-[#C66A32] dark:text-[#D6A437]'
                    : day.prepHint === 'Elevated'
                      ? 'text-amber-700 dark:text-amber-400'
                      : day.prepHint === 'Light'
                        ? 'text-[#8E7463] dark:text-[#A89080]'
                        : 'text-emerald-700 dark:text-emerald-400';
                return (
                  <div
                    key={day.date}
                    className="rounded-lg bg-[#FFF8E7]/60 dark:bg-[#2C1E17] p-2.5 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-1 text-[11px]">
                      <span className="font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                        {day.dayOfWeek}
                      </span>
                      <span className="font-mono tabular-nums text-[#8E7463] dark:text-[#A89080]">
                        {day.label}
                      </span>
                    </div>
                    <p className="font-mono tabular-nums text-base font-bold text-[#C66A32] dark:text-[#D6A437]">
                      {day.predictedOrders?.toLocaleString('en-IN')}
                      <span className="text-[10px] font-sans font-normal text-[#6B5142] dark:text-[#D4C2AD] ml-1">
                        orders
                      </span>
                    </p>
                    <p className="font-mono tabular-nums text-[10px] text-[#8E7463] dark:text-[#A89080]">
                      Band {day.lowerBoundOrders}–{day.upperBoundOrders}
                    </p>
                    <div className="flex items-center justify-between gap-1 pt-0.5 text-[10px]">
                      <span className="font-mono tabular-nums font-medium text-[#3B261C] dark:text-[#FFF8E7]">
                        {formatInr(day.predictedRevenue)}
                      </span>
                      {day.prepHint && (
                        <span className={`font-medium whitespace-nowrap ${prepColor}`}>
                          {day.prepHint}
                        </span>
                      )}
                    </div>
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
