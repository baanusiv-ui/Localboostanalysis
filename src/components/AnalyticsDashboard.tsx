import { useState } from 'react';
import { OwnerLogin } from './OwnerLogin';
import { getFirebaseClientAuth, signOutOwner } from '../services/firebaseClient';
import { fetchAuthenticatedModule } from '../services/apiClient';

type Report = { rows?: { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] }[] };
type Reports = { overview: Report; acquisition: Report; pages: Report; events: Report };

export function AnalyticsDashboard() {
  const [authorized, setAuthorized] = useState(false);
  const [range, setRange] = useState('weekly');
  const [reports, setReports] = useState<Reports | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [loadedRange, setLoadedRange] = useState('');
  async function load() {
    setLoading(true); setError(''); setReports(null);
    try {
      const user = getFirebaseClientAuth()?.currentUser;
      if (!user) throw new Error('Sign in required');
      const result = await fetchAuthenticatedModule<{ reports: Reports }>('/api/v1/intelligence/analytics?range=' + range, await user.getIdToken());
      setReports(result.reports); setLoadedRange(range);
    } catch { setError('Analytics unavailable. Verify owner access, GA4 credentials and backend connectivity.'); }
    finally { setLoading(false); }
  }
  if (!authorized) return <OwnerLogin onLoginSuccess={() => setAuthorized(true)} />;
  return <section className="space-y-4" aria-label="Website analytics">
    <div className="flex flex-wrap items-center gap-3">
      <label>Report period <select className="rounded border p-2" value={range} disabled={loading} onChange={e => { setRange(e.target.value); setReports(null); }}>
        <option value="daily">Today</option><option value="weekly">Last 7 days</option><option value="monthly">This month</option>
      </select></label>
      <button className="rounded bg-paanagam-700 px-4 py-2 text-white" disabled={loading} onClick={() => void load()}>{loading ? 'Loading…' : 'Load GA4 report'}</button>
      <button className="rounded border px-4 py-2" disabled={loading} onClick={() => { setReports(null); setAuthorized(false); void signOutOwner().catch(() => {}); }}>Sign out</button>
    </div>
    {error && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3">{error}</p>}
    {!reports && !loading && !error && <p>Load a report to retrieve verified analytics.</p>}
    {reports && <>
      <p className="text-sm text-stone-600">GA4 · 96degree.co.in · {loadedRange} · Reporting data may be delayed.</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {['Active users','Sessions','Page views','Engaged sessions'].map((label,i) => <div key={label} className="rounded-xl border bg-white p-4"><p className="text-sm">{label}</p><p className="text-2xl font-semibold">{reports.overview.rows?.[0]?.metricValues?.[i]?.value ?? '—'}</p></div>)}
      </div>
      {([['Traffic channels',reports.acquisition],['Page performance',reports.pages],['Campaign and engagement events',reports.events]] as const).map(([title,report]) => <div key={title} className="overflow-x-auto rounded-xl border bg-white p-4">
        <h3 className="font-semibold">{title}</h3>
        {!report.rows?.length ? <p className="text-sm text-stone-500">No rows returned for this period.</p> : <table className="mt-3 w-full text-left text-sm"><thead><tr><th>Dimension</th><th>{title === 'Traffic channels' ? 'Sessions' : 'Count'}</th>{title === 'Traffic channels' && <th>Active users</th>}</tr></thead><tbody>{report.rows.map((row,i) => <tr key={i} className="border-t"><td className="break-all py-2">{row.dimensionValues?.[0]?.value ?? '—'}</td>{row.metricValues?.map((m,j) => <td key={j}>{m.value}</td>)}</tr>)}</tbody></table>}
      </div>)}
    </>}
  </section>;
}
