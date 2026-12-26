import { useEffect, useState } from 'react';
import { parseLoyaltySummary } from '../../services/loyalty-summary.mjs';
import { KpiCard, KpiGrid, buttonSecondaryClass } from '../ui/primitives';

export function LoyaltySummary({
  token,
  fetchImpl = fetch,
}: {
  token: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
}) {
  const [summary, setSummary] = useState<ReturnType<typeof parseLoyaltySummary>>();
  const [revision, refresh] = useState(0);
  const reload = () => { setSummary(undefined); refresh(n => n + 1); };
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      const bearer = await token();
      if (!bearer || signal.aborted) throw Error();
      const response = await fetchImpl('/api/candidate/pos-exchange/loyalty', {
        headers: { Authorization: 'Bearer ' + bearer },
        credentials: 'omit',
        cache: 'no-store',
        signal,
      });
      if (!response.ok) throw Error();
      const body = await response.json();
      if (body?.ok !== true) throw Error();
      const value = parseLoyaltySummary(body.summary);
      if (!signal.aborted) setSummary(value);
    })().catch(() => {
      if (!signal.aborted) setSummary(null);
    });
    return () => controller.abort();
  }, [token, fetchImpl, revision]);

  if (!summary) {
    return (
      <div><p role="status">
        {summary === undefined ? 'Checking loyalty evidence…' : 'Daily POS loyalty summary unavailable.'}
      </p>{summary === null && <button type="button" className={buttonSecondaryClass} onClick={reload}>Retry loyalty evidence</button>}</div>
    );
  }
  const todayIst = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const ageDays = Math.floor((Date.parse(todayIst + 'T00:00:00Z') - Date.parse(summary.businessDay + 'T00:00:00Z')) / 86_400_000);
  const isStale = ageDays > 2;
  return (
    <section aria-label="Daily loyalty evidence">
      <h3>
        Latest reported POS day · {summary.businessDay} IST
        {isStale && <span className="ml-2 text-xs text-amber-800">(Stale · {ageDays}d old)</span>}
      </h3>
      <button type="button" className={buttonSecondaryClass} onClick={reload}>Refresh loyalty evidence</button>
      <KpiGrid>
        <KpiCard label="Members at close" value={summary.members} />
        <KpiCard label="Redemptions" value={summary.redemptions} />
        <KpiCard label="Identified customers" value={summary.customers} />
        <KpiCard
          label="Returning share"
          value={summary.customers ? ((summary.returningCustomers * 100) / summary.customers).toFixed(1) + '%' : null}
        />
      </KpiGrid>
      <p>Returning share counts identified customers with a purchase before this day. Anonymous visits are excluded.</p>
    </section>
  );
}
