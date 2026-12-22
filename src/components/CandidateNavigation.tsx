import React,{useEffect,useState} from 'react';
import {LayoutDashboard,ChartNoAxesCombined,ShoppingBag,Target,Sparkles,Bell,TrendingUp,Search,MapPin,MessageSquareText,MousePointerClick,Star,Settings,Menu,X,Wrench,ClipboardCheck,ShieldCheck,Globe,Users,Workflow,Calculator,Camera,ChevronDown,ChevronRight} from 'lucide-react';
import {NAV_GROUPS,groupFor,searchCandidateRoutes,type CostingView} from '../lib/candidateNavigation';
const icons:Record<string,typeof LayoutDashboard>={
 'Executive Dashboard':LayoutDashboard,'Business Intelligence':ChartNoAxesCombined,'Food Costing & Menu Engineering':Calculator,'Sales Intelligence':ShoppingBag,'Competitor Intelligence':Target,'AI Advisor':Sparkles,'Reports & Alerts':Bell,'Growth Overview':TrendingUp,'Search Intelligence':Search,'Local Intelligence':MapPin,'Social & Content Intelligence':MessageSquareText,'Conversion Intelligence':MousePointerClick,'Reputation & Sentiment':Star,'Website Management':Globe,'Customers & Loyalty':Users,'Automation Centre':Workflow,'Equipment Intelligence':Wrench,'Staff & Housekeeping':ClipboardCheck,'Compliance & Inspections':ShieldCheck,'Settings & Connections':Settings,'CCTV & SmartConnect':Camera
};
const quick=[['Executive Dashboard','Home',LayoutDashboard],['Growth Overview','Growth',TrendingUp],['AI Advisor','Advisor',Sparkles],['Reports & Alerts','Alerts',Bell]] as const;
export function CandidateNavigation({section,view,onNavigate}:{section:string;view?:CostingView;onNavigate:(name:string,view?:CostingView)=>void}){
 const [expanded,setExpanded]=useState(false),[query,setQuery]=useState('');
 const [openGroups,setOpenGroups]=useState<string[]>(()=>[groupFor(section)??'business']);
 const term=query.trim();
 const matches=searchCandidateRoutes(term);
 useEffect(()=>{const group=groupFor(section);if(group)setOpenGroups(old=>old.includes(group)?old:[...old,group]);},[section]);
 const choose=(name:string,targetView?:CostingView)=>{setExpanded(false);setQuery('');const group=groupFor(name);if(group)setOpenGroups(old=>old.includes(group)?old:[...old,group]);if(targetView)onNavigate(name,targetView);else onNavigate(name);if(typeof window!=='undefined')window.scrollTo({top:0,behavior:'auto'});};
 return <>
 <form className="candidate-module-search" role="search" aria-label="Find an intelligence module" onSubmit={e=>{e.preventDefault();if(term&&matches.length===1)choose(matches[0].section,matches[0].view);else setExpanded(true);}}>
  <label className="candidate-search-field"><Search size={20} aria-hidden="true"/><span className="candidate-visually-hidden">Search PBOS modules</span><input type="search" value={query} placeholder="Find modules, BOM, licences…" onChange={e=>{setQuery(e.target.value);setExpanded(true);}}/></label>
  <button className="candidate-search-action" type="submit">Find</button>
  {term&&<button className="candidate-clear-search" type="button" onClick={()=>setQuery('')}>Clear</button>}
  <span className="candidate-visually-hidden" role="status">{term?matches.length+' matching destinations':''}</span>
 </form>
 <nav className={'candidate-sidebar'+(expanded?' is-open':'')} aria-label="Intelligence modules" id="candidate-module-menu" onKeyDown={e=>{if(e.key==='Escape')setExpanded(false);}}>
  <div className="candidate-nav-title"><strong>Workspace</strong><button type="button" className="candidate-close-menu" aria-label="Close module menu" onClick={()=>setExpanded(false)}><X size={20} aria-hidden="true"/></button></div>
  {NAV_GROUPS.map(group=>{
   const items=matches.filter(m=>group.entries.some(e=>e.section===m.section));
   if(!items.length)return null;
   const open=Boolean(term)||openGroups.includes(group.id);
   return <div className="candidate-nav-group" key={group.id}>
    <button className="candidate-group-toggle" type="button" aria-label={group.label+' group'} aria-expanded={open} aria-controls={'candidate-group-'+group.id} onClick={()=>setOpenGroups(old=>old.includes(group.id)?old.filter(g=>g!==group.id):[...old,group.id])}><span>{group.label}</span>{open?<ChevronDown size={16} aria-hidden="true"/>:<ChevronRight size={16} aria-hidden="true"/>}</button>
    <div id={'candidate-group-'+group.id} className="candidate-group-items" hidden={!open}>
     {items.map(item=>{const Icon=icons[item.section]??Settings;return <button className="candidate-module-link" key={item.section+':'+(item.view??'')} type="button" aria-current={section===item.section&&(!item.view||item.view===view)?'page':undefined} onClick={()=>choose(item.section,item.view)}><Icon size={19} aria-hidden="true"/><span>{item.label}{item.view&&<small>Food Costing</small>}</span></button>;})}
    </div>
   </div>;
  })}
  {!matches.length&&<p className="candidate-search-empty">No matching modules. Try another search or clear the filter.</p>}
 </nav>
 <nav className="candidate-bottom-nav" aria-label="Quick navigation">
  {quick.map(([name,label,Icon])=><button key={name} type="button" aria-current={section===name?'page':undefined} onClick={()=>choose(name)}><Icon size={22} aria-hidden="true"/><span>{label}</span></button>)}
  <button type="button" aria-expanded={expanded} aria-controls="candidate-module-menu" onClick={()=>setExpanded(v=>!v)}>{expanded?<X size={22} aria-hidden="true"/>:<Menu size={22} aria-hidden="true"/>}<span>More</span></button>
 </nav></>;
}
