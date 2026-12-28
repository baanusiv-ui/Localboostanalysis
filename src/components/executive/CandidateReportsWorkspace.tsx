import {ownerAssurance} from '../../security/owner-session.mjs';
import {REPORT_VIEWS,AUTOMATION_VIEWS,selectedViewFor,type NestedNavigation} from '../../lib/candidateNavigation';
import {definitions} from '../../services/approved-workflows.mjs';
import {BrandObservations} from '../intelligence/BrandObservations';
import {useState} from 'react';
import {OwnerReport} from './OwnerReport';
import {CandidateReviewReport} from './CandidateReviewReport';
import {buttonSecondaryClass,cardClass} from '../ui/primitives';
import type {CandidateAccess} from './SupabaseExecutiveDashboard';

export function CandidateReportsWorkspace({selectedView,onViewChange,access,token,scopeKey,onNavigate}:NestedNavigation&{access:CandidateAccess;token:()=>Promise<string|null>;scopeKey:string;onNavigate:(s:string)=>void}){
 const [local,setLocal]=useState<typeof REPORT_VIEWS[number][0]>('reports');
 const tab=selectedViewFor(REPORT_VIEWS,selectedView??local),setTab=onViewChange??setLocal;
 if(!access.ok||access.role!=='OWNER'||!ownerAssurance(access))return <p role="status">Verified owner sign-in required.</p>;
 return <section className="space-y-3" aria-label="Reports and alerts workspace">
  <nav aria-label="Report views" className="flex flex-wrap gap-2">{REPORT_VIEWS.map(([t,label])=><button key={t} type="button" className={buttonSecondaryClass} aria-pressed={tab===t} onClick={()=>setTab(t)}>{label}</button>)}</nav>
  {tab==='reports'?<><section className={cardClass+' p-4 space-y-2'}><h3>Weekly POS report</h3><OwnerReport token={token}/></section>
  <CandidateReviewReport access={access} token={token} scopeKey={scopeKey} onNavigate={onNavigate}/>
  <section><BrandObservations summary key={scopeKey} token={token}/><button type="button" className={buttonSecondaryClass} onClick={()=>onNavigate('Search Intelligence')}>Open search evidence</button></section></>:
  <section className={cardClass+' p-4 space-y-3'}><h3>Alert source directory</h3><p>Persistent unified alert queue, deduplication across sources, acknowledgement and resolution are not verified. Review each authoritative source; no zero-alert or active-monitor claim.</p>
  {['Executive Dashboard','AI Advisor','Equipment Intelligence','Staff & Housekeeping','Compliance & Inspections','Settings & Connections'].map(s=><button type="button" key={s} className={buttonSecondaryClass+' mr-2'} onClick={()=>onNavigate(s)}>{s}</button>)}</section>}
 </section>;
}
export function CandidateAutomationEvidence({selectedView,onViewChange,access,onNavigate}:NestedNavigation&{access:CandidateAccess;onNavigate:(s:string)=>void}){
 const [local,setLocal]=useState<typeof AUTOMATION_VIEWS[number][0]>('workflows');
 const tab=selectedViewFor(AUTOMATION_VIEWS,selectedView??local),setTab=onViewChange??setLocal;
 if(!access.ok||access.role!=='OWNER'||!ownerAssurance(access))return <p role="status">Verified owner sign-in required.</p>;
 const captions={workflows:'Proposed definitions only. No workflow is activated here.',schedules:'Schedule, timezone, last/next run and delivery require an approved persisted scheduler. No always-on execution is claimed.',history:'Check schedule and run records below. Missing outcomes and retries are unavailable, not zero.',recovery:'Retry, disable and rollback require an approved workflow and run record; no destructive or automatic retries.'};
 return <section className={cardClass+' p-4 space-y-3'} aria-label="Automation evidence">
  <h3>Automation Centre</h3><nav aria-label="Automation views" className="flex flex-wrap gap-2">{AUTOMATION_VIEWS.map(([t,label])=><button key={t} type="button" className={buttonSecondaryClass} aria-pressed={tab===t} onClick={()=>setTab(t)}>{label}</button>)}</nav>
  <p role="status">{captions[tab]}</p>
  {tab==="workflows"&&<ul>{definitions.map(w=><li key={w.id}>{w.purpose} · {w.frequency} IST · {w.dependency} · Disabled pending owner approval</li>)}</ul>}
  <p>Current external monitors are not reconciled with an approved PBOS registry. Reports remain manual; website monitoring belongs in Website Management. No messages, provider writes, POS changes or deployments.</p>
  {['Reports & Alerts','Website Management','Settings & Connections'].map(s=><button type="button" key={s} className={buttonSecondaryClass+' mr-2'} onClick={()=>onNavigate(s)}>{s}</button>)}
 </section>;
}
