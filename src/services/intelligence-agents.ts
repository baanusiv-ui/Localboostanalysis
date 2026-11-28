import { nextNumericId, setDoc } from '../db/firestore-rest.ts';
import { analyseBusinessData } from './ai-provider.ts';
import type {
  ConfidenceLevel,
  DataVerificationStatus,
  UnifiedIntelligenceSuite,
} from './intelligence-engine.ts';

export interface AgentOutputRecord {
  agentId: string;
  agentName: string;
  responsibility: string;
  dataSourcesRequired: string[];
  calculationsSummary: string;
  outputSchema: string[];
  status: DataVerificationStatus;
  confidence: ConfidenceLevel;
  headlineMetric: string;
  findings: Array<{
    type: 'problem' | 'opportunity';
    title: string;
    reason: string;
    urgency: 'high' | 'medium' | 'low';
    impact: string;
    effort: 'low' | 'medium' | 'high';
    confidence: ConfidenceLevel;
    recommendedAction: string;
    requiresOwnerApproval: boolean;
  }>;
}

export interface UnifiedAiReportDocument {
  id: number;
  restaurantId: number;
  ownerUid?: string;
  language: 'en' | 'ta' | 'bilingual';
  providerName: string;
  modelName: string;
  generatedAt: string;
  reportingPeriod: string;
  dataHealthStatus: DataVerificationStatus;
  dataHealthScore: number;
  confidence: ConfidenceLevel;
  hallucinationGuardPassed: boolean;
  hallucinationGuardNotes: string[];
  agentOutputs: AgentOutputRecord[];
  problems: Array<{
    rank: number;
    agentName: string;
    title: string;
    reason: string;
    urgency: 'high' | 'medium' | 'low';
    confidence: ConfidenceLevel;
    effort: 'low' | 'medium' | 'high';
    recommendedAction: string;
  }>;
  opportunities: Array<{
    rank: number;
    agentName: string;
    title: string;
    reason: string;
    urgency: 'high' | 'medium' | 'low';
    confidence: ConfidenceLevel;
    effort: 'low' | 'medium' | 'high';
    recommendedAction: string;
  }>;
  structuredReport: {
    businessStatus: string;
    keyFindings: string[];
    financialRisks: string[];
    growthOpportunities: string[];
    menuRecommendations: string[];
    operationalRecommendations: string[];
    actionPlan: {
      today: string[];
      thisWeek: string[];
      thisMonth: string[];
    };
    expectedImpact: {
      supportedByVerifiedData: boolean;
      summary: string;
    };
  };
  markdownReport: string;
}

export const SPECIALIZED_AGENT_DEFINITIONS = [
  {
    id: 'financial_analyst',
    name: '1. Financial Analyst Agent',
    responsibility:
      'Separates gross sales, discounts, refunds, net revenue, and tax; computes COGS, OpEx, Net Operating Profit (never from incomplete data), break-even, and cash/UPI reconciliation.',
    dataSourcesRequired: ['POS Daily Sales', 'Payment/Cash-UPI Closing', 'FIFO COGS', 'Operating Expenses'],
    outputSchema: ['netSales', 'grossContribution', 'netOperatingProfit', 'breakEvenRevenue', 'cashUpiVariance'],
  },
  {
    id: 'food_cost_analyst',
    name: '2. Food Cost Analyst Agent',
    responsibility:
      'Enforces chronological FIFO purchase lot costing, recipe & sub-recipe yield/prep loss BOM costing, actual vs theoretical food cost, and separate wastage valuation.',
    dataSourcesRequired: ['FIFO Purchase Lots', 'Recipes & BOM', 'Production Batches', 'Wastage Logs'],
    outputSchema: ['actualCogs', 'theoreticalCogs', 'foodCostPct', 'wastageValuation', 'costFluctuationAlerts'],
  },
  {
    id: 'menu_engineering',
    name: '3. Menu Engineering Agent',
    responsibility:
      'Classifies dishes into Stars, Plowhorses, Puzzles, and Dogs via verified unit margin and POS sales mix; identifies combo opportunities and cannibalisation.',
    dataSourcesRequired: ['Menu Catalog', 'POS Menu-Item Sales', 'Recipe FIFO Costings'],
    outputSchema: ['stars', 'plowhorses', 'puzzles', 'dogs', 'comboOpportunities', 'cannibalisationAlerts'],
  },
  {
    id: 'inventory_analyst',
    name: '4. Inventory Analyst Agent',
    responsibility:
      'Monitors store vs kitchen stock, separates internal transfers from purchases, flags stock-out, slow-moving, overstock, expiry, and wastage patterns.',
    dataSourcesRequired: ['Store/Kitchen Balances', 'Stock Transfers', 'Consumption', 'Expiry Dates'],
    outputSchema: ['stockOutRisks', 'slowMovingItems', 'overstockAlerts', 'expiryRisks', 'wastagePatterns'],
  },
  {
    id: 'purchase_analyst',
    name: '5. Purchase Analyst Agent',
    responsibility:
      'Evaluates vendor purchase frequency, unit cost inflation across FIFO lots, and prevents purchases from being double-counted as immediate COGS or OpEx.',
    dataSourcesRequired: ['FIFO Purchase Lots', 'Supplier Cost History'],
    outputSchema: ['fifoPurchasesTotal', 'purchaseFrequency', 'supplierPriceVariance'],
  },
  {
    id: 'expense_analyst',
    name: '6. Expense Analyst Agent',
    responsibility:
      'Tracks daily, recurring, and monthly expenses across labour, rent, electricity, LPG/gas, and maintenance; detects >=2x category spikes without double counting.',
    dataSourcesRequired: ['Operating Expenses', 'Labour Cost Aggregates', 'LPG Consumption'],
    outputSchema: ['operatingExpensesTotal', 'categoryBreakdown', 'unusualSpikes'],
  },
  {
    id: 'sales_forecast',
    name: '7. Sales Forecast Agent',
    responsibility:
      'Evaluates period-over-period revenue trajectory, AOV stability, peak hours, branch comparison, and goal attainment run-rate without fabricating multi-month revenue.',
    dataSourcesRequired: ['POS Sales Summaries', 'Order Velocity', 'Branch Summaries', 'Growth Goals'],
    outputSchema: ['salesGrowthPct', 'peakHour', 'branchComparison', 'targetVsActual'],
  },
  {
    id: 'marketing_growth',
    name: '8. Marketing Growth Agent',
    responsibility:
      'Audits Google Business Profile completeness, local Tamil & English keyword gaps, competitor benchmarks, and marketing activity execution.',
    dataSourcesRequired: ['Google Business Profile', 'Local SEO Keywords', 'Competitors', 'Launch Activities'],
    outputSchema: ['gbpScore', 'keywordOpportunities', 'competitorPositioning', 'marketingRoiStatus'],
  },
  {
    id: 'customer_retention',
    name: '9. Customer Retention Agent',
    responsibility:
      'Tracks unique vs repeat guest share, review rating trajectory, sentiment drivers, and unresolved service complaints requiring owner-approved responses.',
    dataSourcesRequired: ['POS Customer Cohorts', 'Customer Reviews', 'Complaint Flags'],
    outputSchema: ['repeatCustomerPct', 'avgRating', 'negativeReviewCount', 'topReviewTopics'],
  },
  {
    id: 'restaurant_growth_consultant',
    name: '10. Restaurant Growth Consultant Agent',
    responsibility:
      'Central coordinator that synthesizes all 9 specialist agents, verifies data confidence, blocks hallucinations, and compiles prioritized Daily / Weekly / Monthly Action Plans.',
    dataSourcesRequired: ['Outputs of Agents 1–9', 'DataHealthValidator'],
    outputSchema: ['businessStatus', 'problems5', 'opportunities5', 'actionPlan', 'expectedImpact'],
  },
] as const;

