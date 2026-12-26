import {sections} from '../services/section-names.mjs';
export const FOOD_COSTING='Food Costing & Menu Engineering';
export const COSTING_VIEWS=[['economics','Unit Economics'],['engineering','Menu Engineering'],['lab','New Menu Lab']] as const;
export type CostingView=typeof COSTING_VIEWS[number][0];
export type BusinessPeriod='today'|'yesterday'|'7d'|'30d';
export type CandidateRoute={section:string;view?:CostingView;period?:BusinessPeriod};
export const isBusinessPeriod=(v:unknown):v is BusinessPeriod=>['today','yesterday','7d','30d'].includes(v as string);
export type ModuleVisibility='active'|'hidden'|'retired';
export type ModuleReadiness='verified'|'partial'|'unavailable';
export type Entry={
 section:string;
 id:string;
 aliases:string;
 visibility:ModuleVisibility;
 readiness:ModuleReadiness;
 roles:readonly string[];
 permissions:readonly string[];
 connectors:readonly string[];
};
type Group={id:string;label:string;entries:Entry[]};
const entry=(
 section:string,
 id:string,
 aliases='',
 opts?:Partial<Pick<Entry,'visibility'|'readiness'|'roles'|'permissions'|'connectors'>>
):Entry=>({
 section,
 id,
 aliases,
 visibility:opts?.visibility??'active',
 readiness:opts?.readiness??'partial',
 roles:opts?.roles??['owner'],
 permissions:opts?.permissions??['pbos:read'],
 connectors:opts?.connectors??[],
});
const definitions:Group[]=[
 {id:'executive',label:'Executive Dashboard',entries:[
  entry('Executive Dashboard','home','overview executive',{connectors:['pos','supabase']}),
 ]},
 {id:'business',label:'Business Intelligence',entries:[
  entry('Business Intelligence','business','analytics performance',{connectors:['pos']}),
  entry('Sales Intelligence','sales','transactions revenue',{connectors:['pos']}),
  entry('Competitor Intelligence','competitors','competitor radar',{readiness:'unavailable'}),
  entry('Growth Overview','growth','targets growth marketing return',{readiness:'unavailable',connectors:['google','meta']}),
 ]},
 {id:'costing',label:FOOD_COSTING,entries:[entry(FOOD_COSTING,'food-costing','recipe ingredients purchase costs profitability',{connectors:['pos']})]},
 {id:'growth',label:'Digital Growth',entries:[
  entry('Search Intelligence','search','seo aeo geo aio search console',{connectors:['gsc']}),
  entry('Local Intelligence','local','google business profile gbp maps',{connectors:['gbp']}),
  entry('Social & Content Intelligence','social','facebook instagram content studio',{connectors:['meta']}),
  entry('Conversion Intelligence','conversion','ga4 conversion',{connectors:['ga4']}),
  entry('Website Management','website','storefront menu sync',{connectors:['website']}),
 ]},
 {id:'customers',label:'Customer Intelligence',entries:[
  entry('Customers & Loyalty','customers','crm rewards loyalty',{connectors:['pos','whatsapp']}),
  entry('Reputation & Sentiment','reputation','reviews review responder',{readiness:'unavailable',connectors:['gbp']}),
 ]},
 {id:'operations',label:'Outlet Operations',entries:[
  entry('Equipment Intelligence','equipment','asset maintenance breakdown energy kwh',{connectors:['supabase']}),
  entry('CCTV & SmartConnect','smartconnect','cctv camera ai footfall wifi',{readiness:'partial',connectors:['smartconnect']}),
  entry('Staff & Housekeeping','housekeeping','hygiene cleaning opening closing duties',{connectors:['supabase']}),
  entry('Compliance & Inspections','compliance','licence license fssai gst expiry renewal safety',{connectors:['supabase']}),
 ]},
 {id:'ai',label:'AI Advisor',entries:[entry('AI Advisor','advisor','recommendations',{connectors:['gemini']})]},
 {id:'automation',label:'Automation & Reports',entries:[
  entry('Reports & Alerts','reports','priority alerts scheduled reports csv',{connectors:['supabase']}),
  entry('Automation Centre','automation','workflows recovery',{readiness:'unavailable',connectors:['supabase']}),
 ]},
 {id:'admin',label:'Administration',entries:[
  entry('Settings & Connections','settings','outlet profile users permissions roles backup audit whatsapp integrations',{roles:['owner'],permissions:['pbos:admin'],connectors:['supabase']}),
 ]},
];
export const CANDIDATE_SECTIONS=Object.keys(sections) as (keyof typeof sections)[];
const active=definitions.map(g=>({
 ...g,
 entries:g.entries.filter(e=>e.visibility==='active'&&Object.hasOwn(sections,e.section)),
}));
export const NAV_GROUPS=active.filter(g=>g.entries.length);
const entries=NAV_GROUPS.flatMap(g=>g.entries);
export const isCostingView=(v:unknown):v is CostingView=>COSTING_VIEWS.some(([id])=>id===v);
export const groupFor=(section:string)=>NAV_GROUPS.find(g=>g.entries.some(e=>e.section===section))?.id;
export function normalizeRoute(section:string,view?:unknown,period?:unknown):CandidateRoute{
 const e=entries.find(x=>x.section===section);
 if(!e)return {section:'Executive Dashboard'};
 return e.section===FOOD_COSTING?{section:e.section,view:isCostingView(view)?view:'economics'}:groupFor(e.section)==='business'&&isBusinessPeriod(period)?{section:e.section,period}:{section:e.section};
}
export function readCandidateRoute(search:string):CandidateRoute{
 const p=new URLSearchParams(search);
 if(p.getAll('pbos').length!==1||p.getAll('view').length>1||p.getAll('period').length>1)return {section:'Executive Dashboard'};
 const e=entries.find(x=>x.id===p.get('pbos'));
 return e?normalizeRoute(e.section,p.get('view'),p.get('period')):{section:'Executive Dashboard'};
}
export function candidateRouteQuery(route:CandidateRoute):string{
 const r=normalizeRoute(route.section,route.view,route.period);
 const e=entries.find(x=>x.section===r.section);
 if(!e||r.section==='Executive Dashboard')return '';
 const p=new URLSearchParams({pbos:e.id});
 if(r.view)p.set('view',r.view);
 if(r.period)p.set('period',r.period);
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
