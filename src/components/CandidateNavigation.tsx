import React,{useState} from 'react';
import {LayoutDashboard,ChartNoAxesCombined,ShoppingBag,Target,Sparkles,Bell,TrendingUp,Search,MapPin,MessageSquareText,MousePointerClick,Star,Settings,Menu,X,Wrench,ClipboardCheck,ShieldCheck,Globe,Users,Workflow,Calculator,Camera} from 'lucide-react';
import {sections} from '../services/section-names.mjs';
const groups=[
 {label:'Overview',items:[['Executive Dashboard',LayoutDashboard],['Business Intelligence',ChartNoAxesCombined],['Food Costing & Menu Engineering',Calculator],['Sales Intelligence',ShoppingBag],['Competitor Intelligence',Target]]},
 {label:'Growth & action',items:[['AI Advisor',Sparkles],['Reports & Alerts',Bell],['Growth Overview',TrendingUp],['Search Intelligence',Search],['Local Intelligence',MapPin],['Social & Content Intelligence',MessageSquareText],['Conversion Intelligence',MousePointerClick],['Reputation & Sentiment',Star]]},
 {label:'Business growth',items:[['Website Management',Globe],['Customers & Loyalty',Users],['Automation Centre',Workflow]]},
 {label:'Outlet operations',items:[['CCTV & SmartConnect',Camera],['Equipment Intelligence',Wrench],['Staff & Housekeeping',ClipboardCheck],['Compliance & Inspections',ShieldCheck]]},
 {label:'Administration',items:[['Settings & Connections',Settings]]}
] as const;
const quick=[['Executive Dashboard','Home',LayoutDashboard],['Growth Overview','Growth',TrendingUp],['AI Advisor','Advisor',Sparkles],['Reports & Alerts','Alerts',Bell]] as const;
export function CandidateNavigation({section,onNavigate}:{section:string;onNavigate:(name:string)=>void}){
 const [expanded,setExpanded]=useState(false);
 const [query,setQuery]=useState('');
 const term=query.trim().toLocaleLowerCase();
 const matches=groups.flatMap(group=>group.items.map(([name])=>name)).filter(name=>Object.hasOwn(sections,name)&&name.toLocaleLowerCase().includes(term));
 const choose=(name:string)=>{if(!Object.hasOwn(sections,name))return;setExpanded(false);setQuery('');onNavigate(name);if(typeof window!=='undefined')window.scrollTo({top:0,behavior:'auto'});};
 return <>
 <form className="candidate-module-search" role="search" aria-label="Find an intelligence module" onSubmit={e=>{e.preventDefault();if(term&&matches.length===1)choose(matches[0]);else setExpanded(true);}}>
  <label className="candidate-search-field"><Search size={20} aria-hidden="true"/><span className="candidate-visually-hidden">Search PBOS modules</span><input type="search" value={query} placeholder="Search intelligence modules…" onChange={e=>{setQuery(e.target.value);setExpanded(true);}}/></label>
  <button className="candidate-search-action" type="submit">Find</button>
  {term&&<button className="candidate-clear-search" type="button" onClick={()=>setQuery('')}>Clear</button>}
  <span className="candidate-visually-hidden" role="status">{term?`${matches.length} matching modules`:''}</span>
 </form>
 <nav className={'candidate-sidebar'+(expanded?' is-open':'')} aria-label="Intelligence modules" id="candidate-module-menu">
  <div className="candidate-nav-title"><strong>Workspace</strong><button type="button" className="candidate-close-menu" aria-label="Close module menu" onClick={()=>setExpanded(false)}><X size={20} aria-hidden="true"/></button></div>
  {groups.filter(group=>group.items.some(([name])=>matches.includes(name))).map(group=><div className="candidate-nav-group" key={group.label}><p>{group.label}</p>{group.items.filter(([name])=>matches.includes(name)).map(([name,Icon])=><button key={name} type="button" aria-current={section===name?'page':undefined} onClick={()=>choose(name)}><Icon size={19} aria-hidden="true"/><span>{name}</span></button>)}</div>)}
  {!matches.length&&<p className="candidate-search-empty">No matching modules. Try another search or clear the filter.</p>}
 </nav>
 <nav className="candidate-bottom-nav" aria-label="Quick navigation">
  {quick.map(([name,label,Icon])=><button key={name} type="button" aria-current={section===name?'page':undefined} onClick={()=>choose(name)}><Icon size={22} aria-hidden="true"/><span>{label}</span></button>)}
  <button type="button" aria-expanded={expanded} aria-controls="candidate-module-menu" onClick={()=>setExpanded(v=>!v)}>{expanded?<X size={22} aria-hidden="true"/>:<Menu size={22} aria-hidden="true"/>}<span>More</span></button>
 </nav></>;
}
