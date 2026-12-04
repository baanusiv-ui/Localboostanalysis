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
  grossSalesPaise: number | null;
  discountsPaise: number | null;
  refundsPaise: number | null;
  netSalesPaise: number | null;
  cogsPaise: number | null;
  grossProfitPaise: number | null;
  grossMarginPercent: number | null;
  operatingExpensesPaise: number | null;
  netOperatingProfitPaise: number | null;
  averageBillValuePaise: number | null;
  transactionCount: number | null;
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
    hasCogsData: boolean;
  };
}

function assertSafePaise(value: number, fieldName: string): number {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${fieldName} must be a safe integer in paise.`);
  }
  return value;
}

function safeDividePercent(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return null;
  }
  return Math.round((numerator / denominator) * 10000) / 100;
}

export function calculateCanonicalKpis(input: KpiInput): CanonicalKpiResult {
  const grossSalesPaise =
    input.grossSalesPaise !== null ? assertSafePaise(input.grossSalesPaise, 'grossSalesPaise') : null;
  const discountsPaise =
    input.discountsPaise !== null ? assertSafePaise(input.discountsPaise, 'discountsPaise') : 0;
  const refundsPaise =
    input.refundsPaise !== null ? assertSafePaise(input.refundsPaise, 'refundsPaise') : 0;

  // Preserve legitimate negative net sales (e.g., refunds > gross sales) and null when sales missing
  const netSalesPaise =
    grossSalesPaise !== null
      ? assertSafePaise(grossSalesPaise - discountsPaise - refundsPaise, 'netSalesPaise')
      : null;

  const cogsPaise =
    input.cogsPaise !== null ? assertSafePaise(input.cogsPaise, 'cogsPaise') : null;

  // Prevent false profit calculations from missing COGS or missing net sales
  const grossProfitPaise =
    netSalesPaise !== null && cogsPaise !== null
      ? assertSafePaise(netSalesPaise - cogsPaise, 'grossProfitPaise')
      : null;

  const grossMarginPercent =
    grossProfitPaise !== null && netSalesPaise !== null && netSalesPaise > 0
      ? safeDividePercent(grossProfitPaise, netSalesPaise)
      : null;

  const operatingExpensesPaise =
    input.operatingExpensesPaise !== null
      ? assertSafePaise(input.operatingExpensesPaise, 'operatingExpensesPaise')
      : null;

  // Prevent false net operating profit from incomplete expenses or missing gross profit
  const netOperatingProfitPaise =
    grossProfitPaise !== null && input.expensesComplete && operatingExpensesPaise !== null
      ? grossProfitPaise - operatingExpensesPaise
      : null;

  const transactionCount = input.transactionCount;
  const averageBillValuePaise =
    netSalesPaise !== null && transactionCount !== null && transactionCount > 0
      ? Math.round(netSalesPaise / transactionCount)
      : null;

  let breakEvenRevenuePaise: number | null = null;
  const fixedCosts =
    input.fixedCostsPaise !== null ? assertSafePaise(input.fixedCostsPaise, 'fixedCostsPaise') : null;
  const variableCosts =
    input.variableCostsPaise !== null
      ? assertSafePaise(input.variableCostsPaise, 'variableCostsPaise')
      : null;

  if (netSalesPaise !== null && netSalesPaise > 0 && fixedCosts !== null && fixedCosts > 0 && variableCosts !== null) {
    const contributionMarginRatio = (netSalesPaise - variableCosts) / netSalesPaise;
    if (contributionMarginRatio > 0) {
      breakEvenRevenuePaise = Math.round(fixedCosts / contributionMarginRatio);
    }
  }

  const avgInv =
    input.averageInventoryValuePaise !== null
      ? assertSafePaise(input.averageInventoryValuePaise, 'averageInventoryValuePaise')
      : null;
  const inventoryTurnover =
    cogsPaise !== null && avgInv !== null && avgInv > 0
      ? Math.round((cogsPaise / avgInv) * 100) / 100
      : null;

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
    discountsPaise: input.discountsPaise !== null ? discountsPaise : null,
    refundsPaise: input.refundsPaise !== null ? refundsPaise : null,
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
      hasSalesData: grossSalesPaise !== null && (transactionCount ?? 0) > 0,
      hasCogsData: cogsPaise !== null,
    },
  };
}

export function calculateProductProfitabilityPaise(
  revenuePaise: number,
  cogsPaise: number,
): { profitPaise: number; marginPercent: number | null } {
  const rev = assertSafePaise(revenuePaise, 'revenuePaise');
  const cogs = assertSafePaise(cogsPaise, 'cogsPaise');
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
