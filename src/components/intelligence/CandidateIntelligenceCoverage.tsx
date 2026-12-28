import {ownerAssurance} from '../../security/owner-session.mjs';
import {StorefrontAvailability} from './StorefrontAvailability';
import {CandidateSearchEvidence} from './CandidateSearchEvidence';
import {LoyaltySummary} from './LoyaltySummary';
import { useEffect, useState } from 'react';
import { sections } from '../../services/section-names.mjs';
import type { CandidateAccess } from '../executive/SupabaseExecutiveDashboard';
import {OwnerReport} from '../executive/OwnerReport';
import { KpiCard, KpiGrid, StateBlock, cardClass, buttonSecondaryClass } from '../ui/primitives';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

// Explicitly describe what is not supported by the read-only collection metadata endpoint.
const modules = {
  'AI Advisor': { purpose: 'Review the availability of recorded growth recommendations.', metrics: ['Verified recommendations','Sales forecast','Production recommendation'], limitation: 'Forecasts and production recommendations are unavailable until authoritative sales history is established. AI provider readiness, recommendation content and approval are not verified by record counts.' },
  'Reports & Alerts': { purpose: 'Review report and alert source coverage.', metrics: ['Scheduled reports','Undelivered alerts','Delivery success rate'], limitation: 'Record counts do not identify active alerts, report schedules, delivery results or recipients.' },
  'Growth Overview': { purpose: 'Review growth audit and marketing source coverage.', metrics: ['Revenue growth','Marketing ROI','Growth target attainment'], limitation: 'Comparable periods, campaign attribution and verified targets are needed before calculating growth or return.' },
  'Search Intelligence': { purpose: 'Review SEO and search reporting source coverage.', metrics: ['Search impressions','Search clicks','Average search position'], limitation: 'Verified Search Console property, date range and search performance rows are required for these metrics.' },
  'Local Intelligence': { purpose: 'Review local SEO and review source coverage.', metrics: ['GBP interactions','Local search ranking','Verified footfall'], limitation: 'Google Business Profile metrics, local ranking evidence and validated SmartConnect device records are separate sources. Record counts are not local visitors.' },
  'Social & Content Intelligence': { purpose: 'Review marketing and content-calendar source coverage.', metrics: ['Instagram reach','Facebook engagement','Published posts'], limitation: 'Verified Meta account, content and period-level metrics are required; calendar records are not proof of publication.' },
  'Conversion Intelligence': { purpose: 'Review analytics and marketing source coverage.', metrics: ['Conversion rate','Attributed sales','Customer acquisition cost'], limitation: 'Verified event definitions, denominators, campaign attribution and POS reconciliation are required; collection counts cannot establish conversions.' },
  'Reputation & Sentiment': { purpose: 'Review reviews and sentiment source coverage.', metrics: ['Average rating','Verified review count','Positive sentiment rate'], limitation: 'Verified review-level records, platform identity, deduplication and sentiment classifications are required.' },
  'Website Management': { purpose:'Review available website integration and analytics metadata.',metrics:['Published menu freshness','Verified storefront status','Website orders'],limitation:'Availability checks cannot verify menu synchronization, orders or storefront content. Metadata is not proof of availability. No storefront write actions.' },
  'Customers & Loyalty': { purpose:'Review customer-intelligence source coverage without exposing customer records.',metrics:['Verified loyalty members','Reward redemptions','Returning customer rate'],limitation:'CRM, consent, loyalty ledger and redemption data have not been migrated to this workspace. Analytics and review counts are not customer or reward counts. No outreach or personal data imports.' },
  'Automation Centre': { purpose:'Review recorded integration and alert metadata.',metrics:['Active workflows','Failed executions','Last verified execution'],limitation:'Workflow execution records, schedules, and retry queues are not yet migrated. Only the visible-session website check can be enabled here.' },
  'Settings & Connections': { purpose: 'Review recorded integration-status evidence.', metrics: ['Verified active connections','Token health','Last successful provider sync'], limitation: 'Recorded integration metadata does not establish current provider authorization or connectivity. POS and PBOS credentials must remain separate.' },
} as const;
export type CoverageSection = keyof typeof modules;
export function isCoverageSection(name:string): name is CoverageSection { return Object.hasOwn(modules,name); }
type Row = { collection:string; records:number; latest:string|null };
type Props = {section:CoverageSection; token:()=>Promise<string|null>; access:CandidateAccess|null; scopeKey:string; fetchImpl?:typeof fetch; onNavigate?:(section:string)=>void};
type Loaded = {key:string; rows:Row[]|null};
function parseRows(data:unknown, expected:readonly string[]):Row[] {
  if(!data||typeof data!=='object'||!Array.isArray((data as {rows?:unknown}).rows))throw Error('Invalid source response');
  const seen=new Set<string>();
  return (data as {rows:unknown[]}).rows.map(raw=>{
    const r=raw as {collection?:unknown;records?:unknown;latest?:unknown}|null;
    if(!r||typeof r.collection!=='string'||!expected.includes(r.collection)||seen.has(r.collection)||typeof r.records!=='number'||!Number.isSafeInteger(r.records)||r.records<0)throw Error('Invalid scoped source metadata');
    seen.add(r.collection);
    const ts=typeof r.latest==='string'?Date.parse(r.latest):NaN;
    return {collection:r.collection,records:r.records,latest:Number.isFinite(ts)&&ts<=Date.now()+60_000?new Date(ts).toISOString():null};
  });
}
const sourceLabel=(name:string)=>name.replace(/^pbos/,'').replace(/([a-z])([A-Z])/g,'$1 $2');
const formatDate=(value:string|null)=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'Not available';

