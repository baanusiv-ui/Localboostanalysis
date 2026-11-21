import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Globe,
  Instagram,
  Share2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  SocialEngagementAlertItem,
  SocialEngagementAlertsSummary,
  SocialPlatformId,
} from '../../lib/api';

const PLATFORM_LABELS: Record<SocialPlatformId, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  google_business: 'Google Business Profile',
};

function PlatformIcon({
  platform,
  className = 'w-3.5 h-3.5',
}: {
  platform: SocialPlatformId;
  className?: string;
}) {
  if (platform === 'instagram') return <Instagram className={`${className} text-pink-600`} />;
  if (platform === 'facebook') return <Share2 className={`${className} text-blue-700`} />;
  return <Globe className={`${className} text-emerald-700`} />;
}

export interface EngagementRateAlertsPanelProps {
  alertsSummary?: SocialEngagementAlertsSummary;
  thresholdPct: number;
  dismissedIds: Set<string>;
  onThresholdChange: (nextThreshold: number) => void;
  onInspectPost: (postId: number) => void;
  onDismissAlert: (alertId: string) => void;
  onRestoreDismissed: () => void;
}

export function EngagementRateAlertsPanel({
  alertsSummary,
  thresholdPct,
  dismissedIds,
  onThresholdChange,
  onInspectPost,
  onDismissAlert,
  onRestoreDismissed,
}: EngagementRateAlertsPanelProps) {
  const [directionFilter, setDirectionFilter] = useState<'all' | 'high' | 'low'>('all');

  const allAlerts = alertsSummary?.alerts || [];
  const activeAlerts = useMemo(
    () => allAlerts.filter((a) => !dismissedIds.has(a.id)),
    [allAlerts, dismissedIds]
  );

  const visibleAlerts = useMemo(() => {
    if (directionFilter === 'all') return activeAlerts;
    return activeAlerts.filter((a) => a.alertType === directionFilter);
  }, [activeAlerts, directionFilter]);

  const dismissedCount = allAlerts.length - activeAlerts.length;
  const activeHighCount = activeAlerts.filter((a) => a.alertType === 'high').length;
  const activeLowCount = activeAlerts.filter((a) => a.alertType === 'low').length;
  const sampleSize = alertsSummary?.sampleSize ?? 0;
  const baselineAvg = alertsSummary?.baselineAvgEngagementRate ?? null;

  const formatDelta = (alert: SocialEngagementAlertItem) => {
    if (alert.deltaPctVsAvg !== null) {
      return `${alert.deltaPctVsAvg > 0 ? '+' : ''}${alert.deltaPctVsAvg}% vs 30d avg`;
    }
    return `${alert.deltaPp > 0 ? '+' : ''}${alert.deltaPp}pp vs 30d avg`;
  };

  return (
    <section
      aria-label="30-day engagement rate alerts"
      className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <AlertTriangle
              className={`w-4 h-4 shrink-0 ${
                activeLowCount > 0
                  ? 'text-red-600'
                  : activeHighCount > 0
                    ? 'text-emerald-700'
                    : 'text-slate-500'
              }`}
              aria-hidden="true"
            />
            <h2 className="text-sm font-semibold text-slate-900">
              30-Day Engagement Rate Alerts
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 font-mono tabular-nums">
            <span>
              30d Avg: {baselineAvg !== null ? `${baselineAvg}%` : 'N/A'}
            </span>
            <span aria-hidden="true">·</span>
            <span>Sample: {sampleSize} post{sampleSize === 1 ? '' : 's'}</span>
            <span aria-hidden="true">·</span>
            <span>Threshold: ±{thresholdPct}%</span>
            {activeAlerts.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-700 font-medium">{activeHighCount} high</span>
                <span aria-hidden="true">/</span>
                <span className="text-red-600 font-medium">{activeLowCount} low</span>
              </>
            )}
          </div>
        </div>

        {/* Interactive Controls: Direction Filter + Sensitivity Selector */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
            {(
              [
                { id: 'all', label: `All (${activeAlerts.length})` },
                { id: 'high', label: `Above Avg (${activeHighCount})` },
                { id: 'low', label: `Below Avg (${activeLowCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setDirectionFilter(tab.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  directionFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
            <span className="whitespace-nowrap">Sensitivity</span>
            <select
              value={thresholdPct}
              onChange={(e) => onThresholdChange(Number(e.target.value))}
              aria-label="Engagement alert sensitivity threshold"
              className="px-2 py-1 text-[11px] font-mono tabular-nums border border-slate-300 rounded-md bg-white text-slate-800"
            >
              <option value={20}>±20% (Strict)</option>
              <option value={30}>±30% (Standard)</option>
              <option value={50}>±50% (Major Outliers)</option>
            </select>
          </label>

          {dismissedCount > 0 && (
            <button
              type="button"
              onClick={onRestoreDismissed}
              className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
            >
              Restore {dismissedCount} dismissed
            </button>
          )}
        </div>
      </div>

      {/* Body States: Insufficient Baseline / Nominal / Active Alerts */}
      {sampleSize < 2 ? (
        <div className="border-t border-slate-100 pt-3 text-xs text-slate-500">
          At least 2 synchronized posts with valid engagement rates in the last 30 days are required to establish a baseline and flag outliers. Sync Facebook or Instagram posts to activate anomaly detection.
        </div>
      ) : activeAlerts.length === 0 ? (
        <div className="border-t border-slate-100 pt-3 flex items-center gap-2 text-xs text-slate-600">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
          <span>
            {dismissedCount > 0
              ? `All active alerts dismissed. Click "Restore ${dismissedCount} dismissed" to review them again.`
              : `All ${sampleSize} tracked posts in the last 30 days are performing within ±${thresholdPct}% of the 30-day average (${baselineAvg}%).`}
          </span>
        </div>
      ) : visibleAlerts.length === 0 ? (
        <div className="border-t border-slate-100 pt-3 text-xs text-slate-500">
          No {directionFilter === 'high' ? 'above-average' : 'below-average'} engagement alerts at the current ±{thresholdPct}% threshold.
        </div>
      ) : (
        <div className="divide-y divide-slate-100 border-t border-slate-100">
          {visibleAlerts.map((alert) => {
            const isHigh = alert.alertType === 'high';
            return (
              <div
                key={alert.id}
                className="py-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`inline-flex items-center gap-1 font-semibold font-mono tabular-nums ${
                        isHigh ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {isHigh ? (
                        <TrendingUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <TrendingDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>
                        {isHigh
                          ? alert.severity === 'critical'
                            ? 'High Outlier'
                            : 'Above Avg'
                          : alert.severity === 'critical'
                            ? 'Low Outlier'
                            : 'Below Avg'}
                      </span>
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="inline-flex items-center gap-1 font-medium text-slate-900">
                      <PlatformIcon platform={alert.platform} />
                      <span>{PLATFORM_LABELS[alert.platform]}</span>
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="text-slate-600">{alert.postType}</span>
                    {alert.publishedAtIst && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {alert.publishedAtIst}
                        </span>
                      </>
                    )}
                  </div>

                  <p className="text-xs text-slate-800 truncate">{alert.captionExcerpt}</p>
                  <p className="text-[11px] text-slate-500">{alert.recommendedAction}</p>
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center justify-between lg:justify-end gap-4 shrink-0">
                  <div className="text-left lg:text-right font-mono tabular-nums">
                    <p
                      className={`text-sm font-semibold ${
                        isHigh ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {alert.engagementRate}%{' '}
                      <span className="text-[11px] font-normal text-slate-500">
                        vs {alert.baselineAvgEngagementRate}% avg
                      </span>
                    </p>
                    <p
                      className={`text-[11px] font-medium ${
                        isHigh ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {formatDelta(alert)}
                      {alert.zScore !== null ? ` (${alert.zScore > 0 ? '+' : ''}${alert.zScore}σ)` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onInspectPost(alert.postId)}
                      className="px-2.5 py-1.5 text-[11px] font-medium text-white bg-slate-900 hover:bg-slate-800 rounded cursor-pointer whitespace-nowrap"
                    >
                      Inspect Post
                    </button>
                    <button
                      type="button"
                      onClick={() => onDismissAlert(alert.id)}
                      className="px-2 py-1.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 border border-slate-200 hover:bg-slate-50 rounded cursor-pointer whitespace-nowrap"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default EngagementRateAlertsPanel;
