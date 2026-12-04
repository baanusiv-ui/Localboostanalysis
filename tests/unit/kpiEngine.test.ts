import { describe, expect, it } from 'vitest';
import {
  calculateCanonicalKpis,
  calculateProductProfitabilityPaise,
  comparePeriods,
} from '../../shared/kpi/kpiEngine.js';

describe('Canonical KPI Engine (Integer Paise)', () => {
  it('calculates all core KPIs accurately in integer paise', () => {
    const result = calculateCanonicalKpis({
      grossSalesPaise: 1000000, // ₹10,000.00
      discountsPaise: 50000,    // ₹500.00
      refundsPaise: 50000,      // ₹500.00
      cogsPaise: 300000,        // ₹3,000.00
      operatingExpensesPaise: 200000, // ₹2,000.00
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
    expect(result.dataQuality.expensesComplete).toBe(true);
    expect(result.dataQuality.hasSalesData).toBe(true);
  });

  it('handles zero denominators, missing records, and incomplete expenses safely', () => {
    const result = calculateCanonicalKpis({
      grossSalesPaise: null,
      discountsPaise: null,
      refundsPaise: null,
      cogsPaise: null,
      operatingExpensesPaise: null,
      fixedCostsPaise: 0,
      variableCostsPaise: 0,
      expensesComplete: false,
      transactionCount: 0,
      averageInventoryValuePaise: 0,
      closingStockUnits: 10,
      avgDailyUsageUnits: 0,
      wastageUnits: 0,
      totalUsedOrSoldUnits: 0,
      totalCustomers: 0,
      returningCustomers: 0,
      repeatPurchases: 0,
      marketingClicks: 0,
      marketingConversions: 0,
    });

    expect(result.netSalesPaise).toBe(0);
    expect(result.grossMarginPercent).toBeNull();
    expect(result.netOperatingProfitPaise).toBeNull();
    expect(result.averageBillValuePaise).toBeNull();
    expect(result.breakEvenRevenuePaise).toBeNull();
    expect(result.inventoryTurnover).toBeNull();
    expect(result.stockCoverageDays).toBeNull();
    expect(result.wastagePercent).toBeNull();
    expect(result.customerRetentionPercent).toBeNull();
    expect(result.repeatPurchaseRatePercent).toBeNull();
    expect(result.marketingConversionRatePercent).toBeNull();
    expect(result.dataQuality.expensesComplete).toBe(false);
    expect(result.dataQuality.hasSalesData).toBe(false);
  });

  it('calculates product profitability and period comparisons', () => {
    const prod = calculateProductProfitabilityPaise(50000, 20000);
    expect(prod.profitPaise).toBe(30000);
    expect(prod.marginPercent).toBe(60);

    const cmp = comparePeriods(120000, 100000);
    expect(cmp.delta).toBe(20000);
    expect(cmp.deltaPercent).toBe(20);

    const zeroCmp = comparePeriods(100000, 0);
    expect(zeroCmp.deltaPercent).toBeNull();
  });
});
