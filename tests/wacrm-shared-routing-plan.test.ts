import test from 'node:test';
import assert from 'node:assert/strict';
import {planSharedWhatsappRoutes,type RoutingEvidence} from '../src/services/wacrm-shared-routing-plan.ts';
const binding={organisationId:1,restaurantId:2,wabaId:'100',phoneNumberId:'200'};
const recipient='15550100001';
const message={id:'wamid.synthetic-in',from:recipient,type:'text',text:{body:'hello'}};
const status={id:'wamid.synthetic-out',recipient_id:recipient,status:'delivered'};
function envelope(messages:any[]=[],statuses:any[]=[]){return {object:'whatsapp_business_account',entry:[{id:'100',changes:[{field:'messages',value:{metadata:{phone_number_id:'200'},messages,statuses}}]}]};}
const empty:RoutingEvidence={complete:true,matches:[],campaignInbound:'excluded'};
const receipt={...binding,owner:'pos_receipt' as const,messageId:status.id,recipient};
const plus=(m:RoutingEvidence['matches']):RoutingEvidence=>({...empty,matches:m});
test('new inbound belongs to PBOS only after campaign exclusion; partial coverage quarantines',()=>{
 assert.equal(planSharedWhatsappRoutes(binding,envelope([message]),()=>empty)[0].destination,'pbos_customer');
 assert.equal(planSharedWhatsappRoutes(binding,envelope([message]),()=>undefined)[0].destination,'review');
 assert.equal(planSharedWhatsappRoutes(binding,envelope([message]),()=>({...empty,campaignInbound:'unknown'}))[0].destination,'review');
 assert.equal(planSharedWhatsappRoutes(binding,envelope([message]),()=>({...empty,complete:false}))[0].destination,'review');
 assert.equal(planSharedWhatsappRoutes(binding,envelope([message]),()=>({...empty,campaignInbound:'claimed'}))[0].destination,'website_campaign');
});
test('status routes only to unique exact owner, no fanout to POS or PBOS',()=>{
 for(const owner of ['pos_receipt','pbos_customer','website_campaign'] as const){
  assert.equal(planSharedWhatsappRoutes(binding,envelope([],[status]),()=>plus([{...receipt,owner}]))[0].destination,owner);
 }
 for(const matches of [[],[receipt,receipt],[{...receipt,owner:'pbos_customer' as const},receipt],[{...receipt,recipient:'15550100002'}],[{...receipt,wabaId:'101'}],[{...receipt,messageId:'different'}]]){
  assert.equal(planSharedWhatsappRoutes(binding,envelope([],[status]),()=>plus(matches))[0].destination,'review');
 }
});
test('receipt replies go to PBOS, website campaign context conflicts hold, duplicate event yields one plan',()=>{
 const reply={...message,context:{id:status.id}};
 const plans=planSharedWhatsappRoutes(binding,envelope([reply,reply]),()=>plus([receipt]));
 assert.equal(plans.length,1);assert.equal(plans[0].destination,'pbos_customer');
 assert.equal(planSharedWhatsappRoutes(binding,envelope([reply]),()=>empty)[0].destination,'review');
 assert.equal(planSharedWhatsappRoutes(binding,envelope([reply]),()=>({...plus([receipt]),campaignInbound:'claimed'}))[0].destination,'review');
 assert.equal(planSharedWhatsappRoutes(binding,envelope([reply]),()=>plus([{...receipt,owner:'website_campaign'}]))[0].destination,'review');
 assert.throws(()=>planSharedWhatsappRoutes({...binding,phoneNumberId:'201'},envelope([reply]),()=>empty));
});
