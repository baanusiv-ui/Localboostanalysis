import { useEffect, useState } from 'react';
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
 const metrics=[['Website users',d?.kpis.websiteTrafficUsers],['GBP interactions',d?.kpis.gbpTotalInteractions],['Meta reach',d?.kpis.metaTotalReach],['Average customer rating',d?.kpis.customerAverageRating]] as const;
 return <section className="space-y-4" aria-labelledby="growth-heading">
 <h2 id="growth-heading" className="text-xl font-semibold">Digital Growth Intelligence</h2>
 <label>Reporting period <select className="rounded border p-2" value={preset} onChange={e=>setPreset(e.target.value)}><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option></select></label>
 {loading?<p role="status">Loading analytics…</p>:error?<p role="alert">Analytics unavailable. Check existing connections and permissions.</p>:<p>Data quality: {d?.dataQuality.status ?? 'Unknown'} · {d?.dataQuality.freshnessSummary}</p>}
 <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{metrics.map(([label,value])=><article key={label} className="rounded-xl border p-4"><h3>{label}</h3><p className="text-xl font-semibold">{value==null?'Unavailable':value.toLocaleString('en-IN')}</p></article>)}</div>
 {d?.dataQuality.missingData.length ? <details><summary>Missing analytics data</summary><ul>{d.dataQuality.missingData.map((item,i)=><li key={i}>{item}</li>)}</ul></details>:null}
 <p>Analytics above use the existing Data Intelligence service. Individual discipline readiness requires separate verified audit evidence.</p>
 <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
 {GROWTH_DISCIPLINES.map(([name,group])=><article key={name} className="rounded-xl border p-4"><h3 className="font-semibold">{name}</h3><p className="text-sm capitalize">{group}</p><p className="mt-2 text-sm">Discipline audit evidence not yet available</p></article>)}
 </div></section>;
}
