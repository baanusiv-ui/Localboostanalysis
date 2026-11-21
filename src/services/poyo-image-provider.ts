import crypto from 'node:crypto';
import { AiProviderError, logProviderAiRun, redactSensitiveText } from './ai-provider.ts';

export type PoyoModelFamily = 'nano_banana' | 'flux';
export type PoyoSelectionMode = 'automatic' | 'manual' | 'regenerate';
export type PoyoTaskLifecycleStatus = 'submitting' | 'not_started' | 'processing' | 'completed' | 'failed';

export interface PoyoModelDefinition {
  family: PoyoModelFamily;
  displayName: 'Nano Banana' | 'FLUX';
  modelId: string;
  description: string;
}

export interface PoyoSubmitRequest {
  restaurantId: number;
  ownerUid?: string;
  idToken?: string;
  prompt: string;
  negativePrompt?: string;
  aspectRatio?: '1:1' | '4:3' | '16:9' | '3:4' | '9:16';
  selectionMode?: PoyoSelectionMode;
  preferredModelFamily?: PoyoModelFamily | null;
  previousModelFamily?: PoyoModelFamily | null;
  switchModelOnRegenerate?: boolean;
  campaignStyleHint?: string;
  rng?: () => number;
  pollTimeoutMs?: number;
  pollIntervalMs?: number;
}

export interface PoyoGenerationRecord {
  poyoTaskId: string;
  provider: 'poyo';
  modelFamily: PoyoModelFamily;
  modelDisplayName: 'Nano Banana' | 'FLUX';
  modelId: string;
  selectionMode: PoyoSelectionMode;
  selectionReason: string;
  prompt: string;
  negativePrompt: string;
  aspectRatio: '1:1' | '4:3' | '16:9' | '3:4' | '9:16';
  status: PoyoTaskLifecycleStatus;
  outputUrl: string | null;
  generationTimeMs: number;
  submittedAt: string;
  completedAt: string | null;
  errorMessage: string | null;
}

export interface PoyoTransportAdapter {
  isConfigured(): boolean;
  submitTask(params: {
    modelId: string;
    prompt: string;
    negativePrompt: string;
    size: string;
    timeoutMs: number;
  }): Promise<{
    taskId: string;
    status: PoyoTaskLifecycleStatus;
    outputUrl?: string | null;
  }>;
  pollTaskStatus(params: {
    taskId: string;
    timeoutMs: number;
  }): Promise<{
    taskId: string;
    status: PoyoTaskLifecycleStatus;
    outputUrl: string | null;
    errorMessage?: string | null;
  }>;
}

export function getPoyoModelCatalog(): Record<PoyoModelFamily, PoyoModelDefinition> {
  const nanoBananaId = (process.env.POYO_NANO_BANANA_MODEL_ID || 'nano-banana').trim() || 'nano-banana';
  const fluxId = (process.env.POYO_FLUX_MODEL_ID || 'flux-3-klein').trim() || 'flux-3-klein';

  return {
    nano_banana: {
      family: 'nano_banana',
      displayName: 'Nano Banana',
      modelId: nanoBananaId,
      description: 'Fast commercial food & beverage photography with vibrant natural lighting.',
    },
    flux: {
      family: 'flux',
      displayName: 'FLUX',
      modelId: fluxId,
      description: 'High-detail photorealistic culinary textures, plating depth, and editorial composition.',
    },
  };
}

