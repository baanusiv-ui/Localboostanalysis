import {ownerAssurance} from '../security/owner-session.mjs';
import {registry,FOOD_COSTING} from '../services/section-names.mjs';
export {FOOD_COSTING};
export const COSTING_VIEWS=[['economics','Unit Economics'],['engineering','Menu Engineering'],['lab','New Menu Lab']] as const;
export type CostingView=typeof COSTING_VIEWS[number][0];
export type BusinessPeriod='today'|'yesterday'|'7d'|'30d';
export const ADMIN_VIEWS=[['connections','Connections'],['security','Security'],['preferences','Preferences'],['backup','Backup & access history']] as const;
export type AdminView=typeof ADMIN_VIEWS[number][0];
export const SEARCH_VIEWS=['SEO','AEO','GEO','AIO'] as const;
export const REPORT_VIEWS=[['reports','Report library'],['alerts','Alert sources']] as const;
export const AUTOMATION_VIEWS=[['workflows','Workflows'],['schedules','Schedules'],['history','Run history'],['recovery','Recovery']] as const;
const views={
 settings:ADMIN_VIEWS,automation:AUTOMATION_VIEWS,reports:REPORT_VIEWS,
 search:SEARCH_VIEWS.map(id=>[id,id] as const),'food-costing':COSTING_VIEWS
};
export type CandidateView=typeof views[keyof typeof views][number][0];
export type NestedNavigation={selectedView?:CandidateView;onViewChange?:(value:CandidateView)=>void};
export function selectedViewFor<T extends string>(options:readonly (readonly [T,string])[],view:unknown):T{
 return (options.find(([id])=>id===view)??options[0])[0];
}
export const isAdminView=(v:unknown):v is AdminView=>ADMIN_VIEWS.some(([id])=>id===v);
export type CandidateRoute={section:string;view?:CandidateView;period?:BusinessPeriod};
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
 snapshots?:Record<string,string>;
};
type Group={id:string;shortcut?:string;label:string;entries:Entry[]};
export const NAV_GROUPS:Group[]=registry.map(group=>({
 ...group,entries:group.entries.filter(item=>item.visibility==='active') as Entry[]
})).filter(group=>group.entries.length);
const entries=NAV_GROUPS.flatMap(g=>g.entries);
export const entryFor=(section:string)=>entries.find(item=>item.section===section);
export const CANDIDATE_SECTIONS=entries.map(item=>item.section);
export function canOpen(section:string,access:{ok:boolean;role?:string;aal?:string}){
 const item=entryFor(section);
 return access.ok&&access.role==='OWNER'&&ownerAssurance(access)&&!!item?.roles.includes('owner')
  &&item.permissions.every(p=>p==='pbos:read'||p==='pbos:admin');
}
export const isCostingView=(v:unknown):v is CostingView=>COSTING_VIEWS.some(([id])=>id===v);
export const groupFor=(section:string)=>NAV_GROUPS.find(g=>g.entries.some(e=>e.section===section))?.id;
export function normalizeRoute(section:string,view?:unknown,period?:unknown):CandidateRoute{
 const e=entryFor(section);
 if(!e)return {section:'Executive Dashboard'};
 const route:CandidateRoute={section};
 const options=views[e.id as keyof typeof views];
 if(options&&typeof view==='string'){
  const match=options.find(([key])=>key===view);
  if(match)route.view=match[0];
 }
 if(section===FOOD_COSTING)route.view=isCostingView(view)?view:'economics';
 if(isBusinessPeriod(period)&&(['executive','business','costing'].includes(groupFor(section)!)||e.id==='growth'))route.period=period;
 return route;
}
export function readCandidateRoute(search:string):CandidateRoute{
 const p=new URLSearchParams(search);
 if(p.getAll('pbos').length!==1||p.getAll('view').length>1||p.getAll('period').length>1)return {section:'Executive Dashboard'};
 const e=entries.find(x=>x.id===p.get('pbos'));
 return e?normalizeRoute(e.section,p.get('view'),p.get('period')):{section:'Executive Dashboard'};
}
export function candidateRouteQuery(route:CandidateRoute):string{
 const r=normalizeRoute(route.section,route.view,route.period);
 const e=entryFor(r.section);
 if(!e||(!r.period&&r.section==='Executive Dashboard'))return '';
 const p=new URLSearchParams({pbos:e.id});
 if(r.view)p.set('view',r.view);
 if(r.period)p.set('period',r.period);
 return '?'+p.toString();
}
export type SearchDestination=CandidateRoute&{label:string};
const costingAliases:Record<CostingView,string>={
 economics:'ingredient batch worksheet recipe costing purchase rate price yield wastage packaging overhead contribution',
 engineering:'bom approved recipe fifo historical recorded cost demand matrix break even reports',
 lab:'new menu recipe trial concept',
};
export function searchCandidateRoutes(query:string):SearchDestination[]{
 const term=query.trim().toLowerCase();
 const workspace=NAV_GROUPS.find(group=>group.label.toLowerCase()===term);
 if(workspace)return [{section:workspace.entries[0].section,label:workspace.label}];
 const top=entries.map(e=>({section:e.section,label:e.section,hay:(e.section+' '+e.aliases).toLowerCase()}));
 const exact=top.find(e=>e.label.toLowerCase()===term);
 if(exact)return [{section:exact.section,label:exact.label}];
 const nested=CANDIDATE_SECTIONS.includes(FOOD_COSTING)?COSTING_VIEWS.map(([view,label])=>({section:FOOD_COSTING,view,label,hay:(label+' '+costingAliases[view]).toLowerCase()})):[];
 for(const item of entries){
  const options=views[item.id as keyof typeof views];
  const match=options?.find(([id,label])=>label.toLowerCase()===term||id.toLowerCase()===term);
  if(match)return [{section:item.section,view:match[0],label:match[1]}];
 }
 const words=term.split(/\s+/);
 const matching=(hay:string)=>words.every(w=>hay.includes(w));
 const sub=term?nested.filter(e=>matching(e.hay)):[];
 return [...top.filter(e=>matching(e.hay)&&!sub.some(s=>s.section===e.section)),...sub].map(({hay:_,...r})=>r);
}
