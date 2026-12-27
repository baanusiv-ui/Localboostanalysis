// Scoped, aggregate GA4 evidence. No individual events, link targets, or customer IDs.
export const conversionSpecs={
 events:{aggregation:'event_name_period_rows',prefix:'ga4-events:558347354:'},
 manualAcquisition:{aggregation:'manual_source_medium_period_rows',prefix:'ga4-manual-acquisition:558347354:'},
 gbpCampaign:{aggregation:'manual_gbp_campaign_period_rows',prefix:'ga4-gbp-campaign:558347354:'}
};
export const proposedGbpTag=Object.freeze({manualSource:'google',manualMedium:'organic',manualCampaign:'gbp_valayapatty'});
export const proposedGbpWebsite='https://96degree.co.in/ta?utm_source=google&utm_medium=organic&utm_campaign=gbp_valayapatty';
// Provider automatic events and consent-gated website source events only.
const eventNames=new Set(['page_view','scroll','view_menu','session_start','first_visit','user_engagement','click','view_offers','whatsapp_click','directions_click','language_change','qr_registration','campaign_social_click','chatbot_engagement']);
const sources=new Set(['(not set)','(direct)','google','gbp','google_business_profile','chatgpt.com','facebook','instagram','bing','apple','justdial','newsletter']);
const media=new Set(['(not set)','(none)','organic','referral','social','cpc','email','direct']);
const dateOk=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const countOk=v=>Number.isSafeInteger(v)&&v>=0;
export function validateConversionReport(raw,kind,now=Date.now()){
 const spec=conversionSpecs[kind];
 if(!spec||!raw||raw.schemaVersion!==2||raw.provider!=='googleanalytics4'||raw.accountId!=='558347354'||raw.source!=='windsor_ai_verified_read'||raw.syncMode!=='manual_import'||raw.aggregation!==spec.aggregation||raw.coverage!=='returned_approved_rows_only'||!dateOk(raw.startDate)||!dateOk(raw.endDate)||raw.startDate>raw.endDate||Date.parse(raw.endDate)>now||Date.parse(raw.endDate)-Date.parse(raw.startDate)>366*86400000||raw.documentId!==spec.prefix+raw.startDate+':'+raw.endDate)throw Error('Invalid source/period');
 const ts=typeof raw.retrievedAt==='string'?Date.parse(raw.retrievedAt):NaN;
 if(!Number.isFinite(ts)||ts<Date.parse(raw.endDate)||ts>now+60000||!Array.isArray(raw.rows)||raw.rows.length>200)throw Error('Invalid report');
 const seen=new Set();
 const rows=raw.rows.map(v=>{
  if(!v)throw Error('Invalid row');
  let row,key;
  if(kind==='events'){
   if(!eventNames.has(v.eventName)||!countOk(v.eventCount))throw Error('Invalid event');
   row={eventName:v.eventName,eventCount:v.eventCount};key=v.eventName;
  }else if(kind==='gbpCampaign'){
   if(v.manualSource!==proposedGbpTag.manualSource||v.manualMedium!==proposedGbpTag.manualMedium||v.manualCampaign!==proposedGbpTag.manualCampaign||!countOk(v.sessions))throw Error('Invalid campaign row');
   row={...proposedGbpTag,sessions:v.sessions};key='fixed-campaign';
  }else{
   if(!sources.has(v.manualSource)||!media.has(v.manualMedium)||!countOk(v.sessions))throw Error('Invalid acquisition row');
   row={manualSource:v.manualSource,manualMedium:v.manualMedium,sessions:v.sessions};key=JSON.stringify([v.manualSource,v.manualMedium]);
  }
  if(seen.has(key))throw Error('Duplicate dimension');
  seen.add(key);return row;
 });
 return {documentId:raw.documentId,schemaVersion:2,provider:'googleanalytics4',accountId:'558347354',source:'windsor_ai_verified_read',syncMode:'manual_import',aggregation:spec.aggregation,coverage:'returned_approved_rows_only',startDate:raw.startDate,endDate:raw.endDate,retrievedAt:new Date(ts).toISOString(),rows};
}
