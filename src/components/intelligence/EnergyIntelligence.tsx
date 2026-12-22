import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

type Reading = { category: string; title: string; zone: string; kwh: number | null; recordedAt: string };

export function EnergyIntelligence({ rows }: { rows: readonly Reading[] }) {
  const groups = new Map<string, Reading[]>();
  for (const row of rows) {
    if (row.category !== 'Energy reading' || row.kwh === null) continue;
    const key = JSON.stringify([row.zone, row.title]);
    const readings = groups.get(key) ?? [];
    readings.push(row);
    groups.set(key, readings);
  }
  return (
    <section aria-label="Energy Intelligence" className="space-y-3 p-4">
      <h3 className="font-semibold">Energy Intelligence</h3>
      <p>
        Manual readings from the latest 100 equipment observations. Each series uses the same item and zone. Reading type and interval are unknown, so consumption and cost cannot be calculated.
      </p>
      {!groups.size && <p>Choose Energy reading below to record kWh for an item and zone.</p>}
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
