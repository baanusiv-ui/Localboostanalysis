import {ApprovedEvidence} from './intelligence/ApprovedEvidence';
import React,{useEffect,useState} from 'react';
import {LocalObservations} from './intelligence/LocalObservations';
import {CandidateReportsWorkspace,CandidateAutomationEvidence} from './executive/CandidateReportsWorkspace';
import {LoyaltySummary} from './intelligence/LoyaltySummary';
import {PosCustomerReceiptCoverage} from './intelligence/PosCustomerReceiptCoverage';
import {CandidateWhatsappInbox} from './intelligence/CandidateWhatsappInbox';
import {CandidateWhatsappReadiness} from './intelligence/CandidateWhatsappReadiness';
import {StorefrontAvailability} from './intelligence/StorefrontAvailability';
import {SupabaseSalesIntelligence} from './sales/SupabaseSalesIntelligence';
import {SupabaseExecutiveDashboard,type CandidateAccess} from './executive/SupabaseExecutiveDashboard';
import {FoodCostingWorkspace} from './business/FoodCostingWorkspace';
import {SupabaseBusinessIntelligence} from './business/SupabaseBusinessIntelligence';
import {isCostingView,isAdminView,type CandidateView,entryFor,canOpen,FOOD_COSTING,normalizeRoute,readCandidateRoute,candidateRouteQuery,groupFor,NAV_GROUPS,type CandidateRoute,type CostingView,isBusinessPeriod} from '../lib/candidateNavigation';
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
 const [lastCostingView,setLastCostingView]=useState<CostingView>(isCostingView(route.view)?route.view:'economics');
 const [costingVisited,setCostingVisited]=useState(section===FOOD_COSTING);
 const apply=(next:CandidateRoute)=>{select(next);if(next.section===FOOD_COSTING){setLastCostingView(isCostingView(next.view)?next.view:'economics');setCostingVisited(true);}};
 useEffect(()=>{const pop=()=>apply(readCandidateRoute(window.location.search));window.addEventListener('popstate',pop);return()=>window.removeEventListener('popstate',pop);},[]);
 const go=(next:CandidateRoute)=>{
  const query=candidateRouteQuery(next);
  if(window.location.search!==query||window.location.hash)window.history.pushState(null,'',window.location.pathname+query);
  apply(next);
 };
 const businessPeriod=route.period??'7d';
 const navigate=(name:string,view?:CandidateView)=>{
  if(!canOpen(name,access))return;
  go(normalizeRoute(name,name===FOOD_COSTING?view??lastCostingView:view,route.period));
 };
 const id=entryFor(section)?.id;
 const allowed=canOpen(section,access);
 const nested={selectedView:route.view,onViewChange:(view:CandidateView)=>navigate(section,view)};
 const periodProps={selectedPeriod:businessPeriod,onPeriodChange:(period:unknown)=>{
  if(isBusinessPeriod(period))go(normalizeRoute(section,route.view,period));
 }};
 const shared=useCandidateSalesRange({token,scopeKey,active:allowed&&(id==='business'||id==='sales'),period:businessPeriod,setPeriod:periodProps.onPeriodChange});
 const group=NAV_GROUPS.find(g=>g.id===groupFor(section));
 if(!allowed)return <p role="status">Verified owner sign-in required.</p>;
 return <div className="candidate-workspace">
 <CandidateNavigation section={section} view={route.view} onNavigate={navigate}/>
 <div key={scopeKey} className="candidate-content" id="candidate-content">
 <div className="candidate-page-heading"><h2>{group?.label??section}</h2><span className="candidate-mode">Candidate · Not live financial reporting</span></div>
 <CandidateWorkspaceTabs section={section} onNavigate={navigate}/>
 {id==='home'?<SupabaseExecutiveDashboard {...periodProps} key={scopeKey} getAccessToken={token} access={access} scopeKey={scopeKey} onOpenSection={navigate}/>
 :id==='advisor'?<CandidateAdvisor key={'advisor-'+scopeKey} token={token} access={access} scopeKey={scopeKey} onNavigate={navigate}/>
 :id==='business'?<SupabaseBusinessIntelligence key={scopeKey} token={token} access={access} scopeKey={scopeKey} sharedRange={shared} onSales={()=>navigate('Sales Intelligence')} onFoodCosting={()=>navigate(FOOD_COSTING)} onNavigate={navigate}/>
 :section===FOOD_COSTING?null
 :id==='sales'?<SupabaseSalesIntelligence key={scopeKey} token={token} access={access} scopeKey={scopeKey} sharedRange={shared}/>
 :id==='growth'?<CandidateGrowthIndex key={scopeKey} token={token} access={access} scopeKey={scopeKey} onNavigate={navigate}/>
 :id==='reputation'?<><CandidateReviewEvidence key={scopeKey} token={token} access={access} scopeKey={scopeKey}/><CandidateReviewRequestEvidence key={'review-requests:'+scopeKey} token={token} access={access} scopeKey={scopeKey}/></>
 :id==='automation'?<CandidateAutomationEvidence {...nested} key={scopeKey} access={access} onNavigate={navigate}/>
 :id==='competitors'?<LocalObservations key={'competitor:'+scopeKey} token={token} comparison/>
 :id==='search'?<CandidateSearchEvidence {...nested} key={scopeKey} token={token} access={access} scopeKey={scopeKey} onSettings={()=>navigate('Settings & Connections')}/>
 :id==='social'?<CandidateProviderEvidence key={scopeKey} mode="social" token={token} access={access} scopeKey={scopeKey} onNavigate={navigate}/>
 :id==='smartconnect'?<section aria-label="CCTV & SmartConnect">
   <h3>CCTV &amp; SmartConnect</h3>
   <p>Private connection status is recorded at snapshot time. Read approved aggregate counts only. Live video and camera controls are unavailable here.</p>
 </section>
 :id==='equipment'||id==='housekeeping'||id==='compliance'?<CandidateFacilities key={JSON.stringify([scopeKey,section])} kind={id} token={token} access={access} scopeKey={scopeKey}/>
 :id==='local'?<><CandidateGbpPerformance key={scopeKey} token={token} access={access} scopeKey={scopeKey}/><CandidateCitationEvidence key={'citations:'+scopeKey} token={token} access={access} scopeKey={scopeKey}/></>
 :id==='settings'?<ConnectionCentre selectedView={isAdminView(route.view)?route.view:'connections'} onViewChange={view=>navigate(section,view)} key={'cc:'+scopeKey} token={token} access={access} scopeKey={scopeKey} onNavigate={navigate}/>
 :id==='reports'?<CandidateReportsWorkspace {...nested} key={scopeKey} access={access} token={token} scopeKey={scopeKey} onNavigate={navigate}/>
 :id==='customers'?<>
   <CandidateWhatsappInbox key={'inbox:'+scopeKey} token={token} access={access} scopeKey={scopeKey}/>
   <details className="rounded-xl border p-4"><summary className="cursor-pointer font-semibold">POS receipts & website menu</summary>
    <p>Outlet totals and website availability only. Masked contacts are not linked to individual purchases.</p>
    <PosCustomerReceiptCoverage key={'coverage:'+scopeKey} token={token} access={access} scopeKey={scopeKey}/>
    <StorefrontAvailability key={'web:'+scopeKey} token={token}/>
   </details>
   <CandidateWhatsappReadiness key={'whatsapp:'+scopeKey} token={token} access={access} scopeKey={scopeKey}/>
   <LoyaltySummary key={scopeKey} token={token}/>
  </>
 :id==='website'?<>
   <StorefrontAvailability key={scopeKey} token={token}/>
   <section aria-label="Website campaign">
    <h3>Website QR campaign</h3>
    <p>Use your separate website admin sign-in for registrations and the website inbox. PBOS WhatsApp stays independent.</p>
    <a href="https://96degree.co.in/admin?conversation=" target="_blank" rel="noopener noreferrer" className="underline">Open Web V2 campaign in a new tab</a>
   </section>
  </>
 :id==='conversion'?<CandidateSearchEvidence key={'conversion:'+scopeKey} conversion token={token} access={access} scopeKey={scopeKey} onSettings={()=>navigate('Settings & Connections')}/>
 :<p role="status">This section has no verified candidate source.</p>}
 {costingVisited&&<div key={'costing:'+scopeKey} hidden={section!==FOOD_COSTING}><FoodCostingWorkspace {...periodProps} token={token} access={access} scopeKey={scopeKey} active={section===FOOD_COSTING} view={lastCostingView} onViewChange={view=>navigate(FOOD_COSTING,view)}/></div>}
 <ApprovedEvidence view={route.view} key={JSON.stringify([section,scopeKey])} section={section} token={token}/>
 </div></div>;
}
