import { describe, expect, it } from 'vitest';
import { STALE_AFTER_MS, sourceDataState } from '../../src/lib/dataState';

describe('source data state', () => {
  const now = Date.parse('2026-01-02T12:00:00Z');
  const fresh = new Date(now - 60_000).toISOString();
  const old = new Date(now - STALE_AFTER_MS - 60_000).toISOString();

  it('says verified only for a verified connection with a fresh sync', () => {
    expect(sourceDataState({ canonicalState: 'CONNECTED_VERIFIED', lastSyncAt: fresh }, now)).toBe('verified');
    expect(sourceDataState({ canonicalState: 'CONNECTED_VERIFIED', lastSyncAt: old }, now)).toBe('stale');
    expect(sourceDataState({ canonicalState: 'CONNECTED_VERIFIED', lastSyncAt: null }, now)).not.toBe('verified');
    expect(sourceDataState({ canonicalState: undefined, lastSyncAt: fresh }, now)).toBe('stale');
  });

  it('never reports data for a source that has not synced, and shows loading while loading', () => {
    expect(sourceDataState({ canonicalState: undefined, lastSyncAt: null }, now)).toBe('unavailable');
    expect(sourceDataState({ canonicalState: 'CONNECTED_VERIFIED', lastSyncAt: fresh, loading: true }, now)).toBe('loading');
  });
});