export function resolvePoyoModelSelection(params: {
  selectionMode?: PoyoSelectionMode;
  preferredModelFamily?: PoyoModelFamily | null;
  previousModelFamily?: PoyoModelFamily | null;
  switchModelOnRegenerate?: boolean;
  campaignStyleHint?: string;
  rng?: () => number;
}): {
  selectionMode: PoyoSelectionMode;
  model: PoyoModelDefinition;
  selectionReason: string;
} {
  const catalog = getPoyoModelCatalog();
  const mode: PoyoSelectionMode =
    params.selectionMode === 'manual' || params.selectionMode === 'regenerate'
      ? params.selectionMode
      : 'automatic';

  if (mode === 'manual') {
    const family: PoyoModelFamily =
      params.preferredModelFamily === 'flux' ? 'flux' : 'nano_banana';
    const chosen = catalog[family];
    return {
      selectionMode: 'manual',
      model: chosen,
      selectionReason: `Manually selected ${chosen.displayName} (${chosen.modelId}) in Content Studio.`,
    };
  }

  if (mode === 'regenerate') {
    const baseFamily: PoyoModelFamily =
      params.previousModelFamily === 'flux' || params.previousModelFamily === 'nano_banana'
        ? params.previousModelFamily
        : params.preferredModelFamily === 'flux'
          ? 'flux'
          : 'nano_banana';

    const nextFamily: PoyoModelFamily = params.switchModelOnRegenerate
      ? baseFamily === 'nano_banana'
        ? 'flux'
        : 'nano_banana'
      : params.preferredModelFamily || baseFamily;

    const chosen = catalog[nextFamily];
    return {
      selectionMode: 'regenerate',
      model: chosen,
      selectionReason: params.switchModelOnRegenerate
        ? `Switched from ${catalog[baseFamily].displayName} to alternate model ${chosen.displayName} (${chosen.modelId}) for regeneration.`
        : `Regenerated using ${chosen.displayName} (${chosen.modelId}).`,
    };
  }

  // Mode A — Automatic: Randomly select Nano Banana or FLUX based on configured availability and campaign style
  const rng = params.rng || Math.random;
  const families: PoyoModelFamily[] = ['nano_banana', 'flux'];
  const pickIndex = Math.min(families.length - 1, Math.floor(rng() * families.length));
  const chosenFamily = families[pickIndex];
  const chosen = catalog[chosenFamily];
  const styleNote = params.campaignStyleHint
    ? ` for style "${params.campaignStyleHint.slice(0, 80)}"`
    : '';

  return {
    selectionMode: 'automatic',
    model: chosen,
    selectionReason: `Automatically selected ${chosen.displayName} (${chosen.modelId}) via PoYo random model selector${styleNote}.`,
  };
}

export function buildPhotorealisticFoodImagePrompt(params: {
  restaurantName: string;
  brandIdentity?: string;
  campaignTopic: string;
  menuItemName: string;
  menuItemTamilName?: string;
  menuItemCategory?: string;
  desiredMood?: string;
  composition?: string;
  lighting?: string;
  background?: string;
  cameraPerspective?: string;
  marketingFormat?: string;
  baseImagePrompt?: string;
}): {
  prompt: string;
  negativePrompt: string;
  structuredSpec: {
    campaignTopic: string;
    menuItem: string;
    brandIdentity: string;
    desiredMood: string;
    composition: string;
    lighting: string;
    background: string;
    cameraPerspective: string;
    marketingFormat: string;
  };
} {
  const structuredSpec = {
    campaignTopic: params.campaignTopic || 'Daily Signature Spotlight',
    menuItem: params.menuItemName || 'Authentic South Indian Dish',
    brandIdentity: params.brandIdentity || `${params.restaurantName} warm South Indian culinary heritage`,
    desiredMood: params.desiredMood || 'Warm, inviting, freshly prepared, appetite-inducing',
    composition:
      params.composition ||
      'Clean commercial hero dish placement in the foreground with authentic brass/banana-leaf plating and balanced negative space at top/bottom for controlled overlay',
    lighting:
      params.lighting ||
      'Attractive natural golden-hour side window lighting with soft specular highlights on fresh steam and textures',
    background:
      params.background ||
      'Warm teakwood dining table and subtle blurred South Indian cafe ambiance',
    cameraPerspective:
      params.cameraPerspective ||
      '45-degreethree-quarter dining angle, 50mm f/2.8 macro culinary lens, shallow depth of field',
    marketingFormat: params.marketingFormat || 'Social media commercial food campaign visual',
  };

  const customLead = (params.baseImagePrompt || '').trim();
  const promptParts = [
    customLead
      ? `${customLead}.`
      : `Award-winning commercial food photography of ${structuredSpec.menuItem} (${params.menuItemCategory || 'South Indian specialty'}) for ${params.restaurantName}.`,
    `Campaign theme: ${structuredSpec.campaignTopic}.`,
    `Brand identity: ${structuredSpec.brandIdentity}.`,
    `Mood: ${structuredSpec.desiredMood}.`,
    `Composition: ${structuredSpec.composition}.`,
    `Lighting: ${structuredSpec.lighting}.`,
    `Background: ${structuredSpec.background}.`,
    `Camera perspective: ${structuredSpec.cameraPerspective}.`,
    `Photorealistic food textures, crisp garnish details, authentic traditional serveware, premium commercial photography quality. Pure photography only — zero embedded text, zero Tamil or English lettering, zero logos, zero watermarks.`,
  ];

  const negativePrompt =
    'text, words, letters, Tamil text, English text, typography, watermark, logo, brand stamp, signage, menu text, distorted food, deformed utensils, extra fingers, plastic texture, oversaturated neon, blurry subject, cartoon, illustration';

  return {
    prompt: promptParts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 2400),
    negativePrompt,
    structuredSpec,
  };
}

