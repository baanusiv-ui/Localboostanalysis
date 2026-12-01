import {
  discoverAIRouterModelsDetailed,
  executeAIRouterCompletion,
  getAIRouterBaseUrl,
  getConfiguredAIRouterModel,
  isAIRouterConfigured,
  probeAIRouterConnection,
  resetAIRouterRuntimeCacheForTest,
  resolveAIRouterApiKey,
  setConfiguredAIRouterModel,
  setPreferredTextAiProvider,
} from './airouter-provider.ts';
import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { deleteDoc, getDoc, loadGeneratedMedia, nextNumericId, queryCollection, setDoc } from '../db/firestore-rest.ts';
import { decryptCredential, encryptCredential } from '../lib/crypto.ts';
import { getPromptDefinition, listPromptRegistry, type PromptModuleId } from './prompt-registry.ts';

export type AiProviderName = 'openrouter' | 'gemini' | 'openai' | 'airouter';
export type AiFallbackProviderName = AiProviderName | 'none';
export type ImageProviderName = 'openrouter' | 'poyo' | 'gemini';
export type ImageFallbackProviderName = ImageProviderName | 'none';
export type AiEnvironmentProfile = 'local' | 'production';
export const OPENROUTER_SUNBURST_MODEL_ID =
  (process.env.RTCF_IMAGE_PREMIUM_MODEL ||
    process.env.OPENROUTER_PREMIUM_IMAGE_MODEL ||
    'openai/gpt-image-2.6-sunburst').trim() || 'openai/gpt-image-2.6-sunburst';
export const OPENROUTER_RTCF_TEXT_MODEL =
  (process.env.RTCF_CAPTION_MODEL ||
    process.env.OPENROUTER_RTCF_TEXT_MODEL ||
    'openai/gpt-6.2-sol').trim() || 'openai/gpt-6.2-sol';
export const OPENROUTER_RTCF_IMAGE_MODEL =
  (process.env.RTCF_IMAGE_MODEL ||
    process.env.OPENROUTER_RTCF_IMAGE_MODEL ||
    'openai/gpt-image-2.6-flare').trim() || 'openai/gpt-image-2.6-flare';
export type SunburstQuality = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export type SunburstAspectRatio =
  | '1:1'
  | '4:5'
  | '5:4'
  | '16:9'
  | '9:16'
  | '3:2'
  | '2:3'
  | '4:3'
  | '3:4'
  | 'auto';
export type SunburstOutputFormat = 'png' | 'jpeg' | 'webp' | 'gif';

export type AiTaskType =
  | 'caption_generation'
  | 'tamil_english_content'
  | 'review_analysis'
  | 'feedback_intelligence'
  | 'pain_point_identification'
  | 'daily_random_campaign'
  | 'menu_campaign_generation'
  | 'competitor_analysis'
  | 'business_intelligence'
  | 'financial_intelligence';

export type AiTaskModelRouting = Record<AiTaskType, string>;

export const DEFAULT_OPENROUTER_FREE_MODEL = 'openrouter/free';

export function isFreeOpenRouterModel(modelId: string | null | undefined): boolean {
  const normalized = String(modelId || '').trim().toLowerCase();
  if (!normalized) return false;
  return normalized === 'openrouter/free' || normalized.endsWith(':free');
}

export const AI_TASK_CATALOG: Array<{
  taskId: AiTaskType;
  code: string;
  label: string;
  description: string;
  defaultModel: string;
}> = [
  {
    taskId: 'caption_generation',
    code: 'A',
    label: 'Caption Generation',
    description: 'Tamil-first social media captions, CTAs, and art direction prompts.',
    defaultModel: DEFAULT_OPENROUTER_FREE_MODEL,
  },
  {
    taskId: 'tamil_english_content',
    code: 'B',
    label: 'Tamil & English Content & Translations',
    description: 'Bilingual Tamil-first copy, English translations, and Growth Consultant responses.',
    defaultModel: DEFAULT_OPENROUTER_FREE_MODEL,
  },
  {
    taskId: 'review_analysis',
    code: 'C',
    label: 'Customer Review Analysis',
    description: 'Sentiment classification, complaint detection, and owner reply drafts.',
    defaultModel: DEFAULT_OPENROUTER_FREE_MODEL,
  },
  {
    taskId: 'feedback_intelligence',
    code: 'D',
    label: 'Customer Feedback Intelligence',
    description: 'Multi-dimensional positive/negative theme extraction and guest intent synthesis.',
    defaultModel: DEFAULT_OPENROUTER_FREE_MODEL,
  },
  {
    taskId: 'pain_point_identification',
    code: 'E',
    label: 'Customer Pain-Point Identification',
    description: 'Traceable operational pain points and anti-deceptive claim guardrails.',
    defaultModel: DEFAULT_OPENROUTER_FREE_MODEL,
  },
  {
    taskId: 'daily_random_campaign',
    code: 'F',
    label: 'Daily Random Marketing Campaigns',
    description: 'Non-repetitive daily campaign selection with Tamil-first and English-second copy.',
    defaultModel: DEFAULT_OPENROUTER_FREE_MODEL,
  },
  {
    taskId: 'menu_campaign_generation',
    code: 'G',
    label: 'Menu-Based Campaign Generation',
    description: 'Menu portfolio classification enrichment, combo pairing, and marketing intelligence.',
    defaultModel: DEFAULT_OPENROUTER_FREE_MODEL,
  },
  {
    taskId: 'competitor_analysis',
    code: 'H',
    label: 'Competitor Analysis',
    description: 'Local restaurant benchmark comparison, rating gaps, and quick wins.',
    defaultModel: DEFAULT_OPENROUTER_FREE_MODEL,
  },
  {
    taskId: 'business_intelligence',
    code: 'I',
    label: 'Business & CRM Intelligence',
    description: 'Evidence-based P1/P2/P3 business recommendations, CRM intelligence, and SEO keywords.',
    defaultModel: DEFAULT_OPENROUTER_FREE_MODEL,
  },
  {
    taskId: 'financial_intelligence',
    code: 'J',
    label: 'Financial Intelligence',
    description: '10-Agent FIFO, BOM food cost, OpEx, and reconciliation narrative synthesis.',
    defaultModel: DEFAULT_OPENROUTER_FREE_MODEL,
  },
];

export const APPROVED_OPENROUTER_MODELS: Array<{
  id: string;
  label: string;
  providerFamily: string;
  tier: 'free' | 'cost-effective' | 'balanced' | 'reasoning';
  isFree: boolean;
  inRatePer1M: number;
  outRatePer1M: number;
}> = [
  {
    id: 'openrouter/free',
    label: 'OpenRouter Free Models Router (Default Free)',
    providerFamily: 'OpenRouter',
    tier: 'free',
    isFree: true,
    inRatePer1M: 0,
    outRatePer1M: 0,
  },
  {
    id: 'meta-llama/llama-3.3-70b-instruct:free',
    label: 'Meta Llama 3.3 70B Instruct (Free)',
    providerFamily: 'Meta',
    tier: 'free',
    isFree: true,
    inRatePer1M: 0,
    outRatePer1M: 0,
  },
  {
    id: 'google/gemma-3-27b-it:free',
    label: 'Google Gemma 3 27B IT (Free)',
    providerFamily: 'Google',
    tier: 'free',
    isFree: true,
    inRatePer1M: 0,
    outRatePer1M: 0,
  },
  {
    id: 'qwen/qwen3-32b:free',
    label: 'Qwen 3 32B (Free)',
    providerFamily: 'Qwen',
    tier: 'free',
    isFree: true,
    inRatePer1M: 0,
    outRatePer1M: 0,
  },
  {
    id: 'mistralai/mistral-small-3.1-24b-instruct:free',
    label: 'Mistral Small 3.1 24B Instruct (Free)',
    providerFamily: 'Mistral',
    tier: 'free',
    isFree: true,
    inRatePer1M: 0,
    outRatePer1M: 0,
  },
  {
    id: 'openai/gpt-oss-20b',
    label: 'OpenAI GPT-OSS 20B (Paid — Requires Approval)',
    providerFamily: 'OpenAI OSS',
    tier: 'cost-effective',
    isFree: false,
    inRatePer1M: 0.05,
    outRatePer1M: 0.15,
  },
  {
    id: 'openai/gpt-oss-120b',
    label: 'OpenAI GPT-OSS 120B (Paid — Requires Approval)',
    providerFamily: 'OpenAI OSS',
    tier: 'reasoning',
    isFree: false,
    inRatePer1M: 0.15,
    outRatePer1M: 0.6,
  },
  {
    id: 'openai/gpt-4o-mini',
    label: 'OpenAI GPT-4o Mini (Paid — Requires Approval)',
    providerFamily: 'OpenAI',
    tier: 'cost-effective',
    isFree: false,
    inRatePer1M: 0.15,
    outRatePer1M: 0.6,
  },
  {
    id: 'openai/gpt-6.2-sol',
    label: 'OpenAI GPT 6.2 Sol (RTCF Text Engine — OpenRouter)',
    providerFamily: 'OpenAI',
    tier: 'reasoning',
    isFree: false,
    inRatePer1M: 1.5,
    outRatePer1M: 6.0,
  },
  {
    id: 'openai/gpt-4o',
    label: 'OpenAI GPT-4o (Paid — Requires Approval)',
    providerFamily: 'OpenAI',
    tier: 'reasoning',
    isFree: false,
    inRatePer1M: 2.5,
    outRatePer1M: 10.0,
  },
  {
    id: 'google/gemini-2.5-flash',
    label: 'Google Gemini 2.5 Flash (Paid — Requires Approval)',
    providerFamily: 'Google',
    tier: 'balanced',
    isFree: false,
    inRatePer1M: 0.15,
    outRatePer1M: 0.6,
  },
  {
    id: 'google/gemini-2.5-pro',
    label: 'Google Gemini 2.5 Pro (Paid — Requires Approval)',
    providerFamily: 'Google',
    tier: 'reasoning',
    isFree: false,
    inRatePer1M: 1.25,
    outRatePer1M: 5.0,
  },
  {
    id: 'anthropic/claude-3.5-haiku',
    label: 'Anthropic Claude 3.5 Haiku (Paid — Requires Approval)',
    providerFamily: 'Anthropic',
    tier: 'balanced',
    isFree: false,
    inRatePer1M: 0.8,
    outRatePer1M: 4.0,
  },
  {
    id: 'anthropic/claude-3.7-sonnet',
    label: 'Anthropic Claude 3.7 Sonnet (Paid — Requires Approval)',
    providerFamily: 'Anthropic',
    tier: 'reasoning',
    isFree: false,
    inRatePer1M: 3.0,
    outRatePer1M: 15.0,
  },
  {
    id: 'meta-llama/llama-3.3-70b-instruct',
    label: 'Meta Llama 3.3 70B Instruct (Paid — Requires Approval)',
    providerFamily: 'Meta',
    tier: 'cost-effective',
    isFree: false,
    inRatePer1M: 0.12,
    outRatePer1M: 0.3,
  },
  {
    id: 'deepseek/deepseek-chat',
    label: 'DeepSeek V3 Chat (Paid — Requires Approval)',
    providerFamily: 'DeepSeek',
    tier: 'cost-effective',
    isFree: false,
    inRatePer1M: 0.14,
    outRatePer1M: 0.28,
  },
  {
    id: 'qwen/qwen-2.5-72b-instruct',
    label: 'Qwen 2.5 72B Instruct (Paid — Requires Approval)',
    providerFamily: 'Qwen',
    tier: 'cost-effective',
    isFree: false,
    inRatePer1M: 0.13,
    outRatePer1M: 0.4,
  },
];

export type AiErrorCategory =
  | 'INVALID_INPUT'
  | 'AUTH_ERROR'
  | 'PAYMENT_REQUIRED'
  | 'RATE_LIMIT'
  | 'QUOTA_EXCEEDED'
  | 'TIMEOUT'
  | 'SERVICE_UNAVAILABLE'
  | 'MODEL_UNAVAILABLE'
  | 'INVALID_RESPONSE'
  | 'UNCONFIGURED';

export interface AiTokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface AiFallbackStatus {
  fallbackEnabled: boolean;
  fallbackTriggered: boolean;
  primaryProvider: AiProviderName;
  primaryModel: string;
  fallbackReason: string | null;
  attempts: number;
}

export interface NormalizedAiErrorInfo {
  code: AiErrorCategory;
  message: string;
  statusCode: number;
}

export interface NormalizedAiResponse<T = string> {
  provider: AiProviderName;
  model: string;
  response: T;
  rawText: string;
  tokenUsage: AiTokenUsage;
  estimatedCostUsd: number | null;
  durationMs: number;
  requestId: string;
  fallbackStatus: AiFallbackStatus;
  error: NormalizedAiErrorInfo | null;
}

export interface AiRestaurantConfig {
  id: number;
  restaurantId: number;
  ownerUid: string;
  primaryProvider: AiProviderName;
  alternateProvider: AiFallbackProviderName;
  openrouterModel: string;
  airouterModel: string;
  geminiModel: string;
  geminiImageModel: string;
  openaiModel: string;
  fallbackEnabled: boolean;
  approvePaidFallback: boolean;
  defaultImageProvider: ImageProviderName;
  defaultImageModel: string;
  imageFallbackEnabled: boolean;
  imageFallbackProvider: ImageFallbackProviderName;
  taskRouting: AiTaskModelRouting;
  environment: AiEnvironmentProfile;
  updatedByUid: string | null;
  updatedAt: string;
}

export interface AiProviderHealthResult {
  provider: AiProviderName;
  model: string;
  isFreeModel: boolean;
  keyStatus: 'configured' | 'missing';
  maskedKey: string | null;
  status: 'healthy' | 'unconfigured' | 'error';
  errorCode: AiErrorCategory | null;
  latencyMs: number;
  checkedAt: string;
  error: string | null;
  message: string;
}

export class AiProviderError extends Error {
  readonly code: AiErrorCategory;
  readonly statusCode: number;
  readonly requestId: string;
  readonly provider?: AiProviderName;
  readonly fallbackAttempted: boolean;
  readonly details?: Record<string, unknown>;

  constructor(params: {
    message: string;
    code: AiErrorCategory;
    statusCode?: number;
    requestId?: string;
    provider?: AiProviderName;
    fallbackAttempted?: boolean;
    details?: Record<string, unknown>;
  }) {
    super(params.message);
    this.name = 'AiProviderError';
    this.code = params.code;
    this.statusCode = params.statusCode ?? mapCategoryToHttpStatus(params.code);
    this.requestId = params.requestId || generateRequestId();
    this.provider = params.provider;
    this.fallbackAttempted = Boolean(params.fallbackAttempted);
    this.details = params.details;
  }
}

export function mapCategoryToHttpStatus(code: AiErrorCategory): number {
  switch (code) {
    case 'INVALID_INPUT':
      return 400;
    case 'AUTH_ERROR':
      return 401;
    case 'PAYMENT_REQUIRED':
      return 402;
    case 'RATE_LIMIT':
    case 'QUOTA_EXCEEDED':
      return 429;
    case 'TIMEOUT':
      return 504;
    case 'INVALID_RESPONSE':
      return 422;
    case 'MODEL_UNAVAILABLE':
    case 'SERVICE_UNAVAILABLE':
    case 'UNCONFIGURED':
    default:
      return 503;
  }
}

export interface AdapterExecuteRequest {
  systemPrompt: string;
  userPrompt: string;
  model: string;
  jsonMode?: boolean;
  responseSchema?: unknown;
  temperature?: number;
  maxTokens?: number;
  stream?: boolean;
  onStreamChunk?: (chunk: string) => void;
  timeoutMs: number;
}

