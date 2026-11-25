import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  RefreshCw,
  Search,
} from 'lucide-react';
import type { WorkspaceData } from '../lib/api';

export type SeoTaskUrgency = 'Critical' | 'High' | 'Medium';

export interface SeoOptimizationTask {
  id: string;
  title: string;
  detail: string;
  urgency: SeoTaskUrgency;
  category: string;
  actionLabel: string;
  targetModule: 'google' | 'seo' | 'reviews' | 'profile' | 'studio';
}

export interface GoogleSeoAuditSummary {
  score: number | null;
  scoreBand: 'Strong' | 'Moderate' | 'Needs Attention' | 'Not Audited';
  passedChecks: number;
  warningChecks: number;
  failedChecks: number;
  totalChecks: number;
  issueCount: number;
  placeName: string;
  isVerifiedSource: boolean;
  lastAuditAt: string | null;
  urgentTasks: SeoOptimizationTask[];
}

function resolveAuditCheckDestination(key: string): {
  category: string;
  actionLabel: string;
  targetModule: SeoOptimizationTask['targetModule'];
} {
  const normalized = key.toLowerCase();
  if (normalized.includes('website') || normalized.includes('phone') || normalized.includes('hours')) {
    return {
      category: 'Profile Accuracy',
      actionLabel: 'Update Profile',
      targetModule: 'profile',
    };
  }
  if (normalized.includes('review')) {
    return {
      category: 'Reputation Signals',
      actionLabel: 'Open Reviews',
      targetModule: 'reviews',
    };
  }
  if (normalized.includes('keyword') || normalized.includes('seo')) {
    return {
      category: 'Local Keywords',
      actionLabel: 'Optimize Keywords',
      targetModule: 'seo',
    };
  }
  return {
    category: 'GBP Audit',
    actionLabel: 'Fix in GMB',
    targetModule: 'google',
  };
}

