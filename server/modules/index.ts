import { APPROVED_MODULES } from '../../shared/constants/business.js';

export interface BackendModuleBoundary {
  id: (typeof APPROVED_MODULES)[number]['id'];
  number: number;
  name: string;
  phase01Status: 'scaffolded';
}

export const BACKEND_MODULE_BOUNDARIES: readonly BackendModuleBoundary[] = APPROVED_MODULES.map((m) => ({
  id: m.id,
  number: m.number,
  name: m.name,
  phase01Status: 'scaffolded',
}));
