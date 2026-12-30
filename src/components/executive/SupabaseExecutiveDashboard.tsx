import {ownerAssurance} from '../../security/owner-session.mjs';
import {CandidatePeriodToolbar} from '../business/CandidatePeriodToolbar';
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { ExecutiveOverview, type ExecutiveSource } from './ExecutiveOverview';
import { posSourceState, buildExecutiveAlerts, buildExecutiveSales, buildRecommendedActions, type ExecutivePeriod, type NavTarget } from '../../lib/executiveDashboard';
import { exchangeDaysForPeriod, loadExchangeSales, type ExchangeLoad } from '../../lib/executivePosExchange';
import { candidateDemand } from '../../lib/candidateDemand';
import { FOOD_COSTING } from '../../lib/candidateNavigation';
import { candidateSectionFor, type CANDIDATE_SECTIONS } from '../../lib/executiveCandidateNav';

export interface CandidateAccess { ok: boolean; role?: string; aal?: string }

export interface SupabaseExecutiveDashboardProps {
  getAccessToken: () => Promise<string | null>;
  /** Verified candidate session (from /api/candidate/session). The dashboard renders nothing for anyone except the verified owner. */
  access: CandidateAccess | null;
  /** Changes whenever the signed-in session or outlet scope changes; figures never survive a change. */
  scopeKey: string;
  onOpenSection: (section: (typeof CANDIDATE_SECTIONS)[number]) => void;
  selectedPeriod?: ExecutivePeriod;
  onPeriodChange?: (period: ExecutivePeriod) => void;
  fetchImpl?: typeof fetch;
  briefing?: boolean;
}

const NOTICE = 'Candidate POS exchange — read-only and not authoritative. Figures come from published candidate snapshots and are not for live financial reporting.';

/** Providers the Supabase candidate has no data adapter for yet. Shown as Not connected, never as zero. */
const UNADAPTED: ExecutiveSource[] = [
  { provider: 'google_business_profile', label: 'Google profile', state: 'not_connected', lastSyncAt: null },
  { provider: 'meta_instagram', label: 'Instagram', state: 'not_connected', lastSyncAt: null },
  { provider: 'meta_facebook', label: 'Facebook', state: 'not_connected', lastSyncAt: null },
  { provider: 'whatsapp_cloud_api', label: 'WhatsApp', state: 'not_connected', lastSyncAt: null },
];

interface Loaded { token: SupabaseExecutiveDashboardProps['getAccessToken']; revision:number; scopeKey: string; period: ExecutivePeriod; data: ExchangeLoad; now: number }

import {DesktopDashboard} from './DesktopDashboard';

export function SupabaseExecutiveDashboard(props:SupabaseExecutiveDashboardProps){
  const [desktop,setDesktop]=useState(()=>typeof window!=='undefined'&&window.matchMedia?.('(min-width: 1152px)')?.matches===true);
  if(props.briefing)return <DetailedDashboard {...props}/>;
  const {access}=props;
  if(!access?.ok||access.role!=='OWNER'||!ownerAssurance(access))return <p role="status">The Executive Dashboard requires a verified owner session.</p>;
  if(desktop)return <DesktopDashboard key={props.scopeKey} {...props} details={()=>setDesktop(false)}/>;
  return <>
    <button className="hidden lg:inline-block" type="button" onClick={()=>setDesktop(true)}>PC dashboard</button>
    <DetailedDashboard {...props}/>
  </>;
}

