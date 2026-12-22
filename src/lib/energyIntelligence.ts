export interface EnergyConsumptionInput {
  measuredKwh: number | null;
  estimatedEquipmentKwh: number | null;
  tariffPaisePerKwh: number;
  operatingHours: number;
  transactionCount: number;
  baselineDailyKwh: number | null;
  alertThresholdPct?: number;
}

export interface EnergyConsumptionSummary {
  sourceKind: 'measured' | 'estimated' | 'unavailable';
  kwhUsed: number | null;
  totalCostPaise: number | null;
  costPerOperatingHourPaise: number | null;
  costPerTransactionPaise: number | null;
  abnormalConsumptionAlert: boolean;
}

export function evaluateEnergyConsumption(input: EnergyConsumptionInput): EnergyConsumptionSummary {
  const hasMeasured = typeof input.measuredKwh === 'number' && Number.isFinite(input.measuredKwh) && input.measuredKwh >= 0;
  const hasEstimated = typeof input.estimatedEquipmentKwh === 'number' && Number.isFinite(input.estimatedEquipmentKwh) && input.estimatedEquipmentKwh >= 0;
  const sourceKind = hasMeasured ? 'measured' : hasEstimated ? 'estimated' : 'unavailable';
  const kwhUsed = hasMeasured ? input.measuredKwh! : hasEstimated ? input.estimatedEquipmentKwh! : null;

  if (kwhUsed === null || !Number.isFinite(input.tariffPaisePerKwh) || input.tariffPaisePerKwh < 0) {
    return {
      sourceKind: 'unavailable',
      kwhUsed: null,
      totalCostPaise: null,
      costPerOperatingHourPaise: null,
      costPerTransactionPaise: null,
      abnormalConsumptionAlert: false,
    };
  }

  const totalCostPaise = Math.round(kwhUsed * input.tariffPaisePerKwh);
  const costPerOperatingHourPaise = input.operatingHours > 0 ? Math.round(totalCostPaise / input.operatingHours) : null;
  const costPerTransactionPaise = input.transactionCount > 0 ? Math.round(totalCostPaise / input.transactionCount) : null;
  const thresholdPct =
    typeof input.alertThresholdPct === 'number' && Number.isFinite(input.alertThresholdPct) && input.alertThresholdPct > 0
      ? input.alertThresholdPct
      : 25;
  const abnormalConsumptionAlert =
    typeof input.baselineDailyKwh === 'number' &&
    Number.isFinite(input.baselineDailyKwh) &&
    input.baselineDailyKwh > 0 &&
    kwhUsed > input.baselineDailyKwh * (1 + thresholdPct / 100);

  return {
    sourceKind,
    kwhUsed,
    totalCostPaise,
    costPerOperatingHourPaise,
    costPerTransactionPaise,
    abnormalConsumptionAlert,
  };
}
