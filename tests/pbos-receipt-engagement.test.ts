import test from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryPbosAdapter, PBOS_FIRESTORE_COLLECTIONS as C } from '../src/services/pbos-firestore-store.ts';
import { getReceiptEngagementOptions, recordReceiptEngagement, submitReceiptFeedback, getReceiptRetentionIntelligence, receiptReviewUrl } from '../src/services/pbos-receipt-engagement.ts';

const now=Date.parse('2026-12-04T05:00:00Z');
const day=86400000;
const token='a'.repeat(32);
function bill(id:string,orgId:number,outletId:string,receiptToken:string,overrides:Record<string,unknown>={}){
  return {billId:id,orgId,outletId,receiptToken,paymentStatus:'confirmed',createdAt:new Date(now-day).toISOString(),customerPhoneHash:'customer-a',...overrides};
}
test('receipt engagement is token-bound, confirmed-only, expires after 90 days, and does not expose identity',async()=>{
  const db=createInMemoryPbosAdapter();
  await db.setDoc(C.bills,'one',bill('one',1,'valayapatty',token));
  const options=await getReceiptEngagementOptions(db,token,now);
  assert.equal(options?.feedbackAvailable,true);
  assert.equal(options?.paymentOnlineEnabled,false);
  assert.equal(options?.loyaltyRegistrationEnabled,false);
  assert.equal('customerPhoneHash' in (options||{}),false);
  assert.equal(await getReceiptEngagementOptions(db,'bad',now),null);
  assert.equal(await getReceiptEngagementOptions(db,token,now+91*day),null);
  await db.setDoc(C.bills,'pending',bill('pending',1,'valayapatty','b'.repeat(32),{paymentStatus:'pending'}));
  assert.equal(await recordReceiptEngagement(db,'b'.repeat(32),'scan',now),null);
  await db.setDoc(C.bills,'duplicate',bill('duplicate',2,'valayapatty',token));
  assert.equal(await getReceiptEngagementOptions(db,token,now),null);
});
test('scan and feedback are atomic, idempotent and tenant-scoped',async()=>{
  const db=createInMemoryPbosAdapter();
  await db.setDoc(C.bills,'one',bill('one',1,'valayapatty',token));
  await db.setDoc(C.bills,'two',bill('two',2,'valayapatty','b'.repeat(32)));
  await db.setDoc(C.bills,'three',bill('three',1,'other','c'.repeat(32)));
  const scans=await Promise.all([recordReceiptEngagement(db,token,'scan',now),recordReceiptEngagement(db,token,'scan',now)]);
  assert.equal(scans.filter(s=>s?.recorded).length,1);
  await assert.rejects(()=>submitReceiptFeedback(db,token,0,'bad',now));
  await assert.rejects(()=>submitReceiptFeedback(db,token,4,'x'.repeat(1501),now));
  const feedback=await Promise.all([submitReceiptFeedback(db,token,2,'slow coffee',now),submitReceiptFeedback(db,token,2,'slow coffee',now)]);
  assert.equal(feedback.filter(s=>s?.recorded).length,1);
  await submitReceiptFeedback(db,'b'.repeat(32),5,'good',now);
  await submitReceiptFeedback(db,'c'.repeat(32),5,'good',now);
  const data=await getReceiptRetentionIntelligence(db,{orgId:1,outletId:'valayapatty'},{},now+1);
  assert.equal(data.confirmedBills,1);
  assert.equal(data.uniqueReceiptScans,1);
  assert.equal(data.feedbackCount,1);
  assert.equal(data.averageRating,2);
  assert.equal(data.complaintsRequiringAttention,1);
  assert.equal(data.verifiedGoogleReviews,null);
  assert.equal(data.recoveredRevenuePaise,null);
  assert.equal(data.marketingDispatchEnabled,false);
});
test('review link is scope-bound and rejects arbitrary redirect URLs',()=>{
  const scope={orgId:1,outletId:'valayapatty'};
  const env={PBOS_RECEIPT_REVIEW_ORG_ID:'1',PBOS_RECEIPT_REVIEW_OUTLET_ID:'valayapatty',PBOS_RECEIPT_GOOGLE_REVIEW_URL:'https://search.google.com/local/writereview?placeid=example'};
  assert.equal(receiptReviewUrl(scope,env),env.PBOS_RECEIPT_GOOGLE_REVIEW_URL);
  assert.equal(receiptReviewUrl({...scope,orgId:2},env),null);
  assert.equal(receiptReviewUrl(scope,{...env,PBOS_RECEIPT_GOOGLE_REVIEW_URL:'https://evil.example/review'}),null);
});
test('repeat and inactivity metrics derive from confirmed identified purchase history',async()=>{
  const db=createInMemoryPbosAdapter();
  await db.setDoc(C.bills,'old',bill('old',1,'valayapatty','b'.repeat(32),{createdAt:new Date(now-40*day).toISOString()}));
  await db.setDoc(C.bills,'new',bill('new',1,'valayapatty',token));
  await db.setDoc(C.bills,'inactive',bill('inactive',1,'valayapatty','c'.repeat(32),{customerPhoneHash:'customer-b',createdAt:new Date(now-35*day).toISOString()}));
  const data=await getReceiptRetentionIntelligence(db,{orgId:1,outletId:'valayapatty'},{},now);
  assert.equal(data.identifiedCustomers,1);
  assert.equal(data.repeatCustomers,1);
  assert.equal(data.repeatPurchasePct,100);
  assert.equal(data.inactive28DayCustomers,1);
  await assert.rejects(()=>getReceiptRetentionIntelligence(db,{orgId:1,outletId:'valayapatty'},{from:'invalid'},now));
});
