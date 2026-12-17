import { afterEach, describe, expect, test, vi } from 'vitest';
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ExecutiveOverview, type ExecutiveOverviewProps } from '../../src/components/executive/ExecutiveOverview';
import type { PosSalesSummary } from '../../src/lib/api';

afterEach(cleanup);

const NOW = Date.parse('2026-12-17T04:21:00Z'); // 17 Dec 2026, 09:51 IST

function row(date: string, net: number, orders: number, extra: Partial<PosSalesSummary> = {}): PosSalesSummary {
  return { id: 1, restaurantId: 1, periodDate: date, periodType: 'daily', grossSales: net, netSales: net, orderCount: orders, avgOrderValue: net / orders, dedupeKey: `k-${date}`, sourceProvider: 'pos', syncedAt: '2026-12-17T03:00:00Z', ...extra };
}

function props(over: Partial<ExecutiveOverviewProps> = {}): ExecutiveOverviewProps {
  return {
    salesSummaries: [], now: NOW,
    pos: { provider: 'pos', label: 'POS', state: 'unavailable', lastSyncAt: null },
    sources: [
      { provider: 'google_business_profile', label: 'Google profile', state: 'verified', lastSyncAt: '2026-12-17T02:00:00Z' },
      { provider: 'meta_instagram', label: 'Instagram', state: 'not_connected', lastSyncAt: null },
      { provider: 'meta_facebook', label: 'Facebook', state: 'stale', lastSyncAt: '2026-12-01T02:00:00Z' },
    ],
    growthScore: null, avgRating: null, ratedReviewCount: null, reviewsInRange: 0, sentiment: [],
    pendingReplyDrafts: 0, unreadWhatsapp: 0, publishedCampaigns: 0, scheduledPosts: 0, whatsappConversations: 0,
    gbpHeadline: null, aiRecommendations: [], serviceIssues: [], telemetry: null, onNavigateTarget: () => {}, ...over,
  };
}

describe('ExecutiveOverview — missing data', () => {
  test('never renders missing POS figures as zero and says so', () => {
    render(<ExecutiveOverview {...props()} />);
    const today = screen.getByRole('region', { name: /Today \(POS\)/ });
    expect(within(today).getAllByText('Not available').length).toBeGreaterThanOrEqual(3);
    expect(within(today).queryByText(/₹0\b/)).toBeNull();
    expect(within(today).getByText(/Missing sales are not zero sales/)).toBeTruthy();
    expect(screen.getAllByText(/No POS sales data for this period/).length).toBeGreaterThan(0);
  });

  test('shows all four data states with words, not colour alone', () => {
    render(<ExecutiveOverview {...props({ pos: { provider: 'pos', label: 'POS', state: 'verified', lastSyncAt: '2026-12-17T03:00:00Z' } })} />);
    const list = screen.getByRole('list', { name: 'Data source status' });
    expect(within(list).getAllByText('Verified', { selector: 'strong' }).length).toBe(2);
    expect(within(list).getByText('Not connected', { selector: 'strong' })).toBeTruthy();
    expect(within(list).getByText('Stale', { selector: 'strong' })).toBeTruthy();
    render(<ExecutiveOverview {...props()} />);
    expect(screen.getAllByText('Unavailable', { selector: 'strong' }).length).toBeGreaterThan(0);
  });

  test('health score is withheld, with the reason, when no pillar has data', () => {
    render(<ExecutiveOverview {...props({ sources: [] })} />);
    expect(screen.getByText('Not enough data')).toBeTruthy();
    expect(screen.getByText(/No pillar has verified data yet/)).toBeTruthy();
  });
});