export interface AdapterExecuteResult {
  text: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface CentralProviderAdapter {
  readonly provider: AiProviderName;
  readonly defaultModel: string;
  isConfigured(): boolean;
  execute(req: AdapterExecuteRequest): Promise<AdapterExecuteResult>;
  generateImage?(req: {
    prompt: string;
    aspectRatio?: '1:1' | '4:3' | '16:9' | '3:4' | '9:16';
    model: string;
    timeoutMs: number;
  }): Promise<{ dataUrl: string; model: string; totalTokens: number }>;
}

function generateRequestId(): string {
  return `ai_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

export function maskApiKey(rawKey: string | null | undefined): string | null {
  const trimmed = String(rawKey || '').trim();
  if (!trimmed) return null;
  if (trimmed.length <= 8) {
    return `${trimmed.slice(0, 2)}••••${trimmed.slice(-2)}`;
  }
  const prefix = trimmed.startsWith('sk-or-v1-')
    ? 'sk-or-v1-'
    : trimmed.startsWith('sk-or-')
      ? 'sk-or-'
      : trimmed.startsWith('sk-')
        ? 'sk-'
        : trimmed.startsWith('AIza')
          ? 'AIza'
          : trimmed.slice(0, 4);
  const suffix = trimmed.slice(-4);
  return `${prefix}••••••••${suffix}`;
}

export function redactSensitiveText(input: string): string {
  return String(input || '')
    .replace(/sk-or-v1-[a-zA-Z0-9\-_]{12,}/g, '[REDACTED_OPENROUTER_KEY]')
    .replace(/sk-or-[a-zA-Z0-9\-_]{12,}/g, '[REDACTED_OPENROUTER_KEY]')
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_GEMINI_KEY]')
    .replace(/sk-[a-zA-Z0-9\-_]{16,}/g, '[REDACTED_OPENAI_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._\-]{16,}/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/\b\+?\d[\d\s\-]{8,14}\d\b/g, '[REDACTED_PHONE]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]');
}

export function detectAiEnvironmentProfile(): AiEnvironmentProfile {
  const explicit = (process.env.AI_ENVIRONMENT || '').trim().toLowerCase();
  if (explicit === 'production' || explicit === 'prod') return 'production';
  if (explicit === 'local' || explicit === 'development' || explicit === 'dev') return 'local';
  if (process.env.RENDER || (process.env.NODE_ENV || '').trim().toLowerCase() === 'production') {
    return 'production';
  }
  return 'local';
}

export function resolveOpenRouterSiteUrl(envProfile = detectAiEnvironmentProfile()): string {
  const rawSite = (process.env.OPENROUTER_SITE_URL || process.env.APP_URL || '').trim();
  if (envProfile === 'production') {
    // Production never uses localhost as the site referer
    if (!rawSite || rawSite.includes('localhost') || rawSite.includes('127.0.0.1')) {
      return (
        process.env.RENDER_EXTERNAL_URL ||
        'https://ais-pre-gcrimvoqaxc2hy6q52kzfw-628429809448.asia-east1.run.app'
      );
    }
    return rawSite;
  }
  return rawSite || 'http://localhost';
}

export function getTimeoutMs(): number {
  const raw = Number(
    process.env.AI_REQUEST_TIMEOUT || process.env.AI_REQUEST_TIMEOUT_MS || 120_000
  );
  return Number.isFinite(raw) && raw >= 500 ? Math.min(180_000, raw) : 120_000;
}

export function getMaxRetries(): number {
  const raw = Number(process.env.AI_MAX_RETRIES ?? 2);
  return Number.isFinite(raw) && raw >= 0 ? Math.min(2, Math.floor(raw)) : 2;
}

export function getDefaultTemperature(): number {
  const raw = Number(process.env.AI_TEMPERATURE ?? 0.7);
  return Number.isFinite(raw) && raw >= 0 && raw <= 2 ? raw : 0.7;
}

export function getDefaultMaxTokens(): number {
  const raw = Number(process.env.AI_MAX_TOKENS ?? 2000);
  return Number.isFinite(raw) && raw >= 64 && raw <= 16_384 ? Math.floor(raw) : 2000;
}

export function buildDefaultTaskRouting(defaultModel?: string): AiTaskModelRouting {
  const baseModel =
    (defaultModel || process.env.OPENROUTER_DEFAULT_MODEL || DEFAULT_OPENROUTER_FREE_MODEL).trim() ||
    DEFAULT_OPENROUTER_FREE_MODEL;
  return {
    caption_generation:
      (process.env.AI_MODEL_CAPTION_GENERATION || baseModel).trim() || baseModel,
    tamil_english_content:
      (process.env.AI_MODEL_TAMIL_ENGLISH_CONTENT || baseModel).trim() || baseModel,
    review_analysis:
      (process.env.AI_MODEL_REVIEW_ANALYSIS || baseModel).trim() || baseModel,
    feedback_intelligence:
      (process.env.AI_MODEL_FEEDBACK_INTELLIGENCE || baseModel).trim() || baseModel,
    pain_point_identification:
      (process.env.AI_MODEL_PAIN_POINT_IDENTIFICATION || baseModel).trim() || baseModel,
    daily_random_campaign:
      (process.env.AI_MODEL_DAILY_RANDOM_CAMPAIGN || baseModel).trim() || baseModel,
    menu_campaign_generation:
      (process.env.AI_MODEL_MENU_CAMPAIGN_GENERATION || baseModel).trim() || baseModel,
    competitor_analysis:
      (process.env.AI_MODEL_COMPETITOR_ANALYSIS || baseModel).trim() || baseModel,
    business_intelligence:
      (process.env.AI_MODEL_BUSINESS_INTELLIGENCE || baseModel).trim() || baseModel,
    financial_intelligence:
      (process.env.AI_MODEL_FINANCIAL_INTELLIGENCE || baseModel).trim() || baseModel,
  };
}

export function validateModelIdForProvider(
  provider: AiProviderName,
  modelId: string
): { valid: boolean; normalizedModel: string; reason?: string } {
  const trimmed = String(modelId || '').trim();
  if (!trimmed) {
    return { valid: false, normalizedModel: '', reason: 'Model ID cannot be empty.' };
  }
  if (trimmed.length > 120 || /\s/.test(trimmed)) {
    return {
      valid: false,
      normalizedModel: trimmed,
      reason: 'Model ID contains invalid whitespace or exceeds 120 characters.',
    };
  }
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('invalid') ||
    lower.includes('unsupported') ||
    lower.includes('nonexistent') ||
    lower.startsWith('fake/')
  ) {
    return {
      valid: false,
      normalizedModel: trimmed,
      reason: `Unsupported model ID "${trimmed}" for provider ${provider}.`,
    };
  }

  if (provider === 'openrouter') {
    // OpenRouter model IDs follow vendor/model-name convention (e.g. openrouter/free or vendor/model:free)
    if (!/^[a-z0-9._-]+\/[a-z0-9._:-]+$/i.test(trimmed)) {
      return {
        valid: false,
        normalizedModel: trimmed,
        reason: `OpenRouter model ID "${trimmed}" must use "provider/model-name" format (e.g. openrouter/free).`,
      };
    }
    return { valid: true, normalizedModel: trimmed };
  }

  if (provider === 'gemini') {
    if (!lower.startsWith('gemini-') && !lower.startsWith('models/gemini-')) {
      return {
        valid: false,
        normalizedModel: trimmed,
        reason: `Gemini model ID "${trimmed}" must start with "gemini-".`,
      };
    }
    return { valid: true, normalizedModel: trimmed };
  }

  if (provider === 'openai') {
    if (!/^(gpt-|o1|o3|o4|chatgpt-)/i.test(trimmed)) {
      return {
        valid: false,
        normalizedModel: trimmed,
        reason: `OpenAI model ID "${trimmed}" is not a recognized OpenAI model family.`,
      };
    }
    return { valid: true, normalizedModel: trimmed };
  }

  if (provider === 'airouter') {
    if (trimmed.toLowerCase() === 'auto') {
      return { valid: true, normalizedModel: 'auto' };
    }
    if (!/^[a-zA-Z0-9._:/-]+$/.test(trimmed)) {
      return {
        valid: false,
        normalizedModel: trimmed,
        reason: `AIRouter model ID "${trimmed}" contains invalid characters.`,
      };
    }
    return { valid: true, normalizedModel: trimmed };
  }

  return { valid: true, normalizedModel: trimmed };
}

export function resolveAiTaskType(opts: {
  taskType?: AiTaskType;
  promptId?: string;
  moduleId?: string;
  agentName?: string;
}): AiTaskType {
  if (opts.taskType) return opts.taskType;
  const pid = String(opts.promptId || '').toLowerCase();
  const mid = String(opts.moduleId || '').toLowerCase();
  const agent = String(opts.agentName || '').toLowerCase();

  if (pid === 'content_caption' || agent.includes('caption')) return 'caption_generation';
  if (pid === 'growth_consultant_turn' || mid === 'growth_consultant' || pid === 'content_video_brief') {
    return 'tamil_english_content';
  }
  if (pid === 'reviews_analysis' || pid === 'reviews_reply_draft') return 'review_analysis';
  if (pid === 'cs_review_intelligence_agent' || pid === 'cs_customer_feedback_agent') {
    return 'feedback_intelligence';
  }
  if (pid === 'cs_pain_point_agent' || agent.includes('pain point')) {
    return 'pain_point_identification';
  }
  if (pid === 'cs_daily_campaign_content_agent' || agent.includes('daily campaign')) {
    return 'daily_random_campaign';
  }
  if (
    pid === 'cs_menu_intelligence_agent' ||
    pid === 'cs_campaign_strategist_agent' ||
    pid === 'campaign_strategy'
  ) {
    return 'menu_campaign_generation';
  }
  if (pid === 'reviews_competitor_compare' || agent.includes('competitor')) {
    return 'competitor_analysis';
  }
  if (pid === 'growth_intelligence_10agent_synthesis' || agent.includes('10-agent') || agent.includes('financial')) {
    return 'financial_intelligence';
  }
  return 'business_intelligence';
}

export function getEnvDefaultAiConfig(): Omit<
  AiRestaurantConfig,
  'id' | 'restaurantId' | 'ownerUid' | 'updatedByUid' | 'updatedAt'
> {
  const envPrimaryRaw = (process.env.AI_PRIMARY_PROVIDER || '').trim().toLowerCase();
  const envPrimary = envPrimaryRaw === 'google' ? 'gemini' : envPrimaryRaw;
  const airouterKeyReady = isAIRouterConfigured();
  const primaryProvider: AiProviderName =
    envPrimary === 'airouter' ||
    envPrimary === 'openrouter' ||
    envPrimary === 'openai' ||
    envPrimary === 'gemini'
      ? (envPrimary as AiProviderName)
      : airouterKeyReady
        ? 'airouter'
        : 'gemini';

  const envFallbackRaw = (process.env.AI_FALLBACK_PROVIDER || '').trim().toLowerCase();
  const envFallback = envFallbackRaw === 'google' ? 'gemini' : envFallbackRaw;
  const alternateProvider: AiFallbackProviderName =
    envFallback === 'airouter' ||
    envFallback === 'openrouter' ||
    envFallback === 'openai' ||
    envFallback === 'gemini'
      ? envFallback === primaryProvider
        ? 'none'
        : (envFallback as AiFallbackProviderName)
      : 'none';

  const geminiModel = (process.env.GEMINI_MODEL || 'gemini-4-hydrogen').trim() || 'gemini-4-hydrogen';
  const geminiImageModel =
    (process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-lite-image').trim() ||
    'gemini-3.1-flash-lite-image';
  const airouterModel =
    getConfiguredAIRouterModel() ||
    (process.env.AIROUTER_DEFAULT_MODEL || '').trim() ||
    'auto';
  const openrouterModel =
    (process.env.OPENROUTER_DEFAULT_MODEL || DEFAULT_OPENROUTER_FREE_MODEL).trim() ||
    DEFAULT_OPENROUTER_FREE_MODEL;

  return {
    primaryProvider,
    alternateProvider,
    openrouterModel,
    airouterModel,
    geminiModel,
    geminiImageModel,
    openaiModel: (process.env.OPENAI_MODEL || 'gpt-4o-mini').trim() || 'gpt-4o-mini',
    fallbackEnabled: (process.env.AI_FALLBACK_ENABLED || '').trim().toLowerCase() === 'true' && alternateProvider !== 'none',
    approvePaidFallback: (process.env.AI_APPROVE_PAID_FALLBACK || '').trim().toLowerCase() === 'true',
    defaultImageProvider: 'gemini',
    defaultImageModel: geminiImageModel,
    imageFallbackEnabled: false,
    imageFallbackProvider: 'none',
    taskRouting: buildDefaultTaskRouting(primaryProvider === 'openrouter' ? openrouterModel : geminiModel),
    environment: detectAiEnvironmentProfile(),
  };
}

export function estimateCostUsd(
  provider: AiProviderName,
  model: string,
  inputTokens: number,
  outputTokens: number
): number | null {
  if (!Number.isFinite(inputTokens) && !Number.isFinite(outputTokens)) return null;
  if (provider === 'openrouter' && isFreeOpenRouterModel(model)) {
    return 0;
  }
  const inTok = Math.max(0, Number(inputTokens || 0));
  const outTok = Math.max(0, Number(outputTokens || 0));
  if (inTok === 0 && outTok === 0) return 0;

  let inRatePer1M = 0.15;
  let outRatePer1M = 0.6;
  const lower = model.toLowerCase();

  const catalogMatch = APPROVED_OPENROUTER_MODELS.find((m) => m.id.toLowerCase() === lower);
  if (catalogMatch) {
    inRatePer1M = catalogMatch.inRatePer1M;
    outRatePer1M = catalogMatch.outRatePer1M;
  } else if (provider === 'openrouter') {
    if (lower.includes('gpt-oss-20b') || lower.includes('llama') || lower.includes('deepseek')) {
      inRatePer1M = 0.08;
      outRatePer1M = 0.22;
    } else if (lower.includes('claude-3.7') || lower.includes('gpt-4o')) {
      inRatePer1M = 2.5;
      outRatePer1M = 10.0;
    } else {
      inRatePer1M = 0.15;
      outRatePer1M = 0.6;
    }
  } else if (provider === 'gemini') {
    if (lower.includes('pro')) {
      inRatePer1M = 1.25;
      outRatePer1M = 5.0;
    } else {
      inRatePer1M = 0.1;
      outRatePer1M = 0.4;
    }
  } else if (provider === 'openai') {
    if (lower.includes('gpt-4o-mini') || lower.includes('mini') || lower.includes('nano')) {
      inRatePer1M = 0.15;
      outRatePer1M = 0.6;
    } else if (lower.includes('gpt-4o') || lower.includes('gpt-4.1')) {
      inRatePer1M = 2.5;
      outRatePer1M = 10.0;
    }
  }
  const usd = (inTok / 1_000_000) * inRatePer1M + (outTok / 1_000_000) * outRatePer1M;
  return Number(usd.toFixed(6));
}

export function classifyAiError(err: any, provider?: AiProviderName): {
  category: AiErrorCategory;
  statusCode: number;
  message: string;
} {
  if (err instanceof AiProviderError) {
    return { category: err.code, statusCode: err.statusCode, message: err.message };
  }

  const rawMsg = String(err?.message || err || 'Unknown AI provider error');
  const lower = rawMsg.toLowerCase();
  const explicitStatus = Number(err?.status || err?.statusCode || err?.code || 0);
  const provLabel = provider ? provider.toUpperCase() : 'AI provider';

  if (err?.name === 'AbortError' || lower.includes('timeout') || lower.includes('timed out') || explicitStatus === 408 || explicitStatus === 504) {
    return {
      category: 'TIMEOUT',
      statusCode: 504,
      message: `${provLabel} request timed out. The provider did not respond within the configured timeout window.`,
    };
  }
  if (explicitStatus === 400 || lower.includes('invalid argument') || lower.includes('bad request') || lower.includes('invalid_input')) {
    return {
      category: 'INVALID_INPUT',
      statusCode: 400,
      message: redactSensitiveText(rawMsg).slice(0, 300),
    };
  }
  if (
    explicitStatus === 401 ||
    explicitStatus === 403 ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('incorrect api key') ||
    lower.includes('unauthorized') ||
    lower.includes('permission_denied') ||
    lower.includes('invalid credentials')
  ) {
    return {
      category: 'AUTH_ERROR',
      statusCode: 401,
      message: `${provLabel} authentication failed (HTTP 401): ${redactSensitiveText(rawMsg).slice(0, 220)}`,
    };
  }
  if (
    explicitStatus === 402 ||
    lower.includes('payment required') ||
    lower.includes('insufficient credits') ||
    lower.includes('more credits') ||
    lower.includes('billing')
  ) {
    return {
      category: 'PAYMENT_REQUIRED',
      statusCode: 402,
      message: `${provLabel} payment required or insufficient credits (HTTP 402). Paid fallback is blocked; use a free model (openrouter/free). Details: ${redactSensitiveText(rawMsg).slice(0, 180)}`,
    };
  }
  if (
    lower.includes('insufficient_quota') ||
    lower.includes('insufficient quota') ||
    lower.includes('quota exceeded') ||
    lower.includes('free limit') ||
    lower.includes('daily limit exceeded') ||
    lower.includes('resource_exhausted')
  ) {
    return {
      category: 'QUOTA_EXCEEDED',
      statusCode: 429,
      message: `${provLabel} free-model quota exhausted (HTTP 429). Provider is temporarily unavailable; no paid fallback was triggered. Details: ${redactSensitiveText(rawMsg).slice(0, 180)}`,
    };
  }
  if (explicitStatus === 429 || lower.includes('429') || lower.includes('rate limit') || lower.includes('too many requests')) {
    return {
      category: 'RATE_LIMIT',
      statusCode: 429,
      message: `${provLabel} rate limit reached (HTTP 429). Free model is temporarily throttled; please retry shortly. Details: ${redactSensitiveText(rawMsg).slice(0, 180)}`,
    };
  }
  if (explicitStatus === 404 || lower.includes('model not found') || lower.includes('model_not_found') || lower.includes('unavailable model') || lower.includes('no endpoints found')) {
    return {
      category: 'MODEL_UNAVAILABLE',
      statusCode: 503,
      message: `${provLabel} model temporarily unavailable: ${redactSensitiveText(rawMsg).slice(0, 220)}`,
    };
  }
  if (lower.includes('not configured') || lower.includes('unconfigured')) {
    return {
      category: 'UNCONFIGURED',
      statusCode: 503,
      message: redactSensitiveText(rawMsg).slice(0, 300),
    };
  }
  if (lower.includes('schema') || lower.includes('parse structured json') || lower.includes('invalid json') || lower.includes('validation failed')) {
    return {
      category: 'INVALID_RESPONSE',
      statusCode: 422,
      message: redactSensitiveText(rawMsg).slice(0, 300),
    };
  }
  return {
    category: 'SERVICE_UNAVAILABLE',
    statusCode: 503,
    message: `${provLabel} temporarily unavailable: ${redactSensitiveText(rawMsg).slice(0, 220)}`,
  };
}

export function isFallbackEligible(
  category: AiErrorCategory,
  approvePaidFallback = false
): boolean {
  if (approvePaidFallback) {
    // When admin explicitly approves paid fallback, auth, rate-limit, quota, timeout, service, model, and unconfigured errors route to alternate provider
    return (
      category === 'AUTH_ERROR' ||
      category === 'RATE_LIMIT' ||
      category === 'QUOTA_EXCEEDED' ||
      category === 'TIMEOUT' ||
      category === 'SERVICE_UNAVAILABLE' ||
      category === 'MODEL_UNAVAILABLE' ||
      category === 'UNCONFIGURED'
    );
  }
  // Never fallback silently on invalid input, auth failure (401), payment failure (402), or exhausted free quota
  return (
    category === 'TIMEOUT' ||
    category === 'SERVICE_UNAVAILABLE' ||
    category === 'MODEL_UNAVAILABLE' ||
    category === 'UNCONFIGURED'
  );
}

function isRetryEligible(category: AiErrorCategory): boolean {
  // Never retry auth (401), payment (402), quota exhausted, or rate-limited free-tier rejections to avoid retry storms
  return category === 'TIMEOUT' || category === 'SERVICE_UNAVAILABLE';
}

async function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number, abortController?: AbortController): Promise<T> {
  let timer: NodeJS.Timeout | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          if (abortController) {
            try {
              abortController.abort();
            } catch {
              // ignore
            }
          }
          const timeoutErr: any = new Error(`AI request timed out after ${timeoutMs}ms`);
          timeoutErr.name = 'AbortError';
          timeoutErr.status = 504;
          reject(timeoutErr);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

class GeminiProviderAdapter implements CentralProviderAdapter {
  readonly provider: AiProviderName = 'gemini';
  readonly defaultModel: string;

  constructor() {
    this.defaultModel = (process.env.GEMINI_MODEL || 'gemini-4-hydrogen').trim() || 'gemini-4-hydrogen';
  }

  private getApiKey(): string {
    return (process.env.GEMINI_API_KEY || '').trim();
  }

  isConfigured(): boolean {
    return Boolean(this.getApiKey());
  }

  private createClient(): GoogleGenAI {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new AiProviderError({
        message: 'GEMINI_API_KEY is not configured on the server.',
        code: 'UNCONFIGURED',
        provider: 'gemini',
      });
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

  async execute(req: AdapterExecuteRequest): Promise<AdapterExecuteResult> {
    const client = this.createClient();
    const model = req.model || this.defaultModel;
    const isGemini4 = model.toLowerCase().includes('gemini-4');

    const config: Record<string, unknown> = {
      systemInstruction: req.systemPrompt,
    };

    // Gemini 4 / gemini-4-hydrogen guidelines: never pass temperature, topP, topK, or thinkingBudget
    if (!isGemini4 && req.temperature !== undefined) {
      config.temperature = req.temperature;
    }
    if (req.jsonMode) {
      config.responseMimeType = 'application/json';
      if (req.responseSchema) {
        config.responseSchema = req.responseSchema;
      }
    }

    const abortController = new AbortController();
    const call = client.models.generateContent({
      model,
      contents: req.userPrompt,
      config: config as any,
    });

    const response = await runWithTimeout(call, req.timeoutMs, abortController);
    const text = (response.text ?? '').trim();
    if (!text) {
      throw new AiProviderError({
        message: 'Gemini returned an empty response payload.',
        code: 'INVALID_RESPONSE',
        provider: 'gemini',
      });
    }

    const inputTokens = Number(response.usageMetadata?.promptTokenCount ?? 0);
    const outputTokens = Number(response.usageMetadata?.candidatesTokenCount ?? 0);
    const totalTokens = Number(
      response.usageMetadata?.totalTokenCount ?? inputTokens + outputTokens
    );

    return {
      text,
      model,
      inputTokens,
      outputTokens,
      totalTokens,
    };
  }

  async generateImage(req: {
    prompt: string;
    aspectRatio?: '1:1' | '4:3' | '16:9' | '3:4' | '9:16';
    model: string;
    timeoutMs: number;
  }): Promise<{ dataUrl: string; model: string; totalTokens: number }> {
    const client = this.createClient();
    const model = req.model || process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-lite-image';
    const abortController = new AbortController();

    const response = await runWithTimeout(
      client.models.generateContent({
        model,
        contents: {
          parts: [{ text: req.prompt }],
        },
        config: {
          imageConfig: {
            aspectRatio: req.aspectRatio || '1:1',
          },
        } as any,
      }),
      req.timeoutMs,
      abortController
    );

    let dataUrl = '';
    for (const part of response.candidates?.[0]?.content?.parts ?? []) {
      if (part.inlineData?.data) {
        const mime = part.inlineData.mimeType ?? 'image/png';
        dataUrl = `data:${mime};base64,${part.inlineData.data}`;
        break;
      }
    }
    if (!dataUrl) {
      throw new AiProviderError({
        message: 'Gemini image provider returned no image payload.',
        code: 'INVALID_RESPONSE',
        provider: 'gemini',
      });
    }

    return {
      dataUrl,
      model,
      totalTokens: Number(response.usageMetadata?.totalTokenCount ?? 0),
    };
  }
}

class OpenAiProviderAdapter implements CentralProviderAdapter {
  readonly provider: AiProviderName = 'openai';
  readonly defaultModel: string;
  private readonly baseUrl: string;

  constructor() {
    this.baseUrl = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
    this.defaultModel = (process.env.OPENAI_MODEL || 'gpt-4o-mini').trim() || 'gpt-4o-mini';
  }

  private getApiKey(): string {
    return (process.env.OPENAI_API_KEY || '').trim();
  }

  isConfigured(): boolean {
    return Boolean(this.getApiKey());
  }

  async execute(req: AdapterExecuteRequest): Promise<AdapterExecuteResult> {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new AiProviderError({
        message: 'OPENAI_API_KEY is not configured on the server.',
        code: 'UNCONFIGURED',
        provider: 'openai',
      });
    }

    const model = req.model || this.defaultModel;
    const controller = new AbortController();

    const doFetch = async () => {
      const res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          ...(req.temperature !== undefined ? { temperature: req.temperature } : { temperature: 0.25 }),
          ...(req.jsonMode ? { response_format: { type: 'json_object' } } : {}),
          messages: [
            { role: 'system', content: req.systemPrompt },
            { role: 'user', content: req.userPrompt },
          ],
        }),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        const err: any = new Error(`OpenAI HTTP ${res.status}: ${redactSensitiveText(errBody).slice(0, 220)}`);
        err.status = res.status;
        throw err;
      }
      return res.json() as Promise<any>;
    };

    const data = await runWithTimeout(doFetch(), req.timeoutMs, controller);
    const text = String(data?.choices?.[0]?.message?.content || '').trim();
    if (!text) {
      throw new AiProviderError({
        message: 'OpenAI returned an empty completion payload.',
        code: 'INVALID_RESPONSE',
        provider: 'openai',
      });
    }

    const inputTokens = Number(data?.usage?.prompt_tokens ?? 0);
    const outputTokens = Number(data?.usage?.completion_tokens ?? 0);
    const totalTokens = Number(data?.usage?.total_tokens ?? inputTokens + outputTokens);

    return {
      text,
      model: String(data?.model || model),
      inputTokens,
      outputTokens,
      totalTokens,
    };
  }
}

// AES-256-GCM encrypted vault cache for OpenRouter API key overrides (never exposed to browser)
const runtimeOpenRouterVaultKeys = new Map<
  number,
  { encryptedPayload: string; iv: string; authTag: string; updatedAt: string }
>();
let globalVaultedOpenRouterKey: {
  encryptedPayload: string;
  iv: string;
  authTag: string;
  updatedAt: string;
} | null = null;

function hasVaultedOpenRouterKeySync(restaurantId?: number): boolean {
  if (restaurantId && runtimeOpenRouterVaultKeys.has(restaurantId)) return true;
  return Boolean(globalVaultedOpenRouterKey);
}

export function resolveOpenRouterApiKeySync(restaurantId?: number): {
  apiKey: string;
  source: 'vault' | 'env' | 'none';
} {
  const vaultRecord =
    (restaurantId ? runtimeOpenRouterVaultKeys.get(restaurantId) : null) ||
    globalVaultedOpenRouterKey;
  if (vaultRecord) {
    try {
      const parsed = decryptCredential(
        vaultRecord.encryptedPayload,
        vaultRecord.iv,
        vaultRecord.authTag
      );
      const key = String(parsed?.apiKey || '').trim();
      if (key) {
        return { apiKey: key, source: 'vault' };
      }
    } catch {
      // Fall through to env key if vault decrypt fails
    }
  }
  const envKey = (process.env.OPENROUTER_API_KEY || '').trim();
  if (envKey) {
    return { apiKey: envKey, source: 'env' };
  }
  return { apiKey: '', source: 'none' };
}

export async function saveOpenRouterVaultKey(params: {
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
  apiKey: string;
  approveProductionOverwrite?: boolean;
}): Promise<{ maskedKey: string | null; keySource: 'vault' | 'env' | 'none' }> {
  const envProfile = detectAiEnvironmentProfile();
  if (
    envProfile === 'production' &&
    Boolean((process.env.OPENROUTER_API_KEY || '').trim()) &&
    !params.approveProductionOverwrite
  ) {
    throw new AiProviderError({
      message:
        'Production OpenRouter configuration is protected. Set approveProductionOverwrite=true to override the production key.',
      code: 'INVALID_INPUT',
      provider: 'openrouter',
    });
  }

  const trimmed = String(params.apiKey || '').trim();
  if (!trimmed) {
    runtimeOpenRouterVaultKeys.delete(params.restaurantId);
    globalVaultedOpenRouterKey = null;
    if (params.idToken && params.idToken !== 'test-token' && params.restaurantId > 0) {
      try {
        await deleteDoc(
          `restaurants/${params.restaurantId}/credentials/openrouter`,
          params.idToken
        );
      } catch {
        // ignore if doc does not exist
      }
    }
    const resolved = resolveOpenRouterApiKeySync(params.restaurantId);
    return {
      maskedKey: maskApiKey(resolved.apiKey),
      keySource: resolved.source,
    };
  }

  const encrypted = encryptCredential({ apiKey: trimmed });
  const now = new Date().toISOString();
  const record = {
    ...encrypted,
    updatedAt: now,
  };
  runtimeOpenRouterVaultKeys.set(params.restaurantId, record);
  globalVaultedOpenRouterKey = record;

  if (params.idToken && params.idToken !== 'test-token' && params.restaurantId > 0) {
    try {
      await setDoc(
        `restaurants/${params.restaurantId}/credentials/openrouter`,
        {
          id: 1,
          restaurantId: params.restaurantId,
          ownerUid: params.ownerUid,
          provider: 'openrouter',
          encryptedPayload: encrypted.encryptedPayload,
          iv: encrypted.iv,
          authTag: encrypted.authTag,
          tokenScope: 'openrouter:chat:completions',
          expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString(),
          updatedAt: now,
        },
        params.idToken
      );
    } catch (err: any) {
      if (err?.status !== 403) {
        throw err;
      }
    }
  }

  return {
    maskedKey: maskApiKey(trimmed),
    keySource: 'vault',
  };
}

export async function loadOpenRouterVaultKeyFromFirestore(params: {
  restaurantId: number;
  idToken?: string;
}): Promise<void> {
  if (!params.idToken || params.idToken === 'test-token' || params.restaurantId <= 0) return;
  if (runtimeOpenRouterVaultKeys.has(params.restaurantId)) return;
  try {
    const doc = await getDoc<{
      encryptedPayload: string;
      iv: string;
      authTag: string;
      updatedAt: string;
    }>(`restaurants/${params.restaurantId}/credentials/openrouter`, params.idToken);
    if (doc?.encryptedPayload && doc?.iv && doc?.authTag) {
      const rec = {
        encryptedPayload: doc.encryptedPayload,
        iv: doc.iv,
        authTag: doc.authTag,
        updatedAt: doc.updatedAt || new Date().toISOString(),
      };
      runtimeOpenRouterVaultKeys.set(params.restaurantId, rec);
      globalVaultedOpenRouterKey = rec;
    }
  } catch {
    // ignore missing vault doc
  }
}

export class OpenRouterProviderAdapter implements CentralProviderAdapter {
  readonly provider: AiProviderName = 'openrouter';

  get defaultModel(): string {
    return (
      (process.env.OPENROUTER_DEFAULT_MODEL || DEFAULT_OPENROUTER_FREE_MODEL).trim() ||
      DEFAULT_OPENROUTER_FREE_MODEL
    );
  }

  private getBaseUrl(): string {
    return (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
  }

  private getSiteUrl(): string {
    return resolveOpenRouterSiteUrl();
  }

  private getAppName(): string {
    return (process.env.OPENROUTER_APP_NAME || 'LocalBoost AI').trim() || 'LocalBoost AI';
  }

  private getApiKey(): string {
    return resolveOpenRouterApiKeySync().apiKey;
  }

  isConfigured(): boolean {
    return Boolean(this.getApiKey());
  }

  async execute(req: AdapterExecuteRequest): Promise<AdapterExecuteResult> {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new AiProviderError({
        message: 'OPENROUTER_API_KEY is not configured on the server.',
        code: 'UNCONFIGURED',
        provider: 'openrouter',
      });
    }

    const model = (req.model || this.defaultModel).trim();
    const validation = validateModelIdForProvider('openrouter', model);
    if (!validation.valid) {
      throw new AiProviderError({
        message: validation.reason || `Unsupported OpenRouter model: ${model}`,
        code: 'MODEL_UNAVAILABLE',
        statusCode: 503,
        provider: 'openrouter',
      });
    }

    const controller = new AbortController();
    const temperature =
      req.temperature !== undefined ? req.temperature : getDefaultTemperature();
    const maxTokens = req.maxTokens !== undefined ? req.maxTokens : getDefaultMaxTokens();

    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': this.getSiteUrl(),
      'X-Title': this.getAppName(),
    };

    const requestBody: Record<string, unknown> = {
      model: validation.normalizedModel,
      temperature,
      max_tokens: maxTokens,
      ...(req.jsonMode ? { response_format: { type: 'json_object' } } : {}),
      ...(req.stream ? { stream: true } : {}),
      messages: [
        { role: 'system', content: req.systemPrompt },
        { role: 'user', content: req.userPrompt },
      ],
    };

    const doFetch = async (): Promise<AdapterExecuteResult> => {
      const res = await fetch(`${this.getBaseUrl()}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers,
        body: JSON.stringify(requestBody),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        const err: any = new Error(
          `OpenRouter HTTP ${res.status}: ${redactSensitiveText(errBody).slice(0, 260)}`
        );
        err.status = res.status;
        throw err;
      }

