import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NAV_SECTIONS, PAANAGAM_BRAND_COLORS } from '../src/config/navigation';
import {
  ROUTE_REGISTRY,
  getAllConfiguredRoutes,
  resolveNavigationTarget,
} from '../src/config/routeRegistry';

function runNavigationRouteCoverageTests() {
  const configuredRoutes = getAllConfiguredRoutes();
  const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');

  // 1. Verify exact 14-section PBOS structure
  assert.equal(NAV_SECTIONS.length, 15, 'NAV_SECTIONS must contain 15 PBOS internal sections');
  assert.deepEqual(
    NAV_SECTIONS.map((s) => s.id),
    [
      'executive_dashboard',
      'billing',
      'orders',
      'inventory_purchases',
      'finance',
      'recipes_sop',
      'staff_operations',
      'website_management',
      'facilities_utilities',
      'customers_loyalty',
      'marketing',
      'whatsapp_communications',
      'seo_geo',
      'automations',
      'settings',
    ],
    'NAV_SECTIONS must match the exact 14-section PBOS hierarchy'
  );
  assert.deepEqual(
    NAV_SECTIONS.map((s) => s.label),
    [
      'Executive Dashboard',
      'Billing',
      'Orders',
      'Inventory and Purchases',
      'Finance',
      'Recipes and SOP',
      'Staff and Operations',
      'Website Management',
      'Facilities & Utilities',
      'Customers and Loyalty',
      'Marketing',
      'WhatsApp and Communications',
      'Digital Growth',
      'Automations',
      'Settings',
    ],
    'NAV_SECTIONS labels must match exact PBOS specification'
  );

  assert.equal(NAV_SECTIONS.find(s => s.id === 'seo_geo')?.defaultSubTab, 'growth_overview');
  for (const [section, subTab] of [['marketing', 'marketing_os'], ['seo_geo', 'digital_growth'], ['automations', 'make_automation']] as const) {
    assert.ok(NAV_SECTIONS.find(s => s.id === section)?.subTabs.some(t => t.id === subTab));
    assert.ok(ROUTE_REGISTRY[`${section}:${subTab}`]);
  }
  assert.ok(ROUTE_REGISTRY['seo_geo:growth_overview']);

  // Verify official Paanagam colour tokens
  assert.equal(PAANAGAM_BRAND_COLORS.intelligence, '#D97706');
  assert.equal(PAANAGAM_BRAND_COLORS.pos, '#3478C9');
  assert.equal(PAANAGAM_BRAND_COLORS.website, '#26966C');
  assert.equal(PAANAGAM_BRAND_COLORS.sop, '#8B65C6');
  assert.equal(PAANAGAM_BRAND_COLORS.warmIvory, '#FFF8E7');
  assert.equal(PAANAGAM_BRAND_COLORS.darkWalnut, '#3E2723');

  // 2. Verify every configured route is present in ROUTE_REGISTRY and explicitly handled in App.tsx
  for (const route of configuredRoutes) {
    const reg = ROUTE_REGISTRY[route.routeId];
    assert.ok(reg, `Missing ROUTE_REGISTRY entry for ${route.routeId}`);
    assert.equal(reg.section, route.section, `Section mismatch for ${route.routeId}`);
    assert.equal(reg.subTab, route.subTab, `Sub-tab mismatch for ${route.routeId}`);
    assert.ok(
      reg.mappedComponents.length > 0,
      `No mapped React component defined for ${route.routeId}`
    );

    const casePattern = `case '${route.routeId}':`;
    assert.ok(
      appSource.includes(casePattern),
      `src/App.tsx is missing explicit switch handler: ${casePattern}`
    );

    const resolved = resolveNavigationTarget(route.section, route.subTab);
    assert.equal(
      `${resolved.section}:${resolved.subTab}`,
      route.routeId,
      `resolveNavigationTarget altered canonical route ${route.routeId}`
    );
  }

  // 3. Verify ROUTE_REGISTRY has no orphan entries outside NAV_SECTIONS
  const configuredIds = new Set(configuredRoutes.map((r) => r.routeId));
  for (const regId of Object.keys(ROUTE_REGISTRY)) {
    assert.ok(configuredIds.has(regId), `Orphan ROUTE_REGISTRY entry not in NAV_SECTIONS: ${regId}`);
  }

  // 4. Verify ModuleErrorBoundary, non-blank default fallback, and Warm Ivory / Dark Walnut palette in App.tsx
  assert.ok(
    appSource.includes('<ModuleErrorBoundary'),
    'src/App.tsx must wrap active module content in ModuleErrorBoundary'
  );
  assert.ok(
    appSource.includes('Module Route Not Registered'),
    'src/App.tsx must render a visible recovery card instead of null on unrecognized routes'
  );
  assert.ok(
    appSource.includes('bg-[#FFF8E7]') && appSource.includes('text-[#3E2723]'),
    'src/App.tsx must use Warm Ivory (#FFF8E7) canvas and Dark Walnut (#3E2723) primary text'
  );

  // 5. Verify all legacy 9-section and 5-section redirects land on valid 14-section PBOS routes
  const legacyCases: Array<[string, string | undefined, string]> = [
    ['overview', 'business_summary', 'executive_dashboard:business_summary'],
    ['overview', 'connection_health', 'executive_dashboard:connection_health'],
    ['overview', 'priority_alerts', 'executive_dashboard:priority_alerts'],
    ['ecosystem', 'registry', 'automations:active_workflows'],
    ['ecosystem', 'device_sync', 'billing:device_sync'],
    ['ecosystem', 'pos', 'billing:pos_counter'],
    ['ecosystem', 'website', 'website_management:storefront_manager'],
    ['ecosystem', 'sop', 'recipes_sop:bom_sop_library'],
    ['business_analysis', 'data_intelligence', 'executive_dashboard:data_intelligence'],
    ['business_analysis', 'financial_economics', 'finance:financial_economics'],
    ['business_analysis', 'menu_engineering', 'recipes_sop:menu_engineering'],
    ['business_analysis', 'new_menu_lab', 'recipes_sop:new_menu_lab'],
    ['communication', 'whatsapp_inbox', 'whatsapp_communications:whatsapp_inbox'],
    ['communication', 'receipts', 'whatsapp_communications:receipts'],
    ['communication', 'whatsapp_setup', 'whatsapp_communications:whatsapp_setup'],
    ['local_visibility', 'gbp', 'seo_geo:gbp'],
    ['local_visibility', 'seo', 'seo_geo:seo'],
    ['local_visibility', 'geo', 'seo_geo:geo'],
    ['local_visibility', 'google_services', 'seo_geo:google_services'],
    ['marketing', 'geo', 'seo_geo:geo'],
    ['marketing', 'seo', 'seo_geo:seo'],
    ['marketing', 'gmb', 'seo_geo:gbp'],
    ['marketing', 'meta', 'marketing:meta_social'],
    ['marketing', 'whatsapp_marketing', 'whatsapp_communications:whatsapp_inbox'],
    ['marketing', 'loyalty_crm', 'customers_loyalty:crm'],
    ['analysis', 'financial_economics', 'finance:financial_economics'],
    ['connectivity', 'ecosystem', 'automations:active_workflows'],
    ['settings', 'profile', 'settings:business_profile'],
    ['settings', 'backups', 'settings:backup_and_restore'],
    ['settings', 'project_connections', 'settings:firebase_migration'],
    ['unknown_section', 'unknown_subtab', 'executive_dashboard:business_summary'],
  ];

  for (const [sec, sub, expected] of legacyCases) {
    const resolved = resolveNavigationTarget(sec, sub);
    const actual = `${resolved.section}:${resolved.subTab}`;
    assert.equal(
      actual,
      expected,
      `Legacy target (${sec}, ${sub ?? 'undefined'}) resolved to ${actual}, expected ${expected}`
    );
    assert.ok(
      configuredIds.has(actual),
      `Resolved target ${actual} is not a valid configured route`
    );
  }

  console.log(
    `PASS: Verified all ${configuredRoutes.length} configured PBOS routes across ${NAV_SECTIONS.length} main sections + ${legacyCases.length} legacy compatibility redirects.`
  );
}

runNavigationRouteCoverageTests();