/**
 * Deterministic Anti-Hallucination & Confidence Calibration Validator.
 * Prevents LLM outputs from claiming exact profit/COGS when underlying telemetry is UNKNOWN/INCOMPLETE.
 */
export function validateAiReportAgainstSuite(params: {
  suite: UnifiedIntelligenceSuite;
  aiTextPayload: string;
}): { passed: boolean; notes: string[] } {
  const notes: string[] = [];
  const lower = params.aiTextPayload.toLowerCase();

  if (
    params.suite.financialSummary.netOperatingProfit === null &&
    /net operating profit[^\n]{0,40}₹\s*\d/i.test(params.aiTextPayload)
  ) {
    notes.push(
      'Blocked unverified Net Operating Profit currency claim because COGS or Operating Expenses are incomplete.'
    );
  }
  if (
    params.suite.financialSummary.foodCostPct === null &&
    /food cost[^\n]{0,30}\d+(\.\d+)?%/i.test(lower)
  ) {
    notes.push(
      'Blocked unverified Food Cost % claim because FIFO lot consumption and Recipe BOM are missing.'
    );
  }
  if (
    params.suite.financialSummary.netSales === null &&
    /net sales[^\n]{0,30}₹\s*\d{3,}/i.test(params.aiTextPayload)
  ) {
    notes.push('Blocked unverified Net Sales figure because POS sales summaries are missing.');
  }

  return {
    passed: notes.length === 0,
    notes,
  };
}

