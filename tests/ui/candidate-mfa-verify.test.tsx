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

afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it.each([true,false])('never offers password or MFA when Google enabled=%s',async enabled=>{
 const client=makeClient({auth:{getSession:async()=>({data:{session:null}})}});
 render(<CandidateAuth client={client} googlePreview={enabled}/>);
 await screen.findByText(enabled?'Continue with Google':'Google sign-in is unavailable.');
 expect(screen.queryByLabelText('Password')).toBeNull();
 expect(screen.queryByText(/authenticator/i)).toBeNull();
 expect(client.auth.signInWithPassword).not.toHaveBeenCalled();
});
it.each([403,503])('keeps owner data closed for HTTP %s',async status=>{
 const client=makeClient();
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:false},{status})));
 render(<CandidateAuth client={client} googlePreview/>);
 await screen.findByText('Recheck owner session');
 expect(screen.queryByText('Owner · Google verified')).toBeNull();
 expect(client.auth.mfa.listFactors).not.toHaveBeenCalled();
});
it('opens the scoped owner workspace from a verified single-factor session without an authenticator challenge',async()=>{
 const client=makeClient();
 const session={ok:true,role:'OWNER',organizationId:'paanagam',outletId:'branch_valayapatty',aal:'aal1',singleFactorVerified:true,retained:false};
 vi.stubGlobal('fetch',vi.fn(async(url)=>String(url).endsWith('/session')?Response.json(session):new Response('',{status:503})));
 const view=render(<CandidateAuth client={client} googlePreview={false}/>);
 try{
  expect(await screen.findByText('Owner · Google verified')).toBeTruthy();
  expect(screen.queryByRole('button',{name:/Verify existing authenticator/i})).toBeNull();
  expect(client.auth.mfa.listFactors).not.toHaveBeenCalled();
  expect(client.auth.mfa.challengeAndVerify).not.toHaveBeenCalled();
 }finally{view.unmount();vi.unstubAllGlobals();}
});
