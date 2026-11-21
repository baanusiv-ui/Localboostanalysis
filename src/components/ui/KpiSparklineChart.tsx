import { useId, useMemo } from 'react';
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';
import type { SocialPostKpiSparklinePoint } from '../../lib/api';

interface KpiSparklineChartProps {
  data: SocialPostKpiSparklinePoint[];
  metricLabel: string;
  unit?: 'count' | 'pct';
  deltaPct?: number | null;
  supported?: boolean;
  height?: number;
  windowDays?: number;
}

export function KpiSparklineChart({
  data,
  metricLabel,
  unit = 'count',
  deltaPct = null,
  supported = true,
  height = 44,
  windowDays = 30,
}: KpiSparklineChartProps) {
  const rawId = useId();
  const gradientId = `kpi-spark-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const validPoints = useMemo(
    () =>
      (data || []).filter(
        (point): point is SocialPostKpiSparklinePoint & { value: number } =>
          typeof point.value === 'number' && Number.isFinite(point.value)
      ),
    [data]
  );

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

  if (!supported) {
    return (
      <div
        className="flex items-center justify-between border-t border-dashed border-slate-200 pt-2 text-[10px] text-slate-400"
        style={{ minHeight: height }}
      >
        <span>30d trend unavailable</span>
        <span className="font-mono tabular-nums">—</span>
      </div>
    );
  }

  if (validPoints.length === 0) {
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

  // Recharts Area needs >= 2 points to draw a visible horizontal baseline when only 1 snapshot exists
  const chartData =
    validPoints.length === 1
      ? [
          { ...validPoints[0], isBaselineAnchor: true },
          { ...validPoints[0], isBaselineAnchor: false },
        ]
      : validPoints.map((p) => ({ ...p, isBaselineAnchor: false }));

  const formatMetric = (val: number) =>
    unit === 'pct' ? `${val}%` : val.toLocaleString('en-IN');

  return (
    <div className="w-full space-y-1">
      <div className="w-full" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={chartData} margin={{ top: 4, right: 2, left: 2, bottom: 2 }}>
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={strokeColor} stopOpacity={0.22} />
                <stop offset="95%" stopColor={strokeColor} stopOpacity={0.01} />
              </linearGradient>
            </defs>
            <YAxis domain={['dataMin', 'dataMax']} hide />
            <Tooltip
              cursor={{ stroke: '#94A3B8', strokeWidth: 1, strokeDasharray: '2 2' }}
              content={({ active, payload }) => {
                if (!active || !payload || payload.length === 0) return null;
                const row = payload[0]?.payload as SocialPostKpiSparklinePoint & {
                  value: number;
                };
                return (
                  <div className="bg-slate-900 text-white px-2 py-1 rounded text-[10px] shadow-sm pointer-events-none whitespace-nowrap">
                    <p className="font-mono tabular-nums font-semibold">
                      {metricLabel}: {formatMetric(row.value)}
                    </p>
                    <p className="text-slate-300 font-mono text-[9px]">
                      {row.labelIst || row.snapshotAt.slice(0, 10)}
                    </p>
                  </div>
                );
              }}
            />
            <Area
              type="monotone"
              dataKey="value"
              stroke={strokeColor}
              strokeWidth={1.75}
              fill={`url(#${gradientId})`}
              fillOpacity={1}
              isAnimationActive={false}
              dot={
                validPoints.length === 1
                  ? { r: 2.5, fill: strokeColor, strokeWidth: 0 }
                  : false
              }
              activeDot={{ r: 3, fill: strokeColor, stroke: '#FFFFFF', strokeWidth: 1.5 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono tabular-nums">
        <span>Last {windowDays}d</span>
        <span>
          {validPoints.length} {validPoints.length === 1 ? 'snapshot' : 'snapshots'}
        </span>
      </div>
    </div>
  );
}
