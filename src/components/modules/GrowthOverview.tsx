import { useEffect, useState } from 'react';
import { TECHNICAL_AUDIT_CHECKS } from '../../config/technicalGrowthAudit';
import { summarizeTechnicalAudit } from '../../config/technicalGrowthAudit';
import { localProfileReadiness } from '../../config/growthProfileEvidence';
import { GROWTH_DISCIPLINES } from '../../config/growthDisciplines';
import { apiRequest, type DataIntelligenceOverviewResponse } from '../../lib/api';
export default function GrowthOverview({restaurantId}:{restaurantId:number}) {
 const [preset,setPreset]=useState('30d');
 const [data,setData]=useState<DataIntelligenceOverviewResponse|null>(null);
 const [error,setError]=useState(false);
 const [loading,setLoading]=useState(true);
 useEffect(()=>{
 let active=true;
 setData(null);setError(false);setLoading(true);
 const qs=new URLSearchParams({preset,sources:'ga4,gbp,meta,reviews,internal,competitors'});
 apiRequest<DataIntelligenceOverviewResponse>(`/api/v1/restaurants/${restaurantId}/data-intelligence/overview?${qs}`).then(value=>{if(active)setData(value);}).catch(()=>{if(active)setError(true);}).finally(()=>{if(active)setLoading(false);});
 return ()=>{active=false;};
 },[restaurantId,preset]);
 const d=data?.deterministic;
 const local=localProfileReadiness(d?.gbp);
 const technical=summarizeTechnicalAudit([]);
 const metrics=[['Website users',d?.kpis.websiteTrafficUsers],['GBP interactions',d?.kpis.gbpTotalInteractions],['Meta reach',d?.kpis.metaTotalReach],['Average customer rating',d?.kpis.customerAverageRating]] as const;
 return <section className="space-y-4" aria-labelledby="growth-heading">
 <h2 id="growth-heading" className="text-xl font-semibold">Digital Growth Intelligence</h2>
 <label>Reporting period <select className="rounded border p-2" value={preset} onChange={e=>setPreset(e.target.value)}><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option></select></label>
 {loading?<p role="status">Loading analytics…</p>:error?<p role="alert">Analytics unavailable. Check existing connections and permissions.</p>:<p>Data quality: {d?.dataQuality.status ?? 'Unknown'} · {d?.dataQuality.freshnessSummary}</p>}
 <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{metrics.map(([label,value])=><article key={label} className="rounded-xl border p-4"><h3>{label}</h3><p className="text-xl font-semibold">{value==null?'Unavailable':value.toLocaleString('en-IN')}</p></article>)}</div>
 {d?.dataQuality.missingData.length ? <details><summary>Missing analytics data</summary><ul>{d.dataQuality.missingData.map((item,i)=><li key={i}>{item}</li>)}</ul></details>:null}
 <section className="rounded-xl border p-4 space-y-3" aria-label="Performance comparisons">
 <h3 className="font-semibold">Change versus previous reporting period</h3>
 {([['Website users',d?.kpis.websiteTrafficDeltaPct],['Meta reach',d?.kpis.metaReachDeltaPct],['GBP interactions',d?.gbp.deltas.interactionsPct]] as const).map(([label,value])=><div key={label}><div className="flex justify-between gap-2"><span>{label}</span><span>{value==null||!Number.isFinite(value)?'Unavailable':(value>0?'+':'')+value.toFixed(1)+'%'}</span></div>{value!=null&&Number.isFinite(value)?<div className="relative h-3 rounded bg-gray-200" aria-hidden="true"><div className="absolute left-1/2 h-full w-px bg-gray-500"/><div className={value<0?'absolute h-full rounded bg-red-600':'absolute h-full rounded bg-emerald-600'} style={{width:Math.min(Math.abs(value),100)/2+'%',left:(value<0?50-Math.min(Math.abs(value),100)/2:50)+'%'}}/></div>:null}</div>)}
 <p className="text-xs">Bars are capped at ±100%; labels retain actual reported change.</p>
 </section>
 <section className="rounded-xl border p-4 space-y-2"><h3 className="font-semibold">Recommended next actions</h3>
 {!d?<p>Awaiting analytics evidence.</p>:<ul className="list-disc pl-5">
 {!d.ga4.connected&&<li>Connect the authorized GA4 property to measure website traffic and conversions.</li>}
 {!d.gbp.connected&&<li>Connect the verified Google Business Profile to measure local visibility.</li>}
 {d.gbp.missingAuditChecks.map((check,i)=><li key={i}>Review GBP audit finding: {check}</li>)}
 {!d.ga4.searchConsoleConnected&&<li>Search Console data is not available in this service; verify indexing and search performance separately.</li>}
 </ul>}
 </section>
 <details className="rounded-xl border p-4"><summary className="font-semibold">Technical website audit checklist</summary><p className="text-sm">Evidence coverage: {technical.measured}/{technical.total}. No website audit provider is connected to this checklist.</p><ul className="space-y-1">{technical.checks.map(c=><li key={c.check} className="flex justify-between"><span>{c.check}</span><span>Not measured</span></li>)}</ul></details>
 <details className="rounded-xl border p-4"><summary className="font-semibold cursor-pointer">Technical website audit — evidence checklist</summary><p className="my-2 text-sm">Read-only audit plan. No live technical checks have been executed by this view.</p><div className="grid gap-3 md:grid-cols-2">{TECHNICAL_AUDIT_CHECKS.map(check=><article key={check.id} className="rounded border p-3"><h4 className="font-semibold">{check.title}</h4><p className="text-sm">Evidence required: {check.evidence}</p><p className="text-sm">Status: Not verified</p><p className="text-sm">Action: {check.action}</p></article>)}</div></details>
 <p>Analytics above use the existing Data Intelligence service. Individual discipline readiness requires separate verified audit evidence.</p>
 <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
 {GROWTH_DISCIPLINES.map(([name,group])=><article key={name} className="rounded-xl border p-4"><h3 className="font-semibold">{name}</h3><p className="text-sm capitalize">{group}</p><p className="mt-2 text-sm">{name==='LSEO'&&local?`GBP completeness: ${local.completeness}% · Full-completeness check: ${local.score===100?'Passed':'Not passed'} · ${local.observedAt.slice(0,10)}`:'Discipline audit evidence not yet available'}</p>{name==='LSEO'&&local&&<p className="text-xs">One profile check only; not an overall local SEO score.</p>}</article>)}
 </div></section>;
}