export function CandidateIntelligenceCoverage({section,token,access,scopeKey,fetchImpl,onNavigate}:Props){
  const allowed=access?.ok===true&&access.role==='OWNER'&&ownerAssurance(access);
  const [revision,refresh]=useState(0);
  const [loaded,setLoaded]=useState<Loaded|null>(null);
  const key=JSON.stringify([section,scopeKey,revision]);
  const expected=sections[section];
  const module=modules[section];
  useEffect(()=>{
    if(!allowed){setLoaded(null);return;}
    const controller=new AbortController();
    void(async()=>{
      const bearer=await token();
      if(!bearer)throw Error('Verified session required');
      if(controller.signal.aborted)return;
      const response=await (fetchImpl??fetch)('/api/candidate/intelligence?section='+encodeURIComponent(section),{
        headers:{Authorization:'Bearer '+bearer},cache:'no-store',credentials:'omit',signal:controller.signal
      });
      if(!response.ok)throw Error('Source unavailable');
      const rows=parseRows(await response.json(),expected);
      if(!controller.signal.aborted)setLoaded({key,rows});
    })().catch(()=>{if(!controller.signal.aborted)setLoaded({key,rows:null});});
    return ()=>controller.abort();
  },[allowed,key,section,expected,token,fetchImpl]);
  if(!allowed)return <p role="status">{section} requires verified owner sign-in.</p>;
  const current=loaded?.key===key?loaded:null;
  const rows=current?.rows;
  const reported=rows?.filter(r=>r.records>0).length;
  return <section aria-label={section} className="min-w-0 space-y-4">
    {section==='Automation Centre'&&<StorefrontAvailability automation key={'auto-'+scopeKey} token={token} fetchImpl={fetchImpl}/>}
    {section==='Website Management'&&<StorefrontAvailability key={scopeKey} token={token} fetchImpl={fetchImpl}/>}
    {section==='Website Management'&&<CandidateSearchEvidence key={key} website token={token} access={access} scopeKey={scopeKey} fetchImpl={fetchImpl} onSettings={()=>onNavigate?.('Settings & Connections')}/>}
    <header className="space-y-2">
      <h2 className="text-lg font-semibold">{section}</h2>
      <p>{module.purpose}</p>
      <p className="text-xs">Read-only candidate source coverage · IST · Not a live provider health check</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonSecondaryClass} onClick={()=>refresh(n=>n+1)}>Refresh</button>
        {section!=='Settings & Connections'&&onNavigate&&<button type="button" className={buttonSecondaryClass} onClick={()=>onNavigate('Settings & Connections')}>Settings &amp; Connections</button>}
      </div>
    </header>
    {section==='Reports & Alerts'&&<OwnerReport key={key} token={token} fetchImpl={fetchImpl}/>}
    {section==='Customers & Loyalty'&&<LoyaltySummary key={key} token={token} fetchImpl={fetchImpl}/>}
    {!current?<StateBlock kind="loading" title="Checking source data…"/>:!rows?<StateBlock kind="error" title="Could not verify access or read this section." onRetry={()=>refresh(n=>n+1)}/>:<>
      <KpiGrid>
        <KpiCard label="Sources reporting records" value={reported+' / '+expected.length}/>
        <KpiCard label="Sources with returned metadata" value={rows.length+' / '+expected.length}/>
      </KpiGrid>
      {!rows.length&&<StateBlock kind="empty" title="No source records available for this section."/>}
      <ResponsiveTableContainer ariaLabel="Available intelligence source records">
        <table className="w-full text-sm">
          <caption>Available source records</caption>
          <thead><tr><th scope="col">Source</th><th scope="col">Records</th><th scope="col">Last update (IST)</th></tr></thead>
          <tbody>{expected.map(collection=>{
            const row=rows.find(r=>r.collection===collection);
            return <tr key={collection}><td>{sourceLabel(collection)}</td><td>{row?.records??'Not reported'}</td><td>{formatDate(row?.latest??null)}</td></tr>;
          })}</tbody>
        </table>
      </ResponsiveTableContainer>
    </>}
    <section className={cardClass+' p-4 space-y-3'} aria-label="Metric availability">
      <h3 className="font-semibold">Metric availability</h3>
      <KpiGrid>{module.metrics.map(label=><KpiCard key={label} label={label} value={null}/>)}</KpiGrid>
      <p>{module.limitation}</p>
    </section>
  </section>;
}