export function deriveGoogleSeoAuditSummary(workspace: WorkspaceData): GoogleSeoAuditSummary {
  const gProfile = workspace.googleProfile;
  const checks = Array.isArray(gProfile?.auditChecks) ? gProfile.auditChecks : [];
  const rawScore =
    typeof gProfile?.completenessScore === 'number' && Number.isFinite(gProfile.completenessScore)
      ? Math.max(0, Math.min(100, Math.round(gProfile.completenessScore)))
      : null;

  const passedChecks = checks.filter((c) => c.status === 'pass').length;
  const failedChecks = checks.filter((c) => c.status === 'fail').length;
  const warningChecks = checks.filter(
    (c) => c.status === 'warning' || c.status === 'unavailable'
  ).length;
  const totalChecks = checks.length;

  const candidates: Array<{ rank: number; task: SeoOptimizationTask }> = [];

  // 1. Failing and warning audit checks from Google Business Profile SEO audit
  for (const chk of checks) {
    if (chk.status === 'fail') {
      const dest = resolveAuditCheckDestination(chk.key);
      candidates.push({
        rank: 100,
        task: {
          id: `audit-fail-${chk.key}`,
          title: chk.label,
          detail: chk.detail,
          urgency: 'Critical',
          category: dest.category,
          actionLabel: dest.actionLabel,
          targetModule: dest.targetModule,
        },
      });
    } else if (chk.status === 'warning' || chk.status === 'unavailable') {
      const dest = resolveAuditCheckDestination(chk.key);
      candidates.push({
        rank: chk.status === 'warning' ? 80 : 70,
        task: {
          id: `audit-warn-${chk.key}`,
          title: chk.label,
          detail: chk.detail,
          urgency: 'High',
          category: dest.category,
          actionLabel: dest.actionLabel,
          targetModule: dest.targetModule,
        },
      });
    }
  }

  // 2. Unreplied customer reviews impacting Google local pack ranking
  const unrepliedReviews = (workspace.reviews || []).filter(
    (r) => r.replyStatus === 'none' || r.replyStatus === 'draft'
  );
  if (unrepliedReviews.length > 0) {
    const urgentNegative = unrepliedReviews.filter((r) => r.rating <= 3 || r.complaintFlag).length;
    candidates.push({
      rank: urgentNegative > 0 ? 75 : 55,
      task: {
        id: 'seo-unreplied-reviews',
        title: `Respond to ${unrepliedReviews.length} pending Google review${unrepliedReviews.length === 1 ? '' : 's'}`,
        detail:
          urgentNegative > 0
            ? `${urgentNegative} low-rating or complaint review${urgentNegative === 1 ? '' : 's'} awaiting owner reply — active responses improve local pack trust.`
            : 'Replying consistently with local keywords strengthens Google Maps engagement signals.',
        urgency: urgentNegative > 0 ? 'High' : 'Medium',
        category: 'Review Signals',
        actionLabel: 'Reply Now',
        targetModule: 'reviews',
      },
    });
  }

  // 3. Top high-opportunity local SEO keyword gaps
  const topKeywords = [...(workspace.keywords || [])]
    .filter((k) => Number(k.opportunityScore || 0) >= 65)
    .sort((a, b) => Number(b.opportunityScore || 0) - Number(a.opportunityScore || 0));

  for (const kw of topKeywords.slice(0, 2)) {
    candidates.push({
      rank: Math.min(68, Math.round(Number(kw.opportunityScore || 65) * 0.7)),
      task: {
        id: `seo-keyword-${kw.id}`,
        title: `Target "${kw.term}"${kw.tamilTerm ? ` (${kw.tamilTerm})` : ''}`,
        detail:
          kw.recommendation ||
          `Opportunity score ${kw.opportunityScore}/100 (${kw.intent} intent · ${kw.competitorRank || 'local search gap'}).`,
        urgency: Number(kw.opportunityScore || 0) >= 85 ? 'High' : 'Medium',
        category: 'Local Keywords',
        actionLabel: 'Optimize SEO',
        targetModule: 'seo',
      },
    });
  }

  // 4. Google Business Profile post freshness fallback when score < 100
  const publishedGbpPosts = (workspace.contentItems || []).filter(
    (item) =>
      item.platform.toLowerCase().includes('google') &&
      item.approvalStatus === 'published'
  ).length;
  if (rawScore !== null && rawScore < 100 && publishedGbpPosts === 0) {
    candidates.push({
      rank: 45,
      task: {
        id: 'seo-gbp-post-freshness',
        title: 'Publish a menu-focused Google Business Profile update',
        detail:
          'No published GBP updates detected yet. Weekly Tamil and English dish posts improve local discovery clicks.',
        urgency: 'Medium',
        category: 'GBP Content',
        actionLabel: 'Create Post',
        targetModule: 'studio',
      },
    });
  }

  candidates.sort((a, b) => b.rank - a.rank);

  const urgentTasks = candidates.slice(0, 3).map((entry) => entry.task);

  const scoreBand: GoogleSeoAuditSummary['scoreBand'] =
    rawScore === null
      ? 'Not Audited'
      : rawScore >= 80
        ? 'Strong'
        : rawScore >= 55
          ? 'Moderate'
          : 'Needs Attention';

  return {
    score: rawScore,
    scoreBand,
    passedChecks,
    warningChecks,
    failedChecks,
    totalChecks,
    issueCount: failedChecks + warningChecks,
    placeName: gProfile?.placeName || workspace.restaurant.name,
    isVerifiedSource: Boolean(gProfile?.isVerifiedSource),
    lastAuditAt: gProfile?.lastAuditAt || null,
    urgentTasks,
  };
}

function formatAuditDate(iso: string | null): string {
  if (!iso) return 'Not audited yet';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Not audited yet';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(dt);
  } catch {
    return iso.slice(0, 10);
  }
}

