import { describe, expect, it } from 'vitest';
import {
  calculateCustomerMetrics,
  classifyRfmSegment,
  filterWinBackEligible,
} from '../../shared/customers/customerEngine.js';

describe('Customer Intelligence & Retention Engine', () => {
  it('classifies RFM segments accurately', () => {
    expect(classifyRfmSegment(5, 6, 150000)).toBe('champions');
    expect(classifyRfmSegment(20, 3, 50000)).toBe('loyal');
    expect(classifyRfmSegment(45, 2, 20000)).toBe('at_risk');
    expect(classifyRfmSegment(90, 1, 10000)).toBe('hibernating');
  });

  it('calculates CLV, repeat purchase rate, and average spend in integer paise', () => {
    const metrics = calculateCustomerMetrics([
      { customerId: 'c1', totalSpentPaise: 100000, purchaseCount: 4, daysSinceLastPurchase: 5, whatsappOptIn: true },
      { customerId: 'c2', totalSpentPaise: 20000, purchaseCount: 1, daysSinceLastPurchase: 45, whatsappOptIn: true },
    ]);

    expect(metrics.totalCustomers).toBe(2);
    expect(metrics.returningCustomers).toBe(1);
    expect(metrics.repeatPurchaseRatePercent).toBe(50);
    expect(metrics.averageClvPaise).toBe(60000);
    expect(metrics.averageSpendPaise).toBe(24000);
    expect(metrics.averageFrequency).toBe(2.5);
  });

  it('enforces human approval and WhatsApp opt-in for win-back campaigns', () => {
    const records = [
      { customerId: 'c1', totalSpentPaise: 50000, purchaseCount: 2, daysSinceLastPurchase: 40, whatsappOptIn: true },
      { customerId: 'c2', totalSpentPaise: 50000, purchaseCount: 2, daysSinceLastPurchase: 40, whatsappOptIn: false },
    ];

    expect(filterWinBackEligible(records, 30, false)).toHaveLength(0);
    const approved = filterWinBackEligible(records, 30, true);
    expect(approved).toHaveLength(1);
    expect(approved[0]?.customerId).toBe('c1');
  });
});
