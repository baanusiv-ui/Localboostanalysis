import express from 'express';
const location='locations/10795263805288867929';
const prefix='gbp:10795263805288867929:';
const metrics=['impressions','callClicks','directionRequests','websiteClicks'];
export function validateGbpRows(rows,now=Date.now()){
 if(!Array.isArray(rows)||rows.length>30)throw Error('Invalid GBP records');
 const seen=new Set();
 return rows.map(r=>{
  if(typeof r?.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(r.day)||!Number.isFinite(Date.parse(r.day))||new Date(r.day+'T00:00:00Z').toISOString().slice(0,10)!==r.day||Date.parse(r.day)>now||seen.has(r.day)||r.documentId!==prefix+r.day)throw Error('Invalid GBP day');
  const ts=typeof r.retrievedAt==='string'?Date.parse(r.retrievedAt):NaN;
  if(!Number.isFinite(ts)||ts>now+60000||ts<Date.parse(r.day)||!metrics.every(k=>Number.isSafeInteger(r[k])&&r[k]>=0))throw Error('Invalid GBP metric');
  seen.add(r.day);
  return {day:r.day,retrievedAt:new Date(ts).toISOString(),...Object.fromEntries(metrics.map(k=>[k,r[k]]))};
 }).sort((a,b)=>a.day.localeCompare(b.day));
}
export async function readCandidateGbpRows(query,scope){
 const r=await query(`select document_id as "documentId",body->>'day' as day,body->>'retrievedAt' as "retrievedAt",
      body->'impressions' as impressions,body->'callClicks' as "callClicks",body->'directionRequests' as "directionRequests",body->'websiteClicks' as "websiteClicks"
      from pbos.intelligence_documents where organization_id=$1 and outlet_id=$2 and collection='pbosSeoGeoReports'
      and body->>'schemaVersion'='1' and body->>'provider'='google_business_profile' and body->>'source'='windsor_ai_verified_read'
      and body->>'locationId'=$3 and body->>'syncMode'='manual_import' and document_id like $4
      order by document_id desc limit 30`,[scope.organizationId,scope.outletId,location,prefix+'%']);
 return validateGbpRows(r.rows);
}
export function createCandidateGbpRouter({authorize,query,scope}){
 if(typeof authorize!=='function'||typeof query!=='function'||scope?.organizationId!=='paanagam'||scope?.outletId!=='branch_valayapatty')throw Error('Approved scope required');
 const router=express.Router();
 router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
 router.get('/',async(req,res)=>{
  try{
   const a=await authorize({authorization:req.get('authorization'),...scope});
   if(!a?.ok||a.role!=='OWNER'||a.aal!=='aal2'||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId)return res.status(a?.status===503?503:403).json({ok:false});
   if(Object.keys(req.query).length)return res.status(400).json({ok:false});
   const rows=await readCandidateGbpRows(query,scope);
   return res.json({ok:true,source:'Google Business Profile via Windsor.ai',syncMode:'manual_import',rows});
  }catch{return res.status(503).json({ok:false});}
 });
 router.use((_req,res)=>res.status(405).json({ok:false}));
 return router;
}
