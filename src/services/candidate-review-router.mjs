import {ownerAssurance} from '../security/owner-session.mjs';
import express from 'express';
import {growthWindows} from './growth-index-evidence.mjs';
import {reviewDocumentId,evaluateReviewCohort,unknownReview,compareReviews} from './review-cohort-evidence.mjs';
export async function readReviewPeriod(query,scope,window,now=Date.now()){
 try{
  const id=reviewDocumentId(window);
  const result=await query(`select document_id as "documentId",case when octet_length(body::text)<=65536 then body else null end as body
   from pbos.intelligence_documents where organization_id=$1 and outlet_id=$2 and collection='pbosSeoGeoReports'
   and document_id=$3 limit 2`,[scope.organizationId,scope.outletId,id]);
  if(!Array.isArray(result.rows)||result.rows.length>1)return unknownReview('invalid');
  if(!result.rows.length)return unknownReview('missing');
  const row=result.rows[0];if(row.documentId!==id||!row.body)return unknownReview('invalid');
  return evaluateReviewCohort({...row.body,documentId:row.documentId},window,now);
 }catch{return unknownReview('invalid');}
}
export async function readReviewComparison(query,scope,windows,now=Date.now()){
 const [current,previous]=await Promise.all([readReviewPeriod(query,scope,windows.current,now),readReviewPeriod(query,scope,windows.previous,now)]);
 return {current,previous,...compareReviews(current,previous)};
}
export function createCandidateReviewRouter({authorize,query,scope}){
 if(typeof authorize!=='function'||typeof query!=='function'||scope?.organizationId!=='paanagam'||scope?.outletId!=='branch_valayapatty')throw Error('Approved scope required');
 const router=express.Router();router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
 router.get('/',async(req,res)=>{
  try{
   const a=await authorize({authorization:req.get('authorization'),...scope});
   if(!a?.ok||a.role!=='OWNER'||!ownerAssurance(a)||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId)return res.status(a?.status===503?503:403).json({ok:false});
   if(Object.keys(req.query).some(k=>k!=='end'))return res.status(400).json({ok:false});
   const now=Date.now();let windows;try{windows=growthWindows(req.query.end,now);}catch{return res.status(400).json({ok:false});}
   return res.json({ok:true,source:'Google Business Profile via Windsor.ai',syncMode:'manual_import',windows,...await readReviewComparison(query,scope,windows,now)});
  }catch{return res.status(503).json({ok:false});}
 });
 router.use((_req,res)=>res.status(405).json({ok:false}));
 return router;
}