function DetailedDashboard({ selectedPeriod, onPeriodChange, getAccessToken, access, scopeKey, onOpenSection, fetchImpl, briefing }: SupabaseExecutiveDashboardProps) {
  const groupId = useId();
  const allowed = access?.ok === true && access.role === 'OWNER' && ownerAssurance(access);
  const [localPeriod, setLocalPeriod] = useState<ExecutivePeriod>('7d');
  const period = selectedPeriod ?? localPeriod, setPeriod = onPeriodChange ?? setLocalPeriod;
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [inFlight, setInFlight] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!allowed) { setLoaded(null); return undefined; }
    const abort = new AbortController();
    const now = Date.now();
    setInFlight(true); setFailed(false);
    void (async () => {
      try {
        const data = await loadExchangeSales({ getToken: getAccessToken, days: exchangeDaysForPeriod(period, now), signal: abort.signal, fetchImpl });
        if (abort.signal.aborted) return;
        setLoaded({ token:getAccessToken, revision:reload, scopeKey, period, data, now });
        setFailed(data.failedDays.length > 0);
      } catch {
        if (!abort.signal.aborted) setFailed(true);
      } finally {
        if (!abort.signal.aborted) setInFlight(false);
      }
    })();
    return () => abort.abort();
  }, [allowed, period, reload, scopeKey, getAccessToken, fetchImpl]);

  // Poll only while the verified owner is viewing the dashboard; never overlap reads.
  useEffect(() => {
    if (!allowed || inFlight) return undefined;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') setReload((n) => n + 1);
    }, 5 * 60_000);
    return () => window.clearInterval(timer);
  }, [allowed, inFlight, scopeKey, period]);

  // Outlet / session isolation: figures loaded under another scope are never rendered.
  const current = loaded && loaded.token===getAccessToken && loaded.revision===reload && loaded.scopeKey === scopeKey && loaded.period === period ? loaded : null;
  const status: 'ready' | 'loading' | 'error' = inFlight || (!current && !failed) ? 'loading' : failed ? 'error' : 'ready';
  const rows = useMemo(() => (current ? current.data.rows : []), [current]);
  const now = current?.now ?? Date.now();
  const pos = useMemo<ExecutiveSource>(() => {
    if (current?.data.disabled) return { provider: 'pos', label: 'POS exchange', state: 'not_connected', lastSyncAt: null };
    return { provider: 'pos', label: 'POS exchange (candidate)', ...posSourceState(rows, false, now) };
  }, [current, rows, now]);

  const canNavigate = useCallback((t: NavTarget) => allowed && candidateSectionFor(t.section, t.subTab) !== null, [allowed]);
  const navigate = useCallback((section: string, subTab?: string) => {
    const target = candidateSectionFor(section, subTab);
    if (allowed && target) onOpenSection(target);
  }, [allowed, onOpenSection]);

  if (!allowed) return <p role="status">The Executive Dashboard requires a verified owner session.</p>;

  if (briefing) {
    const ready = status === 'ready' && current;
    const sales = buildExecutiveSales(rows, period, now);
    const alerts = ready ? buildExecutiveAlerts({
      sales, posState: pos.state, pendingReplyDrafts: 0, unreadWhatsapp: 0,
      avgRating: null, sources: [],
    }) : [];
    const actions = buildRecommendedActions(alerts);
    return <section aria-label="Owner briefing" className="space-y-3">
      <h3>Seven-day POS briefing</h3>
      <p>Rule-based guidance from candidate snapshots. No AI service or automatic actions are enabled.</p>
      <button type="button" disabled={inFlight} onClick={()=>setReload(n=>n+1)}>Refresh briefing</button>
      {!ready ? <p role="status">{failed?'POS check incomplete. Retry before making decisions.':'Checking POS…'}</p> : <>
        <p>{sales.current.daysWithData} of 7 days reported · {sales.series[0].date} to {sales.series[6].date} IST</p>
        {sales.comparisonNote && <p>{sales.comparisonNote}</p>}
        {sales.comparable && sales.deltaSalesPct!==null && <p>Sales change versus previous seven days · {sales.deltaSalesPct}%</p>}
        {actions.map(action=><article key={action.id} className="rounded border p-3">
          <h4>{action.title}</h4><p>{alerts.find(a=>a.id===action.id)?.detail}</p>
          {canNavigate(action.target)&&<button type="button" onClick={()=>navigate(action.target.section,action.target.subTab)}>Review {candidateSectionFor(action.target.section,action.target.subTab)}</button>}
        </article>)}
        {!actions.length && sales.comparable && <p>No POS alert triggered for this comparison.</p>}
      </>}
    </section>;
  }

  const demand = candidateDemand(status === 'loading' ? null : current?.data ?? null, period, now);
  const notes: string[] = [];
  if (current?.data.disabled) notes.push('The POS exchange is disabled, so no sales figures are available.');
  if (current && current.data.failedDays.length > 0) notes.push(`${current.data.failedDays.length} day(s) could not be read and are treated as missing, not zero.`);
  if (current && current.data.missingDays.length > 0) notes.push(`${current.data.missingDays.length} day(s) have no published snapshot.`);

  return (
    <section aria-label="Executive Dashboard" className="space-y-3">
      <CandidatePeriodToolbar label="Dashboard period" busyLabel="Refreshing…" period={period} setPeriod={setPeriod} busy={inFlight} refresh={()=>setReload(n=>n+1)} />
      <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">Auto-refresh every 5 minutes while this page is visible. Figures are candidate snapshots, not a live till balance.</p>
      <ExecutiveOverview
        period={period}
        periodNote={notes.length ? notes.join(' ') : 'The POS range includes up to 62 days of current and comparison data.'}
        status={status}
        candidateNotice={NOTICE}
        productDemand={<section className="rounded-lg border p-3 min-w-0" aria-labelledby={groupId + '-demand'}>
          <h3 id={groupId + '-demand'}>Product performance</h3>
          <p>Gross posted units before refunds · {demand.window.startDate} to {demand.window.endDate} IST · {demand.reportedDays}/{demand.window.days} days reported. Not net sales or margin.</p>
          {status === 'loading' ? <p>Refreshing…</p> : demand.ranked === null ? <p>Product demand unavailable. Missing data is not zero.</p> : demand.ranked.length === 0 ? <p>No product demand in reported snapshots.</p> :
            <ol>{demand.ranked.slice(0, 5).map(r => <li key={r.productId} className="break-words">{r.productId}: {r.grossUnitsSold} units</li>)}</ol>}
          <button type="button" className="min-h-[44px]" onClick={() => onOpenSection(FOOD_COSTING)}>Open Food Costing &amp; Menu Engineering</button>
        </section>}
        salesSummaries={rows}
        pos={pos}
        sources={UNADAPTED}
        growthScore={null}
        avgRating={null}
        ratedReviewCount={null}
        reviewsInRange={null}
        sentiment={[]}
        pendingReplyDrafts={null}
        unreadWhatsapp={null}
        publishedCampaigns={null}
        scheduledPosts={null}
        whatsappConversations={null}
        gbpHeadline={null}
        aiRecommendations={[]}
        serviceIssues={[]}
        telemetry={null}
        now={now}
        canNavigate={canNavigate}
        onNavigateTarget={navigate}
      />
    </section>
  );
}

