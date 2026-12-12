/** Deduplicate repeated imports, not distinct sales batches for the same date. */
export function deduplicatePosSummaries<T extends {
  restaurantId?: unknown; periodDate?: unknown; periodType?: unknown;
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
    const key = JSON.stringify([
      String(row.restaurantId ?? ''),
      String(row.periodDate || '').slice(0, 10),
      String(row.periodType || ''),
      String(row.sourceProvider || '').trim().toLowerCase(),
      importKey,
    ]);
    const previous = keyed.get(key);
    if (!previous || timestamp(row) > timestamp(previous)) keyed.set(key, row);
  }
  return [...keyed.values(), ...unkeyed];
}
