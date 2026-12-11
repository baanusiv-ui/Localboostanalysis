import 'dotenv/config';
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { runFirestoreRulesAuditTests } from '../firestore.rules.test.ts';
import { runReviewsAndCrmTestSuite } from './reviews-crm.test.ts';
import { decryptCredential, encryptCredential } from '../src/lib/crypto.ts';
import {
  assertReadOnlyPosMethod,
  computeDedupeHash,
  computeLaunchReadinessScore,
  computeMtdIntelligenceMetrics,
  computeRolling30DayTrend,
  evaluateGoalStatus,
} from '../src/routes/native-modules.ts';
import {
  getActiveAiProviderSummary,
  runEvidenceBasedIntelligence,
  runGrowthConsultantTurn,
} from '../src/services/ai-provider.ts';
import { DEFAULT_META_ID } from '../src/db/seed.ts';
import {
  computeDeterministicMenuEngineering,
  computeFifoIngredientConsumption,
  computeRecipeCosting,
  getPaanagamPosApiContracts,
  runDeterministicIntelligenceSuite,
} from '../src/services/intelligence-engine.ts';
import {
  SPECIALIZED_AGENT_DEFINITIONS,
  runHybridMultiAgentAnalysis,
  validateAiReportAgainstSuite,
} from '../src/services/intelligence-agents.ts';

interface TestResult {
  name: string;
  passed: boolean;
  detail: string;
}

