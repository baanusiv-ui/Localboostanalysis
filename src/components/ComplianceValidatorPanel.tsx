import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  ComplianceOverallStatus,
  ComplianceValidationReport,
} from '../lib/api';

interface ComplianceValidatorPanelProps {
  report: ComplianceValidationReport | null | undefined;
  loading?: boolean;
  interceptedMessage?: string | null;
  compact?: boolean;
  onRevalidate?: () => void;
  canOwnerOverride?: boolean;
  ownerOverrideLabel?: string;
  onOwnerOverride?: () => void;
  overrideBusy?: boolean;
}

const STATUS_META: Record<
  ComplianceOverallStatus,
  {
    label: string;
    containerClass: string;
    textClass: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  passed: {
    label: 'API Compliant',
    containerClass: 'bg-emerald-50/60 border-emerald-200',
    textClass: 'text-emerald-800',
    icon: ShieldCheck,
  },
  warnings: {
    label: 'Needs Owner Review',
    containerClass: 'bg-amber-50/70 border-amber-200',
    textClass: 'text-amber-900',
    icon: AlertTriangle,
  },
  blocked: {
    label: 'Blocked Before Approval',
    containerClass: 'bg-red-50/70 border-red-200',
    textClass: 'text-red-800',
    icon: ShieldAlert,
  },
};

function formatRatioPercent(count: number, limit: number): number {
  if (!limit || limit <= 0) return 0;
  return Math.min(100, Math.round((count / limit) * 100));
}

