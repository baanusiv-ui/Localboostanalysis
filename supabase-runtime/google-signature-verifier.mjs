// Source-only: Google signature verifier for the PBOS proof exchange.
 // Google Auth Library verifies the signature against Google's rotating public
 // certificates. The existing broker separately binds the verified subject,
 // nonce and actual Supabase session; no AAL elevation or live route mounting.
import {OAuth2Client} from 'google-auth-library';
const audience='493884122884-qct9k9017v9oo6nc728bl7bivinpepoh.apps.googleusercontent.com';
const issuer=new Set(['https://accounts.google.com','accounts.google.com']);
const jwt=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
export function createPbosGoogleSignatureVerifier({client=new OAuth2Client(),now=()=>Math.floor(Date.now()/1000)}={}){
 if(typeof client.verifyIdToken!=='function')throw TypeError('Trusted Google verifier required');
 return Object.freeze({
 async verifyIdToken(options={}){
  const {idToken,audience:requestedAudience}=options;
  if(requestedAudience!==audience||typeof idToken!=='string'||idToken.length>16384||!jwt.test(idToken))throw Error('Google credential rejected');
  try{
   const ticket=await client.verifyIdToken({idToken,audience});
   const c=ticket.getPayload(),stamp=now();
   if(!c||!issuer.has(c.iss)||c.aud!==audience||(c.azp!==undefined&&c.azp!==audience)||c.email_verified!==true||typeof c.email!=='string'||c.email.toLowerCase()!=='paanagamvpt@gmail.com'||!/^[0-9]{1,64}$/.test(c.sub??'')||!/^[a-f0-9]{64}$/.test(c.nonce??'')||!Number.isSafeInteger(c.iat)||!Number.isSafeInteger(c.exp)||c.exp<=stamp||c.iat>stamp+30)throw Error('Rejected');
   return ticket;
  }catch{throw Error('Google credential rejected');}
 }
 });
}
