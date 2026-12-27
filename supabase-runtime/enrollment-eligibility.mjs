import {createGoogleOwnerStore} from './google-owner-store.mjs';

// A scoped setup decision only. Never issue app access or repurpose the AAL2 broker.
export function enrollmentEligibility({query,verifyClaims,key,now=()=>Math.floor(Date.now()/1000)}){
 const store=createGoogleOwnerStore({query,verifyClaims,key,now});
 return async authorization=>{
  const match=typeof authorization==='string'&&authorization.length<=16384&&
    /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(authorization);
  if(!match)return 403;
  try{
   const evidence=await store.loadVerifiedSession({app:'pbos',accessToken:match[1]});
   if(!evidence||evidence.session.aal!=='aal1'||evidence.session.exp<=now()||
    typeof evidence.identity.subject!=='string'||!/^\d{1,64}$/.test(evidence.identity.subject))return 403;
   return 200;
  }catch{return 503;}
 };
}
export function setupHandler(check){
 return async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(Object.keys(req.query).length)return res.status(400).json({eligible:false});
  const status=await check(req.get('authorization'));
  return res.status(status).json({eligible:status===200});
 };
}

// A missing optional read must never disable existing verified-owner sign-in.
export async function prepareEnrollment(options){
 try{
  const result=await options.query(`select coalesce(has_function_privilege(
   current_user,to_regprocedure('pbos.google_owner_evidence_v1(uuid,uuid,bigint,bytea)'),
   'EXECUTE'),false) as ready`,[]);
  if(result.rows[0]?.ready===true)return enrollmentEligibility(options);
 }catch{/* Keep setup unavailable when the prerequisite cannot be verified. */}
 return async()=>503;
}
