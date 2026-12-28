import {ownerAssurance} from './security/owner-session.mjs';
import {authorizeSetup,discoverTotp,startSetup} from '../supabase-runtime/factor-setup.mjs';
import {RetainedSections} from './components/RetainedSections';
import {GoogleProofRehearsal} from './components/GoogleProofRehearsal';
import {candidateRouteQuery,readCandidateRoute} from './lib/candidateNavigation';
import React,{useCallback,useEffect,useState,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {createCandidateBrowserClient} from '../supabase-runtime/browser.mjs';
import {beginGoogleSignIn,completeGoogleCallback} from '../supabase-runtime/google-login.mjs';

import {SupabaseExecutiveDashboard} from './components/executive/SupabaseExecutiveDashboard';
import {PosExchangeCandidatePanel} from './components/PosExchangeCandidatePanel';
import './supabase-candidate.css';
type Client=ReturnType<typeof createCandidateBrowserClient>;
type Access={organizationId?:string;outletId?:string;retained?:boolean;ok:boolean;role?:string;aal?:string};
const verifiedError='Authentication or verification failed. Check your credentials or contact the administrator.';
export function CandidateAuth({client,googlePreview,googleProofRehearsal=false}:{client:Client;googlePreview:boolean;googleProofRehearsal?:boolean}){
 const [signed,setSigned]=useState(false),[revision,setRevision]=useState(0),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[message,setMessage]=useState('Checking session…'),[busy,setBusy]=useState(false),[access,setAccess]=useState<Access|null>(null),[factor,setFactor]=useState(''),[code,setCode]=useState('');
 const [appearance,setAppearance]=useState<'dark'|'light'>('dark');
 const [qr,setQr]=useState(''),[pending,setPending]=useState<string[]>([]),[setup,setSetup]=useState(false);
 const [retry,setRetry]=useState(false);
 const generation=useRef(0),verifying=useRef(false),logout=useRef(false);
 const clearMfa=useCallback(()=>{setQr('');setCode('');setFactor('');setPending([]);setSetup(false);},[]);
 const invalidate=useCallback(()=>{
  generation.current++;setAccess(null);setRetry(false);clearMfa();
 },[clearMfa]);
 const token=useCallback(async()=>{
  const r=await client.auth.getSession();
  return r.error||logout.current?null:r.data.session?.access_token??null;
 },[client]);
 useEffect(()=>{
  let active=true;
  const {data:{subscription}}=client.auth.onAuthStateChange((event,session)=>{
   if(!active||logout.current)return;
   invalidate();setSigned(Boolean(session));
   if(!session){setMessage(event==='SIGNED_OUT'?'Signed out.':'');return;}
   if(!verifying.current){setMessage('');setRevision(x=>x+1);}
  });
  void(async()=>{
   try{
    await completeGoogleCallback(client,location,history,candidateRouteQuery(readCandidateRoute(location.search)),googlePreview);
    const id=generation.current;
    const r=await client.auth.getSession();if(r.error)throw r.error;
    if(active&&id===generation.current&&!logout.current){setSigned(Boolean(r.data.session));setMessage('');}
   }catch{if(active){invalidate();setSigned(false);setMessage(verifiedError);}}
  })();
  return()=>{active=false;generation.current++;subscription.unsubscribe();};
 },[client,googlePreview,invalidate]);
 useEffect(()=>{
  if(!signed||verifying.current||logout.current)return;
  const id=generation.current;
  let alive=true,checking=false,timer:ReturnType<typeof setTimeout>|undefined;
  const current=()=>alive&&id===generation.current&&!verifying.current&&!logout.current;
  async function check(){
   if(!current()||checking)return;
   checking=true;
   try{
    const session=await client.auth.getSession();
    if(!current())return;
    const value=session.data?.session;
    if(session.error||!value?.access_token||value.expires_at!==undefined&&value.expires_at*1000<=Date.now()){
     invalidate();setSigned(false);setMessage('Session expired. Please sign in again.');return;
    }
    if(value.expires_at){
     clearTimeout(timer);
     timer=setTimeout(()=>{if(current()){invalidate();setRevision(x=>x+1);}},Math.max(0,value.expires_at*1000-Date.now()));
    }
    const r=await fetch('/api/candidate/session',{cache:'no-store',credentials:'omit',redirect:'error',
     signal:AbortSignal.timeout(12000),headers:{Authorization:'Bearer '+value.access_token}});
    const v=await r.json() as Access;
    if(!current())return;
    const granted=r.ok&&v.ok===true&&v.role==='OWNER'&&ownerAssurance(v)&&v.organizationId==='paanagam'&&v.outletId==='branch_valayapatty';
    setAccess(granted?v:null);
    setRetry(!granted);
    if(granted){clearMfa();setMessage('');}
   }catch{if(current()){setAccess(null);setRetry(true);}}
   finally{checking=false;}
  }
  void check();
  const interval=setInterval(check,60000);
  window.addEventListener('focus',check);
  return()=>{alive=false;clearTimeout(timer);clearInterval(interval);window.removeEventListener('focus',check);};
 },[signed,revision,client,clearMfa,invalidate]);
 const action=async(fn:()=>Promise<void>)=>{if(busy)return;setBusy(true);setMessage('');try{await fn();}catch(err){const msg=err instanceof Error&&err.message?err.message:'';setMessage(msg==='Owner setup unavailable.'||msg==='Session expired. Please sign in again.'||msg==='No verified TOTP authenticator found for this account.'||msg==='Invalid code'||msg==='Session refresh failed.'||msg==='AAL2 verification incomplete.'?msg:verifiedError);}finally{setBusy(false);}};
 const login=(e:React.FormEvent)=>{e.preventDefault();void action(async()=>{logout.current=false;const r=await client.auth.signInWithPassword({email:email.trim(),password});setPassword('');if(r.error)throw r.error;});};
 const googleLogin=()=>void action(async()=>{logout.current=false;if(!googlePreview)throw Error('Google preview disabled');await beginGoogleSignIn(client,window.location.origin);});
 const beginMfa=()=>void action(async()=>{
  clearMfa();
  const id=generation.current;
  if(!await token())throw Error('Session expired. Please sign in again.');
  const r=await client.auth.mfa.listFactors();if(r.error)throw r.error;
  if(id!==generation.current)return;
  const factors=discoverTotp(r.data);
  if(factors.verified.length){setFactor(factors.verified[0].id);return;}
  setSetup(true);
  if(!factors.pending.length)throw Error('No verified TOTP authenticator found for this account.');
  await authorizeSetup(client);
  if(id!==generation.current)return;
  setPending(factors.pending.map(f=>f.id));setFactor(factors.pending[0].id);
 });
 const enroll=()=>void action(async()=>{
  const id=generation.current;
  const result=await startSetup(client);
  if(id!==generation.current)return;
  clearMfa();setFactor(result.id);setQr(result.qr??'');
 });
 const verifyMfa=(e:React.FormEvent)=>{e.preventDefault();void action(async()=>{
  if(!factor||!/^\d{6}$/.test(code))throw Error('Invalid code');
  const before=await client.auth.getSession();
  if(before.error||!before.data?.session)throw Error('Session expired. Please sign in again.');
  verifying.current=true;generation.current++;setAccess(null);setCode('');
  try{
   const r=await client.auth.mfa.challengeAndVerify({factorId:factor,code});if(r.error)throw r.error;
   clearMfa();
   const ref=await client.auth.refreshSession();
   const renewed=ref.data?.session;
   if(ref.error||!renewed?.access_token||renewed.user?.id!==before.data.session.user?.id)throw Error('Session refresh failed.');
   const aal=await client.auth.mfa.getAuthenticatorAssuranceLevel(renewed.access_token);
   if(aal.error||aal.data?.currentLevel!=='aal2')throw Error('AAL2 verification incomplete.');
   setRevision(x=>x+1);
  }catch(error){setRetry(true);throw error;}
  finally{verifying.current=false;}
 });};
 const signout=()=>void action(async()=>{
  logout.current=true;invalidate();setSigned(false);setPassword('');
  try{
   const r=await client.auth.signOut({scope:'local'});if(r.error)throw r.error;
   setMessage('Signed out.');
  }finally{
   for(const suffix of ['','-code-verifier','-user'])sessionStorage.removeItem('paanagam-pbos-candidate-auth'+suffix);
   // Ignore late SDK refresh events until a new explicit login.
  }
 });
 const verified=access?.ok===true&&ownerAssurance(access)&&access.role==='OWNER';
 return <main className={(verified?'candidate-shell':'candidate-login')+(appearance==='dark'?' dark':'')}>
 <header className="candidate-header"><div className="candidate-brand"><span className="candidate-mark" aria-hidden="true">பா</span><div><p className="candidate-eyebrow">PAANAGAM · VALAYAPATTY</p><h1>Paanagam Intelligence</h1><p className="notice">Isolated candidate · Read-only business data</p></div></div>{signed&&<div className="candidate-account"><span className={verified?'candidate-verified':'candidate-pending'}>{verified?(access?.aal==='aal2'?'Owner · MFA verified':'Owner · Sign-in verified'):'Verification required'}</span><button type="button" className="candidate-theme-toggle" aria-pressed={appearance==='dark'} aria-label="Dark appearance" onClick={()=>setAppearance(v=>v==='dark'?'light':'dark')}>{appearance==='dark'?'☀ Light':'☾ Dark'}</button><button className="candidate-signout" type="button" disabled={busy} onClick={signout}>Sign out</button></div>}{!signed&&<button type="button" className="candidate-theme-toggle" aria-pressed={appearance==='dark'} aria-label="Dark appearance" onClick={()=>setAppearance(v=>v==='dark'?'light':'dark')}>{appearance==='dark'?'☀ Light':'☾ Dark'}</button>}</header>
 <div className="candidate-body">
 {!signed?<>{googleProofRehearsal&&<GoogleProofRehearsal client={client} disabled={busy} onComplete={()=>{logout.current=false;setSigned(true);setRevision(x=>x+1);}}/>}{googlePreview&&<><button className="candidate-primary" type="button" disabled={busy} onClick={googleLogin}>Continue with Google (preview)</button><p className="notice">Use your approved owner Google account. Existing authenticator verification remains required during transition.</p></>}<form onSubmit={login}><label>Email<input required autoComplete="username" type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label><label>Password<input required autoComplete="current-password" type="password" value={password} onChange={e=>setPassword(e.target.value)}/></label><button className="candidate-primary" disabled={busy}>Sign in</button></form><p>Owner-only opening mode. Email/password and authenticator required.</p></>:
 <>{!verified&&retry&&!factor&&<button className="candidate-primary" type="button" disabled={busy} onClick={beginMfa}>Verify existing authenticator</button>}
 {!verified&&retry&&<button type="button" disabled={busy} onClick={()=>{invalidate();setMessage('');setRevision(x=>x+1);}}>Recheck owner session</button>}
 {!verified&&setup&&<div><p>{pending.length?'Use the code from your pending setup. If you lost the QR, start a new setup. Existing factors are preserved.':'Owner eligibility is checked before setup.'}</p>
 {pending.length>1&&<label>Pending setup<select value={factor} onChange={e=>{setCode('');setFactor(e.target.value);}}>{pending.map((id,i)=><option value={id} key={id}>Setup {i+1}</option>)}</select></label>}
 <button type="button" disabled={busy} onClick={enroll}>{pending.length?'Start a new setup':'Set up authenticator'}</button></div>}
 {!verified&&qr&&<div><p>Scan this private QR in your authenticator, then enter its code.</p><img width="220" height="220" alt="Private authenticator setup QR" src={qr}/></div>}
 {!verified&&factor&&<form onSubmit={verifyMfa}><label>Six-digit authenticator code<input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e=>setCode(e.target.value)}/></label><button className="candidate-primary" disabled={busy}>Verify MFA</button></form>}
 {!verified&&<p className="notice">{retry?'Owner access could not be verified. Recheck your session or sign out.':'Checking owner access…'}</p>}
 {verified&&access&&(access.retained?<RetainedSections key={revision} token={token} access={access} scopeKey={'paanagam:branch_valayapatty:'+revision}/>:<><SupabaseExecutiveDashboard key={revision} getAccessToken={token} access={access} scopeKey={'paanagam:branch_valayapatty:'+revision} onOpenSection={()=>{}}/><PosExchangeCandidatePanel key={revision} getAccessToken={token}/></>)}
 {access?.ok&&!access.retained&&<p>Other intelligence modules remain disabled until granular IAM and data repositories are integrated.</p>}
 </>}
 {message&&<p className="candidate-message" role="status">{message}</p>}
 </div></main>;
}
const rootEl=typeof document!=='undefined'?document.getElementById('root'):null;
if(rootEl){
 const root=createRoot(rootEl);
 void(async()=>{
  try{
   const response=await fetch('/api/candidate/config',{redirect:'error',cache:'no-store',credentials:'omit'});
   const cfg=await response.json();
   if(!response.ok)throw Error('Configuration unavailable');
   const client=createCandidateBrowserClient(cfg.publishableKey,sessionStorage);
   root.render(<CandidateAuth client={client} googlePreview={cfg.googleLoginPreview===true} googleProofRehearsal={cfg.googleProofRehearsal===true}/>);
  }catch{root.render(<main><h1>Paanagam Intelligence</h1><p>Candidate authentication service is unavailable.</p></main>);}
 })();
}
