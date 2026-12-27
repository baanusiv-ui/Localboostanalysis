import {reviewLocation} from './review-cohort-evidence.mjs';
export const reviewLinkId='gbp-review-link:10795263805288867929';
export const expectedReviewUri='https://search.google.com/local/writereview?placeid=ChIJSxQTxr_LqzsRr0DC1fhhotQ';
export const requestChannels=['counter','receipt','whatsapp'];
export const requestStatuses=/** @type {const} */ (['pending','delivered','failed','cancelled']);
export const requestPeriodId=w=>'review-requests:'+w.startDate+':'+w.endDate;
const day=86400000;
const time=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)?Date.parse(v):NaN;
const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=100000;
const linkUnknown=state=>({state,reviewUri:null,observedAt:null});
export function evaluateReviewLink(raw,now=Date.now()){
 if(raw===null)return linkUnknown('missing');
 if(!raw||raw.schemaVersion!==1||raw.documentId!==reviewLinkId||raw.locationId!==reviewLocation||raw.provider!=='google_business_profile'||raw.source!=='windsor_ai_verified_read'||raw.syncMode!=='manual_import'||raw.reviewUri!==expectedReviewUri)return linkUnknown('invalid');
 const observed=time(raw.observedAt);
 if(!Number.isFinite(observed)||observed>now+60000)return linkUnknown('invalid');
 if(raw.voiceOfMerchant!==true)return linkUnknown('unverified');
 if(now-observed>30*day)return linkUnknown('stale');
 return {state:'reported',reviewUri:expectedReviewUri,observedAt:new Date(observed).toISOString()};
}
export const requestUnknown=state=>({state,observedAt:null,channels:null,totalRequests:null});
export function evaluateRequestPeriod(raw,window,now=Date.now()){
 if(raw===null)return requestUnknown('missing');
 if(!raw||raw.schemaVersion!==1||raw.documentId!==requestPeriodId(window)||raw.source!=='pbos_review_request_approved_export'||raw.aggregation!=='deduplicated_request_creation_cohort'||raw.timeZone!=='Asia/Kolkata'||
 raw.syncMode!=='manual_import'||raw.startDate!==window.startDate||raw.endDate!==window.endDate||!['complete','returned_rows_only'].includes(raw.coverage))return requestUnknown('invalid');
 const observed=time(raw.observedAt),end=Date.parse(window.endDate+'T00:00:00+05:30')+day;
 if(!Number.isFinite(observed)||observed<end||observed>now+60000)return requestUnknown('invalid');
 // No attribution or delivery inference from QR impressions, downloads, clicks
 // or review volume, and no counting without an approved consent/dedup basis.
 if(raw.coverage!=='complete'||raw.consentVerified!==true||raw.stableRequestIdDedupVerified!==true||raw.crossChannelDedupVerified!==true)return requestUnknown('partial');
 if(now-observed>14*day)return requestUnknown('stale');
 if(!Array.isArray(raw.channels)||raw.channels.length!==requestChannels.length||!count(raw.totalRequests))return requestUnknown('invalid');
 const channels=[];
 for(const channel of requestChannels){
  const matches=raw.channels.filter(r=>r?.channel===channel);
  if(matches.length!==1)return requestUnknown('invalid');
  const r=matches[0];
  if(!count(r.requests)||!requestStatuses.every(k=>count(r[k]))||requestStatuses.reduce((sum,k)=>sum+r[k],0)!==r.requests)return requestUnknown('invalid');
  channels.push({channel,requests:r.requests,pending:r.pending,delivered:r.delivered,failed:r.failed,cancelled:r.cancelled});
 }
 if(channels.reduce((sum,r)=>sum+r.requests,0)!==raw.totalRequests)return requestUnknown('invalid');
 // Optional bounded, pseudonymous audit manifest. Never return request or consent IDs.
 if(Object.hasOwn(raw,'manifest')){
  if(!Array.isArray(raw.manifest)||raw.manifest.length!==raw.totalRequests)return requestUnknown('invalid');
  const ids=new Set(),seen=new Set();
  const validId=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(v);
  for(const r of raw.manifest){
   const created=time(r?.createdAt);
   if(!validId(r?.requestId)||!validId(r?.dedupeKey)||!validId(r?.consentRef)||
    ids.has(r.requestId)||seen.has(r.dedupeKey)||!requestChannels.includes(r.channel)||!requestStatuses.includes(r.status)||
    !Number.isFinite(created)||created<Date.parse(window.startDate+'T00:00:00+05:30')||created>=end)return requestUnknown('invalid');
   ids.add(r.requestId);seen.add(r.dedupeKey);
  }
  for(const row of channels)for(const status of requestStatuses){
   if(raw.manifest.filter(r=>r.channel===row.channel&&r.status===status).length!==row[status])return requestUnknown('invalid');
  }
 }
 return {state:'reported',observedAt:new Date(observed).toISOString(),channels,totalRequests:raw.totalRequests};
}
