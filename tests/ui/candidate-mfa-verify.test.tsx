import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
vi.mock('../../supabase-runtime/browser.mjs', () => ({ createCandidateBrowserClient: vi.fn() }));
import { CandidateAuth } from '../../src/supabase-candidate';

function makeClient(overrides: Record<string, unknown> = {}) {
  return {
    auth: {
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      getSession: vi.fn(async () => ({ data: { session: { access_token: 'tok-1' } }, error: null })),
      refreshSession: vi.fn(async () => ({ data: { session: { access_token: 'tok-aal2' } }, error: null })),
      signInWithPassword: vi.fn(),
      signOut: vi.fn(async () => ({ error: null })),
      mfa: {
        listFactors: vi.fn(async () => ({
          data: { totp: [], all: [{ id: 'totp-all-1', factor_type: 'totp', status: 'verified' }] },
          error: null,
        })),
        challengeAndVerify: vi.fn(async () => ({ data: { access_token: 'tok-aal2' }, error: null })),
        getAuthenticatorAssuranceLevel: vi.fn(async () => ({ data: { currentLevel: 'aal2' }, error: null })),
      },
      ...(overrides.auth as Record<string, unknown> || {}),
    },
  } as unknown as Parameters<typeof CandidateAuth>[0]['client'];
}

describe('CandidateAuth MFA verification integration', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ ok: false }), { status: 200 })) as typeof fetch;
  });

  it('discovers verified TOTP factor from data.all when data.totp is empty and completes AAL2', async () => {
    const client = makeClient();
    render(<CandidateAuth client={client} googlePreview={false} />);

    const btn = await screen.findByRole('button', { name: /Verify existing authenticator/i });
    fireEvent.click(btn);

    const input = await screen.findByLabelText(/Six-digit authenticator code/i);
    fireEvent.change(input, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify MFA/i }));

    await waitFor(() => {
      expect(client.auth.mfa.challengeAndVerify).toHaveBeenCalledWith({ factorId: 'totp-all-1', code: '123456' });
      expect(client.auth.refreshSession).toHaveBeenCalled();
    });
  });

  it('shows sanitized error when session is expired or verified factor is missing', async () => {
    const expiredClient = makeClient({
      auth: {
        onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
        getSession: vi.fn(async () => ({ data: { session: { access_token: 'tok-1' } }, error: null })),
        mfa: { listFactors: vi.fn(async () => ({ data: { totp: [], all: [] }, error: null })) },
      },
    });
    render(<CandidateAuth client={expiredClient} googlePreview={false} />);
    const btn = await screen.findByRole('button', { name: /Verify existing authenticator/i });
    fireEvent.click(btn);
    expect((await screen.findByRole('status')).textContent).toContain('No verified TOTP authenticator found for this account.');
  });

  it('shows error when refreshSession fails', async () => {
    const client = makeClient({
      auth: {
        onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
        getSession: vi.fn(async () => ({ data: { session: { access_token: 'tok-1' } }, error: null })),
        refreshSession: vi.fn(async () => ({ data: { session: null }, error: new Error('refresh failed') })),
        mfa: {
          listFactors: vi.fn(async () => ({ data: { totp: [{ id: 't1', status: 'verified' }], all: [] }, error: null })),
          challengeAndVerify: vi.fn(async () => ({ data: {}, error: null })),
        },
      },
    });
    render(<CandidateAuth client={client} googlePreview={false} />);
    fireEvent.click(await screen.findByRole('button', { name: /Verify existing authenticator/i }));
    const input = await screen.findByLabelText(/Six-digit authenticator code/i);
    fireEvent.change(input, { target: { value: '654321' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify MFA/i }));
    expect((await screen.findByRole('status')).textContent).toContain('Session refresh failed.');
  });

  it('shows error when OTP code is invalid', async () => {
    const client = makeClient({
      auth: {
        onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
        getSession: vi.fn(async () => ({ data: { session: { access_token: 'tok-1' } }, error: null })),
        mfa: {
          listFactors: vi.fn(async () => ({ data: { totp: [{ id: 't1', status: 'verified' }], all: [] }, error: null })),
          challengeAndVerify: vi.fn(async () => ({ data: null, error: new Error('Invalid TOTP code') })),
        },
      },
    });
    render(<CandidateAuth client={client} googlePreview={false} />);
    fireEvent.click(await screen.findByRole('button', { name: /Verify existing authenticator/i }));
    const input = await screen.findByLabelText(/Six-digit authenticator code/i);
    fireEvent.change(input, { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify MFA/i }));
    expect((await screen.findByRole('status')).textContent).toContain('Authentication or verification failed.');
  });

  it('shows error when session is expired before MFA verification', async () => {
    const client = makeClient({
      auth: {
        onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
        getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
      },
    });
    render(<CandidateAuth client={client} googlePreview={false} />);
    expect((await screen.findByRole('button', { name: /^Sign in$/i }))).toBeTruthy();
  });

  it('blocks dashboard access when refreshed session remains at AAL1', async () => {
    const client = makeClient({
      auth: {
        onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
        getSession: vi.fn(async () => ({ data: { session: { access_token: 'tok-1' } }, error: null })),
        refreshSession: vi.fn(async () => ({ data: { session: { access_token: 'tok-2' } }, error: null })),
        mfa: {
          listFactors: vi.fn(async () => ({ data: { totp: [{ id: 't1', status: 'verified' }], all: [] }, error: null })),
          challengeAndVerify: vi.fn(async () => ({ data: {}, error: null })),
          getAuthenticatorAssuranceLevel: vi.fn(async () => ({ data: { currentLevel: 'aal1' }, error: null })),
        },
      },
    });
    render(<CandidateAuth client={client} googlePreview={false} />);
    fireEvent.click(await screen.findByRole('button', { name: /Verify existing authenticator/i }));
    const input = await screen.findByLabelText(/Six-digit authenticator code/i);
    fireEvent.change(input, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify MFA/i }));
    expect((await screen.findByRole('status')).textContent).toContain('AAL2 verification incomplete.');
  });
});

it('opens the scoped owner workspace from a verified single-factor session without an authenticator challenge',async()=>{
 const client=makeClient();
 const session={ok:true,role:'OWNER',organizationId:'paanagam',outletId:'branch_valayapatty',aal:'aal1',singleFactorVerified:true,retained:false};
 vi.stubGlobal('fetch',vi.fn(async(url)=>String(url).endsWith('/session')?Response.json(session):new Response('',{status:503})));
 const view=render(<CandidateAuth client={client} googlePreview={false}/>);
 try{
  expect(await screen.findByText('Owner · Sign-in verified')).toBeTruthy();
  expect(screen.queryByRole('button',{name:/Verify existing authenticator/i})).toBeNull();
  expect(client.auth.mfa.listFactors).not.toHaveBeenCalled();
  expect(client.auth.mfa.challengeAndVerify).not.toHaveBeenCalled();
 }finally{view.unmount();vi.unstubAllGlobals();}
});
