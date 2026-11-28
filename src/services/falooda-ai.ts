import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, Type } from '@google/genai';
import { FALOODA_PRODUCTS_SEED, type FaloodaProductDef } from './falooda-catalog.ts';

const GEMINI_FALOODA_MODEL = 'gemini-4-hydrogen';
const VALID_SKUS = new Set(FALOODA_PRODUCTS_SEED.map((p) => p.sku));
const ASSETS_DIR = path.resolve(process.cwd(), 'public', 'assets', 'falooda');

const VISUAL_QA_LIMITATIONS_DISCLAIMER =
  'Visual AI inspection evaluates visible glass presentation, layering, colour, ice cream placement, and garnishing only. It cannot measure exact ingredient weights, microbial safety, temperature, or undeclared allergens. Manager approval is required for final QA sign-off.';

const BUSINESS_AI_PREDICTION_DISCLAIMER =
  'AI forecasts and recommendations are statistical predictions derived from recorded Falooda POS sales, production yields, wastage, and stock records. They are not guaranteed outcomes and never modify live selling prices automatically.';

function createGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Core POS billing, recipes, and inventory continue working normally without AI.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface FaloodaVisualInspectionResult {
  recommendation: 'PASS' | 'REVIEW' | 'RETAKE';
  glassAppearance: string;
  layering: string;
  flavourColour: string;
  iceCreamPlacement: string;
  garnishing: string;
  visibleDefects: string[];
  summary: string;
  modelUsed: string;
  disclaimer: string;
}

export async function inspectPreparedFaloodaImageWithGemini(params: {
  product: FaloodaProductDef;
  capturedImageBase64: string;
  capturedMimeType: string;
}): Promise<FaloodaVisualInspectionResult> {
  if (!VALID_SKUS.has(params.product.sku)) {
    throw new Error(`Invalid Falooda SKU: ${params.product.sku}`);
  }

  const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const cleanMime = params.capturedMimeType.trim().toLowerCase();
  if (!allowedMimes.has(cleanMime)) {
    throw new Error('Captured photo must be a valid JPEG, PNG, or WebP image.');
  }

  const cleanBase64 = params.capturedImageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim();
  if (!cleanBase64 || cleanBase64.length < 100) {
    throw new Error('Captured photo data is empty or invalid.');
  }

  // Strictly confine reference image lookup inside public/assets/falooda
  const refFilename = `${params.product.sku}.webp`;
  const refPath = path.resolve(ASSETS_DIR, refFilename);
  if (!refPath.startsWith(ASSETS_DIR + path.sep) || !fs.existsSync(refPath)) {
    throw new Error(`Reference image for ${params.product.sku} is missing.`);
  }
  const refBase64 = fs.readFileSync(refPath).toString('base64');

  const ai = createGeminiClient();

  const prompt = [
    `You are a café quality-assurance inspector for Paanagam Café.`,
    `Compare IMAGE 1 (Official Reference Standard for ${params.product.sku} — ${params.product.name} / ${params.product.tamilName}) with IMAGE 2 (Prepared customer serving photo).`,
    `Standard garnishing expected: ${params.product.garnishingEn}.`,
    `Serving glass standard: ${params.product.servingSizeLabel}.`,
    `Evaluate ONLY visible presentation attributes:`,
    `1. Glass appearance (clean rim, tall glass presentation, no spills or smudges)`,
    `2. Layering (visible bottom syrup/pulp, sev, sabja, chilled milk separation)`,
    `3. Flavour colour consistency against reference`,
    `4. Ice cream / kulfi scoop placement on top`,
    `5. Garnishing completeness (nuts, fruits, tutti frutti, choco chips, rose petals, cherry as applicable)`,
    `6. Visible defects (missing scoop, messy glass rim, blurry/unusable photo, wrong flavour colour, overflowing)`,
    `STRICT RULES:`,
    `- NEVER claim or guess exact gram weights, microbial safety, temperature, or allergen safety.`,
    `- Return recommendation = "RETAKE" if Image 2 is blurry, dark, cropped badly, or does not clearly show a prepared Falooda glass.`,
    `- Return recommendation = "PASS" if visible presentation closely matches the reference standard with no major defects.`,
    `- Return recommendation = "REVIEW" if minor-to-moderate visual deviations exist that require the Manager's final decision.`,
  ].join('\n');

  const response = await ai.models.generateContent({
    model: GEMINI_FALOODA_MODEL,
    contents: [
      {
        role: 'user',
        parts: [
          { text: 'IMAGE 1 — Official Paanagam Reference Standard:' },
          { inlineData: { mimeType: 'image/webp', data: refBase64 } },
          { text: 'IMAGE 2 — Prepared Falooda Photo for QA Comparison:' },
          { inlineData: { mimeType: cleanMime, data: cleanBase64 } },
          { text: prompt },
        ],
      },
    ],
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          recommendation: {
            type: Type.STRING,
            description: 'Must be exactly PASS, REVIEW, or RETAKE',
          },
          glassAppearance: { type: Type.STRING },
          layering: { type: Type.STRING },
          flavourColour: { type: Type.STRING },
          iceCreamPlacement: { type: Type.STRING },
          garnishing: { type: Type.STRING },
          visibleDefects: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          summary: { type: Type.STRING },
        },
        required: [
          'recommendation',
          'glassAppearance',
          'layering',
          'flavourColour',
          'iceCreamPlacement',
          'garnishing',
          'visibleDefects',
          'summary',
        ],
      },
    },
  });

  const text = (response.text || '').trim();
  if (!text) {
    throw new Error('Gemini visual inspection returned an empty response.');
  }

  const parsed = JSON.parse(text);
  const rawRec = String(parsed.recommendation || 'REVIEW').toUpperCase();
  const recommendation: 'PASS' | 'REVIEW' | 'RETAKE' =
    rawRec === 'PASS' || rawRec === 'RETAKE' ? rawRec : 'REVIEW';

  return {
    recommendation,
    glassAppearance: String(parsed.glassAppearance || 'Not assessed'),
    layering: String(parsed.layering || 'Not assessed'),
    flavourColour: String(parsed.flavourColour || 'Not assessed'),
    iceCreamPlacement: String(parsed.iceCreamPlacement || 'Not assessed'),
    garnishing: String(parsed.garnishing || 'Not assessed'),
    visibleDefects: Array.isArray(parsed.visibleDefects)
      ? parsed.visibleDefects.map((d: unknown) => String(d)).filter(Boolean)
      : [],
    summary: String(parsed.summary || 'Visual check completed; await manager confirmation.'),
    modelUsed: GEMINI_FALOODA_MODEL,
    disclaimer: VISUAL_QA_LIMITATIONS_DISCLAIMER,
  };
}

