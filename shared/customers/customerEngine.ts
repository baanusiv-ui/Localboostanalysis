export type RfmSegment =
  | 'champions'
  | 'loyal'
  | 'potential_loyalist'
  | 'at_risk'
  | 'hibernating';

export interface CustomerRecord {
  customerId: string;
  totalSpentPaise: number;
  purchaseCount: number;
  daysSinceLastPurchase: number;
  whatsappOptIn: boolean;
}

export function classifyRfmSegment(
  daysSinceLastPurchase: number,
  purchaseCount: number,
  totalSpentPaise: number,
): RfmSegment {
  if (daysSinceLastPurchase <= 14 && purchaseCount >= 5 && totalSpentPaise >= 100000) {
    return 'champions';
  }
  if (daysSinceLastPurchase <= 30 && purchaseCount >= 3) {
    return 'loyal';
  }
  if (daysSinceLastPurchase <= 30 && purchaseCount >= 1) {
    return 'potential_loyalist';
  }
  if (daysSinceLastPurchase <= 60) {
    return 'at_risk';
  }
  return 'hibernating';
}

export function calculateCustomerMetrics(records: readonly CustomerRecord[]): {
  totalCustomers: number;
  returningCustomers: number;
  repeatPurchaseRatePercent: number | null;
  averageSpendPaise: number | null;
  averageClvPaise: number | null;
  averageFrequency: number | null;
} {
  const totalCustomers = records.length;
  if (totalCustomers === 0) {
    return {
      totalCustomers: 0,
      returningCustomers: 0,
      repeatPurchaseRatePercent: null,
      averageSpendPaise: null,
      averageClvPaise: null,
      averageFrequency: null,
    };
  }

  let returningCustomers = 0;
  let totalSpentPaise = 0;
  let totalPurchases = 0;

  for (const r of records) {
    if (!Number.isSafeInteger(r.totalSpentPaise) || r.totalSpentPaise < 0) {
      throw new Error('totalSpentPaise must be a non-negative safe integer.');
    }
    if (r.purchaseCount > 1) returningCustomers++;
    totalSpentPaise += r.totalSpentPaise;
    totalPurchases += r.purchaseCount;
  }

  return {
    totalCustomers,
    returningCustomers,
    repeatPurchaseRatePercent: Math.round((returningCustomers / totalCustomers) * 10000) / 100,
    averageSpendPaise: totalPurchases > 0 ? Math.round(totalSpentPaise / totalPurchases) : null,
    averageClvPaise: Math.round(totalSpentPaise / totalCustomers),
    averageFrequency: Math.round((totalPurchases / totalCustomers) * 100) / 100,
  };
}

export function filterWinBackEligible(
  records: readonly CustomerRecord[],
  inactiveThresholdDays = 30,
  humanApproved = false,
): CustomerRecord[] {
  if (!humanApproved) {
    return [];
  }
  return records.filter(
    (r) => r.whatsappOptIn && r.daysSinceLastPurchase >= inactiveThresholdDays,
  );
}
