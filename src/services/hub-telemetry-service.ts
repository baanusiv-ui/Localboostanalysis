import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { executeAIRouterCompletion, shouldUseAIRouterForText } from './airouter-provider.ts';
import { verifyAppRequestAsync } from '../lib/pos-handshake.ts';
import {
  queryAuthoritativeAppCollection,
  recordTransferTelemetry,
} from './ecosystem-registry.ts';

/**
 * All 18 authoritative POS datasets supported by Paanagam Intelligence (Phase 5).
 * Stored strictly in memory for live dashboard analysis — NEVER duplicated in Intelligence Firestore or disk backups.
 */
export const SUPPORTED_POS_DATASETS = [
  'sales',
  'gst',
  'refunds',
  'discounts',
  'product_performance',
  'cash_upi_reconciliation',
  'fifo_purchases',
  'inventory',
  'wastage',
  'labour',
  'lpg',
  'electricity',
  'operating_expenses',
  'food_cost',
  'profitability',
  'customer_visit_frequency',
  'loyalty_activity',
  'shift_closing',
] as const;

export type PosDatasetKey = (typeof SUPPORTED_POS_DATASETS)[number];

const DATASET_ALIASES: Record<string, PosDatasetKey> = {
  sales_summary: 'sales',
  sales: 'sales',
  gst: 'gst',
  tax: 'gst',
  refunds: 'refunds',
  discounts: 'discounts',
  product_performance: 'product_performance',
  products: 'product_performance',
  cash_upi_reconciliation: 'cash_upi_reconciliation',
  payment_reconciliation: 'cash_upi_reconciliation',
  fifo_purchases: 'fifo_purchases',
  purchases: 'fifo_purchases',
  inventory: 'inventory',
  inventory_audit: 'inventory',
  wastage: 'wastage',
  labour: 'labour',
  labor: 'labour',
  lpg: 'lpg',
  electricity: 'electricity',
  operating_expenses: 'operating_expenses',
  expenses: 'operating_expenses',
  food_cost: 'food_cost',
  profitability: 'profitability',
  customer_visit_frequency: 'customer_visit_frequency',
  customer_metrics: 'customer_visit_frequency',
  loyalty_activity: 'loyalty_activity',
  loyalty: 'loyalty_activity',
  shift_closing: 'shift_closing',
  operational_health: 'shift_closing',
};

export function normalizePosDatasetKey(raw: string | undefined | null): PosDatasetKey | null {
  const key = String(raw || '').trim().toLowerCase();
  if (!key) return null;
  return DATASET_ALIASES[key] || null;
}

export interface PosTelemetryUpdateEnvelope {
  version: string | number;
  analysisType: PosDatasetKey | 'sales_summary' | 'inventory_audit' | 'customer_metrics' | 'operational_health' | string;
  dataset?: PosDatasetKey | string;
  restaurantId: number;
  branchId?: string;
  timestamp: string;
  idempotencyKey: string;
  updateId?: string;
  metrics: {
    netSalesInr?: number;
    grossSalesInr?: number;
    gstCollectedInr?: number;
    refundsInr?: number;
    discountsInr?: number;
    totalOrders?: number;
    averageOrderValueInr?: number;
    foodCostPercent?: number;
    grossMarginPercent?: number;
    netProfitInr?: number;
    wastageValueInr?: number;
    labourCostInr?: number;
    lpgCostInr?: number;
    electricityCostInr?: number;
    operatingExpensesInr?: number;
    cashVarianceInr?: number;
    upiReconciledInr?: number;
    activeCustomersCount?: number;
    inventoryTurnoverRate?: number;
    [key: string]: unknown;
  };
  records?: Array<Record<string, unknown>>;
  breakdown?: Record<string, unknown>;
  recommendations?: Array<Record<string, unknown>>;
}

