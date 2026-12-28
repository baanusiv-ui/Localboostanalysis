// Browser navigation and server collection allowlist share these definitions.
export const FOOD_COSTING='Food Costing & Menu Engineering';
const entry=(section,collections,id,aliases,options={})=>({
 section,collections,id,aliases,visibility:'active',readiness:'partial',
 roles:['owner'],permissions:['pbos:read'],connectors:[],...options
});
export const registry=[
 {id:'executive',shortcut:'Home',label:'Executive Dashboard',entries:[
  entry('Executive Dashboard',['pbosAnalytics','pbosGrowthAlerts'],'home','overview executive',{snapshots:{finance:'Closed-period profit'},connectors:['pos','supabase']}),
 ]},
 {id:'business',label:'Business Intelligence',entries:[
  entry('Business Intelligence',['pbosAnalytics','pbosGrowthAudits'],'business','analytics performance',{snapshots:{targets:'Target progress',forecast:'Revenue forecast'},connectors:['pos']}),
  entry('Sales Intelligence',[],'sales','transactions revenue',{connectors:['pos']}),
  entry('Competitor Intelligence',['pbosCompetitorSnapshots'],'competitors','competitor radar',{connectors:['supabase']}),
 ]},
 {id:'costing',label:FOOD_COSTING,entries:[entry(FOOD_COSTING,[],'food-costing','recipe ingredients purchase costs profitability',{snapshots:{recipes:'Approved recipe costs',contribution:'Item contribution',handoff:'Recipe approval history'},connectors:['pos']})]},
 {id:'growth',shortcut:'Growth',label:'Digital Growth',entries:[
  entry('Search Intelligence',['pbosSeoGeoReports'],'search','seo aeo geo aio search console',{connectors:['gsc']}),
  entry('Local Intelligence',['pbosSeoGeoReports','pbosReviews'],'local','google business profile gbp maps',{connectors:['gbp']}),
  entry('Social & Content Intelligence',['pbosContentCalendar','pbosMarketingMetrics'],'social','facebook instagram content studio',{snapshots:{instagram:'Instagram reach',calendar:'Publication receipts'},connectors:['meta']}),
  entry('Conversion Intelligence',['pbosAnalytics','pbosMarketingMetrics'],'conversion','ga4 conversion',{snapshots:{acquisition:'Matched acquisition costs'},connectors:['ga4']}),
  entry('Growth Overview',['pbosGrowthAudits','pbosMarketingMetrics'],'growth','targets growth marketing return',{connectors:['google','meta']}),
  entry('Website Management',['pbosIntegrationStatus','pbosAnalytics'],'website','storefront menu sync',{connectors:['website']}),
 ]},
 {id:'customers',label:'Customer Intelligence',entries:[
  entry('Customers & Loyalty',['pbosAnalytics','pbosReviews'],'customers','crm rewards loyalty',{snapshots:{cohorts:'Returning customers',inbox:'Conversation assignments'},connectors:['pos','whatsapp']}),
  entry('Reputation & Sentiment',['pbosReviews','pbosSentimentInsights'],'reputation','reviews review responder',{snapshots:{reputation:'Reviewed themes and replies'},connectors:['gbp']}),
 ]},
 {id:'operations',label:'Outlet Operations',entries:[
  entry('Equipment Intelligence',[],'equipment','asset maintenance breakdown energy kwh',{snapshots:{assets:'Maintenance due dates'},connectors:['supabase']}),
  entry('CCTV & SmartConnect',[],'smartconnect','cctv camera ai footfall wifi',{snapshots:{footfall:'Hourly occupancy'},readiness:'partial',connectors:['smartconnect']}),
  entry('Staff & Housekeeping',[],'housekeeping','hygiene cleaning opening closing duties',{connectors:['supabase']}),
  entry('Compliance & Inspections',[],'compliance','licence license fssai gst expiry renewal safety',{snapshots:{licences:'Inspection and expiry register'},connectors:['supabase']}),
 ]},
 {id:'ai',shortcut:'Advisor',label:'AI Advisor',entries:[entry('AI Advisor',['pbosGrowthRecommendations'],'advisor','recommendations',{snapshots:{actions:'Recommendation decisions'},connectors:['gemini']})]},
 {id:'automation',shortcut:'Reports',label:'Automation & Reports',entries:[
  entry('Reports & Alerts',['pbosGrowthAlerts','pbosGrowthAudits'],'reports','priority alerts scheduled reports csv',{snapshots:{alerts:'Alert lifecycle'},connectors:['supabase']}),
  entry('Automation Centre',['pbosIntegrationStatus','pbosGrowthAlerts'],'automation','workflows recovery',{snapshots:{workflows:'Schedule and run records'},readiness:'unavailable',connectors:['supabase']}),
 ]},
 {id:'admin',label:'Administration',entries:[
  entry('Settings & Connections',['pbosIntegrationStatus'],'settings','outlet profile users permissions roles backup audit whatsapp integrations',{snapshots:{outlet:'Outlet hours and currency'},roles:['owner'],permissions:['pbos:admin'],connectors:['supabase']}),
 ]},
];

/** @type {Record<string,string[]>} */
export const sections=Object.fromEntries(registry.flatMap(group=>group.entries
 .filter(item=>item.visibility==='active')
 .map(item=>[item.section,item.collections])));
