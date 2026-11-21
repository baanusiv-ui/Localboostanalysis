import { useEffect, useId, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import type { SocialPostKpiSparklinePoint } from '../../lib/api';

interface ParsedSparkPoint {
  date: Date;
  timestampMs: number;
  snapshotAt: string;
  labelIst: string | null;
  value: number;
}

export interface D3KpiSparklineProps {
  data: SocialPostKpiSparklinePoint[];
  metricLabel: string;
  unit?: 'count' | 'pct';
  deltaPct?: number | null;
  supported?: boolean;
  height?: number;
  windowDays?: number;
}

export function D3KpiSparkline({
  data,
  metricLabel,
  unit = 'count',
  deltaPct = null,
  supported = true,
  height = 44,
  windowDays = 7,
}: D3KpiSparklineProps) {
  const rawId = useId();
  const gradientId = `d3-kpi-spark-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState<number>(180);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 24) setWidth(next);
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const validPoints = useMemo<ParsedSparkPoint[]>(() => {
    return (data || [])
      .filter(
        (point): point is SocialPostKpiSparklinePoint & { value: number } =>
          typeof point.value === 'number' && Number.isFinite(point.value)
      )
      .map((point, idx) => {
        const parsedMs = Date.parse(point.snapshotAt);
        const timestampMs = Number.isFinite(parsedMs) ? parsedMs : idx;
        return {
          date: new Date(timestampMs),
          timestampMs,
          snapshotAt: point.snapshotAt,
          labelIst: point.labelIst,
          value: point.value,
        };
      })
      .sort((a, b) => a.timestampMs - b.timestampMs);
  }, [data]);

  // Semantic directional color (always paired with explicit numeric delta text on parent KPI card)
  const strokeColor = useMemo(() => {
    if (typeof deltaPct === 'number') {
      if (deltaPct > 0) return '#047857';
      if (deltaPct < 0) return '#DC2626';
    }
    if (validPoints.length >= 2) {
      const first = validPoints[0].value;
      const last = validPoints[validPoints.length - 1].value;
      if (last > first) return '#047857';
      if (last < first) return '#DC2626';
    }
    return '#2563EB';
  }, [deltaPct, validPoints]);

  const geometry = useMemo(() => {
    if (validPoints.length === 0) return null;

    const padX = 4;
    const padTop = 5;
    const padBottom = 4;
    const innerWidth = Math.max(20, width - padX * 2);
    const innerHeight = Math.max(12, height - padTop - padBottom);

    const [minValRaw, maxValRaw] = d3.extent(validPoints, (d) => d.value);
    const minVal = minValRaw ?? 0;
    const maxVal = maxValRaw ?? 0;
    const yDomain: [number, number] =
      minVal === maxVal
        ? [minVal - 1, maxVal + 1]
        : [minVal - (maxVal - minVal) * 0.08, maxVal + (maxVal - minVal) * 0.08];

    const yScale = d3
      .scaleLinear()
      .domain(yDomain)
      .range([padTop + innerHeight, padTop]);

    const firstMs = validPoints[0].timestampMs;
    const lastMs = validPoints[validPoints.length - 1].timestampMs;
    const useIndexScale = validPoints.length === 1 || firstMs === lastMs;

    const xFor = (pt: ParsedSparkPoint, index: number): number => {
      if (validPoints.length === 1) return padX + innerWidth / 2;
      if (useIndexScale) {
        const idxScale = d3
          .scaleLinear()
          .domain([0, validPoints.length - 1])
          .range([padX, padX + innerWidth]);
        return idxScale(index);
      }
      const timeScale = d3
        .scaleTime()
        .domain([new Date(firstMs), new Date(lastMs)])
        .range([padX, padX + innerWidth]);
      return timeScale(pt.date);
    };

    const coords = validPoints.map((pt, idx) => ({
      ...pt,
      cx: xFor(pt, idx),
      cy: yScale(pt.value),
    }));

    if (coords.length === 1) {
      const yMid = coords[0].cy;
      const baselineLine = d3.line<[number, number]>()([
        [padX, yMid],
        [padX + innerWidth, yMid],
      ]);
      const baselineArea = d3
        .area<[number, number]>()
        .x((d) => d[0])
        .y0(padTop + innerHeight)
        .y1((d) => d[1])([
        [padX, yMid],
        [padX + innerWidth, yMid],
      ]);
      return {
        coords,
        linePath: baselineLine || '',
        areaPath: baselineArea || '',
        baselineY: padTop + innerHeight,
      };
    }

    const lineGenerator = d3
      .line<(typeof coords)[number]>()
      .x((d) => d.cx)
      .y((d) => d.cy)
      .curve(d3.curveMonotoneX);

    const areaGenerator = d3
      .area<(typeof coords)[number]>()
      .x((d) => d.cx)
      .y0(padTop + innerHeight)
      .y1((d) => d.cy)
      .curve(d3.curveMonotoneX);

    return {
      coords,
      linePath: lineGenerator(coords) || '',
      areaPath: areaGenerator(coords) || '',
      baselineY: padTop + innerHeight,
    };
  }, [validPoints, width, height]);

  const formatMetric = (val: number) =>
    unit === 'pct' ? `${val}%` : val.toLocaleString('en-IN');

  if (!supported) {
    return (
      <div
        className="flex items-center justify-between border-t border-dashed border-slate-200 pt-2 text-[10px] text-slate-400"
        style={{ minHeight: height }}
      >
        <span>{windowDays}d trend unavailable</span>
        <span className="font-mono tabular-nums">—</span>
      </div>
    );
  }

  if (!geometry || validPoints.length === 0) {
    return (
      <div
        className="flex items-center justify-between border-t border-dashed border-slate-200 pt-2 text-[10px] text-slate-400"
        style={{ minHeight: height }}
      >
        <span>No {windowDays}d snapshots</span>
        <span className="font-mono tabular-nums">0 pts</span>
      </div>
    );
  }

  const activePoint =
    hoverIndex !== null && geometry.coords[hoverIndex]
      ? geometry.coords[hoverIndex]
      : null;
  const terminalPoint = geometry.coords[geometry.coords.length - 1];

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const pointerX = e.clientX - rect.left;
    const xBisector = d3.bisector<(typeof geometry.coords)[number], number>((d) => d.cx).center;
    const nearestIdx = xBisector(geometry.coords, pointerX);
    setHoverIndex(Math.max(0, Math.min(geometry.coords.length - 1, nearestIdx)));
  };

  const tooltipAlignRight = activePoint ? activePoint.cx > width * 0.58 : false;

  return (
    <div ref={containerRef} className="w-full space-y-1 relative">
      <div className="w-full relative" style={{ height }}>
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`${metricLabel} ${windowDays}-day sparkline trend (${validPoints.length} snapshots)`}
          className="block w-full overflow-visible select-none"
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHoverIndex(null)}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity={0.2} />
              <stop offset="100%" stopColor={strokeColor} stopOpacity={0.01} />
            </linearGradient>
          </defs>

          {geometry.areaPath && (
            <path d={geometry.areaPath} fill={`url(#${gradientId})`} />
          )}

          {geometry.linePath && (
            <path
              d={geometry.linePath}
              fill="none"
              stroke={strokeColor}
              strokeWidth={1.75}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {activePoint ? (
            <>
              <line
                x1={activePoint.cx}
                x2={activePoint.cx}
                y1={2}
                y2={geometry.baselineY}
                stroke="#94A3B8"
                strokeWidth={1}
                strokeDasharray="2 2"
              />
              <circle
                cx={activePoint.cx}
                cy={activePoint.cy}
                r={3.25}
                fill={strokeColor}
                stroke="#FFFFFF"
                strokeWidth={1.5}
              />
            </>
          ) : (
            <circle
              cx={terminalPoint.cx}
              cy={terminalPoint.cy}
              r={2.5}
              fill={strokeColor}
            />
          )}
        </svg>

        {activePoint && (
          <div
            className="absolute z-20 -top-1 bg-slate-900 text-white px-2 py-1 rounded text-[10px] shadow-sm pointer-events-none whitespace-nowrap"
            style={{
              left: tooltipAlignRight ? undefined : Math.min(width - 10, Math.max(0, activePoint.cx + 6)),
              right: tooltipAlignRight ? Math.max(0, width - activePoint.cx + 6) : undefined,
            }}
          >
            <p className="font-mono tabular-nums font-semibold">
              {metricLabel}: {formatMetric(activePoint.value)}
            </p>
            <p className="text-slate-300 font-mono text-[9px]">
              {activePoint.labelIst || activePoint.snapshotAt.slice(0, 10)}
            </p>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono tabular-nums">
        <span>{windowDays}-day trend</span>
        <span>
          {validPoints.length} {validPoints.length === 1 ? 'snapshot' : 'snapshots'}
        </span>
      </div>
    </div>
  );
}

export default D3KpiSparkline;
