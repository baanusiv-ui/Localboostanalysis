// Candidate-only composition. Business authorization stays strict until all
// retained API gates and frontend policy handling are reviewed.
import {createGoogleOwnerStore} from './google-owner-store.mjs';
import {createGoogleProofExchange} from './google-proof-exchange.mjs';
import {createPbosGoogleSignatureVerifier} from './google-signature-verifier.mjs';
import {createPbosGoogleProofHandlers} from './google-proof-http.mjs';
import {createClient} from '@supabase/supabase-js';
const origin='https://paanagam-pbos-supabase-candidate.onrender.com';
const endpoint='https://dmazzhiyljwxwthkzsuv.supabase.co';
export async function preparePbosGoogleProofRuntime({env={},query,verifyClaims,publishable,key}={}){
 if(env.PBOS_GOOGLE_PROOF_REHEARSAL===undefined||env.PBOS_GOOGLE_PROOF_REHEARSAL==='0')return null;
 if(env.PBOS_GOOGLE_PROOF_REHEARSAL!=='1'||env.PAANAGAM_SUPABASE_CANDIDATE!=='1'||env.PBOS_GOOGLE_LOGIN_PREVIEW!=='1'||env.PBOS_GOOGLE_PROOF_ORIGIN!==origin)throw Error('Google proof rehearsal configuration invalid');
 if(typeof query!=='function'||typeof verifyClaims!=='function'||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishable??'')||! /^[a-f0-9]{64}$/.test(key??''))throw Error('Google proof runtime adapters unavailable');
 const result=await query(`select
 to_regclass('pbos.google_owner_challenges_v1') is not null as challenges,
 to_regclass('pbos.google_owner_bindings_v1') is not null as bindings,
 coalesce(has_function_privilege(current_user,to_regprocedure('pbos.google_owner_evidence_v1(uuid,uuid,bigint,bytea)'),'EXECUTE'),false) as evidence,
 coalesce(has_function_privilege(current_user,to_regprocedure('pbos.google_owner_finish_v1(text,text,uuid,uuid,text,bigint,bigint,bytea)'),'EXECUTE'),false) as finish,
 coalesce(has_function_privilege(current_user,to_regprocedure('pbos.verify_google_owner_v1(uuid,uuid,bigint,bytea)'),'EXECUTE'),false) as lookup,
 coalesce(has_table_privilege(current_user,to_regclass('pbos.google_owner_challenges_v1'),'SELECT,INSERT,UPDATE,DELETE'),false) as challenge_grants`,[]);
 const r=result?.rows?.[0];
 if(!r||!['challenges','bindings','evidence','finish','lookup','challenge_grants'].every(k=>r[k]===true))throw Error('Google proof broker unavailable');
 const store=createGoogleOwnerStore({query,verifyClaims,key});
 const exchange=createGoogleProofExchange({app:'pbos',googleClient:createPbosGoogleSignatureVerifier(),store,createAuthClient:()=>createClient(endpoint,publishable,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})});
 return createPbosGoogleProofHandlers({origin,store,exchange,enabled:true});
}
