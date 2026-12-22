import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConnectionCentre } from '../../src/components/settings/ConnectionCentre';

const ownerAccess = { ok: true as const, role: 'OWNER' as const, aal: 'aal2' as const, retained: true };
const aal1Access = { ok: true as const, role: 'OWNER' as const, aal: 'aal1' as const, retained: true };

describe('ConnectionCentre', () => {
  it('blocks access when owner AAL2 MFA is not verified', () => {
    render(
      <ConnectionCentre
        token={async () => 'tok-1'}
        access={aal1Access}
        scopeKey="scope-1"
        onNavigate={vi.fn()}
      />
    );
    expect(screen.getByRole('status').textContent).toContain('requires verified owner MFA (AAL2)');
  });

  it('renders truthful readiness and stored evidence statuses without fabricating Connected', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/candidate/readiness')) {
        return new Response(
          JSON.stringify({
            ok: true,
            status: 'degraded',
            process: 'up',
            dependencies: {
              database: 'ready',
              retainedSections: 'ready',
              whatsappInbox: 'unavailable',
              googleLogin: 'disabled',
            },
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          ok: true,
          source: 'Windsor.ai',
          syncMode: 'manual_import',
          google: { state: 'imported', records: 12, retrievedAt: '2026-12-20T10:00:00.000Z' },
          facebook: { state: 'no_import', report: null },
          instagram: { state: 'not_configured' },
          whatsapp: { state: 'separate_integration' },
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const onNavigate = vi.fn();
    render(
      <ConnectionCentre
        token={async () => 'tok-1'}
        access={ownerAccess}
        scopeKey="scope-1"
        onNavigate={onNavigate}
        fetchImpl={fetchImpl}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Paanagam POS Exchange')).toBeTruthy();
    });
    expect(screen.queryByText(/^Connected$/i)).toBeNull();
    expect(screen.getByText('12 recorded days stored')).toBeTruthy();
    expect(screen.getByText('SmartConnect & CCTV (Read-Only)')).toBeTruthy();
    expect(screen.getByText('Degraded')).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: 'Open' })[0]);
    expect(onNavigate).toHaveBeenCalledWith('Food Costing & Menu Engineering');
  });

  it('shows error state when both readiness and provider endpoints fail', async () => {
    const fetchImpl = vi.fn(async () => new Response('down', { status: 503 })) as unknown as typeof fetch;
    render(
      <ConnectionCentre
        token={async () => 'tok-1'}
        access={ownerAccess}
        scopeKey="scope-1"
        onNavigate={vi.fn()}
        fetchImpl={fetchImpl}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Could not retrieve connection status.')).toBeTruthy();
    });
  });
});
