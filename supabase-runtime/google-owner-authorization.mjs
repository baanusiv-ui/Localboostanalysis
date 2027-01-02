// Source-only adapter. Not mounted by the live candidate runtime.
// The trusted broker must verify the current PBOS Google session and active
// owner membership on every lookup. This does not elevate a Supabase AAL.
import {PRODUCTION_AUTH_ISSUER} from './env-config.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const deny=()=>Object.freeze({ok:false,status:403});
const unavailable=()=>Object.freeze({ok:false,status:503});
/**
 * @param {object} [opts]
 * @param {(req: Record<string, unknown>) => Promise<Record<string, unknown>>} opts.strictAuthorize
 * @param {(token: string) => Promise<{error?: boolean; data?: {claims?: Record<string, unknown>}}>} opts.verifyClaims
 * @param {(uid: string, sid: string, exp: number) => Promise<string | null | undefined>} opts.googleOwnerLookup
 * @param {'required' | 'google_optional'} [opts.mode]
 * @param {string} [opts.expectedIssuer]
 * @param {() => number} [opts.now]
 */
export function createPbosGoogleOptionalAuthorization({strictAuthorize,verifyClaims,googleOwnerLookup,mode='required',expectedIssuer=PRODUCTION_AUTH_ISSUER,now=()=>Math.floor(Date.now()/1000)}={}){
 if(typeof strictAuthorize!=='function'||typeof verifyClaims!=='function'||typeof googleOwnerLookup!=='function'||!['required','google_optional'].includes(mode))throw new TypeError('Trusted PBOS authorization adapters required');
 return async function authorize(request={}){
  if(request.organizationId!=='paanagam'||request.outletId!=='branch_valayapatty')return deny();
  let strict;
  try{strict=await strictAuthorize(request);}catch{return unavailable();}
  if(strict?.ok===true||strict?.status!==403||mode!=='google_optional')return strict??deny();
  const authorization=request.authorization;
  if(typeof authorization!=='string'||authorization.length>16384)return deny();
  const token=/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(authorization)?.[1];
  if(!token)return deny();
  try{
   const checked=await verifyClaims(token),c=checked?.data?.claims,stamp=now();
   if(checked?.error||!c||c.iss!==expectedIssuer||c.role!=='authenticated'||c.aud!=='authenticated'||c.is_anonymous!==false||c.aal!=='aal1'||!uuid.test(c.sub??'')||!uuid.test(c.session_id??'')||!Number.isSafeInteger(c.exp)||c.exp<=stamp||(c.nbf!==undefined&&(!Number.isSafeInteger(c.nbf)||c.nbf>stamp)))return deny();
   // This lookup is app-bound and checks an unexpired Google proof for this exact session.
   const role=await googleOwnerLookup(c.sub,c.session_id,c.exp);
   if(role!=='OWNER'||c.exp<=now())return deny();
   return Object.freeze({ok:true,userId:c.sub,organizationId:'paanagam',outletId:'branch_valayapatty',role:'OWNER',aal:c.aal,ownerPolicy:'google_verified'});
  }catch{return unavailable();}
 };
}
