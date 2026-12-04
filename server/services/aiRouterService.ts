import { env } from '../config/env.js';

export interface AiQueryResult {
  status: 'ready' | 'not_configured' | 'error';
  promptVersion: string;
  answer: string | null;
  reason?: string;
}

export async function queryAiRouter(
  question: string,
  context: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
): Promise<AiQueryResult> {
  if (!env.AIROUTER_API_KEY.trim() || !env.AIROUTER_BASE_URL.trim()) {
    return {
      status: 'not_configured',
      promptVersion: 'v1.0.0',
      answer: null,
      reason: 'AIRouter is not configured; cannot generate grounded AI analysis.',
    };
  }

  try {
    const endpoint = `${env.AIROUTER_BASE_URL.replace(/\/+$/, '')}/v1/chat/completions`;
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.AIROUTER_API_KEY}`,
      },
      body: JSON.stringify({
        model: env.AIROUTER_MODEL || 'paanagam-default',
        messages: [
          {
            role: 'system',
            content: `You are Paanagam Intelligence AI Advisor. Ground all answers in: ${JSON.stringify(context)}`,
          },
          { role: 'user', content: question },
        ],
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      return {
        status: 'error',
        promptVersion: 'v1.0.0',
        answer: null,
        reason: `AIRouter returned HTTP ${response.status}`,
      };
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const answer = data.choices?.[0]?.message?.content ?? null;
    return {
      status: answer ? 'ready' : 'error',
      promptVersion: 'v1.0.0',
      answer,
    };
  } catch (err) {
    return {
      status: 'error',
      promptVersion: 'v1.0.0',
      answer: null,
      reason: err instanceof Error ? err.message : 'AIRouter request failed',
    };
  }
}
