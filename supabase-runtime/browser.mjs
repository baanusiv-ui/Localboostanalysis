// Official SDK; browser-side publishable key only. Candidate tab storage isolates sessions.
import {createClient} from '@supabase/supabase-js';
import {PRODUCTION_PROJECT_REF,PRODUCTION_SUPABASE_URL,isValidPublishableKey} from './env-config.mjs';
export const SUPABASE_URL=PRODUCTION_SUPABASE_URL;
const LOOPBACK_HOSTS=new Set(['127.0.0.1','localhost','::1']);
const FORBIDDEN_CONFIG_KEYS=new Set(['secretKey','serviceRoleKey','service_role','jwtSecret','databaseUrl','brokerKey','SB_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY']);
/**
 * Validates the public /api/candidate/config payload fail-closed.
 * Never falls back to production when mode or supabaseUrl is missing or inconsistent.
 */
export function parseCandidateClientConfig(cfg){
 if(!cfg||typeof cfg!=='object'||Array.isArray(cfg))throw Error('Invalid candidate config');
 for(const k of Object.keys(cfg)){if(FORBIDDEN_CONFIG_KEYS.has(k))throw Error('Privileged config field forbidden');}
 if(cfg.mode!=='production'&&cfg.mode!=='staging')throw Error('Explicit candidate mode required');
 if(typeof cfg.supabaseUrl!=='string'||!cfg.supabaseUrl.trim())throw Error('Explicit supabaseUrl required');
 const parsed=new URL(cfg.supabaseUrl.trim());
 const normalized=parsed.origin+parsed.pathname.replace(/\/+$/,'');
 if(cfg.mode==='production'){
  if(normalized!==PRODUCTION_SUPABASE_URL)throw Error('Production config mismatch');
 }else{
  const isLoopback=LOOPBACK_HOSTS.has(parsed.hostname);
  if(parsed.protocol!=='https:'&&!(parsed.protocol==='http:'&&isLoopback))throw Error('Staging Auth URL must use https or loopback http');
  if(parsed.hostname.includes(PRODUCTION_PROJECT_REF))throw Error('Production Auth endpoint forbidden in staging');
  if(parsed.search||parsed.hash)throw Error('Auth URL must not include query or hash');
 }
 if(!isValidPublishableKey(cfg.publishableKey,cfg.mode))throw Error('Expected Supabase publishable key');
 return Object.freeze({
  mode:cfg.mode,
  supabaseUrl:normalized,
  publishableKey:cfg.publishableKey,
  googleLoginPreview:cfg.googleLoginPreview===true,
  googleProofRehearsal:cfg.googleProofRehearsal===true,
 });
}
export function createCandidateBrowserClient(publishableKey,storage,options={}){
 const mode=options.stagingMode===true?'staging':'production';
 const endpoint=typeof options.supabaseUrl==='string'&&options.supabaseUrl.trim()?options.supabaseUrl.trim():SUPABASE_URL;
 if(mode==='staging'&&endpoint.includes(PRODUCTION_PROJECT_REF))throw Error('Production Auth endpoint forbidden in staging');
 if(!isValidPublishableKey(publishableKey,mode))throw Error('Expected Supabase publishable key');
 return createClient(endpoint,publishableKey,{auth:{flowType:'pkce',storage,storageKey:mode==='staging'?'paanagam-pbos-staging-auth':'paanagam-pbos-candidate-auth',persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
}
