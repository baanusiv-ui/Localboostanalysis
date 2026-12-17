/**
 * Presentation-only classification of how trustworthy a figure on screen is.
 * Never upgrades a source to "verified" unless the API reported a verified connection.
 */
export type DataState = 'loading' | 'verified' | 'stale' | 'unavailable' | 'not_connected';

/** A verified source that has not synced within this window is shown as stale. */
export const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

export function sourceDataState(
  input: { canonicalState?: string | null; lastSyncAt?: string | null; loading?: boolean },
  now: number = Date.now()
): DataState {
  if (input.loading) return 'loading';
  const synced = input.lastSyncAt ? Date.parse(input.lastSyncAt) : NaN;
  const hasSync = Number.isFinite(synced);
  // A connection that has never synced has delivered no figures, however healthy it is.
  if (!hasSync) return 'unavailable';
  // Figures from an unverified or long-silent source are old data, not current data.
  return input.canonicalState === 'CONNECTED_VERIFIED' && now - synced <= STALE_AFTER_MS ? 'verified' : 'stale';
}
