import { useEffect, useState } from 'react';
import type { CandidateAccess } from '../executive/SupabaseExecutiveDashboard';
import { parseProviderEvidence } from '../intelligence/CandidateProviderEvidence';
import { StateBlock, cardClass, buttonSecondaryClass } from '../ui/primitives';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

type ReadinessResponse = {
  ok: boolean;
  status: 'ok' | 'degraded' | 'unavailable';
  process: string;
  dependencies: {
    database: 'ready' | 'unavailable';
    retainedSections: 'ready' | 'disabled';
    whatsappInbox: 'ready' | 'disabled' | 'unavailable';
    googleLogin: 'ready' | 'disabled';
  };
};

type ConnectorRow = {
  id: string;
  name: string;
  category: 'Business & Storefront' | 'Google & Meta' | 'Communication & AI' | 'Infrastructure & Hardware';
  mode: string;
  status: 'Ready' | 'Stored Evidence' | 'Degraded' | 'Disabled' | 'Not Configured' | 'Unavailable';
  freshness: string;
  evidence: string;
  targetSection?: string;
};

const statusBadgeClass: Record<ConnectorRow['status'], string> = {
  Ready: 'bg-emerald-100 text-emerald-900 border border-emerald-300',
  'Stored Evidence': 'bg-amber-100 text-amber-900 border border-amber-300',
  Degraded: 'bg-amber-100 text-amber-900 border border-amber-400',
  Disabled: 'bg-stone-100 text-stone-700 border border-stone-300',
  'Not Configured': 'bg-stone-100 text-stone-700 border border-stone-300',
  Unavailable: 'bg-red-100 text-red-900 border border-red-300',
};

const formatIst = (value: string | null | undefined) =>
  value ? `${new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST` : 'Not available';

function isValidReadiness(v: unknown): v is ReadinessResponse {
  if (!v || typeof v !== 'object') return false;
  const r = v as Partial<ReadinessResponse>;
  return (
    typeof r.ok === 'boolean' &&
    typeof r.status === 'string' &&
    !!r.dependencies &&
    typeof r.dependencies.database === 'string'
  );
}

