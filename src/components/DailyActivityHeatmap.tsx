import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  interpolateRgbBasis,
  max,
  scaleBand,
  scaleLinear,
  select,
} from 'd3';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import {
  apiRequest,
  type SocialPostSummaryItem,
  type WorkspaceData,
} from '../lib/api';
import {
  HEATMAP_CHANNEL_META,
  HEATMAP_DAYS,
  buildActivityHeatmapMatrix,
  collectActivityHeatmapEvents,
  formatHourShort,
  type HeatmapCellDatum,
  type HeatmapChannelFilter,
  type HeatmapChannelKey,
  type HeatmapMetricMode,
  type HeatmapSocialCommentInput,
  type HeatmapWhatsappMessageInput,
  type HeatmapWindowKey,
} from '../lib/activityHeatmap';

interface DailyActivityHeatmapProps {
  workspace: WorkspaceData;
  onNavigate: (moduleId: string) => void;
}

interface SocialOverviewPartialResponse {
  posts?: SocialPostSummaryItem[];
}

interface SocialSentimentPartialResponse {
  items?: HeatmapSocialCommentInput[];
}

interface WhatsappMessagesPartialResponse {
  messages?: HeatmapWhatsappMessageInput[];
}

const CHANNEL_FILTERS: Array<{ id: HeatmapChannelFilter; label: string }> = [
  { id: 'all', label: 'All Channels' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'google_business', label: 'Google Business' },
];

const WINDOW_OPTIONS: Array<{ id: HeatmapWindowKey; label: string }> = [
  { id: '7d', label: '7d' },
  { id: '30d', label: '30d' },
  { id: '90d', label: '90d' },
  { id: 'all', label: 'All' },
];

const COLOR_STOPS_BY_CHANNEL: Record<HeatmapChannelFilter, string[]> = {
  all: ['#F1F5F9', '#DBEAFE', '#93C5FD', '#3B82F6', '#1D4ED8', '#1E3A8A'],
  facebook: ['#F1F5F9', '#DBEAFE', '#93C5FD', '#3B82F6', '#1877F2', '#1E3A8A'],
  instagram: ['#F8FAFC', '#FCE7F3', '#F5D0FE', '#E879F9', '#C026D3', '#701A75'],
  whatsapp: ['#F1F5F9', '#DCFCE7', '#86EFAC', '#22C55E', '#15803D', '#14532D'],
  google_business: ['#F1F5F9', '#E0F2FE', '#7DD3FC', '#0284C7', '#0369A1', '#0C4A6E'],
};

const HOURS = Array.from({ length: 24 }, (_, i) => i);

