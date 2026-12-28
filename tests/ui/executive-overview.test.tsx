import { afterEach, describe, expect, test, vi } from 'vitest';
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ExecutiveOverview, type ExecutiveOverviewProps } from '../../src/components/executive/ExecutiveOverview';
import type { PosSalesSummary } from '../../src/lib/executiveDashboard';
import { addDays } from '../../src/lib/executiveDashboard';

afterEach(cleanup);

const NOW = Date.parse('2026-12-17T04:21:00Z'); // 17 Dec 2026, 09:51 IST
const FRESH = '2026-12-17T03:00:00Z';

function row(date: string, net: number, orders: number, extra: Partial<PosSalesSummary> = {}): PosSalesSummary {
  return { id: 1, restaurantId: 1, periodDate: date, periodType: 'daily', grossSales: net, netSales: net, orderCount: orders, avgOrderValue: net / orders, dedupeKey: `k-${date}`, sourceProvider: 'pos', syncedAt: FRESH, ...extra };
}
function days(from: string, to: string, net: number, orders: number, extra: Partial<PosSalesSummary> = {}) {
  const out: PosSalesSummary[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(row(d, net, orders, extra));
  return out;
}

function props(over: Partial<ExecutiveOverviewProps> = {}): ExecutiveOverviewProps {
  return {
    salesSummaries: [], now: NOW, period: '7d', status: 'ready', canNavigate: () => true,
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
const verifiedPos = { provider: 'pos', label: 'POS', state: 'verified' as const, lastSyncAt: FRESH };
/** Fully covered 14 completed days (3→16 Dec) plus an in-progress today. */
const fullHistory = () => [...days('2026-12-03', '2026-12-09', 1000, 10), ...days('2026-12-10', '2026-12-16', 1500, 10), row('2026-12-17', 5000, 40)];

describe('ExecutiveOverview — missing data', () => {
  test('never renders missing POS figures as zero and says so', () => {
    render(<ExecutiveOverview {...props()} />);
    const today = screen.getByRole('region', { name: /Today so far/ });
    expect(within(today).getAllByText('Not available').length).toBeGreaterThanOrEqual(3);
    expect(within(today).queryByText(/₹0\b/)).toBeNull();
    expect(within(today).getByText(/Missing sales are not zero sales/)).toBeTruthy();
    expect(screen.getAllByText(/No POS sales data for this period/).length).toBeGreaterThan(0);
  });

  test('shows all four data states with words, not colour alone', () => {
    render(<ExecutiveOverview {...props({ pos: verifiedPos })} />);
    const list = screen.getByRole('list', { name: 'Data source status' });
    expect(within(list).getAllByText('Verified', { selector: 'strong' }).length).toBe(2);
    expect(within(list).getByText('Not connected', { selector: 'strong' })).toBeTruthy();
    expect(within(list).getByText('Stale', { selector: 'strong' })).toBeTruthy();
    cleanup();
    render(<ExecutiveOverview {...props()} />);
    expect(screen.getAllByText('Unavailable', { selector: 'strong' }).length).toBeGreaterThan(0);
  });

  test('health score is withheld, with the reason, when fewer than two business pillars have data', () => {
    render(<ExecutiveOverview {...props({ sources: [] })} />);
    expect(screen.getByText('Not enough data')).toBeTruthy();
    expect(screen.getByText(/No score: at least 2 business pillars/)).toBeTruthy();
  });

  test('a lone excellent rating does not produce a health score', () => {
    render(<ExecutiveOverview {...props({ avgRating: 5, ratedReviewCount: 200 })} />);
    expect(screen.getByText('Not enough data')).toBeTruthy();
  });
});

describe('ExecutiveOverview — with POS data', () => {
  const withRows = (over: Partial<ExecutiveOverviewProps> = {}) => props({ salesSummaries: fullHistory(), pos: verifiedPos, avgRating: 4.6, ratedReviewCount: 120, ...over });

  test("today's revenue, transactions and average value are INR (en-IN) and marked provisional", () => {
    render(<ExecutiveOverview {...withRows()} />);
    const today = screen.getByRole('region', { name: /Today so far/ });
    expect(within(today).getByText('₹5,000')).toBeTruthy();
    expect(within(today).getByText('40')).toBeTruthy();
    expect(within(today).getByText('₹125')).toBeTruthy();
    expect(within(today).getAllByText('Provisional').length).toBeGreaterThanOrEqual(3);
  });

  test('a fully covered 7-day period shows coverage, "Complete" and the comparison', () => {
    render(<ExecutiveOverview {...withRows()} />);
    expect(screen.getByTestId('period-coverage').textContent).toMatch(/7 of 7 days with POS data.*previous period: 7 of 7.*Complete/);
    expect(screen.getAllByText(/\+50% vs previous period/).length).toBeGreaterThan(0);
  });

  test('incomplete coverage withholds the comparison and marks figures provisional', () => {
    const rows = fullHistory().filter((r) => r.periodDate !== '2026-12-12');
    render(<ExecutiveOverview {...withRows({ salesSummaries: rows })} />);
    expect(screen.getByTestId('period-coverage').textContent).toMatch(/6 of 7 days.*Provisional/);
    expect(screen.getByText(/Comparison withheld: POS data covers 6 of 7 days/)).toBeTruthy();
    expect(screen.queryByText(/vs previous period/)).toBeNull();
    expect(screen.getByText(/1 day\(s\) have no POS row and are left blank, not counted as zero/)).toBeTruthy();
  });

  test('the Today period is provisional and never compared with a full day', () => {
    render(<ExecutiveOverview {...withRows({ period: 'today' })} />);
    expect(screen.getByText(/still in progress, so it is not compared/)).toBeTruthy();
    expect(screen.queryByText(/vs previous period/)).toBeNull();
  });

  test('excluded POS records are disclosed', () => {
    render(<ExecutiveOverview {...withRows({ salesSummaries: [...fullHistory(), row('2026-12-30', 9, 9, { dedupeKey: 'future' })] })} />);
    expect(screen.getAllByText(/1 POS record\(s\).*excluded|1 POS record excluded/).length).toBeGreaterThan(0);
  });

  test('a computed health score appears when two business pillars have verified data', () => {
    render(<ExecutiveOverview {...withRows()} />);
    expect(screen.queryByText('Not enough data')).toBeNull();
    expect(screen.getByText(/Partial score from 3 of 4 pillars. Missing: Digital growth/)).toBeTruthy();
  });

  test('stale POS contributes no sales pillar, is labelled Stale and leaves too few pillars for a score', () => {
    render(<ExecutiveOverview {...withRows({ pos: { ...verifiedPos, state: 'stale' } })} />);
    expect(screen.getAllByText('Stale', { selector: 'strong' }).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/POS data is stale/).length).toBeGreaterThan(0);
    expect(screen.getByText('Not enough data')).toBeTruthy(); // reputation alone is not enough once sales is stale
  });
});

describe('ExecutiveOverview — hourly transactions are not footfall', () => {
  const hourlyRows = () => days('2026-12-10', '2026-12-16', 1000, 10, { hourlyOrders: { '9': 4, '17': 6 } });
  test('is titled Hourly Transactions, declares footfall not connected and never shows unique customers', () => {
    render(<ExecutiveOverview {...props({ salesSummaries: hourlyRows(), pos: verifiedPos })} />);
    expect(screen.getByRole('heading', { name: 'Hourly transactions' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /footfall/i })).toBeNull();
    expect(screen.getByText(/Actual footfall \(door counter \/ camera\)/)).toBeTruthy();
    expect(screen.getByText(/unique customers cannot be derived/i)).toBeTruthy();
    expect(screen.queryByText(/Unique customers:/)).toBeNull();
  });
  test('partial hourly data is flagged as provisional', () => {
    const rows = [...hourlyRows().slice(0, 2)];
    render(<ExecutiveOverview {...props({ salesSummaries: rows, pos: verifiedPos })} />);
    expect(screen.getByText(/Partial: valid hourly figures cover 2 of 7 day/)).toBeTruthy();
  });
});

describe('ExecutiveOverview — loading and failed refresh', () => {
  test('loading withholds every figure and shows Refreshing, never old numbers', () => {
    render(<ExecutiveOverview {...props({ salesSummaries: fullHistory(), pos: verifiedPos, status: 'loading' })} />);
    expect(screen.queryByText('₹5,000')).toBeNull();
    expect(screen.queryByText(/vs previous period/)).toBeNull();
    expect(screen.getAllByText(/Refreshing/).length).toBeGreaterThan(0);
    expect(screen.queryByRole('region', { name: /Priority alerts/ })?.textContent).not.toMatch(/POS sales are not available/);
  });
  test('a failed refresh keeps last figures but downgrades Verified to Stale and says so', () => {
    render(<ExecutiveOverview {...props({ salesSummaries: fullHistory(), pos: verifiedPos, status: 'error' })} />);
    expect(screen.getByText(/Refresh failed — figures below are the last loaded values and are shown as Stale/)).toBeTruthy();
    const list = screen.getByRole('list', { name: 'Data source status' });
    expect(within(list).queryByText('Verified', { selector: 'strong' })).toBeNull();
    expect(within(list).getAllByText('Stale', { selector: 'strong' }).length).toBeGreaterThanOrEqual(2);
  });
});

describe('ExecutiveOverview — navigation, RBAC, labelling, accessibility', () => {
  test('buttons route to retained registry destinations', () => {
    const go = vi.fn();
    render(<ExecutiveOverview {...props({ onNavigateTarget: go })} />);
    fireEvent.click(screen.getByRole('button', { name: /View Sales Intelligence/ }));
    expect(go).toHaveBeenLastCalledWith('sales_intelligence', 'sales_analytics');
    fireEvent.click(screen.getByRole('button', { name: /Daily briefing/ }));
    expect(go).toHaveBeenLastCalledWith('ai_advisor', 'advisor_brief');
    fireEvent.click(screen.getByRole('button', { name: /Meta connections/ }));
    expect(go).toHaveBeenLastCalledWith('settings', 'meta_connections');
  });

  test('links the role cannot open are not rendered at all', () => {
    const owner = (t: { section: string }) => t.section !== 'ai_advisor' && t.section !== 'sales_intelligence';
    render(<ExecutiveOverview {...props({ canNavigate: owner, pendingReplyDrafts: 1 })} />);
    expect(screen.queryByRole('button', { name: /View Sales Intelligence/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Daily briefing/ })).toBeNull();
    expect(screen.getByRole('button', { name: /GBP/ })).toBeTruthy();
    cleanup();
    render(<ExecutiveOverview {...props({ canNavigate: () => false })} />);
    expect(screen.queryAllByRole('button').filter((b) => b.closest('details') === null)).toHaveLength(0);
    expect(screen.getAllByText(/POS sales are not available/).length).toBeGreaterThan(0); // information stays visible
  });

  test('alerts are expandable and link to the owning module', () => {
    const go = vi.fn();
    render(<ExecutiveOverview {...props({ onNavigateTarget: go })} />);
    const alerts = screen.getByRole('region', { name: /Priority alerts/ });
    expect(within(alerts).getByText(/POS sales are not available/)).toBeTruthy();
    fireEvent.click(within(alerts).getAllByRole('button', { name: /Fix this/ })[0]);
    expect(go).toHaveBeenCalledWith('automations', 'active_workflows');
  });

  test('AI insights and rule-based items are labelled as such', () => {
    render(<ExecutiveOverview {...props({ aiRecommendations: ['Promote the evening bun combo between 5 and 7 PM.'] })} />);
    expect(screen.getByText('AI-generated')).toBeTruthy();
    expect(screen.getAllByText(/Promote the evening bun combo/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Rule-based checks on the data above, not AI/)).toBeTruthy();
    expect(screen.getByText(/Rule-based \(not AI\)/)).toBeTruthy();
    cleanup();
    render(<ExecutiveOverview {...props()} />);
    expect(screen.getByText(/No AI insights generated yet/)).toBeTruthy();
    expect(screen.queryByText('AI-generated')).toBeNull();
  });

  test('there is exactly one period control: the overview renders none of its own', () => {
    render(<ExecutiveOverview {...props()} />);
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  test('a fallback-period note is announced when the toolbar range has no POS equivalent', () => {
    render(<ExecutiveOverview {...props({ periodNote: 'POS comparison supports Today, 7, 30 or 90 days; showing the last 7 completed days.' })} />);
    expect(screen.getByText(/showing the last 7 completed days/)).toBeTruthy();
  });

  test('the data table sits inside the responsive scroll container with an accessible name', () => {
    render(<ExecutiveOverview {...props({ salesSummaries: fullHistory(), pos: verifiedPos })} />);
    const table = screen.getByRole('table', { hidden: true });
    expect(table.closest('[class*="min-w-0"]')).not.toBeNull();
    expect(table.querySelector('caption')).not.toBeNull();
    expect(table.querySelectorAll('th[scope="col"]').length).toBe(3);
  });

  test('every control has an accessible name; no fixed or floating elements; regions are labelled', () => {
    const { container } = render(<ExecutiveOverview {...props({ aiRecommendations: ['x'] })} />);
    for (const b of screen.getAllByRole('button')) expect((b.textContent || b.getAttribute('aria-label') || '').trim().length).toBeGreaterThan(0);
    expect(container.querySelector('.fixed, .sticky')).toBeNull();
    expect(screen.getAllByRole('region').every((r) => r.getAttribute('aria-labelledby'))).toBe(true);
  });

  test('dark-mode safe: no light-only surfaces without a dark: variant', () => {
    const { container } = render(<ExecutiveOverview {...props()} />);
    const offenders = [...container.querySelectorAll<HTMLElement>('[class]')].filter((el) => /\bbg-white\b/.test(el.className) && !/dark:bg-/.test(el.className));
    expect(offenders).toHaveLength(0);
  });
});

test('today peak uses the current IST day even with no completed week or health score', () => {
  render(<ExecutiveOverview {...props({ period: '7d', pos: verifiedPos,
    salesSummaries: [row('2026-12-17', 80, 2, { hourlyOrders: { '5': 2 } })] })} />);
  const today = screen.getByRole('region', { name: /Today so far/ });
  expect(within(today).getByText('5 AM')).toBeTruthy();
  const health = screen.getByRole('region', { name: 'Business health' });
  expect(health.querySelector('svg circle')).toBeNull();
});

 test('Today view shows the four primary KPIs once and keeps the sales chart', () => {
  render(<ExecutiveOverview {...props({ period: 'today', pos: verifiedPos, salesSummaries: [row('2026-12-17', 80, 2, { hourlyOrders: { '5': 2 } })] })} />);
  const today = screen.getByRole('region', { name: /Today so far/ });
  const trend = screen.getByRole('region', { name: /Sales trend/ });
  expect(within(today).getByText('₹80')).toBeTruthy();
  expect(within(today).getByText('5 AM')).toBeTruthy();
  expect(within(trend).queryByText('Revenue')).toBeNull();
  expect(within(trend).queryByText('Avg transaction value')).toBeNull();
  expect(screen.getByTestId('period-coverage')).toBeTruthy();
});
