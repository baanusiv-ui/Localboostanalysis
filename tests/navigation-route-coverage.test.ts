import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  INTELLIGENCE_SIDEBAR_ITEMS,
  NAV_SECTIONS,
  PAANAGAM_BRAND_COLORS,
} from '../src/config/navigation';
import {
  ROUTE_REGISTRY,
  LEGACY_ROUTE_REDIRECTS,
  canAccessPbosRoute,
  getAllConfiguredRoutes,
  resolveNavigationTarget,
} from '../src/config/routeRegistry';

function runNavigationRouteCoverageTests() {
  const configuredRoutes = getAllConfiguredRoutes();
  const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');

  // 1. Verify active 10-section PBOS structure (with POS, FIFO Inventory, Recipes/SOP, Staff & Ops, Facilities removed)
  assert.equal(NAV_SECTIONS.length, 12, 'NAV_SECTIONS must contain 12 active Intelligence & Growth sections');
  assert.deepEqual(
    NAV_SECTIONS.map((s) => s.id),
    [
      'executive_dashboard',
      'business_intelligence',
      'sales_intelligence',
      'website_management',
      'customers_loyalty',
      'marketing',
      'competitor_intelligence',
      'ai_advisor',
      'seo_geo',
      'automations',
      'reports_alerts',
      'settings',
    ],
    'NAV_SECTIONS must match the active Intelligence & Growth hierarchy'
  );
  assert.deepEqual(
    NAV_SECTIONS.map((s) => s.label),
    [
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
    ],
    'NAV_SECTIONS labels must match active Intelligence & Growth specification'
  );

  for (const removedId of [
    'billing',
    'inventory_purchases',
    'recipes_sop',
    'staff_operations',
    'facilities_utilities',
  ]) {
    assert.equal(
      NAV_SECTIONS.some((s) => s.id === removedId),
      false,
      `Removed module ${removedId} must not appear in NAV_SECTIONS`
    );
    assert.equal(
      INTELLIGENCE_SIDEBAR_ITEMS.some((s) => s.id === removedId),
      false,
      `Removed module ${removedId} must not appear in INTELLIGENCE_SIDEBAR_ITEMS`
    );
  }

  assert.equal(NAV_SECTIONS.find(s => s.id === 'seo_geo')?.defaultSubTab, 'growth_overview');
  for (const sec of NAV_SECTIONS) {
    assert.equal(
      sec.subTabs[0]?.id,
      sec.defaultSubTab,
      `Section ${sec.id} defaultSubTab (${sec.defaultSubTab}) must be its first sub-tab for logical left-to-right navigation`
    );
  }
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

  // No unregistered render handlers; connection setup is centralized.
  const renderedIds = [...appSource.matchAll(/case '([a-z_]+:[a-z_]+)':/g)].map(match => match[1]);
  for (const routeId of renderedIds) assert.ok(configuredIds.has(routeId), `Unregistered rendering route: ${routeId}`);
  for (const routeId of ['settings:google_services', 'settings:meta_connections', 'settings:whatsapp_setup']) {
    assert.ok(configuredIds.has(routeId), `Missing centralized connection route: ${routeId}`);
  }
  assert.equal(resolveNavigationTarget('marketing', 'meta_connections').section, 'settings');
  assert.equal(resolveNavigationTarget('analysis', 'new_menu_lab').subTab, 'new_menu_lab');
  for (const [alias, expected] of Object.entries(LEGACY_ROUTE_REDIRECTS)) {
    assert.ok(configuredIds.has(`${expected.section}:${expected.subTab}`), `Invalid alias target ${alias}`);
    assert.deepEqual(resolveNavigationTarget(alias), expected, `Incorrect legacy redirect ${alias}`);
  }
  assert.deepEqual(resolveNavigationTarget('constructor'), { section: 'executive_dashboard', subTab: 'business_summary' });
  assert.deepEqual(resolveNavigationTarget('whatsapp_communications', 'whatsapp_inbox'), { section: 'settings', subTab: 'whatsapp_inbox' });
  assert.deepEqual(resolveNavigationTarget('finance', 'financial_economics'), { section: 'sales_intelligence', subTab: 'sales_analytics' });
  // Restored facilities tabs retain the original restricted settings permission.
  const facilitiesRoutes = [
    ['business_intelligence', 'cctv_vision'],
    ['business_intelligence', 'workforce_intelligence'],
    ['business_intelligence', 'energy_management'],
    ['reports_alerts', 'compliance_licences'],
    ['reports_alerts', 'compliance_audit'],
    ['reports_alerts', 'equipment_maintenance'],
    ['reports_alerts', 'housekeeping'],
  ] as const;
  for (const [section, subTab] of facilitiesRoutes) {
    const routeId = `${section}:${subTab}`;
    const target = { section, subTab };
    assert.ok(configuredIds.has(routeId));
    assert.deepEqual(ROUTE_REGISTRY[routeId].mappedComponents, subTab === 'compliance_licences' ? ['ComplianceFacilitiesModule', 'FacilitiesAndUtilitiesModule'] : ['ComplianceFacilitiesModule']);
    assert.deepEqual(resolveNavigationTarget('facilities_utilities', subTab), target);
    assert.ok(appSource.includes(`mode="${subTab}"`));
    for (const role of ['owner', 'administrator']) assert.equal(canAccessPbosRoute(role, target), true);
    for (const role of ['manager', 'viewer', 'marketing_staff', 'cashier', 'operator', 'customer']) {
      assert.equal(canAccessPbosRoute(role, target), false, `Unauthorized facilities route: ${role} ${routeId}`);
    }
  }
  const recoveredFacilitiesRoutes = [
    ['business_intelligence', 'eb_electricity'],
    ['business_intelligence', 'smart_plugs_iot'],
    ['business_intelligence', 'cctv_nvr'],
    ['business_intelligence', 'gas_water_utilities'],
    ['reports_alerts', 'equipment_register'],
  ] as const;
  for (const [section, subTab] of recoveredFacilitiesRoutes) {
    const target = { section, subTab };
    assert.deepEqual(resolveNavigationTarget('facilities_utilities', subTab), target);
    assert.deepEqual(ROUTE_REGISTRY[`${section}:${subTab}`].mappedComponents, ['FacilitiesAndUtilitiesModule']);
    assert.ok(appSource.includes(`activeSubTab="${subTab}"`));
    for (const role of ['owner','administrator']) assert.equal(canAccessPbosRoute(role,target),true);
    for (const role of ['manager','viewer','marketing_staff','cashier','operator','customer']) assert.equal(canAccessPbosRoute(role,target),false);
  }
  const restoredApi = fs.readFileSync(path.resolve(process.cwd(), 'src/routes/pbos.ts'), 'utf-8');
  assert.ok(restoredApi.includes("get('/facilities/workspace', requirePbosPermission('settings:read'), facilitiesOwnerOnly"));
  for (const endpoint of ['equipment','eb-readings','smart-plugs','gas-water']) {
    assert.ok(restoredApi.replace(/\s+/g,'').includes(`post('/facilities/${endpoint}',requirePbosPermission('settings:governance'),facilitiesOwnerOnly`));
  }
  const facilitiesApi = fs.readFileSync(path.resolve(process.cwd(), 'src/routes/compliance-facilities.ts'), 'utf-8');
  const facilitiesHandlers = [...facilitiesApi.matchAll(/complianceFacilitiesRouter\.(?:get|post|patch|delete|put)\(\s*'[^']+',\s*requireAuth,\s*requireRestaurantTenant,\s*requireRole\(/g)];
  assert.equal(facilitiesHandlers.length, [...facilitiesApi.matchAll(/complianceFacilitiesRouter\.(?:get|post|patch|delete|put)\(/g)].length, 'Every facilities endpoint must check authentication, tenant and role');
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
    ['ecosystem', 'device_sync', 'executive_dashboard:connection_health'],
    ['ecosystem', 'pos', 'business_intelligence:data_intelligence'],
    ['ecosystem', 'website', 'website_management:storefront_manager'],
    ['ecosystem', 'sop', 'executive_dashboard:business_summary'],
    ['business_analysis', 'data_intelligence', 'executive_dashboard:data_intelligence'],
    ['business_analysis', 'financial_economics', 'business_intelligence:data_intelligence'],
    ['business_analysis', 'menu_engineering', 'executive_dashboard:data_intelligence'],
    ['business_analysis', 'new_menu_lab', 'business_intelligence:new_menu_lab'],
    ['communication', 'whatsapp_inbox', 'settings:whatsapp_inbox'],
    ['communication', 'receipts', 'executive_dashboard:business_summary'],
    ['communication', 'whatsapp_setup', 'settings:whatsapp_setup'],
    ['local_visibility', 'gbp', 'seo_geo:gbp'],
    ['local_visibility', 'seo', 'seo_geo:seo'],
    ['local_visibility', 'geo', 'seo_geo:geo'],
    ['local_visibility', 'google_services', 'settings:google_services'],
    ['marketing', 'geo', 'seo_geo:geo'],
    ['marketing', 'seo', 'seo_geo:seo'],
    ['marketing', 'gmb', 'seo_geo:gbp'],
    ['marketing', 'meta', 'marketing:meta_social'],
    ['marketing', 'whatsapp_marketing', 'settings:whatsapp_inbox'],
    ['marketing', 'loyalty_crm', 'customers_loyalty:crm'],
    ['analysis', 'financial_economics', 'business_intelligence:data_intelligence'],
    ['connectivity', 'ecosystem', 'automations:active_workflows'],
    ['settings', 'profile', 'settings:business_profile'],
    ['settings', 'backups', 'settings:backup_and_restore'],
    ['settings', 'project_connections', 'settings:firebase_migration'],
    ['finance', 'accounting_ledger', 'business_intelligence:data_intelligence'],
    ['finance', 'daily_expenses', 'business_intelligence:data_intelligence'],
    ['finance', 'capital_assets', 'business_intelligence:data_intelligence'],
    ['finance', 'bank_reconciliation', 'business_intelligence:data_intelligence'],
    ['unknown_section', 'unknown_subtab', 'executive_dashboard:business_summary'],
  ];

  for (const removedFinanceRoute of [
    'finance:accounting_ledger',
    'finance:daily_expenses',
    'finance:capital_assets',
    'finance:bank_reconciliation',
  ]) {
    assert.equal(
      Boolean(ROUTE_REGISTRY[removedFinanceRoute]),
      false,
      `Removed POS-accounting Finance route ${removedFinanceRoute} must not exist in ROUTE_REGISTRY`
    );
  }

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
