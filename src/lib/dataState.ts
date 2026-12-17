/**
 * Presentation-only classification of how trustworthy a figure on screen is.
 * Never upgrades a source to "verified" unless the API reported a verified connection.
 */
export type DataState = 'loading' | 'verified' | 'stale' | 'unavailable' | 'not_connected';

/** A verified source that has not synced within this window is shown as stale. */
export const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

/** Clock skew tolerated before a timestamp is treated as "from the future". */
export const FUTURE_SKEW_MS = 5 * 60 * 1000;

/** Epoch ms for a usable sync timestamp, or null when missing, malformed or in the future. */
export function parseSyncTimestamp(value: unknown, now: number = Date.now()): number | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || ms > now + FUTURE_SKEW_MS) return null;
  return ms;
}

export function sourceDataState(
  input: { canonicalState?: string | null; lastSyncAt?: string | null; loading?: boolean },
  now: number = Date.now()
): DataState {
  if (input.loading) return 'loading';
  const synced = parseSyncTimestamp(input.lastSyncAt, now);
  // A connection that has never synced (or reports an invalid/future time) has delivered no usable figures.
  if (synced === null) return 'unavailable';
  // Figures from an unverified or long-silent source are old data, not current data.
  return input.canonicalState === 'CONNECTED_VERIFIED' && now - synced <= STALE_AFTER_MS ? 'verified' : 'stale';
}
