import React from 'react';
import {StateBlock,cardClass,buttonSecondaryClass} from '../ui/primitives';
import type {CandidateAccess} from '../executive/SupabaseExecutiveDashboard';
const blockers={
 'Competitor Intelligence':{title:'Competitor comparison',needs:'Verified competitor identities, comparable observation dates and documented prices or ratings.',action:'Open local search evidence',target:'Local Intelligence'},
 'Growth Overview':{title:'Growth planning',needs:'Approved targets, comparable reporting periods and campaign attribution. Use Business Intelligence for observed revenue growth; no marketing ROI can be calculated from record counts.',action:'Review business performance',target:'Business Intelligence'},
 'Reputation & Sentiment':{title:'Review intelligence',needs:'Verified review-level records, deduplicated review IDs, timestamps, rating and sentiment evidence. No review content or reply action is exposed by the candidate API.',action:'Review connection readiness',target:'Settings & Connections'},
 'Automation Centre':{title:'Workflow execution',needs:'Persisted workflow definitions, schedule, run history, retry and approval contracts. The storefront availability check belongs only in Website Management.',action:'Open website monitoring',target:'Website Management'},
} as const;
export type PendingModuleName=keyof typeof blockers;
export function PendingCandidateModule({section,access,onNavigate}:{section:PendingModuleName;access:CandidateAccess;onNavigate:(name:string)=>void}){
 if(!access.ok||access.role!=='OWNER'||access.aal!=='aal2')return <p role="status">Verified owner MFA required.</p>;
 const b=blockers[section];
 return <section className={cardClass+' p-4 space-y-3'} aria-label={b.title}><StateBlock kind="unavailable" title={b.title+' — data contract pending'} message={b.needs}/><button type="button" className={buttonSecondaryClass} onClick={()=>onNavigate(b.target)}>{b.action}</button></section>;
}
