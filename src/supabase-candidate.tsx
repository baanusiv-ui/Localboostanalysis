import {ownerAssurance} from './security/owner-session.mjs';
import {RetainedSections} from './components/RetainedSections';
import {candidateRouteQuery,readCandidateRoute} from './lib/candidateNavigation';
import React,{useCallback,useEffect,useState,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {createCandidateBrowserClient,parseCandidateClientConfig} from '../supabase-runtime/browser.mjs';
import {beginGoogleSignIn,completeGoogleCallback} from '../supabase-runtime/google-login.mjs';

import {SupabaseExecutiveDashboard} from './components/executive/SupabaseExecutiveDashboard';
import {PosExchangeCandidatePanel} from './components/PosExchangeCandidatePanel';
import './supabase-candidate.css';
type Client=ReturnType<typeof createCandidateBrowserClient>;
type Access={organizationId?:string;outletId?:string;retained?:boolean;ok:boolean;role?:string;aal?:string};
const verifiedError='Authentication or verification failed. Check your credentials or contact the administrator.';
export function CandidateAuth({client,googlePreview,}:{client:Client;googlePreview:boolean;googleProofRehearsal?:boolean}){
 const [signed,setSigned]=useState(false),[revision,setRevision]=useState(0) ,[message,setMessage]=useState('Checking session…'),[busy,setBusy]=useState(false),[access,setAccess]=useState<Access|null>(null);
 const [appearance,setAppearance]=useState<'dark'|'light'>('light');
 const [retry,setRetry]=useState(false);
 const generation=useRef(0),logout=useRef(false);
 const invalidate=useCallback(()=>{
  generation.current++;setAccess(null);setRetry(false);
 },[]);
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
   {setMessage('');setRevision(x=>x+1);}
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
  if(!signed||logout.current)return;
  const id=generation.current;
  let alive=true,checking=false,timer:ReturnType<typeof setTimeout>|undefined;
  const current=()=>alive&&id===generation.current&&!logout.current;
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
    if(granted){setMessage('');}
   }catch{if(current()){setAccess(null);setRetry(true);}}
   finally{checking=false;}
  }
  void check();
  const interval=setInterval(check,60000);
  window.addEventListener('focus',check);
  return()=>{alive=false;clearTimeout(timer);clearInterval(interval);window.removeEventListener('focus',check);};
 },[signed,revision,client,invalidate]);
 const action=async(fn:()=>Promise<void>)=>{if(busy)return;setBusy(true);setMessage('');try{await fn();}catch{setMessage(verifiedError);}finally{setBusy(false);}};
 const googleLogin=()=>void action(async()=>{logout.current=false;if(!googlePreview)throw Error('Google disabled');await beginGoogleSignIn(client,window.location.origin);});
 const signout=()=>void action(async()=>{
  logout.current=true;invalidate();setSigned(false);
  try{
   const r=await client.auth.signOut({scope:'local'});if(r.error)throw r.error;
   setMessage('Signed out.');
  }finally{
   for(const prefix of ['paanagam-pbos-candidate-auth','paanagam-pbos-staging-auth']){
    for(const suffix of ['','-code-verifier','-user'])sessionStorage.removeItem(prefix+suffix);
   }
   // Ignore late SDK refresh events until a new explicit login.
  }
 });
 const verified=access?.ok===true&&ownerAssurance(access)&&access.role==='OWNER';
 return <main className={(verified?'candidate-shell':'candidate-login')+(appearance==='dark'?' dark':'')}>
 <header className="candidate-header"><div className="candidate-brand"><span className="candidate-mark" aria-hidden="true">பா</span><div><p className="candidate-eyebrow">PAANAGAM · VALAYAPATTY</p><h1>Paanagam Intelligence</h1><p className="notice">Isolated candidate · Read-only business data</p></div></div>{signed&&<div className="candidate-account"><span className={verified?'candidate-verified':'candidate-pending'}>{verified?'Owner · Google verified':'Verification required'}</span><button type="button" className="candidate-theme-toggle" aria-pressed={appearance==='dark'} aria-label="Dark appearance" onClick={()=>setAppearance(v=>v==='dark'?'light':'dark')}>{appearance==='dark'?'☀ Light':'☾ Dark'}</button><button className="candidate-signout" type="button" disabled={busy} onClick={signout}>Sign out</button></div>}{!signed&&<button type="button" className="candidate-theme-toggle" aria-pressed={appearance==='dark'} aria-label="Dark appearance" onClick={()=>setAppearance(v=>v==='dark'?'light':'dark')}>{appearance==='dark'?'☀ Light':'☾ Dark'}</button>}</header>
 <div className="candidate-body">
 {!signed?<>{googlePreview?<><button className="candidate-primary" type="button" disabled={busy} onClick={googleLogin}>Continue with Google</button><p className="notice">Use your approved owner Google account.</p></>:<p>Google sign-in is unavailable.</p>}</>:
 <>
 {!verified&&retry&&<button type="button" disabled={busy} onClick={()=>{invalidate();setMessage('');setRevision(x=>x+1);}}>Recheck owner session</button>}
 {!verified&&<p className="notice">{retry?'Owner access could not be verified. Sign out and continue with your approved Google account.':'Checking owner access…'}</p>}
 {verified&&access&&(access.retained?<RetainedSections key={'retained-'+revision} token={token} access={access} scopeKey={'paanagam:branch_valayapatty:'+revision}/>:<><SupabaseExecutiveDashboard key={'exec-'+revision} getAccessToken={token} access={access} scopeKey={'paanagam:branch_valayapatty:'+revision} onOpenSection={()=>{}}/><PosExchangeCandidatePanel key={'pos-'+revision} getAccessToken={token}/></>)}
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
   if(!response.ok)throw Error('Configuration unavailable');
   const cfg=parseCandidateClientConfig(await response.json());
   const client=createCandidateBrowserClient(cfg.publishableKey,sessionStorage,{supabaseUrl:cfg.supabaseUrl,stagingMode:cfg.mode==='staging'});
   root.render(<CandidateAuth client={client} googlePreview={cfg.googleLoginPreview} googleProofRehearsal={cfg.googleProofRehearsal}/>);
  }catch{root.render(<main><h1>Paanagam Intelligence</h1><p>Candidate authentication service is unavailable.</p></main>);}
 })();
}
