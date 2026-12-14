import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  NAV_SECTIONS,
  INTELLIGENCE_SIDEBAR_ITEMS,
  MOBILE_PRIMARY_SECTIONS,
  MOBILE_BOTTOM_TABS,
  resolveMobileTabs,
  NAV_GROUPS,
  SUBTAB_GROUPS,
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
    expect(MOBILE_BOTTOM_TABS.map((t) => t.label)).toEqual(['Home', 'Growth', 'AI Advisor', 'Alerts']);
    expect(NAV_GROUPS.map((g) => g.label)).toEqual(['My Business', 'Growth', 'AI & Management', 'Settings']);
    expect(NAV_SECTIONS.every((s) => NAV_GROUPS.some((g) => g.id === s.group))).toBe(true);
    for (const tab of MOBILE_BOTTOM_TABS) {
      expect(NAV_SECTIONS.some((s) => s.id === tab.preferredSection && s.group === tab.group)).toBe(true);
    }
  });

  it('preserves the accessible More dialog trigger in the mobile navigation', () => {
    const source = readFileSync('src/App.tsx', 'utf8');
    const start = source.indexOf('data-bottom-nav');
    const end = source.indexOf('</nav>', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const mobileNav = source.slice(start, end);
    expect(mobileNav).toContain('aria-label="More: open full menu"');
    expect(mobileNav).toContain('aria-haspopup="dialog"');
    expect(mobileNav).toContain('aria-expanded={mobileMenuOpen}');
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

import { canAccessFacilityRoute, canAccessPbosRoute, resolveNavigationTarget } from '../../src/config/routeRegistry';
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

// Recovered from legacy PR #9 without restoring historical navigation counts or layouts.
it('grouped sub-tabs reference real routes without duplicate Settings views', () => {
  for (const [sectionId, groups] of Object.entries(SUBTAB_GROUPS)) {
    const section = NAV_SECTIONS.find(s => s.id === sectionId);
    expect(section).toBeDefined();
    const ids = groups.flatMap(group => group.ids);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(section!.subTabs.some(tab => tab.id === id)).toBe(true);
      expect(ROUTE_REGISTRY[sectionId + ':' + id]).toBeDefined();
    }
    if (sectionId === 'settings') {
      expect([...ids].sort()).toEqual(section!.subTabs.map(tab => tab.id).sort());
    }
  }
});

// Recovered from legacy PRs #7/#9: aliases and direct navigation obey the current policy.
it('does not treat inherited object properties as navigation aliases', () => {
  const home = {section:'executive_dashboard',subTab:'business_summary'};
  for (const input of ['constructor','toString','__proto__','hasOwnProperty','valueOf']) {
    expect(resolveNavigationTarget(input)).toEqual(home);
    expect(resolveNavigationTarget(input,'unknown')).toEqual(home);
  }
});

it('route authorization enforces existing AI, facility and section visibility', () => {
  const ai = resolveNavigationTarget('ai_advisor');
  expect(canAccessPbosRoute('owner',ai)).toBe(true);
  expect(canAccessPbosRoute('manager',ai)).toBe(false);
  const camera = resolveNavigationTarget('facilities_utilities:cctv_vision');
  expect(canAccessPbosRoute('viewer',camera)).toBe(false);
  // Camera views sit under Business Intelligence, so the section permission matrix applies
  // on top of the facility gate: the gate admits managers, the section does not.
  expect(canAccessPbosRoute('owner',camera)).toBe(true);
  expect(canAccessPbosRoute('administrator',camera)).toBe(true);
  expect(canAccessFacilityRoute('manager','business_intelligence:cctv_vision')).toBe(true);
  expect(canAccessPbosSection('manager',camera.section)).toBe(false);
  expect(canAccessPbosRoute('manager',camera)).toBe(false);
  expect(canAccessPbosRoute('customer',resolveNavigationTarget('executive_dashboard'))).toBe(false);
  expect(canAccessPbosRoute(undefined,resolveNavigationTarget('settings'))).toBe(false);
  expect(canAccessPbosRoute('owner',{section:'settings',subTab:'not_registered'})).toBe(false);
});

it('bottom navigation shows only role-permitted tabs and marks at most one active', () => {
  const visibleFor = (role: string) =>
    NAV_SECTIONS.filter((s) => canAccessPbosSection(role, s.id) && (s.id !== 'ai_advisor' || role === 'owner'));
  const labels = (role: string) => resolveMobileTabs(visibleFor(role), 'executive_dashboard').map((t) => t.label);
  expect(labels('owner')).toEqual(['Home', 'Growth', 'AI Advisor', 'Alerts']);
  expect(labels('viewer')).toEqual(['Home', 'Growth', 'Alerts']);
  for (const role of ['manager', 'cashier', 'marketing_staff', 'customer']) {
    expect(labels(role)).not.toContain('AI Advisor');
    expect(labels(role)).not.toContain('Alerts');
  }
  for (const role of ['owner', 'viewer', 'marketing_staff', 'manager']) {
    const visible = visibleFor(role);
    for (const section of visible) {
      const tabs = resolveMobileTabs(visible, section.id);
      expect(tabs.filter((t) => t.active).length).toBeLessThanOrEqual(1);
      for (const tab of tabs) expect(visible).toContain(tab.target);
    }
  }
  const onAlerts = resolveMobileTabs(visibleFor('owner'), 'reports_alerts').filter((t) => t.active);
  expect(onAlerts.map((t) => t.label)).toEqual(['Alerts']);
});
