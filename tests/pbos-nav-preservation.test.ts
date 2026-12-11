import test from 'node:test';
import assert from 'node:assert/strict';
import { ROUTE_REGISTRY, LEGACY_ROUTE_REDIRECTS, resolveNavigationTarget } from '../src/config/routeRegistry.ts';
import { NAV_SECTIONS, MOBILE_PRIMARY_SECTIONS, MOBILE_TAB_LABELS, SUBTAB_GROUPS } from '../src/config/navigation.ts';

test('navigation preserved: 12 modules, 47 routes, 134 legacy redirects', () => {
  assert.equal(NAV_SECTIONS.length, 12);
  assert.equal(Object.keys(ROUTE_REGISTRY).length, 47);
  assert.equal(Object.keys(LEGACY_ROUTE_REDIRECTS).length, 134);
});

test('every legacy redirect resolves to a registered route', () => {
  for (const [legacy, target] of Object.entries(LEGACY_ROUTE_REDIRECTS)) {
    const section = NAV_SECTIONS.find((s) => s.id === target.section);
    assert.ok(section, `${legacy} → unknown section ${target.section}`);
    assert.ok(section.subTabs.some((t) => t.id === target.subTab), `${legacy} → unknown sub-tab ${target.subTab}`);
  }
});

test('mobile bottom bar: Home, Growth, AI Advisor, Alerts (+ More) map to real sections', () => {
  assert.deepEqual([...MOBILE_PRIMARY_SECTIONS], ['executive_dashboard', 'seo_geo', 'ai_advisor', 'reports_alerts']);
  assert.deepEqual(MOBILE_PRIMARY_SECTIONS.map((id) => MOBILE_TAB_LABELS[id]), ['Home', 'Growth', 'AI Advisor', 'Alerts']);
  for (const id of MOBILE_PRIMARY_SECTIONS) assert.ok(NAV_SECTIONS.some((s) => s.id === id));
});

test('sub-tab groups only reference real sub-tabs and cover every Settings view exactly once', () => {
  for (const [sectionId, groups] of Object.entries(SUBTAB_GROUPS)) {
    const section = NAV_SECTIONS.find((s) => s.id === sectionId)!;
    const ids = groups!.flatMap((g) => g.ids);
    assert.equal(new Set(ids).size, ids.length, 'no sub-tab listed twice');
    for (const id of ids) assert.ok(section.subTabs.some((t) => t.id === id), `${sectionId}:${id} missing`);
    if (sectionId === 'settings') assert.deepEqual([...ids].sort(), section.subTabs.map((t) => t.id).sort());
  }
});

test('every legacy deep link resolves to its redirect target (browser history / bookmarks keep working)', () => {
  for (const [legacy, target] of Object.entries(LEGACY_ROUTE_REDIRECTS)) {
    assert.deepEqual(resolveNavigationTarget(legacy), target, legacy);
  }
});
