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

export function handleAiRouteError(
  res: Response,
  err: unknown,
  fallbackMessage = 'AI request failed.'
) {
  if (err instanceof AiProviderError) {
    return res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      requestId: err.requestId,
      provider: err.provider,
      fallbackAttempted: err.fallbackAttempted,
    });
  }
  const message =
    err && typeof err === 'object' && 'message' in err && typeof (err as any).message === 'string'
      ? (err as any).message
      : fallbackMessage;
  return res.status(500).json({ error: message || fallbackMessage });
}