function buildDeterministicAgentOutputs(suite: UnifiedIntelligenceSuite): AgentOutputRecord[] {
  const f = suite.financialSummary;
  const fc = suite.foodCostDetail;
  const inv = suite.inventoryDetail;
  const exp = suite.expenseDetail;
  const biz = suite.businessDetail;
  const gr = suite.growthDetail;
  const dh = suite.dataHealth;

  const outputs: AgentOutputRecord[] = [];

  // 1. Financial Analyst
  const finFindings: AgentOutputRecord['findings'] = [];
  if (f.netOperatingProfitStatus !== 'VERIFIED') {
    finFindings.push({
      type: 'problem',
      title: `Net Operating Profit is ${f.netOperatingProfitStatus}`,
      reason: `Verified Profit requires complete Net Sales, FIFO COGS, and Operating Expenses. Currently COGS=${f.actualCogsStatus}, OpEx=${f.operatingExpensesStatus}.`,
      urgency: 'high',
      impact: 'Prevents accurate margin decisions until ledgers are synced.',
      effort: 'low',
      confidence: 'high',
      recommendedAction: 'Import missing FIFO purchase lots, consumption movements, and expense ledgers in POS Integrations.',
      requiresOwnerApproval: false,
    });
  }
  if (
    (f.cashVariance !== null && Math.abs(f.cashVariance) > 50) ||
    (f.upiVariance !== null && Math.abs(f.upiVariance) > 50)
  ) {
    finFindings.push({
      type: 'problem',
      title: 'Cash / UPI Closing Reconciliation Variance Detected',
      reason: `Cash variance is ₹${f.cashVariance ?? 0} and UPI variance is ₹${f.upiVariance ?? 0}.`,
      urgency: 'high',
      impact: 'Direct daily cash/settlement leakage risk.',
      effort: 'low',
      confidence: 'high',
      recommendedAction: 'Audit shift closing drawer counts and UPI settlement batch UTRs.',
      requiresOwnerApproval: false,
    });
  }
  if (f.netSales !== null && f.discounts !== null && f.grossSales && f.discounts / f.grossSales > 0.1) {
    finFindings.push({
      type: 'problem',
      title: `Elevated Discount Leakage (${Math.round((f.discounts / f.grossSales) * 100)}% of Gross Sales)`,
      reason: `₹${Math.round(f.discounts).toLocaleString('en-IN')} discounted out of ₹${Math.round(f.grossSales).toLocaleString('en-IN')} gross sales.`,
      urgency: 'high',
      impact: 'Erodes gross contribution margin directly.',
      effort: 'low',
      confidence: 'high',
      recommendedAction: 'Cap complimentary/bill discounts and require manager reason codes.',
      requiresOwnerApproval: false,
    });
  }
  outputs.push({
    agentId: 'financial_analyst',
    agentName: 'Financial Analyst Agent',
    responsibility: SPECIALIZED_AGENT_DEFINITIONS[0].responsibility,
    dataSourcesRequired: [...SPECIALIZED_AGENT_DEFINITIONS[0].dataSourcesRequired],
    calculationsSummary: `Net Sales: ${f.netSales !== null ? `₹${Math.round(f.netSales)}` : 'UNKNOWN'} | Profit Status: ${f.netOperatingProfitStatus} | Cash Var: ${f.cashVariance ?? 'UNKNOWN'}`,
    outputSchema: [...SPECIALIZED_AGENT_DEFINITIONS[0].outputSchema],
    status: f.netOperatingProfitStatus,
    confidence: f.netOperatingProfitStatus === 'VERIFIED' ? 'high' : f.netSales !== null ? 'medium' : 'low',
    headlineMetric:
      f.netOperatingProfit !== null
        ? `₹${Math.round(f.netOperatingProfit).toLocaleString('en-IN')} Net Operating Profit`
        : `${f.netOperatingProfitStatus} (Profit withheld for integrity)`,
    findings: finFindings,
  });

  // 2. Food Cost Analyst
  const fcFindings: AgentOutputRecord['findings'] = [];
  if (f.foodCostPct !== null && f.foodCostPct > 35) {
    fcFindings.push({
      type: 'problem',
      title: `Food Cost % Above 35% Benchmark (${f.foodCostPct}%)`,
      reason: `FIFO COGS is ₹${Math.round(f.actualCogs ?? f.theoreticalCogs ?? 0)} against Net Sales ₹${Math.round(f.netSales || 0)}.`,
      urgency: 'high',
      impact: 'High kitchen cost pressure reducing contribution per plate.',
      effort: 'medium',
      confidence: f.foodCostStatus === 'VERIFIED' ? 'high' : 'medium',
      recommendedAction: 'Tighten portioning spoons/ladles on top-selling items and inspect high-cost recipe BOMs.',
      requiresOwnerApproval: false,
    });
  }
  if (fc.wastageValuation !== null && fc.wastageValuation > 0) {
    fcFindings.push({
      type: 'problem',
      title: `Separately Tracked Kitchen Wastage of ₹${Math.round(fc.wastageValuation).toLocaleString('en-IN')}`,
      reason: `${fc.wastageQtyTotal} units recorded as wastage at chronological FIFO valuation.`,
      urgency: 'medium',
      impact: 'Unrecoverable food cost leakage.',
      effort: 'low',
      confidence: fc.wastageStatus === 'VERIFIED' ? 'high' : 'medium',
      recommendedAction: 'Introduce smaller prep batch cycles for perishable batters/decoctions.',
      requiresOwnerApproval: false,
    });
  }
  if (fc.recipeCostings.some((r) => r.costStatus === 'VERIFIED' && (r.foodCostPct || 0) < 28)) {
    const lowCostDish = fc.recipeCostings.find((r) => r.costStatus === 'VERIFIED' && (r.foodCostPct || 0) < 28)!;
    fcFindings.push({
      type: 'opportunity',
      title: `Scale High-Margin Recipe "${lowCostDish.itemName}" (${lowCostDish.foodCostPct}% Food Cost)`,
      reason: `FIFO recipe cost is only ₹${lowCostDish.fifoCostPerPortion} yielding ₹${lowCostDish.contributionMarginPerPortion} contribution per portion.`,
      urgency: 'medium',
      impact: 'Raises overall blended gross contribution % as mix shifts.',
      effort: 'low',
      confidence: 'high',
      recommendedAction: 'Feature in table tent specials and server upsell scripts.',
      requiresOwnerApproval: true,
    });
  }
  outputs.push({
    agentId: 'food_cost_analyst',
    agentName: 'Food Cost Analyst Agent',
    responsibility: SPECIALIZED_AGENT_DEFINITIONS[1].responsibility,
    dataSourcesRequired: [...SPECIALIZED_AGENT_DEFINITIONS[1].dataSourcesRequired],
    calculationsSummary: `FIFO Food Cost %: ${f.foodCostPct ?? 'UNKNOWN'} | Recipes Costed: ${fc.recipeCostings.length} | Wastage: ${fc.wastageValuation ?? 'UNKNOWN'}`,
    outputSchema: [...SPECIALIZED_AGENT_DEFINITIONS[1].outputSchema],
    status: f.foodCostStatus,
    confidence: f.foodCostStatus === 'VERIFIED' ? 'high' : f.foodCostPct !== null ? 'medium' : 'low',
    headlineMetric: f.foodCostPct !== null ? `${f.foodCostPct}% FIFO Food Cost` : 'UNKNOWN (Awaiting FIFO + BOM)',
    findings: fcFindings,
  });

  // 3. Menu Engineering
  const meFindings: AgentOutputRecord['findings'] = [];
  if (suite.menuEngineering.comboOpportunities.length > 0) {
    meFindings.push({
      type: 'opportunity',
      title: `Combo Pairing: ${suite.menuEngineering.comboOpportunities[0].pair}`,
      reason: suite.menuEngineering.comboOpportunities[0].reason,
      urgency: 'medium',
      impact: 'Lifts ticket size by bundling a high-traffic Star with a high-margin Puzzle.',
      effort: 'low',
      confidence: suite.menuEngineering.unknownItemsCount === 0 ? 'high' : 'medium',
      recommendedAction: 'Launch evening combo pricing trial (requires owner approval before menu print).',
      requiresOwnerApproval: true,
    });
  }
  if (suite.menuEngineering.counts.plowhorses > 0) {
    const ph = suite.menuEngineering.items.find((i) => i.matrixClassification === 'Plowhorse');
    if (ph) {
      meFindings.push({
        type: 'opportunity',
        title: `Reprice or Re-portion Plowhorse "${ph.itemName}"`,
        reason: `${ph.unitsSold} units sold but contribution margin ₹${ph.contributionMargin} trails menu average (₹${suite.menuEngineering.avgContributionMargin}).`,
        urgency: 'medium',
        impact: 'Improves gross profit immediately on highest-velocity dishes.',
        effort: 'low',
        confidence: ph.dataStatus === 'VERIFIED' ? 'high' : 'medium',
        recommendedAction: 'Test a ₹10–₹15 price adjustment or pair with low-cost beverage add-on.',
        requiresOwnerApproval: true,
      });
    }
  }
  if (suite.menuEngineering.unknownItemsCount > 0) {
    meFindings.push({
      type: 'problem',
      title: `${suite.menuEngineering.unknownItemsCount} Menu Item(s) Cannot Be Classified Yet`,
      reason: 'Missing POS item-level sales or Recipe BOM FIFO ingredient costs.',
      urgency: 'medium',
      impact: 'Menu matrix decisions on uncosted items would be guesswork.',
      effort: 'low',
      confidence: 'high',
      recommendedAction: 'Upload Recipes/BOM and POS SKU sales in POS Integrations.',
      requiresOwnerApproval: false,
    });
  }
  outputs.push({
    agentId: 'menu_engineering',
    agentName: 'Menu Engineering Agent',
    responsibility: SPECIALIZED_AGENT_DEFINITIONS[2].responsibility,
    dataSourcesRequired: [...SPECIALIZED_AGENT_DEFINITIONS[2].dataSourcesRequired],
    calculationsSummary: `Stars: ${suite.menuEngineering.counts.stars} | Puzzles: ${suite.menuEngineering.counts.puzzles} | Plowhorses: ${suite.menuEngineering.counts.plowhorses} | Unknown: ${suite.menuEngineering.counts.unknown}`,
    outputSchema: [...SPECIALIZED_AGENT_DEFINITIONS[2].outputSchema],
    status: suite.menuEngineering.unknownItemsCount === 0 ? 'VERIFIED' : 'INCOMPLETE',
    confidence: suite.menuEngineering.unknownItemsCount === 0 ? 'high' : 'medium',
    headlineMetric: `${suite.menuEngineering.counts.stars} Stars / ${suite.menuEngineering.counts.puzzles} Puzzles`,
    findings: meFindings,
  });

  // 4. Inventory Analyst
  const invFindings: AgentOutputRecord['findings'] = [];
  if (inv.stockOutRisks.length > 0) {
    invFindings.push({
      type: 'problem',
      title: `Stock-Out Risk on ${inv.stockOutRisks.length} Ingredient(s)`,
      reason: inv.stockOutRisks.slice(0, 2).map((s) => `${s.ingredientName}: ${s.reason}`).join('; '),
      urgency: 'high',
      impact: 'Risks item 86s during peak service hours.',
      effort: 'low',
      confidence: 'high',
      recommendedAction: 'Trigger immediate replenishment PO for flagged ingredients.',
      requiresOwnerApproval: false,
    });
  }
  if (inv.expiryRisks.length > 0) {
    invFindings.push({
      type: 'problem',
      title: `${inv.expiryRisks.length} Purchase Lot(s) Nearing Expiry (<=7 days)`,
      reason: inv.expiryRisks.slice(0, 2).map((e) => `${e.ingredientName} (${e.remainingQty} ${e.unit}, exp ${e.expiryDate})`).join('; '),
      urgency: 'high',
      impact: 'Avoidable spoilage & FIFO write-off.',
      effort: 'low',
      confidence: 'high',
      recommendedAction: 'Prioritize near-expiry FIFO batches in today’s kitchen prep & daily specials.',
      requiresOwnerApproval: false,
    });
  }
  outputs.push({
    agentId: 'inventory_analyst',
    agentName: 'Inventory Analyst Agent',
    responsibility: SPECIALIZED_AGENT_DEFINITIONS[3].responsibility,
    dataSourcesRequired: [...SPECIALIZED_AGENT_DEFINITIONS[3].dataSourcesRequired],
    calculationsSummary: `Store Units: ${inv.storeStockUnits} | Kitchen Units: ${inv.kitchenStockUnits} | Transfers (Excluded from Purchases): ${inv.transferUnitsNotCountedAsPurchases}`,
    outputSchema: [...SPECIALIZED_AGENT_DEFINITIONS[3].outputSchema],
    status: inv.purchaseLotCount > 0 ? 'VERIFIED' : 'UNKNOWN',
    confidence: inv.purchaseLotCount > 0 ? 'high' : 'low',
    headlineMetric: `${inv.stockOutRisks.length} Stock-Out · ${inv.expiryRisks.length} Expiry Alert(s)`,
    findings: invFindings,
  });

  // 5. Purchase Analyst
  const purFindings: AgentOutputRecord['findings'] = [];
  if (fc.costFluctuationAlerts.length > 0) {
    const topAlert = fc.costFluctuationAlerts[0];
    purFindings.push({
      type: 'problem',
      title: `Ingredient Cost Spike: ${topAlert.ingredientName} (${topAlert.changePct > 0 ? '+' : ''}${topAlert.changePct}%)`,
      reason: `Oldest FIFO batch ₹${topAlert.oldestUnitCost} vs latest batch ₹${topAlert.latestUnitCost}.`,
      urgency: 'medium',
      impact: 'Incoming batches will push Food Cost % upward once older FIFO lots deplete.',
      effort: 'medium',
      confidence: 'high',
      recommendedAction: 'Lock weekly vendor rate cards or qualify a second wholesale supplier.',
      requiresOwnerApproval: false,
    });
  }
  outputs.push({
    agentId: 'purchase_analyst',
    agentName: 'Purchase Analyst Agent',
    responsibility: SPECIALIZED_AGENT_DEFINITIONS[4].responsibility,
    dataSourcesRequired: [...SPECIALIZED_AGENT_DEFINITIONS[4].dataSourcesRequired],
    calculationsSummary: `FIFO Vendor Purchases Total: ${f.fifoPurchasesTotal !== null ? `₹${Math.round(f.fifoPurchasesTotal)}` : 'UNKNOWN'} | Cost Alerts: ${fc.costFluctuationAlerts.length}`,
    outputSchema: [...SPECIALIZED_AGENT_DEFINITIONS[4].outputSchema],
    status: f.fifoPurchasesTotal !== null ? 'VERIFIED' : 'UNKNOWN',
    confidence: f.fifoPurchasesTotal !== null ? 'high' : 'low',
    headlineMetric: f.fifoPurchasesTotal !== null ? `₹${Math.round(f.fifoPurchasesTotal).toLocaleString('en-IN')} FIFO Purchases` : 'UNKNOWN',
    findings: purFindings,
  });

  // 6. Expense Analyst
  const expFindings: AgentOutputRecord['findings'] = [];
  if (exp.unusualSpikes.length > 0) {
    const spike = exp.unusualSpikes[0];
    expFindings.push({
      type: 'problem',
      title: `Unusual ${spike.category.toUpperCase()} Expense Spike (${spike.ratio}x Baseline)`,
      reason: `₹${spike.amount.toLocaleString('en-IN')} on ${spike.expenseDate} vs trailing avg ₹${spike.baselineAvg.toLocaleString('en-IN')} (${spike.description}).`,
      urgency: 'high',
      impact: 'Sudden overhead surge compresses net operating profit.',
      effort: 'low',
      confidence: 'high',
      recommendedAction: 'Verify invoice/meter reading and classify one-off repairs separately.',
      requiresOwnerApproval: false,
    });
  }
  outputs.push({
    agentId: 'expense_analyst',
    agentName: 'Expense Analyst Agent',
    responsibility: SPECIALIZED_AGENT_DEFINITIONS[5].responsibility,
    dataSourcesRequired: [...SPECIALIZED_AGENT_DEFINITIONS[5].dataSourcesRequired],
    calculationsSummary: `OpEx: ${f.operatingExpensesTotal !== null ? `₹${Math.round(f.operatingExpensesTotal)}` : 'UNKNOWN'} | Spikes: ${exp.unusualSpikes.length}`,
    outputSchema: [...SPECIALIZED_AGENT_DEFINITIONS[5].outputSchema],
    status: f.operatingExpensesStatus,
    confidence: f.operatingExpensesStatus === 'VERIFIED' ? 'high' : f.operatingExpensesTotal !== null ? 'medium' : 'low',
    headlineMetric: f.operatingExpensesTotal !== null ? `₹${Math.round(f.operatingExpensesTotal).toLocaleString('en-IN')} OpEx` : 'UNKNOWN',
    findings: expFindings,
  });

  // 7. Sales Forecast Agent
  const sfFindings: AgentOutputRecord['findings'] = [];
  if (dh.isPosStale) {
    sfFindings.push({
      type: 'problem',
      title: 'POS Sales Telemetry Stale or Missing',
      reason: dh.staleHours !== null ? `Last POS record is ${Math.round(dh.staleHours)}h old.` : 'No POS sales summaries synced.',
      urgency: 'high',
      impact: 'Daily forecast and run-rate tracking rely on fresh POS closing data.',
      effort: 'low',
      confidence: 'high',
      recommendedAction: 'Enable 15m read-only POS sync or import today’s Z-report batch.',
      requiresOwnerApproval: false,
    });
  } else if (biz.peakHour) {
    sfFindings.push({
      type: 'opportunity',
      title: `Capitalize on Verified Peak Service Window (${biz.peakHour})`,
      reason: `Highest order concentration observed at ${biz.peakHour} with AOV ₹${Math.round(biz.avgOrderValue || 0)}.`,
      urgency: 'medium',
      impact: 'Improves table turns and off-peak shoulder volume via targeted pre-orders.',
      effort: 'low',
      confidence: 'high',
      recommendedAction: 'Pre-batch filter coffee & combo add-ons 30 mins before peak window.',
      requiresOwnerApproval: false,
    });
  }
  outputs.push({
    agentId: 'sales_forecast',
    agentName: 'Sales Forecast Agent',
    responsibility: SPECIALIZED_AGENT_DEFINITIONS[6].responsibility,
    dataSourcesRequired: [...SPECIALIZED_AGENT_DEFINITIONS[6].dataSourcesRequired],
    calculationsSummary: `Growth: ${biz.salesGrowthPct ?? 'N/A'}% | Peak: ${biz.peakHour ?? 'UNKNOWN'} | AOV: ${biz.avgOrderValue ?? 'UNKNOWN'}`,
    outputSchema: [...SPECIALIZED_AGENT_DEFINITIONS[6].outputSchema],
    status: biz.totalOrders > 0 ? (dh.isPosStale ? 'STALE' : 'VERIFIED') : 'UNKNOWN',
    confidence: biz.totalOrders > 0 && !dh.isPosStale ? 'high' : 'low',
    headlineMetric: biz.totalOrders > 0 ? `${biz.totalOrders} Orders · AOV ₹${Math.round(biz.avgOrderValue || 0)}` : 'UNKNOWN',
    findings: sfFindings,
  });

  // 8. Marketing Growth Agent
  const mktFindings: AgentOutputRecord['findings'] = [];
  if ((gr.gbpCompletenessScore ?? 0) < 85) {
    mktFindings.push({
      type: 'opportunity',
      title: `Improve Google Business Profile Completeness (Currently ${gr.gbpCompletenessScore ?? 0}/100)`,
      reason: 'Publishing verified phone (+91 78717 97171), regular weekly opening hours, and Trichy Rd photos boosts Local Pack discovery.',
      urgency: 'medium',
      impact: 'Drives high-intent local footfall & Maps direction requests.',
      effort: 'low',
      confidence: 'high',
      recommendedAction: 'Approve & publish Google Business Profile hours and phone update.',
      requiresOwnerApproval: true,
    });
  }
  if (gr.keywordsCount > 0) {
    mktFindings.push({
      type: 'opportunity',
      title: `Capture High-Intent Tamil & English Local Search (${gr.keywordsCount} Tracked Keywords)`,
      reason: 'Ranking #3-#4 in Local Pack leaves high-intent dining & catering searches uncaptured.',
      urgency: 'medium',
      impact: 'Organic non-paid customer acquisition around Valaiyappatti & Namakkal corridor.',
      effort: 'low',
      confidence: 'medium',
      recommendedAction: 'Schedule bilingual Tamil + English Google & WhatsApp updates highlighting signature Paanagam & coffee.',
      requiresOwnerApproval: true,
    });
  }
  outputs.push({
    agentId: 'marketing_growth',
    agentName: 'Marketing Growth Agent',
    responsibility: SPECIALIZED_AGENT_DEFINITIONS[7].responsibility,
    dataSourcesRequired: [...SPECIALIZED_AGENT_DEFINITIONS[7].dataSourcesRequired],
    calculationsSummary: `GBP Score: ${gr.gbpCompletenessScore ?? 'UNKNOWN'} | Keywords: ${gr.keywordsCount} | Competitors: ${gr.competitorsCount}`,
    outputSchema: [...SPECIALIZED_AGENT_DEFINITIONS[7].outputSchema],
    status: gr.gbpVerified ? 'VERIFIED' : 'INCOMPLETE',
    confidence: 'medium',
    headlineMetric: `GBP ${gr.gbpCompletenessScore ?? 'N/A'}/100 · ${gr.keywordsCount} Keywords`,
    findings: mktFindings,
  });

  // 9. Customer Retention Agent
  const retFindings: AgentOutputRecord['findings'] = [];
  if (gr.negativeReviewCount > 0) {
    retFindings.push({
      type: 'problem',
      title: `${gr.negativeReviewCount} Flagged / <=3★ Customer Review(s) Need Owner Resolution`,
      reason: `Unresolved complaints (${gr.reviewTopics.slice(0, 2).map((t) => t.topic).join(', ') || 'service/packaging'}) hurt repeat visits and rating.`,
      urgency: 'high',
      impact: 'Directly protects 4.3+ Maps star rating and repeat cohorts.',
      effort: 'low',
      confidence: 'high',
      recommendedAction: 'Approve empathetic review replies & fix packaging/valet SOP bottleneck.',
      requiresOwnerApproval: true,
    });
  }
  retFindings.push({
    type: 'opportunity',
    title:
      gr.repeatCustomerPct !== null
        ? `Grow Repeat Diner Share from Verified ${gr.repeatCustomerPct}% Cohort`
        : 'Establish Repeat Diner WhatsApp Opt-In Retention Loop',
    reason:
      gr.repeatCustomerPct !== null
        ? 'Turning first-time highway/family guests into 2nd-visit regulars increases LTV at near-zero CAC.'
        : 'Track repeat vs unique customer counts on POS daily summaries to measure retention uplift.',
    urgency: 'medium',
    impact: 'Higher weekday off-peak stability.',
    effort: 'low',
    confidence: gr.repeatCustomerPct !== null ? 'high' : 'medium',
    recommendedAction: 'Launch owner-approved WhatsApp Business (+91 78717 97171) weekend tasting invite.',
    requiresOwnerApproval: true,
  });
  outputs.push({
    agentId: 'customer_retention',
    agentName: 'Customer Retention Agent',
    responsibility: SPECIALIZED_AGENT_DEFINITIONS[8].responsibility,
    dataSourcesRequired: [...SPECIALIZED_AGENT_DEFINITIONS[8].dataSourcesRequired],
    calculationsSummary: `Rating: ${gr.avgRating ?? 'N/A'}★ (${gr.reviewsCount}) | Repeat %: ${gr.repeatCustomerPct ?? 'UNKNOWN'}`,
    outputSchema: [...SPECIALIZED_AGENT_DEFINITIONS[8].outputSchema],
    status: gr.reviewsCount > 0 ? 'VERIFIED' : 'INCOMPLETE',
    confidence: gr.reviewsCount > 0 ? 'high' : 'low',
    headlineMetric: `${gr.avgRating ?? '—'}★ · ${gr.repeatCustomerPct !== null ? `${gr.repeatCustomerPct}% Repeat` : 'Cohort Pending'}`,
    findings: retFindings,
  });

  return outputs;
}

