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
  const [advice, setAdvice] = useState('');
  const [adviceLoading, setAdviceLoading] = useState(false);
  async function analyze() {
    setAdviceLoading(true); setAdvice('');
    try {
      const user = getFirebaseClientAuth()?.currentUser;
      if (!user) throw new Error('Sign in required');
      const response = await fetch('/api/v1/intelligence/analytics/advice?range=' + range, { method: 'POST', headers: { Authorization: 'Bearer ' + await user.getIdToken() } });
      if (!response.ok) throw new Error('Unavailable');
      const result = await response.json() as { status: string; answer: string | null };
      setAdvice(result.status === 'ready' && result.answer ? result.answer : result.status === 'insufficient_data' ? 'Insufficient sessions for AI analysis.' : 'AI unavailable; use the rule-based recommendations.');
    } catch { setAdvice('AI unavailable; use the rule-based recommendations.'); }
    finally { setAdviceLoading(false); }
  }
  const [loadedRange, setLoadedRange] = useState('');
  async function load() {
    setLoading(true); setError(''); setReports(null); setAdvice('');
    try {
      const user = getFirebaseClientAuth()?.currentUser;
      if (!user) throw new Error('Sign in required');
      const result = await fetchAuthenticatedModule<{ reports: Reports }>('/api/v1/intelligence/analytics?range=' + range, await user.getIdToken());
      setReports(result.reports); setLoadedRange(range);
    } catch { setError('Analytics unavailable. Verify owner access, GA4 credentials and backend connectivity.'); }
    finally { setLoading(false); }
  }
  if (!authorized && !getFirebaseClientAuth()?.currentUser) return <OwnerLogin onLoginSuccess={() => setAuthorized(true)} />;
  return <section className="space-y-4" aria-label="Website analytics">
    <div className="flex flex-wrap items-center gap-3">
      <label>Report period <select className="rounded border p-2" value={range} disabled={loading || adviceLoading} onChange={e => { setRange(e.target.value); setReports(null); }}>
        <option value="daily">Today</option><option value="weekly">Last 7 days</option><option value="monthly">This month</option>
      </select></label>
      <button className="rounded bg-paanagam-700 px-4 py-2 text-white" disabled={loading || adviceLoading} onClick={() => void load()}>{loading ? 'Loading…' : 'Load GA4 report'}</button>
      <button className="rounded border px-4 py-2" disabled={loading || adviceLoading} onClick={() => { setReports(null); setAuthorized(false); void signOutOwner().catch(() => {}); }}>Sign out</button>
    </div>
    {error && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3">{error}</p>}
    {!reports && !loading && !error && <p>Load a report to retrieve verified analytics.</p>}
    {reports && <>
      <p className="text-sm text-stone-600">GA4 · 96degree.co.in · {loadedRange} · Reporting data may be delayed.</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {['Active users','Sessions','Page views','Engaged sessions'].map((label,i) => <div key={label} className="rounded-xl border bg-white p-4"><p className="text-sm">{label}</p><p className="text-2xl font-semibold">{reports.overview.rows?.[0]?.metricValues?.[i]?.value ?? '—'}</p></div>)}
      </div>
      <section className="rounded-xl border bg-white p-4">
        <h3 className="font-semibold">Marketing recommendations</h3>
        <button className="my-2 rounded border px-3 py-2" disabled={adviceLoading} onClick={() => void analyze()}>{adviceLoading ? 'Analyzing…' : 'Generate AI recommendations'}</button>
        {advice && <p className="mb-3 whitespace-pre-wrap text-sm" role="status">{advice}</p>}
        <p className="text-xs text-stone-500">Rule-based guidance from this report, not AI-generated predictions.</p>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm">
          {(() => {
            const values = reports.overview.rows?.[0]?.metricValues;
            const sessions = Number(values?.[1]?.value ?? NaN);
            const engaged = Number(values?.[3]?.value ?? NaN);
            const events = reports.events.rows ?? [];
            const count = (name: string) => {
              const row = events.find(r => r.dimensionValues?.[0]?.value === name);
              return row ? Number(row.metricValues?.[0]?.value ?? NaN) : null;
            };
            const suggestions: string[] = [];
            if (!Number.isFinite(sessions) || sessions < 30) suggestions.push('Insufficient traffic for reliable optimization. Verify tracking and collect more visits before comparing campaigns.');
            else if (Number.isFinite(engaged) && engaged / sessions < 0.5) suggestions.push('Engagement is below the internal 50% review threshold. Review mobile loading, menu visibility and landing page clarity.');
            if (count('view_menu') !== null && count('directions_click') === null) suggestions.push('Menu views are recorded, but directions clicks are not present in this report. Verify the directions event and location call to action.');
            if (count('qr_registration') === null) suggestions.push('QR registrations are not present in the returned event rows. Check campaign activity and GTM event delivery before drawing conclusions.');
            if (!suggestions.length) suggestions.push('Continue collecting data and compare equivalent reporting periods before changing marketing spend.');
            return suggestions.map(s => <li key={s}>{s}</li>);
          })()}
        </ul>
      </section>
      {([['Traffic channels',reports.acquisition],['Page performance',reports.pages],['Campaign and engagement events',reports.events]] as const).map(([title,report]) => <div key={title} className="overflow-x-auto rounded-xl border bg-white p-4">
        <h3 className="font-semibold">{title}</h3>
        {!report.rows?.length ? <p className="text-sm text-stone-500">No rows returned for this period.</p> : <table className="mt-3 w-full text-left text-sm"><thead><tr><th>Dimension</th><th>{title === 'Traffic channels' ? 'Sessions' : 'Count'}</th>{title === 'Traffic channels' && <th>Active users</th>}</tr></thead><tbody>{report.rows.map((row,i) => <tr key={i} className="border-t"><td className="break-all py-2">{row.dimensionValues?.[0]?.value ?? '—'}</td>{row.metricValues?.map((m,j) => <td key={j}>{m.value}</td>)}</tr>)}</tbody></table>}
      </div>)}
    </>}
  </section>;
}
