// Isolated PBOS sales-intelligence endpoint. No browser-supplied tenant or role.
import express from 'express';
import {readPosCandidateSnapshot,readPosCandidateRange,candidateRangeDays} from './pos-pbos-exchange.ts';
import {loyaltySelectedDay,parseLoyaltySummary} from './loyalty-summary.mjs';
export function createPbosCandidateExchangeRouter({authorize,query,scope,enabled=()=>process.env.PAANAGAM_SUPABASE_CANDIDATE==='1'&&process.env.POS_PBOS_EXCHANGE_REHEARSAL==='1'}){
 if(typeof authorize!=='function'||typeof query!=='function'||scope?.organizationId!=='paanagam'||scope?.outletId!=='branch_valayapatty')throw Error('Approved PBOS scope required');
 const router=express.Router();
 router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
 router.get('/loyalty',async(req,res)=>{
  if(!enabled())return res.status(503).json({ok:false,state:'disabled'});
  if(Object.keys(req.query).some(k=>k!=='day'))return res.status(400).json({ok:false});
  let day=null;
  try{if(Object.hasOwn(req.query,'day'))day=loyaltySelectedDay(req.query.day);}catch{return res.status(400).json({ok:false});}
  try{
   const a=await authorize({authorization:req.get('authorization'),organizationId:scope.organizationId,outletId:scope.outletId});
   if(!a?.ok||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId||a.role!=='OWNER'||a.aal!=='aal2')return res.status(a?.status===503?503:403).json({ok:false});
   const {rows}=await query(`select to_char(business_day,'YYYY-MM-DD') as "businessDay",revision,members,redemptions,customers,returning_customers as "returningCustomers" from pos_pbos_exchange.loyalty_daily where organization_id=$1 and outlet_id=$2 and business_day<(now() at time zone 'Asia/Kolkata')::date and ($3::date is null or business_day=$3::date) order by business_day desc,revision desc limit 1`,[scope.organizationId,scope.outletId,day]);
   const summary=parseLoyaltySummary(rows[0]??null);
   if(summary&&day&&summary.businessDay!==day)throw Error('Wrong requested day');
   return res.json({ok:true,source:'pos_pbos_exchange.loyalty_daily',requestedDay:day,summary});
  }catch{return res.status(503).json({ok:false,state:'unavailable'});}
 });
 router.get('/daily',async(req,res)=>{
  try{
   if(!enabled())return res.status(503).json({ok:false,state:'disabled'});
   const a=await authorize({authorization:req.get('authorization'),organizationId:scope.organizationId,outletId:scope.outletId});
   if(!a?.ok||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId||a.role!=='OWNER'||a.aal!=='aal2')return res.status(a?.status===503?503:403).json({ok:false});
   const day=req.query.day;
   if(Object.keys(req.query).some(k=>k!=='day')||typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day+'T00:00:00Z').toISOString().slice(0,10)!==day)return res.status(400).json({ok:false});
   const r=await readPosCandidateSnapshot(query,a,day);
   return res.json({ok:true,...r,day});
  }catch{return res.status(503).json({ok:false,state:'unavailable'});}
 });
 router.get('/range',async(req,res)=>{
  try{
   if(!enabled())return res.status(503).json({ok:false,state:'disabled'});
   const a=await authorize({authorization:req.get('authorization'),organizationId:scope.organizationId,outletId:scope.outletId});
   if(!a?.ok||a.organizationId!==scope.organizationId||a.outletId!==scope.outletId||a.role!=='OWNER'||a.aal!=='aal2')return res.status(a?.status===503?503:403).json({ok:false});
   const {start,end}=req.query;
   if(Object.keys(req.query).length!==2||typeof start!=='string'||typeof end!=='string')return res.status(400).json({ok:false});
   try{candidateRangeDays(start,end);}catch{return res.status(400).json({ok:false});}
   return res.json(await readPosCandidateRange(query,a,start,end));
  }catch{return res.status(503).json({ok:false,state:'unavailable'});}
 });
 router.use((_req,res)=>res.status(405).json({ok:false}));
 return router;
}
