export type StandardUnit = 'g' | 'kg' | 'ml' | 'L' | 'pcs';

export function convertUnit(quantity: number, from: StandardUnit, to: StandardUnit): number {
  if (!Number.isFinite(quantity) || quantity < 0) {
    throw new Error('Quantity must be a finite non-negative number.');
  }
  if (from === to) return quantity;

  if (from === 'kg' && to === 'g') return quantity * 1000;
  if (from === 'g' && to === 'kg') return quantity / 1000;
  if (from === 'L' && to === 'ml') return quantity * 1000;
  if (from === 'ml' && to === 'L') return quantity / 1000;

  throw new Error(`Incompatible unit conversion: ${from} -> ${to}`);
}

export function calculateConsumptionVariance(
  theoreticalUnits: number,
  actualUnits: number,
  unitCostPaise: number,
): { varianceUnits: number; variancePaise: number; variancePercent: number | null } {
  if (!Number.isSafeInteger(unitCostPaise) || unitCostPaise < 0) {
    throw new Error('unitCostPaise must be a non-negative safe integer.');
  }
  const varianceUnits = Math.round((actualUnits - theoreticalUnits) * 1000) / 1000;
  const variancePaise = Math.round(varianceUnits * unitCostPaise);
  const variancePercent =
    theoreticalUnits > 0 ? Math.round((varianceUnits / theoreticalUnits) * 10000) / 100 : null;
  return { varianceUnits, variancePaise, variancePercent };
}

export function calculateSopCompliancePercent(completed: number, total: number): number | null {
  if (total <= 0) return null;
  return Math.round((completed / total) * 10000) / 100;
}

export function calculateStaffMetrics(
  netSalesPaise: number | null,
  labourCostPaise: number | null,
  totalLabourHours: number | null,
): { salesPerLabourHourPaise: number | null; labourCostPercent: number | null } {
  const salesPerLabourHourPaise =
    netSalesPaise !== null && totalLabourHours !== null && totalLabourHours > 0
      ? Math.round(netSalesPaise / totalLabourHours)
      : null;

  const labourCostPercent =
    netSalesPaise !== null && netSalesPaise > 0 && labourCostPaise !== null
      ? Math.round((labourCostPaise / netSalesPaise) * 10000) / 100
      : null;

  return { salesPerLabourHourPaise, labourCostPercent };
}