/**
 * Step 4–6 Hybrid Multi-Agent Central Intelligence Engine.
 * Runs deterministic calculations first, coordinates all 10 specialized agents, applies anti-hallucination guard,
 * and returns the exact structured AI Report Format (English / Tamil / Bilingual).
 */
export async function runHybridMultiAgentAnalysis(params: {
  restaurantId: number;
  ownerUid?: string;
  idToken?: string;
  language: 'en' | 'ta' | 'bilingual';
  suite: UnifiedIntelligenceSuite;
}): Promise<UnifiedAiReportDocument> {
  const { suite, language } = params;
  const specialistOutputs = buildDeterministicAgentOutputs(suite);

  const allProblems = specialistOutputs
    .flatMap((a) => a.findings.filter((f) => f.type === 'problem').map((f) => ({ ...f, agentName: a.agentName })))
    .sort((a, b) => (a.urgency === 'high' ? 0 : 1) - (b.urgency === 'high' ? 0 : 1))
    .slice(0, 5);

  const allOpportunities = specialistOutputs
    .flatMap((a) =>
      a.findings.filter((f) => f.type === 'opportunity').map((f) => ({ ...f, agentName: a.agentName }))
    )
    .slice(0, 5);

  // Pad top 5 lists strictly from verified missing-data / operational diagnostics (no fabricated data)
  if (allProblems.length === 0 && suite.dataHealth.missingSources.length > 0) {
    allProblems.push({
      type: 'problem',
      agentName: 'Central Intelligence Engine',
      title: `Missing Verified Data Feeds (${suite.dataHealth.missingSources.length})`,
      reason: `Unavailable: ${suite.dataHealth.missingSources.join(', ')}.`,
      urgency: 'high',
      impact: 'Prevents verified Food Cost % and Net Operating Profit computation.',
      effort: 'low',
      confidence: 'high',
      recommendedAction: 'Import verified Paanagam POS operational feeds in POS Integrations.',
      requiresOwnerApproval: false,
    });
  }

  const f = suite.financialSummary;
  const dh = suite.dataHealth;

  const canEstimateFinancialImpact =
    f.netSales !== null &&
    f.foodCostStatus === 'VERIFIED' &&
    f.operatingExpensesStatus === 'VERIFIED';

  const deterministicReport: UnifiedAiReportDocument['structuredReport'] = {
    businessStatus:
      language === 'ta'
        ? `${suite.restaurantName} (${suite.reportingPeriod}): தரவு நம்பகத்தன்மை ${dh.score}/100 (${dh.overallStatus}). நிகர விற்பனை: ${f.netSales !== null ? `₹${Math.round(f.netSales).toLocaleString('en-IN')}` : 'UNKNOWN'}, நிகர செயல்பாட்டு லாபம்: ${f.netOperatingProfit !== null ? `₹${Math.round(f.netOperatingProfit).toLocaleString('en-IN')}` : f.netOperatingProfitStatus}.`
        : `${suite.restaurantName} (${suite.reportingPeriod}): Overall Data Health is ${dh.score}/100 (${dh.overallStatus}, Confidence: ${dh.confidence.toUpperCase()}). Net Sales: ${f.netSales !== null ? `₹${Math.round(f.netSales).toLocaleString('en-IN')}` : 'UNKNOWN'}; Net Operating Profit: ${f.netOperatingProfit !== null ? `₹${Math.round(f.netOperatingProfit).toLocaleString('en-IN')}` : `${f.netOperatingProfitStatus} (not fabricated from partial data)`}.`,
    keyFindings: [
      ...allProblems.slice(0, 3).map((p) => `[Problem · ${p.agentName}] ${p.title}: ${p.reason}`),
      ...allOpportunities.slice(0, 2).map((o) => `[Opportunity · ${o.agentName}] ${o.title}: ${o.reason}`),
    ],
    financialRisks: [
      ...(f.netOperatingProfitStatus !== 'VERIFIED'
        ? [`Net Operating Profit is ${f.netOperatingProfitStatus}: missing ${dh.missingSources.join(', ') || 'complete COGS/OpEx'}.`]
        : []),
      ...(f.cashVariance !== null && Math.abs(f.cashVariance) > 0
        ? [`Cash closing variance detected: ₹${f.cashVariance}.`]
        : []),
      ...(suite.expenseDetail.unusualSpikes.map(
        (s) => `Expense spike in ${s.category}: ₹${s.amount} on ${s.expenseDate} (${s.ratio}x baseline).`
      )),
      ...(suite.foodCostDetail.costFluctuationAlerts.map(
        (c) => `FIFO unit cost alert for ${c.ingredientName}: ${c.changePct > 0 ? '+' : ''}${c.changePct}% (₹${c.oldestUnitCost} -> ₹${c.latestUnitCost}).`
      )),
    ].slice(0, 5),
    growthOpportunities:
      allOpportunities.length > 0
        ? allOpportunities.map((o) => `${o.title} — ${o.recommendedAction}`)
        : ['Connect full POS daily sales, menu mix, and GBP insights to surface verified growth levers.'],
    menuRecommendations: [
      ...(suite.menuEngineering.comboOpportunities.map((c) => `Combo Opportunity (${c.status}): ${c.pair} — ${c.reason}`)),
      ...(suite.menuEngineering.cannibalisationAlerts.map((a) => `Cannibalisation Alert: ${a}`)),
      ...suite.menuEngineering.items
        .filter((i) => i.matrixClassification === 'Puzzle' || i.matrixClassification === 'Plowhorse')
        .slice(0, 3)
        .map((i) => `${i.itemName} [${i.matrixClassification}]: ${i.strategicAdvice}`),
    ].slice(0, 5),
    operationalRecommendations: [
      ...suite.inventoryDetail.stockOutRisks.slice(0, 2).map((s) => `Replenish ${s.ingredientName}: ${s.reason}`),
      ...suite.inventoryDetail.expiryRisks.slice(0, 2).map((e) => `Use lot ${e.lotId || ''} of ${e.ingredientName} before ${e.expiryDate}`),
      ...(suite.foodCostDetail.wastageValuation
        ? [`Audit ₹${suite.foodCostDetail.wastageValuation} FIFO wastage across kitchen prep batches.`]
        : ['Log daily kitchen wastage & store transfers separately from vendor purchases.']),
    ].slice(0, 5),
    actionPlan: {
      today: allProblems
        .filter((p) => p.urgency === 'high')
        .slice(0, 3)
        .map((p) => `${p.title} -> ${p.recommendedAction}`),
      thisWeek: [
        ...allOpportunities.slice(0, 2).map((o) => `${o.title} -> ${o.recommendedAction}`),
        'Reconcile weekly Cash/UPI closings, FIFO purchase lots, and operating expense ledgers.',
      ],
      thisMonth: [
        'Complete Recipe/BOM FIFO costing for 100% of menu items and conduct quarterly 2x2 Menu Engineering pricing review.',
        'Track post-approval execution impact in Growth Goals and Launch Planner.',
      ],
    },
    expectedImpact: canEstimateFinancialImpact
      ? {
          supportedByVerifiedData: true,
          summary: `Verified Baseline Available: Net Sales ₹${Math.round(f.netSales!).toLocaleString('en-IN')}, Food Cost ${f.foodCostPct}%, Net Profit ₹${Math.round(f.netOperatingProfit!).toLocaleString('en-IN')}. Eliminating flagged wastage (₹${suite.foodCostDetail.wastageValuation ?? 0}) & discount leakage protects ₹${Math.round((suite.foodCostDetail.wastageValuation || 0) + (f.discounts || 0) * 0.25).toLocaleString('en-IN')} in monthly contribution.`,
        }
      : {
          supportedByVerifiedData: false,
          summary: `ESTIMATED / INCOMPLETE — Financial impact estimate withheld per mandatory integrity rules. Connect & verify missing sources (${dh.missingSources.join(', ') || 'COGS & OpEx'}) before forecasting rupee impact.`,
        },
  };

  if (deterministicReport.financialRisks.length === 0) {
    deterministicReport.financialRisks.push('No critical financial anomalies detected across current verified ledgers.');
  }
  if (deterministicReport.actionPlan.today.length === 0) {
    deterministicReport.actionPlan.today.push('Verify today’s Paanagam POS sync health and review open guest feedback.');
  }
  if (deterministicReport.menuRecommendations.length === 0) {
    deterministicReport.menuRecommendations.push(
      'Link Recipe BOMs and POS SKU sales to classify items into Stars, Plowhorses, Puzzles, and Dogs.'
    );
  }

  // Central AI Interpretation Layer (Step 4) strictly checked by Hallucination Guard
  let providerName = 'deterministic-multi-agent-engine';
  let modelName = 'verified-rules-v2';
  let hallucinationGuardPassed = true;
  const hallucinationGuardNotes: string[] = [];
  let aiLoggedExecution = false;

  try {
    const langRule =
      language === 'ta'
        ? 'Write narrative strings in natural Tamil (தமிழ்) while keeping currency/metric values exact.'
        : language === 'bilingual'
          ? 'Include concise Tamil summary followed by clear English in "businessStatus".'
          : 'Write crisp executive English.';

    const normalized = await analyseBusinessData<{
      businessStatus?: string;
      menuRecommendations?: string[];
      operationalRecommendations?: string[];
    }>({
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      idToken: params.idToken,
      moduleId: 'growth_intelligence',
      agentName: 'Central Intelligence Engine (10-Agent)',
      promptId: 'growth_intelligence_10agent_synthesis',
      systemPrompt: `You are the Restaurant Growth Consultant Agent (Agent 10) coordinating 9 specialist agents for Paanagam Intelligence.
${langRule}
MANDATORY RULES:
- NEVER invent numbers, profits, food cost percentages, or financial impact estimates.
- If a metric is UNKNOWN or INCOMPLETE in the verified telemetry, keep it explicitly labelled UNKNOWN or INCOMPLETE.
- Return JSON with keys: "businessStatus" (string), "menuRecommendations" (string[]), "operationalRecommendations" (string[]).`,
      userPrompt: JSON.stringify({
        restaurant: suite.restaurantName,
        reportingPeriod: suite.reportingPeriod,
        dataHealth: dh,
        financialSummary: f,
        problems: allProblems.map((p) => ({ title: p.title, reason: p.reason })),
        opportunities: allOpportunities.map((o) => ({ title: o.title, reason: o.reason })),
      }),
      inputSummary: `Period=${suite.reportingPeriod}, Branch=${suite.branchFilter}, Health=${dh.score}/100`,
      temperature: 0.2,
      validate: (parsed) => ({
        businessStatus: typeof parsed?.businessStatus === 'string' ? parsed.businessStatus : undefined,
        menuRecommendations: Array.isArray(parsed?.menuRecommendations)
          ? parsed.menuRecommendations.slice(0, 5).map((s: any) => String(s))
          : undefined,
        operationalRecommendations: Array.isArray(parsed?.operationalRecommendations)
          ? parsed.operationalRecommendations.slice(0, 5).map((s: any) => String(s))
          : undefined,
      }),
    });

    aiLoggedExecution = true;
    const guard = validateAiReportAgainstSuite({ suite, aiTextPayload: normalized.rawText });
    hallucinationGuardPassed = guard.passed;
    if (guard.passed) {
      const parsed = normalized.response;
      if (parsed.businessStatus && parsed.businessStatus.trim()) {
        deterministicReport.businessStatus = parsed.businessStatus.trim().slice(0, 1200);
      }
      if (parsed.menuRecommendations && parsed.menuRecommendations.length > 0) {
        deterministicReport.menuRecommendations = parsed.menuRecommendations;
      }
      if (parsed.operationalRecommendations && parsed.operationalRecommendations.length > 0) {
        deterministicReport.operationalRecommendations = parsed.operationalRecommendations;
      }
      providerName = normalized.provider;
      modelName = normalized.model;
    } else {
      hallucinationGuardNotes.push(...guard.notes);
      hallucinationGuardNotes.push('Reverted affected narrative fields to verified deterministic output.');
    }
  } catch (err: any) {
    hallucinationGuardNotes.push(
      `AI synthesis unavailable (${err?.message || 'error'}); quantitative deterministic 9-agent calculations preserved.`
    );
  }

  // Consultant Agent 10 summary entry
  const consultantAgent: AgentOutputRecord = {
    agentId: 'restaurant_growth_consultant',
    agentName: 'Restaurant Growth Consultant Agent (Central Synthesizer)',
    responsibility: SPECIALIZED_AGENT_DEFINITIONS[9].responsibility,
    dataSourcesRequired: [...SPECIALIZED_AGENT_DEFINITIONS[9].dataSourcesRequired],
    calculationsSummary: `${allProblems.length} Problem(s), ${allOpportunities.length} Opportunity(s), Guard=${hallucinationGuardPassed ? 'PASS' : 'BLOCKED_CLAIM'}`,
    outputSchema: [...SPECIALIZED_AGENT_DEFINITIONS[9].outputSchema],
    status: dh.overallStatus,
    confidence: dh.confidence,
    headlineMetric: `${allProblems.length} Problems · ${allOpportunities.length} Opportunities`,
    findings: [],
  };

  const agentOutputs = [...specialistOutputs, consultantAgent];

  const markdownReport = [
    `# LOCALBOOST AI INTELLIGENCE REPORT — ${suite.restaurantName}`,
    `Period: ${suite.reportingPeriod} | Branch: ${suite.branchFilter} | Data Health: ${dh.score}/100 (${dh.overallStatus}) | Confidence: ${dh.confidence.toUpperCase()}`,
    '',
    '## BUSINESS STATUS',
    deterministicReport.businessStatus,
    '',
    '## KEY FINDINGS',
    ...deterministicReport.keyFindings.map((line, i) => `${i + 1}. ${line}`),
    '',
    '## FINANCIAL RISKS',
    ...deterministicReport.financialRisks.map((line) => `- ${line}`),
    '',
    '## GROWTH OPPORTUNITIES',
    ...deterministicReport.growthOpportunities.map((line) => `- ${line}`),
    '',
    '## MENU RECOMMENDATIONS',
    ...deterministicReport.menuRecommendations.map((line) => `- ${line}`),
    '',
    '## OPERATIONAL RECOMMENDATIONS',
    ...deterministicReport.operationalRecommendations.map((line) => `- ${line}`),
    '',
    '## ACTION PLAN',
    '### Today:',
    ...deterministicReport.actionPlan.today.map((line) => `- ${line}`),
    '### This week:',
    ...deterministicReport.actionPlan.thisWeek.map((line) => `- ${line}`),
    '### This month:',
    ...deterministicReport.actionPlan.thisMonth.map((line) => `- ${line}`),
    '',
    '## EXPECTED IMPACT',
    deterministicReport.expectedImpact.summary,
  ].join('\n');

  const doc: UnifiedAiReportDocument = {
    id: nextNumericId(),
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    language,
    providerName,
    modelName,
    generatedAt: new Date().toISOString(),
    reportingPeriod: suite.reportingPeriod,
    dataHealthStatus: dh.overallStatus,
    dataHealthScore: dh.score,
    confidence: dh.confidence,
    hallucinationGuardPassed,
    hallucinationGuardNotes,
    agentOutputs,
    problems: allProblems.map((p, idx) => ({
      rank: idx + 1,
      agentName: p.agentName,
      title: p.title,
      reason: p.reason,
      urgency: p.urgency,
      confidence: p.confidence,
      effort: p.effort,
      recommendedAction: p.recommendedAction,
    })),
    opportunities: allOpportunities.map((o, idx) => ({
      rank: idx + 1,
      agentName: o.agentName,
      title: o.title,
      reason: o.reason,
      urgency: o.urgency,
      confidence: o.confidence,
      effort: o.effort,
      recommendedAction: o.recommendedAction,
    })),
    structuredReport: deterministicReport,
    markdownReport,
  };

  if (params.idToken && params.ownerUid && !aiLoggedExecution) {
    try {
      const aiRunId = nextNumericId();
      await setDoc(
        `restaurants/${params.restaurantId}/aiRuns/${aiRunId}`,
        {
          id: aiRunId,
          restaurantId: params.restaurantId,
          ownerUid: params.ownerUid,
          moduleId: 'growth_intelligence',
          agentName: 'Central Intelligence Engine (10-Agent)',
          provider: providerName.slice(0, 80),
          model: modelName.slice(0, 120),
          promptVersion: 'intelligence-engine-v3',
          inputSummary: `Period=${suite.reportingPeriod}, Branch=${suite.branchFilter}, Health=${dh.score}/100`.slice(0, 900),
          outputSummary: `${doc.problems.length} problems, ${doc.opportunities.length} opportunities, Guard=${hallucinationGuardPassed}`.slice(0, 900),
          tokensUsed: 0,
          durationMs: 0,
          status: 'success',
          errorMessage: null,
          createdAt: new Date().toISOString(),
        },
        params.idToken
      );
    } catch (logErr) {
      console.warn('Skipped AI run log write:', logErr);
    }
  }

  return doc;
}
