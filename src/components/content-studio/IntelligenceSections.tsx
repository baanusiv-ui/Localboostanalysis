import React, { useState } from 'react';
import type {
  ContentStudioWorkspaceResponse,
  CustomerPainPointRecord,
  MenuIntelligenceBucket,
  MenuIntelligenceItemRecord,
} from '../../lib/api';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Database,
  MessageSquare,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Utensils,
} from 'lucide-react';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

const ALL_MENU_BUCKETS: MenuIntelligenceBucket[] = [
  'Best Sellers',
  'High Margin',
  'Low Sales',
  'New Items',
  'Frequently Requested',
  'Seasonal Items',
  'Under-promoted Items',
  'Customer Favourites',
];

export function MarketingIntelligenceSection({
  studio,
  onNavigateTab,
}: {
  studio: ContentStudioWorkspaceResponse;
  onNavigateTab: (tabId: string) => void;
}) {
  const mi = studio.marketingIntelligence;
  const sentiment = mi.overallSentiment;

  return (
    <div className="space-y-6">
      {/* Connected Data Sources Readiness */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Database className="w-4 h-4 text-blue-700" />
              <span>Connected Business Data Sources</span>
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Marketing Intelligence uses actual connected records only and strictly separates unavailable integrations from zero values.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            Score: {mi.intelligenceScore}/100
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {mi.sources.map((src) => (
            <div key={src.sourceKey} className="border border-slate-200 rounded-md p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900">{src.label}</span>
                <span
                  className={`text-[11px] font-mono uppercase ${
                    !src.connected
                      ? 'text-slate-400'
                      : src.dataAvailable
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                  }`}
                >
                  {!src.connected ? 'Unavailable' : src.dataAvailable ? 'Active' : 'Empty (0)'}
                </span>
              </div>
              <p className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                {src.recordCount === null ? 'Unavailable' : src.recordCount.toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-500 leading-relaxed">{src.detail}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Sentiment, Repeat Guests & POS Snapshot */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
          <p className="text-xs font-semibold text-slate-900">Overall Customer Sentiment</p>
          {sentiment.dataAvailable ? (
            <>
              <div className="flex items-baseline justify-between">
                <span className="text-xl font-semibold text-slate-900">{sentiment.label}</span>
                <span className="text-sm font-mono tabular-nums text-slate-700">
                  {sentiment.avgRating !== null ? `${sentiment.avgRating.toFixed(2)} / 5.0` : '—'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-xs font-mono tabular-nums">
                <div>
                  <p className="text-[11px] text-slate-500">Positive</p>
                  <p className="font-semibold text-emerald-700">{sentiment.positivePct ?? 0}%</p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Neutral</p>
                  <p className="font-semibold text-slate-700">{sentiment.neutralPct ?? 0}%</p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Negative</p>
                  <p className="font-semibold text-red-700">{sentiment.negativePct ?? 0}%</p>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Based on {sentiment.totalReviews} review(s) and {sentiment.totalFeedbacks} direct feedback record(s).
              </p>
            </>
          ) : (
            <p className="text-xs text-slate-500 py-2">
              Sentiment unavailable — no customer reviews or feedback records imported yet.
            </p>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
          <p className="text-xs font-semibold text-slate-900">Repeat Customer Behaviour (CRM)</p>
          {mi.repeatCustomerSummary.dataAvailable ? (
            <div className="grid grid-cols-3 gap-2 pt-1 font-mono tabular-nums">
              <div>
                <p className="text-[11px] font-sans text-slate-500">Guests</p>
                <p className="text-lg font-semibold text-slate-900">
                  {mi.repeatCustomerSummary.totalCustomers ?? 0}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-sans text-slate-500">Repeat</p>
                <p className="text-lg font-semibold text-blue-700">
                  {mi.repeatCustomerSummary.repeatCustomers ?? 0}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-sans text-slate-500">Repeat Rate</p>
                <p className="text-lg font-semibold text-emerald-700">
                  {mi.repeatCustomerSummary.repeatRatePct !== null
                    ? `${mi.repeatCustomerSummary.repeatRatePct}%`
                    : '0%'}
                </p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500 py-2">
              Unavailable — zero CRM customer profiles recorded yet.
            </p>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
          <p className="text-xs font-semibold text-slate-900">Read-Only POS Sales Velocity</p>
          {mi.posSalesSummary.dataAvailable ? (
            <div className="grid grid-cols-3 gap-2 pt-1 font-mono tabular-nums">
              <div>
                <p className="text-[11px] font-sans text-slate-500">Net Sales</p>
                <p className="text-base font-semibold text-slate-900">
                  ₹{Math.round(mi.posSalesSummary.totalNetSales || 0).toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-sans text-slate-500">Orders</p>
                <p className="text-base font-semibold text-slate-900">
                  {(mi.posSalesSummary.totalOrders || 0).toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-sans text-slate-500">Avg Order</p>
                <p className="text-base font-semibold text-slate-900">
                  {mi.posSalesSummary.avgOrderValue !== null
                    ? `₹${Math.round(mi.posSalesSummary.avgOrderValue)}`
                    : '—'}
                </p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500 py-2">
              Unavailable — connect or import read-only Paanagam POS summaries to unlock sales velocity.
            </p>
          )}
        </div>
      </div>

      {/* Trends, Dish Mentions & Opportunities */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-700" />
            <span>Positive Feedback Trends &amp; Preferences</span>
          </h3>
          {mi.positiveFeedbackTrends.length === 0 ? (
            <p className="text-xs text-slate-500">No positive trend signals extracted yet.</p>
          ) : (
            <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
              {mi.positiveFeedbackTrends.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          )}
          {mi.customerPreferences.length > 0 && (
            <div className="pt-2 border-t border-slate-100">
              <p className="text-[11px] font-semibold text-slate-700 mb-1">Customer Preferences</p>
              <ul className="space-y-1 text-xs text-slate-600 list-disc pl-4">
                {mi.customerPreferences.map((pref, idx) => (
                  <li key={idx}>{pref}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
            <TrendingDown className="w-3.5 h-3.5 text-red-700" />
            <span>Negative Feedback Trends &amp; Emerging Complaints</span>
          </h3>
          {mi.negativeFeedbackTrends.length === 0 && mi.emergingComplaints.length === 0 ? (
            <p className="text-xs text-slate-500">No negative trends or active complaints recorded.</p>
          ) : (
            <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
              {[...mi.negativeFeedbackTrends, ...mi.emergingComplaints].slice(0, 6).map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          )}
          {mi.unmetCustomerNeeds.length > 0 && (
            <div className="pt-2 border-t border-slate-100">
              <p className="text-[11px] font-semibold text-slate-700 mb-1">Unmet Customer Needs</p>
              <ul className="space-y-1 text-xs text-slate-600 list-disc pl-4">
                {mi.unmetCustomerNeeds.map((need, idx) => (
                  <li key={idx}>{need}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-900">Frequently Mentioned Menu Items</h3>
            <button
              type="button"
              onClick={() => onNavigateTab('menu_intel')}
              className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
            >
              Open Menu Intelligence →
            </button>
          </div>
          {mi.frequentlyMentionedMenuItems.length === 0 ? (
            <p className="text-xs text-slate-500">
              Zero menu items matched in current customer reviews or feedback text.
            </p>
          ) : (
            <ResponsiveTableContainer>
            <table className="w-full text-left text-xs">
              <thead className="text-[11px] text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-1.5 pr-3 font-medium">Menu Item</th>
                  <th className="py-1.5 pr-3 font-medium text-right">Mentions</th>
                  <th className="py-1.5 pr-3 font-medium text-right">Positive</th>
                  <th className="py-1.5 font-medium text-right">Negative</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                {mi.frequentlyMentionedMenuItems.map((m, idx) => (
                  <tr key={idx}>
                    <td className="py-2 pr-3 font-sans font-medium text-slate-900">{m.name}</td>
                    <td className="py-2 pr-3 text-right text-slate-700">{m.mentions}</td>
                    <td className="py-2 pr-3 text-right text-emerald-700">{m.positiveMentions}</td>
                    <td className="py-2 text-right text-red-700">{m.negativeMentions}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </ResponsiveTableContainer>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-900">Verified Marketing Opportunities</h3>
            <button
              type="button"
              onClick={() => onNavigateTab('daily_campaign')}
              className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
            >
              Launch Daily Campaign →
            </button>
          </div>
          {mi.marketingOpportunities.length === 0 ? (
            <p className="text-xs text-slate-500">Connect menu, reviews, or POS data to surface opportunities.</p>
          ) : (
            <ul className="space-y-2 text-xs text-slate-700">
              {mi.marketingOpportunities.map((opp, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-blue-700 shrink-0 mt-0.5" />
                  <span>{opp}</span>
                </li>
              ))}
            </ul>
          )}
          {mi.customerExpectations.length > 0 && (
            <div className="pt-2 border-t border-slate-100">
              <p className="text-[11px] font-semibold text-slate-700 mb-1">Core Guest Expectations</p>
              <p className="text-xs text-slate-600">{mi.customerExpectations.join(' · ')}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function ReviewFeedbackAnalysisSection({
  studio,
  busy,
  onRunAnalysis,
}: {
  studio: ContentStudioWorkspaceResponse;
  busy: boolean;
  onRunAnalysis: () => Promise<void>;
}) {
  const analysis = studio.latestFeedbackAnalysis;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-blue-700" />
            <span>AI Review &amp; Customer Feedback Intelligence</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Extracts positive dimensions, negative complaints, severity, trends, and 5-part customer intent from verified reviews and CRM feedback.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={onRunAnalysis}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
          <span>{busy ? 'Analysing Feedback...' : 'Run AI Review & Feedback Analysis'}</span>
        </button>
      </div>

      {!analysis ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center space-y-2">
          <p className="text-sm font-medium text-slate-900">No AI Review &amp; Feedback Analysis Run Yet</p>
          <p className="text-xs text-slate-500 max-w-lg mx-auto">
            Click &ldquo;Run AI Review &amp; Feedback Analysis&rdquo; above to evaluate your connected Google Business reviews and direct customer feedback through the Central AI Provider.
          </p>
        </div>
      ) : (
        <>
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 border-b border-slate-100 pb-2.5">
              <span>
                Sentiment: <strong className="text-slate-900">{analysis.overallSentiment}</strong> · Analysed{' '}
                <span className="font-mono tabular-nums">{analysis.reviewsAnalysedCount}</span> reviews &amp;{' '}
                <span className="font-mono tabular-nums">{analysis.feedbacksAnalysedCount}</span> direct feedbacks
              </span>
              <span className="font-mono text-[11px]">
                {analysis.provider}/{analysis.model}
                {analysis.fallbackUsed ? ' (fallback)' : ''} · {new Date(analysis.analysedAt).toLocaleString()}
              </span>
            </div>
            <p className="text-xs text-slate-800 leading-relaxed">{analysis.executiveSummary}</p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Positive Themes */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h3 className="text-xs font-semibold text-slate-900">
                Positive Dimensions ({analysis.positiveThemes.length})
              </h3>
              {analysis.positiveThemes.length === 0 ? (
                <p className="text-xs text-slate-500">No positive themes identified.</p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {analysis.positiveThemes.map((t, i) => (
                    <div key={i} className="py-2.5 space-y-1">
                      <div className="flex items-center justify-between font-mono tabular-nums">
                        <span className="font-sans font-semibold text-emerald-800">{t.dimension}</span>
                        <span className="text-[11px] text-slate-500">
                          freq: {t.frequency} · {t.trend}
                        </span>
                      </div>
                      <p className="text-slate-700">{t.summary}</p>
                      {t.supportingIds.length > 0 && (
                        <p className="text-[11px] font-mono text-slate-400">
                          Ref IDs: #{t.supportingIds.join(', #')}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Negative Themes */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h3 className="text-xs font-semibold text-slate-900">
                Negative Dimensions &amp; Severity ({analysis.negativeThemes.length})
              </h3>
              {analysis.negativeThemes.length === 0 ? (
                <p className="text-xs text-slate-500">No negative themes identified.</p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {analysis.negativeThemes.map((t, i) => (
                    <div key={i} className="py-2.5 space-y-1">
                      <div className="flex items-center justify-between font-mono tabular-nums">
                        <span className="font-sans font-semibold text-red-800">{t.dimension}</span>
                        <span className="text-[11px] text-slate-600 uppercase">
                          {t.severity} · freq: {t.frequency} · {t.trend}
                        </span>
                      </div>
                      <p className="text-slate-700">{t.summary}</p>
                      {t.supportingIds.length > 0 && (
                        <p className="text-[11px] font-mono text-slate-400">
                          Ref IDs: #{t.supportingIds.join(', #')}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 5-Part Customer Intent Matrix */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-xs font-semibold text-slate-900">Customer Intent Breakdown</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              {[
                { label: 'What Guests Appreciate', items: analysis.customerIntent.appreciates },
                { label: 'What Guests Expect', items: analysis.customerIntent.expects },
                { label: 'What Guests Dislike', items: analysis.customerIntent.dislikes },
                { label: 'Repeat Visit Drivers', items: analysis.customerIntent.repeatVisitDrivers },
                { label: 'Purchase Blockers', items: analysis.customerIntent.purchaseBlockers },
              ].map((col) => (
                <div key={col.label} className="border border-slate-200 rounded-md p-3 space-y-1.5">
                  <p className="text-[11px] font-semibold text-slate-800">{col.label}</p>
                  {col.items.length === 0 ? (
                    <p className="text-[11px] text-slate-400">None noted</p>
                  ) : (
                    <ul className="space-y-1 text-[11px] text-slate-600 list-disc pl-3.5">
                      {col.items.map((it, idx) => (
                        <li key={idx}>{it}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Improvements & Opportunities */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
              <h3 className="text-xs font-semibold text-slate-900">Recommended Operational Improvements</h3>
              <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                {analysis.businessImprovements.map((imp, idx) => (
                  <li key={idx}>{imp}</li>
                ))}
              </ul>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
              <h3 className="text-xs font-semibold text-slate-900">Honest Marketing Opportunities</h3>
              <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                {analysis.marketingOpportunities.map((opp, idx) => (
                  <li key={idx}>{opp}</li>
                ))}
              </ul>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function PainPointIntelligenceSection({
  studio,
  userRole,
  busy,
  onRunPainPoints,
  onToggleResolve,
}: {
  studio: ContentStudioWorkspaceResponse;
  userRole: 'owner' | 'manager' | 'operator';
  busy: boolean;
  onRunPainPoints: () => Promise<void>;
  onToggleResolve: (painPoint: CustomerPainPointRecord) => Promise<void>;
}) {
  const pp = studio.painPointIntelligence;
  const canResolve = userRole === 'owner' || userRole === 'manager';

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-700" />
            <span>Customer Pain Point Intelligence &amp; Anti-Deception Guard</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Separates internal operational fixes from honest marketing angles and blocks deceptive claims when operational issues remain unresolved.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={onRunPainPoints}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
          <span>{busy ? 'Analysing Pain Points...' : 'Run AI Pain Point Analysis'}</span>
        </button>
      </div>

      {pp.painPoints.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center space-y-2">
          <p className="text-sm font-medium text-slate-900">No Customer Pain Points Extracted Yet</p>
          <p className="text-xs text-slate-500 max-w-lg mx-auto">
            Run Pain Point Intelligence to trace guest complaints to specific review/feedback IDs, separate operational fixes from honest promotions, and activate deceptive-claim guards.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {pp.painPoints.map((item) => (
            <div
              key={item.id}
              className={`bg-white border rounded-lg p-5 space-y-4 ${
                item.resolved ? 'border-slate-200 opacity-80' : 'border-slate-300'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">{item.title}</h3>
                    <span className="text-[11px] font-mono uppercase text-slate-500">
                      [{item.category} · {item.severity} · {item.resolved ? 'RESOLVED' : 'ACTIVE'}]
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{item.description}</p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 mt-1">
                    Occurrences: {item.occurrenceCount} · Segment: {item.affectedSegment} · Review Refs:{' '}
                    {item.supportingReviewIds.length > 0 ? `#${item.supportingReviewIds.join(', #')}` : 'None'} · Feedback Refs:{' '}
                    {item.supportingFeedbackIds.length > 0 ? `#${item.supportingFeedbackIds.join(', #')}` : 'None'}
                  </p>
                </div>
                {canResolve && (
                  <button
                    type="button"
                    onClick={() => onToggleResolve(item)}
                    className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    {item.resolved ? 'Reopen Issue' : 'Mark Operationally Resolved'}
                  </button>
                )}
              </div>

              {item.evidenceQuotes.length > 0 && (
                <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-xs text-slate-700 space-y-1">
                  <p className="text-[11px] font-semibold text-slate-600">Verified Guest Evidence</p>
                  {item.evidenceQuotes.map((q, idx) => (
                    <p key={idx} className="italic">
                      &ldquo;{q}&rdquo;
                    </p>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                <div className="border border-amber-200 bg-amber-50/50 rounded-md p-3.5 space-y-1.5">
                  <p className="font-semibold text-amber-900">
                    1. Operational Improvement (Internal Kitchen / Floor Fix)
                  </p>
                  <p className="text-slate-800">{item.operationalImprovement}</p>
                  <p className="text-[11px] text-slate-600">Impact: {item.businessImpact}</p>
                </div>
                <div className="border border-emerald-200 bg-emerald-50/50 rounded-md p-3.5 space-y-1.5">
                  <p className="font-semibold text-emerald-900">
                    2. Honest Promotional Opportunity (Never Disguises Operational Issue)
                  </p>
                  <p className="text-slate-800">{item.promotionalOpportunity}</p>
                  <p className="text-[11px] text-emerald-800">
                    Suggested Copy Direction: {item.suggestedCampaignMessage}
                  </p>
                </div>
              </div>

              {!item.resolved && item.blockedClaims.length > 0 && (
                <div className="flex items-start gap-2 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md p-3">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">Blocked Deceptive Claims while unresolved: </span>
                    <span className="font-mono text-[11px]">{item.blockedClaims.join(' · ')}</span>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Supporting Expectations, Motivations & Sensitivity */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1.5">
          <p className="font-semibold text-slate-900">Purchase Motivations</p>
          {pp.topPurchaseMotivations.length === 0 ? (
            <p className="text-slate-500">Run analysis to populate.</p>
          ) : (
            <ul className="list-disc pl-4 space-y-1 text-slate-700">
              {pp.topPurchaseMotivations.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
          )}
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1.5">
          <p className="font-semibold text-slate-900">Price Sensitivity</p>
          <p className="text-slate-700">
            {pp.priceSensitivitySummary || 'No verified price-sensitivity signal recorded yet.'}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1.5">
          <p className="font-semibold text-slate-900">Service &amp; Product Concerns</p>
          <p className="text-slate-700">
            {pp.serviceConcernsSummary || 'No active service concern summary recorded yet.'}
          </p>
          {pp.dissatisfiedProducts.length > 0 && (
            <p className="text-[11px] text-red-700 pt-1">
              Watchlist items: {pp.dissatisfiedProducts.join(', ')}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function MenuIntelligenceSection({
  studio,
  busy,
  onEnrichMenu,
  onToggleAvailability,
  onSelectDishForCampaign,
}: {
  studio: ContentStudioWorkspaceResponse;
  busy: boolean;
  onEnrichMenu: () => Promise<void>;
  onToggleAvailability: (
    item: MenuIntelligenceItemRecord,
    patch: { isAvailable?: boolean; isSeasonal?: boolean }
  ) => Promise<void>;
  onSelectDishForCampaign: (menuItemId: number) => void;
}) {
  const [selectedBucket, setSelectedBucket] = useState<'ALL' | MenuIntelligenceBucket>('ALL');
  const items = studio.menuIntelligence.items;
  const filtered =
    selectedBucket === 'ALL'
      ? items
      : items.filter((item) => item.buckets.includes(selectedBucket));

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Utensils className="w-4 h-4 text-blue-700" />
            <span>Menu Intelligence Engine (Read-Only POS + Verified BOM + Guest Mentions)</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Classifies actual catalogue dishes across 8 marketing buckets. Unavailable items are strictly excluded from campaign generation.
          </p>
        </div>
        <button
          type="button"
          disabled={busy || items.length === 0}
          onClick={onEnrichMenu}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{busy ? 'Enriching Angles...' : 'Enrich Menu Angles with AI'}</span>
        </button>
      </div>

      {studio.menuIntelligence.portfolioSummary && (
        <div className="bg-blue-50/60 border border-blue-200 rounded-lg p-4 text-xs text-slate-800">
          <strong className="font-semibold text-blue-900">AI Portfolio Guidance: </strong>
          {studio.menuIntelligence.portfolioSummary}
        </div>
      )}

      {/* 8-Bucket Filter Bar */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSelectedBucket('ALL')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap ${
            selectedBucket === 'ALL'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          All Dishes ({items.length})
        </button>
        {ALL_MENU_BUCKETS.map((bucket) => (
          <button
            key={bucket}
            type="button"
            onClick={() => setSelectedBucket(bucket)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap ${
              selectedBucket === bucket
                ? 'bg-blue-700 text-white border-blue-700'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {bucket} ({studio.menuIntelligence.bucketCounts[bucket] ?? 0})
          </button>
        ))}
      </div>

      {/* Menu Intelligence Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No menu items match the selected bucket.
          </div>
        ) : (
          <ResponsiveTableContainer>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Menu Item (EN / தமிழ்)</th>
                  <th className="py-2.5 px-3 font-medium">Price</th>
                  <th className="py-2.5 px-3 font-medium">POS Sales</th>
                  <th className="py-2.5 px-3 font-medium">BOM Margin</th>
                  <th className="py-2.5 px-3 font-medium">Mentions</th>
                  <th className="py-2.5 px-3 font-medium">Classifications</th>
                  <th className="py-2.5 px-3 font-medium">Recommended Angle</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => (
                  <tr key={item.menuItemId} className={!item.isAvailable ? 'bg-slate-50/70 opacity-75' : ''}>
                    <td className="py-3 px-3">
                      <p className="font-semibold text-slate-900">{item.name}</p>
                      {item.tamilName && <p className="text-[11px] text-slate-600">{item.tamilName}</p>}
                      <p className="text-[11px] text-slate-400">{item.category}</p>
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {item.priceDisplay}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                      {item.salesDataAvailable && item.salesQuantity !== null ? (
                        <div>
                          <p className="text-slate-900">{item.salesQuantity} units</p>
                          <p className="text-[11px] text-slate-500">{item.salesTrend}</p>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">Unavailable</span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                      {item.marginVerified && item.grossMarginPct !== null ? (
                        <span className="text-emerald-700 font-semibold">{item.grossMarginPct}%</span>
                      ) : (
                        <span className="text-[11px] text-slate-400">Unverified</span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                      <span className="text-slate-800">{item.reviewMentions}</span>
                      <span className="text-[11px] text-slate-500">
                        {' '}
                        (+{item.positiveMentions}/-{item.negativeMentions})
                      </span>
                    </td>
                    <td className="py-3 px-3 text-[11px] text-slate-700 max-w-[180px]">
                      {item.buckets.length > 0 ? item.buckets.join(' · ') : 'Catalogue Item'}
                      {item.inCooldown && (
                        <p className="text-amber-700 font-mono mt-0.5">In cooldown</p>
                      )}
                    </td>
                    <td className="py-3 px-3 text-slate-700 max-w-[220px]">
                      <p className="line-clamp-2">{item.recommendedAngle}</p>
                      <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                        Channel: {item.bestChannel}
                      </p>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap space-y-1">
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={item.isAvailable}
                          onChange={(e) =>
                            onToggleAvailability(item, { isAvailable: e.target.checked })
                          }
                          className="rounded border-slate-300 text-blue-700"
                        />
                        <span>Available</span>
                      </label>
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={item.isSeasonal}
                          onChange={(e) =>
                            onToggleAvailability(item, { isSeasonal: e.target.checked })
                          }
                          className="rounded border-slate-300 text-blue-700"
                        />
                        <span>Seasonal</span>
                      </label>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={!item.isAvailable}
                        onClick={() => onSelectDishForCampaign(item.menuItemId)}
                        className="px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-40 rounded-md cursor-pointer"
                      >
                        {item.isAvailable ? 'Promote Dish' : 'Unavailable'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTableContainer>
        )}
      </div>

      {/* Combo Opportunities */}
      {studio.menuIntelligence.comboOpportunities.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5 text-blue-700" />
            <span>AI Recommended Combo Opportunities</span>
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            {studio.menuIntelligence.comboOpportunities.map((combo, idx) => (
              <div key={idx} className="border border-slate-200 rounded-md p-3.5 space-y-1">
                <p className="font-semibold text-slate-900">{combo.items.join(' + ')}</p>
                <p className="text-slate-600">{combo.rationale}</p>
                <p className="text-[11px] font-mono text-slate-500">Target: {combo.targetSegment}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
