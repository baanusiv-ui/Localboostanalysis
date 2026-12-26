import React,{useEffect,useState} from 'react';
import {SupabaseCompetitorIntelligence} from './competitor/SupabaseCompetitorIntelligence';
import {SupabaseSalesIntelligence} from './sales/SupabaseSalesIntelligence';
import {SupabaseExecutiveDashboard,type CandidateAccess} from './executive/SupabaseExecutiveDashboard';
import {FoodCostingWorkspace} from './business/FoodCostingWorkspace';
import {SupabaseBusinessIntelligence} from './business/SupabaseBusinessIntelligence';
import {CandidateIntelligenceCoverage,isCoverageSection} from './intelligence/CandidateIntelligenceCoverage';
import {sections} from '../services/section-names.mjs';
import {FOOD_COSTING,normalizeRoute,readCandidateRoute,candidateRouteQuery,groupFor,NAV_GROUPS,type CandidateRoute,type CostingView} from '../lib/candidateNavigation';
import {CandidateNavigation} from './CandidateNavigation';
import {CandidateSearchEvidence} from './intelligence/CandidateSearchEvidence';
import {CandidateProviderEvidence} from './intelligence/CandidateProviderEvidence';
import {CandidateFacilities} from './intelligence/CandidateFacilities';
import {CandidateGbpPerformance} from './intelligence/CandidateGbpPerformance';
import {ConnectionCentre} from './settings/ConnectionCentre';

export function RetainedSections({token,access,scopeKey}:{token:()=>Promise<string|null>;access:CandidateAccess;scopeKey:string}){
 const [route,select]=useState<CandidateRoute>(()=>readCandidateRoute(window.location.search));
 const section=route.section;
 const [lastCostingView,setLastCostingView]=useState<CostingView>(route.view??'economics');
 const [costingVisited,setCostingVisited]=useState(section===FOOD_COSTING);
 const apply=(next:CandidateRoute)=>{select(next);if(next.section===FOOD_COSTING){setLastCostingView(next.view??'economics');setCostingVisited(true);}};
 useEffect(()=>{const pop=()=>apply(readCandidateRoute(window.location.search));window.addEventListener('popstate',pop);return()=>window.removeEventListener('popstate',pop);},[]);
 const navigate=(name:string,view?:CostingView)=>{
  if(!Object.hasOwn(sections,name))return;
  const next=normalizeRoute(name,name===FOOD_COSTING?view??lastCostingView:undefined);
  const query=candidateRouteQuery(next);
  if(window.location.search!==query||window.location.hash)window.history.pushState(null,'',window.location.pathname+query);
  apply(next);
 };
 const group=NAV_GROUPS.find(g=>g.id===groupFor(section));
 return <div className="candidate-workspace">
 <CandidateNavigation section={section} view={route.view} onNavigate={navigate}/>
 <div className="candidate-content" id="candidate-content">
 <div className="candidate-page-heading"><p className="candidate-eyebrow">{group?.label??"Intelligence workspace"}</p><h2>{section}</h2><span className="candidate-mode">Candidate · Not live financial reporting</span></div>
 {section==='Executive Dashboard'?<SupabaseExecutiveDashboard key={scopeKey} getAccessToken={token} access={access} scopeKey={scopeKey} onOpenSection={navigate}/>
 :section==='AI Advisor'?<><SupabaseExecutiveDashboard briefing key={'advisor-'+scopeKey} getAccessToken={token} access={access} scopeKey={scopeKey} onOpenSection={navigate}/><CandidateIntelligenceCoverage section={section} token={token} access={access} scopeKey={scopeKey} onNavigate={navigate}/></>
 :section==='Business Intelligence'?<SupabaseBusinessIntelligence key={scopeKey} token={token} access={access} scopeKey={scopeKey} onSales={()=>navigate('Sales Intelligence')} onFoodCosting={()=>navigate(FOOD_COSTING)}/>
 :section===FOOD_COSTING?null
 :section==='Sales Intelligence'?<SupabaseSalesIntelligence key={scopeKey} token={token} access={access} scopeKey={scopeKey}/>
 :section==='Competitor Intelligence'?<SupabaseCompetitorIntelligence key={scopeKey} token={token} access={access} scopeKey={scopeKey}/>
 :section==='Search Intelligence'?<CandidateSearchEvidence key={scopeKey} token={token} access={access} scopeKey={scopeKey} onSettings={()=>navigate('Settings & Connections')}/> 
 :section==='Social & Content Intelligence'?<CandidateProviderEvidence key={scopeKey} mode="social" token={token} access={access} scopeKey={scopeKey} onNavigate={navigate}/>
 :section==='Equipment Intelligence'||section==='Staff & Housekeeping'||section==='Compliance & Inspections'?<CandidateFacilities key={JSON.stringify([scopeKey,section])} kind={section==='Equipment Intelligence'?'equipment':section==='Staff & Housekeeping'?'housekeeping':'compliance'} token={token} access={access} scopeKey={scopeKey}/>
 :isCoverageSection(section)?<CandidateIntelligenceCoverage key={JSON.stringify([scopeKey,section])} section={section} token={token} access={access} scopeKey={scopeKey} onNavigate={navigate}/>
 :<p role="status">This section has no verified candidate source.</p>}
 {costingVisited&&<div key={'costing:'+scopeKey} hidden={section!==FOOD_COSTING}><FoodCostingWorkspace token={token} access={access} scopeKey={scopeKey} active={section===FOOD_COSTING} view={lastCostingView} onViewChange={view=>navigate(FOOD_COSTING,view)}/></div>}
 {section==='Settings & Connections'&&<ConnectionCentre key={'cc:'+scopeKey} token={token} access={access} scopeKey={scopeKey} onNavigate={navigate}/>}
 {section==='Local Intelligence'&&<CandidateGbpPerformance key={scopeKey} token={token} access={access} scopeKey={scopeKey}/>}
 </div></div>;
}
