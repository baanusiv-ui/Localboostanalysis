import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {growthWindows} from '../src/services/growth-index-evidence.mjs';
import {evaluateReviewLink,evaluateRequestPeriod,expectedReviewUri,reviewLinkId,requestPeriodId,requestChannels} from '../src/services/review-request-evidence.mjs';
import {createCandidateReviewRequestRouter} from '../src/services/candidate-review-request-router.mjs';
const now=Date.parse('2026-12-26T12:00:00Z'),scope={organizationId:'paanagam',outletId:'branch_valayapatty'},window=growthWindows('2026-12-23',now).current;
const link=(overrides={})=>({schemaVersion:1,documentId:reviewLinkId,locationId:'locations/10795263805288867929',provider:'google_business_profile',source:'windsor_ai_verified_read',syncMode:'manual_import',reviewUri:expectedReviewUri,voiceOfMerchant:true,observedAt:'2026-12-25T00:00:00Z',...overrides});
const period=(overrides={})=>({schemaVersion:1,documentId:requestPeriodId(window),source:'pbos_review_request_approved_export',aggregation:'deduplicated_request_creation_cohort',syncMode:'manual_import',timeZone:'Asia/Kolkata',...window,observedAt:'2026-12-24T00:00:00Z',coverage:'complete',consentVerified:true,stableRequestIdDedupVerified:true,crossChannelDedupVerified:true,totalRequests:3,channels:requestChannels.map(channel=>({channel,requests:1,pending:0,delivered:1,failed:0,cancelled:0})),...overrides});
test('only exact fresh verified provider link allows neutral QR; no missing fallback',()=>{
 assert.deepEqual(evaluateReviewLink(link(),now),{state:'reported',reviewUri:expectedReviewUri,observedAt:'2026-12-25T00:00:00.000Z'});
 assert.equal(evaluateReviewLink(null,now).reviewUri,null);
 for(const patch of [{reviewUri:expectedReviewUri+'&tracking=1'},{locationId:'foreign'},{reviewUri:'https://evil.example'},{observedAt:'2027-01-01T00:00:00Z'}])assert.equal(evaluateReviewLink(link(patch),now).state,'invalid');
 assert.equal(evaluateReviewLink(link({voiceOfMerchant:false}),now).state,'unverified');
 assert.equal(evaluateReviewLink(link({observedAt:'2026-10-01T00:00:00Z'}),now).state,'stale');
});
test('request counts need complete consent and cross-channel dedup, status totals reconcile',()=>{
 const r=evaluateRequestPeriod(period(),window,now);assert.equal(r.state,'reported');assert.equal(r.totalRequests,3);assert.deepEqual(r.channels?.map(x=>x.delivered),[1,1,1]);
 for(const patch of [{coverage:'returned_rows_only'},{consentVerified:false},{stableRequestIdDedupVerified:false},{crossChannelDedupVerified:false}])assert.equal(evaluateRequestPeriod(period(patch),window,now).state,'partial');
 for(const patch of [{totalRequests:4},{channels:[]},{channels:requestChannels.map(channel=>({channel,requests:2,pending:0,delivered:1,failed:0,cancelled:0}))},{documentId:'foreign'},{observedAt:'2026-12-23T00:00:00Z'}])assert.equal(evaluateRequestPeriod(period(patch),window,now).state,'invalid');
 const zero=evaluateRequestPeriod(period({totalRequests:0,channels:requestChannels.map(channel=>({channel,requests:0,pending:0,delivered:0,failed:0,cancelled:0}))}),window,now);assert.equal(zero.totalRequests,0);
 assert.equal(evaluateRequestPeriod(null,window,now).totalRequests,null);
});
test('route is owner/scope gated, exact ids only and no writes or raw document leaks',async()=>{
 let aal='aal1',outletId=scope.outletId,reads:string[]=[];
 const app=express();app.use('/review-requests',createCandidateReviewRequestRouter({scope,authorize:async()=>({ok:true,role:'OWNER',aal,organizationId:scope.organizationId,outletId}),query:async(sql:string,args:unknown[])=>{
  assert.match(sql,/octet_length\(body::text\)<=8192/);assert.deepEqual(args.slice(0,2),[scope.organizationId,scope.outletId]);reads.push(String(args[2]));
  return {rows:args[2]===reviewLinkId?[{documentId:reviewLinkId,body:{...link({observedAt:new Date().toISOString()}),privateNumber:'fixture-secret'}}]:[]};
 }}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const addr=server.address();assert.ok(addr&&typeof addr!=='string');const url='http://127.0.0.1:'+addr.port+'/review-requests';
 try{assert.equal((await fetch(url)).status,403);aal='aal2';outletId='other';assert.equal((await fetch(url)).status,403);outletId=scope.outletId;assert.equal((await fetch(url+'?destination=other')).status,400);assert.equal((await fetch(url,{method:'POST'})).status,405);assert.equal(reads.length,0);
 const r=await(await fetch(url)).json();assert.equal(r.link.reviewUri,expectedReviewUri);assert.equal(r.requests.totalRequests,null);assert.ok(!JSON.stringify(r).includes('fixture-secret'));assert.deepEqual(reads,[reviewLinkId,requestPeriodId(growthWindows().current)]);
 }finally{server.close();}
});

test('optional review manifest deduplicates across channels and strips consent references',()=>{
 const manifest=requestChannels.map((channel,i)=>({channel,status:'delivered',requestId:'req'+i,dedupeKey:'key'+i,consentRef:'private'+i,createdAt:window.startDate+'T04:00:00Z'}));
 const r=evaluateRequestPeriod(period({manifest}),window,now);
 assert.equal(r.state,'reported');assert.doesNotMatch(JSON.stringify(r),/private|req0/);
 for(const patch of [{requestId:'req0'},{dedupeKey:'key0'},{status:'failed'},{consentRef:null},{createdAt:'2020-01-01T00:00:00Z'}]){
  assert.equal(evaluateRequestPeriod(period({manifest:[manifest[0],{...manifest[1],...patch},manifest[2]]}),window,now).state,'invalid');
 }
});
