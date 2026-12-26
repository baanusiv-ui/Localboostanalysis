import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {growthWindows} from '../src/services/growth-index-evidence.mjs';
import {evaluateReviewCohort,reviewDocumentId,compareReviews} from '../src/services/review-cohort-evidence.mjs';
import {createCandidateReviewRouter,readReviewComparison} from '../src/services/candidate-review-router.mjs';
import {readGrowthIndex} from '../src/services/candidate-growth-index.mjs';
const now=Date.parse('2026-12-26T12:00:00Z'),scope={organizationId:'paanagam',outletId:'branch_valayapatty'},windows=growthWindows('2026-12-23',now);
const sample=(w=windows.current,overrides={})=>({schemaVersion:1,documentId:reviewDocumentId(w),provider:'google_business_profile',locationId:'locations/10795263805288867929',source:'windsor_ai_verified_read',syncMode:'manual_import',aggregation:'original_creation_cohort',timeZone:'Asia/Kolkata',...w,observedAt:'2026-12-24T00:00:00Z',coverage:'complete',originalCreationVerified:true,stableIdDedupVerified:true,newReviews:4,repliedAsOf:2,ratingCounts:[0,0,1,1,2],firstReplyHistoryVerified:true,firstReplyDelaysMinutes:[60,120],...overrides});
test('reconciled rating distribution, as-of response rate, and verified first reply median',()=>{
 const r=evaluateReviewCohort(sample(),windows.current,now);
 assert.deepEqual(r,{state:'reported',observedAt:'2026-12-24T00:00:00.000Z',newReviews:4,repliedAsOf:2,ratingCounts:[0,0,1,1,2],responseRate:50,averageRating:4.25,medianFirstReplyMinutes:90});
 const noFirst=evaluateReviewCohort(sample(windows.current,{firstReplyHistoryVerified:false,firstReplyDelaysMinutes:null}),windows.current,now);
 assert.equal(noFirst.state,'reported');assert.equal(noFirst.medianFirstReplyMinutes,null);
});
test('empty returned rows and edited dates never create zero new reviews; complete zero has undefined denominators',()=>{
 for(const patch of [{coverage:'returned_rows_only'},{originalCreationVerified:false},{stableIdDedupVerified:false}])assert.equal(evaluateReviewCohort(sample(windows.current,patch),windows.current,now).state,'partial');
 const zero=evaluateReviewCohort(sample(windows.previous,{newReviews:0,repliedAsOf:0,ratingCounts:[0,0,0,0,0],firstReplyDelaysMinutes:[]}),windows.previous,now);
 assert.equal(zero.state,'reported');assert.equal(zero.newReviews,0);assert.equal(zero.responseRate,null);assert.equal(zero.averageRating,null);assert.equal(zero.medianFirstReplyMinutes,null);
 assert.deepEqual(compareReviews(evaluateReviewCohort(sample(),windows.current,now),zero),{countChange:4,percentChange:null});
});
test('invalid scope/period/retrieval and inconsistent aggregate fail closed; missing and stale distinct',()=>{
 for(const patch of [{locationId:'other'},{documentId:'foreign'},{observedAt:'2026-12-23T00:00:00Z'},{observedAt:'2027-01-01T00:00:00Z'},{observedAt:'2026-12-24T00:00:00'},{repliedAsOf:5},{ratingCounts:[1,2,3,4,5]},{firstReplyHistoryVerified:false},{firstReplyDelaysMinutes:[60]}])assert.equal(evaluateReviewCohort(sample(windows.current,patch),windows.current,now).state,'invalid');
 assert.equal(evaluateReviewCohort(null,windows.current,now).state,'missing');
 const older=growthWindows('2026-11-23',now).current;
 assert.equal(evaluateReviewCohort(sample(older,{observedAt:'2026-11-24T00:00:00Z'}),older,now).state,'stale');
});
test('review exact period projection strips sensitive fields and feeds same DGI review pillar only when complete',async()=>{
 const query=async(sql:string,args:unknown[])=>{
  if(!String(args[2]).startsWith('gbp-reviews:'))return {rows:[]};
  assert.match(sql,/octet_length\(body::text\)<=65536/);assert.deepEqual(args.slice(0,2),[scope.organizationId,scope.outletId]);
  const w=args[2]===reviewDocumentId(windows.current)?windows.current:windows.previous;
  const body=sample(w,w===windows.previous?{newReviews:2,repliedAsOf:1,ratingCounts:[0,0,0,0,2],firstReplyDelaysMinutes:[90]}:{});
  return {rows:[{documentId:body.documentId,body:{...body,privateReviewText:'fixture prohibited',customerId:'fixture'}}]};
 };
 const result=await readReviewComparison(query,scope,windows,now);assert.equal(result.countChange,2);assert.equal(result.percentChange,100);assert.ok(!JSON.stringify(result).includes('fixture'));
 const growth=await readGrowthIndex(query,scope,windows,now);assert.equal(growth.pillars[4].state,'reported');assert.equal(growth.pillars[4].current,4);assert.equal(growth.pillars[4].previous,2);assert.equal(growth.index,null);
});
test('review endpoint owner exact scope, no write or arbitrary period/query',async()=>{
 let aal='aal1',reads=0;
 const app=express();app.use('/reviews',createCandidateReviewRouter({scope,authorize:async()=>({ok:true,role:'OWNER',aal,...scope}),query:async()=>{reads++;return {rows:[]};}}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const addr=server.address();assert.ok(addr&&typeof addr!=='string');const url='http://127.0.0.1:'+addr.port+'/reviews';
 try{assert.equal((await fetch(url)).status,403);aal='aal2';assert.equal((await fetch(url+'?location=foreign')).status,400);assert.equal((await fetch(url+'?end=bad')).status,400);assert.equal((await fetch(url,{method:'POST'})).status,405);assert.equal(reads,0);
 const response=await(await fetch(url)).json();assert.equal(response.current.state,'missing');assert.equal(response.countChange,null);assert.equal(reads,2);}finally{server.close();}
});
