import type { HealthResponse, ReadinessResponse } from '@shared/types/index.js';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

function apiUrl(path: string): string {
  if (!path.startsWith('/api/v1/')) {
    throw new Error('Invalid API path');
  }
  return `${API_BASE_URL}${path}`;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(apiUrl('/api/v1/health'));
  if (!res.ok) {
    throw new Error(`Health check failed with status ${res.status}`);
  }
  return (await res.json()) as HealthResponse;
}

export async function fetchReadiness(): Promise<ReadinessResponse> {
  const res = await fetch(apiUrl('/api/v1/readiness'));
  // 503 is expected when Phase 02+ dependencies are not yet configured
  if (!res.ok && res.status !== 503) {
    throw new Error(`Readiness check failed with status ${res.status}`);
  }
  return (await res.json()) as ReadinessResponse;
}

export async function fetchAuthenticatedModule<T>(
  path: string,
  idToken: string,
): Promise<T> {
  const res = await fetch(apiUrl(path), {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  if (!res.ok) {
    throw new Error(`Authenticated request to ${path} failed with status ${res.status}`);
  }
  return (await res.json()) as T;
}
