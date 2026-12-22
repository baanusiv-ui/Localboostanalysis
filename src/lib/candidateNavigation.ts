import {sections} from '../services/section-names.mjs';
export const FOOD_COSTING='Food Costing & Menu Engineering';
export const COSTING_VIEWS=[['economics','Unit Economics'],['engineering','Menu Engineering'],['lab','New Menu Lab']] as const;
export type CostingView=typeof COSTING_VIEWS[number][0];
export type CandidateRoute={section:string;view?:CostingView};
type Entry={section:string;id:string;aliases:string};
type Group={id:string;label:string;entries:Entry[]};
const entry=(section:string,id:string,aliases=''):Entry=>({section,id,aliases});
const definitions:Group[]=[
 {id:'business',label:'My Business',entries:[entry('Executive Dashboard','home','overview executive'),entry('Business Intelligence','business','analytics performance'),entry('Sales Intelligence','sales','transactions revenue'),entry(FOOD_COSTING,'food-costing','recipe ingredients purchase costs profitability'),entry('Competitor Intelligence','competitors','competitor radar')]},
 {id:'growth',label:'Growth & Marketing',entries:[entry('Growth Overview','growth'),entry('Search Intelligence','search','seo aeo geo aio search console'),entry('Local Intelligence','local','google business profile gbp maps'),entry('Social & Content Intelligence','social','facebook instagram content studio'),entry('Conversion Intelligence','conversion','ga4 conversion'),entry('Reputation & Sentiment','reputation','reviews review responder'),entry('Website Management','website','storefront menu sync'),entry('Customers & Loyalty','customers','crm rewards loyalty')]},
 {id:'operations',label:'Outlet Operations',entries:[entry('Equipment Intelligence','equipment','asset maintenance breakdown energy kwh'),entry('CCTV & SmartConnect','smartconnect','cctv camera ai footfall wifi'),entry('Staff & Housekeeping','housekeeping','hygiene cleaning opening closing duties'),entry('Compliance & Inspections','compliance','licence license fssai gst expiry renewal safety')]},
 {id:'ai',label:'AI & Automation',entries:[entry('AI Advisor','advisor','recommendations'),entry('Automation Centre','automation','workflows recovery')]},
 {id:'reports',label:'Reports & Alerts',entries:[entry('Reports & Alerts','reports','priority alerts scheduled reports csv')]},
 {id:'admin',label:'Settings & Administration',entries:[entry('Settings & Connections','settings','outlet profile users permissions roles backup audit whatsapp integrations')]},
];
export const CANDIDATE_SECTIONS=Object.keys(sections) as (keyof typeof sections)[];
const active=definitions.map(g=>({...g,entries:g.entries.filter(e=>Object.hasOwn(sections,e.section))}));
const known=new Set(active.flatMap(g=>g.entries.map(e=>e.section)));
// Preserve newly registered server destinations during stacked PR integration.
const extra=CANDIDATE_SECTIONS.filter(s=>!known.has(s)).map(s=>entry(s,s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')));
export const NAV_GROUPS=active.map(g=>g.id==='admin'?{...g,entries:[...g.entries,...extra]}:g).filter(g=>g.entries.length);
const entries=NAV_GROUPS.flatMap(g=>g.entries);
export const isCostingView=(v:unknown):v is CostingView=>COSTING_VIEWS.some(([id])=>id===v);
export const groupFor=(section:string)=>NAV_GROUPS.find(g=>g.entries.some(e=>e.section===section))?.id;
export function normalizeRoute(section:string,view?:unknown):CandidateRoute{
 const e=entries.find(x=>x.section===section);
 if(!e)return {section:'Executive Dashboard'};
 return e.section===FOOD_COSTING?{section:e.section,view:isCostingView(view)?view:'economics'}:{section:e.section};
}
export function readCandidateRoute(search:string):CandidateRoute{
 const p=new URLSearchParams(search);
 if(p.getAll('pbos').length!==1||p.getAll('view').length>1)return {section:'Executive Dashboard'};
 const e=entries.find(x=>x.id===p.get('pbos'));
 return e?normalizeRoute(e.section,p.get('view')):{section:'Executive Dashboard'};
}
export function candidateRouteQuery(route:CandidateRoute):string{
 const r=normalizeRoute(route.section,route.view);
 const e=entries.find(x=>x.section===r.section);
 if(!e||r.section==='Executive Dashboard')return '';
 const p=new URLSearchParams({pbos:e.id});
 if(r.view)p.set('view',r.view);
 return '?'+p.toString();
}
export type SearchDestination=CandidateRoute&{label:string};
const costingSearch:[CostingView,string,string][]=[
 ['economics','Unit Economics','ingredient batch worksheet recipe costing purchase rate price yield wastage packaging overhead contribution'],
 ['engineering','Menu Engineering','bom approved recipe fifo historical recorded cost demand matrix break even reports'],
 ['lab','New Menu Lab','new menu recipe trial concept'],
];
export function searchCandidateRoutes(query:string):SearchDestination[]{
 const term=query.trim().toLowerCase();
 const top=entries.map(e=>({section:e.section,label:e.section,hay:(e.section+' '+e.aliases).toLowerCase()}));
 const exact=top.find(e=>e.label.toLowerCase()===term);
 if(exact)return [{section:exact.section,label:exact.label}];
 const nested=Object.hasOwn(sections,FOOD_COSTING)?costingSearch.map(([view,label,aliases])=>({section:FOOD_COSTING,view,label,hay:(label+' '+aliases).toLowerCase()})):[];
 const nestedExact=nested.find(e=>e.label.toLowerCase()===term);
 if(nestedExact)return [{section:nestedExact.section,view:nestedExact.view,label:nestedExact.label}];
 const words=term.split(/\s+/);
 const matching=(hay:string)=>words.every(w=>hay.includes(w));
 const sub=term?nested.filter(e=>matching(e.hay)):[];
 return [...top.filter(e=>matching(e.hay)&&!sub.some(s=>s.section===e.section)),...sub].map(({hay:_,...r})=>r);
}
