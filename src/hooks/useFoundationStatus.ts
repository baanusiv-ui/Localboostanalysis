import { useEffect, useState } from 'react';
import type { HealthResponse, ReadinessResponse } from '@shared/types/index.js';
import { fetchHealth, fetchReadiness } from '../services/apiClient';

interface FoundationStatusState {
  health: HealthResponse | null;
  readiness: ReadinessResponse | null;
  error: string | null;
  loading: boolean;
}

export function useFoundationStatus(): FoundationStatusState {
  const [state, setState] = useState<FoundationStatusState>({
    health: null,
    readiness: null,
    error: null,
    loading: true,
  });

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const [health, readiness] = await Promise.all([fetchHealth(), fetchReadiness()]);
        if (active) {
          setState({ health, readiness, error: null, loading: false });
        }
      } catch (err) {
        if (active) {
          setState({
            health: null,
            readiness: null,
            error: err instanceof Error ? err.message : 'Failed to reach API',
            loading: false,
          });
        }
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, []);

  return state;
}