export interface FaloodaBusinessAnalysisResult {
  isAiPrediction: true;
  generatedAt: string;
  modelUsed: string;
  disclaimer: string;
  executiveSummary: string;
  dailySalesForecast: string;
  batchProductionPlan: string[];
  purchasePlanningAlerts: string[];
  expiryRiskAlerts: string[];
  wastageAnalysis: string;
  foodCostAndMarginAlerts: string[];
  bestSellingFlavours: string[];
  seasonalDemandOutlook: string;
  promotionalCombos: Array<{
    title: string;
    detail: string;
    targetSegment: string;
  }>;
}

export async function generateFaloodaBusinessAnalysisWithGemini(params: {
  restaurantName: string;
  outletName: string;
  targetFoodCostPct: number;
  reportSnapshot: unknown;
  costingRows: unknown;
  recentProductionBatches: unknown;
}): Promise<FaloodaBusinessAnalysisResult> {
  const ai = createGeminiClient();

  const prompt = [
    `You are a café operations & food-costing analyst for ${params.restaurantName} (${params.outletName}).`,
    `Analyze the REAL recorded Falooda POS data below (target food cost: ${params.targetFoodCostPct}%).`,
    `If orders or purchase rates are sparse or zero, explicitly state what operational data is missing instead of inventing historical figures.`,
    `Provide concrete, concise operational guidance covering all 10 areas:`,
    `1. Daily sales forecasting (clearly marked as prediction)`,
    `2. Batch production planning (SF-SEV, SF-SABJA, SF-KESAR-MILK, fruit & nut prep)`,
    `3. Purchase planning alerts (from low-stock & reorder deficits)`,
    `4. Expiry risk alerts (highlighting same-day disposal batches and soon-expiring lots)`,
    `5. Wastage analysis (from actual wastage ledger & reconciliation variances)`,
    `6. Ingredient food cost increase & low-margin SKU alerts (never auto-change selling prices; only advise)`,
    `7. Best-selling flavours analysis`,
    `8. Seasonal demand outlook (Tamil Nadu warm-climate / festival demand patterns)`,
    `9. Promotional combos (3 practical café combos with target segment)`,
    `10. Executive summary`,
    ``,
    `REAL PERFORMANCE SNAPSHOT:`,
    JSON.stringify(params.reportSnapshot).slice(0, 12000),
    ``,
    `CURRENT SKU COSTING & AVAILABILITY:`,
    JSON.stringify(params.costingRows).slice(0, 8000),
    ``,
    `RECENT SEMI-FINISHED PRODUCTION BATCHES:`,
    JSON.stringify(params.recentProductionBatches).slice(0, 6000),
  ].join('\n');

  const response = await ai.models.generateContent({
    model: GEMINI_FALOODA_MODEL,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          executiveSummary: { type: Type.STRING },
          dailySalesForecast: { type: Type.STRING },
          batchProductionPlan: { type: Type.ARRAY, items: { type: Type.STRING } },
          purchasePlanningAlerts: { type: Type.ARRAY, items: { type: Type.STRING } },
          expiryRiskAlerts: { type: Type.ARRAY, items: { type: Type.STRING } },
          wastageAnalysis: { type: Type.STRING },
          foodCostAndMarginAlerts: { type: Type.ARRAY, items: { type: Type.STRING } },
          bestSellingFlavours: { type: Type.ARRAY, items: { type: Type.STRING } },
          seasonalDemandOutlook: { type: Type.STRING },
          promotionalCombos: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                detail: { type: Type.STRING },
                targetSegment: { type: Type.STRING },
              },
              required: ['title', 'detail', 'targetSegment'],
            },
          },
        },
        required: [
          'executiveSummary',
          'dailySalesForecast',
          'batchProductionPlan',
          'purchasePlanningAlerts',
          'expiryRiskAlerts',
          'wastageAnalysis',
          'foodCostAndMarginAlerts',
          'bestSellingFlavours',
          'seasonalDemandOutlook',
          'promotionalCombos',
        ],
      },
    },
  });

  const text = (response.text || '').trim();
  if (!text) {
    throw new Error('Gemini business analysis returned an empty response.');
  }

  const parsed = JSON.parse(text);

  return {
    isAiPrediction: true,
    generatedAt: new Date().toISOString(),
    modelUsed: GEMINI_FALOODA_MODEL,
    disclaimer: BUSINESS_AI_PREDICTION_DISCLAIMER,
    executiveSummary: String(parsed.executiveSummary || ''),
    dailySalesForecast: String(parsed.dailySalesForecast || ''),
    batchProductionPlan: Array.isArray(parsed.batchProductionPlan)
      ? parsed.batchProductionPlan.map(String)
      : [],
    purchasePlanningAlerts: Array.isArray(parsed.purchasePlanningAlerts)
      ? parsed.purchasePlanningAlerts.map(String)
      : [],
    expiryRiskAlerts: Array.isArray(parsed.expiryRiskAlerts)
      ? parsed.expiryRiskAlerts.map(String)
      : [],
    wastageAnalysis: String(parsed.wastageAnalysis || ''),
    foodCostAndMarginAlerts: Array.isArray(parsed.foodCostAndMarginAlerts)
      ? parsed.foodCostAndMarginAlerts.map(String)
      : [],
    bestSellingFlavours: Array.isArray(parsed.bestSellingFlavours)
      ? parsed.bestSellingFlavours.map(String)
      : [],
    seasonalDemandOutlook: String(parsed.seasonalDemandOutlook || ''),
    promotionalCombos: Array.isArray(parsed.promotionalCombos)
      ? parsed.promotionalCombos.map((c: any) => ({
          title: String(c?.title || 'Falooda Combo'),
          detail: String(c?.detail || ''),
          targetSegment: String(c?.targetSegment || 'Walk-in Guests'),
        }))
      : [],
  };
}
