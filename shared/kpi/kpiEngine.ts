export interface KpiInput {
  grossSalesPaise: number | null;
  discountsPaise: number | null;
  refundsPaise: number | null;
  cogsPaise: number | null;
  operatingExpensesPaise: number | null;
  fixedCostsPaise: number | null;
  variableCostsPaise: number | null;
  expensesComplete: boolean;
  transactionCount: number | null;
  averageInventoryValuePaise: number | null;
  closingStockUnits: number | null;
  avgDailyUsageUnits: number | null;
  wastageUnits: number | null;
  totalUsedOrSoldUnits: number | null;
  totalCustomers: number | null;
  returningCustomers: number | null;
  repeatPurchases: number | null;
  marketingClicks: number | null;
  marketingConversions: number | null;
}

export interface PeriodComparison {
  current: number | null;
  previous: number | null;
  delta: number | null;
  deltaPercent: number | null;
}

export interface CanonicalKpiResult {
  grossSalesPaise: number;
  discountsPaise: number;
  refundsPaise: number;
  netSalesPaise: number;
  cogsPaise: number;
  grossProfitPaise: number;
  grossMarginPercent: number | null;
  operatingExpensesPaise: number;
  netOperatingProfitPaise: number | null;
  averageBillValuePaise: number | null;
  transactionCount: number;
  breakEvenRevenuePaise: number | null;
  inventoryTurnover: number | null;
  stockCoverageDays: number | null;
  wastagePercent: number | null;
  customerRetentionPercent: number | null;
  repeatPurchaseRatePercent: number | null;
  marketingConversionRatePercent: number | null;
  dataQuality: {
    expensesComplete: boolean;
    hasSalesData: boolean;
  };
}

function safeInt(value: number | null | undefined): number {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 0;
  }
  return Math.trunc(value);
}

function safeDividePercent(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return null;
  }
  return Math.round((numerator / denominator) * 10000) / 100;
}

export function calculateCanonicalKpis(input: KpiInput): CanonicalKpiResult {
  const grossSalesPaise = safeInt(input.grossSalesPaise);
  const discountsPaise = safeInt(input.discountsPaise);
  const refundsPaise = safeInt(input.refundsPaise);
  const netSalesPaise = Math.max(0, grossSalesPaise - discountsPaise - refundsPaise);
  const cogsPaise = safeInt(input.cogsPaise);
  const grossProfitPaise = netSalesPaise - cogsPaise;
  const operatingExpensesPaise = safeInt(input.operatingExpensesPaise);
  const transactionCount = Math.max(0, safeInt(input.transactionCount));

  const grossMarginPercent = safeDividePercent(grossProfitPaise, netSalesPaise);
  const netOperatingProfitPaise = input.expensesComplete
    ? grossProfitPaise - operatingExpensesPaise
    : null;

  const averageBillValuePaise =
    transactionCount > 0 ? Math.round(netSalesPaise / transactionCount) : null;

  let breakEvenRevenuePaise: number | null = null;
  const fixedCosts = safeInt(input.fixedCostsPaise);
  const variableCosts = safeInt(input.variableCostsPaise);
  if (netSalesPaise > 0 && fixedCosts > 0) {
    const contributionMarginRatio = (netSalesPaise - variableCosts) / netSalesPaise;
    if (contributionMarginRatio > 0) {
      breakEvenRevenuePaise = Math.round(fixedCosts / contributionMarginRatio);
    }
  }

  const avgInv = safeInt(input.averageInventoryValuePaise);
  const inventoryTurnover =
    avgInv > 0 ? Math.round((cogsPaise / avgInv) * 100) / 100 : null;

  const stockCoverageDays =
    input.closingStockUnits !== null &&
    input.avgDailyUsageUnits !== null &&
    input.avgDailyUsageUnits > 0
      ? Math.round((input.closingStockUnits / input.avgDailyUsageUnits) * 10) / 10
      : null;

  const wastagePercent =
    input.wastageUnits !== null &&
    input.totalUsedOrSoldUnits !== null &&
    input.totalUsedOrSoldUnits > 0
      ? safeDividePercent(input.wastageUnits, input.totalUsedOrSoldUnits)
      : null;

  const customerRetentionPercent =
    input.returningCustomers !== null &&
    input.totalCustomers !== null &&
    input.totalCustomers > 0
      ? safeDividePercent(input.returningCustomers, input.totalCustomers)
      : null;

  const repeatPurchaseRatePercent =
    input.repeatPurchases !== null &&
    input.totalCustomers !== null &&
    input.totalCustomers > 0
      ? safeDividePercent(input.repeatPurchases, input.totalCustomers)
      : null;

  const marketingConversionRatePercent =
    input.marketingConversions !== null &&
    input.marketingClicks !== null &&
    input.marketingClicks > 0
      ? safeDividePercent(input.marketingConversions, input.marketingClicks)
      : null;

  return {
    grossSalesPaise,
    discountsPaise,
    refundsPaise,
    netSalesPaise,
    cogsPaise,
    grossProfitPaise,
    grossMarginPercent,
    operatingExpensesPaise,
    netOperatingProfitPaise,
    averageBillValuePaise,
    transactionCount,
    breakEvenRevenuePaise,
    inventoryTurnover,
    stockCoverageDays,
    wastagePercent,
    customerRetentionPercent,
    repeatPurchaseRatePercent,
    marketingConversionRatePercent,
    dataQuality: {
      expensesComplete: input.expensesComplete,
      hasSalesData: input.grossSalesPaise !== null && transactionCount > 0,
    },
  };
}

export function calculateProductProfitabilityPaise(
  revenuePaise: number,
  cogsPaise: number,
): { profitPaise: number; marginPercent: number | null } {
  const rev = safeInt(revenuePaise);
  const cogs = safeInt(cogsPaise);
  const profitPaise = rev - cogs;
  return {
    profitPaise,
    marginPercent: safeDividePercent(profitPaise, rev),
  };
}

export function comparePeriods(current: number | null, previous: number | null): PeriodComparison {
  if (current === null || previous === null) {
    return { current, previous, delta: null, deltaPercent: null };
  }
  const delta = current - previous;
  const deltaPercent = previous !== 0 ? Math.round((delta / Math.abs(previous)) * 10000) / 100 : null;
  return { current, previous, delta, deltaPercent };
}
