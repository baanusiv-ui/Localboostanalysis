import {ownerAssurance} from '../../security/owner-session.mjs';
import { useEffect, useState } from 'react';
import type { CandidateAccess } from '../executive/SupabaseExecutiveDashboard';
import { KpiCard, KpiGrid, StateBlock, cardClass, buttonSecondaryClass } from '../ui/primitives';

type Props = { token: () => Promise<string | null>; access: CandidateAccess | null; scopeKey: string; fetchImpl?: typeof fetch };
type Coverage = { records: number; latest: string | null };
type Result = { key: string; coverage: Coverage | null; failed: boolean };
const SOURCE = 'pbosCompetitorSnapshots';

// The candidate endpoint exposes collection metadata, not competitor-level facts.
function parseCoverage(value: unknown): Coverage {
  if (!value || typeof value !== 'object' || !Array.isArray((value as { rows?: unknown }).rows)) throw Error('Invalid source response');
  const rows = (value as { rows: unknown[] }).rows;
  if (rows.length === 0) return { records: 0, latest: null };
  if (rows.length !== 1) throw Error('Unexpected competitor sources');
  const row = rows[0] as { collection?: unknown; records?: unknown; latest?: unknown } | null;
  if (!row || row.collection !== SOURCE || typeof row.records !== 'number' || !Number.isSafeInteger(row.records) || row.records < 0) throw Error('Invalid source coverage');
  const latest = typeof row.latest === 'string' && Number.isFinite(Date.parse(row.latest)) ? new Date(row.latest).toISOString() : null;
  return { records: row.records, latest };
}
export function SupabaseCompetitorIntelligence({ token, access, scopeKey, fetchImpl }: Props) {
  const allowed = access?.ok === true && access.role === 'OWNER' && ownerAssurance(access);
  const [revision, refresh] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const key = JSON.stringify([scopeKey, revision]);
  useEffect(() => {
    if (!allowed) { setResult(null); return; }
    const controller = new AbortController();
    void (async () => {
      const bearer = await token();
      if (!bearer) throw Error('Verified session required');
      if (controller.signal.aborted) return;
      const response = await (fetchImpl ?? fetch)('/api/candidate/intelligence?section=Competitor%20Intelligence', {
        headers: { Authorization: 'Bearer ' + bearer }, signal: controller.signal, cache: 'no-store', credentials: 'omit'
      });
      if (!response.ok) throw Error('Source unavailable');
      const coverage = parseCoverage(await response.json());
      if (!controller.signal.aborted) setResult({ key, coverage, failed: false });
    })().catch(() => { if (!controller.signal.aborted) setResult({ key, coverage: null, failed: true }); });
    return () => controller.abort();
  }, [allowed, key, token, fetchImpl]);
  if (!allowed) return <p role="status">Competitor Intelligence requires verified owner sign-in.</p>;
  const current = result?.key === key ? result : null;
  const coverage = current?.coverage;
  return <section aria-label="Competitor Intelligence" className="min-w-0 space-y-4">
    <header className="space-y-1">
      <h2 className="text-lg font-semibold">Competitor Intelligence</h2>
      <p>Read-only candidate source coverage · IST</p>
      <button type="button" className={buttonSecondaryClass} onClick={() => refresh(n => n + 1)}>Refresh competitor sources</button>
    </header>
    {!current ? <StateBlock kind="loading" title="Checking scoped competitor sources"/> : current.failed ? <StateBlock kind="error" title="Competitor source unavailable" onRetry={() => refresh(n => n + 1)}/> : coverage && <>
      <KpiGrid>
        <KpiCard label="Source records" value={coverage.records}/>
        <KpiCard label="Last recorded update (IST)" value={coverage.latest ? new Date(coverage.latest).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : null}/>
        <KpiCard label="Verified competitor count" value={null}/>
        <KpiCard label="Market share" value={null}/>
      </KpiGrid>
      {coverage.records === 0 && <StateBlock kind="empty" title="No competitor source records reported"/>}
    </>}
    <section className={cardClass + ' p-4 space-y-2'}>
      <h3 className="font-semibold">Competitive analysis availability</h3>
      <p>Source records are not unique competitors. A verified competitor list, price comparisons, ratings, review trends and search rankings require scoped competitor-level evidence. Those metrics are not available through this candidate endpoint.</p>
    </section>
  </section>;
}
