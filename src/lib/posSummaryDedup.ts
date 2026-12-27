/** Deduplicate repeated imports, not distinct sales batches for the same date. */
export function deduplicatePosSummaries<T extends {
  id?: unknown; restaurantId?: unknown; periodDate?: unknown; periodType?: unknown;
  sourceProvider?: unknown; dedupeKey?: unknown; syncedAt?: unknown; updatedAt?: unknown;
}>(rows: readonly T[]): T[] {
  const keyed = new Map<string, T>();
  const unkeyed: T[] = [];
  const timestamp = (row: T) => Date.parse(String(row.syncedAt || row.updatedAt || '')) || 0;
  for (const row of rows) {
    const importKey = String(row.dedupeKey || '').trim();
    if (!importKey) {
      // No stable identity: preserve the record rather than guessing it is a duplicate.
      unkeyed.push(row);
      continue;
    }
    // Candidate exchange publishes full daily replacements. Its key includes the revision.
    const snapshot = row.sourceProvider === 'pos_candidate_exchange' && row.periodType === 'daily'
      && Number.isSafeInteger(row.id) && Number(row.id)>0;
    const key = JSON.stringify([
      String(row.restaurantId ?? ''),
      String(row.periodDate || '').slice(0, 10),
      String(row.periodType || ''),
      String(row.sourceProvider || '').trim().toLowerCase(),
      snapshot ? 'daily-snapshot' : importKey,
    ]);
    const previous = keyed.get(key);
    if (!previous || (snapshot && row.id !== previous.id ? Number(row.id) > Number(previous.id) : timestamp(row) > timestamp(previous))) keyed.set(key, row);
  }
  return [...keyed.values(), ...unkeyed];
}