      if (req.stream && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let fullText = '';
        let resolvedModel = validation.normalizedModel;
        let inputTokens = 0;
        let outputTokens = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            const payload = trimmed.slice(5).trim();
            if (!payload || payload === '[DONE]') continue;
            try {
              const parsed = JSON.parse(payload);
              if (parsed?.model) resolvedModel = String(parsed.model);
              const delta = String(parsed?.choices?.[0]?.delta?.content || '');
              if (delta) {
                fullText += delta;
                req.onStreamChunk?.(delta);
              }
              if (parsed?.usage) {
                inputTokens = Number(parsed.usage.prompt_tokens ?? inputTokens);
                outputTokens = Number(parsed.usage.completion_tokens ?? outputTokens);
              }
            } catch {
              // ignore malformed SSE comment
            }
          }
        }

        const cleanedText = fullText.trim();
        if (!cleanedText) {
          throw new AiProviderError({
            message: 'OpenRouter stream returned an empty completion payload.',
            code: 'INVALID_RESPONSE',
            provider: 'openrouter',
          });
        }
        return {
          text: cleanedText,
          model: resolvedModel,
          inputTokens,
          outputTokens,
          totalTokens: inputTokens + outputTokens,
        };
      }

      const data = (await res.json()) as any;
      if (data?.error) {
        const errMsg = String(data.error?.message || JSON.stringify(data.error));
        const err: any = new Error(`OpenRouter error: ${redactSensitiveText(errMsg).slice(0, 260)}`);
        err.status = Number(data.error?.code || 503);
        throw err;
      }

      const text = String(data?.choices?.[0]?.message?.content || '').trim();
      if (!text) {
        throw new AiProviderError({
          message: 'OpenRouter returned an empty completion payload.',
          code: 'INVALID_RESPONSE',
          provider: 'openrouter',
        });
      }

      const inputTokens = Number(data?.usage?.prompt_tokens ?? 0);
      const outputTokens = Number(data?.usage?.completion_tokens ?? 0);
      const totalTokens = Number(data?.usage?.total_tokens ?? inputTokens + outputTokens);

      return {
        text,
        model: String(data?.model || validation.normalizedModel),
        inputTokens,
        outputTokens,
        totalTokens,
      };
    };

    return runWithTimeout(doFetch(), req.timeoutMs, controller);
  }
}

export interface OpenRouterDiscoveredModel {
  id: string;
  label: string;
  providerFamily: string;
  tier: 'free' | 'cost-effective' | 'balanced' | 'reasoning' | 'image';
  isFree: boolean;
  modality: 'text' | 'image' | 'multimodal';
  contextLength: number | null;
  inRatePer1M: number;
  outRatePer1M: number;
}

let cachedDiscoveredModels: {
  models: OpenRouterDiscoveredModel[];
  liveModelIds: string[];
  source: 'live_openrouter' | 'curated_cache';
  fetchedAt: string;
  expiresAt: number;
  error?: string | null;
} | null = null;

function buildCuratedDiscoveredModels(): OpenRouterDiscoveredModel[] {
  const textAndMultimodal: OpenRouterDiscoveredModel[] = APPROVED_OPENROUTER_MODELS.map((m) => ({
    ...m,
    modality: m.id.includes('gemini') || m.id.includes('gpt-4o') || m.id.includes('claude-3.7') ? 'multimodal' : 'text',
    contextLength: m.id.includes('gemini') ? 1000000 : 128000,
  }));
  return [
    ...textAndMultimodal,
    {
      id: 'openai/gpt-image-2.6-flare',
      label: 'OpenAI GPT Image 2.6 Flare (RTCF Default OpenRouter Image)',
      providerFamily: 'OpenAI',
      tier: 'image',
      isFree: false,
      modality: 'image',
      contextLength: null,
      inRatePer1M: 0,
      outRatePer1M: 0,
    },
    {
      id: OPENROUTER_SUNBURST_MODEL_ID,
      label: 'OpenAI GPT Image 2.6 Sunburst (Premium OpenRouter Image)',
      providerFamily: 'OpenAI',
      tier: 'image',
      isFree: false,
      modality: 'image',
      contextLength: null,
      inRatePer1M: 0,
      outRatePer1M: 0,
    },
  ];
}

