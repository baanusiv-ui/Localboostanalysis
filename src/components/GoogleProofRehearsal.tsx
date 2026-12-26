import React,{useEffect,useRef,useState} from 'react';
import {completeGoogleProofSignIn,GOOGLE_PROOF_CLIENT_ID,requestGoogleProofChallenge} from '../../supabase-runtime/google-proof-browser.mjs';
import type {createCandidateBrowserClient} from '../../supabase-runtime/browser.mjs';
type Client=ReturnType<typeof createCandidateBrowserClient>;
type Gis={initialize:(options:{client_id:string;nonce:string;auto_select:boolean;callback:(r:{credential?:string})=>void})=>void;renderButton:(parent:HTMLElement,options:{type:string;theme:string;size:string;text:string})=>void};
const gis=()=>(window as Window&{google?:{accounts?:{id?:Gis}}}).google?.accounts?.id;
let scriptPromise:Promise<Gis>|null=null;
function loadGis():Promise<Gis>{
 const current=gis();if(current)return Promise.resolve(current);
 if(scriptPromise)return scriptPromise;
 scriptPromise=new Promise<Gis>((resolve,reject)=>{
  const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.async=true;script.referrerPolicy='no-referrer';
  const timeout=window.setTimeout(()=>fail(),15000);
  function fail(){window.clearTimeout(timeout);script.remove();reject(Error('Google sign-in unavailable'));}
  script.onerror=fail;script.onload=()=>{const api=gis();if(!api){fail();return;}window.clearTimeout(timeout);resolve(api);};
  document.head.appendChild(script);
 }).catch(e=>{scriptPromise=null;throw e;});
 return scriptPromise;
}
export function GoogleProofRehearsal({client,disabled=false,onComplete}:{client:Client;disabled?:boolean;onComplete:()=>void}){
 const mount=useRef<HTMLDivElement>(null),controller=useRef<AbortController|null>(null),busy=useRef(false),generation=useRef(0);
 const [state,setState]=useState<'idle'|'loading'|'ready'|'verifying'|'failed'>('idle');
 useEffect(()=>()=>{generation.current++;controller.current?.abort();},[]);
 const start=async()=>{
  if(disabled||busy.current)return;
  busy.current=true;const attempt=++generation.current;
  controller.current?.abort();const abort=new AbortController();controller.current=abort;
  const active=()=>attempt===generation.current&&!abort.signal.aborted;
  setState('loading');mount.current?.replaceChildren();
  try{
   const api=await loadGis();if(!active())return;
   const challenge=await requestGoogleProofChallenge({signal:abort.signal});if(!active()||!mount.current)return;
   let used=false;
   api.initialize({client_id:GOOGLE_PROOF_CLIENT_ID,nonce:challenge.nonce,auto_select:false,callback:response=>{
    if(!active()||used)return;used=true;busy.current=true;
    mount.current?.replaceChildren();setState('verifying');
    void(async()=>{
     try{await completeGoogleProofSignIn({client,challenge,credential:response?.credential,signal:abort.signal});if(active())onComplete();}
     catch{if(active())setState('failed');}
     finally{if(active())busy.current=false;}
    })();
   }});
   api.renderButton(mount.current,{type:'standard',theme:'outline',size:'large',text:'continue_with'});
   setState('ready');
  }catch{if(active())setState('failed');}
  finally{if(active())busy.current=false;}
 };
 return <section className="google-proof-rehearsal" aria-label="Google identity proof rehearsal">
  <p>Google identity proof rehearsal. Business access still requires the existing server authorization.</p>
  <button className="candidate-primary" type="button" disabled={disabled||state==='loading'||state==='verifying'} onClick={()=>void start()}>{state==='idle'?'Prepare secure Google sign-in':'Restart secure Google sign-in'}</button>
  <div ref={mount}/>
  {state==='loading'&&<p role="status">Preparing Google sign-in…</p>}
  {state==='verifying'&&<p role="status">Verifying Google identity…</p>}
  {state==='failed'&&<p role="alert">Google sign-in could not be completed. Restart or use the existing sign-in method.</p>}
 </section>;
}
