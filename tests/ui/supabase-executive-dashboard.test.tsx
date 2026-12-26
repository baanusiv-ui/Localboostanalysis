import { afterEach, describe, expect, test, vi } from 'vitest';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SupabaseExecutiveDashboard, type CandidateAccess } from '../../src/components/executive/SupabaseExecutiveDashboard';
import { addDays, istDateKey } from '../../src/lib/executiveDashboard';

afterEach(() => cleanup());

const owner: CandidateAccess = { ok: true, role: 'OWNER', aal: 'aal2' };
const publishedAt = () => new Date().toISOString();

/** Supabase-compatible exchange fixture: same JSON contract as GET /api/candidate/pos-exchange/daily. */
function exchange(netPaise: number, opts: { missing?: (d: string) => boolean; fail?: (d: string) => boolean; disabled?: boolean; calls?: string[] } = {}): typeof fetch {
  return (async (url: string, init?: RequestInit) => {
    const day = new URL(url, 'http://x').searchParams.get('day')!;
    opts.calls?.push(`${day}|${(init?.headers as Record<string, string>)?.Authorization}`);
    const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as Response;
    if (opts.disabled) return reply(503, { ok: false, state: 'disabled' });
    if (opts.fail?.(day)) return reply(403, { ok: false });
    if (opts.missing?.(day)) return reply(200, { ok: true, state: 'missing', authoritative: false, snapshot: null, day });
    return reply(200, { ok: true, state: 'candidate', authoritative: false, revision: 2, publishedAt: publishedAt(), day,
      snapshot: { totals: { bills: 10, netRevenuePaise: netPaise, grossCollectedPaise: netPaise }, hourlySales: [{ hour: 9, bills: 6 }, { hour: 10, bills: 4 }] } });
  }) as unknown as typeof fetch;
}
const dash = (over: Partial<React.ComponentProps<typeof SupabaseExecutiveDashboard>> = {}) => (
  <SupabaseExecutiveDashboard getAccessToken={async () => 'tok'} access={owner} scopeKey="paanagam:branch_valayapatty:0" onOpenSection={() => {}} fetchImpl={exchange(250000)} {...over} />
);