export async function discoverOpenRouterModels(forceRefresh = false): Promise<{
  models: OpenRouterDiscoveredModel[];
  liveModelIds: string[];
  source: 'live_openrouter' | 'curated_cache';
  fetchedAt: string;
  error?: string | null;
}> {
  const now = Date.now();
  if (!forceRefresh && cachedDiscoveredModels && cachedDiscoveredModels.expiresAt > now) {
    return {
      models: cachedDiscoveredModels.models,
      liveModelIds: cachedDiscoveredModels.liveModelIds,
      source: cachedDiscoveredModels.source,
      fetchedAt: cachedDiscoveredModels.fetchedAt,
      error: cachedDiscoveredModels.error,
    };
  }

  const baseUrl = (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
  const apiKey = resolveOpenRouterApiKeySync().apiKey;
  const curated = buildCuratedDiscoveredModels();

  try {
    const controller = new AbortController();
    const headers: Record<string, string> = {
      'HTTP-Referer': resolveOpenRouterSiteUrl(),
      'X-Title': (process.env.OPENROUTER_APP_NAME || 'LocalBoost AI').trim() || 'LocalBoost AI',
    };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const res = await runWithTimeout(
      fetch(`${baseUrl}/models`, {
        method: 'GET',
        signal: controller.signal,
        headers,
      }),
      Math.min(getTimeoutMs(), 15_000),
      controller
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${redactSensitiveText(errText).slice(0, 180)}`);
    }

    const payload = (await res.json()) as any;
    const rawList = Array.isArray(payload?.data) ? payload.data : [];
    const byId = new Map<string, OpenRouterDiscoveredModel>();
    for (const c of curated) byId.set(c.id, c);

    for (const item of rawList) {
      const id = String(item?.id || '').trim();
      if (!id) continue;
      const outMods = Array.isArray(item?.architecture?.output_modalities)
        ? item.architecture.output_modalities.map((x: any) => String(x).toLowerCase())
        : [];
      const inMods = Array.isArray(item?.architecture?.input_modalities)
        ? item.architecture.input_modalities.map((x: any) => String(x).toLowerCase())
        : [];

      const isImageOut =
        outMods.includes('image') ||
        id.toLowerCase().includes('gpt-image') ||
        id.toLowerCase().includes('flare') ||
        id.toLowerCase().includes('sunburst');
      const isVisionIn = inMods.includes('image');
      const modality: 'text' | 'image' | 'multimodal' = isImageOut
        ? 'image'
        : isVisionIn
          ? 'multimodal'
          : 'text';

      const promptPrice = Number(item?.pricing?.prompt ?? 0);
      const completionPrice = Number(item?.pricing?.completion ?? 0);
      const isFree =
        isFreeOpenRouterModel(id) ||
        (Number.isFinite(promptPrice) && promptPrice === 0 && Number.isFinite(completionPrice) && completionPrice === 0);
      const existing = byId.get(id);
      byId.set(id, {
        id,
        label: String(item?.name || existing?.label || id).slice(0, 120),
        providerFamily: existing?.providerFamily || id.split('/')[0] || 'OpenRouter',
        tier: modality === 'image' ? 'image' : isFree ? 'free' : existing?.tier || 'balanced',
        isFree,
        modality,
        contextLength: Number(item?.context_length) || existing?.contextLength || null,
        inRatePer1M: Number.isFinite(promptPrice) ? Number((promptPrice * 1_000_000).toFixed(4)) : existing?.inRatePer1M || 0,
        outRatePer1M: Number.isFinite(completionPrice) ? Number((completionPrice * 1_000_000).toFixed(4)) : existing?.outRatePer1M || 0,
      });
    }

    const liveModelIds = rawList
      .map((item: any) => String(item?.id || '').trim())
      .filter(Boolean);
    const models = Array.from(byId.values());
    const fetchedAt = new Date().toISOString();
    cachedDiscoveredModels = {
      models,
      liveModelIds,
      source: 'live_openrouter',
      fetchedAt,
      expiresAt: Date.now() + 10 * 60_000,
      error: null,
    };
    return { models, liveModelIds, source: 'live_openrouter', fetchedAt, error: null };
  } catch (err: any) {
    const fetchedAt = new Date().toISOString();
    const errMsg = redactSensitiveText(String(err?.message || err || 'Model discovery failed'));
    cachedDiscoveredModels = {
      models: curated,
      liveModelIds: [],
      source: 'curated_cache',
      fetchedAt,
      expiresAt: Date.now() + 60_000,
      error: errMsg,
    };
    return { models: curated, liveModelIds: [], source: 'curated_cache', fetchedAt, error: errMsg };
  }
}

export interface SunburstImageRequest {
  prompt: string;
  model?: string;
  quality?: SunburstQuality;
  aspectRatio?: SunburstAspectRatio;
  outputFormat?: SunburstOutputFormat;
  referenceImages?: string[];
  negativePrompt?: string;
  timeoutMs?: number;
}

export interface SunburstImageResult {
  dataUrl: string;
  mimeType: string;
  model: string;
  provider: 'openrouter';
  actualCostUsd: number | null;
  tokensUsed: number;
  metadata: {
    endpoint: string;
    quality: SunburstQuality;
    aspectRatio: SunburstAspectRatio;
    outputFormat: SunburstOutputFormat;
    referenceImageCount: number;
  };
}

let customOpenRouterImageTransport:
  | ((req: SunburstImageRequest & { endpoint: string; payload: Record<string, unknown> }) => Promise<SunburstImageResult>)
  | null = null;

export function __setOpenRouterImageTransportForTest(
  fn:
    | ((req: SunburstImageRequest & { endpoint: string; payload: Record<string, unknown> }) => Promise<SunburstImageResult>)
    | null
) {
  customOpenRouterImageTransport = fn;
}

function resolveImageReferenceInput(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const mediaMatch = trimmed.match(/^(?:https?:\/\/[^/]+)?\/api\/media\/([a-zA-Z0-9._-]+)$/);
  if (mediaMatch) {
    const loaded = loadGeneratedMedia(mediaMatch[1]);
    if (loaded) {
      return `data:${loaded.mimeType};base64,${loaded.buffer.toString('base64')}`;
    }
  }
  return trimmed;
}

const VALID_SUNBURST_QUALITIES = new Set<SunburstQuality>(['low', 'medium', 'high', 'xhigh', 'max']);
const VALID_SUNBURST_RATIOS = new Set<SunburstAspectRatio>([
  '1:1',
  '4:5',
  '5:4',
  '16:9',
  '9:16',
  '3:2',
  '2:3',
  '4:3',
  '3:4',
  'auto',
]);
const VALID_SUNBURST_FORMATS = new Set<SunburstOutputFormat>(['png', 'jpeg', 'webp', 'gif']);

export class OpenRouterImageAdapter {
  private getBaseUrl(): string {
    return (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
  }

  private getApiKey(): string {
    return resolveOpenRouterApiKeySync().apiKey;
  }

  isConfigured(): boolean {
    return Boolean(this.getApiKey()) || Boolean(customOpenRouterImageTransport);
  }

  async generate(req: SunburstImageRequest): Promise<SunburstImageResult> {
    const model = (req.model || OPENROUTER_SUNBURST_MODEL_ID).trim() || OPENROUTER_SUNBURST_MODEL_ID;
    const quality: SunburstQuality = req.quality && VALID_SUNBURST_QUALITIES.has(req.quality) ? req.quality : 'high';
    const aspectRatio: SunburstAspectRatio =
      req.aspectRatio && VALID_SUNBURST_RATIOS.has(req.aspectRatio) ? req.aspectRatio : '1:1';
    const outputFormat: SunburstOutputFormat =
      req.outputFormat && VALID_SUNBURST_FORMATS.has(req.outputFormat) ? req.outputFormat : 'png';

    const cleanRefs = Array.isArray(req.referenceImages)
      ? req.referenceImages.map((s) => resolveImageReferenceInput(s)).filter(Boolean)
      : [];

    // Fold any negativePrompt cleanly into prompt since /images does not take standalone negative_prompt
    const combinedPrompt = req.negativePrompt?.trim()
      ? `${req.prompt.trim()}\nAvoid: ${req.negativePrompt.trim()}`.slice(0, 3900)
      : req.prompt.trim().slice(0, 3900);

    // Strict whitelist of supported OpenRouter GPT Image 2.6 Sunburst parameters
    const requestPayload: Record<string, unknown> = {
      model,
      prompt: combinedPrompt,
      quality,
      aspect_ratio: aspectRatio,
      output_format: outputFormat,
      ...(cleanRefs.length > 0 ? { reference_images: cleanRefs } : {}),
    };

    const endpoint = `${this.getBaseUrl()}/images`;

    if (customOpenRouterImageTransport) {
      return customOpenRouterImageTransport({
        ...req,
        prompt: combinedPrompt,
        quality,
        aspectRatio,
        outputFormat,
        referenceImages: cleanRefs,
        endpoint,
        payload: requestPayload,
      });
    }

    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new AiProviderError({
        message: `OPENROUTER_API_KEY is not configured on the server for ${model}.`,
        code: 'UNCONFIGURED',
        provider: 'openrouter',
      });
    }

    const controller = new AbortController();
    const timeoutMs = req.timeoutMs || Math.max(getTimeoutMs(), 45_000);

    const res = await runWithTimeout(
      fetch(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': resolveOpenRouterSiteUrl(),
          'X-Title': (process.env.OPENROUTER_APP_NAME || 'LocalBoost AI').trim() || 'LocalBoost AI',
        },
        body: JSON.stringify(requestPayload),
      }),
      timeoutMs,
      controller
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      const err: any = new Error(
        `OpenRouter Images HTTP ${res.status}: ${redactSensitiveText(errBody).slice(0, 260)}`
      );
      err.status = res.status;
      throw err;
    }

    const data = (await res.json()) as any;
    const firstItem = Array.isArray(data?.data) ? data.data[0] : data;
    const mimeType = `image/${outputFormat}`;
    let dataUrl = '';

    if (firstItem?.b64_json) {
      const rawB64 = String(firstItem.b64_json).trim();
      dataUrl = rawB64.startsWith('data:') ? rawB64 : `data:${mimeType};base64,${rawB64}`;
    } else if (firstItem?.dataUrl) {
      dataUrl = String(firstItem.dataUrl).trim();
    } else if (firstItem?.url) {
      const remoteUrl = String(firstItem.url).trim();
      if (remoteUrl.startsWith('data:')) {
        dataUrl = remoteUrl;
      } else {
        try {
          const dlRes = await runWithTimeout(fetch(remoteUrl), 15_000);
          if (dlRes.ok) {
            const arrBuf = await dlRes.arrayBuffer();
            const dlMime = dlRes.headers.get('content-type') || mimeType;
            dataUrl = `data:${dlMime};base64,${Buffer.from(arrBuf).toString('base64')}`;
          } else {
            dataUrl = remoteUrl;
          }
        } catch {
          dataUrl = remoteUrl;
        }
      }
    }

    if (!dataUrl) {
      throw new AiProviderError({
        message: `OpenRouter image model (${model}) returned no image payload.`,
        code: 'INVALID_RESPONSE',
        provider: 'openrouter',
      });
    }

    const rawCost = Number(data?.usage?.cost ?? data?.usage?.total_cost);
    const actualCostUsd = Number.isFinite(rawCost) && rawCost >= 0 ? Number(rawCost.toFixed(6)) : null;
    const tokensUsed = Number(data?.usage?.total_tokens ?? 0);

    return {
      dataUrl,
      mimeType,
      model: String(data?.model || model),
      provider: 'openrouter',
      actualCostUsd,
      tokensUsed,
      metadata: {
        endpoint,
        quality,
        aspectRatio,
        outputFormat,
        referenceImageCount: cleanRefs.length,
      },
    };
  }
}

const openRouterImageAdapter = new OpenRouterImageAdapter();

class AIRouterProviderAdapter implements CentralProviderAdapter {
  readonly provider: AiProviderName = 'airouter';
  readonly defaultModel = 'auto';

  isConfigured(): boolean {
    return isAIRouterConfigured();
  }

  async execute(opts: AdapterExecuteRequest): Promise<AdapterExecuteResult> {
    const res = await executeAIRouterCompletion({
      systemPrompt: opts.systemPrompt,
      userPrompt: opts.userPrompt,
      model: opts.model,
      jsonMode: opts.jsonMode,
      temperature: opts.temperature,
      maxTokens: opts.maxTokens,
      timeoutMs: opts.timeoutMs,
    });
    return {
      text: res.text,
      model: res.model,
      inputTokens: res.inputTokens,
      outputTokens: res.outputTokens,
      totalTokens: res.totalTokens,
    };
  }
}

const defaultAdapters: Record<AiProviderName, CentralProviderAdapter> = {
  openrouter: new OpenRouterProviderAdapter(),
  gemini: new GeminiProviderAdapter(),
  openai: new OpenAiProviderAdapter(),
  airouter: new AIRouterProviderAdapter(),
};

let activeAdapters: Record<AiProviderName, CentralProviderAdapter> = { ...defaultAdapters };

export function __setAiProviderAdaptersForTest(
  overrides: Partial<Record<AiProviderName, CentralProviderAdapter>>
) {
  activeAdapters = {
    ...defaultAdapters,
    ...overrides,
  };
}

export function resetAiProviderAdaptersForTest() {
  activeAdapters = { ...defaultAdapters };
  customOpenRouterImageTransport = null;
  cachedDiscoveredModels = null;
  runtimeAiConfigCache.clear();
  runtimeOpenRouterVaultKeys.clear();
  globalVaultedOpenRouterKey = null;
  lastOpenRouterRuntimeState.clear();
  resetAIRouterRuntimeCacheForTest();
}

export interface FreeModelStatusInfo {
  isFreeModel: boolean;
  activeModel: string;
  status:
    | 'active'
    | 'rate_limited'
    | 'quota_exhausted'
    | 'unavailable'
    | 'unconfigured'
    | 'paid_override';
  label: string;
  detail: string;
  lastErrorCode: AiErrorCategory | null;
  paidFallbackBlocked: boolean;
}

const lastOpenRouterRuntimeState = new Map<
  number,
  {
    status: 'healthy' | 'error';
    errorCode: AiErrorCategory | null;
    errorMessage: string | null;
    updatedAt: string;
  }
>();

function recordOpenRouterRuntimeOutcome(
  restaurantId: number,
  outcome: {
    status: 'healthy' | 'error';
    errorCode: AiErrorCategory | null;
    errorMessage: string | null;
  }
) {
  const entry = {
    ...outcome,
    updatedAt: new Date().toISOString(),
  };
  lastOpenRouterRuntimeState.set(restaurantId, entry);
  lastOpenRouterRuntimeState.set(0, entry);
}

export function computeFreeModelStatus(params: {
  restaurantId?: number;
  primaryProvider: AiProviderName;
  openrouterModel: string;
  alternateProvider: AiFallbackProviderName;
  fallbackEnabled: boolean;
  openrouterConfigured: boolean;
}): FreeModelStatusInfo {
  const activeModel = params.openrouterModel || DEFAULT_OPENROUTER_FREE_MODEL;
  const isFreeModel = isFreeOpenRouterModel(activeModel);
  const paidFallbackBlocked = !params.fallbackEnabled || params.alternateProvider === 'none';

  if (!params.openrouterConfigured) {
    return {
      isFreeModel,
      activeModel,
      status: 'unconfigured',
      label: 'API Key Not Configured',
      detail: 'Set OPENROUTER_API_KEY in server environment variables to activate OpenRouter free models.',
      lastErrorCode: 'UNCONFIGURED',
      paidFallbackBlocked,
    };
  }

  if (params.primaryProvider !== 'openrouter' || !isFreeModel) {
    return {
      isFreeModel,
      activeModel,
      status: 'paid_override',
      label: 'Paid / Custom Provider Override',
      detail:
        params.primaryProvider !== 'openrouter'
          ? `Explicitly configured to ${params.primaryProvider.toUpperCase()}.`
          : `Explicitly configured to paid OpenRouter model ${activeModel}.`,
      lastErrorCode: null,
      paidFallbackBlocked,
    };
  }

  const runtime =
    (params.restaurantId ? lastOpenRouterRuntimeState.get(params.restaurantId) : undefined) ||
    lastOpenRouterRuntimeState.get(0);

  if (runtime?.status === 'error') {
    if (runtime.errorCode === 'QUOTA_EXCEEDED') {
      return {
        isFreeModel: true,
        activeModel,
        status: 'quota_exhausted',
        label: 'Free Quota Exhausted',
        detail:
          runtime.errorMessage ||
          'OpenRouter free-model quota is exhausted. No paid fallback was triggered.',
        lastErrorCode: 'QUOTA_EXCEEDED',
        paidFallbackBlocked,
      };
    }
    if (runtime.errorCode === 'RATE_LIMIT') {
      return {
        isFreeModel: true,
        activeModel,
        status: 'rate_limited',
        label: 'Free Model Rate Limited (429)',
        detail:
          runtime.errorMessage ||
          'OpenRouter free tier is temporarily rate-limited. No paid fallback was triggered.',
        lastErrorCode: 'RATE_LIMIT',
        paidFallbackBlocked,
      };
    }
    return {
      isFreeModel: true,
      activeModel,
      status: 'unavailable',
      label: 'Free Model Temporarily Unavailable',
      detail:
        runtime.errorMessage ||
        'OpenRouter free model is temporarily unavailable. No paid fallback was triggered.',
      lastErrorCode: runtime.errorCode,
      paidFallbackBlocked,
    };
  }

  return {
    isFreeModel: true,
    activeModel,
    status: 'active',
    label: `Free Tier Active (${activeModel})`,
    detail: 'All text intelligence routes through OpenRouter free models with zero silent paid fallback.',
    lastErrorCode: null,
    paidFallbackBlocked,
  };
}

// In-memory AI config fallback + cache per restaurant (no API keys stored here)
const runtimeAiConfigCache = new Map<number, AiRestaurantConfig>();

function normalizeProvider(val: unknown, fallback: AiProviderName): AiProviderName {
  const raw = String(val || '').trim().toLowerCase();
  const s = raw === 'google' ? 'gemini' : raw;
  if (s === 'airouter' || s === 'openrouter' || s === 'gemini' || s === 'openai') return s;
  return fallback;
}

function normalizeAlternateProvider(
  val: unknown,
  primary: AiProviderName,
  fallback: AiFallbackProviderName
): AiFallbackProviderName {
  const raw = String(val || '').trim().toLowerCase();
  const s = raw === 'google' ? 'gemini' : raw;
  if (s === 'airouter' || s === 'openrouter' || s === 'gemini' || s === 'openai' || s === 'none') {
    if (s === primary) {
      return primary === 'gemini' ? 'openai' : primary === 'openai' ? 'gemini' : 'none';
    }
    return s;
  }
  if (fallback === primary) {
    return primary === 'gemini' ? 'openai' : primary === 'openai' ? 'gemini' : 'none';
  }
  return fallback;
}

function normalizeImageProvider(val: unknown, fallback: ImageProviderName): ImageProviderName {
  const raw = String(val || '').trim().toLowerCase();
  const s = raw === 'google' ? 'gemini' : raw;
  if (s === 'openrouter' || s === 'poyo' || s === 'gemini') return s;
  return fallback;
}

function normalizeImageFallbackProvider(
  val: unknown,
  primary: ImageProviderName,
  fallback: ImageFallbackProviderName
): ImageFallbackProviderName {
  const raw = String(val || '').trim().toLowerCase();
  const s = raw === 'google' ? 'gemini' : raw;
  if (s === 'openrouter' || s === 'poyo' || s === 'gemini' || s === 'none') {
    return s === primary ? 'none' : s;
  }
  return fallback === primary ? 'none' : fallback;
}

function sanitizeTaskRouting(
  incoming: Partial<Record<AiTaskType, string>> | undefined,
  base: AiTaskModelRouting
): AiTaskModelRouting {
  const result: AiTaskModelRouting = { ...base };
  if (!incoming || typeof incoming !== 'object') return result;
  for (const item of AI_TASK_CATALOG) {
    const raw = incoming[item.taskId];
    if (typeof raw === 'string' && raw.trim()) {
      result[item.taskId] = raw.trim().slice(0, 120);
    }
  }
  return result;
}

export async function getRestaurantAiConfig(
  restaurantId: number,
  ownerUid?: string,
  idToken?: string
): Promise<AiRestaurantConfig> {
  await loadOpenRouterVaultKeyFromFirestore({ restaurantId, idToken });
  const defaults = getEnvDefaultAiConfig();
  const base: AiRestaurantConfig = {
    id: 1,
    restaurantId,
    ownerUid: ownerUid || 'system',
    ...defaults,
    updatedByUid: null,
    updatedAt: new Date(0).toISOString(),
  };

  const cached = runtimeAiConfigCache.get(restaurantId);
  if (cached && (!idToken || idToken === 'test-token')) {
    return cached;
  }

  if (idToken && idToken !== 'test-token' && restaurantId > 0) {
    try {
      const stored = await getDoc<Partial<AiRestaurantConfig>>(
        `restaurants/${restaurantId}/aiConfigs/1`,
        idToken
      );
      if (stored) {
        const primaryProvider = normalizeProvider(stored.primaryProvider, defaults.primaryProvider);
        const alternateProvider = normalizeAlternateProvider(
          stored.alternateProvider,
          primaryProvider,
          primaryProvider === 'gemini'
            ? 'openai'
            : primaryProvider === 'openai'
              ? 'gemini'
              : defaults.alternateProvider
        );
        const openrouterModel =
          (typeof stored.openrouterModel === 'string' && stored.openrouterModel.trim()) ||
          defaults.openrouterModel;
        const defaultImageProvider = normalizeImageProvider(
          stored.defaultImageProvider,
          defaults.defaultImageProvider
        );
        const imageFallbackProvider = normalizeImageFallbackProvider(
          stored.imageFallbackProvider,
          defaultImageProvider,
          defaults.imageFallbackProvider
        );
        const merged: AiRestaurantConfig = {
          ...base,
          ...stored,
          primaryProvider,
          alternateProvider,
          openrouterModel,
          airouterModel:
            (typeof stored.airouterModel === 'string' && stored.airouterModel.trim()) ||
            defaults.airouterModel,
          geminiModel: stored.geminiModel || defaults.geminiModel,
          geminiImageModel: stored.geminiImageModel || defaults.geminiImageModel,
          openaiModel: stored.openaiModel || defaults.openaiModel,
          fallbackEnabled:
            typeof stored.fallbackEnabled === 'boolean'
              ? stored.fallbackEnabled
              : defaults.fallbackEnabled,
          approvePaidFallback:
            typeof stored.approvePaidFallback === 'boolean'
              ? stored.approvePaidFallback
              : defaults.approvePaidFallback,
          defaultImageProvider,
          defaultImageModel:
            (typeof stored.defaultImageModel === 'string' && stored.defaultImageModel.trim()) ||
            defaults.defaultImageModel,
          imageFallbackEnabled:
            typeof stored.imageFallbackEnabled === 'boolean'
              ? stored.imageFallbackEnabled
              : defaults.imageFallbackEnabled,
          imageFallbackProvider,
          taskRouting: sanitizeTaskRouting(
            stored.taskRouting,
            buildDefaultTaskRouting(openrouterModel)
          ),
          environment: detectAiEnvironmentProfile(),
        };
        setPreferredTextAiProvider(merged.primaryProvider);
        if (merged.airouterModel && merged.airouterModel !== 'auto') {
          setConfiguredAIRouterModel(merged.airouterModel);
        }
        runtimeAiConfigCache.set(restaurantId, merged);
        return merged;
      }
    } catch {
      // Fall back safely to runtime cache or env defaults if document does not exist yet
    }
  }

  return cached || base;
}

export async function updateRestaurantAiConfig(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
  primaryProvider?: AiProviderName | 'google';
  alternateProvider?: AiFallbackProviderName | 'google';
  openrouterModel?: string;
  airouterModel?: string;
  geminiModel?: string;
  openaiModel?: string;
  fallbackEnabled?: boolean;
  approvePaidFallback?: boolean;
  defaultImageProvider?: ImageProviderName | 'google';
  defaultImageModel?: string;
  imageFallbackEnabled?: boolean;
  imageFallbackProvider?: ImageFallbackProviderName | 'google';
  taskRouting?: Partial<Record<AiTaskType, string>>;
  openrouterApiKey?: string;
  approveProductionOverwrite?: boolean;
  approvePaidModel?: boolean;
}): Promise<AiRestaurantConfig> {
  const current = await getRestaurantAiConfig(params.restaurantId, params.ownerUid, params.idToken);

  if (typeof params.openrouterApiKey === 'string') {
    await saveOpenRouterVaultKey({
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      idToken: params.idToken,
      apiKey: params.openrouterApiKey,
      approveProductionOverwrite: params.approveProductionOverwrite,
    });
  }

  const nextPrimary: AiProviderName = normalizeProvider(
    params.primaryProvider,
    current.primaryProvider
  );

  let defaultAltForPrimary: AiFallbackProviderName = current.alternateProvider;
  if (params.primaryProvider && !params.alternateProvider) {
    if (nextPrimary === 'gemini') defaultAltForPrimary = 'openai';
    else if (nextPrimary === 'openai') defaultAltForPrimary = 'gemini';
    else defaultAltForPrimary = current.alternateProvider === nextPrimary ? 'none' : current.alternateProvider;
  }

  const nextAlt: AiFallbackProviderName = normalizeAlternateProvider(
    params.alternateProvider,
    nextPrimary,
    defaultAltForPrimary
  );

  const nextOpenRouterModel =
    typeof params.openrouterModel === 'string' && params.openrouterModel.trim()
      ? params.openrouterModel.trim().slice(0, 120)
      : current.openrouterModel;

  const nextAiRouterModel =
    typeof params.airouterModel === 'string' && params.airouterModel.trim()
      ? params.airouterModel.trim().slice(0, 120)
      : current.airouterModel || 'auto';

  const nextGeminiModel =
    typeof params.geminiModel === 'string' && params.geminiModel.trim()
      ? params.geminiModel.trim().slice(0, 120)
      : current.geminiModel;

  const nextOpenAiModel =
    typeof params.openaiModel === 'string' && params.openaiModel.trim()
      ? params.openaiModel.trim().slice(0, 120)
      : current.openaiModel;

  const nextImageProvider = normalizeImageProvider(
    params.defaultImageProvider,
    current.defaultImageProvider
  );
  const nextImageModel =
    typeof params.defaultImageModel === 'string' && params.defaultImageModel.trim()
      ? params.defaultImageModel.trim().slice(0, 120)
      : current.defaultImageModel;
  const nextImageFallbackProvider = normalizeImageFallbackProvider(
    params.imageFallbackProvider,
    nextImageProvider,
    current.imageFallbackProvider
  );
  const nextImageFallbackEnabled =
    typeof params.imageFallbackEnabled === 'boolean'
      ? params.imageFallbackEnabled && nextImageFallbackProvider !== 'none'
      : current.imageFallbackEnabled && nextImageFallbackProvider !== 'none';

  // Validate model IDs against configured providers
  if (typeof params.airouterModel === 'string' && params.airouterModel.trim()) {
    const check = validateModelIdForProvider('airouter', nextAiRouterModel);
    if (!check.valid) {
      throw new AiProviderError({
        message: check.reason || 'Invalid AIRouter model ID.',
        code: 'INVALID_INPUT',
        provider: 'airouter',
      });
    }
  }
  if (typeof params.openrouterModel === 'string' && params.openrouterModel.trim()) {
    const check = validateModelIdForProvider('openrouter', nextOpenRouterModel);
    if (!check.valid) {
      throw new AiProviderError({
        message: check.reason || 'Invalid OpenRouter model ID.',
        code: 'INVALID_INPUT',
        provider: 'openrouter',
      });
    }
    if (!isFreeOpenRouterModel(nextOpenRouterModel) && !params.approvePaidModel) {
      throw new AiProviderError({
        message: `Paid OpenRouter model "${nextOpenRouterModel}" requires explicit approval (approvePaidModel=true). Use "openrouter/free" or a ":free" model for zero-cost operation.`,
        code: 'INVALID_INPUT',
        provider: 'openrouter',
      });
    }
  }
  if (typeof params.geminiModel === 'string' && params.geminiModel.trim()) {
    const check = validateModelIdForProvider('gemini', nextGeminiModel);
    if (!check.valid) {
      throw new AiProviderError({
        message: check.reason || 'Invalid Gemini model ID.',
        code: 'INVALID_INPUT',
        provider: 'gemini',
      });
    }
  }
  if (typeof params.openaiModel === 'string' && params.openaiModel.trim()) {
    const check = validateModelIdForProvider('openai', nextOpenAiModel);
    if (!check.valid) {
      throw new AiProviderError({
        message: check.reason || 'Invalid OpenAI model ID.',
        code: 'INVALID_INPUT',
        provider: 'openai',
      });
    }
  }

  // If openrouterModel changed and no custom taskRouting was explicitly sent, update tasks that were using the previous default
  const baseRouting = { ...current.taskRouting };
  if (
    typeof params.openrouterModel === 'string' &&
    params.openrouterModel.trim() &&
    params.openrouterModel.trim() !== current.openrouterModel
  ) {
    for (const item of AI_TASK_CATALOG) {
      if (!baseRouting[item.taskId] || baseRouting[item.taskId] === current.openrouterModel) {
        baseRouting[item.taskId] = nextOpenRouterModel;
      }
    }
  }
  const nextTaskRouting = sanitizeTaskRouting(params.taskRouting, baseRouting);
  if (params.taskRouting && nextPrimary === 'openrouter') {
    for (const [taskKey, modelVal] of Object.entries(params.taskRouting)) {
      if (typeof modelVal === 'string' && modelVal.trim()) {
        const v = validateModelIdForProvider('openrouter', modelVal.trim());
        if (!v.valid) {
          throw new AiProviderError({
            message: `Invalid model for task ${taskKey}: ${v.reason}`,
            code: 'INVALID_INPUT',
            provider: 'openrouter',
          });
        }
        if (!isFreeOpenRouterModel(v.normalizedModel) && !params.approvePaidModel) {
          throw new AiProviderError({
            message: `Paid OpenRouter model "${v.normalizedModel}" for task "${taskKey}" requires explicit approval (approvePaidModel=true).`,
            code: 'INVALID_INPUT',
            provider: 'openrouter',
          });
        }
      }
    }
  }

  const nextFallbackEnabled =
    typeof params.fallbackEnabled === 'boolean' ? params.fallbackEnabled : current.fallbackEnabled;

  const nextDoc: AiRestaurantConfig = {
    id: 1,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    primaryProvider: nextPrimary,
    alternateProvider: nextAlt,
    openrouterModel: nextOpenRouterModel,
    airouterModel: nextAiRouterModel,
    geminiModel: nextGeminiModel,
    geminiImageModel: current.geminiImageModel,
    openaiModel: nextOpenAiModel,
    fallbackEnabled: nextFallbackEnabled && nextAlt !== 'none',
    approvePaidFallback:
      typeof params.approvePaidFallback === 'boolean'
        ? params.approvePaidFallback
        : current.approvePaidFallback,
    defaultImageProvider: nextImageProvider,
    defaultImageModel: nextImageModel,
    imageFallbackEnabled: nextImageFallbackEnabled,
    imageFallbackProvider: nextImageFallbackProvider,
    taskRouting: nextTaskRouting,
    environment: detectAiEnvironmentProfile(),
    updatedByUid: params.ownerUid,
    updatedAt: new Date().toISOString(),
  };

  setPreferredTextAiProvider(nextDoc.primaryProvider);
  if (nextDoc.airouterModel && nextDoc.airouterModel !== 'auto') {
    setConfiguredAIRouterModel(nextDoc.airouterModel);
  }
  runtimeAiConfigCache.set(params.restaurantId, nextDoc);
  if (params.idToken && params.idToken !== 'test-token') {
    try {
      await setDoc(`restaurants/${params.restaurantId}/aiConfigs/1`, nextDoc, params.idToken);
    } catch (err: any) {
      if (err?.status !== 403) {
        throw err;
      }
    }
  }
  return nextDoc;
}

export async function resetRestaurantAiConfig(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
}): Promise<AiRestaurantConfig> {
  runtimeAiConfigCache.delete(params.restaurantId);
  const defaults = getEnvDefaultAiConfig();
  const resetDoc: AiRestaurantConfig = {
    id: 1,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    ...defaults,
    updatedByUid: params.ownerUid,
    updatedAt: new Date().toISOString(),
  };
  runtimeAiConfigCache.set(params.restaurantId, resetDoc);
  if (params.idToken && params.idToken !== 'test-token') {
    try {
      await setDoc(`restaurants/${params.restaurantId}/aiConfigs/1`, resetDoc, params.idToken);
    } catch (err: any) {
      if (err?.status !== 403) {
        throw err;
      }
    }
  }
  return resetDoc;
}

// In-memory telemetry ring buffer + Firestore aiRuns audit log
interface TelemetryRecord {
  id: number;
  restaurantId: number;
  requestId: string;
  moduleId: string;
  taskType?: AiTaskType;
  modality: 'text' | 'image' | 'vision';
  agentName: string;
  provider: string;
  model: string;
  promptVersion: string;
  tokensUsed: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number | null;
  durationMs: number;
  fallbackUsed: boolean;
  fallbackReason: string | null;
  status: 'success' | 'error';
  errorCode?: AiErrorCategory | null;
  errorMessage: string | null;
  createdAt: string;
}

const recentTelemetryBuffer: TelemetryRecord[] = [];
const MAX_TELEMETRY_BUFFER = 300;

function pushTelemetryBuffer(entry: TelemetryRecord) {
  recentTelemetryBuffer.push(entry);
  if (recentTelemetryBuffer.length > MAX_TELEMETRY_BUFFER) {
    recentTelemetryBuffer.splice(0, recentTelemetryBuffer.length - MAX_TELEMETRY_BUFFER);
  }
}

export async function logProviderAiRun(params: {
  restaurantId: number;
  ownerUid?: string;
  idToken?: string;
  requestId?: string;
  moduleId?: string;
  taskType?: AiTaskType;
  modality?: 'text' | 'image' | 'vision';
  agentName: string;
  provider: string;
  model: string;
  promptVersion?: string;
  inputSummary: string;
  outputSummary: string;
  tokensUsed: number;
  inputTokens?: number;
  outputTokens?: number;
  estimatedCostUsd?: number | null;
  durationMs: number;
  fallbackUsed?: boolean;
  fallbackReason?: string | null;
  status: 'success' | 'error';
  errorCode?: AiErrorCategory | null;
  errorMessage?: string;
}) {
  const id = nextNumericId();
  const createdAt = new Date().toISOString();
  const requestId = (params.requestId || generateRequestId()).slice(0, 80);
  const moduleId = (params.moduleId || 'general').slice(0, 80);
  const modality: 'text' | 'image' | 'vision' =
    params.modality ||
    (params.agentName.toLowerCase().includes('image') || params.model.includes('sunburst') || params.model.includes('banana') || params.model.includes('flux')
      ? 'image'
      : params.agentName.toLowerCase().includes('vision')
        ? 'vision'
        : 'text');

  pushTelemetryBuffer({
    id,
    restaurantId: params.restaurantId,
    requestId,
    moduleId,
    taskType: params.taskType,
    modality,
    agentName: params.agentName,
    provider: params.provider,
    model: params.model,
    promptVersion: params.promptVersion || 'v1.0',
    tokensUsed: Math.max(0, Math.round(params.tokensUsed || 0)),
    inputTokens: Math.max(0, Math.round(params.inputTokens || 0)),
    outputTokens: Math.max(0, Math.round(params.outputTokens || 0)),
    estimatedCostUsd: params.estimatedCostUsd ?? null,
    durationMs: Math.max(0, Math.round(params.durationMs || 0)),
    fallbackUsed: Boolean(params.fallbackUsed),
    fallbackReason: params.fallbackReason ? redactSensitiveText(params.fallbackReason).slice(0, 300) : null,
    status: params.status,
    errorCode: params.errorCode ?? null,
    errorMessage: params.errorMessage ? redactSensitiveText(params.errorMessage).slice(0, 900) : null,
    createdAt,
  });

  if (!params.idToken || params.idToken === 'test-token' || !params.ownerUid || params.restaurantId <= 0) return;
  const baseRunDoc = {
    id,
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    agentName: params.agentName.slice(0, 120),
    provider: params.provider.slice(0, 80),
    model: params.model.slice(0, 120),
    promptVersion: (params.promptVersion || 'v1.0').slice(0, 60),
    inputSummary: redactSensitiveText(`[${moduleId}] ${params.inputSummary}`).slice(0, 900),
    outputSummary: redactSensitiveText(
      `${params.fallbackUsed ? '[FALLBACK] ' : ''}${params.outputSummary}`
    ).slice(0, 900),
    tokensUsed: Math.max(0, Math.round(params.tokensUsed || 0)),
    durationMs: Math.max(0, Math.round(params.durationMs || 0)),
    status: params.status,
    errorMessage: params.errorMessage ? redactSensitiveText(params.errorMessage).slice(0, 900) : null,
    createdAt,
  };

  try {
    await setDoc(
      `restaurants/${params.restaurantId}/aiRuns/${id}`,
      {
        ...baseRunDoc,
        requestId,
        moduleId,
        promptTokens: Math.max(0, Math.round(params.inputTokens || 0)),
        completionTokens: Math.max(0, Math.round(params.outputTokens || 0)),
        estimatedCostUsd: params.estimatedCostUsd ?? null,
        fallbackUsed: Boolean(params.fallbackUsed),
        fallbackReason: params.fallbackReason ? redactSensitiveText(params.fallbackReason).slice(0, 400) : null,
      },
      params.idToken
    );
  } catch (err: any) {
    if (err?.status === 403) {
      try {
        await setDoc(`restaurants/${params.restaurantId}/aiRuns/${id}`, baseRunDoc, params.idToken);
        return;
      } catch (retryErr) {
        console.error('AI run base log error:', redactSensitiveText(String((retryErr as any)?.message || retryErr)));
        return;
      }
    }
    console.error('AI run log error:', redactSensitiveText(String(err?.message || err)));
  }
}

// Idempotency protection for concurrent / retried business calls
const idempotencyInFlight = new Map<string, Promise<any>>();
const idempotencyCompleted = new Map<string, { value: any; expiresAt: number }>();

export async function executeWithIdempotency<T>(
  key: string | undefined,
  fn: () => Promise<T>,
  ttlMs = 45_000
): Promise<T> {
  if (!key) return fn();
  const now = Date.now();
  const cached = idempotencyCompleted.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.value as T;
  }
  const existingPromise = idempotencyInFlight.get(key);
  if (existingPromise) {
    return existingPromise as Promise<T>;
  }

  const p = fn()
    .then((result) => {
      idempotencyCompleted.set(key, { value: result, expiresAt: Date.now() + ttlMs });
      // Prune stale entries
      if (idempotencyCompleted.size > 200) {
        const cutoff = Date.now();
        for (const [k, v] of idempotencyCompleted.entries()) {
          if (v.expiresAt <= cutoff) idempotencyCompleted.delete(k);
        }
      }
      return result;
    })
    .finally(() => {
      idempotencyInFlight.delete(key);
    });

  idempotencyInFlight.set(key, p);
  return p;
}

export function extractFirstJsonObject(raw: string): any {
  const cleaned = String(raw || '')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const startObj = cleaned.indexOf('{');
    const endObj = cleaned.lastIndexOf('}');
    const startArr = cleaned.indexOf('[');
    const endArr = cleaned.lastIndexOf(']');

    if (startArr >= 0 && (startObj < 0 || startArr < startObj) && endArr > startArr) {
      return JSON.parse(cleaned.slice(startArr, endArr + 1));
    }
    if (startObj >= 0 && endObj > startObj) {
      return JSON.parse(cleaned.slice(startObj, endObj + 1));
    }
    throw new AiProviderError({
      message: 'Could not parse structured JSON from AI provider response.',
      code: 'INVALID_RESPONSE',
    });
  }
}

export interface UnifiedTextOptions {
  restaurantId: number;
  ownerUid?: string;
  idToken?: string;
  moduleId: PromptModuleId | string;
  taskType?: AiTaskType;
  modelOverride?: string;
  agentName: string;
  promptId?: string;
  promptVersion?: string;
  systemPrompt: string;
  userPrompt: string;
  inputSummary?: string;
  temperature?: number;
  maxTokens?: number;
  stream?: boolean;
  onStreamChunk?: (chunk: string) => void;
  timeoutMs?: number;
  idempotencyKey?: string;
  requestId?: string;
  preferredProvider?: 'auto' | AiProviderName;
  disableFallback?: boolean;
}

export interface UnifiedStructuredOptions<T> extends UnifiedTextOptions {
  responseSchema?: unknown;
  validate: (parsed: any) => T;
}

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function resolvePromptMetadata(opts: UnifiedTextOptions): { version: string; agentName: string } {
  if (opts.promptId) {
    const def = getPromptDefinition(opts.promptId);
    if (def) {
      return {
        version: opts.promptVersion || def.version,
        agentName: opts.agentName || def.agentName,
      };
    }
  }
  return {
    version: opts.promptVersion || 'v1.0.0',
    agentName: opts.agentName,
  };
}

export function getModelForProvider(
  config: Pick<AiRestaurantConfig, 'airouterModel' | 'openrouterModel' | 'geminiModel' | 'openaiModel' | 'taskRouting'>,
  provider: AiProviderName,
  taskType?: AiTaskType
): string {
  if (provider === 'airouter') {
    return (
      config.airouterModel ||
      getConfiguredAIRouterModel() ||
      (process.env.AIROUTER_DEFAULT_MODEL || '').trim() ||
      'auto'
    );
  }
  if (provider === 'openrouter') {
    if (taskType && config.taskRouting?.[taskType]) {
      return config.taskRouting[taskType];
    }
    return config.openrouterModel || DEFAULT_OPENROUTER_FREE_MODEL;
  }
  if (provider === 'openai') {
    return config.openaiModel || 'gpt-4o-mini';
  }
  return config.geminiModel || 'gemini-4-hydrogen';
}

async function runCoreCompletion<T>(
  opts: UnifiedTextOptions,
  options: {
    jsonMode: boolean;
    responseSchema?: unknown;
    validate?: (parsed: any) => T;
  }
): Promise<NormalizedAiResponse<T>> {
  const requestId = opts.requestId || generateRequestId();

  // Caller input validation BEFORE invoking any AI provider
  if (!String(opts.userPrompt || '').trim() || !String(opts.systemPrompt || '').trim()) {
    throw new AiProviderError({
      message: 'Both systemPrompt and userPrompt must be non-empty strings.',
      code: 'INVALID_INPUT',
      requestId,
    });
  }

  const startAll = Date.now();
  const promptMeta = resolvePromptMetadata(opts);
  const taskType = resolveAiTaskType({
    taskType: opts.taskType,
    promptId: opts.promptId,
    moduleId: String(opts.moduleId),
    agentName: opts.agentName,
  });
  const config = await getRestaurantAiConfig(opts.restaurantId, opts.ownerUid, opts.idToken);

  const primaryProvider: AiProviderName =
    opts.preferredProvider === 'airouter' ||
    opts.preferredProvider === 'openrouter' ||
    opts.preferredProvider === 'gemini' ||
    opts.preferredProvider === 'openai'
      ? opts.preferredProvider
      : config.primaryProvider;

  // Never auto-substitute Gemini or OpenAI as fallback when primary is OpenRouter unless explicitly configured.
  let alternateProvider: AiFallbackProviderName = config.alternateProvider;
  if (alternateProvider === primaryProvider) {
    alternateProvider =
      primaryProvider === 'gemini'
        ? 'openai'
        : primaryProvider === 'openai'
          ? 'gemini'
          : 'none';
  }

  const primaryModel =
    opts.modelOverride?.trim() || getModelForProvider(config, primaryProvider, taskType);
  const alternateModel =
    alternateProvider !== 'none'
      ? getModelForProvider(config, alternateProvider, taskType)
      : '';
  const timeoutMs = opts.timeoutMs || getTimeoutMs();
  const maxRetries = getMaxRetries();

  const executeSingleProvider = async (
    provider: AiProviderName,
    model: string
  ): Promise<{ result: AdapterExecuteResult; parsedValue: T }> => {
    const modelCheck = validateModelIdForProvider(provider, model);
    if (!modelCheck.valid) {
      throw new AiProviderError({
        message: modelCheck.reason || `Unsupported model "${model}" for provider ${provider}.`,
        code: 'MODEL_UNAVAILABLE',
        statusCode: 503,
        provider,
        requestId,
      });
    }

    const adapter = activeAdapters[provider];
    if (!adapter || !adapter.isConfigured()) {
      throw new AiProviderError({
        message: `${provider.toUpperCase()} API key is not configured on the server.`,
        code: 'UNCONFIGURED',
        provider,
        requestId,
      });
    }

    const res = await adapter.execute({
      systemPrompt: opts.systemPrompt,
      userPrompt: opts.userPrompt,
      model: modelCheck.normalizedModel,
      jsonMode: options.jsonMode,
      responseSchema: provider === 'gemini' ? options.responseSchema : undefined,
      temperature: opts.temperature,
      maxTokens: opts.maxTokens,
      stream: Boolean(opts.stream && !options.jsonMode),
      onStreamChunk: opts.onStreamChunk,
      timeoutMs,
    });

    if (options.jsonMode) {
      const parsed = extractFirstJsonObject(res.text);
      const validated = options.validate ? options.validate(parsed) : (parsed as T);
      return { result: res, parsedValue: validated };
    }
    const validated = options.validate ? options.validate(res.text) : (res.text as unknown as T);
    return { result: res, parsedValue: validated };
  };

  let attempts = 0;
  let lastPrimaryError: { category: AiErrorCategory; statusCode: number; message: string } | null = null;

  const primaryAdapterConfigured = Boolean(activeAdapters[primaryProvider]?.isConfigured());
  const retryLimit = primaryAdapterConfigured ? maxRetries : 0;

  for (let i = 0; i <= retryLimit; i += 1) {
    attempts += 1;
    try {
      const { result, parsedValue } = await executeSingleProvider(primaryProvider, primaryModel);
      const durationMs = Date.now() - startAll;
      const estimatedCostUsd = estimateCostUsd(
        primaryProvider,
        result.model,
        result.inputTokens,
        result.outputTokens
      );

      if (primaryProvider === 'openrouter') {
        recordOpenRouterRuntimeOutcome(opts.restaurantId, {
          status: 'healthy',
          errorCode: null,
          errorMessage: null,
        });
      }

      await logProviderAiRun({
        restaurantId: opts.restaurantId,
        ownerUid: opts.ownerUid,
        idToken: opts.idToken,
        requestId,
        moduleId: String(opts.moduleId),
        taskType,
        agentName: promptMeta.agentName,
        provider: primaryProvider,
        model: result.model,
        promptVersion: promptMeta.version,
        inputSummary: opts.inputSummary || opts.userPrompt.slice(0, 300),
        outputSummary: result.text.slice(0, 400),
        tokensUsed: result.totalTokens,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        estimatedCostUsd,
        durationMs,
        fallbackUsed: false,
        status: 'success',
      });

      return {
        provider: primaryProvider,
        model: result.model,
        response: parsedValue,
        rawText: result.text,
        tokenUsage: {
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          totalTokens: result.totalTokens,
        },
        estimatedCostUsd,
        durationMs,
        requestId,
        fallbackStatus: {
          fallbackEnabled: config.fallbackEnabled,
          fallbackTriggered: false,
          primaryProvider,
          primaryModel,
          fallbackReason: null,
          attempts,
        },
        error: null,
      };
    } catch (err: any) {
      const classified = classifyAiError(err, primaryProvider);
      lastPrimaryError = classified;

      if (!isRetryEligible(classified.category) || i >= retryLimit) {
        break;
      }
      await sleep(120 * (i + 1));
    }
  }

  // Strict fallback gate: NEVER fallback when disabled or alternateProvider is 'none'.
  // When approvePaidFallback is explicitly enabled, auth/rate-limit/quota/timeout/service errors fall back to the configured alternate provider (Gemini).
  const primaryCategory = lastPrimaryError?.category || 'SERVICE_UNAVAILABLE';
  const fallbackTarget: AiProviderName | null =
    config.fallbackEnabled && alternateProvider !== 'none' ? alternateProvider : null;

  const shouldFallback =
    !opts.disableFallback &&
    config.fallbackEnabled &&
    fallbackTarget !== null &&
    isFallbackEligible(primaryCategory, Boolean(config.approvePaidFallback)) &&
    Boolean(activeAdapters[fallbackTarget]?.isConfigured());

  if (shouldFallback && fallbackTarget) {
    const resolvedAltModel =
      alternateModel || getModelForProvider(config, fallbackTarget, taskType);
    attempts += 1;
    try {
      const { result, parsedValue } = await executeSingleProvider(fallbackTarget, resolvedAltModel);
      const durationMs = Date.now() - startAll;
      const estimatedCostUsd = estimateCostUsd(
        fallbackTarget,
        result.model,
        result.inputTokens,
        result.outputTokens
      );
      const fallbackReason = `${primaryProvider.toUpperCase()} ${primaryCategory}: ${lastPrimaryError?.message || 'failed'}`;

      await logProviderAiRun({
        restaurantId: opts.restaurantId,
        ownerUid: opts.ownerUid,
        idToken: opts.idToken,
        requestId,
        moduleId: String(opts.moduleId),
        taskType,
        modality: 'text',
        agentName: promptMeta.agentName,
        provider: fallbackTarget,
        model: result.model,
        promptVersion: promptMeta.version,
        inputSummary: opts.inputSummary || opts.userPrompt.slice(0, 300),
        outputSummary: result.text.slice(0, 400),
        tokensUsed: result.totalTokens,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        estimatedCostUsd,
        durationMs,
        fallbackUsed: true,
        fallbackReason,
        status: 'success',
      });

      return {
        provider: fallbackTarget,
        model: result.model,
        response: parsedValue,
        rawText: result.text,
        tokenUsage: {
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          totalTokens: result.totalTokens,
        },
        estimatedCostUsd,
        durationMs,
        requestId,
        fallbackStatus: {
          fallbackEnabled: config.fallbackEnabled,
          fallbackTriggered: true,
          primaryProvider,
          primaryModel,
          fallbackReason,
          attempts,
        },
        error: null,
      };
    } catch (altErr: any) {
      const altClassified = classifyAiError(altErr, fallbackTarget);
      const durationMs = Date.now() - startAll;
      const combinedMsg = `Primary (${primaryProvider}) failed [${primaryCategory}: ${lastPrimaryError?.message}] and fallback (${fallbackTarget}) failed [${altClassified.category}: ${altClassified.message}].`;

      await logProviderAiRun({
        restaurantId: opts.restaurantId,
        ownerUid: opts.ownerUid,
        idToken: opts.idToken,
        requestId,
        moduleId: String(opts.moduleId),
        taskType,
        modality: 'text',
        agentName: promptMeta.agentName,
        provider: fallbackTarget,
        model: resolvedAltModel,
        promptVersion: promptMeta.version,
        inputSummary: opts.inputSummary || opts.userPrompt.slice(0, 300),
        outputSummary: '',
        tokensUsed: 0,
        durationMs,
        fallbackUsed: true,
        fallbackReason: lastPrimaryError?.message || null,
        status: 'error',
        errorCode: altClassified.category,
        errorMessage: combinedMsg,
      });

      throw new AiProviderError({
        message: combinedMsg,
        code: altClassified.category,
        statusCode: altClassified.statusCode,
        requestId,
        provider: fallbackTarget,
        fallbackAttempted: true,
      });
    }
  }

  // Primary failed and fallback did not run
  const durationMs = Date.now() - startAll;
  const allUnconfigured =
    !activeAdapters[primaryProvider]?.isConfigured() &&
    (!fallbackTarget || !activeAdapters[fallbackTarget]?.isConfigured());
  const finalCategory = allUnconfigured ? 'UNCONFIGURED' : primaryCategory;
  const finalMsg = allUnconfigured
    ? 'OpenRouter API key is not configured. Set OPENROUTER_API_KEY in server environment variables (default free model: openrouter/free).'
    : lastPrimaryError?.message || 'AI execution failed.';

  if (primaryProvider === 'openrouter') {
    recordOpenRouterRuntimeOutcome(opts.restaurantId, {
      status: 'error',
      errorCode: finalCategory,
      errorMessage: finalMsg,
    });
  }

  await logProviderAiRun({
    restaurantId: opts.restaurantId,
    ownerUid: opts.ownerUid,
    idToken: opts.idToken,
    requestId,
    moduleId: String(opts.moduleId),
    taskType,
    modality: 'text',
    agentName: promptMeta.agentName,
    provider: primaryProvider,
    model: primaryModel,
    promptVersion: promptMeta.version,
    inputSummary: opts.inputSummary || opts.userPrompt.slice(0, 300),
    outputSummary: '',
    tokensUsed: 0,
    durationMs,
    fallbackUsed: false,
    status: 'error',
    errorCode: finalCategory,
    errorMessage: finalMsg,
  });

  throw new AiProviderError({
    message: finalMsg,
    code: finalCategory,
    statusCode: mapCategoryToHttpStatus(finalCategory),
    requestId,
    provider: primaryProvider,
    fallbackAttempted: false,
  });
}

// =============================================================================
// UNIFIED PUBLIC PROVIDER INTERFACE CONTRACT
// =============================================================================

export async function generateText(opts: UnifiedTextOptions): Promise<NormalizedAiResponse<string>> {
  return executeWithIdempotency(
    opts.idempotencyKey ? `text:${opts.restaurantId}:${opts.moduleId}:${opts.idempotencyKey}` : undefined,
    () => runCoreCompletion<string>(opts, { jsonMode: false })
  );
}

export async function generateTextStream(
  opts: UnifiedTextOptions & { onStreamChunk: (chunk: string) => void }
): Promise<NormalizedAiResponse<string>> {
  return runCoreCompletion<string>({ ...opts, stream: true }, { jsonMode: false });
}

export async function generateStructuredOutput<T>(
  opts: UnifiedStructuredOptions<T>
): Promise<NormalizedAiResponse<T>> {
  return executeWithIdempotency(
    opts.idempotencyKey
      ? `struct:${opts.restaurantId}:${opts.moduleId}:${opts.idempotencyKey}`
      : undefined,
    () =>
      runCoreCompletion<T>(opts, {
        jsonMode: true,
        responseSchema: opts.responseSchema,
        validate: opts.validate,
      })
  );
}

export async function analyseBusinessData<T>(
  opts: UnifiedStructuredOptions<T>
): Promise<NormalizedAiResponse<T>> {
  return generateStructuredOutput(opts);
}

export async function generateRecommendations<T>(
  opts: UnifiedStructuredOptions<T>
): Promise<NormalizedAiResponse<T>> {
  return generateStructuredOutput(opts);
}

export async function analyseReviews<T>(
  opts: UnifiedStructuredOptions<T>
): Promise<NormalizedAiResponse<T>> {
  return generateStructuredOutput(opts);
}

export async function analyseCustomers<T>(
  opts: UnifiedStructuredOptions<T>
): Promise<NormalizedAiResponse<T>> {
  return generateStructuredOutput(opts);
}

export async function generateActionPlan<T>(
  opts: UnifiedStructuredOptions<T>
): Promise<NormalizedAiResponse<T>> {
  return generateStructuredOutput(opts);
}

function mapRatioToGemini(
  aspectRatio?: SunburstAspectRatio
): '1:1' | '4:3' | '16:9' | '3:4' | '9:16' {
  if (aspectRatio === '4:3' || aspectRatio === '3:2') return '4:3';
  if (aspectRatio === '16:9') return '16:9';
  if (aspectRatio === '3:4' || aspectRatio === '2:3') return '3:4';
  if (aspectRatio === '9:16') return '9:16';
  return '1:1';
}

export async function generateMediaImage(opts: {
  restaurantId: number;
  ownerUid?: string;
  idToken?: string;
  prompt: string;
  negativePrompt?: string;
  provider?: 'openrouter' | 'gemini';
  model?: string;
  quality?: SunburstQuality;
  aspectRatio?: SunburstAspectRatio;
  outputFormat?: SunburstOutputFormat;
  referenceImages?: string[];
  timeoutMs?: number;
  disableFallback?: boolean;
}): Promise<{
  dataUrl: string;
  model: string;
  provider: AiProviderName;
  requestId: string;
  quality: SunburstQuality;
  aspectRatio: SunburstAspectRatio;
  outputFormat: SunburstOutputFormat;
  estimatedCostUsd: number | null;
  referenceImageCount: number;
  fallbackTriggered: boolean;
}> {
  const requestId = generateRequestId();
  if (!String(opts.prompt || '').trim()) {
    throw new AiProviderError({
      message: 'Image prompt is required.',
      code: 'INVALID_INPUT',
      requestId,
    });
  }

  const config = await getRestaurantAiConfig(opts.restaurantId, opts.ownerUid, opts.idToken);
  const start = Date.now();
  const quality: SunburstQuality = opts.quality || 'high';
  const aspectRatio: SunburstAspectRatio = opts.aspectRatio || '1:1';
  const outputFormat: SunburstOutputFormat = opts.outputFormat || 'png';
  const refCount = Array.isArray(opts.referenceImages) ? opts.referenceImages.filter(Boolean).length : 0;

  const targetProvider: 'openrouter' | 'gemini' =
    opts.provider ||
    (refCount > 0 ? 'openrouter' : config.defaultImageProvider === 'gemini' ? 'gemini' : 'openrouter');

  const executeGeminiImage = async (fallbackUsed: boolean, fallbackReason?: string) => {
    const geminiAdapter = activeAdapters.gemini;
    const model = config.geminiImageModel || 'gemini-3.1-flash-lite-image';
    if (!geminiAdapter?.isConfigured() || !geminiAdapter.generateImage) {
      throw new AiProviderError({
        message: 'GEMINI_API_KEY is not configured on the server for image generation.',
        code: 'UNCONFIGURED',
        provider: 'gemini',
        requestId,
      });
    }
    const imgRes = await geminiAdapter.generateImage({
      prompt: opts.prompt,
      aspectRatio: mapRatioToGemini(aspectRatio),
      model,
      timeoutMs: opts.timeoutMs || Math.max(getTimeoutMs(), 45_000),
    });

    await logProviderAiRun({
      restaurantId: opts.restaurantId,
      ownerUid: opts.ownerUid,
      idToken: opts.idToken,
      requestId,
      moduleId: 'content_studio',
      modality: 'image',
      agentName: 'Image Generation Agent',
      provider: 'gemini',
      model: imgRes.model,
      promptVersion: getPromptDefinition('content_image')?.version || 'v1.1.0',
      inputSummary: opts.prompt,
      outputSummary: 'Generated campaign image asset via Gemini',
      tokensUsed: imgRes.totalTokens,
      durationMs: Date.now() - start,
      fallbackUsed,
      fallbackReason: fallbackReason || null,
      status: 'success',
    });

    return {
      dataUrl: imgRes.dataUrl,
      model: imgRes.model,
      provider: 'gemini' as AiProviderName,
      requestId,
      quality,
      aspectRatio,
      outputFormat,
      estimatedCostUsd: null,
      referenceImageCount: refCount,
      fallbackTriggered: fallbackUsed,
    };
  };

  if (targetProvider === 'openrouter') {
    const targetModel =
      opts.model?.trim() || config.defaultImageModel || OPENROUTER_SUNBURST_MODEL_ID;
    try {
      const sunburstRes = await openRouterImageAdapter.generate({
        prompt: opts.prompt,
        negativePrompt: opts.negativePrompt,
        model: targetModel,
        quality,
        aspectRatio,
        outputFormat,
        referenceImages: opts.referenceImages,
        timeoutMs: opts.timeoutMs,
      });

      await logProviderAiRun({
        restaurantId: opts.restaurantId,
        ownerUid: opts.ownerUid,
        idToken: opts.idToken,
        requestId,
        moduleId: 'content_studio',
        modality: 'image',
        agentName: refCount > 0 ? 'Image Editing Agent (Sunburst)' : 'Image Generation Agent (Sunburst)',
        provider: 'openrouter',
        model: sunburstRes.model,
        promptVersion: getPromptDefinition('content_image')?.version || 'v1.1.0',
        inputSummary: opts.prompt,
        outputSummary: `Generated ${sunburstRes.metadata.aspectRatio} ${sunburstRes.metadata.outputFormat} (${sunburstRes.metadata.quality})${
          refCount > 0 ? ` with ${refCount} reference image(s)` : ''
        }`,
        tokensUsed: sunburstRes.tokensUsed,
        estimatedCostUsd: sunburstRes.actualCostUsd,
        durationMs: Date.now() - start,
        status: 'success',
      });

      return {
        dataUrl: sunburstRes.dataUrl,
        model: sunburstRes.model,
        provider: 'openrouter',
        requestId,
        quality: sunburstRes.metadata.quality,
        aspectRatio: sunburstRes.metadata.aspectRatio,
        outputFormat: sunburstRes.metadata.outputFormat,
        estimatedCostUsd: sunburstRes.actualCostUsd,
        referenceImageCount: sunburstRes.metadata.referenceImageCount,
        fallbackTriggered: false,
      };
    } catch (err: any) {
      const classified = classifyAiError(err, 'openrouter');
      const canImageFallback =
        !opts.disableFallback &&
        config.imageFallbackEnabled &&
        config.imageFallbackProvider === 'gemini' &&
        config.approvePaidFallback &&
        isFallbackEligible(classified.category, true) &&
        Boolean(activeAdapters.gemini?.isConfigured());

      if (canImageFallback) {
        try {
          return await executeGeminiImage(
            true,
            `OPENROUTER IMAGE ${classified.category}: ${classified.message}`
          );
        } catch (altErr: any) {
          const altClassified = classifyAiError(altErr, 'gemini');
          const combined = `OpenRouter Sunburst failed [${classified.category}: ${classified.message}] and Gemini image fallback failed [${altClassified.category}: ${altClassified.message}].`;
          await logProviderAiRun({
            restaurantId: opts.restaurantId,
            ownerUid: opts.ownerUid,
            idToken: opts.idToken,
            requestId,
            moduleId: 'content_studio',
            modality: 'image',
            agentName: 'Image Generation Agent (Sunburst)',
            provider: 'gemini',
            model: config.geminiImageModel,
            promptVersion: getPromptDefinition('content_image')?.version || 'v1.1.0',
            inputSummary: opts.prompt,
            outputSummary: '',
            tokensUsed: 0,
            durationMs: Date.now() - start,
            fallbackUsed: true,
            fallbackReason: classified.message,
            status: 'error',
            errorCode: altClassified.category,
            errorMessage: combined,
          });
          throw new AiProviderError({
            message: combined,
            code: altClassified.category,
            statusCode: altClassified.statusCode,
            provider: 'gemini',
            requestId,
            fallbackAttempted: true,
          });
        }
      }

      await logProviderAiRun({
        restaurantId: opts.restaurantId,
        ownerUid: opts.ownerUid,
        idToken: opts.idToken,
        requestId,
        moduleId: 'content_studio',
        modality: 'image',
        agentName: refCount > 0 ? 'Image Editing Agent (Sunburst)' : 'Image Generation Agent (Sunburst)',
        provider: 'openrouter',
        model: targetModel,
        promptVersion: getPromptDefinition('content_image')?.version || 'v1.1.0',
        inputSummary: opts.prompt,
        outputSummary: '',
        tokensUsed: 0,
        durationMs: Date.now() - start,
        status: 'error',
        errorCode: classified.category,
        errorMessage: classified.message,
      });
      throw new AiProviderError({
        message: classified.message,
        code: classified.category,
        statusCode: classified.statusCode,
        provider: 'openrouter',
        requestId,
      });
    }
  }

  try {
    return await executeGeminiImage(false);
  } catch (err: any) {
    const classified = classifyAiError(err, 'gemini');
    await logProviderAiRun({
      restaurantId: opts.restaurantId,
      ownerUid: opts.ownerUid,
      idToken: opts.idToken,
      requestId,
      moduleId: 'content_studio',
      modality: 'image',
      agentName: 'Image Generation Agent',
      provider: 'gemini',
      model: config.geminiImageModel || 'gemini-3.1-flash-lite-image',
      promptVersion: getPromptDefinition('content_image')?.version || 'v1.1.0',
      inputSummary: opts.prompt,
      outputSummary: '',
      tokensUsed: 0,
      durationMs: Date.now() - start,
      status: 'error',
      errorCode: classified.category,
      errorMessage: classified.message,
    });
    throw new AiProviderError({
      message: classified.message,
      code: classified.category,
      statusCode: classified.statusCode,
      provider: 'gemini',
      requestId,
    });
  }
}

export async function editMediaImage(opts: {
  restaurantId: number;
  ownerUid?: string;
  idToken?: string;
  prompt: string;
  referenceImages: string[];
  model?: string;
  quality?: SunburstQuality;
  aspectRatio?: SunburstAspectRatio;
  outputFormat?: SunburstOutputFormat;
  timeoutMs?: number;
}) {
  const cleanRefs = Array.isArray(opts.referenceImages)
    ? opts.referenceImages.map((s) => String(s || '').trim()).filter(Boolean)
    : [];
  if (cleanRefs.length === 0) {
    throw new AiProviderError({
      message: 'At least one reference image is required for image editing.',
      code: 'INVALID_INPUT',
      provider: 'openrouter',
    });
  }
  return generateMediaImage({
    ...opts,
    provider: 'openrouter',
    model: opts.model || OPENROUTER_SUNBURST_MODEL_ID,
    referenceImages: cleanRefs,
  });
}

export async function understandImage(opts: {
  restaurantId: number;
  ownerUid?: string;
  idToken?: string;
  prompt: string;
  images: string[];
  systemPrompt?: string;
  modelOverride?: string;
  timeoutMs?: number;
}): Promise<NormalizedAiResponse<string>> {
  const requestId = generateRequestId();
  const cleanImgs = Array.isArray(opts.images)
    ? opts.images.map((s) => resolveImageReferenceInput(s)).filter(Boolean)
    : [];
  if (!String(opts.prompt || '').trim() || cleanImgs.length === 0) {
    throw new AiProviderError({
      message: 'Both vision prompt and at least one image URL or data URL are required.',
      code: 'INVALID_INPUT',
      requestId,
    });
  }

  const start = Date.now();
  const apiKey = resolveOpenRouterApiKeySync(opts.restaurantId).apiKey;
  if (!apiKey) {
    throw new AiProviderError({
      message: 'OPENROUTER_API_KEY is not configured for image understanding.',
      code: 'UNCONFIGURED',
      provider: 'openrouter',
      requestId,
    });
  }

  const baseUrl = (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
  const model = opts.modelOverride?.trim() || DEFAULT_OPENROUTER_FREE_MODEL;
  const controller = new AbortController();
  const timeoutMs = opts.timeoutMs || getTimeoutMs();

  try {
    const res = await runWithTimeout(
      fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': resolveOpenRouterSiteUrl(),
          'X-Title': (process.env.OPENROUTER_APP_NAME || 'LocalBoost AI').trim() || 'LocalBoost AI',
        },
        body: JSON.stringify({
          model,
          temperature: 0.3,
          max_tokens: getDefaultMaxTokens(),
          messages: [
            ...(opts.systemPrompt?.trim() ? [{ role: 'system', content: opts.systemPrompt.trim() }] : []),
            {
              role: 'user',
              content: [
                { type: 'text', text: opts.prompt.trim() },
                ...cleanImgs.map((url) => ({ type: 'image_url', image_url: { url } })),
              ],
            },
          ],
        }),
      }),
      timeoutMs,
      controller
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      const err: any = new Error(`OpenRouter Vision HTTP ${res.status}: ${redactSensitiveText(errBody).slice(0, 220)}`);
      err.status = res.status;
      throw err;
    }

    const data = (await res.json()) as any;
    const text = String(data?.choices?.[0]?.message?.content || '').trim();
    if (!text) {
      throw new AiProviderError({
        message: 'Vision model returned empty analysis.',
        code: 'INVALID_RESPONSE',
        provider: 'openrouter',
        requestId,
      });
    }

    const inputTokens = Number(data?.usage?.prompt_tokens ?? 0);
    const outputTokens = Number(data?.usage?.completion_tokens ?? 0);
    const totalTokens = Number(data?.usage?.total_tokens ?? inputTokens + outputTokens);
    const durationMs = Date.now() - start;
    const resolvedModel = String(data?.model || model);
    const estCost = estimateCostUsd('openrouter', resolvedModel, inputTokens, outputTokens);

    await logProviderAiRun({
      restaurantId: opts.restaurantId,
      ownerUid: opts.ownerUid,
      idToken: opts.idToken,
      requestId,
      moduleId: 'content_studio',
      modality: 'vision',
      agentName: 'Vision Analysis Agent',
      provider: 'openrouter',
      model: resolvedModel,
      inputSummary: `${opts.prompt.slice(0, 180)} [${cleanImgs.length} image(s)]`,
      outputSummary: text.slice(0, 300),
      tokensUsed: totalTokens,
      inputTokens,
      outputTokens,
      estimatedCostUsd: estCost,
      durationMs,
      status: 'success',
    });

    return {
      provider: 'openrouter',
      model: resolvedModel,
      response: text,
      rawText: text,
      tokenUsage: { inputTokens, outputTokens, totalTokens },
      estimatedCostUsd: estCost,
      durationMs,
      requestId,
      fallbackStatus: {
        fallbackEnabled: false,
        fallbackTriggered: false,
        primaryProvider: 'openrouter',
        primaryModel: model,
        fallbackReason: null,
        attempts: 1,
      },
      error: null,
    };
  } catch (err: any) {
    const classified = classifyAiError(err, 'openrouter');
    await logProviderAiRun({
      restaurantId: opts.restaurantId,
      ownerUid: opts.ownerUid,
      idToken: opts.idToken,
      requestId,
      moduleId: 'content_studio',
      modality: 'vision',
      agentName: 'Vision Analysis Agent',
      provider: 'openrouter',
      model,
      inputSummary: `${opts.prompt.slice(0, 180)} [${cleanImgs.length} image(s)]`,
      outputSummary: '',
      tokensUsed: 0,
      durationMs: Date.now() - start,
      status: 'error',
      errorCode: classified.category,
      errorMessage: classified.message,
    });
    throw new AiProviderError({
      message: classified.message,
      code: classified.category,
      statusCode: classified.statusCode,
      provider: 'openrouter',
      requestId,
    });
  }
}

export function getMaskedKeyForProvider(
  provider: AiProviderName,
  restaurantId?: number
): string | null {
  if (provider === 'airouter') {
    return maskApiKey(resolveAIRouterApiKey());
  }
  if (provider === 'openrouter') {
    return maskApiKey(resolveOpenRouterApiKeySync(restaurantId).apiKey);
  }
  if (provider === 'gemini') {
    return maskApiKey(process.env.GEMINI_API_KEY);
  }
  if (provider === 'openai') {
    return maskApiKey(process.env.OPENAI_API_KEY);
  }
  return null;
}

export async function healthCheck(
  provider?: AiProviderName,
  restaurantId = 0,
  ownerUid?: string,
  idToken?: string,
  modelOverride?: string
): Promise<{
  checkedAt: string;
  environment: AiEnvironmentProfile;
  freeModelStatus: FreeModelStatusInfo;
  results: Record<AiProviderName, AiProviderHealthResult>;
}> {
  const checkedAt = new Date().toISOString();
  const config = await getRestaurantAiConfig(restaurantId, ownerUid, idToken);
  const targets: AiProviderName[] = provider
    ? [provider]
    : ['airouter', 'openrouter', 'gemini', 'openai'];

  const checkOne = async (p: AiProviderName): Promise<AiProviderHealthResult> => {
    const adapter = activeAdapters[p];
    const model =
      provider === p && modelOverride?.trim()
        ? modelOverride.trim()
        : getModelForProvider(config, p);
    const isFree = p === 'openrouter' && isFreeOpenRouterModel(model);
    const maskedKey = getMaskedKeyForProvider(p, restaurantId);
    const envVarName =
      p === 'airouter'
        ? 'AIROUTER_API_KEY'
        : p === 'openrouter'
          ? 'OPENROUTER_API_KEY'
          : p === 'gemini'
            ? 'GEMINI_API_KEY'
            : 'OPENAI_API_KEY';

    if (p === 'airouter' && adapter === defaultAdapters.airouter) {
      const probe = await probeAIRouterConnection(provider === 'airouter' ? modelOverride : undefined);
      return {
        provider: 'airouter',
        model: probe.model || model,
        isFreeModel: false,
        keyStatus: probe.keyStatus === 'missing' ? 'missing' : 'configured',
        maskedKey,
        status: probe.status,
        errorCode:
          probe.keyStatus === 'missing'
            ? 'UNCONFIGURED'
            : probe.keyStatus === 'invalid'
              ? 'AUTH_ERROR'
              : probe.ok
                ? null
                : 'SERVICE_UNAVAILABLE',
        latencyMs: probe.latencyMs,
        checkedAt,
        error: probe.ok ? null : probe.message,
        message: probe.message,
      };
    }

    if (!adapter || !adapter.isConfigured()) {
      const msg = `${envVarName} is not configured in server environment.`;
      if (p === 'openrouter') {
        recordOpenRouterRuntimeOutcome(restaurantId, {
          status: 'error',
          errorCode: 'UNCONFIGURED',
          errorMessage: msg,
        });
      }
      return {
        provider: p,
        model,
        isFreeModel: isFree,
        keyStatus: 'missing',
        maskedKey: null,
        status: 'unconfigured',
        errorCode: 'UNCONFIGURED',
        latencyMs: 0,
        checkedAt,
        error: msg,
        message: msg,
      };
    }

    const start = Date.now();
    try {
      const res = await adapter.execute({
        systemPrompt: 'Health check. Reply concisely with ok.',
        userPrompt: 'Ping',
        model,
        jsonMode: false,
        maxTokens: 16,
        timeoutMs: Math.min(getTimeoutMs(), 15_000),
      });
      const latencyMs = Date.now() - start;
      if (p === 'openrouter') {
        recordOpenRouterRuntimeOutcome(restaurantId, {
          status: 'healthy',
          errorCode: null,
          errorMessage: null,
        });
      }
      const okMsg = `Connected to ${res.model}${isFree ? ' (Free Tier)' : ''} in ${latencyMs}ms.`;
      return {
        provider: p,
        model: res.model,
        isFreeModel: isFree,
        keyStatus: 'configured',
        maskedKey,
        status: 'healthy',
        errorCode: null,
        latencyMs,
        checkedAt,
        error: null,
        message: okMsg,
      };
    } catch (err: any) {
      const classified = classifyAiError(err, p);
      if (p === 'openrouter') {
        recordOpenRouterRuntimeOutcome(restaurantId, {
          status: 'error',
          errorCode: classified.category,
          errorMessage: classified.message,
        });
      }
      return {
        provider: p,
        model,
        isFreeModel: isFree,
        keyStatus: 'configured',
        maskedKey,
        status: 'error',
        errorCode: classified.category,
        latencyMs: Date.now() - start,
        checkedAt,
        error: classified.message,
        message: classified.message,
      };
    }
  };

  const results: Partial<Record<AiProviderName, AiProviderHealthResult>> = {};
  for (const t of targets) {
    results[t] = await checkOne(t);
  }
  for (const p of ['airouter', 'openrouter', 'gemini', 'openai'] as const) {
    if (!results[p]) {
      const configured = Boolean(activeAdapters[p]?.isConfigured());
      const model = getModelForProvider(config, p);
      results[p] = {
        provider: p,
        model,
        isFreeModel: p === 'openrouter' && isFreeOpenRouterModel(model),
        keyStatus: configured ? 'configured' : 'missing',
        maskedKey: getMaskedKeyForProvider(p, restaurantId),
        status: configured ? 'healthy' : 'unconfigured',
        errorCode: configured ? null : 'UNCONFIGURED',
        latencyMs: 0,
        checkedAt,
        error: null,
        message: configured ? 'Key configured (not probed in this check).' : 'Provider disabled / unconfigured.',
      };
    }
  }

  const freeModelStatus = computeFreeModelStatus({
    restaurantId,
    primaryProvider: config.primaryProvider,
    openrouterModel: config.openrouterModel,
    alternateProvider: config.alternateProvider,
    fallbackEnabled: config.fallbackEnabled,
    openrouterConfigured: Boolean(activeAdapters.openrouter?.isConfigured()),
  });

  return {
    checkedAt,
    environment: detectAiEnvironmentProfile(),
    freeModelStatus,
    results: results as Record<AiProviderName, AiProviderHealthResult>,
  };
}

export function validateAiConfigAtStartup(): {
  environment: AiEnvironmentProfile;
  primaryProvider: AiProviderName;
  alternateProvider: AiFallbackProviderName;
  airouterKeyConfigured: boolean;
  openrouterKeyConfigured: boolean;
  geminiKeyConfigured: boolean;
  openaiKeyConfigured: boolean;
  fallbackEnabled: boolean;
} {
  const defaults = getEnvDefaultAiConfig();
  const airouterKeyConfigured = Boolean(activeAdapters.airouter?.isConfigured());
  const openrouterKeyConfigured = Boolean(activeAdapters.openrouter?.isConfigured());
  const geminiKeyConfigured = Boolean(activeAdapters.gemini?.isConfigured());
  const openaiKeyConfigured = Boolean(activeAdapters.openai?.isConfigured());

  if (!airouterKeyConfigured && !geminiKeyConfigured && !openrouterKeyConfigured) {
    console.warn(
      '[ai-provider] No text AI key (AIROUTER_API_KEY / GEMINI_API_KEY / OPENROUTER_API_KEY) is configured on the server. Text AI endpoints will return controlled 503 UNCONFIGURED errors until a key is set.'
    );
  }

  return {
    environment: defaults.environment,
    primaryProvider: defaults.primaryProvider,
    alternateProvider: defaults.alternateProvider,
    airouterKeyConfigured,
    openrouterKeyConfigured,
    geminiKeyConfigured,
    openaiKeyConfigured,
    fallbackEnabled: defaults.fallbackEnabled,
  };
}

export function getActiveAiProviderSummary(restaurantId?: number): {
  environment: AiEnvironmentProfile;
  provider: string;
  model: string;
  isFreeModel: boolean;
  freeModelStatus: FreeModelStatusInfo;
  alternateProvider: string;
  alternateModel: string;
  airouterConfigured: boolean;
  airouterBaseUrl: string;
  openrouterConfigured: boolean;
  geminiConfigured: boolean;
  openaiConfigured: boolean;
  maskedPrimaryKey: string | null;
  fallbackEnabled: boolean;
  paidFallbackBlocked: boolean;
  openrouterBaseUrl: string;
  openrouterSiteUrl: string;
  openrouterAppName: string;
  architecture: 'paanagam-ai-gateway';
} {
  const cached = restaurantId ? runtimeAiConfigCache.get(restaurantId) : undefined;
  const cfg = cached || getEnvDefaultAiConfig();
  const provider = cfg.primaryProvider;
  const primaryModel = getModelForProvider(cfg, provider);
  const airouterConfigured = Boolean(activeAdapters.airouter?.isConfigured());
  const openrouterConfigured = Boolean(activeAdapters.openrouter?.isConfigured());
  const geminiConfigured = Boolean(activeAdapters.gemini?.isConfigured());
  const openaiConfigured = Boolean(activeAdapters.openai?.isConfigured());
  const freeModelStatus = computeFreeModelStatus({
    restaurantId,
    primaryProvider: provider,
    openrouterModel: cfg.openrouterModel || primaryModel,
    alternateProvider: cfg.alternateProvider,
    fallbackEnabled: cfg.fallbackEnabled,
    openrouterConfigured,
  });

  return {
    environment: detectAiEnvironmentProfile(),
    provider,
    model: primaryModel,
    isFreeModel: provider === 'openrouter' ? isFreeOpenRouterModel(primaryModel) : false,
    freeModelStatus,
    alternateProvider: cfg.alternateProvider,
    alternateModel:
      cfg.alternateProvider !== 'none'
        ? getModelForProvider(cfg, cfg.alternateProvider)
        : 'none',
    airouterConfigured,
    airouterBaseUrl: getAIRouterBaseUrl(),
    openrouterConfigured,
    geminiConfigured,
    openaiConfigured,
    maskedPrimaryKey: getMaskedKeyForProvider(provider, restaurantId),
    fallbackEnabled: cfg.fallbackEnabled,
    paidFallbackBlocked: !cfg.fallbackEnabled || cfg.alternateProvider === 'none',
    openrouterBaseUrl: (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, ''),
    openrouterSiteUrl: resolveOpenRouterSiteUrl(),
    openrouterAppName: (process.env.OPENROUTER_APP_NAME || 'Paanagam Intelligence').trim() || 'Paanagam Intelligence',
    architecture: 'paanagam-ai-gateway',
  };
}

export async function getAiAdminState(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
}) {
  const config = await getRestaurantAiConfig(params.restaurantId, params.ownerUid, params.idToken);
  const runs = await queryCollection<any>(
    `restaurants/${params.restaurantId}`,
    'aiRuns',
    [{ field: 'ownerUid', op: 'EQUAL', value: params.ownerUid }],
    params.idToken
  ).catch(() => []);

  const bufferRuns = recentTelemetryBuffer.filter((r) => r.restaurantId === params.restaurantId);
  const mergedMap = new Map<string, any>();
  for (const r of [...runs, ...bufferRuns]) {
    const key = String(r.requestId || r.id);
    mergedMap.set(key, r);
  }
  const combinedRuns = Array.from(mergedMap.values());
  const sortedRuns = [...combinedRuns].sort((a: any, b: any) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );

  const totalRuns = sortedRuns.length;
  const successRuns = sortedRuns.filter((r: any) => r.status === 'success');
  const errorRuns = sortedRuns.filter((r: any) => r.status === 'error');
  const successCount = successRuns.length;
  const errorCount = errorRuns.length;
  const fallbackCount = sortedRuns.filter((r: any) => Boolean(r.fallbackUsed)).length;
  const totalTokens = sortedRuns.reduce((acc: number, r: any) => acc + Number(r.tokensUsed || 0), 0);
  const totalEstimatedCostUsd = Number(
    sortedRuns
      .reduce((acc: number, r: any) => acc + Number(r.estimatedCostUsd || 0), 0)
      .toFixed(6)
  );
  const avgDurationMs =
    totalRuns > 0
      ? Math.round(
          sortedRuns.reduce((acc: number, r: any) => acc + Number(r.durationMs || 0), 0) / totalRuns
        )
      : 0;

  const lastSuccessfulRun = successRuns[0] || null;
  const lastErrorRun = errorRuns[0] || null;
  const imageGenerationCount = sortedRuns.filter(
    (r: any) =>
      r.modality === 'image' ||
      String(r.agentName || '').toLowerCase().includes('image') ||
      String(r.model || '').includes('sunburst') ||
      String(r.model || '').includes('nano-banana') ||
      String(r.model || '').includes('flux')
  ).length;
  const errorHistory = errorRuns.slice(0, 20).map((r: any) => ({
    requestId: String(r.requestId || r.id),
    provider: String(r.provider),
    model: String(r.model),
    agentName: String(r.agentName),
    errorCode: r.errorCode || null,
    errorMessage: String(r.errorMessage || 'Provider execution error'),
    createdAt: String(r.createdAt),
  }));
  const fallbackHistory = sortedRuns
    .filter((r: any) => Boolean(r.fallbackUsed))
    .slice(0, 20)
    .map((r: any) => ({
      requestId: String(r.requestId || r.id),
      provider: String(r.provider),
      model: String(r.model),
      agentName: String(r.agentName),
      status: r.status,
      fallbackReason: String(r.fallbackReason || 'Fallback executed'),
      createdAt: String(r.createdAt),
    }));

  const moduleUsageMap = new Map<string, { moduleId: string; runs: number; tokens: number; errors: number }>();
  for (const r of sortedRuns) {
    const mod = String(r.moduleId || r.agentName || 'general');
    const prev = moduleUsageMap.get(mod) || { moduleId: mod, runs: 0, tokens: 0, errors: 0 };
    prev.runs += 1;
    prev.tokens += Number(r.tokensUsed || 0);
    if (r.status === 'error') prev.errors += 1;
    moduleUsageMap.set(mod, prev);
  }

  const orKeyInfo = resolveOpenRouterApiKeySync(params.restaurantId);
  const openrouterConfigured = Boolean(activeAdapters.openrouter.isConfigured());
  const airouterConfigured = Boolean(activeAdapters.airouter.isConfigured());
  const freeModelStatus = computeFreeModelStatus({
    restaurantId: params.restaurantId,
    primaryProvider: config.primaryProvider,
    openrouterModel: config.openrouterModel,
    alternateProvider: config.alternateProvider,
    fallbackEnabled: config.fallbackEnabled,
    openrouterConfigured,
  });

  const [catalogue, airouterDiscovery] = await Promise.all([
    discoverOpenRouterModels(false),
    discoverAIRouterModelsDetailed(undefined, false),
  ]);

  return {
    config,
    freeModelStatus,
    environmentProfile: {
      environment: detectAiEnvironmentProfile(),
      airouterBaseUrl: getAIRouterBaseUrl(),
      openrouterBaseUrl: (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, ''),
      openrouterSiteUrl: resolveOpenRouterSiteUrl(),
      openrouterAppName: (process.env.OPENROUTER_APP_NAME || 'Paanagam Intelligence').trim() || 'Paanagam Intelligence',
      maxRetries: getMaxRetries(),
      requestTimeoutMs: getTimeoutMs(),
      temperature: getDefaultTemperature(),
      maxTokens: getDefaultMaxTokens(),
      logLevel: (process.env.AI_LOG_LEVEL || 'info').trim() || 'info',
    },
    credentials: {
      airouter: {
        status:
          airouterDiscovery.keyStatus === 'missing'
            ? ('missing' as const)
            : airouterDiscovery.keyStatus === 'invalid'
              ? ('invalid' as const)
              : ('configured' as const),
        keyStatus: airouterDiscovery.keyStatus,
        baseUrl: airouterDiscovery.baseUrl,
        model: config.airouterModel || airouterDiscovery.models[0]?.id || '',
        maskedKey: getMaskedKeyForProvider('airouter', params.restaurantId),
        modelsCount: airouterDiscovery.models.length,
        error: airouterDiscovery.error,
      },
      openrouter: {
        status: openrouterConfigured ? ('configured' as const) : ('missing' as const),
        model: config.openrouterModel,
        imageModel: config.defaultImageModel || OPENROUTER_SUNBURST_MODEL_ID,
        isFreeModel: isFreeOpenRouterModel(config.openrouterModel),
        maskedKey: getMaskedKeyForProvider('openrouter', params.restaurantId),
        keySource: orKeyInfo.source,
      },
      gemini: {
        status: activeAdapters.gemini.isConfigured() ? ('configured' as const) : ('missing' as const),
        model: config.geminiModel,
        imageModel: config.geminiImageModel,
        maskedKey: getMaskedKeyForProvider('gemini', params.restaurantId),
      },
      openai: {
        status: activeAdapters.openai.isConfigured() ? ('configured' as const) : ('missing' as const),
        model: config.openaiModel,
        maskedKey: getMaskedKeyForProvider('openai', params.restaurantId),
      },
    },
    telemetry: {
      totalRuns,
      requestCount: totalRuns,
      successCount,
      errorCount,
      successRatePct: totalRuns > 0 ? Math.round((successCount / totalRuns) * 100) : null,
      errorRatePct: totalRuns > 0 ? Math.round((errorCount / totalRuns) * 100) : null,
      fallbackCount,
      imageGenerationCount,
      totalTokens,
      totalEstimatedCostUsd,
      avgDurationMs,
      lastSuccessfulRequest: lastSuccessfulRun
        ? {
            requestId: String(lastSuccessfulRun.requestId || lastSuccessfulRun.id),
            provider: String(lastSuccessfulRun.provider),
            model: String(lastSuccessfulRun.model),
            agentName: String(lastSuccessfulRun.agentName),
            tokensUsed: Number(lastSuccessfulRun.tokensUsed || 0),
            durationMs: Number(lastSuccessfulRun.durationMs || 0),
            createdAt: String(lastSuccessfulRun.createdAt),
          }
        : null,
      lastError: lastErrorRun
        ? {
            requestId: String(lastErrorRun.requestId || lastErrorRun.id),
            provider: String(lastErrorRun.provider),
            model: String(lastErrorRun.model),
            agentName: String(lastErrorRun.agentName),
            errorMessage: String(lastErrorRun.errorMessage || 'Provider execution error'),
            createdAt: String(lastErrorRun.createdAt),
          }
        : null,
      errorHistory,
      fallbackHistory,
      moduleUsage: Array.from(moduleUsageMap.values()).sort((a, b) => b.runs - a.runs),
      recentRuns: sortedRuns.slice(0, 25),
    },
    taskCatalog: AI_TASK_CATALOG,
    availableAIRouterModels: airouterDiscovery.models,
    airouterMeta: {
      keyStatus: airouterDiscovery.keyStatus,
      baseUrl: airouterDiscovery.baseUrl,
      fetchedAt: airouterDiscovery.fetchedAt,
      totalDiscovered: airouterDiscovery.models.length,
      error: airouterDiscovery.error,
    },
    availableOpenRouterModels: catalogue.models.filter((m) => m.modality !== 'image').slice(0, 40),
    discoveredModels: catalogue.models,
    catalogueMeta: {
      source: catalogue.source,
      fetchedAt: catalogue.fetchedAt,
      totalDiscovered: catalogue.models.length,
      error: catalogue.error || null,
    },
    prompts: listPromptRegistry(),
  };
}

export async function runAdminTestTextGeneration(params: {
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
  modelOverride?: string;
}) {
  const res = await generateText({
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    moduleId: 'ai_admin',
    taskType: 'tamil_english_content',
    modelOverride: params.modelOverride,
    agentName: 'Admin Text Diagnostic',
    systemPrompt: 'You are a concise Tamil Nadu restaurant copy assistant. Reply in one short English sentence and one short Tamil line.',
    userPrompt: 'Write a crisp welcome tagline for a South Indian restaurant specializing in Madurai Kari Dosa and Filter Coffee.',
    maxTokens: 160,
  });
  return {
    ok: true,
    provider: res.provider,
    model: res.model,
    durationMs: res.durationMs,
    tokensUsed: res.tokenUsage.totalTokens,
    fallbackTriggered: res.fallbackStatus.fallbackTriggered,
    preview: res.response.slice(0, 400),
  };
}

export async function runAdminTestImageGeneration(params: {
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
  provider?: 'openrouter' | 'gemini';
  quality?: SunburstQuality;
  aspectRatio?: SunburstAspectRatio;
  outputFormat?: SunburstOutputFormat;
}) {
  const start = Date.now();
  const img = await generateMediaImage({
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    provider: params.provider || 'openrouter',
    quality: params.quality || 'medium',
    aspectRatio: params.aspectRatio || '1:1',
    outputFormat: params.outputFormat || 'png',
    prompt: 'Studio food photography of South Indian brass filter coffee steaming on a banana leaf, natural morning sunlight, zero text',
  });
  return {
    ok: true,
    provider: img.provider,
    model: img.model,
    quality: img.quality,
    aspectRatio: img.aspectRatio,
    outputFormat: img.outputFormat,
    durationMs: Date.now() - start,
    fallbackTriggered: img.fallbackTriggered,
    dataUrlPreview: img.dataUrl.slice(0, 120),
    dataUrl: img.dataUrl,
  };
}

export async function runAdminTestGeminiFallback(params: {
  restaurantId: number;
  ownerUid: string;
  idToken?: string;
}) {
  const geminiAdapter = activeAdapters.gemini;
  if (!geminiAdapter?.isConfigured()) {
    throw new AiProviderError({
      message: 'GEMINI_API_KEY is not configured in the server environment. Configure GEMINI_API_KEY to verify direct Gemini fallback.',
      code: 'UNCONFIGURED',
      provider: 'gemini',
    });
  }
  const start = Date.now();
  const res = await geminiAdapter.execute({
    systemPrompt: 'Diagnostic fallback verification. Reply concisely in one short line.',
    userPrompt: 'Confirm direct Google Gemini fallback readiness for Paanagam Intelligence.',
    model: (process.env.GEMINI_MODEL || 'gemini-4-hydrogen').trim() || 'gemini-4-hydrogen',
    jsonMode: false,
    maxTokens: 120,
    timeoutMs: Math.min(getTimeoutMs(), 25_000),
  });
  const durationMs = Date.now() - start;
  await logProviderAiRun({
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    idToken: params.idToken,
    moduleId: 'ai_admin',
    modality: 'text',
    agentName: 'Admin Gemini Fallback Probe',
    provider: 'gemini',
    model: res.model,
    inputSummary: 'Admin direct Gemini fallback verification',
    outputSummary: res.text.slice(0, 200),
    tokensUsed: res.totalTokens,
    inputTokens: res.inputTokens,
    outputTokens: res.outputTokens,
    estimatedCostUsd: estimateCostUsd('gemini', res.model, res.inputTokens, res.outputTokens),
    durationMs,
    fallbackUsed: true,
    fallbackReason: 'Admin diagnostic verification of Gemini direct fallback adapter',
    status: 'success',
  });
  return {
    ok: true,
    provider: 'gemini',
    model: res.model,
    durationMs,
    tokensUsed: res.totalTokens,
    preview: res.text.slice(0, 300),
  };
}

// =============================================================================
// LEGACY-COMPATIBLE EXPORTED MODULE HELPERS (NOW STRICTLY CENTRALIZED)
// =============================================================================

export interface ConsultantSuggestedTask {
  title: string;
  phase: 'pre_launch' | 'soft_launch' | 'grand_opening' | 'post_launch';
  category: string;
  priority: 'high' | 'medium' | 'low';
  dueDaysFromNow: number;
}

export interface ConsultantExternalActionProposal {
  actionType: string;
  targetSystem: string;
  summary: string;
  payloadPreview: string;
}

export interface ConsultantTurnResult {
  reply: string;
  providerName: string;
  modelName: string;
  fallbackTriggered?: boolean;
  requestId?: string;
  suggestedTasks: ConsultantSuggestedTask[];
  proposedExternalActions: ConsultantExternalActionProposal[];
}

export async function runGrowthConsultantTurn(input: {
  restaurantId: number;
  ownerUid?: string;
  idToken?: string;
  restaurantName: string;
  language: 'en' | 'ta' | 'bilingual';
  focusArea: string;
  userMessage: string;
  conversationHistory?: Array<{ role: 'user' | 'assistant'; content: string }>;
  verifiedContextText?: string;
  workspaceSummary?: {
    posConnected: boolean;
    totalRevenue: number;
    totalOrders: number;
    avgOrderValue: number;
    menuCount: number;
    openTasksCount: number;
    offTrackGoalsCount: number;
    avgRating: number | null;
  };
}): Promise<ConsultantTurnResult> {
  if (process.env.AI_PROVIDER === 'deterministic') {
    const rev = input.workspaceSummary?.totalRevenue ?? 0;
    const orders = input.workspaceSummary?.totalOrders ?? 0;
    const reply =
      input.language === 'ta'
        ? `வணக்கம்! ${input.restaurantName} உணவகத்தின் சரிபார்க்கப்பட்ட தரவுகளின் அடிப்படையில் (மொத்த விற்பனை: ₹${rev}, ஆர்டர்கள்: ${orders}), மாலை நேர காம்போ மற்றும் அதிக லாபம் தரும் பானகம் வகைகளை முன்னிலைப்படுத்த பரிந்துரைக்கிறோம்.`
        : `Based on verified data for ${input.restaurantName} (Net Sales: ₹${rev}, Orders: ${orders}), prioritize peak-hour combo bundling and high-margin signature items.`;
    return {
      reply,
      providerName: 'deterministic',
      modelName: 'deterministic-rules-v1',
      fallbackTriggered: false,
      suggestedTasks: [
        {
          title: `Review ${input.focusArea} pricing & combo structure`,
          phase: 'post_launch',
          category: input.focusArea || 'Menu & Pricing',
          priority: 'high',
          dueDaysFromNow: 3,
        },
      ],
      proposedExternalActions: [
        {
          actionType: 'google_business_offer_post',
          targetSystem: 'Google Business Profile',
          summary: `Publish owner-approved ${input.focusArea} highlight for ${input.restaurantName}`,
          payloadPreview: JSON.stringify({ restaurant: input.restaurantName, focusArea: input.focusArea }),
        },
      ],
    };
  }

  const languageDirective =
    input.language === 'ta'
      ? 'Respond entirely in natural, clear Tamil (தமிழ்) script appropriate for a Tamil Nadu restaurant owner.'
      : input.language === 'bilingual'
        ? 'Respond in both Tamil (தமிழ்) first and clear English second so both owner and operations team can act on it.'
        : 'Respond in concise, actionable business English.';

  const systemPrompt = `You are the Paanagam Intelligence Growth Consultant — an evidence-based restaurant strategy, menu pricing, launch planning, marketing, and operations advisor.
${languageDirective}
Rules:
1. Base all numerical observations strictly on the Verified Workspace Snapshot below. Never invent unverified sales or ratings.
2. Never auto-execute external changes; any external listing/channel action must be returned inside "proposedExternalActions" for explicit owner approval.
3. Return a valid JSON object with keys:
   - "reply": string (markdown/plain-text consulting response grounded in data)
   - "suggestedTasks": array (1 to 3 actionable internal tasks, each with: "title" string, "phase" one of "pre_launch"|"soft_launch"|"grand_opening"|"post_launch", "category" string, "priority" one of "high"|"medium"|"low", "dueDaysFromNow" integer 1..30)
   - "proposedExternalActions": array (0 to 2 optional external actions requiring owner approval, each with: "actionType" string, "targetSystem" string, "summary" string, "payloadPreview" string)`;

  const historyTranscript = (input.conversationHistory || [])
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'Owner' : 'Consultant'}: ${m.content.slice(0, 600)}`)
    .join('\n');

  const userPrompt = `Restaurant: ${input.restaurantName}
Consultation Focus: ${input.focusArea}

Verified Workspace Snapshot:
${input.verifiedContextText || 'No snapshot provided'}

Recent Conversation:
${historyTranscript || '(New conversation)'}

Owner Question:
${input.userMessage}`;

  const normalized = await generateStructuredOutput<{
    reply: string;
    suggestedTasks: ConsultantSuggestedTask[];
    proposedExternalActions: ConsultantExternalActionProposal[];
  }>({
    restaurantId: input.restaurantId,
    ownerUid: input.ownerUid,
    idToken: input.idToken,
    moduleId: 'growth_consultant',
    agentName: 'Growth Consultant',
    promptId: 'growth_consultant_turn',
    systemPrompt,
    userPrompt,
    inputSummary: `[${input.language}/${input.focusArea}] ${input.userMessage}`,
    validate: (parsed) => {
      const reply = String(parsed?.reply || '').trim();
      if (!reply) {
        throw new AiProviderError({
          message: 'Growth Consultant AI returned an empty reply.',
          code: 'INVALID_RESPONSE',
        });
      }
      const rawTasks = Array.isArray(parsed?.suggestedTasks) ? parsed.suggestedTasks : [];
      const suggestedTasks: ConsultantSuggestedTask[] = rawTasks.slice(0, 4).map((t: any) => ({
        title: String(t?.title || 'Follow up on consultant action').slice(0, 200),
        phase: ['pre_launch', 'soft_launch', 'grand_opening', 'post_launch'].includes(t?.phase)
          ? t.phase
          : 'post_launch',
        category: String(t?.category || 'Growth Strategy').slice(0, 80),
        priority: ['high', 'medium', 'low'].includes(t?.priority) ? t.priority : 'medium',
        dueDaysFromNow: Math.min(60, Math.max(1, Number(t?.dueDaysFromNow) || 3)),
      }));

      const rawExternal = Array.isArray(parsed?.proposedExternalActions)
        ? parsed.proposedExternalActions
        : [];
      const proposedExternalActions: ConsultantExternalActionProposal[] = rawExternal
        .slice(0, 3)
        .map((a: any) => ({
          actionType: String(a?.actionType || 'external_listing_update').slice(0, 90),
          targetSystem: String(a?.targetSystem || 'External Channel').slice(0, 90),
          summary: String(a?.summary || 'Owner-approved external update').slice(0, 400),
          payloadPreview:
            typeof a?.payloadPreview === 'string'
              ? a.payloadPreview.slice(0, 2000)
              : JSON.stringify(a?.payloadPreview || {}, null, 2).slice(0, 2000),
        }));

      return { reply, suggestedTasks, proposedExternalActions };
    },
  });

  return {
    reply: normalized.response.reply,
    providerName: normalized.provider,
    modelName: normalized.model,
    fallbackTriggered: normalized.fallbackStatus.fallbackTriggered,
    requestId: normalized.requestId,
    suggestedTasks: normalized.response.suggestedTasks,
    proposedExternalActions: normalized.response.proposedExternalActions,
  };
}

export async function runEvidenceBasedIntelligence(input: {
  restaurantId: number;
  ownerUid?: string;
  idToken?: string;
  restaurantName: string;
  contextSummary: string;
}): Promise<
  Array<{
    priority: 'P1' | 'P2' | 'P3';
    weaknessFlag: boolean;
    category: string;
    opportunity: string;
    evidence: string;
    expectedBenefit: string;
    confidence: 'high' | 'medium' | 'low';
    recommendedAction: string;
    requiredOwnerAction: string;
  }>
> {
  if (process.env.AI_PROVIDER === 'deterministic') {
    return [
      {
        priority: 'P1',
        weaknessFlag: false,
        category: 'Peak Revenue Capture',
        opportunity: `Optimize peak service throughput for ${input.restaurantName}`,
        evidence: input.contextSummary.slice(0, 300),
        expectedBenefit: 'Improves table & takeaway velocity during peak dining windows.',
        confidence: 'high',
        recommendedAction: 'Pre-batch high-velocity signature beverages and streamline token dispatch.',
        requiredOwnerAction: 'Owner approval required before publishing peak-hour combo promotions.',
      },
      {
        priority: 'P2',
        weaknessFlag: true,
        category: 'Menu Margin Engineering',
        opportunity: 'Promote high-margin signature items with verified BOM costing',
        evidence: input.contextSummary.slice(0, 300),
        expectedBenefit: 'Increases blended gross margin across daily orders.',
        confidence: 'high',
        recommendedAction: 'Feature signature items in Content Studio daily bilingual campaigns.',
        requiredOwnerAction: 'Owner approval required before scheduling social media posts.',
      },
      {
        priority: 'P3',
        weaknessFlag: false,
        category: 'Repeat Guest Retention',
        opportunity: 'Re-engage repeat CRM guests during weekday afternoon hours',
        evidence: input.contextSummary.slice(0, 300),
        expectedBenefit: 'Smooths weekday afternoon demand.',
        confidence: 'medium',
        recommendedAction: 'Draft a bilingual Tamil & English weekday afternoon campaign.',
        requiredOwnerAction: 'Owner approval required prior to external guest communication.',
      },
    ];
  }

  const systemPrompt = `You are the Paanagam Intelligence Growth Engine.
Analyze the restaurant's verified operational, sales, product, goal, review, and competitor snapshot.
Return a JSON object: { "recommendations": [ ... ] } containing 3 to 4 evidence-based items.
Each item MUST contain:
- "priority": "P1" | "P2" | "P3"
- "weaknessFlag": boolean (true if addressing an operational bottleneck, off-track goal, or complaint)
- "category": string
- "opportunity": string
- "evidence": string (cite exact numbers/facts from snapshot; never fabricate metrics)
- "expectedBenefit": string
- "confidence": "high" | "medium" | "low"
- "recommendedAction": string
- "requiredOwnerAction": string`;

  const normalized = await generateRecommendations({
    restaurantId: input.restaurantId,
    ownerUid: input.ownerUid,
    idToken: input.idToken,
    moduleId: 'growth_intelligence',
    agentName: 'Growth Intelligence Engine',
    promptId: 'growth_intelligence_recommendations',
    systemPrompt,
    userPrompt: `Restaurant: ${input.restaurantName}\n\nVerified Snapshot:\n${input.contextSummary}`,
    inputSummary: `Evidence analysis for ${input.restaurantName}`,
    validate: (parsed) => {
      const list = Array.isArray(parsed?.recommendations)
        ? parsed.recommendations
        : Array.isArray(parsed)
          ? parsed
          : [];
      if (list.length === 0) {
        throw new AiProviderError({
          message: 'Growth Intelligence returned an empty recommendation set.',
          code: 'INVALID_RESPONSE',
        });
      }
      return list.slice(0, 5).map((r: any) => ({
        priority: (['P1', 'P2', 'P3'].includes(r?.priority) ? r.priority : 'P2') as 'P1' | 'P2' | 'P3',
        weaknessFlag: Boolean(r?.weaknessFlag),
        category: String(r?.category || 'Growth Opportunity').slice(0, 110),
        opportunity: String(r?.opportunity || 'Operational growth opportunity').slice(0, 480),
        evidence: String(r?.evidence || 'Derived from workspace snapshot').slice(0, 950),
        expectedBenefit: String(r?.expectedBenefit || 'Grounded operational improvement').slice(0, 950),
        confidence: (['high', 'medium', 'low'].includes(r?.confidence) ? r.confidence : 'high') as
          | 'high'
          | 'medium'
          | 'low',
        recommendedAction: String(r?.recommendedAction || 'Review operational plan').slice(0, 950),
        requiredOwnerAction: String(
          r?.requiredOwnerAction || 'Owner review and explicit approval required before external changes.'
        ).slice(0, 950),
      }));
    },
  });

  return normalized.response;
}

// =============================================================================
// PAANAGAM INTELLIGENCE RTCF (ROLE / TASK / CONTEXT / FORMAT) GATEWAY
// =============================================================================

export interface RtcfPromptEnvelope {
  role: string;
  task: string;
  context: string;
  format: string;
}

export function validateRtcfPromptEnvelope(envelope: Partial<RtcfPromptEnvelope> | null | undefined): RtcfPromptEnvelope {
  const role = String(envelope?.role || '').trim();
  const task = String(envelope?.task || '').trim();
  const context = String(envelope?.context || '').trim();
  const format = String(envelope?.format || '').trim();

  const missing: string[] = [];
  if (!role) missing.push('ROLE');
  if (!task) missing.push('TASK');
  if (!context) missing.push('CONTEXT');
  if (!format) missing.push('FORMAT');

  if (missing.length > 0) {
    throw new AiProviderError({
      message: `RTCF prompt validation failed: missing required section(s): ${missing.join(', ')}. Every AI task must supply ROLE, TASK, CONTEXT, and FORMAT explicitly.`,
      code: 'INVALID_INPUT',
      provider: 'openrouter',
    });
  }

  return { role, task, context, format };
}

export function formatRtcfPrompt(envelope: RtcfPromptEnvelope): {
  systemPrompt: string;
  userPrompt: string;
} {
  const clean = validateRtcfPromptEnvelope(envelope);
  const systemPrompt = [
    'PAANAGAM INTELLIGENCE RTCF EXECUTION PROTOCOL (MANDATORY)',
    'Follow all four explicit RTCF sections strictly. Never invent menu items, prices, reviews, or offers.',
    '',
    'ROLE:',
    clean.role,
    '',
    'FORMAT & VALIDATION RULES:',
    clean.format,
  ].join('\n');

  const userPrompt = [
    'TASK:',
    clean.task,
    '',
    'CONTEXT:',
    clean.context,
    '',
    'REQUIRED OUTPUT FORMAT:',
    clean.format,
  ].join('\n');

  return { systemPrompt, userPrompt };
}

export interface OpenRouterModelAvailabilityItem {
  modelId: string;
  role: 'text' | 'image' | 'premium_image';
  validSyntax: boolean;
  available: boolean;
  foundInLiveCatalogue: boolean;
  catalogueSource: 'live_openrouter' | 'curated_cache';
  providerFamily: string;
  modality: 'text' | 'image' | 'multimodal' | 'unknown';
  message: string;
}

export interface OpenRouterModelAvailabilityReport {
  checkedAt: string;
  baseUrl: string;
  openrouterKeyConfigured: boolean;
  strictNonSubstitution: true;
  catalogueSource: 'live_openrouter' | 'curated_cache';
  catalogueError: string | null;
  totalCatalogModels: number;
  allRequestedAvailable: boolean;
  models: OpenRouterModelAvailabilityItem[];
}

const DISALLOWED_SUBSTITUTION_PATTERNS = [
  'gemini',
  'flux',
  'nano-banana',
  'nano_banana',
  'nanobanana',
];

export function assertOpenRouterRtcfModelAllowed(modelId: string, kind: 'text' | 'image'): string {
  const trimmed = String(modelId || '').trim();
  const syntax = validateModelIdForProvider('openrouter', trimmed);
  if (!syntax.valid) {
    throw new AiProviderError({
      message: syntax.reason || `Invalid OpenRouter ${kind} model ID: "${trimmed}".`,
      code: 'MODEL_UNAVAILABLE',
      statusCode: 503,
      provider: 'openrouter',
    });
  }
  const lower = syntax.normalizedModel.toLowerCase();
  for (const blocked of DISALLOWED_SUBSTITUTION_PATTERNS) {
    if (lower.includes(blocked)) {
      throw new AiProviderError({
        message: `RTCF strict OpenRouter policy blocks substituting "${syntax.normalizedModel}" (disallowed provider family: ${blocked}). Configure an approved OpenRouter GPT model such as ${
          kind === 'text' ? OPENROUTER_RTCF_TEXT_MODEL : OPENROUTER_RTCF_IMAGE_MODEL
        }.`,
        code: 'MODEL_UNAVAILABLE',
        statusCode: 400,
        provider: 'openrouter',
      });
    }
  }
  return syntax.normalizedModel;
}

export async function verifyOpenRouterModelAvailability(params: {
  models: Array<{ modelId: string; role: 'text' | 'image' | 'premium_image' }>;
  forceRefresh?: boolean;
  restaurantId?: number;
}): Promise<OpenRouterModelAvailabilityReport> {
  const checkedAt = new Date().toISOString();
  const baseUrl = (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
  const openrouterKeyConfigured =
    Boolean(resolveOpenRouterApiKeySync(params.restaurantId).apiKey) ||
    Boolean(activeAdapters.openrouter?.isConfigured());

  const discovered = await discoverOpenRouterModels(Boolean(params.forceRefresh));
  const byId = new Map<string, OpenRouterDiscoveredModel>();
  for (const m of discovered.models) {
    byId.set(m.id.toLowerCase(), m);
  }
  const liveIdSet = new Set(discovered.liveModelIds.map((id) => id.toLowerCase()));

  const items: OpenRouterModelAvailabilityItem[] = params.models.map((entry) => {
    const trimmed = String(entry.modelId || '').trim();
    const syntax = validateModelIdForProvider('openrouter', trimmed);
    const match = byId.get(trimmed.toLowerCase());
    const foundInLive =
      discovered.source === 'live_openrouter' && liveIdSet.has(trimmed.toLowerCase());
    const available =
      syntax.valid &&
      (discovered.source === 'live_openrouter' ? foundInLive : Boolean(match));

    let message = '';
    if (!syntax.valid) {
      message = syntax.reason || `Invalid model ID "${trimmed}".`;
    } else if (!openrouterKeyConfigured) {
      message = `Model "${trimmed}" recognized in ${discovered.source}, but OPENROUTER_API_KEY is not configured on server.`;
    } else if (foundInLive) {
      message = `Verified live on OpenRouter (${match!.label}).`;
    } else if (discovered.source === 'live_openrouter' && !match) {
      message = `Model "${trimmed}" was NOT found in the live OpenRouter catalogue. Execution will fail cleanly without substituting Gemini, FLUX, or Nano Banana.`;
    } else if (match) {
      message = `Present in curated RTCF catalogue (${match.label}); live /models check unavailable (${discovered.error || 'offline'}).`;
    } else {
      message = `Model "${trimmed}" is not present in the OpenRouter catalogue.`;
    }

    return {
      modelId: trimmed,
      role: entry.role,
      validSyntax: syntax.valid,
      available: available && openrouterKeyConfigured,
      foundInLiveCatalogue: foundInLive,
      catalogueSource: discovered.source,
      providerFamily: match?.providerFamily || trimmed.split('/')[0] || 'OpenRouter',
      modality: match?.modality || (entry.role === 'text' ? 'text' : 'image'),
      message,
    };
  });

  return {
    checkedAt,
    baseUrl,
    openrouterKeyConfigured,
    strictNonSubstitution: true,
    catalogueSource: discovered.source,
    catalogueError: discovered.error || null,
    totalCatalogModels: discovered.models.length,
    allRequestedAvailable: items.every((i) => i.available),
    models: items,
  };
}

export async function generateRtcfStructuredOutput<T>(opts: {
  restaurantId: number;
  ownerUid?: string;
  idToken?: string;
  moduleId: PromptModuleId | string;
  agentName: string;
  promptId: string;
  promptVersion?: string;
  rtcf: RtcfPromptEnvelope;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  requireLiveAvailabilityCheck?: boolean;
  inputSummary?: string;
  validate: (parsed: any) => T;
}): Promise<NormalizedAiResponse<T> & { rtcfEnvelope: RtcfPromptEnvelope }> {
  const validatedEnvelope = validateRtcfPromptEnvelope(opts.rtcf);
  const requestedModel = assertOpenRouterRtcfModelAllowed(
    (opts.model || OPENROUTER_RTCF_TEXT_MODEL).trim() || OPENROUTER_RTCF_TEXT_MODEL,
    'text'
  );

  if (opts.requireLiveAvailabilityCheck) {
    const check = await verifyOpenRouterModelAvailability({
      models: [{ modelId: requestedModel, role: 'text' }],
      forceRefresh: false,
      restaurantId: opts.restaurantId,
    });
    const item = check.models[0];
    if (check.catalogueSource === 'live_openrouter' && item && !item.foundInLiveCatalogue) {
      throw new AiProviderError({
        message: `Requested OpenRouter RTCF text model "${requestedModel}" is not available in the live OpenRouter catalogue. Strict non-substitution policy prevented fallback to Gemini, FLUX, or Nano Banana.`,
        code: 'MODEL_UNAVAILABLE',
        statusCode: 503,
        provider: 'openrouter',
      });
    }
  }

  const { systemPrompt, userPrompt } = formatRtcfPrompt(validatedEnvelope);
  const res = await generateStructuredOutput<T>({
    restaurantId: opts.restaurantId,
    ownerUid: opts.ownerUid,
    idToken: opts.idToken,
    moduleId: opts.moduleId,
    taskType: 'caption_generation',
    agentName: opts.agentName,
    promptId: opts.promptId,
    promptVersion: opts.promptVersion || 'v1.0.0',
    preferredProvider: 'openrouter',
    modelOverride: requestedModel,
    disableFallback: true,
    systemPrompt,
    userPrompt,
    temperature: opts.temperature ?? 0.6,
    maxTokens: opts.maxTokens ?? 2400,
    timeoutMs: opts.timeoutMs,
    inputSummary: opts.inputSummary || `[RTCF] ${validatedEnvelope.task.slice(0, 220)}`,
    validate: opts.validate,
  });

  if (res.provider !== 'openrouter' || res.fallbackStatus.fallbackTriggered) {
    throw new AiProviderError({
      message: `RTCF strict OpenRouter policy violated: unexpected provider "${res.provider}".`,
      code: 'MODEL_UNAVAILABLE',
      statusCode: 503,
      provider: 'openrouter',
    });
  }

  return {
    ...res,
    rtcfEnvelope: validatedEnvelope,
  };
}

export async function generateRtcfImage(opts: {
  restaurantId: number;
  ownerUid?: string;
  idToken?: string;
  prompt: string;
  negativePrompt?: string;
  model?: string;
  usePremiumSunburst?: boolean;
  quality?: SunburstQuality;
  aspectRatio?: SunburstAspectRatio;
  outputFormat?: SunburstOutputFormat;
  referenceImages?: string[];
  requireLiveAvailabilityCheck?: boolean;
  timeoutMs?: number;
}) {
  const defaultModel = opts.usePremiumSunburst
    ? OPENROUTER_SUNBURST_MODEL_ID
    : OPENROUTER_RTCF_IMAGE_MODEL;
  const requestedModel = assertOpenRouterRtcfModelAllowed(
    (opts.model || defaultModel).trim() || defaultModel,
    'image'
  );

  if (opts.requireLiveAvailabilityCheck) {
    const check = await verifyOpenRouterModelAvailability({
      models: [
        {
          modelId: requestedModel,
          role: requestedModel === OPENROUTER_SUNBURST_MODEL_ID ? 'premium_image' : 'image',
        },
      ],
      forceRefresh: false,
      restaurantId: opts.restaurantId,
    });
    const item = check.models[0];
    if (check.catalogueSource === 'live_openrouter' && item && !item.foundInLiveCatalogue) {
      throw new AiProviderError({
        message: `Requested OpenRouter RTCF image model "${requestedModel}" is not available in the live OpenRouter catalogue. Strict non-substitution policy prevented fallback to Gemini, FLUX, or Nano Banana.`,
        code: 'MODEL_UNAVAILABLE',
        statusCode: 503,
        provider: 'openrouter',
      });
    }
  }

  const res = await generateMediaImage({
    restaurantId: opts.restaurantId,
    ownerUid: opts.ownerUid,
    idToken: opts.idToken,
    prompt: opts.prompt,
    negativePrompt: opts.negativePrompt,
    provider: 'openrouter',
    model: requestedModel,
    quality: opts.quality || 'high',
    aspectRatio: opts.aspectRatio || '4:5',
    outputFormat: opts.outputFormat || 'png',
    referenceImages: opts.referenceImages,
    timeoutMs: opts.timeoutMs,
    disableFallback: true,
  });

  if (res.provider !== 'openrouter' || res.fallbackTriggered) {
    throw new AiProviderError({
      message: `RTCF strict OpenRouter image policy violated: unexpected provider "${res.provider}".`,
      code: 'MODEL_UNAVAILABLE',
      statusCode: 503,
      provider: 'openrouter',
    });
  }

  return res;
}

export function getRtcfTelemetryRecords(restaurantId: number): Array<{
  id: number;
  requestId: string;
  moduleId: string;
  modality: 'text' | 'image' | 'vision';
  agentName: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  tokensUsed: number;
  estimatedCostUsd: number | null;
  durationMs: number;
  status: 'success' | 'error';
  errorMessage: string | null;
  createdAt: string;
}> {
  return recentTelemetryBuffer
    .filter(
      (r) =>
        r.restaurantId === restaurantId &&
        (r.agentName.toLowerCase().includes('rtcf') ||
          r.model.toLowerCase().includes('gpt-6.2-sol') ||
          r.model.toLowerCase().includes('gpt-image-2.6-flare') ||
          r.model.toLowerCase().includes('gpt-image-2.6-sunburst'))
    )
    .slice(-100)
    .reverse();
}



