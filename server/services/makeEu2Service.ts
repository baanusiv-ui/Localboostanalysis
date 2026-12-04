import { buildIdempotencyKey } from '../../shared/automation/automationEngine.js';
import { env } from '../config/env.js';

export interface MakeEu2ExecutionResult {
  status: 'executed' | 'not_configured' | 'error';
  idempotencyKey: string;
  reason?: string;
}

export async function triggerMakeEu2Scenario(
  scenarioId: string,
  periodDateIst: string,
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
): Promise<MakeEu2ExecutionResult> {
  const idempotencyKey = buildIdempotencyKey(scenarioId, periodDateIst);
  if (!env.MAKE_EU2_WEBHOOK_URL.trim()) {
    return {
      status: 'not_configured',
      idempotencyKey,
      reason: 'MAKE_EU2_WEBHOOK_URL is not configured.',
    };
  }

  try {
    const res = await fetchImpl(env.MAKE_EU2_WEBHOOK_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(env.MAKE_EU2_API_KEY ? { 'x-make-apikey': env.MAKE_EU2_API_KEY } : {}),
        'x-idempotency-key': idempotencyKey,
      },
      body: JSON.stringify({ scenarioId, periodDateIst, ...payload }),
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      return { status: 'error', idempotencyKey, reason: `Make EU2 returned HTTP ${res.status}` };
    }
    return { status: 'executed', idempotencyKey };
  } catch (err) {
    return {
      status: 'error',
      idempotencyKey,
      reason: err instanceof Error ? err.message : 'Make EU2 request failed',
    };
  }
}
