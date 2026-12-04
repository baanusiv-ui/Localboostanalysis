import crypto from 'node:crypto';
import { PBOS_FIRESTORE_COLLECTIONS as C, PbosPersistenceError, type PbosPersistenceAdapter, type PbosTransactionContext } from './pbos-firestore-store.ts';
import type { PbosBillRecord, PbosReviewSentimentRecord } from './pbos-internal-workflows.ts';

// Telemetry only; bills and reviews remain the authoritative records.
const ENGAGEMENT = 'pbosReceiptEngagement';
const DAY = 86400000;
const ANONYMOUS = crypto.createHash('sha256').update('anonymous').digest('hex').slice(0,16);
type Scope = {orgId:number;outletId:string};
type Event = Scope & {billId:string; scannedAt?:string; reviewLinkClickedAt?:string};
type ReceiptReview = PbosReviewSentimentRecord & Scope & {receiptBillId:string};
function invalid(message:string){return new PbosPersistenceError('INVALID_RECEIPT_ENGAGEMENT',message,422);}
function scoped(b: {orgId?:number;outletId:string},s:Scope){return b.orgId===s.orgId && b.outletId===s.outletId;}
function eventId(b: PbosBillRecord){return crypto.createHash('sha256').update(JSON.stringify([b.orgId,b.outletId,b.billId])).digest('hex');}
async function resolveBill(tx:PbosTransactionContext, token:string, now:number){
  if(!/^[a-f0-9]{32}$/i.test(token))return null;
  const matches=await tx.list<PbosBillRecord>(C.bills,{field:'receiptToken',value:token});
  if(matches.length!==1)return null;
  const bill=matches[0].data;
  const issued=Date.parse(bill.createdAt);
  if(!Number.isSafeInteger(bill.orgId)||Number(bill.orgId)<=0||!bill.outletId||!bill.billId||bill.paymentStatus!=='confirmed'||!Number.isFinite(issued)||issued>now||now-issued>90*DAY)return null;
  return bill as PbosBillRecord & Scope;
}
export function receiptReviewUrl(scope:Scope,env:NodeJS.ProcessEnv=process.env):string|null{
  if(env.PBOS_RECEIPT_REVIEW_ORG_ID!==String(scope.orgId)||env.PBOS_RECEIPT_REVIEW_OUTLET_ID!==scope.outletId)return null;
  try{
    const url=new URL(env.PBOS_RECEIPT_GOOGLE_REVIEW_URL||'');
    if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash)return null;
    if(url.hostname==='g.page'&&/^\/[A-Za-z0-9_-]+\/review\/?$/.test(url.pathname))return url.toString();
    if(url.hostname==='search.google.com'&&url.pathname==='/local/writereview'&&url.searchParams.get('placeid'))return url.toString();
    return null;
  }catch{return null;}
}
export async function getReceiptEngagementOptions(adapter:PbosPersistenceAdapter,token:string,now=Date.now()){
  return adapter.runTransaction(async tx=>{
    const bill=await resolveBill(tx,token,now);
    return bill?{feedbackAvailable:true,googleReviewUrl:receiptReviewUrl(bill),paymentOnlineEnabled:false,loyaltyRegistrationEnabled:false}:null;
  });
}
export async function recordReceiptEngagement(adapter:PbosPersistenceAdapter,token:string,event:unknown,now=Date.now()){
  if(event!=='scan'&&event!=='review_link_click')throw invalid('Unsupported receipt event.');
  return adapter.runTransaction(async tx=>{
    const bill=await resolveBill(tx,token,now);if(!bill)return null;
    if(event==='review_link_click'&&!receiptReviewUrl(bill))throw invalid('Google review link is not configured.');
    const id=eventId(bill),previous=await tx.get<Event>(ENGAGEMENT,id);
    const key=event==='scan'?'scannedAt':'reviewLinkClickedAt';
    if(previous?.[key])return {recorded:false};
    tx.set(ENGAGEMENT,id,{...previous,orgId:bill.orgId,outletId:bill.outletId,billId:bill.billId,[key]:new Date(now).toISOString()});
    return {recorded:true};
  });
}
export async function submitReceiptFeedback(adapter:PbosPersistenceAdapter,token:string,rating:unknown,comment:unknown,now=Date.now()){
  if(typeof rating!=='number'||!Number.isInteger(rating)||rating<1||rating>5)throw invalid('Rating must be an integer from 1 to 5.');
  if(comment!==undefined&&(typeof comment!=='string'||comment.length>1500))throw invalid('Feedback must be at most 1500 characters.');
  const reviewText=typeof comment==='string'?comment.trim():'';
  return adapter.runTransaction(async tx=>{
    const bill=await resolveBill(tx,token,now);if(!bill)return null;
    const id='receipt_'+eventId(bill);
    const previous=await tx.get<ReceiptReview>(C.reviews,id);
    if(previous)return {recorded:false};
    const sentiment=rating>=4?'positive':rating===3?'neutral':'negative';
    const themes:string[]=[];
    if(/coffee|taste|food|காபி|சுவை|உணவு/i.test(reviewText))themes.push('taste_quality');
    if(/slow|wait|delay|தாமதம்|காத்த/i.test(reviewText))themes.push('service_speed');
    if(/clean|hygiene|சுத்தம்/i.test(reviewText))themes.push('ambience_hygiene');
    if(/price|value|விலை/i.test(reviewText))themes.push('value_pricing');
    if(/staff|rude|ஊழியர்/i.test(reviewText))themes.push('staff_behaviour');
    const review:ReceiptReview={reviewId:id,receiptBillId:bill.billId,orgId:bill.orgId,outletId:bill.outletId,source:'qr_feedback',authorName:'Guest',rating,reviewText,sentiment,sentimentScore:rating>=4?0.85:rating===3?0.5:0.18,themes:themes.length?themes:['general_experience'],requiresEscalation:rating<=2,suggestedReplyEn:'Thank you for your feedback.',suggestedReplyTa:'உங்கள் கருத்திற்கு நன்றி.',analyzedBy:'deterministic_fallback',analyzedAt:new Date(now).toISOString()};
    tx.create(C.reviews,id,review);
    return {recorded:true};
  });
}
export async function getReceiptRetentionIntelligence(adapter:PbosPersistenceAdapter,scope:Scope,range:{from?:string;to?:string},now=Date.now()){
  if(!Number.isSafeInteger(scope.orgId)||scope.orgId<=0||!scope.outletId)throw invalid('Verified scope required.');
  const to=range.to===undefined?now:Date.parse(range.to);
  const from=range.from===undefined?to-30*DAY:Date.parse(range.from);
  if(!Number.isFinite(from)||!Number.isFinite(to)||from>=to||to>now||to-from>366*DAY)throw invalid('Invalid reporting window (maximum 366 days).');
  const [billRows,eventRows,reviewRows]=await Promise.all([
    adapter.queryDocs<PbosBillRecord>(C.bills,{field:'orgId',value:scope.orgId}),
    adapter.queryDocs<Event>(ENGAGEMENT,{field:'orgId',value:scope.orgId}),
    adapter.queryDocs<ReceiptReview>(C.reviews,{field:'orgId',value:scope.orgId})
  ]);
  const all=billRows.map(r=>r.data).filter(b=>scoped(b,scope)&&b.paymentStatus==='confirmed'&&Date.parse(b.createdAt)<to);
  const bills=all.filter(b=>Date.parse(b.createdAt)>=from);
  const ids=new Set(bills.map(b=>b.billId));
  const events=eventRows.map(r=>r.data).filter(e=>scoped(e,scope)&&ids.has(e.billId));
  const inWindow=(v?:string)=>Boolean(v&&Date.parse(v)>=from&&Date.parse(v)<to);
  const scans=events.filter(e=>inWindow(e.scannedAt)).length;
  const clicks=events.filter(e=>inWindow(e.reviewLinkClickedAt)).length;
  const reviews=reviewRows.map(r=>r.data).filter(r=>scoped(r,scope)&&r.source==='qr_feedback'&&ids.has(r.receiptBillId)&&inWindow(r.analyzedAt)&&Number.isInteger(r.rating)&&r.rating>=1&&r.rating<=5);
  const history=new Map<string,{count:number;last:number}>();
  for(const b of all){
    if(!b.customerPhoneHash||b.customerPhoneHash===ANONYMOUS)continue;
    const time=Date.parse(b.createdAt),old=history.get(b.customerPhoneHash);
    history.set(b.customerPhoneHash,{count:(old?.count||0)+1,last:Math.max(old?.last||0,time)});
  }
  const periodCustomers=new Set(bills.filter(b=>b.customerPhoneHash&&b.customerPhoneHash!==ANONYMOUS).map(b=>b.customerPhoneHash));
  const repeat=[...periodCustomers].filter(key=>(history.get(key)?.count||0)>1).length;
  const inactive=Array.from(history.values()).filter(h=>to-h.last>=28*DAY).length;
  const pct=(n:number,d:number)=>d?Math.round(n/d*10000)/100:null;
  return {from:new Date(from).toISOString(),to:new Date(to).toISOString(),basis:'confirmed_bill_cohort',confirmedBills:bills.length,uniqueReceiptScans:scans,scanConversionPct:pct(scans,bills.length),feedbackCount:reviews.length,feedbackResponsePct:pct(reviews.length,bills.length),averageRating:reviews.length?Math.round(reviews.reduce((n,r)=>n+r.rating,0)/reviews.length*100)/100:null,googleReviewLinkClicks:clicks,verifiedGoogleReviews:null,complaintsRequiringAttention:reviews.filter(r=>r.requiresEscalation).length,identifiedCustomers:periodCustomers.size,repeatCustomers:repeat,repeatPurchasePct:pct(repeat,periodCustomers.size),inactive28DayCustomers:inactive,winBackEligibleCustomers:null,recoveredRevenuePaise:null,marketingDispatchEnabled:false};
}
