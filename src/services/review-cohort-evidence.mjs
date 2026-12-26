// Only comparable, attested original-creation cohorts are eligible; provider
// export createTime can reflect later edits. No customer IDs/text are projected.
export const reviewProvider='google_business_profile';
export const reviewLocation='locations/10795263805288867929';
export const reviewDocumentId=window=>'gbp-reviews:10795263805288867929:'+window.startDate+':'+window.endDate;
const day=86400000;
const boundedCount=n=>Number.isSafeInteger(n)&&n>=0&&n<=5000;
export const unknownReview=state=>({state,observedAt:null,newReviews:null,repliedAsOf:null,ratingCounts:null,responseRate:null,averageRating:null,medianFirstReplyMinutes:null});
export function evaluateReviewCohort(raw,window,now=Date.now()){
 if(raw===null)return unknownReview('missing');
 if(!raw||raw.schemaVersion!==1||raw.documentId!==reviewDocumentId(window)||raw.provider!==reviewProvider||raw.locationId!==reviewLocation||
 raw.source!=='windsor_ai_verified_read'||raw.syncMode!=='manual_import'||raw.aggregation!=='original_creation_cohort'||raw.timeZone!=='Asia/Kolkata'||
 raw.startDate!==window.startDate||raw.endDate!==window.endDate||!['complete','returned_rows_only'].includes(raw.coverage))return unknownReview('invalid');
 const observed=typeof raw.observedAt==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(raw.observedAt)?Date.parse(raw.observedAt):NaN;
 const end=Date.parse(window.endDate+'T00:00:00+05:30')+day;
 if(!Number.isFinite(observed)||observed<end||observed>now+60000)return unknownReview('invalid');
 // Explicit coverage + historical dedup attestation are required, not merely a
 // successful API call, empty export, updateTime, or current listing ownership.
 if(raw.coverage!=='complete'||raw.originalCreationVerified!==true||raw.stableIdDedupVerified!==true)return unknownReview('partial');
 if(now-observed>14*day)return unknownReview('stale');
 const n=raw.newReviews,r=raw.repliedAsOf,ratings=raw.ratingCounts;
 if(!boundedCount(n)||!boundedCount(r)||r>n||!Array.isArray(ratings)||ratings.length!==5||!ratings.every(boundedCount)||ratings.reduce((a,b)=>a+b,0)!==n)return unknownReview('invalid');
 let median=null;
 if(raw.firstReplyDelaysMinutes!==null){
  const delays=raw.firstReplyDelaysMinutes;
  if(raw.firstReplyHistoryVerified!==true||!Array.isArray(delays)||delays.length!==r||!delays.every(v=>Number.isSafeInteger(v)&&v>=0&&v<=10*365*24*60))return unknownReview('invalid');
  const sorted=[...delays].sort((a,b)=>a-b);
  if(sorted.length)median=(sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.floor(sorted.length/2)])/2;
 }
 return {state:'reported',observedAt:new Date(observed).toISOString(),newReviews:n,repliedAsOf:r,ratingCounts:ratings,
  responseRate:n?100*r/n:null,averageRating:n?ratings.reduce((sum,v,i)=>sum+v*(i+1),0)/n:null,medianFirstReplyMinutes:median};
}
export function compareReviews(current,previous){
 if(current.state!=='reported'||previous.state!=='reported')return {countChange:null,percentChange:null};
 const countChange=current.newReviews-previous.newReviews;
 return {countChange,percentChange:previous.newReviews===0?null:100*countChange/previous.newReviews};
}
