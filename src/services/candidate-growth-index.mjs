import {ownerAssurance} from '../security/owner-session.mjs';
import express from 'express';
import {growthWindows,summarizeGrowthIndex,dailyPeriod} from './growth-index-evidence.mjs';
import {validateSearchEvidence} from './candidate-search-router.mjs';
import {validateFacebookEvidence} from './candidate-provider-router.mjs';
import {readReviewComparison} from './candidate-review-router.mjs';
import {readCandidateGbpRows} from './candidate-gbp-router.mjs';

const specs={
 search:{provider:'searchconsole',account:'sc-domain:96degree.co.in',prefix:'gsc:96degree.co.in:',collection:'pbosSeoGeoReports',metric:'impressions'},
 website:{provider:'googleanalytics4',account:'558347354',prefix:'ga4:558347354:',collection:'pbosSeoGeoReports',metric:'sessions'},
 social:{provider:'facebook_organic',account:'1461618607026081',prefix:'fb:1461618607026081:',collection:'pbosMarketingMetrics',metric:'postEngagements'}
};
async function period(query,scope,spec,window,now){
 const id=spec.prefix+window.startDate+':'+window.endDate;
 try{
  const r=await query(`select document_id as "documentId",body->>'startDate' as "startDate",body->>'endDate' as "endDate",body->>'retrievedAt' as "retrievedAt",
   body->'clicks' as clicks,body->'impressions' as impressions,body->'position' as position,body->'sessions' as sessions,body->'pageViews' as "pageViews",
   body->'postEngagements' as "postEngagements",body->'organicVideoViews' as "organicVideoViews"
   from pbos.intelligence_documents where organization_id=$1 and outlet_id=$2 and collection=$3 and document_id=$4
   and body->>'schemaVersion'='1' and body->>'provider'=$5 and body->>'accountId'=$6 and body->>'source'='windsor_ai_verified_read'
   and body->>'syncMode'='manual_import' and body->>'aggregation'='provider_period_total' limit 1`,[scope.organizationId,scope.outletId,spec.collection,id,spec.provider,spec.account]);
  if(!r.rows.length)return {state:'missing'};
  const row = spec.provider==='facebook_organic'?validateFacebookEvidence(r.rows[0],now):validateSearchEvidence(r.rows[0],spec.provider,now);
  if(row.startDate!==window.startDate||row.endDate!==window.endDate)throw Error('Wrong period');
  if(now-Date.parse(row.retrievedAt)>14*86400000)return {state:'stale'};
  return {state:'reported',value:row[spec.metric]};
 }catch{return {state:'invalid'};}
}
const pair=(current,previous)=>current.state==='reported'&&previous.state==='reported'?{state:'reported',current:current.value,previous:previous.value}:{state:[current.state,previous.state].includes('invalid')?'invalid':[current.state,previous.state].includes('stale')?'stale':'missing'};
export async function readGrowthIndex(query,scope,windows,now=Date.now()){
 const reads=Object.entries(specs).map(async([id,spec])=>[id,pair(await period(query,scope,spec,windows.current,now),await period(query,scope,spec,windows.previous,now))]);
 reads.push((async()=>{try{const days=Array.from({length:14},(_,i)=>new Date(Date.parse(windows.previous.startDate)+i*86400000).toISOString().slice(0,10));const r=await readCandidateGbpRows(query,scope,days,now);return ['local',pair(dailyPeriod(r,windows.current,now),dailyPeriod(r,windows.previous,now))];}catch{return ['local',{state:'invalid'}];}})());
 reads.push((async()=>{const r=await readReviewComparison(query,scope,windows,now);
  return ['reviews',r.current.state==='reported'&&r.previous.state==='reported'?{state:'reported',current:r.current.newReviews,previous:r.previous.newReviews}:
   {state:[r.current.state,r.previous.state].includes('invalid')?'invalid':[r.current.state,r.previous.state].includes('stale')?'stale':'blocked'}];})());
 const facts=Object.fromEntries(await Promise.all(reads));
 return {...windows,...summarizeGrowthIndex(facts)};
}
export function createCandidateGrowthIndexRouter({authorize,query,scope}){
 if(typeof authorize!=='function'||typeof query!=='function'||scope?.organizationId!=='paanagam'||scope?.outletId!=='branch_valayapatty')throw Error('Approved scope required');
 const router=express.Router();router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
 router.get('/',async(req,res)=>{
  try{
   const a=await authorize({authorization:req.get('authorization'),...scope});
   if(!a?.ok||a.role!=='OWNER'||!ownerAssurance(a)||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId)return res.status(a?.status===503?503:403).json({ok:false});
   if(Object.keys(req.query).some(k=>k!=='end'))return res.status(400).json({ok:false});
   const now=Date.now();let windows;try{windows=growthWindows(req.query.end,now);}catch{return res.status(400).json({ok:false});}
   return res.json({ok:true,source:'Windsor.ai',syncMode:'manual_import',...await readGrowthIndex(query,scope,windows,now)});
  }catch{return res.status(503).json({ok:false});}
 });
 router.use((_req,res)=>res.status(405).json({ok:false}));
 return router;
}
