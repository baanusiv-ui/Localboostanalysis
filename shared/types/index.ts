import { APPROVED_MODULES } from '../constants/business.js';

export type ModuleId = (typeof APPROVED_MODULES)[number]['id'];

export type ModuleScaffoldStatus = 'scaffolded' | 'in_progress' | 'implemented';

export interface ModuleDefinition {
  id: ModuleId;
  number: number;
  name: string;
  status: ModuleScaffoldStatus;
}

export type DependencyState = 'connected' | 'not_configured' | 'degraded';

export interface DependencyCheck {
  status: DependencyState;
  configured: boolean;
  details: string;
}

export interface HealthResponse {
  status: 'ok';
  service: string;
  version: string;
  phase: '01';
  timestamp: string;
  correlationId: string;
}

export interface ReadinessResponse {
  status: 'ready' | 'degraded';
  service: string;
  phase: '01';
  timestamp: string;
  correlationId: string;
  dependencies: {
    firebaseAdmin: DependencyCheck;
    aiRouter: DependencyCheck;
    makeEu2: DependencyCheck;
  };
}
