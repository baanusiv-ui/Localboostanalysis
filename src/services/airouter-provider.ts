/**
 * AIRouter OpenAI-Compatible AI Provider for Paanagam Intelligence
 * Base URL: https://api.airouter.in/v1
 * Chat endpoint: POST /chat/completions
 * Models endpoint: GET https://api.airouter.in/v1/models
 */

export interface AIRouterModelItem {
  id: string;
  name?: string;
  object?: string;
  owned_by?: string;
}

export type AIRouterKeyStatus = 'connected' | 'missing' | 'invalid';

export interface AIRouterModelDiscoveryResult {
  ok: boolean;
  keyStatus: AIRouterKeyStatus;
  statusCode: number | null;
  baseUrl: string;
  models: AIRouterModelItem[];
  fetchedAt: string;
  error: string | null;
}

export interface AIRouterExecutionParams {
  systemPrompt: string;
  userPrompt: string;
  model?: string;
  apiKey?: string;
  jsonMode?: boolean;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface AIRouterExecuteResult {
  text: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

let runtimeAIRouterModel = '';
let runtimePreferredTextProvider: string | null = null;
let cachedAIRouterModels: {
  models: AIRouterModelItem[];
  fetchedAt: string;
  expiresAtMs: number;
} | null = null;

export function getAIRouterBaseUrl(): string {
  return String(process.env.AIROUTER_BASE_URL || 'https://api.airouter.in/v1')
    .trim()
    .replace(/\/+$/, '') || 'https://api.airouter.in/v1';
}

export function resolveAIRouterApiKey(): string {
  // Server-side secret only. Never expose or read from VITE_* client env.
  return String(process.env.AIROUTER_API_KEY || '').trim();
}

export function isAIRouterConfigured(): boolean {
  return Boolean(resolveAIRouterApiKey());
}

export function setConfiguredAIRouterModel(modelId: string | null | undefined): void {
  const cleaned = String(modelId || '').trim();
  if (cleaned && cleaned.toLowerCase() !== 'auto') {
    runtimeAIRouterModel = cleaned;
  } else if (modelId === '') {
    runtimeAIRouterModel = '';
  }
}

export function getConfiguredAIRouterModel(): string {
  return (
    runtimeAIRouterModel ||
    String(process.env.AIROUTER_DEFAULT_MODEL || '').trim()
  );
}

export function setPreferredTextAiProvider(provider: string | null | undefined): void {
  const clean = String(provider || '').trim().toLowerCase();
  if (clean === 'airouter' || clean === 'gemini' || clean === 'openrouter' || clean === 'openai') {
    runtimePreferredTextProvider = clean;
  } else if (provider === null) {
    runtimePreferredTextProvider = null;
  }
}

export function getPreferredTextAiProvider(): string | null {
  return runtimePreferredTextProvider;
}

export function shouldUseAIRouterForText(preferredProvider?: string): boolean {
  if (!isAIRouterConfigured()) return false;
  if (preferredProvider) {
    return preferredProvider.toLowerCase() === 'airouter';
  }
  if (runtimePreferredTextProvider) {
    return runtimePreferredTextProvider === 'airouter';
  }
  const envPrimary = String(process.env.AI_PRIMARY_PROVIDER || '').trim().toLowerCase();
  if (envPrimary) {
    return envPrimary === 'airouter';
  }
  // When AIROUTER_API_KEY is configured and no competing explicit primary provider is set,
  // route text AI workloads through AIRouter.
  return true;
}

export function resetAIRouterRuntimeCacheForTest(): void {
  runtimeAIRouterModel = '';
  runtimePreferredTextProvider = null;
  cachedAIRouterModels = null;
}

function isLikelyTextGenerationModel(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return !(
    lower.includes('whisper') ||
    lower.includes('tts') ||
    lower.includes('embedding') ||
    lower.includes('embed-') ||
    lower.includes('dall-e') ||
    lower.includes('moderation') ||
    lower.includes('realtime-audio') ||
    lower.includes('image-gen')
  );
}

export async function discoverAIRouterModelsDetailed(
  apiKey?: string,
  forceRefresh = false
): Promise<AIRouterModelDiscoveryResult> {
  const baseUrl = getAIRouterBaseUrl();
  const key = (apiKey ?? resolveAIRouterApiKey()).trim();
  const fetchedAt = new Date().toISOString();

  if (!key) {
    return {
      ok: false,
      keyStatus: 'missing',
      statusCode: null,
      baseUrl,
      models: [],
      fetchedAt,
      error: 'AIROUTER_API_KEY is not configured in server environment variables.',
    };
  }

  if (!forceRefresh && !apiKey && cachedAIRouterModels && cachedAIRouterModels.expiresAtMs > Date.now()) {
    return {
      ok: true,
      keyStatus: 'connected',
      statusCode: 200,
      baseUrl,
      models: cachedAIRouterModels.models,
      fetchedAt: cachedAIRouterModels.fetchedAt,
      error: null,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);

  try {
    const res = await fetch(`${baseUrl}/models`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
    });

    const rawText = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(rawText);
    } catch {
      // non-json error response
    }

    if (!res.ok) {
      const msg =
        String(json?.error?.message || json?.message || rawText || `AIRouter HTTP ${res.status}`).slice(0, 240);
      const isInvalidAuth = res.status === 401 || res.status === 403;
      return {
        ok: false,
        keyStatus: isInvalidAuth ? 'invalid' : 'connected',
        statusCode: res.status,
        baseUrl,
        models: [],
        fetchedAt,
        error: isInvalidAuth ? `Invalid AIRouter API key (${res.status}): ${msg}` : msg,
      };
    }

    const rawList = json?.data || json?.models || (Array.isArray(json) ? json : []);
    const models: AIRouterModelItem[] = (Array.isArray(rawList) ? rawList : [])
      .map((m: any) => ({
        id: String(m?.id || m?.name || '').trim(),
        name: String(m?.name || m?.id || '').trim(),
        object: m?.object ? String(m.object) : 'model',
        owned_by: String(m?.owned_by || 'airouter').trim(),
      }))
      .filter((m: AIRouterModelItem) => Boolean(m.id) && isLikelyTextGenerationModel(m.id));

    if (!apiKey) {
      cachedAIRouterModels = {
        models,
        fetchedAt,
        expiresAtMs: Date.now() + 5 * 60 * 1000,
      };
    }

    return {
      ok: true,
      keyStatus: 'connected',
      statusCode: res.status,
      baseUrl,
      models,
      fetchedAt,
      error: null,
    };
  } catch (err: any) {
    return {
      ok: false,
      keyStatus: 'connected',
      statusCode: err?.name === 'AbortError' ? 504 : 502,
      baseUrl,
      models: [],
      fetchedAt,
      error: err?.name === 'AbortError'
        ? 'Timed out while retrieving AIRouter models.'
        : String(err?.message || 'Unable to reach AIRouter models endpoint.'),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function discoverAIRouterModels(
  apiKey?: string,
  forceRefresh = false
): Promise<AIRouterModelItem[]> {
  const result = await discoverAIRouterModelsDetailed(apiKey, forceRefresh);
  return result.models;
}

export async function resolveEffectiveAIRouterModel(requestedModel?: string): Promise<string> {
  const explicit = String(requestedModel || '').trim();
  if (explicit && explicit.toLowerCase() !== 'auto') {
    return explicit;
  }
  const configured = getConfiguredAIRouterModel();
  if (configured && configured.toLowerCase() !== 'auto') {
    return configured;
  }
  const discovery = await discoverAIRouterModelsDetailed(undefined, false);
  if (discovery.models.length > 0) {
    return discovery.models[0].id;
  }
  const err: any = new Error(
    discovery.error ||
      'No AIRouter model is configured and GET /v1/models did not return any available models. Select an AIRouter model in Settings → AI Preferences.'
  );
  err.statusCode = discovery.keyStatus === 'invalid' ? 401 : 503;
  err.code = discovery.keyStatus === 'invalid' ? 'AUTH_ERROR' : 'MODEL_UNAVAILABLE';
  throw err;
}

async function sendAIRouterChatRequest(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
  includeJsonResponseFormat: boolean;
  signal: AbortSignal;
}) {
  const messages = [
    ...(params.systemPrompt.trim() ? [{ role: 'system', content: params.systemPrompt }] : []),
    { role: 'user', content: params.userPrompt },
  ];

  const body: Record<string, any> = {
    model: params.model,
    messages,
    temperature: params.temperature ?? 0.5,
  };
  if (params.maxTokens) {
    body.max_tokens = params.maxTokens;
  }
  if (params.includeJsonResponseFormat) {
    body.response_format = { type: 'json_object' };
  }

  return fetch(`${params.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: params.signal,
  });
}

export async function executeAIRouterCompletion(
  params: AIRouterExecutionParams
): Promise<AIRouterExecuteResult> {
  const apiKey = (params.apiKey ?? resolveAIRouterApiKey()).trim();
  if (!apiKey) {
    const err: any = new Error('AIROUTER_API_KEY is not configured in server environment variables.');
    err.statusCode = 503;
    err.code = 'UNCONFIGURED';
    throw err;
  }

  const baseUrl = getAIRouterBaseUrl();
  const model = await resolveEffectiveAIRouterModel(params.model);
  const timeoutMs = params.timeoutMs || 45_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let res = await sendAIRouterChatRequest({
      baseUrl,
      apiKey,
      model,
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
      temperature: params.temperature,
      maxTokens: params.maxTokens,
      includeJsonResponseFormat: Boolean(params.jsonMode),
      signal: controller.signal,
    });

    let responseText = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(responseText);
    } catch {
      // non-json response
    }

    // Some OpenAI-compatible router models reject response_format={type:'json_object'}.
    // Retry once without response_format while preserving system prompt JSON rules.
    if (
      !res.ok &&
      params.jsonMode &&
      (res.status === 400 || res.status === 422) &&
      /response_format|json_object|unsupported/i.test(responseText)
    ) {
      res = await sendAIRouterChatRequest({
        baseUrl,
        apiKey,
        model,
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
        temperature: params.temperature,
        maxTokens: params.maxTokens,
        includeJsonResponseFormat: false,
        signal: controller.signal,
      });
      responseText = await res.text();
      json = null;
      try {
        json = JSON.parse(responseText);
      } catch {
        // non-json response
      }
    }

    if (!res.ok) {
      const status = res.status;
      const message = String(json?.error?.message || responseText || `AIRouter HTTP ${status}`).slice(0, 300);
      let code = 'SERVICE_UNAVAILABLE';
      if (status === 401 || status === 403) code = 'AUTH_ERROR';
      else if (status === 402) code = 'PAYMENT_REQUIRED';
      else if (status === 404) code = 'MODEL_UNAVAILABLE';
      else if (status === 429) code = 'RATE_LIMIT';

      const err = new Error(`AIRouter error (${status}): ${message}`);
      (err as any).statusCode = status;
      (err as any).status = status;
      (err as any).code = code;
      throw err;
    }

    const choice = json?.choices?.[0];
    const rawContent = choice?.message?.content;
    const text = Array.isArray(rawContent)
      ? rawContent.map((part: any) => String(part?.text || '')).join('').trim()
      : String(rawContent || '').trim();

    if (!text) {
      const err: any = new Error(`AIRouter model "${model}" returned an empty completion payload.`);
      err.statusCode = 422;
      err.code = 'INVALID_RESPONSE';
      throw err;
    }

    const usage = json?.usage || {};
    const inputTokens = Number(usage.prompt_tokens || usage.input_tokens || Math.round(params.userPrompt.length / 4));
    const outputTokens = Number(usage.completion_tokens || usage.output_tokens || Math.round(text.length / 4));

    return {
      text,
      model: String(json?.model || model),
      inputTokens,
      outputTokens,
      totalTokens: Number(usage.total_tokens || inputTokens + outputTokens),
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      const timeoutErr = new Error('AIRouter request timed out.');
      (timeoutErr as any).statusCode = 504;
      (timeoutErr as any).code = 'TIMEOUT';
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function extractJsonFromRouterText(rawText: string): any {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const objStart = cleaned.indexOf('{');
    const objEnd = cleaned.lastIndexOf('}');
    const arrStart = cleaned.indexOf('[');
    const arrEnd = cleaned.lastIndexOf(']');
    if (arrStart !== -1 && (objStart === -1 || arrStart < objStart) && arrEnd > arrStart) {
      return JSON.parse(cleaned.slice(arrStart, arrEnd + 1));
    }
    if (objStart !== -1 && objEnd > objStart) {
      return JSON.parse(cleaned.slice(objStart, objEnd + 1));
    }
    throw new Error('AIRouter response did not contain valid JSON.');
  }
}

export async function executeAIRouterJson<T = any>(
  params: AIRouterExecutionParams
): Promise<{
  parsed: T;
  rawText: string;
  model: string;
  tokensUsed: number;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}> {
  const result = await executeAIRouterCompletion({
    ...params,
    jsonMode: true,
    systemPrompt: params.systemPrompt.includes('JSON')
      ? params.systemPrompt
      : `${params.systemPrompt}\nReturn ONLY valid JSON without markdown code fences.`,
  });
  const parsed = extractJsonFromRouterText(result.text) as T;
  return {
    parsed,
    rawText: result.text,
    model: result.model,
    tokensUsed: result.totalTokens,
    usage: {
      promptTokens: result.inputTokens,
      completionTokens: result.outputTokens,
      totalTokens: result.totalTokens,
    },
  };
}

export async function probeAIRouterConnection(modelOverride?: string): Promise<{
  ok: boolean;
  keyStatus: AIRouterKeyStatus;
  status: 'healthy' | 'error' | 'unconfigured';
  statusCode: number | null;
  baseUrl: string;
  model: string;
  modelsCount: number;
  models: AIRouterModelItem[];
  latencyMs: number;
  message: string;
  error: string | null;
}> {
  const start = Date.now();
  const baseUrl = getAIRouterBaseUrl();
  const discovery = await discoverAIRouterModelsDetailed(undefined, true);

  if (discovery.keyStatus === 'missing') {
    return {
      ok: false,
      keyStatus: 'missing',
      status: 'unconfigured',
      statusCode: null,
      baseUrl,
      model: getConfiguredAIRouterModel() || '',
      modelsCount: 0,
      models: [],
      latencyMs: Date.now() - start,
      message: discovery.error || 'AIROUTER_API_KEY is not configured in server environment.',
      error: discovery.error || 'AIROUTER_API_KEY is not configured in server environment.',
    };
  }

  if (discovery.keyStatus === 'invalid') {
    return {
      ok: false,
      keyStatus: 'invalid',
      status: 'error',
      statusCode: discovery.statusCode ?? 401,
      baseUrl,
      model: getConfiguredAIRouterModel() || '',
      modelsCount: 0,
      models: [],
      latencyMs: Date.now() - start,
      message: discovery.error || 'Invalid AIROUTER_API_KEY.',
      error: discovery.error || 'Invalid AIROUTER_API_KEY.',
    };
  }

  const candidateModel =
    String(modelOverride || '').trim() ||
    getConfiguredAIRouterModel() ||
    discovery.models[0]?.id ||
    '';

  if (!candidateModel) {
    return {
      ok: discovery.ok,
      keyStatus: discovery.ok ? 'connected' : 'invalid',
      status: discovery.ok ? 'healthy' : 'error',
      statusCode: discovery.statusCode,
      baseUrl,
      model: '',
      modelsCount: discovery.models.length,
      models: discovery.models,
      latencyMs: Date.now() - start,
      message: discovery.ok
        ? `AIRouter key verified (${discovery.models.length} models listed); select a model to run completions.`
        : discovery.error || 'Unable to verify AIRouter models endpoint.',
      error: discovery.ok ? null : discovery.error || 'Unable to verify AIRouter models endpoint.',
    };
  }

  try {
    const completion = await executeAIRouterCompletion({
      systemPrompt: 'Connection check. Reply concisely with ok.',
      userPrompt: 'Ping',
      model: candidateModel,
      jsonMode: false,
      maxTokens: 16,
      timeoutMs: 15_000,
    });
    const latencyMs = Date.now() - start;
    return {
      ok: true,
      keyStatus: 'connected',
      status: 'healthy',
      statusCode: 200,
      baseUrl,
      model: completion.model,
      modelsCount: discovery.models.length,
      models: discovery.models,
      latencyMs,
      message: `Connected to AIRouter (${completion.model}) in ${latencyMs}ms (${discovery.models.length} models discovered).`,
      error: null,
    };
  } catch (err: any) {
    const status = Number(err?.statusCode || err?.status || 500);
    const keyStatus: AIRouterKeyStatus = status === 401 || status === 403 ? 'invalid' : 'connected';
    const msg = String(err?.message || 'AIRouter connection test failed.');
    return {
      ok: false,
      keyStatus,
      status: 'error',
      statusCode: Number.isFinite(status) ? status : 500,
      baseUrl,
      model: candidateModel,
      modelsCount: discovery.models.length,
      models: discovery.models,
      latencyMs: Date.now() - start,
      message: msg,
      error: msg,
    };
  }
}
