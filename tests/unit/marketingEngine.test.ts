import { describe, expect, it } from 'vitest';
import {
  calculateCpaPaise,
  calculateEngagementRatePercent,
  calculateRoasAndRoi,
  canPublishContent,
  daysUntilOpeningIst,
} from '../../shared/marketing/marketingEngine.js';

describe('Marketing & Competitor Engine', () => {
  it('calculates engagement rate, CPA, ROAS, and ROI in integer paise', () => {
    expect(calculateEngagementRatePercent(250, 5000)).toBe(5);
    expect(calculateEngagementRatePercent(10, 0)).toBeNull();

    expect(calculateCpaPaise(100000, 20)).toBe(5000);
    expect(calculateCpaPaise(100000, 0)).toBeNull();

    const { roas, roiPercent } = calculateRoasAndRoi(100000, 350000);
    expect(roas).toBe(3.5);
    expect(roiPercent).toBe(250);
  });

  it('computes opening-day countdown and enforces owner approval', () => {
    const days = daysUntilOpeningIst(new Date('2026-12-20T10:00:00+05:30'));
    expect(days).toBe(7);

    expect(canPublishContent(false)).toBe(false);
    expect(canPublishContent(true)).toBe(true);
  });
});
