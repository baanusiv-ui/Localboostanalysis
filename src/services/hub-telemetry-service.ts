import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { verifyAppRequest } from '../lib/pos-handshake.ts';
import { queryAuthoritativeAppCollection } from './ecosystem-registry.ts';

export interface PosTelemetryUpdateEnvelope {
  version: string | number;
  analysisType: 'sales_summary' | 'profitability' | 'inventory_audit' | 'customer_metrics' | 'operational_health' | string;
  restaurantId: number;
  branchId?: string;
  timestamp: string;
  idempotencyKey: string;
  updateId?: string;
  metrics: {
    netSalesInr?: number;
    totalOrders?: number;
    averageOrderValueInr?: number;
    foodCostPercent?: number;
    grossMarginPercent?: number;
    wastageValueInr?: number;
    activeCustomersCount?: number;
    inventoryTurnoverRate?: number;
    [key: string]: unknown;
  };
  breakdown?: Record<string, unknown>;
  recommendations?: Array<Record<string, unknown>>;
}

export interface HubTelemetryAckResult {
  ok: boolean;
  statusCode: number;
  ackId: string;
  analysisType: string;
  version: string | number;
  duplicate: boolean;
  processedAt: string;
  geminiInsightsGenerated: boolean;
  error?: string;
}

// In-memory telemetry cache (zero persistence of duplicate POS business payloads in Intelligence DB)
const inMemoryTelemetryState = new Map<number, {
  lastUpdatedIso: string;
  latestUpdate: PosTelemetryUpdateEnvelope;
  historyCount: number;
  geminiRecommendations: string[];
}>();

const processedTelemetryIds = new Set<string>();

/**
 * Validates POS telemetry update schema.
 */
export function validatePosTelemetryEnvelope(raw: unknown): { valid: boolean; error?: string } {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Telemetry payload must be a JSON object.' };
  }
  const env = raw as Record<string, unknown>;
  if (!env.version) return { valid: false, error: 'Missing required field: version.' };
  if (!env.analysisType) return { valid: false, error: 'Missing required field: analysisType.' };
  if (!env.restaurantId || typeof env.restaurantId !== 'number') {
    return { valid: false, error: 'Missing or invalid restaurantId.' };
  }
  if (!env.timestamp) return { valid: false, error: 'Missing required field: timestamp.' };
  if (!env.idempotencyKey && !env.updateId) {
    return { valid: false, error: 'Missing required field: idempotencyKey or updateId.' };
  }
  if (!env.metrics || typeof env.metrics !== 'object') {
    return { valid: false, error: 'Missing or invalid metrics object.' };
  }
  return { valid: true };
}

/**
 * Processes incoming versioned POS analysis telemetry updates in memory,
 * prevents duplicates, generates optional Gemini intelligence insights, and acknowledges.
 */
