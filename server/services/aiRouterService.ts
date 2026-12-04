import { env } from '../config/env.js';
import { checkAiRouterReadiness } from '../integrations/aiRouter.js';

export interface AiQueryResult {
  status: 'ready' | 'not_configured' | 'error';
  promptVersion: string;
  answer: string | null;
  reason?: string;
}

export async function queryAiRouter(
  _question: string,
  _context: Record<string, unknown>,
): Promise<AiQueryResult> {
  const readiness = checkAiRouterReadiness();
  if (!readiness.configured || !env.AIROUTER_API_KEY || !env.AIROUTER_BASE_URL) {
    return {
      status: 'not_configured',
      promptVersion: 'v1.0.0',
      answer: null,
      reason: 'AIRouter is not configured; cannot generate grounded AI analysis.',
    };
  }

  return {
    status: 'not_configured',
    promptVersion: 'v1.0.0',
    answer: null,
    reason: 'AIRouter live execution requires verified API key and connected data sources.',
  };
}
