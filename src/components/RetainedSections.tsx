import React,{useState} from 'react';
import {SupabaseCompetitorIntelligence} from './competitor/SupabaseCompetitorIntelligence';
import {SupabaseSalesIntelligence} from './sales/SupabaseSalesIntelligence';
import {SupabaseExecutiveDashboard,type CandidateAccess} from './executive/SupabaseExecutiveDashboard';
import {SupabaseBusinessIntelligence} from './business/SupabaseBusinessIntelligence';
import {CandidateIntelligenceCoverage,isCoverageSection} from './intelligence/CandidateIntelligenceCoverage';
import {sections} from '../services/section-names.mjs';
import {inputClass} from './ui/primitives';

export function RetainedSections({token,access,scopeKey}:{token:()=>Promise<string|null>;access:CandidateAccess;scopeKey:string}){
 const [section,select]=useState('Executive Dashboard');
 const navigate=(name:string)=>{if(Object.hasOwn(sections,name))select(name);};
 return <section className="min-w-0 space-y-4">
 <label className="block space-y-1">Intelligence section
  <select className={inputClass} value={section} onChange={e=>navigate(e.target.value)}>{Object.keys(sections).map(s=><option key={s}>{s}</option>)}</select>
 </label>
 {section==='Executive Dashboard'?<SupabaseExecutiveDashboard key={scopeKey} getAccessToken={token} access={access} scopeKey={scopeKey} onOpenSection={navigate}/>
 :section==='Business Intelligence'?<SupabaseBusinessIntelligence key={scopeKey} token={token} access={access} scopeKey={scopeKey} onSales={()=>navigate('Sales Intelligence')}/>
 :section==='Sales Intelligence'?<SupabaseSalesIntelligence key={scopeKey} token={token} access={access} scopeKey={scopeKey}/>
 :section==='Competitor Intelligence'?<SupabaseCompetitorIntelligence key={scopeKey} token={token} access={access} scopeKey={scopeKey}/>
 :isCoverageSection(section)?<CandidateIntelligenceCoverage key={JSON.stringify([scopeKey,section])} section={section} token={token} access={access} scopeKey={scopeKey} onNavigate={navigate}/>
 :<p role="status">This section has no verified candidate source.</p>}
 </section>;
}
