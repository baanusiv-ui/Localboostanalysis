import {ApprovedEvidence} from './intelligence/ApprovedEvidence';
import React,{useEffect,useState} from 'react';
import {LocalObservations} from './intelligence/LocalObservations';
import {CandidateReportsWorkspace,CandidateAutomationEvidence} from './executive/CandidateReportsWorkspace';
import {LoyaltySummary} from './intelligence/LoyaltySummary';
import {CandidateWhatsappReadiness} from './intelligence/CandidateWhatsappReadiness';
import {StorefrontAvailability} from './intelligence/StorefrontAvailability';
import {SupabaseSalesIntelligence} from './sales/SupabaseSalesIntelligence';
import {SupabaseExecutiveDashboard,type CandidateAccess} from './executive/SupabaseExecutiveDashboard';
import {FoodCostingWorkspace} from './business/FoodCostingWorkspace';
import {SupabaseBusinessIntelligence} from './business/SupabaseBusinessIntelligence';
import {sections} from '../services/section-names.mjs';
import {FOOD_COSTING,normalizeRoute,readCandidateRoute,candidateRouteQuery,groupFor,NAV_GROUPS,type CandidateRoute,type CostingView,isBusinessPeriod} from '../lib/candidateNavigation';
import {CandidateNavigation,CandidateWorkspaceTabs} from './CandidateNavigation';
import {CandidateSearchEvidence} from './intelligence/CandidateSearchEvidence';
import {CandidateProviderEvidence} from './intelligence/CandidateProviderEvidence';
import {CandidateFacilities} from './intelligence/CandidateFacilities';
import {CandidateCitationEvidence} from './intelligence/CandidateCitationEvidence';
import {CandidateGbpPerformance} from './intelligence/CandidateGbpPerformance';
import {CandidateReviewRequestEvidence} from './intelligence/CandidateReviewRequestEvidence';
import {CandidateReviewEvidence} from './intelligence/CandidateReviewEvidence';
import {CandidateAdvisor} from './intelligence/CandidateAdvisor';
import {CandidateGrowthIndex} from './intelligence/CandidateGrowthIndex';
import {useCandidateSalesRange} from './business/useCandidateSalesRange';
import {ConnectionCentre} from './settings/ConnectionCentre';

