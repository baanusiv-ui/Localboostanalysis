/** Phase 5 Strategy, Risk, Evidence-Linked SWOT & Read-Only Scenario Engine.
 * Never fabricates missing facts, never modifies POS, and strictly separates
 * observed facts from hypotheses requiring owner investigation.
 */
export type RiskSignal = {
  id: 'sales_decline' | 'margin_erosion' | 'excessive_wastage' | 'cost_variance' | 'breakeven_shortfall';
  severity: 'high' | 'medium';
  title: string;
  evidence: string;
  confidence: 'high' | 'medium';
};

export function assessBusinessRisks(input: {
  deltaSalesPct: number | null;
  operatingMarginPct: number | null;
  wastageCostPaise: number | null;
  netRevenuePaise: number | null;
  costVariancePct: number | null;
  actualUnits: number | null;
  breakEvenUnits: number | null;
}): RiskSignal[] {
  const risks: RiskSignal[] = [];

  if (input.deltaSalesPct !== null && Number.isFinite(input.deltaSalesPct) && input.deltaSalesPct <= -15) {
    risks.push({
      id: 'sales_decline',
      severity: input.deltaSalesPct <= -25 ? 'high' : 'medium',
      title: 'Sales decline vs. prior period',
      evidence: `Net sales changed ${input.deltaSalesPct}% vs. comparable prior period.`,
      confidence: 'high',
    });
  }
  if (input.operatingMarginPct !== null && Number.isFinite(input.operatingMarginPct) && input.operatingMarginPct < 10) {
    risks.push({
      id: 'margin_erosion',
      severity: input.operatingMarginPct < 0 ? 'high' : 'medium',
      title: 'Low or negative operating margin (before depreciation)',
      evidence: `Operating margin is ${input.operatingMarginPct.toFixed(1)}% (below 10% threshold).`,
      confidence: 'high',
    });
  }
  if (
    input.wastageCostPaise !== null &&
    input.netRevenuePaise !== null &&
    input.netRevenuePaise > 0 &&
    (input.wastageCostPaise / input.netRevenuePaise) * 100 >= 5
  ) {
    const pct = (input.wastageCostPaise / input.netRevenuePaise) * 100;
    risks.push({
      id: 'excessive_wastage',
      severity: pct >= 10 ? 'high' : 'medium',
      title: 'Elevated return wastage (account 5100)',
      evidence: `Return wastage equals ${pct.toFixed(1)}% of net revenue (threshold 5%).`,
      confidence: 'high',
    });
  }
  if (input.costVariancePct !== null && Number.isFinite(input.costVariancePct) && input.costVariancePct >= 10) {
    risks.push({
      id: 'cost_variance',
      severity: input.costVariancePct >= 20 ? 'high' : 'medium',
      title: 'FIFO cost exceeded approved recipe cost',
      evidence: `Historical FIFO cost is +${input.costVariancePct.toFixed(1)}% above recipe estimate.`,
      confidence: 'medium',
    });
  }
  if (
    input.actualUnits !== null &&
    input.breakEvenUnits !== null &&
    input.breakEvenUnits > 0 &&
    input.actualUnits < input.breakEvenUnits
  ) {
    risks.push({
      id: 'breakeven_shortfall',
      severity: 'high',
      title: 'Below break-even volume',
      evidence: `Recorded ${input.actualUnits} units vs. ${input.breakEvenUnits} break-even units.`,
      confidence: 'medium',
    });
  }

  return risks;
}

/** Read-only what-if scenario simulation. Does NOT alter POS prices or records. */
export function simulateScenarioImpact(input: {
  baselineRevenuePaise: number;
  baselineCogsPaise: number;
  baselineOpexPaise: number;
  volumeDeltaPct: number;
  priceDeltaPct: number;
  cogsDeltaPct: number;
  opexDeltaPct: number;
}) {
  const {
    baselineRevenuePaise: rev0,
    baselineCogsPaise: cogs0,
    baselineOpexPaise: opex0,
  } = input;
  const volFactor = 1 + input.volumeDeltaPct / 100;
  const priceFactor = 1 + input.priceDeltaPct / 100;
  const cogsFactor = 1 + input.cogsDeltaPct / 100;
  const opexFactor = 1 + input.opexDeltaPct / 100;
  if ([rev0, cogs0, opex0].some((v) => !Number.isSafeInteger(v) || v < 0)) return null;
  if ([volFactor, priceFactor, cogsFactor, opexFactor].some((f) => !Number.isFinite(f) || f < 0)) return null;

  const projectedRevenuePaise = Math.round(rev0 * volFactor * priceFactor);
  const projectedCogsPaise = Math.round(cogs0 * volFactor * cogsFactor);
  const projectedOpexPaise = Math.round(opex0 * opexFactor);
  const baselineOperatingPaise = rev0 - cogs0 - opex0;
  const projectedOperatingPaise = projectedRevenuePaise - projectedCogsPaise - projectedOpexPaise;

  return {
    baselineOperatingPaise,
    projectedRevenuePaise,
    projectedCogsPaise,
    projectedOpexPaise,
    projectedOperatingPaise,
    operatingDeltaPaise: projectedOperatingPaise - baselineOperatingPaise,
  };
}

export type SwotItem = { text: string; basis: 'observed_fact' | 'hypothesis_to_verify' };

export function buildEvidenceSwot(input: {
  deltaSalesPct: number | null;
  operatingMarginPct: number | null;
  risks: readonly RiskSignal[];
  hasPeakHourData: boolean;
}) {
  const strengths: SwotItem[] = [];
  const weaknesses: SwotItem[] = [];
  const opportunities: SwotItem[] = [];
  const threats: SwotItem[] = [];

  if (input.deltaSalesPct !== null && input.deltaSalesPct > 0) {
    strengths.push({ text: `Net sales grew +${input.deltaSalesPct}% vs. prior period.`, basis: 'observed_fact' });
  }
  if (input.operatingMarginPct !== null && input.operatingMarginPct >= 20) {
    strengths.push({ text: `Healthy operating margin (${input.operatingMarginPct.toFixed(1)}% before depreciation).`, basis: 'observed_fact' });
  }
  for (const r of input.risks) {
    if (r.id === 'margin_erosion' || r.id === 'excessive_wastage' || r.id === 'breakeven_shortfall') {
      weaknesses.push({ text: `${r.title}: ${r.evidence}`, basis: 'observed_fact' });
    } else {
      threats.push({ text: `${r.title}: ${r.evidence}`, basis: 'observed_fact' });
    }
  }
  if (input.hasPeakHourData) {
    opportunities.push({
      text: 'Test targeted off-peak combos around verified low-traffic hours.',
      basis: 'hypothesis_to_verify',
    });
  }
  return { strengths, weaknesses, opportunities, threats };
}
