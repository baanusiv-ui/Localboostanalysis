import { describe, expect, it } from 'vitest';
import { APPROVED_MODULES, BUSINESS_CONFIG } from '../../shared/constants/business.js';
import { formatPaiseToInr } from '../../src/utils/currency.js';
import { loadServerEnv } from '../../server/config/env.js';

describe('Business configuration & shared constants', () => {
  it('defines all 15 approved module boundaries', () => {
    expect(APPROVED_MODULES).toHaveLength(15);
    expect(APPROVED_MODULES.every((m) => m.status === 'scaffolded')).toBe(true);
  });

  it('enforces Paanagam Café business metadata', () => {
    expect(BUSINESS_CONFIG.applicationName).toBe('Paanagam Intelligence');
    expect(BUSINESS_CONFIG.currency).toBe('INR');
    expect(BUSINESS_CONFIG.monetaryStorage).toBe('integer_paise');
    expect(BUSINESS_CONFIG.timezone).toBe('Asia/Kolkata');
    expect(BUSINESS_CONFIG.accessModel).toBe('owner_only');
  });

  it('formats integer paise to INR and rejects floats', () => {
    expect(formatPaiseToInr(12500)).toContain('125.00');
    expect(() => formatPaiseToInr(12.5)).toThrow();
  });

  it('validates server environment defaults', () => {
    const parsed = loadServerEnv({});
    expect(parsed.PORT).toBe(4000);
    expect(parsed.NODE_ENV).toBe('development');
  });
});
