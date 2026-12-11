import type { Response } from 'express';
import { createRateLimiter } from './rate-limit.ts';
import { AiProviderError } from '../services/ai-provider.ts';

export const aiRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  keyPrefix: 'ai',
});

export const aiAdminHealthRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 15,
  keyPrefix: 'ai-admin-health',
});

export interface ClassifiedGeminiError {
  statusCode: number;
  code: string;
  message: string;
  billingUrl?: string;
  isExpectedClientError: boolean;
}

function extractUpstreamErrorDetails(err: unknown): {
  status: number | null;
  upstreamStatus: string;
  rawMessage: string;
} {
  const anyErr = err as any;
  let status: number | null =
    typeof anyErr?.status === 'number' && Number.isFinite(anyErr.status)
      ? anyErr.status
      : typeof anyErr?.statusCode === 'number' && Number.isFinite(anyErr.statusCode)
        ? anyErr.statusCode
        : null;
  let upstreamStatus = '';
  let rawMessage =
    anyErr && typeof anyErr.message === 'string' ? anyErr.message.trim() : '';

  if (rawMessage) {
    const jsonStart = rawMessage.indexOf('{');
    if (jsonStart !== -1) {
      try {
        const parsed = JSON.parse(rawMessage.slice(jsonStart));
        const inner = parsed?.error || parsed;
        if (typeof inner?.code === 'number' && Number.isFinite(inner.code)) {
          status = inner.code;
        }
        if (typeof inner?.status === 'string') {
          upstreamStatus = inner.status;
        }
        if (typeof inner?.message === 'string' && inner.message.trim()) {
          rawMessage = inner.message.trim();
        }
      } catch {
        // Keep rawMessage as-is when not JSON
      }
    }
  }

  return { status, upstreamStatus, rawMessage };
}

export function classifyGeminiApiError(
  err: unknown,
  fallbackMessage = 'AI request failed.'
): ClassifiedGeminiError {
  if (err instanceof AiProviderError) {
    return {
      statusCode: err.statusCode,
      code: err.code,
      message: err.message,
      isExpectedClientError: err.statusCode >= 400 && err.statusCode < 500,
    };
  }

  const { status, upstreamStatus, rawMessage } = extractUpstreamErrorDetails(err);
  const lower = `${upstreamStatus} ${rawMessage}`.toLowerCase();

  if (
    status === 402 ||
    lower.includes('prepayment credits are depleted') ||
    lower.includes('credits are depleted') ||
    lower.includes('insufficient credits')
  ) {
    return {
      statusCode: 402,
      code: 'GEMINI_CREDITS_DEPLETED',
      billingUrl: 'https://ai.studio/projects',
      message:
        'Gemini API prepayment credits are depleted for this project. Manage your project billing at https://ai.studio/projects or select a billing-enabled API key in Settings > Secrets.',
      isExpectedClientError: true,
    };
  }

  if (
    status === 429 ||
    upstreamStatus === 'RESOURCE_EXHAUSTED' ||
    lower.includes('quota exceeded') ||
    lower.includes('resource_exhausted')
  ) {
    return {
      statusCode: 429,
      code: 'GEMINI_QUOTA_EXCEEDED',
      billingUrl: 'https://ai.studio/projects',
      message:
        'Gemini API quota or rate limit was reached. Please wait a moment and retry, or select a billing-enabled API key in Settings > Secrets to increase your quota.',
      isExpectedClientError: true,
    };
  }

  if (
    status === 403 ||
    upstreamStatus === 'PERMISSION_DENIED' ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('gemini_api_key is not configured')
  ) {
    return {
      statusCode: status === 400 ? 400 : 403,
      code: 'GEMINI_API_KEY_INVALID',
      message:
        'Gemini API access was denied or the API key is invalid. Please check or select a valid API key in Settings > Secrets.',
      isExpectedClientError: true,
    };
  }

  if (status === 404 || upstreamStatus === 'NOT_FOUND') {
    return {
      statusCode: 404,
      code: 'GEMINI_MODEL_NOT_FOUND',
      message: 'Requested Gemini model is unavailable.',
      isExpectedClientError: true,
    };
  }

  return {
    statusCode: status && status >= 400 && status < 600 ? status : 500,
    code: 'AI_REQUEST_FAILED',
    message: fallbackMessage,
    isExpectedClientError: Boolean(status && status >= 400 && status < 500),
  };
}

export function handleAiRouteError(
  res: Response,
  err: unknown,
  fallbackMessage = 'AI request failed.'
) {
  if (err instanceof AiProviderError) {
    return res.status(err.statusCode).json({
      error: process.env.NODE_ENV === 'production' ? fallbackMessage : err.message,
      code: err.code,
      requestId: err.requestId,
      provider: err.provider,
      fallbackAttempted: err.fallbackAttempted,
    });
  }

  const classified = classifyGeminiApiError(err, fallbackMessage);
  return res.status(classified.statusCode).json({
    error: classified.message,
    code: classified.code,
    ...(classified.billingUrl ? { billingUrl: classified.billingUrl } : {}),
  });
}