function normalizePoyoStatus(rawStatus: unknown): PoyoTaskLifecycleStatus {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s === 'finished' || s === 'succeed' || s === 'succeeded' || s === 'completed' || s === 'success') {
    return 'completed';
  }
  if (s === 'failed' || s === 'error' || s === 'canceled' || s === 'cancelled') {
    return 'failed';
  }
  if (s === 'not_started' || s === 'queued' || s === 'pending') {
    return 'not_started';
  }
  return 'processing';
}

function extractPoyoOutputUrl(dataObj: any): string | null {
  if (!dataObj || typeof dataObj !== 'object') return null;

  const candidates = [
    dataObj.output_url,
    dataObj.outputUrl,
    dataObj.result_url,
    dataObj.resultUrl,
    dataObj.image_url,
    dataObj.imageUrl,
    dataObj.url,
    Array.isArray(dataObj.output) ? dataObj.output[0] : dataObj.output,
    Array.isArray(dataObj.images)
      ? typeof dataObj.images[0] === 'string'
        ? dataObj.images[0]
        : dataObj.images[0]?.url
      : null,
    Array.isArray(dataObj.results)
      ? typeof dataObj.results[0] === 'string'
        ? dataObj.results[0]
        : dataObj.results[0]?.url
      : null,
  ];

  for (const c of candidates) {
    if (typeof c === 'string' && c.trim().length > 0) {
      return c.trim();
    }
  }
  return null;
}

class OfficialPoyoHttpAdapter implements PoyoTransportAdapter {
  private getApiKey(): string {
    return (process.env.POYO_API_KEY || '').trim();
  }

  private getBaseUrl(): string {
    return (process.env.POYO_API_BASE_URL || 'https://api.poyo.ai').trim().replace(/\/+$/, '');
  }

  isConfigured(): boolean {
    return Boolean(this.getApiKey());
  }

