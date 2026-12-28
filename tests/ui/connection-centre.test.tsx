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

  it('separates feature enablement from readiness and marks absence of imports without inferring configuration', async () => {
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
      if(url.includes('/api/candidate/search-evidence'))return new Response(JSON.stringify({ok:true,source:'Windsor.ai',syncMode:'manual_import',searchconsole:null,googleanalytics4:null}));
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
    expect(within(screen.getByRole('row',{name:/Windsor.ai Data Bridge/})).getByText('No Stored Evidence')).toBeTruthy();
    expect(within(screen.getByRole('row',{name:/Paanagam POS Exchange/})).getByText('Unverified')).toBeTruthy();
    expect(within(screen.getByRole('row',{name:/Google Search Console/})).getByText('No Stored Evidence')).toBeTruthy();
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

it('uses validated stored search reports with distinct freshness and correct owning route; never trusts Google preview as login proof',async()=>{
 cleanup();
 const nav=vi.fn(),now=new Date(),recent=new Date(now.getTime()-86400000).toISOString(),old=new Date(now.getTime()-20*86400000).toISOString();
 const end=(x:string)=>x.slice(0,10);
 const f=vi.fn(async(url:RequestInfo|URL,init?:RequestInit)=>{
  expect(init?.method??'GET').toBe('GET');
  if(String(url).includes('/readiness'))return new Response(JSON.stringify({ok:true,status:'ok',process:'up',dependencies:{database:'ready',retainedSections:'ready',whatsappInbox:'configured',googleLogin:'ready'}}));
  if(String(url).includes('/search-evidence'))return new Response(JSON.stringify({ok:true,source:'Windsor.ai',syncMode:'manual_import',searchconsole:{startDate:end(old),endDate:end(old),retrievedAt:old,clicks:0,impressions:0,position:null},googleanalytics4:{startDate:end(recent),endDate:end(recent),retrievedAt:recent,sessions:0,pageViews:0}}));
  return new Response('unavailable',{status:503});
 }) as unknown as typeof fetch;
 const v=render(<ConnectionCentre token={async()=>'fixture'} access={ownerAccess} scopeKey="test" onNavigate={nav} fetchImpl={f}/>);
 try{
 await waitFor(()=>expect(within(screen.getByRole('row',{name:/Google Search Console/})).getByText('Stale Evidence')).toBeTruthy());
 const ga=within(screen.getByRole('row',{name:/Google Analytics 4/}));expect(ga.getByText('Stored Evidence')).toBeTruthy();fireEvent.click(ga.getByRole('button',{name:'Open'}));expect(nav).toHaveBeenCalledWith('Conversion Intelligence');
 expect(within(screen.getByRole('row',{name:/Google owner login/})).getByText('Unverified')).toBeTruthy();
 expect(within(screen.getByRole('row',{name:/Geographic Maps rank/})).getByText('Unverified')).toBeTruthy();
 fireEvent.click(within(screen.getByRole('row',{name:/Local backlinks/})).getByRole('button',{name:'Open'}));
 expect(nav).toHaveBeenCalledWith('Local Intelligence');
 fireEvent.click(screen.getByRole('button',{name:'Security'}));expect(screen.getByText(/Current candidate session: verified OWNER AAL2/)).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Preferences'}));expect(screen.getByText(/No POS settings are editable here/)).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Backup & access history'}));expect(screen.getByText('Facilities backup and access history')).toBeTruthy();
 expect(f).toHaveBeenCalledTimes(4);
 }finally{v.unmount();}
});

it('rejects contradictory readiness flags and reports only remaining valid evidence',async()=>{
 cleanup();
 const f=vi.fn(async(url:RequestInfo|URL)=>{
 if(String(url).includes('/readiness'))return new Response(JSON.stringify({ok:true,status:'ok',process:'up',dependencies:{database:'unavailable',retainedSections:'ready',whatsappInbox:'configured',googleLogin:'ready'}}));
 if(String(url).includes('/search-evidence'))return new Response(JSON.stringify({ok:true,source:'Windsor.ai',syncMode:'manual_import',searchconsole:null,googleanalytics4:null}));
 return new Response('unavailable',{status:503});}) as unknown as typeof fetch;
 const v=render(<ConnectionCentre token={async()=>'fixture'} access={ownerAccess} scopeKey="contradictory" onNavigate={()=>{}} fetchImpl={f}/>);
 try{await waitFor(()=>expect(screen.getByRole('alert').textContent).toContain('Readiness probe unavailable'));
 expect(within(screen.getByRole('row',{name:/Supabase PostgreSQL/})).getByText('Unavailable')).toBeTruthy();
 expect(within(screen.getByRole('row',{name:/Google owner login/})).getByText('Unavailable')).toBeTruthy();
 }finally{v.unmount();}
});

it('shows scoped report availability and drops stale SmartConnect results on refresh',async()=>{
 cleanup();
 const {NAV_GROUPS}=await import('../../src/lib/candidateNavigation');
 const kinds=NAV_GROUPS.flatMap(group=>group.entries.flatMap(entry=>Object.keys(entry.snapshots??{})));
 let stale=true;
 const f=async(url:RequestInfo|URL)=>String(url).endsWith('/approved-evidence/status')
  ? Response.json({ok:true,reports:kinds.map(kind=>kind==='footfall'&&stale
    ? {kind,state:'stale',observedAt:'2025-01-01T00:00:00.000Z'}:{kind,state:'missing'})})
  : new Response('',{status:503});
 const v=render(<ConnectionCentre token={async()=>'test'} scopeKey="test" access={ownerAccess} onNavigate={vi.fn()} fetchImpl={f}/>);
 try{
  expect(await screen.findByText(/0 of 19 reporting/)).toBeTruthy();
  const camera=()=>within(screen.getByRole('row',{name:/SmartConnect/}));
  expect(camera().getByText('Stale Evidence')).toBeTruthy();
  stale=false;
  fireEvent.click(screen.getByRole('button',{name:'Re-check status'}));
  await waitFor(()=>expect(camera().getByText('No Stored Evidence')).toBeTruthy());
 }finally{v.unmount();}
});
