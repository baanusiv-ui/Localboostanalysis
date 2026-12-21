import React,{useState} from 'react';
import {SupabaseCompetitorIntelligence} from './competitor/SupabaseCompetitorIntelligence';
import {SupabaseSalesIntelligence} from './sales/SupabaseSalesIntelligence';
import {SupabaseExecutiveDashboard,type CandidateAccess} from './executive/SupabaseExecutiveDashboard';
import {FoodCostingWorkspace} from './business/FoodCostingWorkspace';
import {SupabaseBusinessIntelligence} from './business/SupabaseBusinessIntelligence';
import {CandidateIntelligenceCoverage,isCoverageSection} from './intelligence/CandidateIntelligenceCoverage';
import {sections} from '../services/section-names.mjs';
import {CandidateNavigation} from './CandidateNavigation';
import {CandidateSearchEvidence} from './intelligence/CandidateSearchEvidence';
import {CandidateProviderEvidence} from './intelligence/CandidateProviderEvidence';
import {CandidateFacilities} from './intelligence/CandidateFacilities';
import {CandidateGbpPerformance} from './intelligence/CandidateGbpPerformance';

export function RetainedSections({token,access,scopeKey}:{token:()=>Promise<string|null>;access:CandidateAccess;scopeKey:string}){
 const [section,select]=useState('Executive Dashboard');
 const navigate=(name:string)=>{if(Object.hasOwn(sections,name))select(name);};
 return <div className="candidate-workspace">
 <CandidateNavigation section={section} onNavigate={navigate}/>
 <div className="candidate-content" id="candidate-content">
 <div className="candidate-page-heading"><p className="candidate-eyebrow">Intelligence workspace</p><h2>{section}</h2><span className="candidate-mode">Candidate · Not live financial reporting</span></div>
 {section==='Executive Dashboard'?<SupabaseExecutiveDashboard key={scopeKey} getAccessToken={token} access={access} scopeKey={scopeKey} onOpenSection={navigate}/>
 :section==='AI Advisor'?<><SupabaseExecutiveDashboard briefing key={'advisor-'+scopeKey} getAccessToken={token} access={access} scopeKey={scopeKey} onOpenSection={navigate}/><CandidateIntelligenceCoverage section={section} token={token} access={access} scopeKey={scopeKey} onNavigate={navigate}/></>
 :section==='Business Intelligence'?<SupabaseBusinessIntelligence key={scopeKey} token={token} access={access} scopeKey={scopeKey} onSales={()=>navigate('Sales Intelligence')}/>
 :section==='Food Costing & Menu Engineering'?<FoodCostingWorkspace key={scopeKey} token={token} access={access} scopeKey={scopeKey}/>
 :section==='Sales Intelligence'?<SupabaseSalesIntelligence key={scopeKey} token={token} access={access} scopeKey={scopeKey}/>
 :section==='Competitor Intelligence'?<SupabaseCompetitorIntelligence key={scopeKey} token={token} access={access} scopeKey={scopeKey}/>
 :section==='Search Intelligence'?<CandidateSearchEvidence key={scopeKey} token={token} access={access} scopeKey={scopeKey} onSettings={()=>navigate('Settings & Connections')}/> 
 :section==='Social & Content Intelligence'?<CandidateProviderEvidence key={scopeKey} mode="social" token={token} access={access} scopeKey={scopeKey} onNavigate={navigate}/>
 :section==='Equipment Intelligence'||section==='Staff & Housekeeping'||section==='Compliance & Inspections'?<CandidateFacilities key={JSON.stringify([scopeKey,section])} kind={section==='Equipment Intelligence'?'equipment':section==='Staff & Housekeeping'?'housekeeping':'compliance'} token={token} access={access} scopeKey={scopeKey}/>
 :isCoverageSection(section)?<CandidateIntelligenceCoverage key={JSON.stringify([scopeKey,section])} section={section} token={token} access={access} scopeKey={scopeKey} onNavigate={navigate}/>
 :<p role="status">This section has no verified candidate source.</p>}
 {section==='Settings & Connections'&&<CandidateProviderEvidence key={scopeKey} mode="connections" token={token} access={access} scopeKey={scopeKey} onNavigate={navigate}/>}
 {section==='Local Intelligence'&&<CandidateGbpPerformance key={scopeKey} token={token} access={access} scopeKey={scopeKey}/>}
 </div></div>;
}
