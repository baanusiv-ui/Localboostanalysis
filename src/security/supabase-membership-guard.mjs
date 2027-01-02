// Candidate-only authorization adapter. No Firebase/live routing change.
// verifyClaims must be a trusted server adapter to supabase.auth.getClaims(token).
// query must be a parameterized database connection with only approved app privileges.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const scopeOk=value=>typeof value==='string'&&value.length>0&&value.length<=128&&value.trim()===value;
const defaultIssuer='https://dmazzhiyljwxwthkzsuv.supabase.co/auth/v1';
const allowedRoles=new Set(["OWNER","MANAGER","OPERATOR","VIEWER"]);
const privilegedRoles=new Set(["OWNER","MANAGER","OPERATOR"]);
const denied=()=>Object.freeze({ok:false,status:403});
const unavailable=()=>Object.freeze({ok:false,status:503});
export function createSupabaseMembershipGuard({verifyClaims,query,ownerLookup,singleFactorLookup,expectedIssuer=defaultIssuer,now=()=>Math.floor(Date.now()/1000)}){
 if(typeof verifyClaims!=='function'||typeof query!=='function')throw new TypeError('Trusted verifier and query are required');
 return async function authorize({authorization,organizationId,outletId}={}){
  if(typeof authorization!=='string'||authorization.length>16384||!scopeOk(organizationId)||!scopeOk(outletId)||outletId==='ALL'||organizationId==='ALL')return denied();
  const match=/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(authorization);
  if(!match)return denied();
  let c;
  try{
   const {data,error}=await verifyClaims(match[1]);
   if(error||!data?.claims)return denied();
   c=data.claims;
  }catch{return unavailable();}
  if(c.iss!==expectedIssuer||c.role!=='authenticated'||c.is_anonymous===true||
     !(c.aud==='authenticated'||(Array.isArray(c.aud)&&c.aud.includes('authenticated')))||
     !Number.isSafeInteger(c.exp)||c.exp<=now()||
     (c.nbf!==undefined&&(!Number.isSafeInteger(c.nbf)||c.nbf>now()))||
     typeof c.sub!=='string'||!UUID.test(c.sub)||
     typeof c.session_id!=='string'||!UUID.test(c.session_id)||
     !['aal1','aal2'].includes(c.aal))return denied();
  try{
   if(ownerLookup){
    if(organizationId!=='paanagam'||outletId!=='branch_valayapatty')return denied();
    const single=c.aal==='aal1';
    if(single){
     // Exclude recovery, anonymous, magic link and other non-login sessions.
     const methods=c.amr;
     if(typeof singleFactorLookup!=='function'||c.is_anonymous!==false||
        !Array.isArray(methods)||methods.length!==1||
        !['password','oauth'].includes(methods[0]?.method))return denied();
    }
    const lookup=single?singleFactorLookup:ownerLookup;
    const role=await lookup(c.sub,c.session_id,c.exp);
    if(c.exp<=now())return denied();
    if(role!=='OWNER')return denied();
    return Object.freeze({ok:true,userId:c.sub,organizationId,outletId,role,aal:c.aal,...(single?{singleFactorVerified:true}:{})});
   }
   const result=await query('select pbos.resolve_active_membership($1::uuid,$2::uuid,$3::text,$4::text,$5::text) as role',[c.sub,c.session_id,organizationId,outletId,c.aal]);
   const role=result?.rows?.length===1?result.rows[0]?.role:null;
   if(!allowedRoles.has(role)||(privilegedRoles.has(role)&&c.aal!=='aal2'))return denied();
   return Object.freeze({ok:true,userId:c.sub,organizationId,outletId,role,aal:c.aal});
  }catch{return unavailable();}
 };
}