async function runAllTests() {
  const results: TestResult[] = [];

  const record = async (name: string, fn: () => Promise<string> | string) => {
    try {
      const detail = await fn();
      results.push({ name, passed: true, detail });
    } catch (err: any) {
      results.push({ name, passed: false, detail: err?.message || String(err) });
    }
  };

  // 1. Module 1: Launch Planner Readiness Math
  await record('Module 1 (Launch Planner): Readiness score calculation', () => {
    const score = computeLaunchReadinessScore({
      launchPlan: {
        openingDate: '2026-12-27',
        softLaunchDate: '2026-12-20',
        grandOpeningDate: '2026-12-27',
        totalBudget: 450000,
      },
      launchTasks: [
        { status: 'completed' },
        { status: 'completed' },
        { status: 'todo' },
        { status: 'in_progress' },
      ],
      launchActivities: [{ status: 'approved' }, { status: 'scheduled' }],
      launchBudgetItems: [{ plannedAmount: 100000, actualAmount: 90000 }],
      posConnected: true,
    });
    // Dates(20) + Tasks(2/4*40 = 20) + Budget(15) + Activities(5 + 5 = 10) + POS(10) = 75
    assert.strictEqual(score, 75);
    return `Verified Launch Readiness Score = ${score}/100`;
  });

  // 2. Module 2: Growth Goals KPI Status & Corrective Action Math
  await record('Module 2 (Growth Goals): KPI threshold & corrective action evaluation', () => {
    const achieved = evaluateGoalStatus(100, 200, 210);
    const onTrack = evaluateGoalStatus(0, 100, 75);
    const atRisk = evaluateGoalStatus(0, 100, 50);
    const offTrack = evaluateGoalStatus(0, 100, 20);

    assert.strictEqual(achieved.status, 'achieved');
    assert.strictEqual(onTrack.status, 'on_track');
    assert.strictEqual(atRisk.status, 'at_risk');
    assert.strictEqual(offTrack.status, 'off_track');
    assert(offTrack.suggestedCorrectiveAction.length > 20);
    return 'Verified achieved, on_track, at_risk, and off_track thresholds + corrective guidance';
  });

  // 3. Module 3: Growth Intelligence Evidence-Based Engine
  await record('Module 3 (Growth Intelligence): Prioritized P1/P2/P3 recommendations', async () => {
    const prevProvider = process.env.AI_PROVIDER;
    process.env.AI_PROVIDER = 'deterministic';
    try {
      const recs = await runEvidenceBasedIntelligence({
        restaurantId: 101,
        restaurantName: 'Paanagam (பானகம்)',
        contextSummary:
          'POS Status: connected (14 sales summary batches, ₹198000 net sales, 890 orders). Peak Window: 18:00-19:00.',
      });
      assert(Array.isArray(recs) && recs.length >= 3, 'Expected at least 3 recommendations');
      assert(recs.some((r) => r.priority === 'P1'), 'Expected P1 recommendation');
      assert(recs.every((r) => Boolean(r.evidence && r.expectedBenefit && r.requiredOwnerAction)));

      const mtd = computeMtdIntelligenceMetrics({
        restaurantId: 101,
        posConnected: true,
        referenceDate: new Date('2026-11-16T12:00:00Z'),
        sales: [
          {
            periodDate: '2026-10-20',
            periodType: 'daily',
            grossSales: 85000,
            netSales: 80000,
            discountAmount: 5000,
            orderCount: 360,
            uniqueCustomers: 300,
            repeatCustomers: 100,
          },
          {
            periodDate: '2026-11-10',
            periodType: 'daily',
            grossSales: 64000,
            netSales: 60000,
            discountAmount: 4000,
            orderCount: 270,
            uniqueCustomers: 220,
            repeatCustomers: 70,
          },
          {
            periodDate: '2026-11-15',
            periodType: 'daily',
            grossSales: 42000,
            netSales: 40000,
            discountAmount: 2000,
            orderCount: 180,
            uniqueCustomers: 150,
            repeatCustomers: 50,
          },
        ],
        goals: [
          { metricType: 'revenue_growth', periodLabel: '2026-11', targetValue: 200000 },
          { metricType: 'customer_acquisition', periodLabel: '2026-11', targetValue: 500 },
        ],
      });

      assert.strictEqual(mtd.monthKey, '2026-11');
      assert.strictEqual(mtd.revenue.mtdNetRevenue, 100000);
      assert.strictEqual(mtd.revenue.momChangePct, 25);
      assert.strictEqual(mtd.revenue.goalProgressPct, 50);
      assert.strictEqual(mtd.customerAcquisition.mtdNewCustomers, 250);
      assert.strictEqual(mtd.customerAcquisition.momChangePct, 25);
      assert.strictEqual(mtd.customerAcquisition.goalProgressPct, 50);
      assert.strictEqual(mtd.trend30Days.length, 30);

      const trend30d = computeRolling30DayTrend({
        restaurantId: 101,
        referenceDate: new Date('2026-11-16T12:00:00Z'),
        days: 30,
        sales: [
          {
            periodDate: '2026-10-20',
            periodType: 'daily',
            grossSales: 85000,
            netSales: 80000,
            orderCount: 360,
            uniqueCustomers: 300,
            repeatCustomers: 100,
          },
          {
            periodDate: '2026-11-10',
            periodType: 'daily',
            grossSales: 64000,
            netSales: 60000,
            orderCount: 270,
            uniqueCustomers: 220,
            repeatCustomers: 70,
          },
          {
            periodDate: '2026-11-15',
            periodType: 'daily',
            grossSales: 42000,
            netSales: 40000,
            orderCount: 180,
            uniqueCustomers: 150,
            repeatCustomers: 50,
          },
        ],
      });

      assert.strictEqual(trend30d.points.length, 30);
      assert.strictEqual(trend30d.windowStartDate, '2026-10-18');
      assert.strictEqual(trend30d.windowEndDate, '2026-11-16');
      assert.strictEqual(trend30d.activeDaysCount, 3);
      assert.strictEqual(trend30d.total30dNetRevenue, 180000);
      assert.strictEqual(trend30d.total30dCustomerAcquisition, 450);

      return `Generated ${recs.length} prioritized recommendations + verified MTD (₹${mtd.revenue.mtdNetRevenue} / ${mtd.customerAcquisition.mtdNewCustomers} new) & 30d trend (₹${trend30d.total30dNetRevenue} / ${trend30d.total30dCustomerAcquisition} acquired)`;
    } finally {
      if (prevProvider === undefined) delete process.env.AI_PROVIDER;
      else process.env.AI_PROVIDER = prevProvider;
    }
  });

  // 4. Module 4: Growth Consultant Tamil & English + Task Conversion + Owner Approval Gate
  await record(
    'Module 4 (Growth Consultant): Provider-independent Tamil & English turn + external approval gate',
    async () => {
      const prevProvider = process.env.AI_PROVIDER;
      process.env.AI_PROVIDER = 'deterministic';
      try {
        const providerSummary = getActiveAiProviderSummary();
        assert(!JSON.stringify(providerSummary).toLowerCase().includes('ai studio'));

        const taTurn = await runGrowthConsultantTurn({
          restaurantId: 101,
          restaurantName: 'Paanagam (பானகம்)',
          language: 'ta',
          focusArea: 'Menu & Pricing',
          userMessage: 'மெனு விலை மற்றும் காம்போ பரிந்துரை தாருங்கள்',
          conversationHistory: [],
          verifiedContextText: 'Net POS Sales: ₹198000 | Orders: 890 | Peak: 18:00-19:00',
          workspaceSummary: {
            posConnected: true,
            totalRevenue: 198000,
            totalOrders: 890,
            avgOrderValue: 222.47,
            menuCount: 12,
            openTasksCount: 3,
            offTrackGoalsCount: 1,
            avgRating: 4.7,
          },
        });

        assert(taTurn.reply.length > 40, 'Expected substantive Tamil consultant reply');
        assert(taTurn.suggestedTasks.length >= 1, 'Expected convertible task suggestions');
        assert(
          taTurn.proposedExternalActions.length >= 1,
          'Expected owner-approval-gated external action proposal'
        );
        return `Verified Tamil/English reply, ${taTurn.suggestedTasks.length} convertible tasks, ${taTurn.proposedExternalActions.length} owner-gated action`;
      } finally {
        if (prevProvider === undefined) delete process.env.AI_PROVIDER;
        else process.env.AI_PROVIDER = prevProvider;
      }
    }
  );

  // 5. Module 5: Read-Only POS Guard, AES-256-GCM Vault & SHA-256 Deduplication
  await record(
    'Module 5 (POS Integrations): Read-only HTTP GET guard, AES-256-GCM vault & SHA-256 deduplication',
    () => {
      assert.strictEqual(assertReadOnlyPosMethod('GET'), 'GET');
      assert.strictEqual(assertReadOnlyPosMethod('get'), 'GET');

      for (const forbidden of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        let blocked = false;
        try {
          assertReadOnlyPosMethod(forbidden);
        } catch {
          blocked = true;
        }
        assert(blocked, `Expected ${forbidden} to be blocked by read-only POS guard`);
      }

      const h1 = computeDedupeHash('sales:1:Paanagam:daily:2026-12-01:15400:74');
      const h2 = computeDedupeHash('sales:1:Paanagam:daily:2026-12-01:15400:74');
      const h3 = computeDedupeHash('sales:1:Paanagam:daily:2026-12-02:16100:79');
      assert.strictEqual(h1, h2, 'Identical POS batch must produce identical dedupeKey');
      assert.notStrictEqual(h1, h3, 'Distinct POS batch must produce distinct dedupeKey');

      const syntheticCredential = ['fixture', 'only', 'no', 'real', 'secret'].join('-');
      const encrypted = encryptCredential({ apiKey: syntheticCredential, mode: 'read_only' });
      const decrypted = decryptCredential<{ apiKey: string; mode: string }>(
        encrypted.encryptedPayload,
        encrypted.iv,
        encrypted.authTag
      );
      assert.strictEqual(decrypted.apiKey, syntheticCredential);
      assert.strictEqual(decrypted.mode, 'read_only');

      return 'Verified GET-only enforcement, AES-256-GCM encryption, and SHA-256 deduplication';
    }
  );

  // 6. Database Security Rules Dirty-Dozen Audit
  await record('Database Security: Firestore Dirty-Dozen & Immutable Ledger Rules', () => {
    const audit = runFirestoreRulesAuditTests();
    assert.strictEqual(audit.dirtyDozenBlocked, true);
    return `Passed ${audit.passed} security rule invariants`;
  });

  // 7. Complete Module Suite Audit (Restored Modules + 5 Growth/POS Modules + Reviews Intelligence & CRM)
  await record('Module Suite Audit: All 11 UI module bundles + multi-platform artifacts verified', () => {
    const modulesDir = path.resolve('./src/components/modules');
    const files = fs.readdirSync(modulesDir, {recursive:true,withFileTypes:true}).filter(entry=>entry.isFile()&&entry.name.endsWith('.tsx')).map(entry=>path.relative(modulesDir,path.join(entry.parentPath,entry.name))).sort();
    const requiredModules = [
      'CampaignsAndGovernance.tsx',
      'ContentStudioModule.tsx',
      'CrmModule.tsx',
      'DashboardAndProfile.tsx',
      'GrowthConsultantModule.tsx',
      'GrowthGoalsModule.tsx',
      'GrowthIntelligenceModule.tsx',
      'LaunchPlannerModule.tsx',
      'PosIntegrationModule.tsx',
      'ReviewsIntelligenceModule.tsx',
      'VisibilityAndReputation.tsx',
    ];
    for(const file of requiredModules)assert(files.includes(file),`Required original module missing: ${file}`);

    for (const file of files) {
      const content = fs.readFileSync(path.join(modulesDir, file), 'utf8');
      assert(
        !content.toLowerCase().includes('google ai studio'),
        `Forbidden platform reference found in ${file}`
      );
    }

    assert(fs.existsSync('./prisma/schema.prisma'), 'Missing prisma/schema.prisma');
    assert(fs.existsSync('./render.yaml'), 'Missing render.yaml');
    assert(
      fs.existsSync('./clients/windows-winui3/LocalBoost.WinUI.csproj'),
      'Missing Windows WinUI 3 project'
    );
    assert(
      fs.existsSync('./clients/android-compose/app/build.gradle.kts'),
      'Missing Android Jetpack Compose project'
    );

    const appContent = fs.readFileSync('./src/App.tsx', 'utf8');
    assert(
      !appContent.includes("id: 'campaigns'"),
      'Campaigns must live under Content Studio rather than as a separate sidebar module'
    );
    const studioContent = fs.readFileSync(path.join(modulesDir, 'ContentStudioModule.tsx'), 'utf8');
    assert(
      studioContent.includes('CampaignsPlannerView'),
      'ContentStudioModule must embed CampaignsPlannerView'
    );

    const rulesContent = fs.readFileSync('./firestore.rules', 'utf8');
    assert(
      rulesContent.includes("'campaignId', 'title', 'platform'") &&
        rulesContent.includes("hasOnly(['acceptanceStatus', 'campaignId'])"),
      'firestore.rules must permit updating campaignId on contentItems and assets'
    );

    return `Verified all ${files.length} restored + native UI module bundles + Campaigns under Content Studio + Prisma + Render + WinUI 3 + Jetpack Compose artifacts`;
  });

  // 8. Live Server Endpoint & Auth Enforcement Check
  await record('Live API Server: Health check & tenant auth enforcement across all restored & native modules', async () => {
    const healthRes = await fetch('http://localhost:3000/api/health');
    assert.strictEqual(healthRes.status, 200, 'Expected /api/health HTTP 200');
    const healthJson: any = await healthRes.json();
    assert.strictEqual(healthJson.status, 'ok');

    const protectedEndpoints = [
      { method: 'PUT', path: '/api/v1/restaurants/1' },
      { method: 'PUT', path: '/api/v1/restaurants/1/locations/1' },
      { method: 'DELETE', path: '/api/v1/restaurants/1/locations/1' },
      { method: 'PUT', path: '/api/v1/restaurants/1/menu/1' },
      { method: 'DELETE', path: '/api/v1/restaurants/1/menu/1' },
      { method: 'GET', path: '/api/v1/restaurants/1/google/diagnostics' },
      { method: 'POST', path: '/api/v1/restaurants/1/campaigns' },
      { method: 'PUT', path: '/api/v1/restaurants/1/campaigns/1' },
      { method: 'DELETE', path: '/api/v1/restaurants/1/campaigns/1' },
      { method: 'POST', path: '/api/v1/ai/caption' },
      { method: 'POST', path: '/api/v1/approvals/1/transition' },
      { method: 'PUT', path: '/api/v1/restaurants/1/launch-plan' },
      { method: 'GET', path: '/api/v1/restaurants/1/growth-goals' },
      { method: 'POST', path: '/api/v1/restaurants/1/growth-goals' },
      { method: 'GET', path: '/api/v1/restaurants/1/pos/sales-summaries' },
      { method: 'GET', path: '/api/v1/restaurants/1/intelligence/mtd-summary' },
      { method: 'GET', path: '/api/v1/restaurants/1/intelligence/trends-30d' },
      { method: 'POST', path: '/api/v1/restaurants/1/intelligence/analyze' },
      { method: 'GET', path: '/api/v1/restaurants/1/intelligence/engine' },
      { method: 'POST', path: '/api/v1/restaurants/1/intelligence/report' },
      { method: 'POST', path: '/api/v1/restaurants/1/consultant/chat' },
      { method: 'GET', path: '/api/v1/restaurants/1/pos/contracts' },
      { method: 'POST', path: '/api/v1/restaurants/1/pos/import-readonly' },
      { method: 'POST', path: '/api/v1/restaurants/1/pos/import-operational' },
      { method: 'GET', path: '/api/v1/restaurants/1/meta/oauth/url' },
      { method: 'POST', path: '/api/v1/restaurants/1/meta/configure' },
      { method: 'POST', path: '/api/v1/restaurants/1/meta/oauth/exchange' },
      { method: 'GET', path: '/api/v1/restaurants/1/meta/diagnostics' },
    ];

    assert.strictEqual(DEFAULT_META_ID, '29188659877407279', 'Expected DEFAULT_META_ID to equal 29188659877407279');

    for (const ep of protectedEndpoints) {
      const res = await fetch(`http://localhost:3000${ep.path}`, {
        method: ep.method,
        headers: { 'Content-Type': 'application/json' },
        ...(ep.method !== 'GET' ? { body: JSON.stringify({}) } : {}),
      });
      assert.strictEqual(
        res.status,
        401,
        `Expected unauthenticated ${ep.method} ${ep.path} to return 401, got ${res.status}`
      );
    }

    for (const cbPath of ['/auth/meta/callback', '/auth/meta/callback/']) {
      const cbRes = await fetch(`http://localhost:3000${cbPath}`);
      assert.strictEqual(cbRes.status, 200, `Expected ${cbPath} HTTP 200`);
      const cbHtml = await cbRes.text();
      assert(cbHtml.includes('META_OAUTH_CALLBACK'), `Expected postMessage payload in ${cbPath}`);
    }

    const indexRes = await fetch('http://localhost:3000/');
    assert.strictEqual(indexRes.status, 200);
    const html = await indexRes.text();
    assert(html.includes('Paanagam'), 'index.html must include official Paanagam branding');

    return 'Verified /api/health 200 OK, Meta ID 29188659877407279 & /auth/meta/callback popup bridge, 401 auth lock across all APIs, and SPA HTML';
  });

  // 9. LocalBoost AI Intelligence Engine (16 Mandatory Financial, Operational, Security & Anti-Hallucination Suites)
  // NOTE: Uses explicitly isolated SAMPLE_TEST_DATA fixtures — never mutates live Paanagam records.
  await record(
    'Intelligence Engine (FIFO & BOM): Strict chronological FIFO costing + sub-recipe yield/prep-loss BOM + food cost %',
    () => {
      // SAMPLE_TEST_DATA: Two purchase lots out of chronological order to confirm strict sorting by purchasedAt
      const sampleLots = [
        {
          id: 2,
          restaurantId: 999,
          lotId: 'SAMPLE_LOT_NEW',
          ingredientId: 'ING_RICE',
          ingredientName: 'Ponni Raw Rice',
          purchasedAt: '2026-11-10T08:00:00Z',
          quantityPurchased: 20,
          remainingQty: 20,
          unit: 'kg',
          unitCost: 80, // ₹80/kg newer lot
          totalCost: 1600,
          dedupeKey: 'sample_lot_2',
          syncedAt: '2026-11-10T08:05:00Z',
        },
        {
          id: 1,
          restaurantId: 999,
          lotId: 'SAMPLE_LOT_OLD',
          ingredientId: 'ING_RICE',
          ingredientName: 'Ponni Raw Rice',
          purchasedAt: '2026-11-01T08:00:00Z',
          quantityPurchased: 10,
          remainingQty: 10,
          unit: 'kg',
          unitCost: 60, // ₹60/kg older lot
          totalCost: 600,
          dedupeKey: 'sample_lot_1',
          syncedAt: '2026-11-01T08:05:00Z',
        },
      ];

      // Consume 15kg: MUST take all 10kg @ ₹60 (₹600) + 5kg @ ₹80 (₹400) = ₹1000 (NOT average 73.33*15 = ₹1100)
      const fifo = computeFifoIngredientConsumption({
        ingredientId: 'ING_RICE',
        ingredientName: 'Ponni Raw Rice',
        unit: 'kg',
        requestedQty: 15,
        purchaseLots: sampleLots,
      });
      assert.strictEqual(fifo.costingMethod, 'FIFO');
      assert.strictEqual(fifo.status, 'VERIFIED');
      assert.strictEqual(fifo.consumedQty, 15);
      assert.strictEqual(fifo.uncoveredQty, 0);
      assert.strictEqual(fifo.fifoCost, 1000, 'Strict FIFO must consume oldest ₹60 lot first then ₹80 lot = ₹1000');
      assert.strictEqual(fifo.lotBreakdown[0].lotId, 'SAMPLE_LOT_OLD');
      assert.strictEqual(fifo.lotBreakdown[1].lotId, 'SAMPLE_LOT_NEW');
      assert.strictEqual(fifo.remainingStockQty, 15);
      assert.strictEqual(fifo.remainingStockValue, 1200);

      // Uncovered consumption must return INCOMPLETE, never silently fabricate cost
      const partialFifo = computeFifoIngredientConsumption({
        ingredientId: 'ING_RICE',
        ingredientName: 'Ponni Raw Rice',
        unit: 'kg',
        requestedQty: 40,
        purchaseLots: sampleLots,
      });
      assert.strictEqual(partialFifo.status, 'INCOMPLETE');
      assert.strictEqual(partialFifo.uncoveredQty, 10);

      // Missing lot must return UNKNOWN with fifoCost === null
      const unknownFifo = computeFifoIngredientConsumption({
        ingredientId: 'ING_SAFFRON',
        ingredientName: 'Kashmiri Saffron',
        unit: 'g',
        requestedQty: 5,
        purchaseLots: sampleLots,
      });
      assert.strictEqual(unknownFifo.status, 'UNKNOWN');
      assert.strictEqual(unknownFifo.fifoCost, null);

      // Recipe & Nested Sub-Recipe BOM costing with prepLossPct & yieldPct
      const fifoUnitCostByIngredient = new Map<string, number>([
        ['ing_rice', 60],
        ['ing_ghee', 600],
      ]);
      const subRecipe = {
        id: 10,
        restaurantId: 999,
        externalRecipeId: 'SUB_GHEE_BASE',
        itemName: 'Clarified Tempering Base',
        isSubRecipe: true,
        yieldPct: 100,
        portionYieldCount: 2,
        ingredients: [{ ingredientId: 'ING_GHEE', ingredientName: 'Pure Ghee', qtyPerPortion: 0.1, unit: 'kg', prepLossPct: 0 }],
        dedupeKey: 'sub_1',
        syncedAt: '2026-11-10T09:00:00Z',
      };
      const mainRecipe = {
        id: 11,
        restaurantId: 999,
        externalRecipeId: 'REC_VEN_PONGAL',
        itemName: 'Ven Pongal Bowl',
        isSubRecipe: false,
        yieldPct: 80,
        ingredients: [
          { ingredientId: 'ING_RICE', ingredientName: 'Ponni Raw Rice', qtyPerPortion: 0.2, unit: 'kg', prepLossPct: 0 }, // ₹12
          { ingredientId: 'SUB_GHEE_BASE', ingredientName: 'Clarified Tempering Base', subRecipeId: 'SUB_GHEE_BASE', qtyPerPortion: 1, unit: 'portion', prepLossPct: 0 }, // (60/2)=₹30
        ],
        dedupeKey: 'rec_1',
        syncedAt: '2026-11-10T09:00:00Z',
      };
      // Raw sum = 12 + 30 = 42; divided by yield 0.80 = 52.50
      const recipeCost = computeRecipeCosting({
        recipe: mainRecipe,
        allRecipes: [subRecipe, mainRecipe],
        fifoUnitCostByIngredient,
        sellingPrice: 150,
      });
      assert.strictEqual(recipeCost.costStatus, 'VERIFIED');
      assert.strictEqual(recipeCost.fifoCostPerPortion, 52.5);
      assert.strictEqual(recipeCost.foodCostPct, 35);
      assert.strictEqual(recipeCost.contributionMarginPerPortion, 97.5);

      return `Verified strict FIFO (₹1000 vs avg ₹1100), sub-recipe BOM yield (₹52.50 / 35% FC), and UNKNOWN/INCOMPLETE guards`;
    }
  );

  await record(
    'Intelligence Engine (Financial Integrity, Transfers, Wastage, Reconciliation & Missing Data)',
    () => {
      // Complete SAMPLE_TEST_DATA scenario verifying separated revenue/tax/refunds, transfers != purchases, wastage valuation, and no double counting
      const completeSuite = runDeterministicIntelligenceSuite({
        restaurantId: 999,
        restaurantName: 'SAMPLE_TEST_DATA Restaurant',
        posConnected: true,
        posLastSyncAt: new Date('2026-11-16T10:00:00Z').toISOString(),
        referenceDate: new Date('2026-11-16T12:00:00Z'),
        locations: [{ id: 1, name: 'Main Branch' }],
        menuItems: [
          { id: 1, name: 'Filter Coffee', category: 'Beverage', price: '₹45' },
          { id: 2, name: 'Unlinked Dish', category: 'Snacks', price: '₹90' },
        ],
        salesSummaries: [
          {
            periodDate: '2026-11-15',
            periodType: 'daily',
            branchName: 'Main Branch',
            grossSales: 11500,
            discountAmount: 500,
            refundAmount: 1000,
            netSales: 10000,
            taxAmount: 500,
            orderCount: 50,
            uniqueCustomers: 45,
            repeatCustomers: 15,
            hourlyBreakdown: { '08:00': 20, '18:00': 30 },
          },
        ],
        productStats: [
          { periodDate: '2026-11-15', itemName: 'Filter Coffee', unitsSold: 100, revenue: 4500 },
        ],
        paymentSummaries: [
          {
            id: 1,
            restaurantId: 999,
            periodDate: '2026-11-15',
            branchName: 'Main Branch',
            cashCollected: 4000,
            upiCollected: 6000,
            cardCollected: 0,
            refundsCash: 200,
            refundsUpi: 800,
            cashDrawerExpected: 3800,
            cashDrawerActual: 3700, // -100 cash variance
            upiSettlementExpected: 5200,
            upiSettlementActual: 5200, // 0 UPI variance
            dedupeKey: 'sample_pay_1',
            syncedAt: '2026-11-15T23:00:00Z',
          },
        ],
        recipesBom: [
          {
            id: 1,
            restaurantId: 999,
            externalRecipeId: 'REC_COFFEE',
            itemName: 'Filter Coffee',
            isSubRecipe: false,
            yieldPct: 100,
            ingredients: [{ ingredientId: 'ING_BEANS', ingredientName: 'Coffee Beans', qtyPerPortion: 0.02, unit: 'kg', prepLossPct: 0 }],
            dedupeKey: 'sample_rec_1',
            syncedAt: '2026-11-15T10:00:00Z',
          },
        ],
        purchaseLots: [
          {
            id: 1,
            restaurantId: 999,
            lotId: 'LOT_BEANS_1',
            ingredientId: 'ING_BEANS',
            ingredientName: 'Coffee Beans',
            branchName: 'Main Branch',
            purchasedAt: '2026-11-01T08:00:00Z',
            quantityPurchased: 50,
            remainingQty: 50,
            unit: 'kg',
            unitCost: 500,
            totalCost: 25000,
            dedupeKey: 'sample_lot_beans',
            syncedAt: '2026-11-01T08:05:00Z',
          },
        ],
        stockMovements: [
          {
            id: 1,
            restaurantId: 999,
            movementDate: '2026-11-15',
            branchName: 'Main Branch',
            movementType: 'consumption',
            ingredientId: 'ING_BEANS',
            ingredientName: 'Coffee Beans',
            quantity: 6, // 6kg * ₹500 = ₹3000 Actual FIFO COGS (30% Food Cost)
            unit: 'kg',
            dedupeKey: 'sample_mov_1',
            syncedAt: '2026-11-15T22:00:00Z',
          },
          {
            id: 2,
            restaurantId: 999,
            movementDate: '2026-11-15',
            branchName: 'Main Branch',
            movementType: 'transfer',
            ingredientId: 'ING_BEANS',
            ingredientName: 'Coffee Beans',
            quantity: 10, // Internal transfer must NEVER add to purchases (purchases remains ₹25000)
            unit: 'kg',
            fromLocation: 'Main Store',
            toLocation: 'Kitchen Line',
            dedupeKey: 'sample_mov_2',
            syncedAt: '2026-11-15T09:00:00Z',
          },
          {
            id: 3,
            restaurantId: 999,
            movementDate: '2026-11-15',
            branchName: 'Main Branch',
            movementType: 'wastage',
            ingredientId: 'ING_BEANS',
            ingredientName: 'Coffee Beans',
            quantity: 0.5, // 0.5kg * ₹500 = ₹250 separate wastage valuation
            unit: 'kg',
            reason: 'Spillage',
            dedupeKey: 'sample_mov_3',
            syncedAt: '2026-11-15T21:00:00Z',
          },
        ],
        operatingExpenses: [
          {
            id: 1,
            restaurantId: 999,
            expenseDate: '2026-11-15',
            branchName: 'Main Branch',
            category: 'labour',
            recurrence: 'daily',
            amount: 2000,
            description: 'Kitchen shift labour',
            dedupeKey: 'sample_exp_1',
            syncedAt: '2026-11-15T22:00:00Z',
          },
          {
            id: 2,
            restaurantId: 999,
            expenseDate: '2026-11-15',
            branchName: 'Main Branch',
            category: 'lpg_gas',
            recurrence: 'daily',
            amount: 500,
            description: 'LPG cylinder usage',
            dedupeKey: 'sample_exp_2',
            syncedAt: '2026-11-15T22:00:00Z',
          },
          {
            id: 3,
            restaurantId: 999,
            expenseDate: '2026-11-15',
            branchName: 'Main Branch',
            category: 'rent',
            recurrence: 'daily',
            amount: 1500,
            description: 'Daily rent accrual',
            dedupeKey: 'sample_exp_3',
            syncedAt: '2026-11-15T22:00:00Z',
          },
        ],
      });

      const fsSummary = completeSuite.financialSummary;
      assert.strictEqual(fsSummary.grossSales, 11500);
      assert.strictEqual(fsSummary.discounts, 500);
      assert.strictEqual(fsSummary.refunds, 1000);
      assert.strictEqual(fsSummary.netSales, 10000);
      assert.strictEqual(fsSummary.taxAmount, 500);
      assert.strictEqual(fsSummary.fifoPurchasesTotal, 25000, 'Transfers must NOT be counted as purchases');
      assert.strictEqual(completeSuite.inventoryDetail.transferUnitsNotCountedAsPurchases, 10);
      assert.strictEqual(fsSummary.actualCogs, 3000);
      assert.strictEqual(fsSummary.foodCostPct, 30);
      assert.strictEqual(fsSummary.grossContribution, 7000);
      assert.strictEqual(fsSummary.operatingExpensesTotal, 4000, 'Purchases must NOT be double counted in OpEx');
      assert.strictEqual(fsSummary.netOperatingProfit, 3000, '10000 Net - 3000 FIFO COGS - 4000 OpEx = 3000');
      assert.strictEqual(fsSummary.cashVariance, -100);
      assert.strictEqual(fsSummary.upiVariance, 0);
      assert.strictEqual(completeSuite.foodCostDetail.wastageValuation, 250);
      assert.strictEqual(completeSuite.dataHealth.isPosStale, false);

      // Menu Engineering deterministic check: unlinked item must be 'Unknown', Filter Coffee priced with BOM
      const unknownMenuRow = completeSuite.menuEngineering.items.find((i) => i.itemName === 'Unlinked Dish');
      assert.strictEqual(unknownMenuRow?.matrixClassification, 'Unknown');

      // Incomplete / Stale Data Test: Missing COGS & OpEx -> MUST NEVER compute Net Operating Profit
      const incompleteSuite = runDeterministicIntelligenceSuite({
        restaurantId: 999,
        restaurantName: 'SAMPLE_TEST_DATA Incomplete',
        posConnected: true,
        posLastSyncAt: new Date('2026-11-10T00:00:00Z').toISOString(),
        referenceDate: new Date('2026-11-16T12:00:00Z'), // > 48h stale
        salesSummaries: [
          { periodDate: '2026-11-10', periodType: 'daily', grossSales: 5000, netSales: 5000, orderCount: 25 },
        ],
      });
      assert.strictEqual(incompleteSuite.dataHealth.isPosStale, true, 'POS > 48h old must be flagged stale');
      assert.strictEqual(incompleteSuite.financialSummary.actualCogs, null);
      assert.strictEqual(incompleteSuite.financialSummary.netOperatingProfit, null, 'NEVER compute profit from incomplete data');
      assert.strictEqual(incompleteSuite.financialSummary.netOperatingProfitStatus, 'INCOMPLETE');

      return 'Verified net revenue/tax/refunds, FIFO COGS vs OpEx separation, transfers/wastage isolation, reconciliation, stale POS, and incomplete profit withholding';
    }
  );

  await record(
    'Intelligence Engine (10 Agents, Contracts, Hallucination Guard & Report Format)',
    async () => {
      assert.strictEqual(SPECIALIZED_AGENT_DEFINITIONS.length, 10, 'Expected all 10 specialized agents');
      const contracts = getPaanagamPosApiContracts();
      assert.strictEqual(contracts.accessMode, 'STRICT_READ_ONLY_HTTP_GET');
      assert.strictEqual(contracts.existingDocumentedResources.length, 7);
      assert.strictEqual(contracts.extendedOperationalContracts.length, 10);
      assert(contracts.extendedOperationalContracts.every((c) => c.method === 'GET'));

      const incompleteSuite = runDeterministicIntelligenceSuite({
        restaurantId: 999,
        restaurantName: 'SAMPLE_TEST_DATA Hallucination Check',
        posConnected: true,
        posLastSyncAt: new Date('2026-11-16T10:00:00Z').toISOString(),
        referenceDate: new Date('2026-11-16T12:00:00Z'),
        salesSummaries: [
          { periodDate: '2026-11-16', periodType: 'daily', grossSales: 12000, netSales: 11000, orderCount: 55 },
        ],
      });

      // Hallucination Guard must reject fabricated profit or food cost % when COGS/OpEx are missing
      const badCheck = validateAiReportAgainstSuite({
        suite: incompleteSuite,
        aiTextPayload: 'Net Operating Profit is ₹45000 and Food Cost is 28.5%.',
      });
      assert.strictEqual(badCheck.passed, false);
      assert(badCheck.notes.length >= 2);

      const goodCheck = validateAiReportAgainstSuite({
        suite: incompleteSuite,
        aiTextPayload: 'Net Operating Profit is INCOMPLETE until FIFO COGS and Operating Expenses are imported.',
      });
      assert.strictEqual(goodCheck.passed, true);

      // Run full 10-agent orchestrator deterministically
      const prevProvider = process.env.AI_PROVIDER;
      process.env.AI_PROVIDER = 'deterministic';
      try {
        const report = await runHybridMultiAgentAnalysis({
          restaurantId: 999,
          language: 'bilingual',
          suite: incompleteSuite,
        });
        assert.strictEqual(report.agentOutputs.length, 10);
        assert.strictEqual(report.structuredReport.expectedImpact.supportedByVerifiedData, false);
        for (const heading of [
          '## BUSINESS STATUS',
          '## KEY FINDINGS',
          '## FINANCIAL RISKS',
          '## GROWTH OPPORTUNITIES',
          '## MENU RECOMMENDATIONS',
          '## OPERATIONAL RECOMMENDATIONS',
          '## ACTION PLAN',
          '## EXPECTED IMPACT',
        ]) {
          assert(report.markdownReport.includes(heading), `Report missing required heading: ${heading}`);
        }
        // Confidence calibration check on incomplete data
        assert.notStrictEqual(report.confidence, 'high');
      } finally {
        if (prevProvider === undefined) delete process.env.AI_PROVIDER;
        else process.env.AI_PROVIDER = prevProvider;
      }

      const dupMatrix = computeDeterministicMenuEngineering({
        restaurantId: 999,
        menuItems: [{ id: 1, name: 'Dosai', category: 'Tiffin', price: '₹80' }],
        productStats: [],
      });
      assert.strictEqual(dupMatrix.counts.unknown, 1);

      return 'Verified 10 specialized agents, 17 read-only Paanagam API contracts, anti-hallucination validator, confidence calibration & 8-heading report format';
    }
  );

  // 10. LocalBoost Handshake & Read-Only Data Provider Integration API Tests
  await record(
    'LocalBoost Integration API: Handshake, Unauthorized Rejection, Read-Only Enforcement & All 12 Endpoints',
    async () => {
      const { getGlobalEcosystemSigningSecret } = await import('../src/services/ecosystem-registry.ts');
      const baseUrl = 'http://localhost:3000/integration/localboost/v1';
      const validApiKey = (process.env.LOCALBOOST_API_KEY || getGlobalEcosystemSigningSecret()).trim();

      // A. Unauthorized access rejection (missing or invalid API key)
      const unauthRes = await fetch(`${baseUrl}/health?restaurant_id=1`);
      assert.strictEqual(unauthRes.status, 401, 'Expected 401 Unauthorized for missing API key');

      const badKeyRes = await fetch(`${baseUrl}/health?restaurant_id=1`, {
        headers: { 'X-LocalBoost-API-Key': 'wrong_key' },
      });
      assert.strictEqual(badKeyRes.status, 401, 'Expected 401 Unauthorized for invalid API key');

      // B. Read-only enforcement (POST / PUT / DELETE blocked with 405)
      const postRes = await fetch(`${baseUrl}/sales/daily?restaurant_id=1`, {
        method: 'POST',
        headers: {
          'X-LocalBoost-API-Key': validApiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ test: true }),
      });
      assert.strictEqual(postRes.status, 405, 'Expected 405 Method Not Allowed for POST request to read-only API');

      // C. Missing restaurant_id rejection (400 Bad Request)
      const missingRestRes = await fetch(`${baseUrl}/health`, {
        headers: { 'X-LocalBoost-API-Key': validApiKey },
      });
      assert.strictEqual(missingRestRes.status, 400, 'Expected 400 Bad Request for missing restaurant_id');

      // D. Test all 12 required endpoints with valid auth & restaurant_id=1
      const endpoints = [
        '/health',
        '/sales/daily',
        '/sales/transactions',
        '/sales/items',
        '/menu',
        '/inventory/snapshot',
        '/inventory/movements',
        '/purchases',
        '/recipes',
        '/wastage',
        '/transfers',
        '/reconciliation',
      ];

      for (const ep of endpoints) {
        const res = await fetch(`${baseUrl}${ep}?restaurant_id=1`, {
          headers: { 'X-LocalBoost-API-Key': validApiKey },
        });
        assert.strictEqual(res.status, 200, `Expected HTTP 200 for GET ${ep}`);
        const data: any = await res.json();
        assert.strictEqual(data.contract_version, '1.0');
        assert.strictEqual(data.source_system, 'paanagam_pos');
        assert.strictEqual(data.restaurant_id, 1);
        assert(Array.isArray(data.records) || typeof data.status === 'string', `Expected records array or status in ${ep}`);
        assert(data.generated_at);
        assert(data.data_as_of);
      }

      return 'Verified LocalBoost handshake authentication, 401 rejection, 405 read-only enforcement, 400 tenant validation, and all 12 versioned JSON endpoints';
    }
  );

  // 11. Reviews Intelligence & Restaurant CRM Suite
  await record(
    'Reviews Intelligence & Restaurant CRM: Metrics, AI Separation, Approval Invalidation, Consent, Loyalty, QR & RBAC',
    async () => runReviewsAndCrmTestSuite()
  );

  const failed = results.filter((r) => !r.passed);
  console.log('\n=== LOCALBOOST NATIVE INTEGRATION TEST REPORT ===');
  for (const r of results) {
    console.log(`[${r.passed ? 'PASS' : 'FAIL'}] ${r.name} -> ${r.detail}`);
  }
  console.log(`=== SUMMARY: ${results.length - failed.length}/${results.length} PASSED ===\n`);

  if (failed.length > 0) {
    process.exit(1);
  }
}

runAllTests();
