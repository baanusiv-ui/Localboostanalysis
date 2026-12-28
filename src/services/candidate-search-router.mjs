import {ownerAssurance} from '../security/owner-session.mjs';
import {months,brandPeriod} from './brand-observations.mjs';
import {localSummary} from './local-observations.mjs';
import express from 'express';
import {searchDimensionSpecs,validateDimensionReport} from './search-dimension-evidence.mjs';
import {conversionSpecs,validateConversionReport} from './conversion-dimension-evidence.mjs';
const specs={
 searchconsole:{account:'sc-domain:96degree.co.in',prefix:'gsc:96degree.co.in:',metrics:['clicks','impressions','position']},
 googleanalytics4:{account:'558347354',prefix:'ga4:558347354:',metrics:['sessions','pageViews']}
};
const dateOk=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const countOk=v=>Number.isSafeInteger(v)&&v>=0;
export function validateSearchEvidence(row,provider,now=Date.now()){
 const spec=specs[provider];if(!spec||!row||!dateOk(row.startDate)||!dateOk(row.endDate)||row.startDate>row.endDate||Date.parse(row.endDate)>now||Date.parse(row.endDate)-Date.parse(row.startDate)>366*86400000||row.documentId!==spec.prefix+row.startDate+':'+row.endDate)throw Error('Invalid reporting period');
 const ts=typeof row.retrievedAt==='string'?Date.parse(row.retrievedAt):NaN;
 if(!Number.isFinite(ts)||ts<Date.parse(row.endDate)||ts>now+60000)throw Error('Invalid retrieval timestamp');
 const result={startDate:row.startDate,endDate:row.endDate,retrievedAt:new Date(ts).toISOString()};
 for(const k of spec.metrics){
   const value=row[k];
   if(k==='position'){if(value!==null&&!(typeof value==='number'&&Number.isFinite(value)&&value>0))throw Error('Invalid position');}
   else if(!countOk(value))throw Error('Invalid metric');
   result[k]=value;
 }
 if(provider==='searchconsole'&&(result.clicks>result.impressions||(result.impressions===0&&result.position!==null)||(result.impressions>0&&result.position===null)))throw Error('Inconsistent search evidence');
 return result;
}
export function createCandidateSearchRouter({authorize,query,scope}){
 if(typeof authorize!=='function'||typeof query!=='function'||scope?.organizationId!=='paanagam'||scope?.outletId!=='branch_valayapatty')throw Error('Approved scope required');
 const router=express.Router();
 router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
 router.get('/',async(req,res)=>{
  try{
   const a=await authorize({authorization:req.get('authorization'),...scope});
   if(!a?.ok||a.role!=='OWNER'||!ownerAssurance(a)||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId)return res.status(a?.status===503?503:403).json({ok:false});
   if(Object.keys(req.query).length)return res.status(400).json({ok:false});
   const result={};
   for(const [provider,spec] of Object.entries(specs)){
    const r=await query(`select document_id as "documentId",body->>'startDate' as "startDate",body->>'endDate' as "endDate",body->>'retrievedAt' as "retrievedAt",
      body->'clicks' as clicks,body->'impressions' as impressions,body->'position' as position,body->'sessions' as sessions,body->'pageViews' as "pageViews"
      from pbos.intelligence_documents where organization_id=$1 and outlet_id=$2 and collection='pbosSeoGeoReports'
      and body->>'schemaVersion'='1' and body->>'provider'=$3 and body->>'accountId'=$4
      and body->>'source'='windsor_ai_verified_read' and body->>'syncMode'='manual_import' and body->>'aggregation'='provider_period_total'
      and document_id like $5 order by body->>'endDate' desc,body->>'retrievedAt' desc,document_id desc limit 1`,[scope.organizationId,scope.outletId,provider,spec.account,spec.prefix+'%']);
    result[provider]=r.rows.length?validateSearchEvidence(r.rows[0],provider):null;
   }
   return res.json({ok:true,source:'Windsor.ai',syncMode:'manual_import',...result});
  }catch{return res.status(503).json({ok:false});}
 });
 router.get('/brand-observations',async(req,res)=>{
  try{
   const a=await authorize({authorization:req.get('authorization'),...scope});
   if(!a?.ok||a.role!=='OWNER'||!ownerAssurance(a)||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId)return res.status(a?.status===503?503:403).json({ok:false});
   const now=Date.now();
   let periods;
   try{
    if(Object.keys(req.query).length!==1)throw Error();
    periods=months(req.query.month,now);
   }catch{return res.status(400).json({ok:false});}
   const reports=await Promise.all(periods.map(async month=>{
    const documentId='brand-observations:v1:'+month;
    const result=await query(`select document_id as "documentId",case when octet_length(body::text)<=262144 then body else null end as body
     from pbos.intelligence_documents where organization_id=$1 and outlet_id=$2 and collection='pbosSeoGeoReports'
     and document_id=$3 limit 2`,[scope.organizationId,scope.outletId,documentId]);
    const rows=result.rows;
    return brandPeriod(!rows.length?undefined:rows.length===1&&rows[0].documentId===documentId?rows[0].body??null:null,scope,month,now);
   }));
   return res.json({ok:true,periods,reports});
  }catch{return res.status(503).json({ok:false});}
 });
 router.get('/local-observations',async(req,res)=>{
  try{
   const a=await authorize({authorization:req.get('authorization'),...scope});
   if(!a?.ok||a.role!=='OWNER'||!ownerAssurance(a)||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId)return res.status(a?.status===503?503:403).json({ok:false});
   if(Object.keys(req.query).length)return res.status(400).json({ok:false});
   const r=await query(`select case when octet_length(body::text)<=262144 then body else null end as body
    from pbos.intelligence_documents where organization_id=$1 and outlet_id=$2 and collection='pbosSeoGeoReports'
    and document_id='reviewed-local-observations:v1' limit 1`,[scope.organizationId,scope.outletId]);
   if(!r.rows.length)return res.json({ok:true,state:'missing'});
   try{return res.json({ok:true,state:'reported',report:localSummary(r.rows[0].body)});}
   catch{return res.json({ok:true,state:'invalid'});}
  }catch{return res.status(503).json({ok:false});}
 });
 router.get('/dimensions',async(req,res)=>{
  try{
   const a=await authorize({authorization:req.get('authorization'),...scope});
   if(!a?.ok||a.role!=='OWNER'||!ownerAssurance(a)||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId)return res.status(a?.status===503?503:403).json({ok:false});
   if(Object.keys(req.query).length)return res.status(400).json({ok:false});
   const result={};
   for(const [kind,spec] of Object.entries(searchDimensionSpecs)){
    const r=await query(`select document_id as "documentId",case when octet_length(body::text)<=262144 then body else null end as body
      from pbos.intelligence_documents where organization_id=$1 and outlet_id=$2 and collection='pbosSeoGeoReports'
      and body->>'schemaVersion'='2' and body->>'provider'='searchconsole' and body->>'accountId'='sc-domain:96degree.co.in'
      and body->>'source'='windsor_ai_verified_read' and body->>'syncMode'='manual_import' and body->>'aggregation'=$3
      and document_id like $4 order by body->>'endDate' desc,body->>'retrievedAt' desc,document_id desc limit 1`,[scope.organizationId,scope.outletId,spec.aggregation,spec.prefix+'%']);
    if(!r.rows.length){result[kind]={state:'missing',report:null};continue;}
    try{result[kind]={state:'reported',report:validateDimensionReport({...r.rows[0].body,documentId:r.rows[0].documentId},kind)};}
    catch{result[kind]={state:'invalid',report:null};}
   }
   return res.json({ok:true,...result});
  }catch{return res.status(503).json({ok:false});}
 });
 router.get('/conversion-dimensions',async(req,res)=>{
  try{
   const a=await authorize({authorization:req.get('authorization'),...scope});
   if(!a?.ok||a.role!=='OWNER'||!ownerAssurance(a)||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId)return res.status(a?.status===503?503:403).json({ok:false});
   if(Object.keys(req.query).length)return res.status(400).json({ok:false});
   const result={};
   for(const [kind,spec] of Object.entries(conversionSpecs)){
    const r=await query(`select document_id as "documentId",case when octet_length(body::text)<=131072 then body else null end as body
      from pbos.intelligence_documents where organization_id=$1 and outlet_id=$2 and collection='pbosSeoGeoReports'
      and body->>'schemaVersion'='2' and body->>'provider'='googleanalytics4' and body->>'accountId'='558347354'
      and body->>'source'='windsor_ai_verified_read' and body->>'syncMode'='manual_import' and body->>'aggregation'=$3
      and document_id like $4 order by body->>'endDate' desc,body->>'retrievedAt' desc,document_id desc limit 1`,[scope.organizationId,scope.outletId,spec.aggregation,spec.prefix+'%']);
    if(!r.rows.length){result[kind]={state:'missing',report:null};continue;}
    try{result[kind]={state:'reported',report:validateConversionReport({...r.rows[0].body,documentId:r.rows[0].documentId},kind)};}
    catch{result[kind]={state:'invalid',report:null};}
   }
   return res.json({ok:true,...result});
  }catch{return res.status(503).json({ok:false});}
 });
 router.use((_req,res)=>res.status(405).json({ok:false}));return router;
}
