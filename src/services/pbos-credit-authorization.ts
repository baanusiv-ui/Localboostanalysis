import crypto from 'node:crypto';
import {PBOS_FIRESTORE_COLLECTIONS as C,PbosPersistenceError,type PbosPersistenceAdapter,type PbosTransactionContext} from './pbos-firestore-store.ts';
import {assertFinanceScope,sameScope,type FinanceContext} from './pbos-finance-scope.ts';
const key=(c:FinanceContext,customerId:string)=>'credit_policy_'+crypto.createHash('sha256').update(JSON.stringify([c.orgId,c.outletId,customerId])).digest('hex');
const fail=(message:string):never=>{throw new PbosPersistenceError('CREDIT_AUTHORIZATION_REQUIRED',message,409);};
function validateCustomer(id:string){if(typeof id!=='string'||!/^[a-zA-Z0-9_.:-]{1,128}$/.test(id))fail('Invalid customer identifier.');}
/** Owner/accountant approval, stored in existing server settings collection. */
export async function setCustomerCreditPolicy(a:PbosPersistenceAdapter,c:FinanceContext,input:{customerId:string;limitPaise:number;enabled:boolean}){
 assertFinanceScope(c,['owner','accountant']);
 validateCustomer(input.customerId);
 if(!Number.isSafeInteger(input.limitPaise)||input.limitPaise<0||typeof input.enabled!=='boolean'||(input.enabled&&input.limitPaise===0))fail('Invalid credit policy.');
 return a.runTransaction(async tx=>{
  const id=key(c,input.customerId);
  const prior=await tx.get<any>(C.posSettings,id);
  if(prior&&(!sameScope(prior,c)||prior.customerId!==input.customerId))fail('Credit policy scope mismatch.');
  const policy={id,orgId:c.orgId,outletId:c.outletId,customerId:input.customerId,limitPaise:input.limitPaise,enabled:input.enabled,approvedBy:c.uid,updatedAt:new Date().toISOString()};
  tx.set(C.posSettings,id,policy);
  return policy;
 });
}
/** Must run inside the same transaction that creates the canonical credit bill.
 * Writes the policy document as a concurrency fence for competing credit sales.
 * Does not itself originate a bill or authorize a payment provider. */
export async function authorizeCreditExposure(tx:PbosTransactionContext,c:FinanceContext,customerId:string,newOutstandingPaise:number){
 assertFinanceScope(c,['owner','accountant']);
 validateCustomer(customerId);
 if(!Number.isSafeInteger(newOutstandingPaise)||newOutstandingPaise<=0)fail('Invalid new credit exposure.');
 const id=key(c,customerId);
 const policy=await tx.get<any>(C.posSettings,id);
 if(!policy||!sameScope(policy,c)||policy.customerId!==customerId||policy.enabled!==true||!policy.approvedBy||!Number.isSafeInteger(policy.limitPaise)||policy.limitPaise<=0)fail('Approved customer credit policy required.');
 const bills=await tx.list<any>(C.bills,{field:'outletId',value:c.outletId});
 let exposure=0n;
 for(const {data:b} of bills){
  if(!sameScope(b,c)||b.creditAuthorization?.customerId!==customerId)continue;
  if(b.creditAuthorization.status!=='APPROVED'||!Number.isSafeInteger(b.outstandingPaise)||b.outstandingPaise<0)fail('Existing customer credit requires reconciliation.');
  exposure+=BigInt(b.outstandingPaise);
 }
 if(exposure+BigInt(newOutstandingPaise)>BigInt(policy.limitPaise))fail('Customer credit limit exceeded.');
 tx.set(C.posSettings,id,{...policy,lastExposureCheckAt:new Date().toISOString()});
 return {customerId,limitPaise:policy.limitPaise,existingExposurePaise:Number(exposure),approvedBy:policy.approvedBy,policyId:id};
}
