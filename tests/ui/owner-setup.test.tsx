import React from 'react';
import {it,expect,vi,afterEach} from 'vitest';
import {act,cleanup,render,screen,fireEvent} from '@testing-library/react';
import {CandidateAuth} from '../../src/supabase-candidate';
vi.mock('../../supabase-runtime/browser.mjs',()=>({createCandidateBrowserClient:vi.fn()}));
vi.mock('../../src/components/RetainedSections',()=>({RetainedSections:()=> <div>Protected workspace</div>}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const owner={ok:true,retained:true,role:'OWNER',aal:'aal2',organizationId:'paanagam',outletId:'branch_valayapatty'};
function mount({pending=false,eligible=true,expired=false,decision=async(token:string)=>Response.json(token==='Bearer renewed'?owner:{ok:false})}={}){
 const session={user:{id:'owner'},access_token:'initial',expires_at:Date.now()/1000+(expired?-5:300)};
 const mfa={
  listFactors:async()=>({data:{all:pending?[{id:'pending',factor_type:'totp',status:'unverified'}]:[],totp:[]}}),
  enroll:vi.fn(async()=>({data:{id:'new',totp:{qr_code:'data:image/svg+xml;utf-8,<svg/>'}}})),
  challengeAndVerify:vi.fn(async()=>({error:null})),
  getAuthenticatorAssuranceLevel:vi.fn(async()=>({data:{currentLevel:'aal2'}}))
 };
 const auth={mfa,getSession:async()=>({data:{session}}),signOut:async()=>({error:null}),
  onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),
  refreshSession:async()=>{session.access_token='renewed';return {data:{session}};}
 };
 vi.stubGlobal('fetch',vi.fn(async(path:string,opts:RequestInit)=>path==='/api/candidate/enrollment-eligibility'?Response.json({eligible}):decision(new Headers(opts.headers).get('authorization')!)));
 render(<CandidateAuth client={{auth} as unknown as Parameters<typeof CandidateAuth>[0]['client']} googlePreview={false}/>);
 return mfa;
}
const click=async(text:string)=>fireEvent.click(await screen.findByText(text));
it.each([false,true])('requires refreshed scoped owner access after setup, pending=%s',async pending=>{
 const mfa=mount({pending});
 await click('Verify existing authenticator');
 if(!pending){
  await click('Set up authenticator');
  await screen.findByAltText('Private authenticator setup QR');
 }
 expect(screen.queryByText('Protected workspace')).toBeNull();
 fireEvent.change(await screen.findByLabelText('Six-digit authenticator code'),{target:{value:'123456'}});
 await click('Verify MFA');
 await screen.findByText('Protected workspace');
 expect(mfa.challengeAndVerify).toHaveBeenCalledWith({factorId:pending?'pending':'new',code:'123456'});
 expect(mfa.enroll).toHaveBeenCalledTimes(pending?0:1);
 expect(mfa.getAuthenticatorAssuranceLevel).toHaveBeenCalledWith('renewed');
});
it('does not enroll ineligible accounts',async()=>{
 const mfa=mount({eligible:false});
 await click('Verify existing authenticator');
 await click('Set up authenticator');
 await screen.findByText('Owner setup unavailable.');
 expect(mfa.enroll).not.toHaveBeenCalled();
});
it('ignores a late grant after logout',async()=>{
 let grant!:(r:Response)=>void;
 const response=new Promise<Response>(resolve=>{grant=resolve;});
 mount({decision:()=>response});
 await click('Sign out');
 await screen.findByText('Signed out.');
 await act(async()=>grant(Response.json(owner)));
 expect(screen.queryByText('Protected workspace')).toBeNull();
});
it('rejects expired sessions locally',async()=>{
 mount({expired:true});
 await screen.findByText('Session expired. Please sign in again.');
 expect(fetch).not.toHaveBeenCalled();
});
it.each([{role:'STAFF'},{aal:'aal1'},{organizationId:'other'},{outletId:'other'}])('denies mismatched %j',async mismatch=>{
 mount({decision:async()=>Response.json({...owner,...mismatch})});
 await screen.findByText('Recheck owner session');
 expect(screen.queryByText('Protected workspace')).toBeNull();
});
