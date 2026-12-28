import test from 'node:test';
import assert from 'node:assert/strict';
import {assessPbosSendClaim,reviewedActionDigest,type ReviewedAction,type VerifiedPreference} from '../src/services/wacrm-send-eligibility.ts';
const now=10000;
const scope={organisationId:1,restaurantId:2,wabaId:'100',phoneNumberId:'200',recipient:'15550100001'};
const action:ReviewedAction={...scope,purpose:'marketing',actionId:'00000000-0000-0000-0000-000000000001',contentDigest:'a'.repeat(64),templateId:'123',sourceEventId:null,expiresAt:now+1000};
const pref:VerifiedPreference={...scope,source:'verified_existing_preference',purpose:'marketing',state:'granted',evidenceId:'b'.repeat(64),version:1,observedAt:now-1000,expiresAt:null};
const gates={releaseEnabled:true,bindingVerified:true,sharedRoutingVerified:true,consentSetComplete:true};
const approve=(a=action,p=pref)=>({actor:'00000000-0000-0000-0000-000000000002',digest:reviewedActionDigest(a,p),expiresAt:now+1000});
test('held or incomplete gates cannot authorize even an exact previously approved action',()=>{
 for(const gate of Object.keys(gates) as Array<keyof typeof gates>){
  const r=assessPbosSendClaim(action,[pref],approve(),{...gates,[gate]:false},now);assert.equal(r.state,'blocked');assert.equal(r.sendEnabled,false);
 }
});
test('no implied marketing consent from inbound or purchase, scope mismatch, expiry or opt-out',()=>{
 for(const preferences of [[],[{...pref,purpose:'customer_reply' as const}],[{...pref,recipient:'15550100002'}],[{...pref,state:'revoked' as const}],[{...pref,expiresAt:now}],[pref,pref],[{...pref,observedAt:now+1}]]){
  assert.equal(assessPbosSendClaim(action,preferences,approve(),gates,now).state,'blocked');
 }
});
test('approval bound to content, actor, preference revision and exact recipient; always no actual send',()=>{
 assert.equal(assessPbosSendClaim(action,[pref],approve(),gates,now).state,'eligible_for_durable_claim_review');
 assert.equal(assessPbosSendClaim(action,[pref],approve(),gates,now).sendEnabled,false);
 for(const changed of [{...action,contentDigest:'d'.repeat(64)},{...action,templateId:null},{...action,expiresAt:now},{...action,purpose:'customer_reply' as const}]){
  assert.equal(assessPbosSendClaim(changed,[pref],approve(),gates,now).state,'blocked');
 }
 assert.equal(assessPbosSendClaim(action,[{...pref,version:2}],approve(),gates,now).state,'blocked');
 assert.equal(assessPbosSendClaim(action,[pref],{...approve(),actor:''},gates,now).state,'blocked');
});
