import {ownerAssurance} from '../security/owner-session.mjs';
import express from 'express';
import {growthWindows} from './growth-index-evidence.mjs';
import {reviewLinkId,requestPeriodId,evaluateReviewLink,evaluateRequestPeriod} from './review-request-evidence.mjs';
async function exact(query,scope,id){
 try{
  const r=await query(`select document_id as "documentId",case when octet_length(body::text)<=8192 then body else null end as body
  from pbos.intelligence_documents where organization_id=$1 and outlet_id=$2 and collection='pbosSeoGeoReports'
  and document_id=$3 limit 2`,[scope.organizationId,scope.outletId,id]);
  if(!Array.isArray(r.rows)||r.rows.length>1)return {};
  if(!r.rows.length)return null;
  const row=r.rows[0];if(row.documentId!==id||!row.body)return {};
  return {...row.body,documentId:row.documentId};
 }catch{return {};}
}
export function createCandidateReviewRequestRouter({authorize,query,scope}){
 if(typeof authorize!=='function'||typeof query!=='function'||scope?.organizationId!=='paanagam'||scope?.outletId!=='branch_valayapatty')throw Error('Approved scope required');
 const router=express.Router();router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
 router.get('/',async(req,res)=>{
  try{
   const a=await authorize({authorization:req.get('authorization'),...scope});
   if(!a?.ok||a.role!=='OWNER'||!ownerAssurance(a)||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId)return res.status(a?.status===503?503:403).json({ok:false});
   if(Object.keys(req.query).some(k=>k!=='end'))return res.status(400).json({ok:false});
   const now=Date.now();let window;try{window=growthWindows(req.query.end,now).current;}catch{return res.status(400).json({ok:false});}
   const [link,requests]=await Promise.all([exact(query,scope,reviewLinkId),exact(query,scope,requestPeriodId(window))]);
   return res.json({ok:true,syncMode:'manual_import',window,link:evaluateReviewLink(link,now),requests:evaluateRequestPeriod(requests,window,now)});
  }catch{return res.status(503).json({ok:false});}
 });
 router.use((_req,res)=>res.status(405).json({ok:false}));
 return router;
}
