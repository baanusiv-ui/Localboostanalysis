import crypto from 'node:crypto';
import { PBOS_FIRESTORE_COLLECTIONS as C, PbosPersistenceError, type PbosPersistenceAdapter } from './pbos-firestore-store.ts';
import { assertFinanceScope, sameScope, type FinanceContext } from './pbos-finance-scope.ts';
import type { CapitalRecord } from './pbos-capital-service.ts';

export interface CapitalTermsInput {
  idempotencyKey:string; recordId:string; expectedRevision:number; agreementReference:string;
  ownershipBasisPoints:number|null; interestBasisPoints:number|null;
}
export interface CapitalTermsRevision extends CapitalTermsInput {
  id:string;orgId:number;outletId:string;revision:number;approvedBy:string;createdAt:string;fingerprint:string;
}
function fail(code:string,message:string,status=422):never{throw new PbosPersistenceError(code,message,status);}
/** Agreement metadata only: never invents cash flows, portfolio ownership, interest due or ROI. */
export async function approveCapitalTerms(a:PbosPersistenceAdapter,c:FinanceContext,input:CapitalTermsInput) {
  assertFinanceScope(c,['owner','accountant']);
  const basisPoints=(v:unknown)=>v===null||(Number.isInteger(v)&&Number(v)>=0&&Number(v)<=10000);
  if(!input||typeof input.recordId!=='string'||!/^[a-f0-9]{64}$/.test(input.recordId)||typeof input.idempotencyKey!=='string'||!/^[a-zA-Z0-9_.:-]{1,128}$/.test(input.idempotencyKey)||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||input.expectedRevision===Number.MAX_SAFE_INTEGER||typeof input.agreementReference!=='string'||!input.agreementReference.trim()||input.agreementReference.length>200||!basisPoints(input.ownershipBasisPoints)||!basisPoints(input.interestBasisPoints))fail('INVALID_CAPITAL_TERMS','Provide the current revision, agreement reference and explicit basis-point values or null.');
  const normalized={recordId:input.recordId,expectedRevision:input.expectedRevision,agreementReference:input.agreementReference.trim(),ownershipBasisPoints:input.ownershipBasisPoints,interestBasisPoints:input.interestBasisPoints};
  const id=crypto.createHash('sha256').update(JSON.stringify([c.orgId,c.outletId,'terms',input.idempotencyKey])).digest('hex');
  const fingerprint=crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
  return a.runTransaction(async tx=>{
    const prior=await tx.get<CapitalTermsRevision>(C.capitalTerms,id);
    if(prior){if(!sameScope(prior,c)||prior.fingerprint!==fingerprint)fail('CAPITAL_TERMS_CONFLICT','Operation already recorded different terms.',409);return prior;}
    const record=await tx.get<CapitalRecord>(C.investments,input.recordId);
    if(!sameScope(record,c)||record!.id!==input.recordId)fail('CAPITAL_RECORD_NOT_FOUND','Funding record does not belong to this outlet.',404);
    const row=record!;const equity=['OWNER_CAPITAL','PARTNER_CAPITAL'].includes(row.type);
    if(equity?(input.ownershipBasisPoints===null||input.interestBasisPoints!==null):row.type==='BUSINESS_LOAN'?(input.ownershipBasisPoints!==null||input.interestBasisPoints===null):row.type==='RENTAL_DEPOSIT'?(input.ownershipBasisPoints!==null||input.interestBasisPoints!==null):true)fail('CAPITAL_TERMS_TYPE_MISMATCH','Equity requires a recorded share, loans require a nominal interest rate, and rental deposits require neither.');
    const current=row.termsRevision??0;
    if(!Number.isSafeInteger(current)||current!==input.expectedRevision)fail('CAPITAL_TERMS_STALE','Terms have changed. Reload the current agreement before approving a revision.',409);
    const revision=current+1;const createdAt=new Date().toISOString();
    const terms:CapitalTermsRevision={...normalized,id,idempotencyKey:input.idempotencyKey,orgId:c.orgId,outletId:c.outletId,revision,approvedBy:c.uid,createdAt,fingerprint};
    tx.set(C.investments,row.id,{...row,termsRevision:revision,agreementReference:normalized.agreementReference,
      ownershipPercent:input.ownershipBasisPoints===null?null:input.ownershipBasisPoints/100,
      interestRatePercent:input.interestBasisPoints===null?null:input.interestBasisPoints/100});
    tx.create(C.capitalTerms,id,terms);
    const eventId=`capital_terms_${id}`;
    tx.create(C.internalEvents,eventId,{executionId:eventId,orgId:c.orgId,outletId:c.outletId,eventType:'capital_terms_approved',workflow:'capital_agreement_history',idempotencyKey:input.idempotencyKey,status:'completed',attempts:1,summary:'Agreement revision recorded; no financial transaction generated.',relatedEntityId:row.id,executedAt:createdAt,actorUid:c.uid,createdAt,termsId:id,revision});
    return terms;
  });
}