export function RetainedSections({token,access,scopeKey}:{token:()=>Promise<string|null>;access:CandidateAccess;scopeKey:string}){
 const [route,select]=useState<CandidateRoute>(()=>readCandidateRoute(window.location.search));
 const section=route.section;
 const [lastCostingView,setLastCostingView]=useState<CostingView>(route.view??'economics');
 const [costingVisited,setCostingVisited]=useState(section===FOOD_COSTING);
 const apply=(next:CandidateRoute)=>{select(next);if(next.section===FOOD_COSTING){setLastCostingView(next.view??'economics');setCostingVisited(true);}};
 useEffect(()=>{const pop=()=>apply(readCandidateRoute(window.location.search));window.addEventListener('popstate',pop);return()=>window.removeEventListener('popstate',pop);},[]);
 const go=(next:CandidateRoute)=>{
  const query=candidateRouteQuery(next);
  if(window.location.search!==query||window.location.hash)window.history.pushState(null,'',window.location.pathname+query);
  apply(next);
 };
 const businessPeriod=route.period??'7d';
 const navigate=(name:string,view?:CostingView)=>{
  if(!Object.hasOwn(sections,name))return;
  go(normalizeRoute(name,name===FOOD_COSTING?view??lastCostingView:undefined,groupFor(section)==='business'?route.period:undefined));
 };
 const allowed=access.ok&&access.role==='OWNER'&&access.aal==='aal2';
 const shared=useCandidateSalesRange({token,scopeKey,active:allowed&&(section==='Business Intelligence'||section==='Sales Intelligence'),period:businessPeriod,setPeriod:period=>{if(isBusinessPeriod(period))go(normalizeRoute(section,undefined,period));}});
 const group=NAV_GROUPS.find(g=>g.id===groupFor(section));
 if(!access.ok||access.role!=='OWNER'||access.aal!=='aal2')return <p role="status">Verified owner MFA required.</p>;
 return <div className="candidate-workspace">
 <CandidateNavigation section={section} view={route.view} onNavigate={navigate}/>
 <div className="candidate-content" id="candidate-content">
 <div className="candidate-page-heading"><h2>{group?.label??section}</h2><span className="candidate-mode">Candidate · Not live financial reporting</span></div>
 <CandidateWorkspaceTabs section={section} onNavigate={navigate}/>
 {section==='Executive Dashboard'?<SupabaseExecutiveDashboard key={scopeKey} getAccessToken={token} access={access} scopeKey={scopeKey} onOpenSection={navigate}/>
 :section==='AI Advisor'?<CandidateAdvisor key={'advisor-'+scopeKey} token={token} access={access} scopeKey={scopeKey} onNavigate={navigate}/>
 :section==='Business Intelligence'?<SupabaseBusinessIntelligence key={scopeKey} token={token} access={access} scopeKey={scopeKey} sharedRange={shared} onSales={()=>navigate('Sales Intelligence')} onFoodCosting={()=>navigate(FOOD_COSTING)}/>
 :section===FOOD_COSTING?null
 :section==='Sales Intelligence'?<SupabaseSalesIntelligence key={scopeKey} token={token} access={access} scopeKey={scopeKey} sharedRange={shared}/>
 :section==='Growth Overview'?<CandidateGrowthIndex key={scopeKey} token={token} access={access} scopeKey={scopeKey} onNavigate={navigate}/>
 :section==='Reputation & Sentiment'?<><CandidateReviewEvidence key={scopeKey} token={token} access={access} scopeKey={scopeKey}/><CandidateReviewRequestEvidence key={'review-requests:'+scopeKey} token={token} access={access} scopeKey={scopeKey}/></>
 :section==='Automation Centre'?<CandidateAutomationEvidence key={scopeKey} access={access} onNavigate={navigate}/>
 :section==='Competitor Intelligence'?(access.ok&&access.role==='OWNER'&&access.aal==='aal2'?<LocalObservations key={'competitor:'+scopeKey} token={token} comparison/>:<p role="status">Verified owner MFA required.</p>)
 :section==='Search Intelligence'?<CandidateSearchEvidence key={scopeKey} token={token} access={access} scopeKey={scopeKey} onSettings={()=>navigate('Settings & Connections')}/> 
 :section==='Social & Content Intelligence'?<CandidateProviderEvidence key={scopeKey} mode="social" token={token} access={access} scopeKey={scopeKey} onNavigate={navigate}/>
 :section==='Equipment Intelligence'||section==='Staff & Housekeeping'||section==='Compliance & Inspections'?<CandidateFacilities key={JSON.stringify([scopeKey,section])} kind={section==='Equipment Intelligence'?'equipment':section==='Staff & Housekeeping'?'housekeeping':'compliance'} token={token} access={access} scopeKey={scopeKey}/>
 :section==='Local Intelligence'?<><CandidateGbpPerformance key={scopeKey} token={token} access={access} scopeKey={scopeKey}/><CandidateCitationEvidence key={'citations:'+scopeKey} token={token} access={access} scopeKey={scopeKey}/></>
 :section==='Settings & Connections'?<ConnectionCentre key={'cc:'+scopeKey} token={token} access={access} scopeKey={scopeKey} onNavigate={navigate}/>
 :section==='Reports & Alerts'?<CandidateReportsWorkspace key={scopeKey} access={access} token={token} scopeKey={scopeKey} onNavigate={navigate}/>
 :section==='Customers & Loyalty'?<><LoyaltySummary key={scopeKey} token={token}/><CandidateWhatsappReadiness key={'whatsapp:'+scopeKey} token={token} access={access} scopeKey={scopeKey}/></>
 :section==='Website Management'?<StorefrontAvailability key={scopeKey} token={token}/>
 :section==='Conversion Intelligence'?<CandidateSearchEvidence key={'conversion:'+scopeKey} conversion token={token} access={access} scopeKey={scopeKey} onSettings={()=>navigate('Settings & Connections')}/>
 :<p role="status">This section has no verified candidate source.</p>}
 {costingVisited&&<div key={'costing:'+scopeKey} hidden={section!==FOOD_COSTING}><FoodCostingWorkspace token={token} access={access} scopeKey={scopeKey} active={section===FOOD_COSTING} view={lastCostingView} onViewChange={view=>navigate(FOOD_COSTING,view)}/></div>}
 <ApprovedEvidence key={JSON.stringify([section,scopeKey])} section={section} token={token}/>
 </div></div>;
}
