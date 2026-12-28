// Source-only guard for future PBOS durable approval/claim adapter.
// The result is eligibility for review of a claim, NOT a sending permission.
// No live transport, credential access, contact creation or preference writes.
import {canonicalMetaContact} from '../lib/wacrm-contact-identity.ts';
import {createHash} from 'node:crypto';

type Scope={organisationId:number;restaurantId:number;wabaId:string;phoneNumberId:string;recipient:string};
type Purpose='customer_reply'|'marketing';
export type ReviewedAction=Scope & {purpose:Purpose;actionId:string;contentDigest:string;templateId:string|null;sourceEventId:string|null;expiresAt:number};
export type VerifiedPreference=Scope & {
 source:'verified_existing_preference';evidenceId:string;version:number;purpose:Purpose;state:'granted'|'revoked';
 observedAt:number;expiresAt:number|null;
};
type Approval={actor:string;digest:string;expiresAt:number};
type Gate={releaseEnabled:boolean;bindingVerified:boolean;sharedRoutingVerified:boolean;consentSetComplete:boolean};
const hex=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
const validScope=(a:Scope)=>Number.isSafeInteger(a.organisationId)&&a.organisationId>0&&Number.isSafeInteger(a.restaurantId)&&a.restaurantId>0&&
 /^\d+$/.test(a.wabaId)&&/^\d+$/.test(a.phoneNumberId)&&canonicalMetaContact(a.recipient)===a.recipient;
const sameScope=(a:Scope,b:Scope)=>a.organisationId===b.organisationId&&a.restaurantId===b.restaurantId&&a.wabaId===b.wabaId&&a.phoneNumberId===b.phoneNumberId&&a.recipient===b.recipient;
export function reviewedActionDigest(a:ReviewedAction,p:VerifiedPreference){
 return createHash('sha256').update(JSON.stringify(['PBOS_SEND_CLAIM_V1',a.organisationId,a.restaurantId,a.wabaId,a.phoneNumberId,a.recipient,a.purpose,a.actionId,a.contentDigest,a.templateId,a.sourceEventId,a.expiresAt,p.evidenceId,p.version])).digest('hex');
}
export function assessPbosSendClaim(a:ReviewedAction,preferences:readonly VerifiedPreference[],approval:Approval|undefined,gates:Gate,now:number){
 const denied=(reason:string)=>({state:'blocked' as const,reason,sendEnabled:false as const});
 if(!gates.releaseEnabled||!gates.bindingVerified||!gates.sharedRoutingVerified||!gates.consentSetComplete)return denied('RELEASE_OR_EVIDENCE_HELD');
 if(!validScope(a)||!['customer_reply','marketing'].includes(a.purpose)||!uuid(a.actionId)||!hex(a.contentDigest)||
  !Number.isSafeInteger(now)||!Number.isSafeInteger(a.expiresAt)||a.expiresAt<=now)return denied('INVALID_OR_EXPIRED_ACTION');
 // Require an approved template for marketing. Customer replies require exact
 // signed event evidence, not a claimed service window or purchase record.
 if(a.purpose==='marketing'&&(!a.templateId||!/^\d+$/.test(a.templateId)))return denied('TEMPLATE_REQUIRED');
 if(a.purpose==='customer_reply'&&!hex(a.sourceEventId))return denied('SIGNED_EVENT_REQUIRED');
 if(!Array.isArray(preferences)||preferences.some(p=>!sameScope(a,p)||p.source!=='verified_existing_preference'||!hex(p.evidenceId)||
   !Number.isSafeInteger(p.version)||p.version<1||!Number.isSafeInteger(p.observedAt)||p.observedAt>now||
   (p.expiresAt!==null&&!Number.isSafeInteger(p.expiresAt))||!['granted','revoked'].includes(p.state)||!['customer_reply','marketing'].includes(p.purpose)))return denied('PREFERENCE_EVIDENCE_INVALID');
 // A verified opt-out blocks all actions; never infer marketing permission
 // from a receipt, incoming message, or previous service consent.
 if(preferences.some(p=>p.state==='revoked'))return denied('OPT_OUT');
 const matching=preferences.filter(p=>p.purpose===a.purpose);
 if(matching.length!==1)return denied('CONSENT_UNVERIFIED_OR_AMBIGUOUS');
 const p=matching[0];
 if(p.expiresAt!==null&&p.expiresAt<=now)return denied('CONSENT_EXPIRED');
 const digest=reviewedActionDigest(a,p);
 if(!approval||!uuid(approval.actor)||approval.digest!==digest||!Number.isSafeInteger(approval.expiresAt)||approval.expiresAt<=now)return denied('OWNER_APPROVAL_MISSING_OR_STALE');
 return {state:'eligible_for_durable_claim_review' as const,digest,sendEnabled:false as const};
}
