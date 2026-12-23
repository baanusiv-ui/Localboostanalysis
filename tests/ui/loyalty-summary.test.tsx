import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LoyaltySummary } from '../../src/components/intelligence/LoyaltySummary';

describe('LoyaltySummary', () => {
  it('renders validated daily loyalty KPIs and returning share', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          summary: {
            businessDay: '2026-12-19',
            members: 140,
            redemptions: 12,
            customers: 40,
            returningCustomers: 10,
          },
        }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;

    render(<LoyaltySummary token={async () => 'tok-1'} fetchImpl={fetchImpl} />);
    await waitFor(() => {
      expect(screen.getByText(/2026-12-19 IST/)).toBeTruthy();
    });
    expect(screen.getByText('140')).toBeTruthy();
    expect(screen.getByText('25.0%')).toBeTruthy();
  });

  it('rejects invalid returningCustomers > customers and shows unavailable', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          summary: {
            businessDay: '2026-12-19',
            members: 10,
            redemptions: 1,
            customers: 5,
            returningCustomers: 8,
          },
        }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;

    render(<LoyaltySummary token={async () => 'tok-1'} fetchImpl={fetchImpl} />);
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toContain('Daily POS loyalty summary unavailable.');
    });
  });

  it('displays stale indicator when businessDay is older than 2 days', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          summary: {
            businessDay: '2026-12-01',
            members: 100,
            redemptions: 4,
            customers: 20,
            returningCustomers: 5,
          },
        }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;

    render(<LoyaltySummary token={async () => 'tok-1'} fetchImpl={fetchImpl} />);
    await waitFor(() => {
      expect(screen.getByText(/Stale ·/i)).toBeTruthy();
    });
  });
});
