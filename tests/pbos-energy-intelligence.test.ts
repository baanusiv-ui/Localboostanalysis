import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateEnergyConsumption } from '../src/lib/energyIntelligence.ts';

test('evaluateEnergyConsumption distinguishes measured vs estimated and computes cost per hour and tx', () => {
  const measured = evaluateEnergyConsumption({
    measuredKwh: 40,
    estimatedEquipmentKwh: 32,
    tariffPaisePerKwh: 800,
    operatingHours: 10,
    transactionCount: 160,
    baselineDailyKwh: 30,
  });
  assert.equal(measured.sourceKind, 'measured');
  assert.equal(measured.totalCostPaise, 32000);
  assert.equal(measured.costPerOperatingHourPaise, 3200);
  assert.equal(measured.costPerTransactionPaise, 200);
  assert.equal(measured.abnormalConsumptionAlert, true);

  const estimated = evaluateEnergyConsumption({
    measuredKwh: null,
    estimatedEquipmentKwh: 25,
    tariffPaisePerKwh: 800,
    operatingHours: 10,
    transactionCount: 0,
    baselineDailyKwh: 30,
  });
  assert.equal(estimated.sourceKind, 'estimated');
  assert.equal(estimated.costPerTransactionPaise, null);
  assert.equal(estimated.abnormalConsumptionAlert, false);
});
