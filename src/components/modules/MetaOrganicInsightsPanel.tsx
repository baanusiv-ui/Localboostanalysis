import { useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

type Point = { endTime: string; value: number };
type Account = {
  status: 'connected' | 'degraded' | 'not_configured';
  profile: { id: string; name: string | null; username: string | null; followers: number | null; mediaCount: number | null } | null;
  series: { metric: string; points: Point[] }[];
  diagnostics: { step: string; error: { reason: string; httpStatus: number | null; code: number | null; subcode: number | null } }[];
  verifiedAt: string | null;
};
type Report = { social: { facebook: Account; instagram: Account } };
const labels: Record<string,string> = {page_follows:'Follower history',page_media_view:'Content views',page_post_engagements:'Post engagements',reach:'Daily reach'};
const format = (v: number | null | undefined) => v == null ? 'Unavailable' : v.toLocaleString('en-IN');
const istDate = (ms: number) => new Date(ms + 19800000).toISOString().slice(0,10);

export function MetaOrganicInsightsPanel({restaurantId}: {restaurantId:number}) {
  const [days,setDays] = useState(7);
  const [revision,setRevision] = useState(0);
  const [state,setState] = useState<{key:string; report:Report | null; failed:boolean} | null>(null);
  const key = restaurantId + ':' + days + ':' + revision;
  useEffect(() => {
    const controller = new AbortController();
    const now = Date.now();
    const query = new URLSearchParams({from:istDate(now-(days-1)*86400000),to:istDate(now)});
    void apiRequest<Report>('/api/v1/restaurants/'+restaurantId+'/social-intel/account-insights?'+query,{signal:controller.signal})
      .then(report => {
        if (!report?.social?.facebook || !report?.social?.instagram) throw new Error('Invalid report');
        if (!controller.signal.aborted) setState({key,report,failed:false});
      }).catch(() => {if (!controller.signal.aborted) setState({key,report:null,failed:true});});
    return () => controller.abort();
  },[restaurantId,days,key]);
  const current = state?.key === key ? state : null;
  return <section className="rounded-xl border bg-white p-4 space-y-4" aria-label="Organic Meta account insights">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-semibold text-lg">Organic Meta account insights</h2><p className="text-sm text-gray-600">Owner-only · Facebook and Instagram · read-only</p></div>
      <div className="flex gap-2">
        <select aria-label="Reporting period" className="border rounded px-3 py-2" value={days} onChange={e=>setDays(Number(e.target.value))}>
          <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
        </select>
        <button type="button" disabled={!current} className="border rounded px-3 py-2 disabled:opacity-50" onClick={()=>setRevision(v=>v+1)}>Refresh</button>
      </div>
    </div>
    {!current && <p role="status">Loading account insights…</p>}
    {current?.failed && <p role="alert">Account insights unavailable. Verify owner access and Meta configuration, then refresh.</p>}
    {current?.report && <div className="grid gap-4 lg:grid-cols-2">
      {(['facebook','instagram'] as const).map(platform=>{
        const account=current.report!.social[platform];
        return <article key={platform} className="border rounded-lg p-3 space-y-3">
          <div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold capitalize">{platform} — {account.profile?.name ?? 'Account'}</h3><span className="text-sm">{account.status==='connected'?'Connected':account.status==='degraded'?'Partial / unavailable':'Not configured'}</span></div>
          <p className="text-sm">Followers: <strong>{format(account.profile?.followers)}</strong>{platform==='instagram'&&<> · Media: <strong>{format(account.profile?.mediaCount)}</strong></>}</p>
          <p className="text-xs text-gray-600">Profile verified: {account.verifiedAt?new Date(account.verifiedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'Not verified'}</p>
          {account.diagnostics.map((d,i)=><p key={i} className="text-xs text-amber-800">{labels[d.step]??d.step}: {d.error.reason.replaceAll('_',' ')}{d.error.code!==null?' (Meta '+d.error.code+(d.error.subcode!==null?'/'+d.error.subcode:'')+')':''}</p>)}
          {account.series.map(s=><details key={s.metric} className="border-t pt-2"><summary className="cursor-pointer font-medium text-sm">{labels[s.metric]??s.metric}: {s.points.length?s.metric==='page_follows'?'Daily snapshots':format(s.points.reduce((sum,p)=>sum+p.value,0)):'No data returned'}</summary>
            <ResponsiveTableContainer scrollClassName="max-h-64 overflow-y-auto" ariaLabel={`${platform} ${labels[s.metric]??s.metric}`}>
              <table className="w-full text-sm"><thead><tr><th scope="col" className="text-left">Period ending</th><th scope="col" className="text-right">Value</th></tr></thead><tbody>{s.points.map((p,i)=><tr key={p.endTime+':'+i}><td>{p.endTime.slice(0,10)}</td><td className="text-right">{format(p.value)}</td></tr>)}</tbody></table>
            </ResponsiveTableContainer>
          </details>)}
        </article>;
      })}
    </div>}
    <p className="text-xs text-gray-600">Daily reach sums are not deduplicated reach. Reporting dates may differ from local day boundaries. No data is distinct from zero.</p>
  </section>;
}