  async submitTask(params: {
    modelId: string;
    prompt: string;
    negativePrompt: string;
    size: string;
    timeoutMs: number;
  }): Promise<{
    taskId: string;
    status: PoyoTaskLifecycleStatus;
    outputUrl?: string | null;
  }> {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new AiProviderError({
        message:
          'POYO_API_KEY is not configured in server environment variables. Configure POYO_API_KEY to generate images with Nano Banana or FLUX.',
        code: 'UNCONFIGURED',
      });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), params.timeoutMs);

    try {
      const response = await fetch(`${this.getBaseUrl()}/api/generate/submit`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: params.modelId,
          input: {
            prompt: params.prompt,
            negative_prompt: params.negativePrompt,
            size: params.size,
            aspect_ratio: params.size,
          },
        }),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        throw new AiProviderError({
          message: `PoYo API submit HTTP ${response.status}: ${redactSensitiveText(errBody).slice(0, 240)}`,
          code: response.status === 401 || response.status === 403 ? 'AUTH_ERROR' : response.status === 429 ? 'RATE_LIMIT' : 'SERVICE_UNAVAILABLE',
          statusCode: response.status,
        });
      }

      const payload: any = await response.json();
      const inner = payload?.data || payload;
      const taskId = String(inner?.task_id || inner?.taskId || inner?.id || '').trim();
      const immediateOutput = extractPoyoOutputUrl(inner);
      const status = immediateOutput ? 'completed' : normalizePoyoStatus(inner?.status);

      if (!taskId && !immediateOutput) {
        throw new AiProviderError({
          message: 'PoYo API submit response did not include a valid task_id.',
          code: 'INVALID_RESPONSE',
        });
      }

      return {
        taskId: taskId || `poyo_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        status,
        outputUrl: immediateOutput,
      };
    } catch (err: any) {
      if (err instanceof AiProviderError) throw err;
      if (err?.name === 'AbortError') {
        throw new AiProviderError({
          message: `PoYo API submit timed out after ${params.timeoutMs}ms.`,
          code: 'TIMEOUT',
          statusCode: 504,
        });
      }
      throw new AiProviderError({
        message: `PoYo API submit error: ${redactSensitiveText(String(err?.message || err)).slice(0, 240)}`,
        code: 'SERVICE_UNAVAILABLE',
        statusCode: 503,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async pollTaskStatus(params: {
    taskId: string;
    timeoutMs: number;
  }): Promise<{
    taskId: string;
    status: PoyoTaskLifecycleStatus;
    outputUrl: string | null;
    errorMessage?: string | null;
  }> {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new AiProviderError({
        message: 'POYO_API_KEY is not configured in server environment variables.',
        code: 'UNCONFIGURED',
      });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), params.timeoutMs);

    try {
      const response = await fetch(
        `${this.getBaseUrl()}/api/generate/status/${encodeURIComponent(params.taskId)}`,
        {
          method: 'GET',
          signal: controller.signal,
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
        }
      );

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        throw new AiProviderError({
          message: `PoYo status check HTTP ${response.status}: ${redactSensitiveText(errBody).slice(0, 240)}`,
          code: response.status === 401 || response.status === 403 ? 'AUTH_ERROR' : 'SERVICE_UNAVAILABLE',
          statusCode: response.status,
        });
      }

      const payload: any = await response.json();
      const inner = payload?.data || payload;
      const status = normalizePoyoStatus(inner?.status);
      const outputUrl = extractPoyoOutputUrl(inner);
      const errorMessage =
        status === 'failed'
          ? String(inner?.error || inner?.message || payload?.message || 'PoYo task reported failure.')
          : null;

      return {
        taskId: params.taskId,
        status: status === 'completed' && !outputUrl ? 'failed' : status,
        outputUrl,
        errorMessage:
          status === 'completed' && !outputUrl
            ? 'PoYo reported completion but returned no output image URL.'
            : errorMessage,
      };
    } catch (err: any) {
      if (err instanceof AiProviderError) throw err;
      throw new AiProviderError({
        message: `PoYo status check error: ${redactSensitiveText(String(err?.message || err)).slice(0, 240)}`,
        code: 'SERVICE_UNAVAILABLE',
        statusCode: 503,
      });
    } finally {
      clearTimeout(timer);
    }
  }
}

const defaultPoyoTransport = new OfficialPoyoHttpAdapter();
let activePoyoTransport: PoyoTransportAdapter = defaultPoyoTransport;

export function __setPoyoTransportForTest(override: Partial<PoyoTransportAdapter>) {
  activePoyoTransport = {
    isConfigured: () => defaultPoyoTransport.isConfigured(),
    submitTask: (args) => defaultPoyoTransport.submitTask(args),
    pollTaskStatus: (args) => defaultPoyoTransport.pollTaskStatus(args),
    ...override,
  };
}

export function resetPoyoTransportForTest() {
  activePoyoTransport = defaultPoyoTransport;
}

export function getPoyoProviderStatus(): {
  provider: 'poyo';
  configured: boolean;
  baseUrl: string;
  keyEnvVar: 'POYO_API_KEY';
  models: Record<PoyoModelFamily, PoyoModelDefinition>;
} {
  return {
    provider: 'poyo',
    configured: activePoyoTransport.isConfigured(),
    baseUrl: (process.env.POYO_API_BASE_URL || 'https://api.poyo.ai').trim(),
    keyEnvVar: 'POYO_API_KEY',
    models: getPoyoModelCatalog(),
  };
}

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function generatePoyoCampaignImage(
  req: PoyoSubmitRequest
): Promise<PoyoGenerationRecord> {
  const prompt = String(req.prompt || '').trim();
  if (!prompt) {
    throw new AiProviderError({
      message: 'Image generation prompt is required for PoYo.',
      code: 'INVALID_INPUT',
    });
  }

  const selection = resolvePoyoModelSelection({
    selectionMode: req.selectionMode,
    preferredModelFamily: req.preferredModelFamily,
    previousModelFamily: req.previousModelFamily,
    switchModelOnRegenerate: req.switchModelOnRegenerate,
    campaignStyleHint: req.campaignStyleHint,
    rng: req.rng,
  });

  const aspectRatio = req.aspectRatio || '1:1';
  const negativePrompt =
    (req.negativePrompt || '').trim() ||
    'text, words, Tamil lettering, English text, watermark, logo, distorted food, deformed utensils';

  const startMs = Date.now();
  const submittedAt = new Date(startMs).toISOString();

  if (!activePoyoTransport.isConfigured()) {
    await logProviderAiRun({
      restaurantId: req.restaurantId,
      ownerUid: req.ownerUid,
      idToken: req.idToken,
      moduleId: 'content_studio',
      agentName: `PoYo Image Generator (${selection.model.displayName})`,
      provider: 'poyo',
      model: selection.model.modelId,
      inputSummary: `[${selection.selectionMode}] ${prompt.slice(0, 260)}`,
      outputSummary: '',
      tokensUsed: 0,
      durationMs: Date.now() - startMs,
      status: 'error',
      errorMessage: 'POYO_API_KEY is not configured on the server.',
    });

    throw new AiProviderError({
      message:
        'POYO_API_KEY is not configured on the server. PoYo Image Intelligence strictly refuses to substitute Gemini image generation when PoYo is selected.',
      code: 'UNCONFIGURED',
    });
  }

  // Submit task with 1 retry on transient error
  let submitResult: {
    taskId: string;
    status: PoyoTaskLifecycleStatus;
    outputUrl?: string | null;
  } | null = null;
  let lastSubmitErr: any = null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      submitResult = await activePoyoTransport.submitTask({
        modelId: selection.model.modelId,
        prompt,
        negativePrompt,
        size: aspectRatio,
        timeoutMs: 15_000,
      });
      break;
    } catch (err: any) {
      lastSubmitErr = err;
      if (err instanceof AiProviderError && (err.code === 'AUTH_ERROR' || err.code === 'UNCONFIGURED' || err.code === 'INVALID_INPUT')) {
        break;
      }
      if (attempt === 0) {
        await sleep(200);
      }
    }
  }

  if (!submitResult) {
    const errMsg = String(lastSubmitErr?.message || 'PoYo task submission failed.');
    await logProviderAiRun({
      restaurantId: req.restaurantId,
      ownerUid: req.ownerUid,
      idToken: req.idToken,
      moduleId: 'content_studio',
      agentName: `PoYo Image Generator (${selection.model.displayName})`,
      provider: 'poyo',
      model: selection.model.modelId,
      inputSummary: `[${selection.selectionMode}] ${prompt.slice(0, 260)}`,
      outputSummary: '',
      tokensUsed: 0,
      durationMs: Date.now() - startMs,
      status: 'error',
      errorMessage: errMsg,
    });
    throw lastSubmitErr instanceof AiProviderError
      ? lastSubmitErr
      : new AiProviderError({ message: errMsg, code: 'SERVICE_UNAVAILABLE' });
  }

  // If submit already returned a completed URL
  if (submitResult.status === 'completed' && submitResult.outputUrl) {
    const durationMs = Date.now() - startMs;
    await logProviderAiRun({
      restaurantId: req.restaurantId,
      ownerUid: req.ownerUid,
      idToken: req.idToken,
      moduleId: 'content_studio',
      agentName: `PoYo Image Generator (${selection.model.displayName})`,
      provider: 'poyo',
      model: selection.model.modelId,
      inputSummary: `[${selection.selectionMode}] ${prompt.slice(0, 260)}`,
      outputSummary: `Task ${submitResult.taskId} completed (${selection.model.modelId})`,
      tokensUsed: 1,
      durationMs,
      status: 'success',
    });

    return {
      poyoTaskId: submitResult.taskId,
      provider: 'poyo',
      modelFamily: selection.model.family,
      modelDisplayName: selection.model.displayName,
      modelId: selection.model.modelId,
      selectionMode: selection.selectionMode,
      selectionReason: selection.selectionReason,
      prompt,
      negativePrompt,
      aspectRatio,
      status: 'completed',
      outputUrl: submitResult.outputUrl,
      generationTimeMs: durationMs,
      submittedAt,
      completedAt: new Date().toISOString(),
      errorMessage: null,
    };
  }

  // Bounded backend poll before returning (live UI status polling fallback if still processing)
  const pollTimeoutMs = Math.max(0, req.pollTimeoutMs ?? 9_000);
  const pollIntervalMs = Math.max(5, req.pollIntervalMs ?? 1_200);
  const deadline = Date.now() + pollTimeoutMs;

  let currentStatus: PoyoTaskLifecycleStatus = submitResult.status;
  let outputUrl: string | null = submitResult.outputUrl || null;
  let errorMessage: string | null = null;

  while (Date.now() < deadline && (currentStatus === 'not_started' || currentStatus === 'processing' || currentStatus === 'submitting')) {
    await sleep(pollIntervalMs);
    const polled = await activePoyoTransport.pollTaskStatus({
      taskId: submitResult.taskId,
      timeoutMs: 8_000,
    });
    currentStatus = polled.status;
    outputUrl = polled.outputUrl;
    errorMessage = polled.errorMessage || null;

    if (currentStatus === 'completed' || currentStatus === 'failed') {
      break;
    }
  }

  const durationMs = Date.now() - startMs;

  if (currentStatus === 'failed') {
    const failMsg = errorMessage || `PoYo task ${submitResult.taskId} failed to generate an image.`;
    await logProviderAiRun({
      restaurantId: req.restaurantId,
      ownerUid: req.ownerUid,
      idToken: req.idToken,
      moduleId: 'content_studio',
      agentName: `PoYo Image Generator (${selection.model.displayName})`,
      provider: 'poyo',
      model: selection.model.modelId,
      inputSummary: `[${selection.selectionMode}] ${prompt.slice(0, 260)}`,
      outputSummary: '',
      tokensUsed: 0,
      durationMs,
      status: 'error',
      errorMessage: failMsg,
    });

    throw new AiProviderError({
      message: failMsg,
      code: 'SERVICE_UNAVAILABLE',
      details: {
        poyoTaskId: submitResult.taskId,
        modelId: selection.model.modelId,
        modelFamily: selection.model.family,
      },
    });
  }

  await logProviderAiRun({
    restaurantId: req.restaurantId,
    ownerUid: req.ownerUid,
    idToken: req.idToken,
    moduleId: 'content_studio',
    agentName: `PoYo Image Generator (${selection.model.displayName})`,
    provider: 'poyo',
    model: selection.model.modelId,
    inputSummary: `[${selection.selectionMode}] ${prompt.slice(0, 260)}`,
    outputSummary:
      currentStatus === 'completed'
        ? `Task ${submitResult.taskId} completed (${selection.model.modelId})`
        : `Task ${submitResult.taskId} queued/processing on PoYo (${selection.model.modelId})`,
    tokensUsed: 1,
    durationMs,
    status: 'success',
  });

  return {
    poyoTaskId: submitResult.taskId,
    provider: 'poyo',
    modelFamily: selection.model.family,
    modelDisplayName: selection.model.displayName,
    modelId: selection.model.modelId,
    selectionMode: selection.selectionMode,
    selectionReason: selection.selectionReason,
    prompt,
    negativePrompt,
    aspectRatio,
    // Never mark completed unless PoYo confirmed completion AND returned a valid output URL
    status: currentStatus === 'completed' && outputUrl ? 'completed' : 'processing',
    outputUrl: currentStatus === 'completed' && outputUrl ? outputUrl : null,
    generationTimeMs: durationMs,
    submittedAt,
    completedAt: currentStatus === 'completed' && outputUrl ? new Date().toISOString() : null,
    errorMessage: null,
  };
}

export async function pollPoyoTaskById(params: {
  taskId: string;
  submittedAt?: string;
}): Promise<{
  taskId: string;
  status: PoyoTaskLifecycleStatus;
  outputUrl: string | null;
  generationTimeMs: number | null;
  completedAt: string | null;
  errorMessage: string | null;
}> {
  const polled = await activePoyoTransport.pollTaskStatus({
    taskId: params.taskId,
    timeoutMs: 10_000,
  });

  const submittedMs = params.submittedAt ? new Date(params.submittedAt).getTime() : NaN;
  const generationTimeMs = Number.isFinite(submittedMs) ? Math.max(0, Date.now() - submittedMs) : null;

  return {
    taskId: params.taskId,
    status: polled.status === 'completed' && polled.outputUrl ? 'completed' : polled.status,
    outputUrl: polled.status === 'completed' && polled.outputUrl ? polled.outputUrl : null,
    generationTimeMs,
    completedAt: polled.status === 'completed' && polled.outputUrl ? new Date().toISOString() : null,
    errorMessage: polled.errorMessage || null,
  };
}
