import {ownerAssurance} from '../src/security/owner-session.mjs';
import {prepareEnrollment} from './enrollment-eligibility.mjs';
import {createHmac} from 'node:crypto';
// Isolated runtime composition; no production server import, no automatic grants.
import {createClient} from '@supabase/supabase-js';
import pg from 'pg';
import {preparePbosGoogleProofRuntime} from './google-proof-runtime.mjs';
import {createSupabaseMembershipGuard} from '../src/security/supabase-membership-guard.mjs';
import {resolveSupabaseConfig,isValidPublishableKey} from './env-config.mjs';
const expectedRole='paanagam_pbos_runtime';
const STAGING_DB_HOST='127.0.0.1';
const STAGING_DB_PORT=54322;
const STAGING_DB_NAME='postgres';
const STAGING_DB_ROLE='pbos_staging_runtime';
/**
 * Validates the target PostgreSQL connection string strictly by runtime mode.
 * - Production mode: preserves exact Supabase host, pooler, role, port 5432, /postgres, and mandatory TLS.
 * - Staging mode: strictly allows ONLY 127.0.0.1:54322/postgres with dedicated role pbos_staging_runtime;
 *   rejects encoded username bypasses, remote hosts, production roles/hosts, and mixed configs.
 * @param {string} uri
 * @param {Record<string, string | undefined>} env
 * @param {'production' | 'staging'} mode
 */