export function ComplianceValidatorPanel({
  report,
  loading = false,
  interceptedMessage = null,
  compact = false,
  onRevalidate,
  canOwnerOverride = false,
  ownerOverrideLabel = 'Proceed with Owner Override',
  onOwnerOverride,
  overrideBusy = false,
}: ComplianceValidatorPanelProps) {
  const [expanded, setExpanded] = useState<boolean>(
    () => Boolean(!compact || (report && report.status !== 'passed') || interceptedMessage)
  );

  if (loading && !report) {
    return (
      <div className="border border-slate-200 rounded-md bg-slate-50 px-3.5 py-2.5 flex items-center gap-2 text-xs text-slate-600">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-500 shrink-0" />
        <span>Compliance Validator is checking Facebook, Instagram, and Google API constraints...</span>
      </div>
    );
  }

  if (!report) {
    return (
      <div className="border border-slate-200 rounded-md bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>Compliance Validator has not checked this item yet.</span>
        </div>
        {onRevalidate && (
          <button
            type="button"
            disabled={loading}
            onClick={onRevalidate}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            <span>Run Compliance Check</span>
          </button>
        )}
      </div>
    );
  }

  const meta = STATUS_META[report.status];
  const StatusIcon = meta.icon;
  const hasIssues = report.issues.length > 0;
  const isOpen = Boolean(interceptedMessage) || expanded;

  const platformNames = report.platformResults.map((p) => p.platformLabel).join(' · ');

  return (
    <div className={`border rounded-md ${meta.containerClass}`}>
      {/* Header Row */}
      <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <StatusIcon className={`w-4 h-4 mt-0.5 shrink-0 ${meta.textClass}`} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span className={`font-semibold ${meta.textClass}`}>
                Compliance Validator: {meta.label}
              </span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-700 font-mono tabular-nums text-[11px]">
                {report.blockersCount} blockers · {report.warningsCount} warnings ·{' '}
                {report.passedChecksCount} passed
              </span>
            </div>
            <p className="text-[11px] text-slate-600 mt-0.5">
              Checked against {platformNames}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onRevalidate && (
            <button
              type="button"
              disabled={loading}
              onClick={onRevalidate}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
              <span>Re-check</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
          >
            <span>{isOpen ? 'Hide details' : 'Inspect checks'}</span>
            {isOpen ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Interception Callout when a transition was halted */}
      {interceptedMessage && (
        <div className="mx-3.5 mb-2.5 px-3 py-2 rounded bg-white border border-red-200 text-xs text-red-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2">
            <XCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-red-600" />
            <span>
              <strong>Intercepted before Approval Centre:</strong> {interceptedMessage}
            </span>
          </div>
          {canOwnerOverride && onOwnerOverride && (
            <button
              type="button"
              disabled={overrideBusy}
              onClick={onOwnerOverride}
              className="px-2.5 py-1 text-[11px] font-medium text-red-800 bg-red-50 hover:bg-red-100 border border-red-200 rounded cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              {overrideBusy ? 'Applying Override...' : ownerOverrideLabel}
            </button>
          )}
        </div>
      )}

      {/* Expanded Platform Metrics + Issues */}
      {isOpen && (
        <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-200/70 space-y-3 bg-white/80 rounded-b-md">
          {/* Per-Platform API Constraint Meters */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {report.platformResults.map((pr) => {
              const charPct = formatRatioPercent(
                pr.metrics.characterCount,
                pr.metrics.characterLimit
              );
              const isOverChar = pr.metrics.characterCount > pr.metrics.characterLimit;
              const isOverHashtags =
                pr.metrics.hashtagLimit !== null &&
                pr.metrics.hashtagCount > pr.metrics.hashtagLimit;
              const statusTone =
                pr.status === 'blocked'
                  ? 'text-red-700'
                  : pr.status === 'warnings'
                    ? 'text-amber-800'
                    : 'text-emerald-700';

              return (
                <div
                  key={pr.platform}
                  className="border border-slate-200 rounded bg-white p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900">{pr.platformLabel}</span>
                    <span className={`text-[11px] font-medium ${statusTone}`}>
                      {pr.status === 'blocked'
                        ? `${pr.blockersCount} blocker${pr.blockersCount === 1 ? '' : 's'}`
                        : pr.status === 'warnings'
                          ? `${pr.warningsCount} warning${pr.warningsCount === 1 ? '' : 's'}`
                          : 'Passed'}
                    </span>
                  </div>

                  {/* Character budget bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-600 font-mono tabular-nums">
                      <span>Copy length</span>
                      <span className={isOverChar ? 'text-red-700 font-semibold' : ''}>
                        {pr.metrics.characterCount.toLocaleString()} /{' '}
                        {pr.metrics.characterLimit.toLocaleString()}
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          isOverChar
                            ? 'bg-red-600'
                            : charPct > 85
                              ? 'bg-amber-500'
                              : 'bg-emerald-600'
                        }`}
                        style={{ width: `${charPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 font-mono tabular-nums">
                    <span className={isOverHashtags ? 'text-red-700 font-semibold' : ''}>
                      Tags: {pr.metrics.hashtagCount}
                      {pr.metrics.hashtagLimit ? `/${pr.metrics.hashtagLimit}` : ''}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span>
                      Media:{' '}
                      {pr.metrics.hasMedia
                        ? (pr.metrics.mediaFormat || 'attached').toUpperCase()
                        : 'none'}
                    </span>
                    {pr.metrics.aspectRatio && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span>AR: {pr.metrics.aspectRatio}</span>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Highlighted Issues List */}
          {hasIssues ? (
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                Highlighted Issues for Owner Review ({report.issues.length})
              </p>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded bg-white">
                {report.issues.map((issue) => {
                  const isBlocker = issue.severity === 'blocker';
                  return (
                    <div key={issue.id} className="p-2.5 flex items-start gap-2.5 text-xs">
                      {isBlocker ? (
                        <XCircle className="w-3.5 h-3.5 text-red-600 mt-0.5 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 mt-0.5 shrink-0" />
                      )}
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span
                            className={`font-semibold ${
                              isBlocker ? 'text-red-800' : 'text-amber-900'
                            }`}
                          >
                            {isBlocker ? 'Blocker' : 'Warning'}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="font-medium text-slate-900">
                            {issue.platformLabel} — {issue.title}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="font-mono text-[10px] text-slate-500">
                            {issue.apiConstraint}
                          </span>
                        </div>
                        <p className="text-slate-700">{issue.message}</p>
                        <p className="text-[11px] text-slate-600">
                          <span className="font-medium text-slate-800">Fix:</span>{' '}
                          {issue.recommendation}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs text-emerald-800">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>{report.summary}</span>
            </div>
          )}

          {report.status === 'blocked' && canOwnerOverride && onOwnerOverride && !interceptedMessage && (
            <div className="pt-1 flex items-center justify-between gap-2 text-[11px] text-slate-600">
              <span>
                Blocker issues will stop automatic entry to the Approval Centre until fixed.
              </span>
              <button
                type="button"
                disabled={overrideBusy}
                onClick={onOwnerOverride}
                className="px-2.5 py-1 text-[11px] font-medium text-red-800 bg-red-50 hover:bg-red-100 border border-red-200 rounded cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                {overrideBusy ? 'Applying Override...' : ownerOverrideLabel}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
