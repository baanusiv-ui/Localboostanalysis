import React,{useState} from 'react';
import {LayoutDashboard,ChartNoAxesCombined,Calculator,TrendingUp,Users,Store,Sparkles,Workflow,Settings,Search,Menu,X} from 'lucide-react';
import {NAV_GROUPS,groupFor,searchCandidateRoutes,type CostingView} from '../lib/candidateNavigation';
const icons:Record<string,typeof LayoutDashboard>={executive:LayoutDashboard,business:ChartNoAxesCombined,costing:Calculator,growth:TrendingUp,customers:Users,operations:Store,ai:Sparkles,automation:Workflow,admin:Settings};
const quick=[['Executive Dashboard','Home',LayoutDashboard],['Search Intelligence','Growth',TrendingUp],['AI Advisor','Advisor',Sparkles],['Reports & Alerts','Reports',Workflow]] as const;
export function CandidateNavigation({section,view,onNavigate}:{section:string;view?:CostingView;onNavigate:(name:string,view?:CostingView)=>void}){
 const [expanded,setExpanded]=useState(false),[query,setQuery]=useState('');
 const term=query.trim(),matches=searchCandidateRoutes(term),active=groupFor(section);
 const choose=(name:string,targetView?:CostingView)=>{setExpanded(false);setQuery('');if(targetView)onNavigate(name,targetView);else onNavigate(name);if(typeof window!=='undefined')window.scrollTo({top:0,behavior:'auto'});};
 return <>
 <form className="candidate-module-search" role="search" aria-label="Find an intelligence module" onSubmit={e=>{e.preventDefault();if(term&&matches.length===1)choose(matches[0].section,matches[0].view);else setExpanded(true);}}>
  <label className="candidate-search-field"><Search size={20} aria-hidden="true"/><span className="candidate-visually-hidden">Search PBOS modules</span><input type="search" value={query} placeholder="Find modules, BOM, licences…" onChange={e=>{setQuery(e.target.value);setExpanded(true);}}/></label>
  <button className="candidate-search-action" type="submit">Find</button>
  {term&&<button className="candidate-clear-search" type="button" onClick={()=>setQuery('')}>Clear</button>}
  <span className="candidate-visually-hidden" role="status">{term?matches.length+' matching destinations':''}</span>
 </form>
 <nav className={'candidate-sidebar candidate-nine-workspaces'+(expanded?' is-open':'')} aria-label="Intelligence modules" id="candidate-module-menu" onKeyDown={e=>{if(e.key==='Escape')setExpanded(false);}}>
  <div className="candidate-nav-title"><strong>{term?'Search results':'Workspaces'}</strong><button type="button" className="candidate-close-menu" aria-label="Close module menu" onClick={()=>setExpanded(false)}><X size={20} aria-hidden="true"/></button></div>
  {term?matches.map(item=><button className="candidate-module-link" key={item.section+':'+(item.view??'')} type="button" aria-current={section===item.section&&(!item.view||item.view===view)?'page':undefined} onClick={()=>choose(item.section,item.view)}>{item.label}</button>):NAV_GROUPS.map(g=>{const Icon=icons[g.id]??Settings;return <button className="candidate-module-link" key={g.id} type="button" aria-current={active===g.id?'page':undefined} onClick={()=>choose(active===g.id?section:g.entries[0].section)}><Icon size={20} aria-hidden="true"/><span>{g.label}</span></button>;})}
  {term&&!matches.length&&<p className="candidate-search-empty">No matching modules. Try another search or clear the filter.</p>}
 </nav>
 <nav className="candidate-bottom-nav" aria-label="Quick navigation">
  {quick.map(([name,label,Icon])=><button key={name} type="button" aria-current={active===groupFor(name)?'page':undefined} onClick={()=>choose(name)}><Icon size={22} aria-hidden="true"/><span>{label}</span></button>)}
  <button type="button" aria-expanded={expanded} aria-controls="candidate-module-menu" onClick={()=>setExpanded(v=>!v)}>{expanded?<X size={22} aria-hidden="true"/>:<Menu size={22} aria-hidden="true"/>}<span>More</span></button>
 </nav></>;
}
export function CandidateWorkspaceTabs({section,onNavigate}:{section:string;onNavigate:(name:string)=>void}){
 const group=NAV_GROUPS.find(g=>g.id===groupFor(section));
 if(!group||group.entries.length<2)return null;
 return <nav className="candidate-workspace-tabs" aria-label={group.label+' tabs'}>{group.entries.map(entry=><button className="candidate-workspace-tab" key={entry.id} type="button" aria-current={entry.section===section?'page':undefined} onClick={()=>onNavigate(entry.section)}>{entry.section}</button>)}</nav>;
}