export interface HubTelemetryAckResult {
  ok: boolean;
  statusCode: number;
  ackId: string;
  analysisType: string;
  dataset: PosDatasetKey | string;
  version: string | number;
  duplicate: boolean;
  processedAt: string;
  geminiInsightsGenerated: boolean;
  payloadPersistedToDisk: false;
  error?: string;
}

export interface DatasetEntryInMemory {
  ackId: string;
  idempotencyKey: string;
  version: string | number;
  dataset: PosDatasetKey;
  timestamp: string;
  processedAt: string;
  metrics: PosTelemetryUpdateEnvelope['metrics'];
  records: Array<Record<string, unknown>>;
  breakdown?: Record<string, unknown>;
}

// ============================================================================
// Persistent Metadata-Only Idempotency Ledger (ZERO business payloads on disk)
// ============================================================================

interface TelemetryIdempotencyMetaFile {
  version: 1;
  keys: Record<
    string,
    {
      ackId: string;
      dataset: string;
      version: string | number;
      processedAt: string;
    }
  >;
}

const DEFAULT_IDEMPOTENCY_PATH = path.resolve(process.cwd(), '.data', 'telemetry-idempotency-meta.json');
let activeIdempotencyPath = DEFAULT_IDEMPOTENCY_PATH;
let idempotencyMetaCache: TelemetryIdempotencyMetaFile | null = null;

export function setTelemetryIdempotencyPathForTest(customPath: string | null): void {
  activeIdempotencyPath = customPath || DEFAULT_IDEMPOTENCY_PATH;
  idempotencyMetaCache = null;
}

export function resetTelemetryStateForTest(): void {
  inMemoryTelemetryState.clear();
  inMemoryDatasetStore.clear();
  idempotencyMetaCache = { version: 1, keys: {} };
  saveIdempotencyMeta(idempotencyMetaCache);
}

function loadIdempotencyMeta(): TelemetryIdempotencyMetaFile {
  if (idempotencyMetaCache) return idempotencyMetaCache;
  try {
    if (fs.existsSync(activeIdempotencyPath)) {
      const parsed = JSON.parse(fs.readFileSync(activeIdempotencyPath, 'utf8'));
      if (parsed && parsed.version === 1 && parsed.keys && typeof parsed.keys === 'object') {
        idempotencyMetaCache = parsed;
        return idempotencyMetaCache!;
      }
    }
  } catch {
    // Re-initialize cleanly
  }
  idempotencyMetaCache = { version: 1, keys: {} };
  return idempotencyMetaCache;
}

