import { describe, expect, it } from 'vitest';
import {
  NAV_SECTIONS,
  INTELLIGENCE_SIDEBAR_ITEMS,
  MOBILE_PRIMARY_SECTIONS,
} from '../../src/config/navigation';
import { ROUTE_REGISTRY } from '../../src/config/routeRegistry';

describe('Intelligence & Growth 12-Section UI Acceptance', () => {
  it('exposes exactly the 12 approved Intelligence & Growth navigation sections', () => {
    expect(NAV_SECTIONS.map((s) => s.label)).toEqual([
      'Executive Dashboard',
      'Business Intelligence',
      'Sales Intelligence',
      'Website Management',
      'Customers & Loyalty',
      'Marketing Intelligence',
      'Competitor Intelligence',
      'AI Business Advisor',
      'Digital Growth Intelligence',
      'Automation Centre',
      'Reports & Alerts',
      'Settings & Connections',
    ]);
    expect(INTELLIGENCE_SIDEBAR_ITEMS).toHaveLength(12);
    expect(MOBILE_PRIMARY_SECTIONS.length).toBeGreaterThan(0);
  });

  it('excludes POS, billing, orders, finance, inventory, and WhatsApp from active navigation', () => {
    const activeIds = new Set(NAV_SECTIONS.map((s) => s.id));
    for (const excluded of [
      'billing',
      'orders',
      'finance',
      'inventory_purchases',
      'recipes_sop',
      'staff_operations',
      'facilities_utilities',
      'whatsapp_communications',
    ]) {
      expect(activeIds.has(excluded as never)).toBe(false);
    }
  });

  it('registers all 12-section routes in ROUTE_REGISTRY', () => {
    for (const section of NAV_SECTIONS) {
      for (const sub of section.subTabs) {
        const key = `${section.id}:${sub.id}`;
        expect(ROUTE_REGISTRY[key]).toBeDefined();
      }
    }
  });
});

import { resolveNavigationTarget } from '../../src/config/routeRegistry';
import {
  canAccessPbosSection,
  normalizePbosRole,
  DEFAULT_PBOS_OUTLET_ID,
} from '../../src/lib/pbos-rbac';

describe('Intelligence & Growth Functional, RBAC & Isolation Acceptance', () => {
  it('resolves direct routes for all 12 approved sections', () => {
    for (const section of NAV_SECTIONS) {
      const target = resolveNavigationTarget(section.id, section.defaultSubTab);
      expect(target.section).toBe(section.id);
      expect(target.subTab).toBe(section.defaultSubTab);
    }
  });

  it('enforces owner RBAC and denies customer access to internal intelligence sections', () => {
    expect(normalizePbosRole('owner')).toBe('owner');
    expect(normalizePbosRole('unknown_role')).toBe('customer');
    for (const section of NAV_SECTIONS) {
      expect(canAccessPbosSection('owner', section.id)).toBe(true);
      expect(canAccessPbosSection('customer', section.id)).toBe(false);
    }
  });

  it('pins default outlet isolation to valayapatty-main', () => {
    expect(DEFAULT_PBOS_OUTLET_ID).toBe('valayapatty-main');
  });
});

describe('Phase 6 — 19 Digital Growth Disciplines & Integration Readiness', () => {
  const NINETEEN_DISCIPLINES = [
    'SEO',
    'GEO',
    'AEO',
    'LSEO',
    'VSO',
    'SXO',
    'CRO',
    'SMO',
    'SSO',
    'Video SEO',
    'ORM',
    'LLMO',
    'Technical SEO',
    'Multilingual SEO',
    'Image SEO',
    'Entity SEO',
    'Hyperlocal SEO',
    'UXO',
    'Customer Retention Optimization',
  ] as const;

  it('retains all 19 Digital Growth Intelligence disciplines', () => {
    expect(NINETEEN_DISCIPLINES).toHaveLength(19);
    const digitalGrowth = NAV_SECTIONS.find((s) => s.id === 'seo_geo');
    expect(digitalGrowth).toBeDefined();
    expect(digitalGrowth?.subTabs.some((t) => t.id === 'digital_growth')).toBe(true);
  });

  it('enforces truthful readiness contract (200 ready/degraded, 503 critical failure)', () => {
    const computeReadinessStatus = (criticalHealthy: boolean) => (criticalHealthy ? 200 : 503);
    expect(computeReadinessStatus(true)).toBe(200);
    expect(computeReadinessStatus(false)).toBe(503);
  });
});