export function GoogleSeoAuditWidget({
  workspace,
  onNavigate,
  onRefresh,
}: {
  workspace: WorkspaceData;
  onNavigate: (moduleId: string) => void;
  onRefresh?: () => Promise<void>;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const summary = useMemo(() => deriveGoogleSeoAuditSummary(workspace), [workspace]);

  const scoreToneClass =
    summary.scoreBand === 'Strong'
      ? 'text-emerald-700'
      : summary.scoreBand === 'Moderate'
        ? 'text-amber-700'
        : summary.scoreBand === 'Needs Attention'
          ? 'text-rose-700'
          : 'text-slate-600';

  const ringStrokeClass =
    summary.scoreBand === 'Strong'
      ? 'stroke-emerald-600'
      : summary.scoreBand === 'Moderate'
        ? 'stroke-amber-500'
        : summary.scoreBand === 'Needs Attention'
          ? 'stroke-rose-600'
          : 'stroke-slate-300';

  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const normalizedProgress = summary.score !== null ? summary.score / 100 : 0;
  const strokeDashoffset = circumference * (1 - normalizedProgress);

  const handleRefreshAudit = async () => {
    if (!onRefresh || refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <section
      aria-label="Google SEO Audit Results"
      className="bg-white border border-slate-200 rounded-lg p-5 space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <h2 className="text-sm font-semibold text-slate-900">
            Google SEO Audit
          </h2>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
            <span className="truncate max-w-md text-slate-700 font-medium">
              {summary.placeName}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {summary.isVerifiedSource ? 'Verified GBP Source' : 'Listing Audit'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Audited {formatAuditDate(summary.lastAuditAt)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onRefresh && (
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void handleRefreshAudit()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('seo')}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 hover:underline cursor-pointer whitespace-nowrap shrink-0"
          >
            Keywords
          </button>
          <button
            type="button"
            onClick={() => onNavigate('google')}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Audit &amp; Checklist</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Score Gauge & Top 3 Urgent Optimization Tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-4 border-t border-slate-100">
        {/* Left: Current SEO Audit Score */}
        <div className="lg:col-span-4 flex flex-col justify-between gap-4 lg:pr-6 lg:border-r lg:border-slate-100">
          <div className="flex items-center gap-4">
            <div
              className="relative w-24 h-24 shrink-0"
              role="progressbar"
              aria-valuenow={summary.score ?? 0}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Google SEO audit completeness score"
            >
              <svg className="w-24 h-24 -rotate-90" viewBox="0 0 96 96" aria-hidden="true">
                <circle
                  cx="48"
                  cy="48"
                  r={radius}
                  fill="none"
                  className="stroke-slate-100"
                  strokeWidth="7"
                />
                <circle
                  cx="48"
                  cy="48"
                  r={radius}
                  fill="none"
                  className={ringStrokeClass}
                  strokeWidth="7"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-mono tabular-nums text-2xl font-semibold leading-none text-slate-900">
                  {summary.score !== null ? summary.score : '—'}
                </span>
                <span className="font-mono tabular-nums text-[10px] text-slate-400 mt-1">
                  / 100
                </span>
              </div>
            </div>

            <div className="min-w-0 space-y-1">
              <p className="text-xs font-medium text-slate-500">
                Current Audit Score
              </p>
              <p className={`text-sm font-semibold ${scoreToneClass}`}>
                {summary.scoreBand}
              </p>
              <p className="text-xs text-slate-600 font-mono tabular-nums">
                {summary.totalChecks > 0
                  ? `${summary.passedChecks}/${summary.totalChecks} checks passing`
                  : 'No checks logged'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-3 border-t border-slate-100 text-xs text-slate-500 font-mono tabular-nums">
            <span className="text-emerald-700 font-medium">{summary.passedChecks} passed</span>
            <span aria-hidden="true">·</span>
            <span className="text-amber-700 font-medium">{summary.warningChecks} warnings</span>
            <span aria-hidden="true">·</span>
            <span className={summary.failedChecks > 0 ? 'text-rose-700 font-medium' : ''}>
              {summary.failedChecks} failed
            </span>
          </div>
        </div>

        {/* Right: Top 3 Urgent Optimization Tasks */}
        <div className="lg:col-span-8 space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-900">
              Top 3 Urgent Optimization Tasks
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {summary.urgentTasks.length} of 3 prioritized
            </span>
          </div>

          {summary.score === null && summary.urgentTasks.length === 0 ? (
            <div className="py-4 space-y-3">
              <p className="text-xs text-slate-600">
                No Google SEO audit has been recorded for this restaurant yet. Connect Google Business Profile to run a live listing audit and surface priority fixes.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('google')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer whitespace-nowrap"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Run Google Business Audit</span>
              </button>
            </div>
          ) : summary.urgentTasks.length === 0 ? (
            <div className="py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-slate-900">
                    No urgent Google SEO gaps detected
                  </p>
                  <p className="text-xs text-slate-600">
                    All audited profile checks are passing. Keep publishing weekly GBP menu updates and monitoring local keywords.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('studio')}
                className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap shrink-0"
              >
                Open Content Studio
              </button>
            </div>
          ) : (
            <ol className="divide-y divide-slate-100">
              {summary.urgentTasks.map((task, idx) => {
                const isCritical = task.urgency === 'Critical';
                const isHigh = task.urgency === 'High';
                const urgencyClass = isCritical
                  ? 'text-rose-700'
                  : isHigh
                    ? 'text-amber-700'
                    : 'text-slate-600';

                return (
                  <li
                    key={task.id}
                    className="py-3 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <span className="font-mono tabular-nums text-xs font-semibold text-slate-400 pt-0.5 shrink-0">
                        0{idx + 1}.
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <span className="font-semibold text-slate-900">
                            {task.title}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className={`inline-flex items-center gap-1 font-medium ${urgencyClass}`}>
                            {isCritical ? (
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>{task.urgency}</span>
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="text-slate-500">{task.category}</span>
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed break-words [overflow-wrap:anywhere]">
                          {task.detail}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onNavigate(task.targetModule)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 border border-slate-200 rounded-md cursor-pointer whitespace-nowrap shrink-0 self-start"
                    >
                      <span>{task.actionLabel}</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
    </section>
  );
}