export async function processHubTelemetryUpdate(params: {
  rawEnvelope: unknown;
  headers: Record<string, string | string[] | undefined>;
  method: string;
  path: string;
  useGemini?: boolean;
}): Promise<HubTelemetryAckResult> {
  const auth = verifyAppRequest({
    headers: params.headers,
    method: params.method,
    path: params.path,
    body: params.rawEnvelope,
  });

  if (!auth.valid) {
    return {
      ok: false,
      statusCode: auth.statusCode,
      ackId: '',
      analysisType: 'unknown',
      version: '0',
      duplicate: false,
      processedAt: new Date().toISOString(),
      geminiInsightsGenerated: false,
      error: auth.reason,
    };
  }

  const validation = validatePosTelemetryEnvelope(params.rawEnvelope);
  if (!validation.valid) {
    return {
      ok: false,
      statusCode: 400,
      ackId: '',
      analysisType: String((params.rawEnvelope as any)?.analysisType || 'unknown'),
      version: String((params.rawEnvelope as any)?.version || '0'),
      duplicate: false,
      processedAt: new Date().toISOString(),
      geminiInsightsGenerated: false,
      error: validation.error,
    };
  }

  const env = params.rawEnvelope as PosTelemetryUpdateEnvelope;
  const updateKey = String(env.idempotencyKey || env.updateId);
  const duplicate = processedTelemetryIds.has(updateKey);

  const processedAt = new Date().toISOString();
  const ackId = `ack_hub_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  if (duplicate) {
    return {
      ok: true,
      statusCode: 200,
      ackId,
      analysisType: env.analysisType,
      version: env.version,
      duplicate: true,
      processedAt,
      geminiInsightsGenerated: false,
    };
  }

  processedTelemetryIds.add(updateKey);
  if (processedTelemetryIds.size > 2000) {
    const firstIt = processedTelemetryIds.values().next().value;
    if (firstIt) processedTelemetryIds.delete(firstIt);
  }

  // Generate Gemini business recommendations & profitability forecasting if enabled
  let geminiInsightsGenerated = false;
  const geminiRecommendations: string[] = [];
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();

  if (params.useGemini !== false && apiKey) {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const prompt = `Analyze Paanagam Café POS telemetry update (${env.analysisType}, version ${env.version}):
Net Sales: ₹${env.metrics.netSalesInr || 0}
Total Orders: ${env.metrics.totalOrders || 0}
AOV: ₹${env.metrics.averageOrderValueInr || 0}
Food Cost %: ${env.metrics.foodCostPercent || 0}%
Gross Margin %: ${env.metrics.grossMarginPercent || 0}%
Provide 2 short, actionable operational recommendations in English and Tamil for Valayapatty highway commuter café.`;

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
      });
      const text = response.text?.trim();
      if (text) {
        geminiRecommendations.push(text);
        geminiInsightsGenerated = true;
      }
    } catch {
      // Graceful fallback to deterministic metrics
    }
  }

  if (geminiRecommendations.length === 0) {
    geminiRecommendations.push(
      `POS telemetry v${env.version} (${env.analysisType}) received successfully. Net Sales: ₹${env.metrics.netSalesInr || 0}. Operational dashboards updated in memory.`
    );
  }

  // Store strictly in-memory (zero duplicate DB record persistence)
  const existing = inMemoryTelemetryState.get(env.restaurantId);
  inMemoryTelemetryState.set(env.restaurantId, {
    lastUpdatedIso: processedAt,
    latestUpdate: env,
    historyCount: (existing?.historyCount || 0) + 1,
    geminiRecommendations,
  });

  return {
    ok: true,
    statusCode: 200,
    ackId,
    analysisType: env.analysisType,
    version: env.version,
    duplicate: false,
    processedAt,
    geminiInsightsGenerated,
  };
}

/**
 * Retrieves the latest in-memory telemetry state for dashboard rendering on demand.
 */
export function getInMemoryHubTelemetryState(restaurantId: number) {
  return inMemoryTelemetryState.get(restaurantId) || null;
}

/**
 * Handles /api/hub/exchange requests for secure on-demand data exchange and POS querying.
 */
export async function handleHubExchangeRequest(params: {
  rawBody: unknown;
  headers: Record<string, string | string[] | undefined>;
  method: string;
  path: string;
}): Promise<{ ok: boolean; statusCode: number; responseData: Record<string, unknown> }> {
  const auth = verifyAppRequest({
    headers: params.headers,
    method: params.method,
    path: params.path,
    body: params.rawBody,
  });

  if (!auth.valid) {
    return {
      ok: false,
      statusCode: auth.statusCode,
      responseData: { ok: false, error: auth.reason },
    };
  }

  const body = (params.rawBody as Record<string, unknown>) || {};
  const action = String(body.action || 'query_state');
  const restaurantId = Number(body.restaurantId || 1);

  if (action === 'query_state' || action === 'get_dashboard_telemetry') {
    const telemetry = getInMemoryHubTelemetryState(restaurantId);
    return {
      ok: true,
      statusCode: 200,
      responseData: {
        ok: true,
        action,
        restaurantId,
        telemetryState: telemetry,
        exchangedAt: new Date().toISOString(),
      },
    };
  }

  if (action === 'query_authoritative_pos') {
    const collectionPath = String(body.collectionPath || 'posDailySummaries');
    const posRes = await queryAuthoritativeAppCollection({
      appKey: 'pos',
      collectionPath,
    });
    return {
      ok: posRes.ok,
      statusCode: posRes.ok ? 200 : 502,
      responseData: {
        ok: posRes.ok,
        status: posRes.status,
        records: posRes.records,
        error: posRes.error,
      },
    };
  }

  return {
    ok: true,
    statusCode: 200,
    responseData: {
      ok: true,
      action,
      message: 'Hub exchange action acknowledged successfully.',
      exchangedAt: new Date().toISOString(),
    },
  };
}
