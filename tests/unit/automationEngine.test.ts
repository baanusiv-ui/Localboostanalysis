import { describe, expect, it } from 'vitest';
import {
  REPORT_TYPES,
  buildIdempotencyKey,
  escapeCsvCell,
  shouldSuppressDuplicateAlert,
} from '../../shared/automation/automationEngine.js';

describe('Phase 14 Automations, Reports & Alerts Engine', () => {
  it('builds idempotency keys and suppresses duplicate alerts', () => {
    const key = buildIdempotencyKey('daily-briefing', '2026-12-27');
    expect(key).toBe('daily-briefing:2026-12-27');

    const active = new Set<string>([key]);
    expect(shouldSuppressDuplicateAlert(active, key)).toBe(true);
    expect(shouldSuppressDuplicateAlert(active, 'stock-alert:2026-12-27')).toBe(false);
  });

  it('escapes CSV cells safely against formula injection and defines all 12 report types', () => {
    expect(REPORT_TYPES).toHaveLength(12);
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell('Paanagam, Café')).toBe('"Paanagam, Café"');
  });
});
