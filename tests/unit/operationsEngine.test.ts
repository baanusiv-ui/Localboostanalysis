import { describe, expect, it } from 'vitest';
import {
  calculateConsumptionVariance,
  calculateSopCompliancePercent,
  calculateStaffMetrics,
  convertUnit,
} from '../../shared/operations/operationsEngine.js';

describe('Recipe, SOP & Staff Operations Engine', () => {
  it('converts standard units and rejects incompatible conversions', () => {
    expect(convertUnit(2.5, 'kg', 'g')).toBe(2500);
    expect(convertUnit(500, 'ml', 'L')).toBe(0.5);
    expect(() => convertUnit(1, 'kg', 'ml')).toThrow('Incompatible unit conversion');
  });

  it('calculates consumption variance and SOP compliance', () => {
    const variance = calculateConsumptionVariance(10, 11, 5000);
    expect(variance.varianceUnits).toBe(1);
    expect(variance.variancePaise).toBe(5000);
    expect(variance.variancePercent).toBe(10);

    expect(calculateSopCompliancePercent(18, 20)).toBe(90);
    expect(calculateSopCompliancePercent(0, 0)).toBeNull();
  });

  it('calculates staff productivity and handles zero denominators safely', () => {
    const metrics = calculateStaffMetrics(1000000, 200000, 40);
    expect(metrics.salesPerLabourHourPaise).toBe(25000);
    expect(metrics.labourCostPercent).toBe(20);

    const zero = calculateStaffMetrics(0, 0, 0);
    expect(zero.salesPerLabourHourPaise).toBeNull();
    expect(zero.labourCostPercent).toBeNull();
  });
});
