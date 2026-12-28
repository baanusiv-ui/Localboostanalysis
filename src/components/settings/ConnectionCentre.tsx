import {ownerAssurance} from '../../security/owner-session.mjs';
import {ADMIN_VIEWS,type AdminView} from '../../lib/candidateNavigation';
import { useEffect, useState } from 'react';
import type { CandidateAccess } from '../executive/SupabaseExecutiveDashboard';
import { parseSearchReport } from '../intelligence/CandidateSearchEvidence';
import { parseProviderEvidence } from '../intelligence/CandidateProviderEvidence';
import { FacilitiesBackup } from '../intelligence/FacilitiesBackup';
import { NAV_GROUPS } from '../../lib/candidateNavigation';
import { StateBlock, cardClass, buttonSecondaryClass } from '../ui/primitives';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

const reportLabels=new Map(NAV_GROUPS.flatMap(group=>group.entries.flatMap(entry=>Object.entries(entry.snapshots??{}))));
const feedStates=['reported','empty','stale','invalid','missing'] as const;
type FeedState=typeof feedStates[number];
function parseFeeds(raw:unknown){
  const data=raw as {ok:boolean;reports: {kind:string;state:FeedState;observedAt?:string}[]};
  if(data?.ok!==true||!Array.isArray(data.reports)||data.reports.length!==reportLabels.size)return null;
  const feeds=new Map<string,FeedState>();
  for(const row of data.reports){
    if(!reportLabels.has(row?.kind)||feeds.has(row.kind)||!feedStates.includes(row.state))return null;
    if(['reported','empty','stale'].includes(row.state)&&(!row.observedAt||!Number.isFinite(Date.parse(row.observedAt))||Date.parse(row.observedAt)>Date.now()+60000))return null;
    feeds.set(row.kind,row.state);
  }
  return feeds;
}

type ReadinessResponse = {
  ok: boolean;
  status: 'ok' | 'degraded' | 'unavailable';
  process: string;
  dependencies: {
    database: 'ready' | 'unavailable';
    retainedSections: 'ready' | 'disabled';
    whatsappInbox: 'ready' | 'configured' | 'disabled' | 'unavailable';
    googleLogin: 'ready' | 'disabled';
  };
};

export type ConnectorStatus =
  | 'Ready'
  | 'Stored Evidence'
  | 'Stale Evidence'
  | 'No Stored Evidence'
  | 'Contract Unavailable'
  | 'Unverified'
  | 'Degraded'
  | 'Disabled'
  | 'Not Configured'
  | 'Unavailable';

type ConnectorRow = {
  id: string;
  name: string;
  category: 'Business & Storefront' | 'Google & Meta' | 'Communication & AI' | 'Infrastructure & Hardware';
  mode: string;
  status: ConnectorStatus;
  freshness: string;
  evidence: string;
  targetSection?: string;
};

const statusBadgeClass: Record<ConnectorStatus, string> = {
  Ready: 'bg-emerald-100 text-emerald-900 border border-emerald-300',
  'Stale Evidence': 'bg-amber-100 text-amber-900 border border-amber-400',
  'No Stored Evidence': 'bg-stone-100 text-stone-700 border border-stone-300',
  'Contract Unavailable': 'bg-stone-100 text-stone-700 border border-stone-300',
  'Stored Evidence': 'bg-amber-100 text-amber-900 border border-amber-300',
  Unverified: 'bg-sky-100 text-sky-900 border border-sky-300',
  Degraded: 'bg-amber-100 text-amber-900 border border-amber-400',
  Disabled: 'bg-stone-100 text-stone-700 border border-stone-300',
  'Not Configured': 'bg-stone-100 text-stone-700 border border-stone-300',
  Unavailable: 'bg-red-100 text-red-900 border border-red-300',
};

const VALID_SECTIONS = new Set(NAV_GROUPS.flatMap((g) => g.entries.map((e) => e.section)));

const formatIst = (value: string | null | undefined) =>
  value ? `${new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST` : 'Not available';

