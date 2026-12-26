import test from 'node:test';
import assert from 'node:assert/strict';
import {createVerifiedAuthAdapter,createCandidateRuntime,createOwnerOnlyAuthorization} from '../supabase-runtime/server.mjs';
import {createCandidateBrowserClient} from '../supabase-runtime/browser.mjs';
test('official SDK composition requires verified claims and online user lookup',async()=>{
 const claims={sub:'a',aal:'aal2'};
 const make=(user,claimsError=false)=>createVerifiedAuthAdapter({auth:{getClaims:async()=>claimsError?{error:true}:{data:{claims}},getUser:async()=>({data:{user}})}});
 assert.deepEqual(await make({id:'a',email_confirmed_at:'2026-12-15',is_anonymous:false})('token'),{data:{claims}});
 for(const user of [null,{id:'other',email_confirmed_at:'yes'},{id:'a'},{id:'a',email_confirmed_at:'yes',is_anonymous:true}])assert.equal((await make(user)('token')).error,true);
 assert.equal((await make({id:'a',email_confirmed_at:'yes'},true)('token')).error,true);
});
test('candidate runtime fails closed without opt-in and credentials',async()=>{
 await assert.rejects(createCandidateRuntime({}),/candidate mode/);
 await assert.rejects(createCandidateRuntime({PAANAGAM_SUPABASE_CANDIDATE:'1'}),/publishable/);
 assert.throws(()=>createCandidateBrowserClient('sb_secret_not_a_browser_key'),/publishable/);
});

test('opening runtime admits only scoped MFA owner and preserves fail-closed errors',async()=>{
 const valid={ok:true,role:'OWNER',aal:'aal2',organizationId:'paanagam',outletId:'branch_valayapatty'};
 const decide=r=>createOwnerOnlyAuthorization(async()=>r)({});
 assert.deepEqual(await decide(valid),valid);
 for(const v of [{role:'ADMIN'},{role:'CASHIER'},{role:'MANAGER'},{role:'VIEWER'},{aal:'aal1'},{outletId:'other'},{organizationId:'other'}])assert.deepEqual(await decide({...valid,...v}),{ok:false,status:403});
 assert.deepEqual(await decide({ok:false,status:503}),{ok:false,status:503});
 assert.deepEqual(await decide({ok:false,status:403}),{ok:false,status:403});
});

import {googleRedirect,beginGoogleSignIn,completeGoogleCallback} from '../supabase-runtime/google-login.mjs';
test('Google preview uses fixed same-origin callback and PKCE exchange',async()=>{
 const calls=[];
 const client={auth:{signInWithOAuth:async options=>{calls.push(options);return {error:null};},exchangeCodeForSession:async code=>{calls.push(code);return {data:{session:{}}};}}};
 const origin='https://pbos.example.com';
 await beginGoogleSignIn(client,origin);
 assert.deepEqual(calls[0],{provider:'google',options:{redirectTo:origin+'/supabase-candidate.html',queryParams:{prompt:'select_account'}}});
 const loc={search:'?code=fixture&access_token=untrusted',hash:'#ignored',pathname:'/supabase-candidate.html'};
 const history={replaceState:(_state,_title,target)=>calls.push(target)};
 await completeGoogleCallback(client,loc,history,'?pbos=sales',true);
 assert.deepEqual(calls.slice(1),['/supabase-candidate.html?pbos=sales','fixture']);
 assert.throws(()=>googleRedirect('https://pbos.example.com/path'));
 assert.throws(()=>googleRedirect('http://pbos.example.com'));
});
test('disabled preview, duplicate codes and failed callback never exchange code',async()=>{
 let exchanges=0;const client={auth:{exchangeCodeForSession:async()=>{exchanges++;return {data:{session:{}}};}}};
 const history={replaceState:()=>{}};
 for(const [search,enabled] of [['?code=fixture',false],['?code=a&code=b',true],['?error=access_denied&code=a',true],['?code=',true]]){
  await assert.rejects(completeGoogleCallback(client,{search,hash:'',pathname:'/supabase-candidate.html'},history,'',enabled));
 }
 await completeGoogleCallback(client,{search:'?pbos=sales',hash:'#access_token=untrusted',pathname:'/supabase-candidate.html'},history,'?pbos=sales',true);
 assert.equal(exchanges,0);
});

import './google-session-policy.check.mjs';

import './google-proof-exchange.check.mjs';

import './google-owner-store.check.mjs';

import './google-owner-authorization.check.mjs';

import './google-proof-http.check.mjs';

import './google-signature-verifier.check.mjs';

import './google-proof-runtime.check.mjs';

import './google-proof-browser.check.mjs';
