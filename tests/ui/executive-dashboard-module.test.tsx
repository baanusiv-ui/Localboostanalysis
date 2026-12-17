import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { addDays, istDateKey } from '../../src/lib/executiveDashboard';

const api = vi.hoisted(() => ({ apiRequest: vi.fn() }));
vi.mock('../../src/lib/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../src/lib/api')>()), apiRequest: api.apiRequest }));
vi.mock('../../src/lib/firebase', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../src/lib/firebase')>()), getGoogleDriveAccessToken: () => null }));

import { MasterDashboardModule } from '../../src/components/modules/MasterDashboardModule';

afterEach(() => { cleanup(); api.apiRequest.mockReset(); });

function posRows(todayNet: number, todayOrders: number) {
  const today = istDateKey();
  const syncedAt = new Date().toISOString();
  const mk = (date: string, net: number, orders: number) => ({ id: 1, restaurantId: 1, periodDate: date, periodType: 'daily', grossSales: net, netSales: net, orderCount: orders, avgOrderValue: net / orders, dedupeKey: `k-${date}`, sourceProvider: 'pos', syncedAt });
  const rows = [mk(today, todayNet, todayOrders)];
  for (let i = 1; i <= 14; i++) rows.push(mk(addDays(today, -i), 1000, 10));
  return rows;
}

function payload(todayNet: number, todayOrders: number) {
  return {
    generatedAt: new Date().toISOString(), range: { rangeKey: '30d', label: 'Last 30 days', days: 30 }, openingCountdownDays: null,
    placeCard: { restaurantId: 1, name: 'Test', logoUrl: '', address: '', city: '', category: '', phone: '', openingHours: '', googleMapsUrl: '', facebookUrl: '', instagramUrl: '', whatsappConnected: false, googleConnected: false, googleRating: null, googleReviewCount: null, latestReview: null, completenessScore: 0, visibilityMetrics: { profileViews: null, directionRequests: null, callClicks: null, statusLabel: '' } }, aiRecommendations: [],
    kpis: { googleRating: null, totalReviews: 0, reviewsInRange: 0, pendingReplyDrafts: 0, publishedCampaigns: 0, scheduledPosts: 0, whatsappConversations: 0, unreadWhatsapp: 0, menuItemsCount: 0, connectedServicesCount: 0, totalServicesCount: 0, verifiedBackupsCount: 0, lastBackupAt: null },
    sentimentBreakdown: [], channelComparison: [], dailyTrendSeries: [], services: [],
    posSalesSummaries: posRows(todayNet, todayOrders),
    freshness: { dashboardComputedAt: new Date().toISOString(), posLastSyncAt: null, gbpLastSyncAt: null, metaLastSyncAt: null, whatsappLastSyncAt: null },
  };
}

function deferred<T>() {
  let resolve!: (v: T) => void; let reject!: (e: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const ui = (restaurantId: number, role?: string) => (
  <MasterDashboardModule restaurantId={restaurantId} subTab="overview" role={role} onNavigateTarget={() => {}} />
);

describe('Executive Dashboard module — outlet isolation, freshness, RBAC', () => {
  test('switching outlet never exposes the previous outlet\u2019s figures', async () => {
    const outletTwo = deferred<ReturnType<typeof payload>>();
    api.apiRequest.mockImplementation((url: string) => (url.includes('/restaurants/2/') ? outletTwo.promise : Promise.resolve(payload(5000, 40))));
    const { rerender } = render(ui(1, 'owner'));
    await waitFor(() => expect(screen.getAllByText('₹5,000').length).toBeGreaterThan(0));

    rerender(ui(2, 'owner')); // same instance, no remount key: the worst case
    expect(screen.queryByText('₹5,000')).toBeNull();
    expect(screen.queryByText('40')).toBeNull();
    expect(screen.getByText(/Loading executive dashboard/)).toBeTruthy();

    await act(async () => { outletTwo.resolve(payload(7777, 31)); });
    await waitFor(() => expect(screen.getAllByText('₹7,777').length).toBeGreaterThan(0));
    expect(screen.queryByText('₹5,000')).toBeNull();
  });

  test('a failed first load for a new outlet shows an error, not the previous outlet\u2019s data', async () => {
    api.apiRequest.mockImplementation((url: string) => (url.includes('/restaurants/2/') ? Promise.reject(new Error('Network down')) : Promise.resolve(payload(5000, 40))));
    const { rerender } = render(ui(1, 'owner'));
    await waitFor(() => expect(screen.getAllByText('₹5,000').length).toBeGreaterThan(0));
    rerender(ui(2, 'owner'));
    await waitFor(() => expect(screen.getByText(/Dashboard unavailable/)).toBeTruthy());
    expect(screen.queryByText('₹5,000')).toBeNull();
  });

  test('while a new range loads, figures are withheld; after a failed refresh they are shown as Stale, never Verified', async () => {
    const next = deferred<ReturnType<typeof payload>>();
    let calls = 0;
    api.apiRequest.mockImplementation(() => (++calls === 1 ? Promise.resolve(payload(5000, 40)) : next.promise));
    render(ui(1, 'owner'));
    await waitFor(() => expect(screen.getAllByText('₹5,000').length).toBeGreaterThan(0));
    expect(screen.getAllByText('Verified', { selector: 'strong' }).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('radio', { name: '7 Days' }));
    await waitFor(() => expect(screen.queryByText('₹5,000')).toBeNull()); // loading: withheld
    expect(screen.queryByTestId('executive-overview')?.textContent).toMatch(/Refreshing/);

    await act(async () => { next.reject(new Error('Gateway timeout')); });
    await waitFor(() => expect(screen.getByText(/Refresh failed — figures below are the last loaded values/)).toBeTruthy());
    expect(screen.queryAllByText('Verified', { selector: 'strong' })).toHaveLength(0);
    expect(screen.getAllByText('Stale', { selector: 'strong' }).length).toBeGreaterThan(0);
  });

  test('the toolbar range is the only period control and drives the POS period', async () => {
    api.apiRequest.mockResolvedValue(payload(5000, 40));
    render(ui(1, 'owner'));
    await waitFor(() => expect(screen.getAllByText('₹5,000').length).toBeGreaterThan(0));
    expect(screen.getAllByRole('radiogroup')).toHaveLength(1);
    expect(screen.getByTestId('period-coverage').textContent).toMatch(/of 30 days|of 7 days|of 90 days/);
  });

  test('drill-down links follow the signed-in role', async () => {
    api.apiRequest.mockResolvedValue(payload(5000, 40));
    const { unmount } = render(ui(1, 'owner'));
    await waitFor(() => expect(screen.getByRole('button', { name: /View Sales Intelligence/ })).toBeTruthy());
    unmount();
    render(ui(1, undefined));
    await waitFor(() => expect(screen.getAllByText('₹5,000').length).toBeGreaterThan(0));
    expect(screen.queryByRole('button', { name: /View Sales Intelligence/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Daily briefing/ })).toBeNull();
  });
});
