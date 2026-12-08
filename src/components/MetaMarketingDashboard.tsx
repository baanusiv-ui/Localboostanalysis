import { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { DependencyCheck } from '@shared/types/index.js';
import type { DateRangePreset, InterfaceLanguage } from '../i18n/translations';
import { getFirebaseClientAuth, signOutOwner } from '../services/firebaseClient';
import { fetchAuthenticatedModule } from '../services/apiClient';
import { OwnerLogin } from './OwnerLogin';
import { StatusBadge } from './ui/StatusBadge';

type Point = { endTime: string; value: number };
type Social = {
  status: DependencyCheck;
  profile: { id: string; name: string | null; username: string | null; followers: number | null; mediaCount: number | null } | null;
  series: { metric: string; points: Point[] }[];
};
type Report = {
  range: { fromDate: string; toDate: string };
  social: { facebook: Social; instagram: Social };
};

function istDate(date: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function metaRangeQuery(range: DateRangePreset): string {
  if (range === 'today') return 'range=daily';
  if (range === '7d') return 'range=weekly';
  if (range === 'month') return 'range=monthly';
  const today = istDate(new Date());
  const from = istDate(new Date(Date.parse(today + 'T00:00:00+05:30') - 29 * 86400000));
  return new URLSearchParams({ range: 'custom', from, to: today }).toString();
}

const copy = {
  en: { title: 'Social marketing intelligence', readOnly: 'Facebook and Instagram only · read-only · Meta reporting may be delayed.', followers: 'Current followers', media: 'Media count', views: 'Facebook content views', engagements: 'Facebook post engagements', reach: 'Instagram daily reach', history: 'Facebook follower history', loading: 'Loading verified insights…', empty: 'No data returned for this period.', error: 'Unable to load social insights. Check owner access and backend availability.', signout: 'Sign out', refresh: 'Refresh', checking: 'Checking owner session…', connected: 'Connected', degraded: 'Partial / unavailable', missing: 'Not configured', unavailable: 'Unavailable', period: 'Reporting period', reporting: 'Dates are provider reporting-period end times; daily reach is not unique reach across the full range.' },
  ta: { title: 'சமூக ஊடக சந்தைப்படுத்தல் நுண்ணறிவு', readOnly: 'Facebook மற்றும் Instagram மட்டும் · வாசிப்பு மட்டும் · அறிக்கைகள் தாமதமாகலாம்.', followers: 'தற்போதைய பின்தொடர்பவர்கள்', media: 'ஊடக எண்ணிக்கை', views: 'Facebook பார்வைகள்', engagements: 'Facebook பதிவுகளின் ஈடுபாடு', reach: 'Instagram தினசரி சென்றடைவு', history: 'Facebook பின்தொடர்பவர் வரலாறு', loading: 'சரிபார்க்கப்பட்ட தரவைப் பெறுகிறது…', empty: 'இந்தக் காலத்திற்கு தரவு இல்லை.', error: 'தரவைப் பெற முடியவில்லை. உரிமையாளர் அணுகல் மற்றும் சேவையகத்தைச் சரிபார்க்கவும்.', signout: 'வெளியேறு', refresh: 'புதுப்பி', checking: 'உரிமையாளர் அமர்வைச் சரிபார்க்கிறது…', connected: 'இணைக்கப்பட்டது', degraded: 'பகுதி / கிடைக்கவில்லை', missing: 'அமைக்கப்படவில்லை', unavailable: 'கிடைக்கவில்லை', period: 'அறிக்கை காலம்', reporting: 'தேதிகள் Meta அறிக்கை முடிவு நேரத்தைக் குறிக்கும்; தினசரி சென்றடைவு முழுக் காலத்தின் தனித்துவமான எண்ணிக்கை அல்ல.' },
} as const;

function pointsFor(source: Social, metric: string): Point[] {
  return source.series.find(item => item.metric === metric)?.points ?? [];
}

function total(points: Point[]): number | null {
  return points.length ? points.reduce((sum, point) => sum + point.value, 0) : null;
}

export function MetaMarketingDashboard({ language, dateRange }: { language: InterfaceLanguage; dateRange: DateRangePreset }) {
  const t = copy[language];
  const [uid, setUid] = useState<string | null | undefined>(undefined);
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; report: Report | null; failed: boolean } | null>(null);
  const [signoutError, setSignoutError] = useState(false);
  useEffect(() => {
    const auth = getFirebaseClientAuth();
    if (!auth) { setUid(null); return; }
    return onAuthStateChanged(auth, user => { setUid(user?.uid ?? null); setLoaded(null); });
  }, []);
  const key = (uid ?? '') + ':' + dateRange + ':' + revision;
  useEffect(() => {
    if (!uid) return;
    let active = true;
    async function load() {
      try {
        const user = getFirebaseClientAuth()?.currentUser;
        if (!user || user.uid !== uid) throw new Error('Owner session required');
        const result = await fetchAuthenticatedModule<Report>('/api/v1/intelligence/marketing?' + metaRangeQuery(dateRange), await user.getIdToken());
        if (!result.social?.facebook || !result.social?.instagram) throw new Error('Social response unavailable');
        if (active && getFirebaseClientAuth()?.currentUser?.uid === uid) setLoaded({ key, report: result, failed: false });
      } catch {
        if (active) setLoaded({ key, report: null, failed: true });
      }
    }
    void load();
    return () => { active = false; };
  }, [uid, dateRange, key]);

  if (uid === undefined) return <p role="status">{t.checking}</p>;
  if (!uid) return <OwnerLogin onLoginSuccess={() => setUid(getFirebaseClientAuth()?.currentUser?.uid ?? null)} />;
  const current = loaded?.key === key ? loaded : null;
  const report = current?.report;
  const fmt = new Intl.NumberFormat(language === 'ta' ? 'ta-IN' : 'en-IN');
  function value(v: number | null | undefined) { return v == null ? '—' : fmt.format(v); }
  function card(label: string, v: number | null | undefined) {
    return <div key={label} className="rounded-xl border border-paanagam-200 bg-white p-4"><p className="text-xs text-stone-600">{label}</p><p className="mt-2 text-2xl font-semibold text-paanagam-900">{value(v)}</p></div>;
  }
  function chart(label: string, points: Point[]) {
    return <section key={label} className="min-w-0 rounded-xl border border-paanagam-200 bg-white p-4">
      <h3 className="mb-3 font-semibold">{label}</h3>
      {points.length ? <>
        <div className="h-52 w-full" aria-hidden="true"><ResponsiveContainer width="100%" height="100%"><BarChart data={points.map(p => ({ date: p.endTime.slice(0, 10), value: p.value }))}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" tick={{ fontSize: 10 }} /><YAxis allowDecimals={false} tick={{ fontSize: 10 }} /><Tooltip /><Bar dataKey="value" name={label} fill="#a16207" radius={[4,4,0,0]} /></BarChart></ResponsiveContainer></div>
        <details className="mt-3 text-xs"><summary className="cursor-pointer">{label} — {t.period}</summary><table className="mt-2 w-full text-left"><tbody>{points.map((p, i) => <tr key={p.endTime + i} className="border-t"><td className="py-1">{p.endTime}</td><td>{value(p.value)}</td></tr>)}</tbody></table></details>
      </> : <p className="py-10 text-sm text-stone-600">{t.empty}</p>}
    </section>;
  }
  return <section className="space-y-4" aria-label={t.title}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-lg font-bold">{t.title}</h2><p className="text-sm text-stone-600">{t.readOnly}</p></div>
      <div className="flex gap-2">
        <button type="button" disabled={!current} className="min-h-11 rounded-lg bg-paanagam-700 px-4 text-white disabled:opacity-50" onClick={() => setRevision(v => v + 1)}>{t.refresh}</button>
        <button type="button" className="min-h-11 rounded-lg border px-4" onClick={() => { setSignoutError(false); void signOutOwner().catch(() => setSignoutError(true)); }}>{t.signout}</button>
      </div>
    </div>
    {signoutError && <p role="alert">{t.error}</p>}
    {!current && <p role="status">{t.loading}</p>}
    {current?.failed && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4">{t.error}</p>}
    {report && <>
      <p className="text-xs text-stone-600">{t.period}: {report.range.fromDate} — {report.range.toDate}</p>
      {(['facebook', 'instagram'] as const).map(platform => {
        const source = report.social[platform];
        const status = source.status.status;
        return <section key={platform} className="space-y-3 rounded-xl border border-paanagam-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold capitalize">{platform} — {source.profile?.name ?? 'Paanagam'}{source.profile?.username ? ' (@' + source.profile.username + ')' : ''}</h3><StatusBadge tone={status === 'connected' ? 'healthy' : status === 'degraded' ? 'warning' : 'neutral'} label={status === 'connected' ? t.connected : status === 'degraded' ? t.degraded : t.missing} /></div>
          {status !== 'connected' && <p className="text-xs text-stone-600">{source.status.details}</p>}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {card(t.followers, source.profile?.followers)}
            {platform === 'facebook' ? <>{card(t.views, total(pointsFor(source, 'page_media_view')))}{card(t.engagements, total(pointsFor(source, 'page_post_engagements')))}</> : card(t.media, source.profile?.mediaCount)}
          </div>
          <div className="grid gap-3 lg:grid-cols-2">{platform === 'facebook' ? <>{chart(t.views, pointsFor(source, 'page_media_view'))}{chart(t.engagements, pointsFor(source, 'page_post_engagements'))}{chart(t.history, pointsFor(source, 'page_follows'))}</> : chart(t.reach, pointsFor(source, 'reach'))}</div>
        </section>;
      })}
      <p className="text-xs text-stone-600">{t.reporting}</p>
    </>}
  </section>;
}
