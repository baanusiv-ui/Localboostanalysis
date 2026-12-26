import test from 'node:test';
import assert from 'node:assert/strict';
import {createPbosGoogleOptionalAuthorization} from '../supabase-runtime/google-owner-authorization.mjs';
const stamp=1800000000,uid='11111111-1111-4111-8111-111111111111',sid='22222222-2222-4222-8222-222222222222';
const request={organizationId:'paanagam',outletId:'branch_valayapatty',authorization:'Bearer header.payload.signature'};
const claims={iss:'https://dmazzhiyljwxwthkzsuv.supabase.co/auth/v1',role:'authenticated',aud:'authenticated',is_anonymous:false,sub:uid,session_id:sid,aal:'aal1',exp:stamp+600};
function fixture({mode='google_optional',claimPatch={},strict={ok:false,status:403},role='OWNER',fail=false}={}){
 let calls=0;
 const authorize=createPbosGoogleOptionalAuthorization({mode,now:()=>stamp,strictAuthorize:async()=>strict,verifyClaims:async()=>({data:{claims:{...claims,...claimPatch}}}),googleOwnerLookup:async(user,session,expiry)=>{calls++;assert.deepEqual([user,session,expiry],[uid,sid,claims.exp]);if(fail)throw Error('unavailable');return role;}});
 return {authorize,calls:()=>calls};
}
test('explicit Google optional mode retains real AAL1 and exact session broker proof',async()=>{const f=fixture();const r=await f.authorize(request);assert.equal(r.ok,true);assert.equal(r.aal,'aal1');assert.equal(r.ownerPolicy,'google_verified');assert.equal(f.calls(),1);});
test('required mode, wrong scope and strict service failure never attempt optional authorization',async()=>{
 for(const [options,input] of [[{mode:'required'},request],[{}, {...request,outletId:'ALL'}],[{strict:{ok:false,status:503}},request]]){const f=fixture(options);assert.equal((await f.authorize(input)).ok,false);assert.equal(f.calls(),0);}
});
test('existing verified strict owner remains unchanged',async()=>{const strict={ok:true,role:'OWNER',aal:'aal2'};const f=fixture({strict});assert.equal(await f.authorize(request),strict);assert.equal(f.calls(),0);});
test('missing binding, wrong role and unavailable broker fail closed',async()=>{for(const options of [{role:null},{role:'MANAGER'},{fail:true}]){const f=fixture(options);assert.equal((await f.authorize(request)).ok,false);}});
test('invalid, expired or wrong-assurance claims cannot reach broker',async()=>{for(const claimPatch of [{exp:stamp},{is_anonymous:true},{aud:'other'},{iss:'https://other.invalid'},{session_id:'invalid'},{aal:'aal2'},{nbf:stamp+1}]){const f=fixture({claimPatch});assert.equal((await f.authorize(request)).ok,false);assert.equal(f.calls(),0);}});