function saveIdempotencyMeta(meta: TelemetryIdempotencyMetaFile): void {
  idempotencyMetaCache = meta;
  const entries = Object.entries(meta.keys);
  if (entries.length > 5000) {
    // Prune oldest metadata entries (never contains business payloads)
    meta.keys = Object.fromEntries(entries.slice(entries.length - 5000));
  }
  try {
    const dir = path.dirname(activeIdempotencyPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(activeIdempotencyPath, JSON.stringify(meta, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal on read-only serverless filesystems
  }
}

// ============================================================================
// In-Memory Telemetry Cache (Zero Persistence of POS Business Data)
// ============================================================================

const inMemoryTelemetryState = new Map<
  number,
  {
    lastUpdatedIso: string;
    latestUpdate: PosTelemetryUpdateEnvelope;
    historyCount: number;
    geminiRecommendations: string[];
    datasetsReceived: PosDatasetKey[];
  }
>();

const inMemoryDatasetStore = new Map<number, Map<PosDatasetKey, DatasetEntryInMemory[]>>();

/**
 * Validates POS telemetry update schema.
 */
export function validatePosTelemetryEnvelope(raw: unknown): { valid: boolean; error?: string } {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Telemetry payload must be a JSON object.' };
  }
  const env = raw as Record<string, unknown>;
  if (env.version === undefined || env.version === null || String(env.version).trim() === '') {
    return { valid: false, error: 'Missing required field: version.' };
  }
  if (!env.analysisType && !env.dataset) {
    return { valid: false, error: 'Missing required field: analysisType or dataset.' };
  }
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
 * prevents duplicates via persistent metadata-only idempotency ledger,
 * generates optional Gemini 4 Hydrogen insights, and returns a durable acknowledgment.
 */
export async function processHubTelemetryUpdate(params: {
  rawEnvelope: unknown;
  headers: Record<string, string | string[] | undefined>;
  method: string;
  path: string;
  useGemini?: boolean;
}): Promise<HubTelemetryAckResult> {
  const auth = await verifyAppRequestAsync({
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
      dataset: 'unknown',
      version: '0',
      duplicate: false,
      processedAt: new Date().toISOString(),
      geminiInsightsGenerated: false,
      payloadPersistedToDisk: false,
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
      dataset: String((params.rawEnvelope as any)?.dataset || 'unknown'),
      version: String((params.rawEnvelope as any)?.version || '0'),
      duplicate: false,
      processedAt: new Date().toISOString(),
      geminiInsightsGenerated: false,
      payloadPersistedToDisk: false,
      error: validation.error,
    };
  }

  const env = params.rawEnvelope as PosTelemetryUpdateEnvelope;
  const resolvedDataset: PosDatasetKey =
    normalizePosDatasetKey(env.dataset || env.analysisType) || 'sales';
  const updateKey = String(env.idempotencyKey || env.updateId).trim();

  const meta = loadIdempotencyMeta();
  const prior = meta.keys[updateKey];
  const processedAt = new Date().toISOString();

  if (prior) {
    return {
      ok: true,
      statusCode: 200,
      ackId: prior.ackId,
      analysisType: env.analysisType || resolvedDataset,
      dataset: resolvedDataset,
      version: env.version,
      duplicate: true,
      processedAt: prior.processedAt,
      geminiInsightsGenerated: false,
      payloadPersistedToDisk: false,
    };
  }

  const ackId = `ack_hub_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  meta.keys[updateKey] = {
    ackId,
    dataset: resolvedDataset,
    version: env.version,
    processedAt,
  };
  saveIdempotencyMeta(meta);

  // Generate AI business recommendations
  let geminiInsightsGenerated = false;
  const geminiRecommendations: string[] = [];
  const useAIRouter = shouldUseAIRouterForText();
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  const modelName = (process.env.GEMINI_MODEL || 'gemini-4-hydrogen').trim() || 'gemini-4-hydrogen';

  if (params.useGemini !== false && (useAIRouter || apiKey)) {
    try {
      const prompt = `Analyze Paanagam Café POS telemetry update (${resolvedDataset}, version ${env.version}):
Net Sales: ₹${env.metrics.netSalesInr || 0}
Total Orders: ${env.metrics.totalOrders || 0}
AOV: ₹${env.metrics.averageOrderValueInr || 0}
Food Cost %: ${env.metrics.foodCostPercent || 0}%
Gross Margin %: ${env.metrics.grossMarginPercent || 0}%
Wastage: ₹${env.metrics.wastageValueInr || 0}
Provide 2 short, actionable operational recommendations in English and Tamil for Valayapatty highway commuter café.`;

      let text = '';
      if (useAIRouter) {
        const routerRes = await executeAIRouterCompletion({
          systemPrompt: 'You are a concise hospitality POS analyst for Paanagam Café.',
          userPrompt: prompt,
          temperature: 0.3,
          maxTokens: 350,
        });
        text = routerRes.text.trim();
      } else {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        const response = await ai.models.generateContent({
          model: modelName,
          contents: prompt,
        });
        text = (response.text || '').trim();
      }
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
      `POS telemetry v${env.version} (${resolvedDataset}) synchronized in memory. Net Sales: ₹${env.metrics.netSalesInr || 0}.`
    );
  }

  // Store strictly in-memory indexed by restaurantId + dataset (zero DB duplication)
  let restMap = inMemoryDatasetStore.get(env.restaurantId);
  if (!restMap) {
    restMap = new Map<PosDatasetKey, DatasetEntryInMemory[]>();
    inMemoryDatasetStore.set(env.restaurantId, restMap);
  }
  const datasetList = restMap.get(resolvedDataset) || [];
  datasetList.unshift({
    ackId,
    idempotencyKey: updateKey,
    version: env.version,
    dataset: resolvedDataset,
    timestamp: env.timestamp,
    processedAt,
    metrics: env.metrics,
    records: Array.isArray(env.records) ? env.records : [],
    breakdown: env.breakdown,
  });
  restMap.set(resolvedDataset, datasetList);

  const existing = inMemoryTelemetryState.get(env.restaurantId);
  const datasetsSet = new Set<PosDatasetKey>(existing?.datasetsReceived || []);
  datasetsSet.add(resolvedDataset);

  inMemoryTelemetryState.set(env.restaurantId, {
    lastUpdatedIso: processedAt,
    latestUpdate: {
      ...env,
      analysisType: env.analysisType || resolvedDataset,
      dataset: resolvedDataset,
    },
    historyCount: (existing?.historyCount || 0) + 1,
    geminiRecommendations,
    datasetsReceived: Array.from(datasetsSet),
  });

  // Update ecosystem telemetry timestamp so POS truthfully reflects synchronized status
  recordTransferTelemetry({ appKey: 'pos', success: true });

  return {
    ok: true,
    statusCode: 200,
    ackId,
    analysisType: env.analysisType || resolvedDataset,
    dataset: resolvedDataset,
    version: env.version,
    duplicate: false,
    processedAt,
    geminiInsightsGenerated,
    payloadPersistedToDisk: false,
  };
}

/**
 * Retrieves paginated POS telemetry entries for any of the 18 supported datasets without silent truncation.
 */
export function getPaginatedPosTelemetryDataset(params: {
  restaurantId: number;
  dataset: string;
  page?: number;
  limit?: number;
  since?: string | null;
}): {
  ok: boolean;
  statusCode: number;
  dataset: PosDatasetKey | string;
  supportedDatasets: readonly PosDatasetKey[];
  page: number;
  limit: number;
  totalEntries: number;
  totalPages: number;
  hasMore: boolean;
  nextPage: number | null;
  entries: DatasetEntryInMemory[];
  truncated: false;
  error?: string;
} {
  const normalized = normalizePosDatasetKey(params.dataset);
  if (!normalized) {
    return {
      ok: false,
      statusCode: 400,
      dataset: params.dataset,
      supportedDatasets: SUPPORTED_POS_DATASETS,
      page: 1,
      limit: 50,
      totalEntries: 0,
      totalPages: 0,
      hasMore: false,
      nextPage: null,
      entries: [],
      truncated: false,
      error: `Unsupported POS dataset "${params.dataset}". Supported datasets: ${SUPPORTED_POS_DATASETS.join(', ')}`,
    };
  }

  const page = Math.max(1, Math.floor(Number(params.page) || 1));
  const limit = Math.max(1, Math.min(200, Math.floor(Number(params.limit) || 50)));
  const sinceMs = params.since ? Date.parse(params.since) : NaN;

  const restMap = inMemoryDatasetStore.get(params.restaurantId);
  let all = restMap?.get(normalized) || [];
  if (!Number.isNaN(sinceMs)) {
    all = all.filter((e) => Date.parse(e.processedAt) >= sinceMs || Date.parse(e.timestamp) >= sinceMs);
  }

  const totalEntries = all.length;
  const totalPages = totalEntries === 0 ? 0 : Math.ceil(totalEntries / limit);
  const start = (page - 1) * limit;
  const slice = all.slice(start, start + limit);
  const hasMore = start + slice.length < totalEntries;

  return {
    ok: true,
    statusCode: 200,
    dataset: normalized,
    supportedDatasets: SUPPORTED_POS_DATASETS,
    page,
    limit,
    totalEntries,
    totalPages,
    hasMore,
    nextPage: hasMore ? page + 1 : null,
    entries: slice,
    truncated: false,
  };
}

/**
 * Handles POST /api/intelligence/sync — accepts a batch of versioned POS dataset pushes
 * or returns current incremental sync cursors per dataset.
 */
export async function handleIntelligenceSyncRequest(params: {
  rawBody: unknown;
  headers: Record<string, string | string[] | undefined>;
  method: string;
  path: string;
  useGemini?: boolean;
}): Promise<{ ok: boolean; statusCode: number; data: Record<string, unknown> }> {
  const auth = await verifyAppRequestAsync({
    headers: params.headers,
    method: params.method,
    path: params.path,
    body: params.rawBody,
  });

  if (!auth.valid) {
    return {
      ok: false,
      statusCode: auth.statusCode,
      data: { ok: false, error: auth.reason },
    };
  }

  const body = (params.rawBody as Record<string, unknown>) || {};
  const restaurantId = Number(body.restaurantId || 1);
  const updates = Array.isArray(body.updates) ? body.updates : [];

  const results: HubTelemetryAckResult[] = [];
  for (const item of updates) {
    // Already authenticated at the batch boundary; ingest each update cleanly
    const validation = validatePosTelemetryEnvelope(item);
    if (!validation.valid) {
      results.push({
        ok: false,
        statusCode: 400,
        ackId: '',
        analysisType: String((item as any)?.analysisType || 'unknown'),
        dataset: String((item as any)?.dataset || 'unknown'),
        version: String((item as any)?.version || '0'),
        duplicate: false,
        processedAt: new Date().toISOString(),
        geminiInsightsGenerated: false,
        payloadPersistedToDisk: false,
        error: validation.error,
      });
      continue;
    }
    const env = item as PosTelemetryUpdateEnvelope;
    const resolvedDataset = normalizePosDatasetKey(env.dataset || env.analysisType) || 'sales';
    const updateKey = String(env.idempotencyKey || env.updateId).trim();
    const meta = loadIdempotencyMeta();
    const prior = meta.keys[updateKey];
    const processedAt = new Date().toISOString();

    if (prior) {
      results.push({
        ok: true,
        statusCode: 200,
        ackId: prior.ackId,
        analysisType: env.analysisType || resolvedDataset,
        dataset: resolvedDataset,
        version: env.version,
        duplicate: true,
        processedAt: prior.processedAt,
        geminiInsightsGenerated: false,
        payloadPersistedToDisk: false,
      });
      continue;
    }

    const ackId = `ack_sync_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    meta.keys[updateKey] = { ackId, dataset: resolvedDataset, version: env.version, processedAt };
    saveIdempotencyMeta(meta);

    let restMap = inMemoryDatasetStore.get(env.restaurantId);
    if (!restMap) {
      restMap = new Map<PosDatasetKey, DatasetEntryInMemory[]>();
      inMemoryDatasetStore.set(env.restaurantId, restMap);
    }
    const list = restMap.get(resolvedDataset) || [];
    list.unshift({
      ackId,
      idempotencyKey: updateKey,
      version: env.version,
      dataset: resolvedDataset,
      timestamp: env.timestamp,
      processedAt,
      metrics: env.metrics,
      records: Array.isArray(env.records) ? env.records : [],
      breakdown: env.breakdown,
    });
    restMap.set(resolvedDataset, list);

    const existing = inMemoryTelemetryState.get(env.restaurantId);
    const dsSet = new Set<PosDatasetKey>(existing?.datasetsReceived || []);
    dsSet.add(resolvedDataset);
    inMemoryTelemetryState.set(env.restaurantId, {
      lastUpdatedIso: processedAt,
      latestUpdate: { ...env, dataset: resolvedDataset, analysisType: env.analysisType || resolvedDataset },
      historyCount: (existing?.historyCount || 0) + 1,
      geminiRecommendations: existing?.geminiRecommendations || [],
      datasetsReceived: Array.from(dsSet),
    });

    results.push({
      ok: true,
      statusCode: 200,
      ackId,
      analysisType: env.analysisType || resolvedDataset,
      dataset: resolvedDataset,
      version: env.version,
      duplicate: false,
      processedAt,
      geminiInsightsGenerated: false,
      payloadPersistedToDisk: false,
    });
  }

  if (results.some((r) => r.ok && !r.duplicate)) {
    recordTransferTelemetry({ appKey: 'pos', success: true });
  }

  const restMap = inMemoryDatasetStore.get(restaurantId);
  const cursors: Record<string, { count: number; lastProcessedAt: string | null }> = {};
  for (const ds of SUPPORTED_POS_DATASETS) {
    const entries = restMap?.get(ds) || [];
    cursors[ds] = {
      count: entries.length,
      lastProcessedAt: entries[0]?.processedAt || null,
    };
  }

  return {
    ok: true,
    statusCode: 200,
    data: {
      ok: true,
      restaurantId,
      syncedAt: new Date().toISOString(),
      processedCount: results.filter((r) => r.ok && !r.duplicate).length,
      duplicateCount: results.filter((r) => r.duplicate).length,
      failedCount: results.filter((r) => !r.ok).length,
      results,
      supportedDatasets: SUPPORTED_POS_DATASETS,
      cursors,
      payloadPersistedToDisk: false,
    },
  };
}

/**
 * Retrieves the latest in-memory telemetry state for dashboard rendering on demand.
 */
export function getInMemoryHubTelemetryState(restaurantId: number) {
  const base = inMemoryTelemetryState.get(restaurantId) || null;
  const restMap = inMemoryDatasetStore.get(restaurantId);
  if (!base && !restMap) return null;
  const datasetCounts: Record<string, number> = {};
  for (const ds of SUPPORTED_POS_DATASETS) {
    datasetCounts[ds] = restMap?.get(ds)?.length || 0;
  }
  return {
    ...(base || {
      lastUpdatedIso: new Date().toISOString(),
      latestUpdate: null,
      historyCount: 0,
      geminiRecommendations: [],
      datasetsReceived: [],
    }),
    datasetCounts,
    supportedDatasets: SUPPORTED_POS_DATASETS,
  };
}

/**
 * Builds an on-demand JSON export snapshot of in-memory telemetry datasets for GET /api/intelligence/data/download.
 */
export function buildIntelligenceDataDownload(params: {
  restaurantId: number;
  dataset?: string | null;
}): {
  ok: boolean;
  restaurantId: number;
  exportedAt: string;
  supportedDatasets: readonly PosDatasetKey[];
  datasets: Record<string, DatasetEntryInMemory[]>;
  totalEntries: number;
} {
  const restMap = inMemoryDatasetStore.get(params.restaurantId);
  const datasets: Record<string, DatasetEntryInMemory[]> = {};
  let totalEntries = 0;

  if (params.dataset) {
    const norm = normalizePosDatasetKey(params.dataset);
    if (norm) {
      const entries = restMap?.get(norm) || [];
      datasets[norm] = entries;
      totalEntries = entries.length;
    }
  } else {
    for (const ds of SUPPORTED_POS_DATASETS) {
      const entries = restMap?.get(ds) || [];
      datasets[ds] = entries;
      totalEntries += entries.length;
    }
  }

  return {
    ok: true,
    restaurantId: params.restaurantId,
    exportedAt: new Date().toISOString(),
    supportedDatasets: SUPPORTED_POS_DATASETS,
    datasets,
    totalEntries,
  };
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
  const auth = await verifyAppRequestAsync({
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