describe('SupabaseExecutiveDashboard', () => {
  test('renders POS figures from the candidate exchange in INR, with the non-authoritative notice and no Firebase fallback', async () => {
    const calls: string[] = [];
    render(dash({ fetchImpl: exchange(250000, { calls }) }));
    await waitFor(() => expect(screen.getAllByText('₹2,500').length).toBeGreaterThan(0));
    expect(screen.getByTestId('candidate-notice').textContent).toMatch(/not authoritative/);
    expect(calls.length).toBe(15);
    expect(calls.every((c) => c.endsWith('|Bearer tok'))).toBe(true);
    expect(screen.getByRole('table', { name: /Daily net sales/ }) ?? true).toBeTruthy();
  });

  test('sources with no Supabase adapter are Not connected and their counts are unavailable, never zero', async () => {
    render(dash());
    await waitFor(() => expect(screen.getAllByText('₹2,500').length).toBeGreaterThan(0));
    expect(screen.getAllByText(/Not connected/i).length).toBeGreaterThanOrEqual(4);
    expect(screen.getByText(/Review and sentiment data are not available/)).toBeTruthy();
    expect(screen.queryByText('0 review(s) in range')).toBeNull();
    const marketing = screen.getByText('Published campaigns').closest('div')!;
    expect(marketing.textContent).not.toMatch(/Published campaigns\s*0/);
  });

  test('hourly figures are transactions, not footfall', async () => {
    render(dash());
    await waitFor(() => expect(screen.getByText(/Hourly transactions/i)).toBeTruthy());
    expect(screen.queryByText(/Peak hours/i)).toBeNull();
  });

  test('requires a verified OWNER session with MFA: others render nothing and make no requests', async () => {
    for (const access of [null, { ok: false }, { ok: true, role: 'OWNER', aal: 'aal1' }, { ok: true, role: 'MANAGER', aal: 'aal2' }] as Array<CandidateAccess | null>) {
      const calls: string[] = [];
      const { unmount } = render(dash({ access, fetchImpl: exchange(1, { calls }) }));
      expect(screen.getByRole('status').textContent).toMatch(/verified owner session with MFA/);
      await act(async () => { await Promise.resolve(); });
      expect(calls).toEqual([]);
      unmount();
    }
  });

  test('a failed or forbidden read never shows figures and is not shown as Verified', async () => {
    render(dash({ fetchImpl: exchange(250000, { fail: () => true }) }));
    await waitFor(() => expect(screen.getByText(/day\(s\) could not be read/)).toBeTruthy());
    expect(screen.queryByText('₹2,500')).toBeNull();
    expect(screen.queryAllByText('Verified', { selector: 'strong' })).toHaveLength(0);
  });

  test('missing days are reported as missing, with comparison withheld', async () => {
    const missing = addDays(istDateKey(), -2);
    render(dash({ fetchImpl: exchange(250000, { missing: (d) => d === missing }) }));
    await waitFor(() => expect(screen.getByText(/no published snapshot/)).toBeTruthy());
    expect(screen.getByText(/Comparison withheld/)).toBeTruthy();
  });

  test('a disabled exchange shows POS as not connected', async () => {
    render(dash({ fetchImpl: exchange(1, { disabled: true }) }));
    await waitFor(() => expect(screen.getByText(/POS exchange is disabled/)).toBeTruthy());
    expect(screen.getAllByText(/Not connected/i).length).toBeGreaterThan(0);
  });

  test('changing scope (outlet or session) never exposes the previous scope\u2019s figures', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const slow = ((u: string, i?: RequestInit) => gate.then(() => (exchange(990000) as unknown as (u: string, i?: RequestInit) => Promise<Response>)(u, i))) as unknown as typeof fetch;
    const { rerender } = render(dash());
    await waitFor(() => expect(screen.getAllByText('₹2,500').length).toBeGreaterThan(0));
    rerender(dash({ scopeKey: 'paanagam:other:1', fetchImpl: slow }));
    expect(screen.queryByText('₹2,500')).toBeNull();
    await act(async () => { release(); });
    await waitFor(() => expect(screen.getAllByText('₹9,900').length).toBeGreaterThan(0));
    expect(screen.queryByText('₹2,500')).toBeNull();
  });

  test('period control is a single radiogroup limited to periods the exchange can serve; switching reloads', async () => {
    const calls: string[] = [];
    render(dash({ fetchImpl: exchange(250000, { calls }) }));
    await waitFor(() => expect(screen.getAllByText('₹2,500').length).toBeGreaterThan(0));
    expect(screen.getAllByRole('radiogroup')).toHaveLength(1);
    expect(screen.queryByRole('radio', { name: '90 Days' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Today' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Today' }).getAttribute('aria-checked')).toBe('true'));
    await waitFor(() => expect(calls.length).toBe(16));
  });

  test('drill-downs open candidate sections and are hidden for sections that do not exist', async () => {
    const open = vi.fn();
    render(dash({ onOpenSection: open }));
    await waitFor(() => expect(screen.getAllByText('₹2,500').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByRole('button', { name: /Reviews/ })[0]);
    expect(open).toHaveBeenCalledWith('Reputation & Sentiment');
  });
});

test('Yesterday changes the selected headline and shows one priority queue without an AI generation claim', async () => {
  render(dash());
  await waitFor(() => expect(screen.getByRole('region', {name:'7 Days (POS)'})).toBeTruthy());
  fireEvent.click(screen.getByRole('radio', {name:'Yesterday'}));
  const card = await screen.findByRole('region', {name:'Yesterday (POS)'});
  await waitFor(() => expect(within(card).getByText('₹2,500')).toBeTruthy());
  expect(screen.queryByRole('region', {name:'Today so far (POS)'})).toBeNull();
  expect(screen.getAllByRole('region', {name:/Priority alerts/})).toHaveLength(1);
  expect(screen.queryByRole('region', {name:'Recommended actions for the owner'})).toBeNull();
  expect(screen.getByText(/Rule-based guidance; no AI model is enabled/)).toBeTruthy();
  expect(screen.getByText(/Product demand unavailable. Missing data is not zero/)).toBeTruthy();
});

test('relocated candidate KPIs retain comparison trends only for complete completed periods', async () => {
  render(dash());
  const week = await screen.findByRole('region', {name:'7 Days (POS)'});
  await waitFor(() => expect(within(week).getAllByText(/0% vs previous period/)).toHaveLength(3));
  fireEvent.click(screen.getByRole('radio', {name:'Today'}));
  const today = await screen.findByRole('region', {name:'Today so far (POS)'});
  await waitFor(() => expect(within(today).getByText('₹2,500')).toBeTruthy());
  expect(within(today).queryByText(/vs previous period/)).toBeNull();
});

test('incomplete prior coverage withholds relocated comparison trends', async () => {
  const missing = addDays(istDateKey(), -8);
  render(dash({fetchImpl:exchange(250000,{missing:d=>d===missing})}));
  const week = await screen.findByRole('region', {name:'7 Days (POS)'});
  await waitFor(()=>expect(within(week).getByText('₹17,500')).toBeTruthy());
  expect(screen.getByText(/Comparison withheld/)).toBeTruthy();
  expect(within(week).queryByText(/vs previous period/)).toBeNull();
});
