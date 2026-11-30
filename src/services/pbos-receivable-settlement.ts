import crypto from 'node:crypto';
import {buildReceivableSettlementJournal} from '../domain/pos/engines/accountingEngine.ts';
import {PBOS_FIRESTORE_COLLECTIONS as C,PbosPersistenceError,type PbosPersistenceAdapter} from './pbos-firestore-store.ts';
import {assertFinanceScope,sameScope,type FinanceContext} from './pbos-finance-scope.ts';

/** Internal settlement for explicitly authorized, posted credit bills only.
 * Cash and bank settlement require separate drawer/bank attribution integration. */
export async function settleDigitalReceivable(a:PbosPersistenceAdapter,c:FinanceContext,input:{
 billId:string;customerId:string;settlementId:string;amountPaise:number;method:'UPI'|'CARD'|'ONLINE'
}){
 assertFinanceScope(c,['owner','accountant']);
 const fail=(code:string,message:string):never=>{throw new PbosPersistenceError(code,message,409);};
 if(!input||![input.billId,input.customerId,input.settlementId].every(v=>typeof v==='string'&&/^[a-zA-Z0-9_.:-]{1,128}$/.test(v))||!Number.isSafeInteger(input.amountPaise)||input.amountPaise<=0||!['UPI','CARD','ONLINE'].includes(input.method))fail('INVALID_SETTLEMENT','Valid digital settlement details required.');
 const id='receivable_'+crypto.createHash('sha256').update(JSON.stringify([c.orgId,c.outletId,input.billId,input.settlementId])).digest('hex');
 const fingerprint=crypto.createHash('sha256').update(JSON.stringify([input.customerId,input.amountPaise,input.method])).digest('hex');
 return a.runTransaction(async tx=>{
  const bill=await tx.get<any>(C.bills,input.billId);
  if(!bill||!sameScope(bill,c)||bill.billId!==input.billId||bill.creditAuthorization?.customerId!==input.customerId||bill.creditAuthorization?.status!=='APPROVED')return fail('CREDIT_SCOPE_DENIED','Approved scoped credit bill required.');
  const prior=await tx.get<any>(C.idempotency,id);
  if(prior){if(!sameScope(prior,c)||prior.fingerprint!==fingerprint)return fail('SETTLEMENT_CONFLICT','Settlement key already used with different details.');}
  if(bill.paymentStatus!=='credit'&&bill.paymentStatus!=='partial'&&!(bill.paymentStatus==='pending'&&bill.commercialSale?.paymentStatus==='CREDIT'))return fail('CREDIT_STATE_CONFLICT','Bill is not open for credit settlement.');
  const outstanding=bill.outstandingPaise;
  if(!Number.isSafeInteger(outstanding)||outstanding<0||(!prior&&outstanding<input.amountPaise))return fail('INVALID_OUTSTANDING','Settlement exceeds outstanding balance.');
  const source=await tx.get<any>(C.journalEntries,bill.creditAuthorization.journalId);
  if(!source||!sameScope(source,c)||source.referenceId!==bill.billNumber||!Array.isArray(source.lines)||!source.lines.some((l:any)=>l.accountCode==='1100'&&Number.isSafeInteger(l.debitPaise)&&l.debitPaise>=outstanding))return fail('CREDIT_JOURNAL_REQUIRED','Posted receivable journal required.');
  let debit=0n,credit=0n,original=0n;
  for(const l of source.lines){
   if(!Number.isSafeInteger(l.debitPaise)||!Number.isSafeInteger(l.creditPaise)||l.debitPaise<0||l.creditPaise<0||(l.debitPaise>0&&l.creditPaise>0))return fail('CREDIT_JOURNAL_INVALID','Invalid source journal legs.');
   debit+=BigInt(l.debitPaise);credit+=BigInt(l.creditPaise);
   if(l.accountCode==='1100')original+=BigInt(l.debitPaise)-BigInt(l.creditPaise);
  }
  if(debit<=0n||debit!==credit)return fail('CREDIT_JOURNAL_INVALID','Source journal must balance.');
  const settlements=(await tx.list<any>(C.idempotency,{field:'billId',value:input.billId})).filter(r=>sameScope(r.data,c)&&r.id.startsWith('receivable_'));
  let settled=0n;
  for(const r of settlements){
   if(r.data.customerId!==input.customerId||!Number.isSafeInteger(r.data.amountPaise)||r.data.amountPaise<=0)return fail('CREDIT_RECONCILIATION_REQUIRED','Invalid prior settlement.');
   const j=await tx.get<any>(C.journalEntries,r.id);
   if(!j||!sameScope(j,c)||j.referenceId!==input.billId||!Array.isArray(j.lines)||!isExactDigitalSettlementJournal(j,r.data.amountPaise))return fail('CREDIT_RECONCILIATION_REQUIRED','Prior settlement journal missing or inconsistent.');
   settled+=BigInt(r.data.amountPaise);
  }
  if(original-settled!==BigInt(outstanding))return fail('CREDIT_RECONCILIATION_REQUIRED','Outstanding balance differs from posted receivables.');
  if(prior)return prior;
  const now=new Date().toISOString();
  const journal={...buildReceivableSettlementJournal({saleId:input.billId,settlementId:id,branchId:c.outletId,postedBy:c.uid,eventDate:now,method:input.method,amountPaise:input.amountPaise,outstandingPaise:outstanding}),id,orgId:c.orgId,outletId:c.outletId};
  const record={id,fingerprint,orgId:c.orgId,outletId:c.outletId,billId:input.billId,customerId:input.customerId,amountPaise:input.amountPaise,method:input.method,outstandingPaise:outstanding-input.amountPaise,createdAt:now,journalId:id};
  tx.create(C.journalEntries,id,journal);
  tx.create(C.idempotency,id,record);
  tx.set(C.bills,input.billId,{...bill,outstandingPaise:record.outstandingPaise,creditSettlementStatus:record.outstandingPaise===0?'SETTLED':'PARTIAL',creditCollectedPaise:Number(settled)+input.amountPaise,creditSettledAt:record.outstandingPaise===0?now:null});
  return record;
 });
}

export function isExactDigitalSettlementJournal(j:any,amount:number):boolean {
 if(!Number.isSafeInteger(amount)||amount<=0||!Array.isArray(j?.lines)||j.lines.length!==2)return false;
 return j.totalDebitPaise===amount&&j.totalCreditPaise===amount&&j.lines.some((l:any)=>l.accountCode==='1100'&&l.debitPaise===0&&l.creditPaise===amount)&&j.lines.some((l:any)=>l.accountCode==='1040'&&l.debitPaise===amount&&l.creditPaise===0);
}
