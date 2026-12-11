import React from 'react';
import { AlertTriangle, BellRing, CheckCircle2, Clock } from 'lucide-react';

interface ComplianceExpiryBadgeProps {
  daysRemaining: number | null;
  labelPrefix?: string;
  compact?: boolean;
}

/**
 * High-contrast visual warning badge for regulatory licences, facility inspections,
 * and equipment compliance items expiring within 30 days (or already overdue).
 */
export function ComplianceExpiryBadge({
  daysRemaining,
  labelPrefix,
  compact = false,
}: ComplianceExpiryBadgeProps) {
  if (daysRemaining === null || Number.isNaN(daysRemaining)) return null;

  const prefix = labelPrefix ? `${labelPrefix}: ` : '';

  if (daysRemaining <= 0) {
    const text =
      daysRemaining === 0
        ? `${prefix}EXPIRES TODAY`
        : `${prefix}EXPIRED · ${Math.abs(daysRemaining)}d overdue`;
    return (
      <span
        role="status"
        className={`inline-flex items-center gap-1.5 rounded-md border-2 border-red-600 dark:border-red-500 bg-red-600 text-white font-bold tracking-wide shadow-sm ${
          compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'
        }`}
      >
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <span>{text}</span>
      </span>
    );
  }

  if (daysRemaining <= 7) {
    return (
      <span
        role="status"
        className={`inline-flex items-center gap-1.5 rounded-md border-2 border-red-500 dark:border-red-400 bg-red-100 dark:bg-red-950/80 text-red-900 dark:text-red-200 font-bold tracking-wide shadow-sm ${
          compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'
        }`}
      >
        <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-red-600 dark:text-red-400" />
        <span>
          {prefix}URGENT · {daysRemaining}d left
        </span>
      </span>
    );
  }

  if (daysRemaining <= 30) {
    return (
      <span
        role="status"
        className={`inline-flex items-center gap-1.5 rounded-md border-2 border-amber-500 dark:border-amber-400 bg-amber-100 dark:bg-amber-950/75 text-amber-950 dark:text-amber-200 font-bold tracking-wide shadow-sm ${
          compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'
        }`}
      >
        <Clock className="w-3.5 h-3.5 shrink-0 text-amber-700 dark:text-amber-300" />
        <span>
          {prefix}EXPIRING IN {daysRemaining}d
        </span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 font-semibold ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-0.5 text-[11px]'
      }`}
    >
      <CheckCircle2 className="w-3 h-3 shrink-0" />
      <span>
        {prefix}COMPLIANT · {daysRemaining}d
      </span>
    </span>
  );
}

interface Compliance30DayAlertBannerProps {
  expiredCount: number;
  expiringWithin30dCount: number;
  licencesCount: number;
  inspectionsCount: number;
  equipmentCount: number;
  unreadManagerAlerts?: number;
  onAction?: () => void;
  actionLabel?: string;
}

export function Compliance30DayAlertBanner({
  expiredCount,
  expiringWithin30dCount,
  licencesCount,
  inspectionsCount,
  equipmentCount,
  unreadManagerAlerts = 0,
  onAction,
  actionLabel,
}: Compliance30DayAlertBannerProps) {
  const total = expiredCount + expiringWithin30dCount;
  if (total <= 0) return null;

  const isCritical = expiredCount > 0;
  const parts: string[] = [];
  if (licencesCount > 0) parts.push(`${licencesCount} licence${licencesCount === 1 ? '' : 's'}`);
  if (inspectionsCount > 0)
    parts.push(`${inspectionsCount} regulatory inspection${inspectionsCount === 1 ? '' : 's'}`);
  if (equipmentCount > 0)
    parts.push(`${equipmentCount} equipment safety check${equipmentCount === 1 ? '' : 's'}`);

  return (
    <div
      role="alert"
      className={`rounded-xl border-2 p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm ${
        isCritical
          ? 'border-red-500 bg-red-50 dark:bg-red-950/50 text-red-950 dark:text-red-100'
          : 'border-amber-500 bg-amber-50 dark:bg-amber-950/45 text-amber-950 dark:text-amber-100'
      }`}
    >
      <div className="flex items-start gap-3">
        <div
          className={`p-2 rounded-lg shrink-0 ${
            isCritical
              ? 'bg-red-600 text-white'
              : 'bg-amber-500 text-white'
          }`}
        >
          <AlertTriangle className="w-4 h-4" />
        </div>
        <div className="space-y-0.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-display font-bold text-sm">
              {isCritical
                ? `${expiredCount} Expired & ${total} Compliance Item${total === 1 ? '' : 's'} Due Within 30 Days`
                : `${total} Compliance Item${total === 1 ? '' : 's'} Expiring Within 30 Days`}
            </span>
            {unreadManagerAlerts > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#3E2723] text-[#FFF8E7] text-[10px] font-semibold">
                <BellRing className="w-3 h-3" />
                {unreadManagerAlerts} Manager Alert{unreadManagerAlerts === 1 ? '' : 's'}
              </span>
            )}
          </div>
          <p className="opacity-90">
            Immediate renewal or inspection attention required for {parts.join(', ')}.
          </p>
        </div>
      </div>
      {onAction && actionLabel && (
        <button
          type="button"
          onClick={onAction}
          className={`px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer shrink-0 ${
            isCritical
              ? 'bg-red-700 hover:bg-red-800 text-white'
              : 'bg-[#3E2723] hover:bg-[#2C1E17] text-[#FFF8E7]'
          }`}
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
