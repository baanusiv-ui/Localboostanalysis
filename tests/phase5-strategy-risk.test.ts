import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assessBusinessRisks,
  simulateScenarioImpact,
  buildEvidenceSwot,
} from '../src/lib/strategyAndRisk.ts';

test('assessBusinessRisks flags only verified risks and never invents on nulls', () => {
  assert.deepEqual(
    assessBusinessRisks({
      deltaSalesPct: null,
      operatingMarginPct: null,
      wastageCostPaise: null,
      netRevenuePaise: null,
      costVariancePct: null,
      actualUnits: null,
      breakEvenUnits: null,
    }),
    []
  );

  const risks = assessBusinessRisks({
    deltaSalesPct: -28,
    operatingMarginPct: -5,
    wastageCostPaise: 12000,
    netRevenuePaise: 100000,
    costVariancePct: 22,
    actualUnits: 40,
    breakEvenUnits: 60,
  });
  assert.equal(risks.length, 5);
  assert.ok(risks.every((r) => r.severity === 'high'));
});

test('simulateScenarioImpact projects volume/price/cost deltas without mutating inputs', () => {
  const res = simulateScenarioImpact({
    baselineRevenuePaise: 100000,
    baselineCogsPaise: 30000,
    baselineOpexPaise: 40000,
    volumeDeltaPct: 10, // rev 110k, cogs 33k
    priceDeltaPct: 0,
    cogsDeltaPct: 0,
    opexDeltaPct: 0,
  });
  assert.ok(res);
  assert.equal(res.baselineOperatingPaise, 30000);
  assert.equal(res.projectedRevenuePaise, 110000);
  assert.equal(res.projectedCogsPaise, 33000);
  assert.equal(res.projectedOperatingPaise, 37000);
  assert.equal(res.operatingDeltaPaise, 7000);
});

test('buildEvidenceSwot separates observed facts from hypotheses to verify', () => {
  const swot = buildEvidenceSwot({
    deltaSalesPct: 12,
    operatingMarginPct: 24,
    risks: [],
    hasPeakHourData: true,
  });
  assert.equal(swot.strengths.length, 2);
  assert.ok(swot.strengths.every((s) => s.basis === 'observed_fact'));
  assert.equal(swot.opportunities.length, 1);
  assert.equal(swot.opportunities[0].basis, 'hypothesis_to_verify');
});
