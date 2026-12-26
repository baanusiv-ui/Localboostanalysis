import {RetainedSections} from './components/RetainedSections';
import {GoogleProofRehearsal} from './components/GoogleProofRehearsal';
import {candidateRouteQuery,readCandidateRoute} from './lib/candidateNavigation';
import React,{useCallback,useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {createCandidateBrowserClient} from '../supabase-runtime/browser.mjs';
import {beginGoogleSignIn,completeGoogleCallback} from '../supabase-runtime/google-login.mjs';

import {SupabaseExecutiveDashboard} from './components/executive/SupabaseExecutiveDashboard';
import {PosExchangeCandidatePanel} from './components/PosExchangeCandidatePanel';
import './supabase-candidate.css';
type Client=ReturnType<typeof createCandidateBrowserClient>;
type Access={retained?:boolean;ok:boolean;role?:string;aal?:string};
const verifiedError='Authentication or verification failed. Check your credentials or contact the administrator.';
export function CandidateAuth({client,googlePreview,googleProofRehearsal=false}:{client:Client;googlePreview:boolean;googleProofRehearsal?:boolean}){
 const [signed,setSigned]=useState(false),[revision,setRevision]=useState(0),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[message,setMessage]=useState('Checking session…'),[busy,setBusy]=useState(false),[access,setAccess]=useState<Access|null>(null),[factor,setFactor]=useState(''),[code,setCode]=useState('');
 const [appearance,setAppearance]=useState<'dark'|'light'>('dark');
 const token=useCallback(async()=>{const r=await client.auth.getSession();return r.error?null:r.data.session?.access_token??null;},[client]);
 useEffect(()=>{
  let active=true;
  const {data:{subscription}}=client.auth.onAuthStateChange((_event:unknown,session:unknown)=>{if(active){setAccess(null);setCode('');setFactor('');setSigned(Boolean(session));setRevision(x=>x+1);}});
  void(async()=>{
   try{
    await completeGoogleCallback(client,location,history,candidateRouteQuery(readCandidateRoute(location.search)),googlePreview);
    const r=await client.auth.getSession();if(r.error)throw r.error;if(active){setSigned(Boolean(r.data.session));setMessage('');}
   }catch{if(active)setMessage(verifiedError);}
  })();
  return()=>{active=false;subscription.unsubscribe();};
 },[client,googlePreview]);
 useEffect(()=>{
  let alive=true;setAccess(null);if(!signed)return;
  void(async()=>{
   try{
    const t=await token();if(!t)return;
    const r=await fetch('/api/candidate/session',{cache:'no-store',credentials:'omit',headers:{Authorization:'Bearer '+t}});
    const v=await r.json() as Access;
    if(alive)setAccess(r.ok&&v.ok?v:{ok:false});
   }catch{if(alive)setAccess({ok:false});}
  })();
  return()=>{alive=false;};
 },[signed,revision,token]);
 const action=async(fn:()=>Promise<void>)=>{if(busy)return;setBusy(true);setMessage('');try{await fn();}catch(err){const msg=err instanceof Error&&err.message?err.message:'';setMessage(msg==='Session expired. Please sign in again.'||msg==='No verified TOTP authenticator found for this account.'||msg==='Invalid code'||msg==='Session refresh failed.'||msg==='AAL2 verification incomplete.'?msg:verifiedError);}finally{setBusy(false);}};
 const login=(e:React.FormEvent)=>{e.preventDefault();void action(async()=>{const r=await client.auth.signInWithPassword({email:email.trim(),password});setPassword('');if(r.error)throw r.error;});};
 const googleLogin=()=>void action(async()=>{if(!googlePreview)throw Error('Google preview disabled');await beginGoogleSignIn(client,window.location.origin);});
 const beginMfa=()=>void action(async()=>{
  const sess=await client.auth.getSession();
  if(sess.error||!sess.data?.session)throw Error('Session expired. Please sign in again.');
  const r=await client.auth.mfa.listFactors();if(r.error)throw r.error;
  const fromTotp=Array.isArray(r.data?.totp)?r.data.totp:[];
  const fromAll=Array.isArray(r.data?.all)?r.data.all.filter((f:{factor_type?:string})=>f.factor_type==='totp'):[];
  const byId=new Map<string,{status:string;id:string}>();
  for(const f of [...fromTotp,...fromAll]){if(f?.id&&!byId.has(f.id))byId.set(f.id,f);}
  const verified=[...byId.values()].find(f=>f.status==='verified');
  if(!verified)throw Error('No verified TOTP authenticator found for this account.');
  setFactor(verified.id);
 });
 const verifyMfa=(e:React.FormEvent)=>{e.preventDefault();void action(async()=>{
  if(!factor||!/^\d{6}$/.test(code))throw Error('Invalid code');
  const r=await client.auth.mfa.challengeAndVerify({factorId:factor,code});setCode('');if(r.error)throw r.error;
  const ref=await client.auth.refreshSession();
  if(ref.error||!ref.data?.session)throw Error('Session refresh failed.');
  if(typeof client.auth.mfa.getAuthenticatorAssuranceLevel==='function'){
   const aal=await client.auth.mfa.getAuthenticatorAssuranceLevel();
   if(aal.error||aal.data?.currentLevel!=='aal2')throw Error('AAL2 verification incomplete.');
  }
  setFactor('');setRevision(x=>x+1);
 });};
 const signout=()=>void action(async()=>{setAccess(null);setCode('');setFactor('');const r=await client.auth.signOut({scope:'local'});if(r.error)throw r.error;setSigned(false);setAccess(null);setFactor('');});
 const verified=access?.ok===true&&access.aal==='aal2'&&access.role==='OWNER';
 return <main className={(verified?'candidate-shell':'candidate-login')+(appearance==='dark'?' dark':'')}>
 <header className="candidate-header"><div className="candidate-brand"><span className="candidate-mark" aria-hidden="true">பா</span><div><p className="candidate-eyebrow">PAANAGAM · VALAYAPATTY</p><h1>Paanagam Intelligence</h1><p className="notice">Isolated candidate · Read-only business data</p></div></div>{signed&&<div className="candidate-account"><span className={verified?'candidate-verified':'candidate-pending'}>{verified?'Owner · MFA verified':'Verification required'}</span><button type="button" className="candidate-theme-toggle" aria-pressed={appearance==='dark'} aria-label="Dark appearance" onClick={()=>setAppearance(v=>v==='dark'?'light':'dark')}>{appearance==='dark'?'☀ Light':'☾ Dark'}</button><button className="candidate-signout" type="button" disabled={busy} onClick={signout}>Sign out</button></div>}{!signed&&<button type="button" className="candidate-theme-toggle" aria-pressed={appearance==='dark'} aria-label="Dark appearance" onClick={()=>setAppearance(v=>v==='dark'?'light':'dark')}>{appearance==='dark'?'☀ Light':'☾ Dark'}</button>}</header>
 <div className="candidate-body">
 {!signed?<>{googleProofRehearsal&&<GoogleProofRehearsal client={client} disabled={busy} onComplete={()=>{setSigned(true);setRevision(x=>x+1);}}/>}{googlePreview&&<><button className="candidate-primary" type="button" disabled={busy} onClick={googleLogin}>Continue with Google (preview)</button><p className="notice">Use your approved owner Google account. Existing authenticator verification remains required during transition.</p></>}<form onSubmit={login}><label>Email<input required autoComplete="username" type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label><label>Password<input required autoComplete="current-password" type="password" value={password} onChange={e=>setPassword(e.target.value)}/></label><button className="candidate-primary" disabled={busy}>Sign in</button></form><p>Owner-only opening mode. Email/password and authenticator required.</p></>:
 <>{!verified&&<button className="candidate-primary" type="button" disabled={busy} onClick={beginMfa}>Verify existing authenticator</button>}
 {factor&&<form onSubmit={verifyMfa}><label>Six-digit authenticator code<input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e=>setCode(e.target.value)}/></label><button className="candidate-primary" disabled={busy}>Verify MFA</button></form>}
 {!verified&&<p className="notice">Verify your authenticator to continue. Only the approved owner can sign in.</p>}
 {access?.ok&&access.aal==='aal2'&&access.role==='OWNER'&&(access.retained?<RetainedSections key={revision} token={token} access={access} scopeKey={'paanagam:branch_valayapatty:'+revision}/>:<><SupabaseExecutiveDashboard key={revision} getAccessToken={token} access={access} scopeKey={'paanagam:branch_valayapatty:'+revision} onOpenSection={()=>{}}/><PosExchangeCandidatePanel key={revision} getAccessToken={token}/></>)}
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
   const response=await fetch('/api/candidate/config',{cache:'no-store',credentials:'omit'});
   const cfg=await response.json();
   if(!response.ok)throw Error('Configuration unavailable');
   const client=createCandidateBrowserClient(cfg.publishableKey,sessionStorage);
   root.render(<CandidateAuth client={client} googlePreview={cfg.googleLoginPreview===true} googleProofRehearsal={cfg.googleProofRehearsal===true}/>);
  }catch{root.render(<main><h1>Paanagam Intelligence</h1><p>Candidate authentication service is unavailable.</p></main>);}
 })();
}
