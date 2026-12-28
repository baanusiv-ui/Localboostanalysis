import {ownerAssurance} from '../security/owner-session.mjs';
import express from 'express';
import {readCandidateGbpRows} from './candidate-gbp-router.mjs';
const account='1461618607026081',prefix='fb:1461618607026081:';
const fields=['pageViews','postEngagements','organicVideoViews'];
const dateOk=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export function validateFacebookEvidence(row,now=Date.now()){
 if(!row||!dateOk(row.startDate)||!dateOk(row.endDate)||row.startDate>row.endDate||Date.parse(row.endDate)>now||Date.parse(row.endDate)-Date.parse(row.startDate)>366*86400000||row.documentId!==prefix+row.startDate+':'+row.endDate)throw Error('Invalid period');
 const time=typeof row.retrievedAt==='string'?Date.parse(row.retrievedAt):NaN;
 if(!Number.isFinite(time)||time<Date.parse(row.endDate)||time>now+60000||!fields.every(k=>Number.isSafeInteger(row[k])&&row[k]>=0))throw Error('Invalid Facebook evidence');
 return {startDate:row.startDate,endDate:row.endDate,retrievedAt:new Date(time).toISOString(),...Object.fromEntries(fields.map(k=>[k,row[k]]))};
}
async function readFacebook(query,scope){
 const r=await query(`select document_id as "documentId",body->>'startDate' as "startDate",body->>'endDate' as "endDate",body->>'retrievedAt' as "retrievedAt",
 body->'pageViews' as "pageViews",body->'postEngagements' as "postEngagements",body->'organicVideoViews' as "organicVideoViews"
 from pbos.intelligence_documents where organization_id=$1 and outlet_id=$2 and collection='pbosMarketingMetrics'
 and body->>'schemaVersion'='1' and body->>'provider'='facebook_organic' and body->>'accountId'=$3 and body->>'source'='windsor_ai_verified_read'
 and body->>'syncMode'='manual_import' and body->>'aggregation'='provider_period_total' and document_id like $4
 order by body->>'endDate' desc,body->>'retrievedAt' desc,document_id desc limit 1`,[scope.organizationId,scope.outletId,account,prefix+'%']);
 return r.rows.length?validateFacebookEvidence(r.rows[0]):null;
}
export function createCandidateProviderRouter({authorize,query,scope}){
 if(typeof authorize!=='function'||typeof query!=='function'||scope?.organizationId!=='paanagam'||scope?.outletId!=='branch_valayapatty')throw Error('Approved scope required');
 const router=express.Router();
 router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
 router.get('/',async(req,res)=>{
  try{
   const a=await authorize({authorization:req.get('authorization'),...scope});
   if(!a?.ok||a.role!=='OWNER'||!ownerAssurance(a)||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId)return res.status(a?.status===503?503:403).json({ok:false});
   if(Object.keys(req.query).length)return res.status(400).json({ok:false});
   const [google,facebook]=await Promise.allSettled([readCandidateGbpRows(query,scope),readFacebook(query,scope)]);
   const g=google.status==='fulfilled'?google.value:null,f=facebook.status==='fulfilled'?facebook.value:null;
   const state=(status,has)=>status==='rejected'?'unavailable':has?'imported':'no_import';
   return res.json({ok:true,source:'Windsor.ai',syncMode:'manual_import',google:{state:state(google.status,g?.length),records:g?.length??null,retrievedAt:g?.length?new Date(Math.max(...g.map(r=>Date.parse(r.retrievedAt)))).toISOString():null},
   facebook:{state:state(facebook.status,f),report:f},instagram:{state:'not_configured'},whatsapp:{state:'separate_integration'}});
  }catch{return res.status(503).json({ok:false});}
 });
 router.use((_req,res)=>res.status(405).json({ok:false}));return router;
}
