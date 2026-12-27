import {createClient} from '@supabase/supabase-js';
import {authorizeSetup,discoverTotp,startSetup} from './factor-setup.mjs';
const endpoint='https://dmazzhiyljwxwthkzsuv.supabase.co';
const base=location.origin+'/';
const storageNamespace='paanagam-owner-enrolment-v1';
// PKCE verifier alone must survive opening an email link in a new tab of the same browser.
// Access and refresh tokens remain in tab-scoped storage. No third-party scripts or logging.
const storage={getItem(k){return (k===storageNamespace+'-code-verifier'?localStorage:sessionStorage).getItem(k);},setItem(k,v){(k===storageNamespace+'-code-verifier'?localStorage:sessionStorage).setItem(k,v);},removeItem(k){(k===storageNamespace+'-code-verifier'?localStorage:sessionStorage).removeItem(k);}};
const by=id=>document.getElementById(id);
const status=t=>by('status').textContent=t;
const show=(id,yes)=>by(id).hidden=!yes;
const clear=()=>{by('password').value='';by('newPassword').value='';by('code').value='';show('restart',false);by('qr').removeAttribute('src');};
let client, busy=false, factorId='', recovery=false;
const safeError='Could not complete this action. Check the email link, password or authenticator code and retry.';
async function action(fn){if(busy)return;busy=true;document.querySelectorAll('button').forEach(x=>x.disabled=true);status('Working…');try{await fn();}catch{status(safeError);}finally{busy=false;document.querySelectorAll('button').forEach(x=>x.disabled=false);}}
async function refresh(){
 const {data,error}=await client.auth.getUser();
 if(error||!data.user||!data.user.email_confirmed_at||data.user.is_anonymous){factorId='';clear();show('enrolDetails',false);show('verifyForm',false);show('login',true);show('account',false);return false;}
 show('login',false);show('account',true);show('passwordSetup',recovery);
 const r=await client.auth.mfa.getAuthenticatorAssuranceLevel();if(r.error)throw r.error;
 by('identity').textContent='Verified email session: '+data.user.email;
 status(r.data.currentLevel==='aal2'?'Authenticator verified. Sign out when finished. Business applications still require runtime acceptance.':'Email verified. Set your password if recovering, then enroll or verify your authenticator.');
 return true;
}
async function newSetup(){
 const setup=await startSetup(client);
 clear();factorId=setup.id;
 if(setup.qr){by('qr').src=setup.qr;show('enrolDetails',true);}
 show('verifyForm',true);status('Enter the current six-digit authenticator code.');
}
function bind(){
 by('restart').addEventListener('click',()=>void action(async()=>{
  if(recovery||!await refresh())throw Error('Sign in required');
  await newSetup();
 }));
 by('loginForm').addEventListener('submit',e=>{e.preventDefault();void action(async()=>{const password=by('password').value;by('password').value='';recovery=false;const r=await client.auth.signInWithPassword({email:by('email').value.trim(),password});if(r.error)throw r.error;await refresh();});});
 by('recover').addEventListener('click',()=>void action(async()=>{const email=by('email').value.trim();if(!email||!by('email').checkValidity())throw Error('Enter email');const r=await client.auth.resetPasswordForEmail(email,{redirectTo:base});if(r.error)throw r.error;status('If the account exists, a password recovery email will arrive. Open it in this same browser.');}));
 by('passwordForm').addEventListener('submit',e=>{e.preventDefault();void action(async()=>{if(!recovery)throw Error('Recovery session required');const password=by('newPassword').value;by('newPassword').value='';if(password.length<12)throw Error('Password length');const r=await client.auth.updateUser({password});if(r.error)throw r.error;recovery=false;await refresh();status('Password updated. Enrol or verify your authenticator now.');});});
 by('mfa').addEventListener('click',()=>void action(async()=>{
  if(!await refresh())throw Error('Sign in required');
  if(recovery){status('Set your password first.');return;}
  if(factorId){status('Enter the six-digit code for the displayed factor.');return;}
  const r=await client.auth.mfa.listFactors();if(r.error)throw r.error;
  const {verified,pending}=discoverTotp(r.data);
  clear();show('enrolDetails',false);
  if(verified.length)factorId=verified[0].id;
  else if(pending.length){
   await authorizeSetup(client);
   factorId=pending[0].id;show('restart',true);
  }else return newSetup();
  show('verifyForm',true);status('Enter the current six-digit authenticator code.');
 }));
 by('verifyForm').addEventListener('submit',e=>{e.preventDefault();void action(async()=>{const code=by('code').value;by('code').value='';if(!factorId||!/^\d{6}$/.test(code))throw Error('Invalid code');const r=await client.auth.mfa.challengeAndVerify({factorId,code});if(r.error)throw r.error;factorId='';clear();show('verifyForm',false);show('enrolDetails',false);
 const refreshed=await client.auth.refreshSession();
 if(refreshed.error||!refreshed.data?.session)throw Error('Session refresh failed');
 const level=await client.auth.mfa.getAuthenticatorAssuranceLevel(refreshed.data.session.access_token);
 if(level.error||level.data?.currentLevel!=='aal2'||!await refresh())throw Error('Verification incomplete');
 });});
 by('logout').addEventListener('click',()=>void action(async()=>{
  factorId='';recovery=false;clear();show('verifyForm',false);show('enrolDetails',false);show('account',false);show('login',true);
  try{
   const r=await client.auth.signOut({scope:'local'});if(r.error)throw r.error;
   status('Signed out.');
  }finally{
   for(const suffix of ['','-code-verifier','-user'])storage.removeItem(storageNamespace+suffix);
  }
 }));
}
async function init(){
 // Remove callback credentials before any network request. No token-bearing URL is logged.
 const url=new URL(location.href);const code=url.searchParams.get('code'),hash=url.searchParams.get('token_hash'),kind=url.searchParams.get('type');const hasError=url.searchParams.has('error')||url.hash.includes('error=');
 history.replaceState(null,'',base);
 const r=await fetch('/config.json',{cache:'no-store',credentials:'omit',redirect:'error'});if(!r.ok)throw Error('Configuration unavailable');const c=await r.json();
 if(typeof c.publishableKey!=='string'||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(c.publishableKey))throw Error('Unexpected configuration');
 client=createClient(endpoint,c.publishableKey,{auth:{flowType:'pkce',storage,storageKey:storageNamespace,persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
 bind();
 if(hasError){status('Recovery link failed. Request a new link.');show('login',true);return;}
 if(code&&!hash){const e=await client.auth.exchangeCodeForSession(code);if(e.error)throw e.error;recovery=true;}
 else if(hash&&kind==='recovery'&&!code){const e=await client.auth.verifyOtp({token_hash:hash,type:'recovery'});if(e.error)throw e.error;recovery=true;}
 else if(code||hash||url.hash){status('Unsupported or expired link. Request a fresh password recovery email.');show('login',true);return;}
 if(!await refresh())status('Enter your verified email and password, or request a password recovery link.');
}
void init().catch(()=>{if(!client){show('login',false);status('Authentication configuration failed to load. Reload this page in Chrome; contact the administrator if it persists.');}else{show('login',true);status('The recovery link could not be exchanged. Request a fresh link in the same browser.');}});