function isValidReadiness(v: unknown): v is ReadinessResponse {
  if (!v || typeof v !== 'object') return false;
  const r = v as Partial<ReadinessResponse>;
  return (
    typeof r.ok === 'boolean' &&
    (r.status === 'ok' || r.status === 'degraded' || r.status === 'unavailable') &&
    r.process === 'up' &&
    !!r.dependencies &&
    (r.dependencies.database === 'ready' || r.dependencies.database === 'unavailable') &&
    (r.dependencies.retainedSections === 'ready' || r.dependencies.retainedSections === 'disabled') &&
    (r.dependencies.whatsappInbox === 'ready' ||
      r.dependencies.whatsappInbox === 'configured' ||
      r.dependencies.whatsappInbox === 'disabled' ||
      r.dependencies.whatsappInbox === 'unavailable') &&
    (r.dependencies.googleLogin === 'ready' || r.dependencies.googleLogin === 'disabled') &&
    (r.dependencies.database === 'ready' ? r.ok === true && r.status !== 'unavailable' : r.ok === false && r.status === 'unavailable') &&
    (r.status !== 'ok' || (r.dependencies.retainedSections === 'ready' && r.dependencies.whatsappInbox !== 'unavailable'))
  );
}

export function ConnectionCentre({
  selectedView,onViewChange,
  token,
  access,
  scopeKey,
  onNavigate,
  fetchImpl,
}: {
  token: () => Promise<string | null>;
  access: CandidateAccess | null;
  scopeKey: string;
  selectedView?: AdminView;
  onViewChange?: (view:AdminView)=>void;
  onNavigate: (section: string) => void;
  fetchImpl?: typeof fetch;
}) {
  const allowed = access?.ok === true && access.role === 'OWNER' && ownerAssurance(access);
  const [localView,setLocalView]=useState<AdminView>('connections');
  const view=selectedView??localView,setView=onViewChange??setLocalView;
  const [rev, refresh] = useState(0);
  const [query,setQuery]=useState('');
  const [statusFilter,setStatusFilter]=useState('');
  const [state, setState] = useState<{
    key: string;
    feeds: ReturnType<typeof parseFeeds>;
    readiness: ReadinessResponse | null;
    provider: ReturnType<typeof parseProviderEvidence> | null;
    readinessFailed: boolean;
    providerFailed: boolean;
    search: ReturnType<typeof parseSearchReport> | null;
    searchFailed: boolean;
  } | null>(null);
  const key = JSON.stringify([scopeKey, rev]);

  useEffect(() => {
    if (!allowed) {
      setState(null);
      return;
    }
    const abort = new AbortController();
    const doFetch = fetchImpl ?? fetch;
    void (async () => {
      const t = await token();
      if (!t || abort.signal.aborted) throw Error('Session required');
      const [readinessRes, providerRes,feedRes,searchRes] = await Promise.allSettled([
        doFetch('/api/candidate/readiness', { cache: 'no-store', credentials: 'omit', signal: abort.signal }),
        doFetch('/api/candidate/provider-evidence', {
          headers: { Authorization: `Bearer ${t}` },
          cache: 'no-store',
          credentials: 'omit',
          signal: abort.signal,
        }),
        doFetch('/api/candidate/approved-evidence/status',{headers:{Authorization:'Bearer '+t},cache:'no-store',credentials:'omit',signal:abort.signal}),
        doFetch('/api/candidate/search-evidence',{headers:{Authorization:'Bearer '+t},cache:'no-store',credentials:'omit',signal:abort.signal}),
      ]);

      // Parse structured readiness payload even on HTTP 503 so database/dependency failures remain visible.
      let readiness: ReadinessResponse | null = null;
      let readinessFailed = false;
      if (readinessRes.status === 'fulfilled') {
        const raw = await readinessRes.value.json().catch(() => null);
        if (isValidReadiness(raw) && (raw.ok ? readinessRes.value.ok : readinessRes.value.status===503)) {
          readiness = raw;
        } else {
          readinessFailed = true;
        }
      } else {
        readinessFailed = true;
      }

      let provider: ReturnType<typeof parseProviderEvidence> | null = null;
      let providerFailed = false;
      if (providerRes.status === 'fulfilled' && providerRes.value.ok) {
        try {
          provider = parseProviderEvidence(await providerRes.value.json());
        } catch {
          providerFailed = true;
        }
      } else {
        providerFailed = true;
      }

      let feeds:ReturnType<typeof parseFeeds>=null;
      if(feedRes.status==='fulfilled'&&feedRes.value.ok){
        try{feeds=parseFeeds(await feedRes.value.json());}catch{/* isolated failure */}
      }
      let search:ReturnType<typeof parseSearchReport>|null=null;
      if(searchRes.status==='fulfilled'&&searchRes.value.ok){try{search=parseSearchReport(await searchRes.value.json());}catch{/* fail closed */}}
      if (!abort.signal.aborted) {
        setState({ key, feeds, readiness, provider, readinessFailed, providerFailed,search,searchFailed:!search });
      }
    })().catch(() => {
      if (!abort.signal.aborted) {
        setState({ key, feeds:null, readiness: null, provider: null, readinessFailed: true, providerFailed: true,search:null,searchFailed:true });
      }
    });
    return () => abort.abort();
  }, [allowed, key, token, fetchImpl]);

  if (!allowed) return <p role="status">Unified Connection Centre requires verified owner sign-in.</p>;

  const current = state?.key === key ? state : null;
  const r = current?.readiness;
  const p = current?.provider;
  const totalFailure = Boolean(current && !current.feeds && current.readinessFailed && current.providerFailed && current.searchFailed);
  const partialFailure = Boolean(current && !totalFailure && (current.readinessFailed || current.providerFailed || current.searchFailed));

  const hasGoogleImport = p?.google.state === 'imported';
  const hasFacebookImport = p?.facebook.state === 'imported';
  const importStatus=(timestamp:string|null|undefined):ConnectorStatus=>!timestamp||!Number.isFinite(Date.parse(timestamp))||Date.parse(timestamp)>Date.now()+60000?'Unavailable':Date.now()-Date.parse(timestamp)>14*86400000?'Stale Evidence':'Stored Evidence';
  const googleStatus:ConnectorStatus=hasGoogleImport?importStatus(p?.google.retrievedAt):p?.google.state==='no_import'?'No Stored Evidence':'Unavailable';
  const fbStatus:ConnectorStatus=hasFacebookImport?importStatus(p?.facebook.report?.retrievedAt):p?.facebook.state==='no_import'?'No Stored Evidence':'Unavailable';
  const s=current?.search;
  const searchStatus=(report:{retrievedAt:string}|null|undefined):ConnectorStatus=>!s?'Unavailable':report?importStatus(report.retrievedAt):'No Stored Evidence';
  const windsorStatus:ConnectorStatus=[googleStatus,fbStatus,searchStatus(s?.searchconsole),searchStatus(s?.googleanalytics4)].includes('Stored Evidence')?'Stored Evidence':[googleStatus,fbStatus,searchStatus(s?.searchconsole),searchStatus(s?.googleanalytics4)].includes('Stale Evidence')?'Stale Evidence':p&&s&&p.google.state==='no_import'&&p.facebook.state==='no_import'&&!s.searchconsole&&!s.googleanalytics4?'No Stored Evidence':'Unavailable';

  const feeds=current?.feeds;
  const feedStatus=(kind:string):ConnectorStatus=>{
    switch(feeds?.get(kind)){
      case 'reported':return 'Stored Evidence';
      case 'stale':return 'Stale Evidence';
      case 'empty':case 'missing':return 'No Stored Evidence';
      default:return 'Unavailable';
    }
  };
  const rows: ConnectorRow[] = [
    {
      id: 'pos',
      name: 'Paanagam POS Exchange',
      category: 'Business & Storefront',
      mode: 'Read-only exchange',
      status: !r
        ? 'Unavailable'
        : r.dependencies.database === 'unavailable'
        ? 'Unavailable'
        : r.dependencies.retainedSections === 'disabled'
        ? 'Disabled'
        : 'Unverified',
      freshness: 'No live exchange probe',
      evidence: 'Read-only sales, FIFO, BOM and costing exchange. Feature enablement does not prove POS connectivity.',
      targetSection: 'Food Costing & Menu Engineering',
    },
    {
      id: 'website',
      name: 'Website (96degree.co.in)',
      category: 'Business & Storefront',
      mode: 'Availability check only',
      status: !r
        ? 'Unavailable'
        : r.dependencies.retainedSections === 'disabled'
        ? 'Disabled'
        : 'Unverified',
      freshness: 'Manual owner check',
      evidence: 'Run an owner-initiated availability check inside Website Management. No storefront write actions.',
      targetSection: 'Website Management',
    },
    {
      id: 'gbp',
      name: 'Google Business Profile',
      category: 'Google & Meta',
      mode: 'Windsor.ai manual import',
      status: googleStatus,
      freshness: formatIst(p?.google.retrievedAt),
      evidence: hasGoogleImport
        ? `${p.google.records} recorded days stored (does not prove live token health)`
        : 'No verified live token probe in candidate.',
      targetSection: 'Local Intelligence',
    },
    {
      id: 'gsc',
      name: 'Google Search Console',
      category: 'Google & Meta',
      mode: 'Read-only search evidence',
      status: r?.dependencies.retainedSections==='disabled'?'Disabled':searchStatus(s?.searchconsole),
      freshness: formatIst(s?.searchconsole?.retrievedAt),
      evidence: s?.searchconsole ? s.searchconsole.startDate+' – '+s.searchconsole.endDate+' · stored period totals only; no live token probe.' : 'No validated period report returned. Missing report is not proof of unconfigured account.',
      targetSection: 'Search Intelligence',
    },
    {
      id: 'ga4',
      name: 'Google Analytics 4',
      category: 'Google & Meta',
      mode: 'Read-only report evidence',
      status: r?.dependencies.retainedSections==='disabled'?'Disabled':searchStatus(s?.googleanalytics4),
      freshness: formatIst(s?.googleanalytics4?.retrievedAt),
      evidence: s?.googleanalytics4 ? s.googleanalytics4.startDate+' – '+s.googleanalytics4.endDate+' · stored period totals only; no live token probe.' : 'No validated period report returned. Missing report is not proof of unconfigured account.',
      targetSection: 'Conversion Intelligence',
    },
    {
      id: 'facebook',
      name: 'Facebook Page (Paanagam)',
      category: 'Google & Meta',
      mode: 'Windsor.ai manual import',
      status: fbStatus,
      freshness: formatIst(p?.facebook.report?.retrievedAt),
      evidence: p?.facebook.report
        ? `${p.facebook.report.startDate} – ${p.facebook.report.endDate} (manual import only; no auto-sync)`
        : 'Stored import only; no automatic sync or live token probe.',
      targetSection: 'Social & Content Intelligence',
    },
    {
      id: 'instagram',
      name: 'Instagram reach',
      category: 'Google & Meta',
      mode: 'Approved reach snapshot',
      status: feedStatus('instagram'),
      freshness: '24-hour validity at check time',
      evidence: 'Stored aggregates only. Direct Instagram API access remains unverified.',
      targetSection: 'Social & Content Intelligence',
    },
    {
      id: 'windsor',
      name: 'Windsor.ai Data Bridge',
      category: 'Google & Meta',
      mode: 'Manual import',
      status: windsorStatus,
      freshness: 'Per-source timestamp',
      evidence:
        (windsorStatus === 'Stored Evidence'||windsorStatus==='Stale Evidence')
          ? 'Validated stored reports only. Never implies live OAuth health. See each source for its own retrieval timestamp.'
          : windsorStatus === 'No Stored Evidence'
          ? 'No Windsor.ai import records found in candidate.'
          : 'Provider evidence endpoint could not be read.',
    },
    {
      id: 'whatsapp',
      name: 'PBOS WhatsApp (Isolated)',
      category: 'Communication & AI',
      mode: 'Webhook ingestion',
      status: !r
        ? 'Unavailable'
        : (r.dependencies.whatsappInbox === 'ready' || r.dependencies.whatsappInbox === 'configured')
        ? 'Unverified'
        : r.dependencies.whatsappInbox === 'unavailable'
        ? 'Unavailable'
        : 'Disabled',
      freshness: 'Configuration only',
      evidence: 'Independent PBOS receiver; configuration is not verified binding or delivery. See Customer Intelligence for the scoped diagnostic.',
      targetSection: 'Customers & Loyalty',
    },
    {
      id: 'gemini',
      name: 'Gemini AI Advisor',
      category: 'Communication & AI',
      mode: 'Advisory only',
      status: 'Contract Unavailable',
      freshness: 'Not available',
      evidence: 'No approved model invocation in retained advisor; deterministic rules only.',
      targetSection: 'AI Advisor',
    },
    {
      id: 'supabase',
      name: 'Supabase PostgreSQL',
      category: 'Infrastructure & Hardware',
      mode: 'Runtime database',
      status: r?.dependencies.database === 'ready' ? 'Ready' : 'Unavailable',
      freshness: 'Live readiness probe',
      evidence: r ? `Process: ${r.process} · Overall: ${r.status}` : 'Readiness probe did not respond.',
    },
    {
      id: 'render',
      name: 'Render Candidate Runtime',
      category: 'Infrastructure & Hardware',
      mode: 'Web service',
      status: r ? (r.status === 'ok' ? 'Ready' : r.status === 'degraded' ? 'Degraded' : 'Unavailable') : 'Unavailable',
      freshness: 'Live request',
      evidence: 'Serving this isolated candidate session without credential exposure.',
    },
    {
      id: 'cloudflare',
      name: 'Cloudflare Edge / DNS',
      category: 'Infrastructure & Hardware',
      mode: 'External control plane',
      status: 'Unverified',
      freshness: 'Managed externally',
      evidence: 'Maintenance rules and DNS managed outside candidate runtime.',
    },
    {
      id: 'smartconnect',
      name: 'SmartConnect & CCTV (Read-Only)',
      category: 'Infrastructure & Hardware',
      mode: 'Private aggregate snapshot',
      status: feedStatus('footfall'),
      freshness: 'Five-minute validity at check time',
      evidence: 'Verified hourly counts only. No camera ports or credentials exposed.',
      targetSection: 'CCTV & SmartConnect',
    },
    {id:'google-login',name:'Google owner login',category:'Infrastructure & Hardware',mode:'Candidate login configuration',status:!r?'Unavailable':r.dependencies.googleLogin==='ready'?'Unverified':'Disabled',freshness:'Configuration only',evidence:'Preview configuration is not proof of Google login, consent, callback or session binding. Verified owner access required.'},
    {id:'citations',name:'Apple Maps / Bing / Justdial citations',category:'Google & Meta',mode:'Manual observation evidence',status:'Unverified',freshness:'Checked in Local Intelligence',evidence:'Inspect stored named directory observations; no live provider token, listing absence, or NAP claim.',targetSection:'Local Intelligence'},
    {id:'maps-rank',name:'Geographic Maps rank',category:'Google & Meta',mode:'Manual observation evidence',status:'Unverified',freshness:'Checked in Local Intelligence',evidence:'Compare reviewed observations for matching search points only. GBP impressions are not rankings.',targetSection:'Local Intelligence'},
    {id:'backlinks',name:'Local backlinks & authority',category:'Google & Meta',mode:'Manual observation evidence',status:'Unverified',freshness:'Checked in Local Intelligence',evidence:'Reviewed referring hosts only. Authority scoring unavailable.',targetSection:'Local Intelligence'},
    {id:'media',name:'Real café photo & video library',category:'Google & Meta',mode:'Asset provenance contract',status:'Contract Unavailable',freshness:'Not available',evidence:'No verified real media library, ownership or usage-rights contract.',targetSection:'Social & Content Intelligence'},
  ];

  const term=query.trim().toLowerCase();
  const visibleRows=rows.filter(row=>(!statusFilter||row.status===statusFilter)&&(!term||[row.name,row.category,row.mode].some(v=>v.toLowerCase().includes(term))));
  const readyCount = rows.filter((x) => x.status === 'Ready').length;
  const storedCount = rows.filter((x) => x.status === 'Stored Evidence'||x.status==='Stale Evidence').length;
  const unverifiedCount = rows.filter((x) => x.status === 'Unverified').length;

  return (
    <div className="space-y-4 min-w-0">
      <nav aria-label="Administration views" className="flex flex-wrap gap-2">{ADMIN_VIEWS.map(([v,label])=><button key={v} type="button" className={buttonSecondaryClass} aria-pressed={view===v} onClick={()=>setView(v)}>{label}</button>)}</nav>
      {view==='security'?<section className={cardClass+' p-4 space-y-2'}><h3>Security and access</h3><p>Current candidate session: verified OWNER {access?.aal?.toUpperCase()}. Google preview configuration does not verify Google sign-in; session binding, logout/revocation and broker rollout require authenticated acceptance. No policy changes here.</p><p>POS authority and production authentication remain separate.</p></section>:view==='preferences'?<section className={cardClass+' p-4 space-y-2'}><h3>Outlet preferences</h3><p>Reporting uses IST and INR. Approved outlet profile and editable PBOS preferences require a scoped contract. No POS settings are editable here.</p></section>:view==='backup'?<FacilitiesBackup key={scopeKey} token={token} fetchImpl={fetchImpl}/>:<>
      <section aria-label="Unified Connection Centre" className={cardClass + ' p-4 space-y-4 min-w-0'}>
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-lg font-semibold">Unified Connection Centre</h3>
            <p className="text-sm text-stone-700">
              Single view of configuration, verification evidence, freshness, and isolation boundaries. Feature enablement never implies live connectivity. No credentials or tokens are exposed.
            </p>
            {current&&!totalFailure&&<p className="text-xs text-stone-600">
              {readyCount} ready · {storedCount} stored evidence · {unverifiedCount} unverified ·{' '}
              {rows.length - readyCount - storedCount - unverifiedCount} other states
            </p>}
          </div>
          <button type="button" className={buttonSecondaryClass} onClick={() => refresh((n) => n + 1)}>
            Re-check status
          </button>
        </header>

        {partialFailure && (
          <p role="alert" className="text-xs rounded border border-amber-300 bg-amber-50 text-amber-900 px-3 py-2">
            Partial telemetry failure:{' '}
            {current?.readinessFailed&&'Readiness probe unavailable. '}{current?.providerFailed&&'Provider evidence unavailable. '}{current?.searchFailed&&'Search/GA4 report unavailable.'}{' '}
            Showing validated evidence from responding endpoints only.
          </p>
        )}

        {!current ? (
          <StateBlock kind="loading" title="Checking runtime readiness and stored evidence…" />
        ) : totalFailure ? (
          <StateBlock kind="error" title="Could not retrieve connection status." onRetry={() => refresh((n) => n + 1)} />
        ) : (
          <>
          {feeds?<details className={cardClass+' p-3'}>
            <summary>Approved reports · {[...feeds.values()].filter(state=>state==='reported').length} of {feeds.size} reporting at last check</summary>
            <ul>{[...reportLabels].map(([kind,label])=><li key={kind}>{label} · {feeds.get(kind)}</li>)}</ul>
          </details>:<p>Approved report status unavailable. Re-check status to retry.</p>}
          <div className="flex flex-wrap gap-3 items-end"><label>Search connections<input type="search" className="block w-full" value={query} onChange={e=>setQuery(e.target.value)}/></label><label>Filter connection status<select className="block w-full" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="">All statuses</option>{Object.keys(statusBadgeClass).map(status=><option key={status}>{status}</option>)}</select></label><button type="button" className={buttonSecondaryClass} onClick={()=>{setQuery('');setStatusFilter('');}}>Clear filters</button><p role="status">Showing {visibleRows.length} of {rows.length} connections</p></div>
          {!visibleRows.length?<StateBlock kind="empty" title="No matching connections"/>:
          <ResponsiveTableContainer ariaLabel="PBOS unified connector status table">
            <table className="w-full text-sm">
              <caption>Connector verification matrix</caption>
              <thead>
                <tr>
                  <th scope="col" className="text-left py-2 pr-3">Connector</th>
                  <th scope="col" className="text-left py-2 pr-3">Category</th>
                  <th scope="col" className="text-left py-2 pr-3">Status</th>
                  <th scope="col" className="text-left py-2 pr-3">Freshness</th>
                  <th scope="col" className="text-left py-2 pr-3">Evidence / Boundary</th>
                  <th scope="col" className="text-left py-2">Module</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => {
                  const canNavigate = Boolean(row.targetSection && VALID_SECTIONS.has(row.targetSection));
                  return (
                    <tr key={row.id} className="border-t border-stone-200 align-top">
                      <td className="py-2 pr-3 font-medium">
                        {row.name}
                        <div className="text-xs font-normal text-stone-600">{row.mode}</div>
                      </td>
                      <td className="py-2 pr-3 text-xs text-stone-700">{row.category}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">
                        <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${statusBadgeClass[row.status]}`}>
                          {row.status}
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-xs whitespace-nowrap">{row.freshness}</td>
                      <td className="py-2 pr-3 text-xs text-stone-700">{row.evidence}</td>
                      <td className="py-2">
                        {canNavigate ? (
                          <button
                            type="button"
                            className="text-xs underline text-amber-900 hover:text-amber-700"
                            onClick={() => onNavigate(row.targetSection!)}
                          >
                            Open
                          </button>
                        ) : (
                          <span className="text-xs text-stone-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ResponsiveTableContainer>}</>
        )}
      </section>

      <section className={cardClass + ' p-4 space-y-2'}>
        <h4 className="font-semibold">Publishing and moderation</h4>
        <p className="text-sm text-stone-700">
          Posting, scheduling, review replies, comment moderation and direct messages are not enabled in this candidate. No ad spending or publishing occurs.
        </p>
      </section></>}
    </div>
  );
}
