import {summarizeMeterReadings,normalizeMeterObservation} from '../../services/facility-energy.mjs';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

type Reading = { category: string; title: string; zone: string; kwh: number | null; recordedAt: string; meterObservation?:ReturnType<typeof normalizeMeterObservation> };

export function EnergyIntelligence({ rows }: { rows: readonly Reading[] }) {
  const summary=summarizeMeterReadings(rows);
  const groups = new Map<string, Reading[]>();
  for (const row of rows) {
    if (row.category !== 'Energy reading' || row.kwh === null || row.meterObservation!==undefined) continue;
    const key = JSON.stringify([row.zone, row.title]);
    const readings = groups.get(key) ?? [];
    readings.push(row);
    groups.set(key, readings);
  }
  return (
    <section aria-label="Energy Intelligence" className="space-y-3 p-4">
      <h3 className="font-semibold">Energy Intelligence</h3>
      <p>
        Manual readings from the latest 100 equipment observations. Legacy values have unknown reading type. Explicit cumulative readings use the same manual meter reference and counter cycle; only observed intervals are compared.
      </p>
      {!groups.size&&!summary.series.length && <p>Choose Energy reading below to record kWh for an item and zone.</p>}
      <p>Tariff, opening hours and matching POS bill evidence are unavailable; no energy cost or per-hour/per-bill efficiency inferred. Different meters and reset cycles are not summed.</p>
      <p>{summary.legacyCount} legacy readings excluded from cumulative analysis.</p>
      {summary.series.map(s=><div className="rounded border p-3" key={JSON.stringify([s.meterReference,s.counterCycle])}><h4>{s.meterReference} · cycle {s.counterCycle}</h4>
       <p>{s.observations} distinct observed timestamps · {new Date(s.startAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} – {new Date(s.endAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</p>
       {Date.now()-Date.parse(s.endAt)>30*86400000&&<p role="status">Historical reading · latest observation older than 30 days.</p>}
       {s.state==='reported'&&<p>Elapsed interval · {((Date.parse(s.endAt)-Date.parse(s.startAt))/3600000).toFixed(2)} hours</p>}
       <p>{s.state==='reported'?'Observed interval consumption: '+Number(s.consumptionKwh!.toPrecision(12))+' kWh':s.state==='conflicting'?'Consumption unavailable: conflicting readings at the same timestamp.':s.state==='reset_or_error'?'Consumption unavailable: counter decreased; verify reset/rollover and use a new cycle.':'Consumption unavailable: need two distinct readings.'}</p>
      </div>)}
      {Array.from(groups, ([key, readings]) => {
        readings.sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt));
        const [latest, prior] = readings;
        return (
          <details key={key} className="rounded border p-3">
            <summary>
              {latest.title} · {latest.zone} · {latest.kwh} kWh ·{' '}
              {new Date(latest.recordedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
            </summary>
            {prior && prior.kwh !== null && latest.kwh !== null && latest.kwh < prior.kwh && (
              <p>Reading below previous value. Check the meter and recording method.</p>
            )}
            <ResponsiveTableContainer ariaLabel="Energy readings">
              <table className="w-full text-sm">
                <caption>
                  Reading history for {latest.title} in {latest.zone}
                </caption>
                <thead>
                  <tr>
                    <th>Recorded (IST)</th>
                    <th>kWh</th>
                  </tr>
                </thead>
                <tbody>
                  {readings.map((row, index) => (
                    <tr key={index}>
                      <td>{new Date(row.recordedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</td>
                      <td>{row.kwh}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTableContainer>
          </details>
        );
      })}
    </section>
  );
}