export function ConnectionCentre({
  token,
  access,
  scopeKey,
  onNavigate,
  fetchImpl,
}: {
  token: () => Promise<string | null>;
  access: CandidateAccess | null;
  scopeKey: string;
  onNavigate: (section: string) => void;
  fetchImpl?: typeof fetch;
}) {
  const allowed = access?.ok === true && access.role === 'OWNER' && access.aal === 'aal2';
  const [rev, refresh] = useState(0);
  const [state, setState] = useState<{
    key: string;
    readiness: ReadinessResponse | null;
    provider: ReturnType<typeof parseProviderEvidence> | null;
    error: boolean;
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
      const [readinessRes, providerRes] = await Promise.allSettled([
        doFetch('/api/candidate/readiness', { cache: 'no-store', credentials: 'omit', signal: abort.signal }),
        doFetch('/api/candidate/provider-evidence', {
          headers: { Authorization: `Bearer ${t}` },
          cache: 'no-store',
          credentials: 'omit',
          signal: abort.signal,
        }),
      ]);

      let readiness: ReadinessResponse | null = null;
      if (readinessRes.status === 'fulfilled' && readinessRes.value.ok) {
        const raw = await readinessRes.value.json().catch(() => null);
        if (isValidReadiness(raw)) readiness = raw;
      }

      let provider: ReturnType<typeof parseProviderEvidence> | null = null;
      if (providerRes.status === 'fulfilled' && providerRes.value.ok) {
        try {
          provider = parseProviderEvidence(await providerRes.value.json());
        } catch {
          provider = null;
        }
      }

      if (!abort.signal.aborted) {
        setState({ key, readiness, provider, error: !readiness && !provider });
      }
    })().catch(() => {
      if (!abort.signal.aborted) setState({ key, readiness: null, provider: null, error: true });
    });
    return () => abort.abort();
  }, [allowed, key, token, fetchImpl]);

  if (!allowed) return <p role="status">Unified Connection Centre requires verified owner MFA (AAL2).</p>;

  const current = state?.key === key ? state : null;
  const r = current?.readiness;
  const p = current?.provider;

  const rows: ConnectorRow[] = [
    {
      id: 'pos',
      name: 'Paanagam POS Exchange',
      category: 'Business & Storefront',
      mode: 'Read-only exchange',
      status: r?.dependencies.retainedSections === 'ready' ? 'Ready' : r ? 'Disabled' : 'Unavailable',
      freshness: 'Scoped per request',
      evidence: 'Read-only sales, FIFO, BOM and costing exchange. No write access.',
      targetSection: 'Food Costing & Menu Engineering',
    },
    {
      id: 'website',
      name: 'Website (96degree.co.in)',
      category: 'Business & Storefront',
      mode: 'Availability check only',
      status: r?.dependencies.retainedSections === 'ready' ? 'Ready' : 'Not Configured',
      freshness: 'Manual owner check',
      evidence: 'Read-only availability probe. No storefront write actions.',
      targetSection: 'Website Management',
    },
    {
      id: 'gbp',
      name: 'Google Business Profile',
      category: 'Google & Meta',
      mode: 'Windsor.ai manual import',
      status: p?.google.state === 'imported' ? 'Stored Evidence' : p?.google.state === 'no_import' ? 'Not Configured' : 'Unavailable',
      freshness: formatIst(p?.google.retrievedAt),
      evidence: p?.google.state === 'imported' ? `${p.google.records} recorded days stored` : 'No verified live token probe in candidate.',
      targetSection: 'Local Intelligence',
    },
    {
      id: 'gsc',
      name: 'Google Search Console',
      category: 'Google & Meta',
      mode: 'Read-only search evidence',
      status: r?.dependencies.retainedSections === 'ready' ? 'Not Configured' : 'Disabled',
      freshness: 'Checked per module',
      evidence: 'Requires verified GSC property and report rows.',
      targetSection: 'Search Intelligence',
    },
    {
      id: 'ga4',
      name: 'Google Analytics 4',
      category: 'Google & Meta',
      mode: 'Read-only report evidence',
      status: 'Not Configured',
      freshness: 'Not available',
      evidence: 'Verified GA4 property binding pending owner acceptance.',
      targetSection: 'Conversion Intelligence',
    },
    {
      id: 'facebook',
      name: 'Facebook Page (Paanagam)',
      category: 'Google & Meta',
      mode: 'Windsor.ai manual import',
      status: p?.facebook.state === 'imported' ? 'Stored Evidence' : p?.facebook.state === 'no_import' ? 'Not Configured' : 'Unavailable',
      freshness: formatIst(p?.facebook.report?.retrievedAt),
      evidence: p?.facebook.report ? `${p.facebook.report.startDate} – ${p.facebook.report.endDate}` : 'Stored import only; no automatic sync.',
      targetSection: 'Social & Content Intelligence',
    },
    {
      id: 'instagram',
      name: 'Instagram (@paanagam.cafe)',
      category: 'Google & Meta',
      mode: 'Not configured',
      status: 'Not Configured',
      freshness: 'Not available',
      evidence: 'No approved Instagram account bound in candidate runtime.',
      targetSection: 'Social & Content Intelligence',
    },
    {
      id: 'windsor',
      name: 'Windsor.ai Data Bridge',
      category: 'Google & Meta',
      mode: 'Manual import',
      status: p ? 'Stored Evidence' : 'Unavailable',
      freshness: formatIst(p?.facebook.report?.retrievedAt ?? p?.google.retrievedAt),
      evidence: 'Provides read-only Google/Facebook imports. Never implies live OAuth health.',
    },
    {
      id: 'whatsapp',
      name: 'PBOS WhatsApp (Isolated)',
      category: 'Communication & AI',
      mode: 'Webhook ingestion',
      status:
        r?.dependencies.whatsappInbox === 'ready'
          ? 'Ready'
          : r?.dependencies.whatsappInbox === 'unavailable'
          ? 'Unavailable'
          : 'Disabled',
      freshness: 'Flag & secret gated',
      evidence: 'Strictly isolated from POS and website WhatsApp credentials.',
    },
    {
      id: 'gemini',
      name: 'Gemini AI Advisor',
      category: 'Communication & AI',
      mode: 'Advisory only',
      status: 'Not Configured',
      freshness: 'Not available',
      evidence: 'AI provider key verification pending owner acceptance.',
      targetSection: 'AI Advisor',
    },
    {
      id: 'supabase',
      name: 'Supabase PostgreSQL',
      category: 'Infrastructure & Hardware',
      mode: 'Runtime database',
      status: r?.dependencies.database === 'ready' ? 'Ready' : r ? 'Unavailable' : 'Not Configured',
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
      status: 'Not Configured',
      freshness: 'Managed externally',
      evidence: 'Maintenance rules and DNS managed outside candidate runtime.',
    },
    {
      id: 'smartconnect',
      name: 'SmartConnect & CCTV (Read-Only)',
      category: 'Infrastructure & Hardware',
      mode: 'Excluded / preserved',
      status: 'Disabled',
      freshness: 'Local agent preserved',
      evidence: 'Kept independent (PR #112 preserved). No camera ports or credentials exposed.',
    },
  ];

  const readyCount = rows.filter((x) => x.status === 'Ready').length;
  const storedCount = rows.filter((x) => x.status === 'Stored Evidence').length;

  return (
    <section aria-label="Unified Connection Centre" className={cardClass + ' p-4 space-y-4 min-w-0'}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-lg font-semibold">Unified Connection Centre</h3>
          <p className="text-sm text-stone-700">
            Single view of configuration, verification evidence, freshness, and isolation boundaries. No credentials or tokens are exposed.
          </p>
          <p className="text-xs text-stone-600">
            {readyCount} ready · {storedCount} stored evidence · {rows.length - readyCount - storedCount} disabled / not configured / unavailable
          </p>
        </div>
        <button type="button" className={buttonSecondaryClass} onClick={() => refresh((n) => n + 1)}>
          Re-check status
        </button>
      </header>

      {!current ? (
        <StateBlock kind="loading" title="Checking runtime readiness and stored evidence…" />
      ) : current.error ? (
        <StateBlock kind="error" title="Could not retrieve connection status." onRetry={() => refresh((n) => n + 1)} />
      ) : (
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
              {rows.map((row) => (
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
                    {row.targetSection ? (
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
              ))}
            </tbody>
          </table>
        </ResponsiveTableContainer>
      )}
    </section>
  );
}
