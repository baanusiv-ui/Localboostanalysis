import crypto from 'node:crypto';
import { PBOS_FIRESTORE_COLLECTIONS as C, PbosPersistenceError, type PbosPersistenceAdapter } from './pbos-firestore-store.ts';
import { assertFinanceScope, sameScope, type FinanceContext } from './pbos-finance-scope.ts';
import { createBalancedJournalEntry } from '../domain/pos/engines/accountingEngine.ts';
import type { FixedAsset, InvestmentRecord } from '../domain/pos/types/domain.ts';

type Scoped = { orgId:number; outletId:string; journalId:string; bankAccountId:string; fingerprint:string };
export type CapitalRecord = Omit<InvestmentRecord,'ownershipPercent'|'interestRatePercent'> & Scoped & { businessDate:string; ownershipPercent:null; interestRatePercent:null };
export type AssetRecord = FixedAsset & Scoped & { createdAt:string; createdBy:string; qrPayload:string };
export interface CapitalPostingInput {
  idempotencyKey:string; kind:'OWNER_CAPITAL'|'PARTNER_CAPITAL'|'BUSINESS_LOAN'|'ASSET_PURCHASE';
  name:string; amountPaise:number; businessDate:string; bankAccountId:string;
  category?:string; usefulLifeYears?:number; depreciationMethod?:'SLM'|'WDV'; warrantyUntil?:string;
}
function fail(code:string,message:string,status=422):never { throw new PbosPersistenceError(code,message,status); }
function date(value:unknown) {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)fail('INVALID_CAPITAL_DATE','A valid business date is required.');
  return value;
}
/** Bank-funded, explicitly recorded transactions only. No opening balances or estimated returns. */
export async function postCapitalRecord(a:PbosPersistenceAdapter,c:FinanceContext,input:CapitalPostingInput) {
  assertFinanceScope(c,['owner','accountant']);
  if(!input||!['OWNER_CAPITAL','PARTNER_CAPITAL','BUSINESS_LOAN','ASSET_PURCHASE'].includes(input.kind)||typeof input.name!=='string'||!input.name.trim()||input.name.length>200||typeof input.idempotencyKey!=='string'||!/^[a-zA-Z0-9_.:-]{1,128}$/.test(input.idempotencyKey)||!Number.isSafeInteger(input.amountPaise)||input.amountPaise<=0||typeof input.bankAccountId!=='string'||!input.bankAccountId)fail('INVALID_CAPITAL_RECORD','Provide a name, bank account, stable operation key and positive integer paise.');
  const businessDate=date(input.businessDate); const asset=input.kind==='ASSET_PURCHASE';
  if(asset && (typeof input.category!=='string'||!input.category.trim()||input.category.length>120||!Number.isInteger(input.usefulLifeYears)||input.usefulLifeYears!<1||input.usefulLifeYears!>100||!['SLM','WDV'].includes(input.depreciationMethod!)))fail('INVALID_ASSET','Provide category, useful life (1–100 years) and depreciation method.');
  const warrantyUntil=asset&&input.warrantyUntil?date(input.warrantyUntil):'';
  if(warrantyUntil&&warrantyUntil<businessDate)fail('INVALID_ASSET','Warranty cannot end before acquisition.');
  const normalized={kind:input.kind,name:input.name.trim(),amountPaise:input.amountPaise,businessDate,bankAccountId:input.bankAccountId,
    category:asset?input.category!.trim():null,usefulLifeYears:asset?input.usefulLifeYears!:null,depreciationMethod:asset?input.depreciationMethod!:null,warrantyUntil};
  const id=crypto.createHash('sha256').update(JSON.stringify([c.orgId,c.outletId,input.idempotencyKey])).digest('hex');
  const fingerprint=crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
  return a.runTransaction(async tx=>{
    // One operation namespace across both record types prevents an altered retry changing its kind.
    const journalId=`capital_${id}`;
    const prior=await tx.get<any>(C.idempotency,journalId);
    if(prior){if(!sameScope(prior,c)||prior.fingerprint!==fingerprint)fail('CAPITAL_CONFLICT','Operation already posted with different details.',409);
      const row=await tx.get<CapitalRecord|AssetRecord>(asset?C.fixedAssets:C.investments,id);
      if(!row||!sameScope(row,c))fail('CAPITAL_RECONCILIATION_REQUIRED','Posted record is missing.',409);return row;}
    const bank=await tx.get<any>(C.bankAccounts,input.bankAccountId);
    if(!sameScope(bank,c))fail('BANK_ACCOUNT_NOT_FOUND','Choose a registered account at this outlet.',404);
    const createdAt=new Date().toISOString();
    const base={id,branchId:c.outletId,orgId:c.orgId,outletId:c.outletId,journalId,bankAccountId:input.bankAccountId,fingerprint,createdAt,createdBy:c.uid};
    const row:CapitalRecord|AssetRecord=asset?{...base,name:normalized.name,category:normalized.category!,qrLabel:`PBOS-ASSET-${id}`,qrPayload:`pbos:asset:${c.orgId}:${encodeURIComponent(c.outletId)}:${id}`,purchaseDate:businessDate,purchaseCostPaise:input.amountPaise,usefulLifeYears:normalized.usefulLifeYears!,depreciationMethod:normalized.depreciationMethod!,accumulatedDepreciationPaise:0,warrantyUntil,status:'OPERATIONAL'}:
      {...base,investorName:normalized.name,type:input.kind as CapitalRecord['type'],principalPaise:input.amountPaise,recoveredPaise:0,ownershipPercent:null,interestRatePercent:null,businessDate};
    const otherCode=asset?'1500':input.kind==='BUSINESS_LOAN'?'2300':'3000';
    const journal=createBalancedJournalEntry({id:journalId,branchId:c.outletId,referenceId:id,narration:`${input.kind}: ${normalized.name}`,postedBy:c.uid,lines:[
      {accountCode:asset?otherCode:'1030',accountName:asset?'Fixed assets':'Business bank account',debitPaise:input.amountPaise,creditPaise:0},
      {accountCode:asset?'1030':otherCode,accountName:asset?'Business bank account':input.kind==='BUSINESS_LOAN'?'Business loans payable':'Owner and partner capital',debitPaise:0,creditPaise:input.amountPaise}]});
    tx.create(asset?C.fixedAssets:C.investments,id,row);
    tx.create(C.journalEntries,journalId,{...journal,date:businessDate,orgId:c.orgId,outletId:c.outletId});
    tx.create(C.idempotency,journalId,{...base,fingerprint,kind:input.kind});
    tx.create(C.internalEvents,journalId,{executionId:journalId,orgId:c.orgId,outletId:c.outletId,eventType:'capital_posted',workflow:'capital_to_accounting',idempotencyKey:input.idempotencyKey,status:'completed',attempts:1,summary:'Capital register and balanced journal committed.',relatedEntityId:id,executedAt:createdAt,actorUid:c.uid,journalId,createdAt});
    return row;
  });
}
export async function getCapitalRegister(a:PbosPersistenceAdapter,c:FinanceContext) {
  assertFinanceScope(c,['owner','accountant','administrator','manager']);
  return a.runTransaction(async tx=>({scope:{orgId:c.orgId,outletId:c.outletId},
    investments:(await tx.list<CapitalRecord>(C.investments,{field:'outletId',value:c.outletId})).map(r=>r.data).filter(r=>sameScope(r,c)),
    assets:(await tx.list<AssetRecord>(C.fixedAssets,{field:'outletId',value:c.outletId})).map(r=>r.data).filter(r=>sameScope(r,c)),
    banks:(await tx.list<any>(C.bankAccounts,{field:'outletId',value:c.outletId})).map(r=>r.data).filter(r=>sameScope(r,c)).map(r=>({id:r.id,bankName:r.bankName,accountMasked:r.accountMasked}))}));
}
export type CapitalRegister=Awaited<ReturnType<typeof getCapitalRegister>>;
