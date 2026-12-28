import {ownerAssurance} from '../security/owner-session.mjs';
import express from 'express';
import {check,ref,dateIST,finance,targets,forecast,acquisition,cohorts,contribution,recipes} from './approved-metrics.mjs';
import {assets,licences,footfall,reputation,inbox,outlet,instagram,calendar} from './approved-operations.mjs';
import {workflows,lifecycle} from './approved-workflows.mjs';

const reports={
 finance:['pbosAnalytics','pos',finance],
 targets:['pbosGrowthAudits','owner',targets],
 forecast:['pbosAnalytics','pos',forecast],
 acquisition:['pbosMarketingMetrics','reconciled_pos',acquisition],
 cohorts:['pbosAnalytics','pos',cohorts],
 contribution:['pbosAnalytics','pos',contribution],
 recipes:['pbosAnalytics','pos',recipes],
 assets:['pbosIntegrationStatus','facilities',assets],
 licences:['pbosIntegrationStatus','facilities',licences],
 footfall:['pbosAnalytics','smartconnect',footfall],
 reputation:['pbosSentimentInsights','reviewed_gbp',reputation],
 inbox:['pbosIntegrationStatus','pbos_whatsapp',inbox],
 outlet:['pbosIntegrationStatus','pos',outlet],
 instagram:['pbosMarketingMetrics','instagram',instagram],
 calendar:['pbosContentCalendar','owner',calendar],
 workflows:['pbosIntegrationStatus','pbos',workflows],
 alerts:['pbosGrowthAlerts','pbos',d=>lifecycle('alert',d)],
 actions:['pbosGrowthRecommendations','pbos',d=>lifecycle('advice',d)],
 handoff:['pbosGrowthAudits','pos',d=>lifecycle('recipe',d)]
};
export function projectApproved(kind,doc,scope,now=Date.now()){
 check(Object.hasOwn(reports,kind));
 const [,source,project]=reports[kind];
 check(doc?.organizationId===scope.organizationId&&doc.outletId===scope.outletId&&doc.schemaVersion===1&&
  doc.kind===kind&&doc.source===source&&ref(doc.approvalRef)&&typeof doc.observedAt==='string');
 const observed=Date.parse(doc.observedAt);
 check(Number.isFinite(observed)&&observed<=now&&new Date(observed).toISOString()===doc.observedAt);
 const limit=kind==='footfall'?300000:kind==='inbox'?900000:86400000;
 const stale=now-observed>limit;
 const lines=project(doc,dateIST(observed));
 check(lines.length<=250&&lines.every(s=>typeof s==='string'&&s.length<=1024));
 // Only allowlisted aggregates leave the validated private-link projection.
 const series=kind==='footfall'&&!stale
  ?{hourly:doc.hourlyFootfall.map(({hour,entries,exits})=>({hour,entries,exits}))}:{};
 // Slice only the validated, sanitized workflow lines. Never return raw jobs.
 const workflow=kind==='workflows'&&!stale?{
  scheduleCount:doc.schedules.length,runCount:doc.runs.length,
  failures:doc.runs.flatMap((run,i)=>run.state==='failed'?[i]:[])
 }:{};
 return {...workflow,...series,kind,source,observedAt:doc.observedAt,approvalRef:doc.approvalRef,state:stale?'stale':lines.length?'reported':'empty',lines:stale?[]:lines};
}
// One bounded read for the connection matrix. Never return report content here.
async function reportStates(query,scope){
 const kinds=Object.keys(reports);
 const ids=kinds.map(kind=>'approved:v1:'+kind);
 const collections=kinds.map(kind=>reports[kind][0]);
 const {rows}=await query(`select d.document_id as "documentId",d.collection,
  case when octet_length(d.body::text)<=262144 then d.body else null end as body
  from pbos.intelligence_documents d
  join unnest($3::text[],$4::text[]) as expected(collection,document_id)
  using(collection,document_id)
  where d.organization_id=$1 and d.outlet_id=$2 limit $5`,
  [scope.organizationId,scope.outletId,collections,ids,kinds.length+1]);
 check(rows.length<=kinds.length);
 const now=Date.now();
 return kinds.map((kind,i)=>{
  const matches=rows.filter(row=>row.documentId===ids[i]&&row.collection===collections[i]);
  if(!matches.length)return {kind,state:'missing'};
  try{
   check(matches.length===1);
   const {state,observedAt}=projectApproved(kind,matches[0].body,scope,now);
   return {kind,state,observedAt};
  }catch{return {kind,state:'invalid'};}
 });
}

export function approvedRouter({scope,authorize,query}){
 check(scope?.organizationId==='paanagam'&&scope.outletId==='branch_valayapatty'&&typeof authorize==='function'&&typeof query==='function');
 const router=express.Router();
 router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
 router.get('/:kind',async(req,res)=>{
  try{
   const a=await authorize({authorization:req.get('authorization'),...scope});
   if(!a?.ok||a.role!=='OWNER'||!ownerAssurance(a)||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId)return res.status(a?.status===503?503:403).json({ok:false});
   const {kind}=req.params;
   if(Object.keys(req.query).length)return res.status(400).json({ok:false});
   if(kind==='status')return res.json({ok:true,reports:await reportStates(query,scope)});
   if(!Object.hasOwn(reports,kind))return res.status(400).json({ok:false});
   const id='approved:v1:'+kind;
   const {rows}=await query(`select document_id as "documentId",case when octet_length(body::text)<=262144 then body else null end as body
    from pbos.intelligence_documents where organization_id=$1 and outlet_id=$2 and collection=$3 and document_id=$4 limit 2`,
    [scope.organizationId,scope.outletId,reports[kind][0],id]);
   if(!rows.length)return res.json({kind,state:'missing'});
   try{
    check(rows.length===1&&rows[0].documentId===id);
    return res.json(projectApproved(kind,rows[0].body,scope));
   }catch{return res.json({kind,state:'invalid'});}
  }catch{return res.status(503).json({ok:false});}
 });
 router.use((_req,res)=>res.status(405).json({ok:false}));
 return router;
}
