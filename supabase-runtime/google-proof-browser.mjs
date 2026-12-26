// Browser transport only. The server validates Google identity, challenge and
// session binding; neither a returned credential nor a successful setSession
// is a business authorization decision.
const hex=/^[a-f0-9]{64}$/;
const jwt=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
export const GOOGLE_PROOF_CLIENT_ID='493884122884-qct9k9017v9oo6nc728bl7bivinpepoh.apps.googleusercontent.com';
const error=()=>Error('Google proof sign-in failed');
async function post(path,body,fetchImpl,signal){
 try{
  const response=await fetchImpl(path,{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',cache:'no-store',redirect:'error',body:JSON.stringify(body),signal});
  if(!response.ok)throw error();
  return await response.json();
 }catch{throw error();}
}
/** @param {{fetchImpl?: typeof fetch, signal?: AbortSignal, now?: number}} [options] */
export async function requestGoogleProofChallenge({fetchImpl=globalThis.fetch,signal,now=Math.floor(Date.now()/1000)}={}){
 const r=await post('/api/candidate/google-proof/challenge',{},fetchImpl,signal);
 if(!r||!hex.test(r.id??'')||!hex.test(r.nonce??'')||!Number.isSafeInteger(r.expiresAt)||r.expiresAt<=now||r.expiresAt>now+330)throw error();
 return Object.freeze({id:r.id,nonce:r.nonce,expiresAt:r.expiresAt});
}
/** @param {{client?: ReturnType<typeof import('./browser.mjs').createCandidateBrowserClient>, challenge?: {id: string, nonce: string, expiresAt: number}, credential?: string, fetchImpl?: typeof fetch, signal?: AbortSignal, now?: number}} [options] */
export async function completeGoogleProofSignIn({client,challenge,credential,fetchImpl=globalThis.fetch,signal,now=Math.floor(Date.now()/1000)}={}){
 if(!client||typeof client.auth?.setSession!=='function'||!hex.test(challenge?.id??'')||!Number.isSafeInteger(challenge?.expiresAt)||challenge.expiresAt<=now||typeof credential!=='string'||credential.length>16384||!jwt.test(credential)||signal?.aborted)throw error();
 const r=await post('/api/candidate/google-proof/verify',{id:challenge.id,credential},fetchImpl,signal);
 if(signal?.aborted||r?.ok!==true||typeof r.accessToken!=='string'||!jwt.test(r.accessToken)||r.accessToken.length>16384||typeof r.refreshToken!=='string'||!r.refreshToken||r.refreshToken.length>16384)throw error();
 try{
  const result=await client.auth.setSession({access_token:r.accessToken,refresh_token:r.refreshToken});
  if(result?.error||!result?.data?.session)throw error();
 }catch{throw error();}
}
