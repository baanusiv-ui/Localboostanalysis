import { describe, expect, it } from 'vitest';
import {
  calculateCanonicalKpis,
  calculateProductProfitabilityPaise,
  comparePeriods,
} from '../../shared/kpi/kpiEngine.js';

describe('Canonical KPI Engine (Integer Paise)', () => {
  it('calculates all core KPIs accurately in integer paise', () => {
    const result = calculateCanonicalKpis({
      grossSalesPaise: 1000000,
      discountsPaise: 50000,
      refundsPaise: 50000,
      cogsPaise: 300000,
      operatingExpensesPaise: 200000,
      fixedCostsPaise: 150000,
      variableCostsPaise: 300000,
      expensesComplete: true,
      transactionCount: 90,
      averageInventoryValuePaise: 150000,
      closingStockUnits: 50,
      avgDailyUsageUnits: 10,
      wastageUnits: 5,
      totalUsedOrSoldUnits: 100,
      totalCustomers: 80,
      returningCustomers: 32,
      repeatPurchases: 24,
      marketingClicks: 200,
      marketingConversions: 10,
    });

    expect(result.netSalesPaise).toBe(900000);
    expect(result.grossProfitPaise).toBe(600000);
    expect(result.grossMarginPercent).toBe(66.67);
    expect(result.netOperatingProfitPaise).toBe(400000);
    expect(result.averageBillValuePaise).toBe(10000);
    expect(result.inventoryTurnover).toBe(2);
    expect(result.stockCoverageDays).toBe(5);
    expect(result.wastagePercent).toBe(5);
    expect(result.customerRetentionPercent).toBe(40);
    expect(result.repeatPurchaseRatePercent).toBe(30);
    expect(result.marketingConversionRatePercent).toBe(5);
    expect(result.breakEvenRevenuePaise).toBeGreaterThan(0);
  });

  it('preserves null for missing financial data and prevents false profit calculations', () => {
    const result = calculateCanonicalKpis({
      grossSalesPaise: null,
      discountsPaise: null,
      refundsPaise: null,
      cogsPaise: null,
      operatingExpensesPaise: null,
      fixedCostsPaise: null,
      variableCostsPaise: null,
      expensesComplete: false,
      transactionCount: null,
      averageInventoryValuePaise: null,
      closingStockUnits: null,
      avgDailyUsageUnits: null,
      wastageUnits: null,
      totalUsedOrSoldUnits: null,
      totalCustomers: null,
      returningCustomers: null,
      repeatPurchases: null,
      marketingClicks: null,
      marketingConversions: null,
    });

    expect(result.grossSalesPaise).toBeNull();
    expect(result.netSalesPaise).toBeNull();
    expect(result.grossProfitPaise).toBeNull();
    expect(result.netOperatingProfitPaise).toBeNull();
    expect(result.dataQuality.hasSalesData).toBe(false);
    expect(result.dataQuality.hasCogsData).toBe(false);
  });

  it('preserves legitimate negative net sales when refunds exceed gross sales', () => {
    const result = calculateCanonicalKpis({
      grossSalesPaise: 50000,
      discountsPaise: 10000,
      refundsPaise: 80000,
      cogsPaise: 20000,
      operatingExpensesPaise: 10000,
      fixedCostsPaise: 0,
      variableCostsPaise: 0,
      expensesComplete: true,
      transactionCount: 5,
      averageInventoryValuePaise: 0,
      closingStockUnits: 0,
      avgDailyUsageUnits: 0,
      wastageUnits: 0,
      totalUsedOrSoldUnits: 0,
      totalCustomers: 0,
      returningCustomers: 0,
      repeatPurchases: 0,
      marketingClicks: 0,
      marketingConversions: 0,
    });

    expect(result.netSalesPaise).toBe(-40000);
    expect(result.grossProfitPaise).toBe(-60000);
    expect(result.grossMarginPercent).toBeNull();
  });

  it('rejects non-integer paise values', () => {
    expect(() => calculateProductProfitabilityPaise(100.5, 50)).toThrow();
    const cmp = comparePeriods(120000, 100000);
    expect(cmp.delta).toBe(20000);
    expect(cmp.deltaPercent).toBe(20);
  });
});