describe('ExecutiveOverview — with POS data', () => {
  const rows = [row('2026-12-17', 5000, 40), row('2026-12-16', 4000, 20), row('2026-12-10', 2000, 20)];
  const withRows = () => props({
    salesSummaries: rows,
    pos: { provider: 'pos', label: 'POS', state: 'verified', lastSyncAt: '2026-12-17T03:00:00Z' },
    avgRating: 4.6, ratedReviewCount: 120,
  });

  test("shows today's revenue, transactions and average value in INR (en-IN)", () => {
    render(<ExecutiveOverview {...withRows()} />);
    const today = screen.getByRole('region', { name: /Today \(POS\)/ });
    expect(within(today).getByText('₹5,000')).toBeTruthy();
    expect(within(today).getByText('40')).toBeTruthy();
    expect(within(today).getByText('₹125')).toBeTruthy();
  });

  test('period filter is a labelled radiogroup and re-computes the comparison', () => {
    render(<ExecutiveOverview {...withRows()} />);
    const group = screen.getByRole('radiogroup', { name: 'Sales period' });
    expect(within(group).getByRole('radio', { name: '7 days' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(group).getByRole('radio', { name: 'Today' }));
    expect(within(group).getByRole('radio', { name: 'Today' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText(/\+25% vs previous period/)).toBeTruthy(); // 5000 vs 4000
  });

  test('gaps in the series are disclosed, not zero-filled', () => {
    render(<ExecutiveOverview {...withRows()} />);
    expect(screen.getByText(/have no POS row and are left blank, not counted as zero/)).toBeTruthy();
  });

  test('a computed health score appears when data exists', () => {
    render(<ExecutiveOverview {...withRows()} />);
    expect(screen.queryByText('Not enough data')).toBeNull();
    expect(screen.getByText(/Missing: Digital growth/)).toBeTruthy();
  });
});

describe('ExecutiveOverview — navigation, alerts, accessibility', () => {
  test('buttons route to existing intelligence modules', () => {
    const go = vi.fn();
    render(<ExecutiveOverview {...props({ onNavigateTarget: go })} />);
    fireEvent.click(screen.getByRole('button', { name: /View Sales Intelligence/ }));
    expect(go).toHaveBeenLastCalledWith('sales_intelligence', 'sales_analytics');
    fireEvent.click(screen.getByRole('button', { name: /Daily briefing/ }));
    expect(go).toHaveBeenLastCalledWith('ai_advisor', 'advisor_brief');
  });

  test('alerts are expandable and link to the owning module', () => {
    const go = vi.fn();
    render(<ExecutiveOverview {...props({ onNavigateTarget: go, pendingReplyDrafts: 2 })} />);
    const alerts = screen.getByRole('region', { name: /Priority alerts/ });
    expect(within(alerts).getByText(/POS sales are not available/)).toBeTruthy();
    fireEvent.click(within(alerts).getAllByRole('button', { name: /Fix this/ })[0]);
    expect(go).toHaveBeenCalledWith('automations', 'active_workflows');
  });

  test('AI insights come only from the supplied recommendations', () => {
    render(<ExecutiveOverview {...props({ aiRecommendations: ['Promote the evening bun combo between 5 and 7 PM.'] })} />);
    expect(screen.getAllByText(/Promote the evening bun combo/).length).toBeGreaterThan(0);
    cleanup();
    render(<ExecutiveOverview {...props()} />);
    expect(screen.getByText(/No AI insights generated yet/)).toBeTruthy();
  });

  test('every control has an accessible name and touch-sized targets; no fixed/floating elements', () => {
    const { container } = render(<ExecutiveOverview {...props({ aiRecommendations: ['x'] })} />);
    for (const b of screen.getAllByRole('button')) expect((b.textContent || b.getAttribute('aria-label') || '').trim().length).toBeGreaterThan(0);
    for (const r of screen.getAllByRole('radio')) expect((r as HTMLElement).className).toContain('min-h-[44px]');
    expect(container.querySelector('.fixed, .sticky')).toBeNull();
    const regions = screen.getAllByRole('region');
    expect(regions.every((r) => r.getAttribute('aria-labelledby'))).toBe(true);
  });

  test('dark-mode safe: no hard-coded light-only surfaces without a dark: variant', () => {
    const { container } = render(<ExecutiveOverview {...props()} />);
    const offenders = [...container.querySelectorAll<HTMLElement>('[class]')].filter((el) => /\bbg-white\b/.test(el.className) && !/dark:bg-/.test(el.className));
    expect(offenders).toHaveLength(0);
  });
});