export function validateDatabaseTarget(uri,env={},mode='production'){
 const target=new globalThis.URL(uri);
 if(!['postgres:','postgresql:'].includes(target.protocol)||!target.password||target.search||target.hash){
  throw Error('Invalid database target');
 }
 if(mode==='staging'){
  let decodedUser;
  try{decodedUser=decodeURIComponent(target.username);}catch{throw Error('Invalid staging database username');}
  if(target.hostname!==STAGING_DB_HOST||
     decodedUser!==STAGING_DB_ROLE||
     target.username!==STAGING_DB_ROLE||
     target.pathname!=='/'+STAGING_DB_NAME){
   throw Error('Unapproved staging database target');
  }
  const port=target.port?Number(target.port):5432;
  if(port!==STAGING_DB_PORT)throw Error('Invalid staging database port');
  if(typeof env.PBOS_SUPABASE_DATABASE_URL==='string'&&env.PBOS_SUPABASE_DATABASE_URL.includes('dmazzhiyljwxwthkzsuv')){
   throw Error('Mixed staging and production database configuration forbidden');
  }
  const allowNoTls=env.PBOS_STAGING_ALLOW_LOOPBACK_NO_TLS==='1';
  if(!allowNoTls&&!env.SUPABASE_DATABASE_CA)throw Error('Verified TLS CA required for staging database');
  return Object.freeze({
   host:STAGING_DB_HOST,
   user:STAGING_DB_ROLE,
   password:decodeURIComponent(target.password),
   port:STAGING_DB_PORT,
   database:STAGING_DB_NAME,
   ssl:allowNoTls?false:{ca:env.SUPABASE_DATABASE_CA,rejectUnauthorized:true,servername:STAGING_DB_HOST},
  });
 }
 const direct=target.hostname==='db.dmazzhiyljwxwthkzsuv.supabase.co';
 const pooled=/^aws-[0-9]+-ap-south-1\.pooler\.supabase\.com$/.test(target.hostname)
   &&target.hostname===env.PBOS_SESSION_POOLER_HOST;
 if((!direct&&!pooled)||
    target.username!==(direct?expectedRole:expectedRole+'.dmazzhiyljwxwthkzsuv')||
    target.pathname!=='/postgres'||(target.port&&target.port!=='5432'))throw Error('Invalid database target');
 if(!env.SUPABASE_DATABASE_CA)throw Error('Dedicated database URL and verified TLS CA required');
 return Object.freeze({
  host:target.hostname,
  user:target.username,
  password:decodeURIComponent(target.password),
  port:5432,
  database:'postgres',
  ssl:{ca:env.SUPABASE_DATABASE_CA,rejectUnauthorized:true,servername:target.hostname},
 });
}
export function createVerifiedAuthAdapter(client){
 return async token=>{
  const claims=await client.auth.getClaims(token);
  if(claims.error||!claims.data?.claims)return {error:true};
  const user=await client.auth.getUser(token);
  if(user.error||!user.data?.user||user.data.user.id!==claims.data.claims.sub||
     !user.data.user.email_confirmed_at||user.data.user.is_anonymous===true)return {error:true};
  return {data:{claims:claims.data.claims}};
 };
}
// Opening policy: existing owner only; future staff flows remain in source but inactive.
export function createOwnerOnlyAuthorization(authorize){
 if(typeof authorize!=='function')throw new TypeError('Membership guard required');
 return async request=>{
  const result=await authorize(request);
  if(!result.ok)return result;
  if(result.role!=='OWNER'||!ownerAssurance(result)||result.organizationId!=='paanagam'||result.outletId!=='branch_valayapatty')return Object.freeze({ok:false,status:403});
  return result;
 };
}
export async function createCandidateRuntime(env=process.env){
 if(env.PAANAGAM_SUPABASE_CANDIDATE!=='1')throw Error('Explicit candidate mode required');
 const resolved=resolveSupabaseConfig(env);
 const URL=resolved.supabaseUrl;
 const publishable=env.SUPABASE_PUBLISHABLE_KEY;
 if(!isValidPublishableKey(publishable,resolved.mode))throw Error('Missing publishable key');
 const uri=resolved.mode==='staging'?resolved.databaseUrl:env.PBOS_SUPABASE_DATABASE_URL;
 if(!uri)throw Error('Dedicated database URL and verified TLS CA required');
 const key=env.PBOS_OWNER_BROKER_KEY_HEX;
 if(!/^[a-f0-9]{64}$/.test(key??''))throw Error('Missing dedicated broker key');
 const dbConfig=validateDatabaseTarget(uri,env,resolved.mode);
 const pool=new pg.Pool({...dbConfig,max:3,connectionTimeoutMillis:5000,statement_timeout:10000});
 const targetRole=resolved.mode==='staging'?dbConfig.user:expectedRole;
 try{
  const check=await pool.query("select current_user as role,rolsuper,rolbypassrls,has_schema_privilege(current_user,'pbos','USAGE') as own_scope,has_schema_privilege(current_user,'pos','USAGE') as other_scope,has_function_privilege(current_user,'pbos.resolve_active_membership(uuid,uuid,text,text,text)','EXECUTE') as raw_access,has_function_privilege(current_user,'pbos.verify_opening_owner(uuid,uuid,bigint,bytea)','EXECUTE') as resolver,rolcreaterole,rolcreatedb,rolreplication from pg_roles where rolname=current_user");
  const s=check.rows[0];
  if(!s||s.role!==targetRole||s.rolsuper||s.rolbypassrls||!s.own_scope||s.other_scope||s.raw_access||s.rolcreaterole||s.rolcreatedb||s.rolreplication||!s.resolver)throw Error('Dedicated app-scoped database role not ready');
  const scope=await pool.query("select organization_id,outlet_id,opening_mode from pbos.opening_scope where organization_id=$1 and outlet_id=$2",['paanagam','branch_valayapatty']);
  if(scope.rows.length!==1||scope.rows[0].opening_mode!=='FRESH_START')throw Error('Approved opening scope missing');
  const authClient=createClient(URL,publishable,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const verifyClaims=createVerifiedAuthAdapter(authClient);
  const query=(sql,params)=>pool.query(sql,params);
  const lookupFor=aal=>async(uid,sid,exp)=>{
   const deadline=Math.min(exp,Math.floor(Date.now()/1000)+20);
   const message=['v1','pbos','paanagam','branch_valayapatty',aal,uid.toLowerCase(),sid.toLowerCase(),deadline].join(':');
   const proof=createHmac('sha256',Buffer.from(key,'hex')).update(message).digest();
   const sql=aal==='aal1'
    ?'select pbos.verify_single_factor_owner($1,$2,$3,$4) as role'
    :'select pbos.verify_opening_owner($1,$2,$3,$4) as role';
   const result=await query(sql,[uid,sid,deadline,proof]);
   return result.rows[0]?.role;
  };
  const verifyOwnerGoogle=async token=>{
   const result=await verifyClaims(token);
   const c=result.data?.claims;
   const providers=c?.app_metadata?.providers;
   if(!Array.isArray(providers)||!providers.includes('google')||
      !providers.every(provider=>['email','google'].includes(provider))||!Array.isArray(c.amr)||
      !c.amr.some(entry=>entry?.method==='oauth')||
      !c.amr.every(entry=>['oauth','totp'].includes(entry?.method)))return {error:true};
   return result;
  };
  const authorize=createOwnerOnlyAuthorization(createSupabaseMembershipGuard({verifyClaims:verifyOwnerGoogle,query,ownerLookup:lookupFor('aal2'),singleFactorLookup:lookupFor('aal1'),expectedIssuer:resolved.authIssuer}));
  const googleProof=await preparePbosGoogleProofRuntime({env,query,verifyClaims,publishable,key});
  return {pool,query,verifyClaims,authorize,publishable,supabaseUrl:URL,authIssuer:resolved.authIssuer,mode:resolved.mode,googleProof,canEnroll:await prepareEnrollment({query,verifyClaims,key}),scope:{organizationId:'paanagam',outletId:'branch_valayapatty'}};
 }catch(e){await pool.end();throw e;}
}
