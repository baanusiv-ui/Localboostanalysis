import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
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

  it('separates feature enablement from readiness and marks Windsor Not Configured when no imports exist', async () => {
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
          google: { state: 'no_import', records: 0, retrievedAt: null },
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
    expect(screen.getByText('No Windsor.ai import records found in candidate.')).toBeTruthy();
    expect(within(screen.getByRole('row',{name:/Paanagam POS Exchange/})).getByText('Unverified')).toBeTruthy();
    expect(within(screen.getByRole('row',{name:/Google Search Console/})).getByText('Unverified')).toBeTruthy();
    expect(within(screen.getByRole('row',{name:/Render Candidate Runtime/})).getByText('Degraded')).toBeTruthy();
    expect(screen.getByText('Publishing and moderation')).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: 'Open' })[0]);
    expect(onNavigate).toHaveBeenCalledWith('Food Costing & Menu Engineering');
    fireEvent.change(screen.getByLabelText('Search connections'),{target:{value:'Google Analytics 4'}});
    expect(screen.getByText('Google Analytics 4')).toBeTruthy();
    expect(screen.queryByText('Paanagam POS Exchange')).toBeNull();
    fireEvent.change(screen.getByLabelText('Filter connection status'),{target:{value:'Ready'}});
    expect(screen.getByText('No matching connections')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Clear filters'}));
    expect(screen.getByText('Paanagam POS Exchange')).toBeTruthy();
  });

  it('parses structured HTTP 503 readiness responses and handles partial provider failure', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/candidate/readiness')) {
        return new Response(
          JSON.stringify({
            ok: false,
            status: 'unavailable',
            process: 'up',
            dependencies: {
              database: 'unavailable',
              retainedSections: 'ready',
              whatsappInbox: 'unavailable',
              googleLogin: 'disabled',
            },
          }),
          { status: 503 }
        );
      }
      return new Response('provider down', { status: 502 });
    }) as unknown as typeof fetch;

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
      expect(screen.getByRole('alert').textContent).toContain('Partial telemetry failure');
    });
    expect(screen.getByText('Process: up · Overall: unavailable')).toBeTruthy();
  });

  it('shows error state when both readiness and provider endpoints fail with non-structured responses', async () => {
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

it('configured or legacy ready WhatsApp is unverified, not a confirmed delivery connection',async()=>{
 cleanup();
 for (const whatsappInbox of ['ready','configured']){
  const fetchImpl=vi.fn(async(input:RequestInfo|URL)=>{
   if(String(input).includes('/api/candidate/readiness'))return new Response(JSON.stringify({ok:true,status:'ok',process:'up',dependencies:{database:'ready',retainedSections:'ready',whatsappInbox,googleLogin:'ready'}}));
   return new Response('provider unavailable',{status:503});
  }) as unknown as typeof fetch;
  const v=render(<ConnectionCentre token={async()=>'fixture'} access={ownerAccess} scopeKey={whatsappInbox} onNavigate={vi.fn()} fetchImpl={fetchImpl}/>);
  try{await waitFor(()=>expect(within(screen.getByRole('row',{name:/PBOS WhatsApp/})).getByText('Unverified')).toBeTruthy());
  expect(within(screen.getByRole('row',{name:/PBOS WhatsApp/})).getByText(/configuration is not verified binding or delivery/)).toBeTruthy();
  }finally{v.unmount();}
 }
});