export function DailyActivityHeatmap({
  workspace,
  onNavigate,
}: DailyActivityHeatmapProps) {
  const [channelFilter, setChannelFilter] = useState<HeatmapChannelFilter>('all');
  const [windowKey, setWindowKey] = useState<HeatmapWindowKey>('30d');
  const [metricMode, setMetricMode] = useState<HeatmapMetricMode>('interactions');

  const [socialPosts, setSocialPosts] = useState<SocialPostSummaryItem[]>([]);
  const [socialComments, setSocialComments] = useState<HeatmapSocialCommentInput[]>([]);
  const [whatsappMessages, setWhatsappMessages] = useState<HeatmapWhatsappMessageInput[]>([]);
  const [loadingFeeds, setLoadingFeeds] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [hoveredCell, setHoveredCell] = useState<{
    cell: HeatmapCellDatum;
    x: number;
    y: number;
  } | null>(null);
  const [pinnedCellKey, setPinnedCellKey] = useState<string | null>(null);

  const chartWrapRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(860);

  const restaurantId = workspace.restaurant.id;

  // Measure responsive chart container width
  useEffect(() => {
    const el = chartWrapRef.current;
    if (!el) return;

    const measure = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 240) setContainerWidth(next);
    };
    measure();

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Hydrate live Meta (FB, IG, WA) + Google Business feeds without blocking initial render
  const loadLiveChannelFeeds = useCallback(async () => {
    setLoadingFeeds(true);
    try {
      const [overviewRes, sentimentRes, waRes] = await Promise.allSettled([
        apiRequest<SocialOverviewPartialResponse>(
          `/api/v1/restaurants/${restaurantId}/social-intel/overview`
        ),
        apiRequest<SocialSentimentPartialResponse>(
          `/api/v1/restaurants/${restaurantId}/social-intel/sentiment`
        ),
        apiRequest<WhatsappMessagesPartialResponse>(
          `/api/v1/restaurants/${restaurantId}/whatsapp/messages`
        ),
      ]);

      if (overviewRes.status === 'fulfilled' && Array.isArray(overviewRes.value?.posts)) {
        setSocialPosts(overviewRes.value.posts);
      }
      if (sentimentRes.status === 'fulfilled' && Array.isArray(sentimentRes.value?.items)) {
        setSocialComments(sentimentRes.value.items);
      }
      if (waRes.status === 'fulfilled' && Array.isArray(waRes.value?.messages)) {
        setWhatsappMessages(waRes.value.messages);
      }
      setLastSyncedAt(new Date().toISOString());
    } finally {
      setLoadingFeeds(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    void loadLiveChannelFeeds();
  }, [loadLiveChannelFeeds]);

  const allEvents = useMemo(
    () =>
      collectActivityHeatmapEvents({
        reviews: workspace.reviews || [],
        contentItems: workspace.contentItems || [],
        campaigns: workspace.campaigns || [],
        socialPosts,
        socialComments,
        whatsappMessages,
      }),
    [workspace.reviews, workspace.contentItems, workspace.campaigns, socialPosts, socialComments, whatsappMessages]
  );

  // If the 30d window has 0 events but All Time has historical data, offer a 1-click switch
  const allTimeCount = useMemo(() => allEvents.length, [allEvents]);

  const matrix = useMemo(
    () =>
      buildActivityHeatmapMatrix({
        events: allEvents,
        channelFilter,
        windowKey,
        metricMode,
      }),
    [allEvents, channelFilter, windowKey, metricMode]
  );

  const pinnedCell = useMemo(() => {
    if (!pinnedCellKey) return null;
    return (
      matrix.cells.find((c) => `${c.dayIndex}-${c.hour}` === pinnedCellKey) || null
    );
  }, [matrix.cells, pinnedCellKey]);

  // Connected Meta & Google channels count from workspace
  const connectedChannelsCount = useMemo(() => {
    const tracked = new Set(['facebook', 'instagram', 'whatsapp', 'google_business']);
    return workspace.integrations.filter(
      (i) => tracked.has(i.provider) && i.status === 'connected'
    ).length;
  }, [workspace.integrations]);

  // Build D3 sequential color scale
  const colorStops = COLOR_STOPS_BY_CHANNEL[channelFilter];
  const colorScale = useMemo(() => {
    const interpolator = interpolateRgbBasis(colorStops.slice(1));
    const maxVal = Math.max(1, matrix.maxCellValue);
    return (value: number): string => {
      if (value <= 0) return colorStops[0];
      const normalized = Math.max(0.08, Math.min(1, value / maxVal));
      return interpolator(normalized);
    };
  }, [colorStops, matrix.maxCellValue]);

  // Compute SVG geometry
  const svgWidth = Math.max(580, containerWidth);
  const margin = { top: 44, right: 56, bottom: 28, left: 44 };
  const innerWidth = Math.max(360, svgWidth - margin.left - margin.right);
  const cellHeight = 26;
  const rowGap = 4;
  const gridHeight = 7 * cellHeight + 6 * rowGap;
  const svgHeight = margin.top + gridHeight + margin.bottom;

  // Render D3 heatmap matrix, hourly marginal bar strip, axes, and daily totals
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const svg = select(svgEl);
    svg.selectAll('*').remove();

    const xScale = scaleBand<number>()
      .domain(HOURS)
      .range([0, innerWidth])
      .paddingInner(0.14)
      .paddingOuter(0.04);

    const yScale = scaleBand<number>()
      .domain([0, 1, 2, 3, 4, 5, 6])
      .range([0, gridHeight])
      .paddingInner(0.15)
      .paddingOuter(0);

    const maxHourTotal = Math.max(1, max(matrix.hourlyTotals) || 1);
    const sparkHeight = 24;
    const sparkYScale = scaleLinear()
      .domain([0, maxHourTotal])
      .range([0, sparkHeight]);

    const root = svg
      .append('g')
      .attr('transform', `translate(${margin.left}, ${margin.top})`);

    // 1. Top hourly marginal distribution strip (shows 24h peak profile at a glance)
    const hourlyGroup = root
      .append('g')
      .attr('transform', `translate(0, ${-sparkHeight - 10})`)
      .attr('aria-hidden', 'true');

    hourlyGroup
      .selectAll('rect')
      .data(matrix.hourlyTotals)
      .join('rect')
      .attr('x', (_, h) => xScale(h) ?? 0)
      .attr('width', xScale.bandwidth())
      .attr('y', (val) => (val > 0 ? sparkHeight - Math.max(2, sparkYScale(val)) : sparkHeight - 1))
      .attr('height', (val) => (val > 0 ? Math.max(2, sparkYScale(val)) : 1))
      .attr('rx', 1.5)
      .attr('fill', (val) => (val > 0 ? colorStops[4] : '#E2E8F0'))
      .attr('opacity', (val) => (val > 0 ? 0.55 : 0.7));

    // Baseline hairline under hourly histogram
    hourlyGroup
      .append('line')
      .attr('x1', 0)
      .attr('x2', innerWidth)
      .attr('y1', sparkHeight + 1)
      .attr('y2', sparkHeight + 1)
      .attr('stroke', '#E2E8F0')
      .attr('stroke-width', 1);

    // 2. Crosshair highlight layer (updated dynamically on hover)
    const crosshairGroup = root.append('g').attr('pointer-events', 'none');
    const rowHighlight = crosshairGroup
      .append('rect')
      .attr('x', -4)
      .attr('width', innerWidth + 8)
      .attr('rx', 4)
      .attr('fill', '#0F172A')
      .attr('opacity', 0);

    const colHighlight = crosshairGroup
      .append('rect')
      .attr('y', -4)
      .attr('height', gridHeight + 8)
      .attr('rx', 4)
      .attr('fill', '#0F172A')
      .attr('opacity', 0);

    // 3. Y-axis Day labels (Mon–Sun)
    const yAxisGroup = root.append('g');
    yAxisGroup
      .selectAll('text')
      .data(HEATMAP_DAYS)
      .join('text')
      .attr('x', -10)
      .attr('y', (_, idx) => (yScale(idx) ?? 0) + yScale.bandwidth() / 2)
      .attr('dy', '0.35em')
      .attr('text-anchor', 'end')
      .attr('fill', '#475569')
      .attr('font-size', '11px')
      .attr('font-weight', '500')
      .text((d) => d);

    // 4. X-axis Hour labels (every 3 hours, plus 11p marker)
    const tickHours = [0, 3, 6, 9, 12, 15, 18, 21];
    const xAxisGroup = root
      .append('g')
      .attr('transform', `translate(0, ${gridHeight + 16})`);

    xAxisGroup
      .selectAll('text')
      .data(tickHours)
      .join('text')
      .attr('x', (h) => (xScale(h) ?? 0) + xScale.bandwidth() / 2)
      .attr('y', 0)
      .attr('text-anchor', 'middle')
      .attr('fill', '#64748B')
      .attr('font-size', '10.5px')
      .attr('font-family', 'var(--font-mono)')
      .text((h) => formatHourShort(h));

    // 5. Right-side daily totals column (tabular numerals)
    const dailyTotalsGroup = root
      .append('g')
      .attr('transform', `translate(${innerWidth + 12}, 0)`);

    dailyTotalsGroup
      .append('text')
      .attr('x', 32)
      .attr('y', -14)
      .attr('text-anchor', 'end')
      .attr('fill', '#94A3B8')
      .attr('font-size', '10px')
      .attr('font-family', 'var(--font-mono)')
      .text('Total');

    dailyTotalsGroup
      .selectAll('text.day-total')
      .data(matrix.dailyTotals)
      .join('text')
      .attr('class', 'day-total')
      .attr('x', 32)
      .attr('y', (_, idx) => (yScale(idx) ?? 0) + yScale.bandwidth() / 2)
      .attr('dy', '0.35em')
      .attr('text-anchor', 'end')
      .attr('fill', (val) => (val > 0 ? '#0F172A' : '#94A3B8'))
      .attr('font-size', '11px')
      .attr('font-weight', (val) => (val > 0 ? '600' : '400'))
      .attr('font-family', 'var(--font-mono)')
      .text((val) => val.toLocaleString('en-IN'));

    // 6. Heatmap Matrix Cells (7 x 24 = 168 D3 bound rects)
    const cellsGroup = root.append('g');
    const rects = cellsGroup
      .selectAll<SVGRectElement, HeatmapCellDatum>('rect')
      .data(matrix.cells, (d) => `${d.dayIndex}-${d.hour}`)
      .join('rect')
      .attr('x', (d) => xScale(d.hour) ?? 0)
      .attr('y', (d) => yScale(d.dayIndex) ?? 0)
      .attr('width', xScale.bandwidth())
      .attr('height', yScale.bandwidth())
      .attr('rx', 3.5)
      .attr('ry', 3.5)
      .attr('tabindex', 0)
      .attr('role', 'button')
      .attr(
        'aria-label',
        (d) =>
          `${d.fullDayLabel} ${d.hourRangeLabel}: ${d.value} ${
            metricMode === 'engagement' ? 'engagement points' : 'interactions'
          }`
      )
      .attr('stroke', (d) =>
        pinnedCellKey === `${d.dayIndex}-${d.hour}`
          ? '#0F172A'
          : d.value > 0
            ? 'rgba(15, 23, 42, 0.08)'
            : '#E2E8F0'
      )
      .attr('stroke-width', (d) =>
        pinnedCellKey === `${d.dayIndex}-${d.hour}` ? 1.75 : 0.75
      )
      .style('cursor', 'pointer')
      .style(
        'transition',
        reducedMotion ? 'none' : 'fill 160ms cubic-bezier(0.22, 1, 0.36, 1)'
      )
      .attr('fill', (d) => colorScale(d.value));

    const activateCell = (event: Event, d: HeatmapCellDatum) => {
      const cx = (xScale(d.hour) ?? 0) + xScale.bandwidth() / 2;
      const cy = (yScale(d.dayIndex) ?? 0);

      rowHighlight
        .attr('y', (yScale(d.dayIndex) ?? 0) - 2)
        .attr('height', yScale.bandwidth() + 4)
        .attr('opacity', 0.045);

      colHighlight
        .attr('x', (xScale(d.hour) ?? 0) - 2)
        .attr('width', xScale.bandwidth() + 4)
        .attr('opacity', 0.045);

      select(event.currentTarget as SVGRectElement)
        .attr('stroke', '#0F172A')
        .attr('stroke-width', 1.75);

      setHoveredCell({
        cell: d,
        x: margin.left + cx,
        y: margin.top + cy,
      });
    };

    const deactivateCell = (event: Event, d: HeatmapCellDatum) => {
      rowHighlight.attr('opacity', 0);
      colHighlight.attr('opacity', 0);
      const isPinned = pinnedCellKey === `${d.dayIndex}-${d.hour}`;
      select(event.currentTarget as SVGRectElement)
        .attr('stroke', isPinned ? '#0F172A' : d.value > 0 ? 'rgba(15, 23, 42, 0.08)' : '#E2E8F0')
        .attr('stroke-width', isPinned ? 1.75 : 0.75);
      setHoveredCell(null);
    };

    rects
      .on('mouseenter', activateCell)
      .on('focus', activateCell)
      .on('mouseleave', deactivateCell)
      .on('blur', deactivateCell)
      .on('click', (_, d) => {
        const key = `${d.dayIndex}-${d.hour}`;
        setPinnedCellKey((prev) => (prev === key ? null : key));
      })
      .on('keydown', (event: KeyboardEvent, d) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          const key = `${d.dayIndex}-${d.hour}`;
          setPinnedCellKey((prev) => (prev === key ? null : key));
        }
      });
  }, [
    matrix,
    innerWidth,
    gridHeight,
    margin.left,
    margin.top,
    colorScale,
    colorStops,
    metricMode,
    pinnedCellKey,
  ]);

  const metricUnitLabel = metricMode === 'engagement' ? 'engagement pts' : 'interactions';

  // Legend swatch samples derived directly from the D3 color scale
  const legendSwatches = useMemo(() => {
    const maxVal = matrix.maxCellValue;
    const fractions = [0, 0.25, 0.5, 0.75, 1];
    return fractions.map((f) => ({
      color: f === 0 ? colorStops[0] : colorScale(Math.max(1, maxVal * f)),
      label: f === 0 ? '0' : String(Math.max(1, Math.round(maxVal * f))),
    }));
  }, [matrix.maxCellValue, colorScale, colorStops]);

  const tooltipAlignRight = hoveredCell ? hoveredCell.x > svgWidth * 0.62 : false;
  const tooltipPlaceBelow = hoveredCell ? hoveredCell.y < 110 : false;

  return (
    <section
      aria-label="Daily customer engagement heatmap across Meta and Google channels"
      className="bg-white border border-slate-200 rounded-lg p-5 space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Daily Customer Engagement Heatmap
          </h2>
          <p className="text-xs text-slate-500">
            <span>Meta (Facebook, Instagram, WhatsApp) &amp; Google Business</span>
            <span aria-hidden="true"> · </span>
            <span>IST (Asia/Kolkata)</span>
            <span aria-hidden="true"> · </span>
            <span className="font-mono tabular-nums">
              {connectedChannelsCount}/4 channels live
            </span>
            {lastSyncedAt && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="font-mono tabular-nums">
                  Updated{' '}
                  {new Date(lastSyncedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </>
            )}
          </p>
        </div>

        {/* Interactive Controls: Timeframe + Metric Mode + Refresh */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Activity timeframe window"
            className="inline-flex items-center p-0.5 bg-slate-100 rounded-md"
          >
            {WINDOW_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setWindowKey(opt.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  windowKey === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div
            role="group"
            aria-label="Heatmap metric mode"
            className="inline-flex items-center p-0.5 bg-slate-100 rounded-md"
          >
            <button
              type="button"
              onClick={() => setMetricMode('interactions')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                metricMode === 'interactions'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Interactions
            </button>
            <button
              type="button"
              onClick={() => setMetricMode('engagement')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                metricMode === 'engagement'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Weighted Score
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadLiveChannelFeeds()}
            disabled={loadingFeeds}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-60 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingFeeds ? 'animate-spin' : ''}`} />
            <span>{loadingFeeds ? 'Syncing' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Channel Filter Bar + Inline Channel Totals */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1 border-t border-slate-100">
        <div
          role="tablist"
          aria-label="Filter heatmap by channel"
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg"
        >
          {CHANNEL_FILTERS.map((ch) => {
            const count =
              ch.id === 'all'
                ? matrix.channelTotals.facebook +
                  matrix.channelTotals.instagram +
                  matrix.channelTotals.whatsapp +
                  matrix.channelTotals.google_business
                : matrix.channelTotals[ch.id];
            const active = channelFilter === ch.id;

            return (
              <button
                key={ch.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setChannelFilter(ch.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{ch.label}</span>
                <span className="font-mono tabular-nums text-[11px] text-slate-500">
                  {count.toLocaleString('en-IN')}
                </span>
              </button>
            );
          })}
        </div>

        {/* Sequential D3 Color Scale Legend */}
        <div className="flex items-center gap-2 text-[11px] text-slate-500 shrink-0">
          <span>Less</span>
          <div className="flex items-center gap-1" aria-label="Heatmap intensity legend">
            {legendSwatches.map((swatch, idx) => (
              <span
                key={idx}
                title={`${swatch.label} ${metricUnitLabel}`}
                className="w-3.5 h-3.5 rounded-[3px] border border-slate-200/80 inline-block"
                style={{ backgroundColor: swatch.color }}
              />
            ))}
          </div>
          <span>More</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-slate-600">
            Peak {matrix.maxCellValue.toLocaleString('en-IN')}
          </span>
        </div>
      </div>

      {/* Main D3 Heatmap Canvas */}
      <div className="relative overflow-x-auto" ref={chartWrapRef}>
        <div className="relative" style={{ minWidth: 580 }}>
          <svg
            ref={svgRef}
            width={svgWidth}
            height={svgHeight}
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            role="img"
            aria-label={`Daily activity heatmap for ${
              channelFilter === 'all'
                ? 'all Meta and Google channels'
                : HEATMAP_CHANNEL_META[channelFilter].label
            } across 7 days and 24 hours IST`}
            className="block w-full select-none"
          />

          {/* Floating D3 Hover Tooltip */}
          {hoveredCell && (
            <div
              className="absolute z-20 w-60 bg-slate-900 text-white rounded-md px-3 py-2.5 text-xs shadow-lg pointer-events-none"
              style={{
                left: tooltipAlignRight
                  ? undefined
                  : Math.min(svgWidth - 248, Math.max(8, hoveredCell.x + 12)),
                right: tooltipAlignRight
                  ? Math.max(8, svgWidth - hoveredCell.x + 12)
                  : undefined,
                top: tooltipPlaceBelow
                  ? hoveredCell.y + 32
                  : Math.max(4, hoveredCell.y - 108),
              }}
            >
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-700/80">
                <span className="font-semibold text-white">
                  {hoveredCell.cell.fullDayLabel}
                </span>
                <span className="font-mono tabular-nums text-[11px] text-slate-300">
                  {hoveredCell.cell.hourRangeLabel}
                </span>
              </div>

              <div className="flex items-baseline justify-between pt-1.5">
                <span className="text-slate-300">
                  {metricMode === 'engagement' ? 'Engagement score' : 'Interactions'}
                </span>
                <span className="font-mono tabular-nums text-sm font-semibold text-white">
                  {hoveredCell.cell.value.toLocaleString('en-IN')}
                </span>
              </div>

              {hoveredCell.cell.interactions > 0 ? (
                <div className="mt-2 pt-1.5 border-t border-slate-800 space-y-1 text-[11px]">
                  {(['facebook', 'instagram', 'whatsapp', 'google_business'] as HeatmapChannelKey[])
                    .filter((ch) => hoveredCell.cell.byChannel[ch] > 0)
                    .map((ch) => (
                      <div key={ch} className="flex items-center justify-between text-slate-200">
                        <span>{HEATMAP_CHANNEL_META[ch].label}</span>
                        <span className="font-mono tabular-nums font-medium">
                          {hoveredCell.cell.byChannel[ch].toLocaleString('en-IN')}
                        </span>
                      </div>
                    ))}
                  <p className="text-[10px] text-slate-400 pt-1 font-mono tabular-nums">
                    {[
                      hoveredCell.cell.bySignal.review > 0
                        ? `${hoveredCell.cell.bySignal.review} review${hoveredCell.cell.bySignal.review > 1 ? 's' : ''}`
                        : null,
                      hoveredCell.cell.bySignal.comment > 0
                        ? `${hoveredCell.cell.bySignal.comment} comment${hoveredCell.cell.bySignal.comment > 1 ? 's' : ''}`
                        : null,
                      hoveredCell.cell.bySignal.message > 0
                        ? `${hoveredCell.cell.bySignal.message} WA msg${hoveredCell.cell.bySignal.message > 1 ? 's' : ''}`
                        : null,
                      hoveredCell.cell.bySignal.post > 0
                        ? `${hoveredCell.cell.bySignal.post} post${hoveredCell.cell.bySignal.post > 1 ? 's' : ''}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
              ) : (
                <p className="mt-1.5 text-[11px] text-slate-400">
                  No recorded activity in this hour.
                </p>
              )}
            </div>
          )}

          {/* Clean Empty-State Overlay when 0 events exist in selected filter/window */}
          {!loadingFeeds && matrix.totalActiveValue === 0 && (
            <div className="absolute inset-x-12 top-14 bottom-8 flex items-center justify-center pointer-events-none">
              <div className="pointer-events-auto bg-white/95 border border-slate-200 rounded-md px-5 py-4 text-center max-w-md shadow-xs space-y-2.5">
                <p className="text-xs font-semibold text-slate-900">
                  {allTimeCount > 0 && windowKey !== 'all'
                    ? `No ${
                        channelFilter === 'all'
                          ? 'channel'
                          : HEATMAP_CHANNEL_META[channelFilter].label
                      } activity recorded in the ${matrix.windowLabel.toLowerCase()}`
                    : 'No timestamped Meta or Google engagement events synced yet'}
                </p>
                <p className="text-xs text-slate-600">
                  {allTimeCount > 0 && windowKey !== 'all'
                    ? 'Expand to All Time to inspect earlier reviews, posts, and messages, or sync fresh channel feeds.'
                    : 'Connect Facebook, Instagram, WhatsApp, or Google Business Profile to visualize hourly engagement hotspots.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {allTimeCount > 0 && windowKey !== 'all' && (
                    <button
                      type="button"
                      onClick={() => {
                        setWindowKey('all');
                        setChannelFilter('all');
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
                    >
                      Show All Time ({allTimeCount})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate('connections')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <span>Channel Connections</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('growth_suite')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <span>Growth Suite</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Pinned Cell Action Bar (when user clicks any cell) */}
      {pinnedCell && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-3 border-t border-slate-100 text-xs">
          <div className="space-y-0.5">
            <p className="font-semibold text-slate-900">
              Selected Slot: {pinnedCell.fullDayLabel} · {pinnedCell.hourRangeLabel}
            </p>
            <p className="text-slate-600 font-mono tabular-nums">
              {pinnedCell.interactions.toLocaleString('en-IN')} interactions · Weighted score{' '}
              {pinnedCell.engagementScore.toLocaleString('en-IN')} · FB {pinnedCell.byChannel.facebook} · IG{' '}
              {pinnedCell.byChannel.instagram} · WA {pinnedCell.byChannel.whatsapp} · GBP{' '}
              {pinnedCell.byChannel.google_business}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('studio')}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer whitespace-nowrap"
            >
              <span>Schedule Campaign for {pinnedCell.dayLabel} {pinnedCell.hourLabel}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setPinnedCellKey(null)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Flat 4-Column Summary Strip (hairline divider, no nested cards) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-slate-100">
        <div>
          <p className="text-xs text-slate-500">Peak Engagement Slot</p>
          <p className="font-mono tabular-nums text-sm font-semibold text-slate-900 mt-1">
            {matrix.peakCell
              ? `${matrix.peakCell.dayLabel} · ${matrix.peakCell.hourRangeLabel}`
              : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            {matrix.peakCell
              ? `${matrix.peakCell.value.toLocaleString('en-IN')} ${metricUnitLabel}`
              : 'Awaiting channel events'}
          </p>
        </div>

        <div>
          <p className="text-xs text-slate-500">Busiest Day of Week</p>
          <p className="font-mono tabular-nums text-sm font-semibold text-slate-900 mt-1">
            {matrix.busiestDay ? matrix.busiestDay.fullDayLabel : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            {matrix.busiestDay
              ? `${matrix.busiestDay.value.toLocaleString('en-IN')} (${matrix.busiestDay.sharePct}% of window)`
              : 'No daily concentration yet'}
          </p>
        </div>

        <div>
          <p className="text-xs text-slate-500">Most Active Channel</p>
          <p className="font-mono tabular-nums text-sm font-semibold text-slate-900 mt-1">
            {matrix.topChannel ? matrix.topChannel.label : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            {matrix.topChannel
              ? `${matrix.topChannel.sharePct}% share across Meta & Google`
              : 'Connect Meta or GBP'}
          </p>
        </div>

        <div>
          <p className="text-xs text-slate-500">Activity Coverage ({matrix.windowLabel})</p>
          <p className="font-mono tabular-nums text-sm font-semibold text-slate-900 mt-1">
            {matrix.totalActiveValue.toLocaleString('en-IN')}{' '}
            <span className="text-xs font-normal text-slate-500">{metricUnitLabel}</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            {matrix.activeSlotCount}/168 weekly hours active
          </p>
        </div>
      </div>
    </section>
  );
}

export default DailyActivityHeatmap;
