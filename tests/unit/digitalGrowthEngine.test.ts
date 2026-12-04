import { describe, expect, it } from 'vitest';
import {
  APPROVED_GROWTH_DISCIPLINES,
  calculateCompositeGrowthScore,
} from '../../shared/growth/digitalGrowthEngine.js';

describe('Digital Growth Intelligence (19 Disciplines)', () => {
  it('defines all 19 approved disciplines and excludes ASO', () => {
    expect(APPROVED_GROWTH_DISCIPLINES).toHaveLength(19);
    const codes = APPROVED_GROWTH_DISCIPLINES.map((d) => d.code as string);
    expect(codes).not.toContain('ASO');
    expect(codes).toContain('SEO');
    expect(codes).toContain('GEO');
    expect(codes).toContain('LLMO');
    expect(codes).toContain('HYPERLOCAL_SEO');
  });

  it('computes composite growth score safely ignoring null disciplines', () => {
    expect(calculateCompositeGrowthScore([null, null])).toBeNull();
    expect(calculateCompositeGrowthScore([80, 90, null])).toBe(85);
  });
});
