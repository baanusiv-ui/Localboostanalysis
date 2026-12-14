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
  canAccessFacilityRoute,
  getAllConfiguredRoutes,
  resolveNavigationTarget,
} from '../src/config/routeRegistry';

function runNavigationRouteCoverageTests() {
  const configuredRoutes = getAllConfiguredRoutes();
  const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');

  const facilitiesSource = fs.readFileSync(path.resolve(process.cwd(), 'src/routes/compliance-facilities.ts'), 'utf-8').replace(/\r\n/g, '\n');
  for (const endpoint of ['compliance', 'inspections', 'cctv-workforce', 'energy-equipment', 'housekeeping']) {
    const routeStart = facilitiesSource.indexOf("complianceFacilitiesRouter.get(\n  '/restaurants/:restaurantId/facilities/" + endpoint + "',");
    assert.ok(routeStart >= 0, `Missing facilities GET ${endpoint}`);
    const guard = facilitiesSource.slice(routeStart, facilitiesSource.indexOf('async (req:', routeStart));
    assert.ok(guard.includes('requireAuth'), `Missing authentication for ${endpoint}`);
    assert.ok(guard.includes("requireRole(['owner', 'administrator', 'manager'])"), `Missing management read restriction for ${endpoint}`);
    assert.ok(guard.includes('requireRestaurantTenant'), `Missing tenant guard for ${endpoint}`);
  }
  assert.ok(!facilitiesSource.includes("'Live KDS Active'"), 'Historical orders must not imply live KDS connectivity');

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
  for (const [section, subTab] of [['marketing', 'marketing_os'], ['seo_geo', 'digital_growth'], ['automations', 'internal_workflows']] as const) {
    assert.ok(NAV_SECTIONS.find(s => s.id === section)?.subTabs.some(t => t.id === subTab));
    assert.ok(ROUTE_REGISTRY[`${section}:${subTab}`]);
  }
  assert.ok(ROUTE_REGISTRY['seo_geo:growth_overview']);
  assert.ok(!NAV_SECTIONS.some(s => s.subTabs.some(t => t.id === 'make_automation')));
  assert.ok(!ROUTE_REGISTRY['automations:make_automation']);

  // Verify official Paanagam colour tokens
  assert.equal(PAANAGAM_BRAND_COLORS.intelligence, '#D97706');
  assert.equal(PAANAGAM_BRAND_COLORS.pos, '#3478C9');
  assert.equal(PAANAGAM_BRAND_COLORS.website, '#26966C');
  assert.equal(PAANAGAM_BRAND_COLORS.sop, '#8B65C6');
  assert.equal(PAANAGAM_BRAND_COLORS.warmIvory, '#FFF8E7');
  assert.equal(PAANAGAM_BRAND_COLORS.darkWalnut, '#3E2723');

  // Excluded operational modules remain detached; facilities are retained within intelligence and reports.
  for (const prefix of ['orders', 'finance', 'billing', 'inventory_purchases', 'recipes_sop', 'staff_operations', 'facilities_utilities', 'whatsapp_communications']) {
    assert.ok(!appSource.includes(`case '${prefix}:`), `Removed operational route remains in shell: ${prefix}`);
  }
  assert.ok(!appSource.includes('/facilities/compliance-alerts'), 'Removed facility alerts must not be fetched by the shell');

  for (const routeId of ["business_intelligence:cctv_vision","business_intelligence:workforce_intelligence","business_intelligence:energy_management","reports_alerts:equipment_maintenance","reports_alerts:compliance_licences","reports_alerts:compliance_audit","reports_alerts:housekeeping"]) {
    assert.ok(ROUTE_REGISTRY[routeId], `Missing retained facility route ${routeId}`);
    assert.ok(canAccessFacilityRoute('owner', routeId));
    assert.ok(canAccessFacilityRoute('administrator', routeId));
    assert.ok(canAccessFacilityRoute('manager', routeId));
    assert.equal(canAccessFacilityRoute('viewer', routeId), false);
    assert.equal(canAccessFacilityRoute('customer', routeId), false);
  }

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

  assert.ok(!ROUTE_REGISTRY['executive_dashboard:priority_alerts'], 'Duplicate executive alerts must be an alias only');
  assert.deepEqual(resolveNavigationTarget('executive_dashboard', 'priority_alerts'), { section: 'reports_alerts', subTab: 'priority_alerts' });
  assert.ok(!appSource.includes("case 'executive_dashboard:priority_alerts':"));

  // Dedicated route owners: do not mount analytics and reports together on multiple routes.
  assert.deepEqual(ROUTE_REGISTRY['sales_intelligence:sales_analytics'].mappedComponents, ['SalesIntelligenceModule']);
  assert.deepEqual(ROUTE_REGISTRY['business_intelligence:data_intelligence'].mappedComponents, ['DataIntelligenceView']);
  assert.deepEqual(ROUTE_REGISTRY['reports_alerts:scheduled_reports'].mappedComponents, ['MasterReportsModule']);
  const salesCase = appSource.split("case 'sales_intelligence:sales_analytics':")[1]?.split("case '")[0] || '';
  assert.ok(salesCase.includes('<SalesIntelligenceModule'));
  assert.ok(!salesCase.includes('<DataIntelligenceView') && !salesCase.includes('<MasterReportsModule'));
  const executiveCase = appSource.split("case 'executive_dashboard:data_intelligence':")[1]?.split("case '")[0] || '';
  assert.ok(!executiveCase.includes('<DataIntelligenceView') && !executiveCase.includes('<MasterReportsModule'));

  // Marketing and reputation workspaces mount only their designated feature.
  const dedicatedRoutes = [
    ['marketing:content_studio', 'ContentStudioView'],
    ['marketing:content_calendar', 'MasterScheduledPostsView'],
    ['marketing:publishing_approvals', 'ApprovalsAndPublishingView'],
    ['seo_geo:gbp', 'GoogleBusinessView'],
    ['seo_geo:review_intelligence', 'ReviewsIntelligenceView'],
    ['seo_geo:review_responder', 'ReviewResponderView'],
  ] as const;
  for (const [routeId, component] of dedicatedRoutes) {
    assert.deepEqual(ROUTE_REGISTRY[routeId].mappedComponents, [component]);
    const routeCase = appSource.split("case '" + routeId + "':")[1]?.split("case '")[0] || '';
    assert.ok(routeCase.includes('<' + component), routeId + ' must render ' + component);
  }
  assert.deepEqual(resolveNavigationTarget('studio'), {section:'marketing', subTab:'content_studio'});
  assert.deepEqual(resolveNavigationTarget('campaigns'), {section:'marketing', subTab:'content_studio'});
  assert.deepEqual(resolveNavigationTarget('approvals'), {section:'marketing', subTab:'publishing_approvals'});
  assert.deepEqual(resolveNavigationTarget('reviews_intelligence'), {section:'seo_geo', subTab:'review_intelligence'});

  // 3. Verify ROUTE_REGISTRY has no orphan entries outside NAV_SECTIONS
  const configuredIds = new Set(configuredRoutes.map((r) => r.routeId));
  for (const regId of Object.keys(ROUTE_REGISTRY)) {
    assert.ok(configuredIds.has(regId), `Orphan ROUTE_REGISTRY entry not in NAV_SECTIONS: ${regId}`);
  }

  // Recovered from legacy PR #9: cover every bookmark, not just sampled aliases.
  // Keep the current canonical route set; do not restore historical module counts.
  for (const [alias, target] of Object.entries(LEGACY_ROUTE_REDIRECTS)) {
    assert.ok(configuredIds.has(`${target.section}:${target.subTab}`), `Alias ${alias} points to a missing route`);
    assert.ok(!ROUTE_REGISTRY[alias], `Alias ${alias} shadows a canonical route`);
    assert.deepEqual(resolveNavigationTarget(alias), target, `Legacy bookmark ${alias}`);
    if (alias.includes(':')) {
      const [section, subTab] = alias.split(':');
      assert.deepEqual(resolveNavigationTarget(section, subTab), target, `Legacy split target ${alias}`);
    }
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
    ['overview', 'priority_alerts', 'reports_alerts:priority_alerts'],
    ['ecosystem', 'registry', 'automations:active_workflows'],
    ['ecosystem', 'device_sync', 'executive_dashboard:connection_health'],
    ['ecosystem', 'pos', 'business_intelligence:data_intelligence'],
    ['ecosystem', 'website', 'website_management:storefront_manager'],
    ['ecosystem', 'sop', 'executive_dashboard:business_summary'],
    ['business_analysis', 'data_intelligence', 'executive_dashboard:data_intelligence'],
    ['business_analysis', 'financial_economics', 'business_intelligence:data_intelligence'],
    ['business_analysis', 'menu_engineering', 'executive_dashboard:data_intelligence'],
    ['business_analysis', 'new_menu_lab', 'business_intelligence:new_menu_lab'],
    ['communication', 'whatsapp_inbox', 'settings:whatsapp_setup'],
    ['whatsapp_communications', 'whatsapp_inbox', 'settings:whatsapp_setup'],
    ['marketing', 'whatsapp', 'settings:whatsapp_setup'],
    ['analysis', 'new_menu_lab', 'business_intelligence:new_menu_lab'],
    ['communication', 'receipts', 'executive_dashboard:business_summary'],
    ['communication', 'whatsapp_setup', 'settings:whatsapp_setup'],
    ['local_visibility', 'gbp', 'seo_geo:gbp'],
    ['local_visibility', 'seo', 'seo_geo:seo'],
    ['local_visibility', 'geo', 'seo_geo:geo'],
    ['local_visibility', 'google_services', 'settings:google_services'],
    ['seo_geo', 'google_services', 'settings:google_services'],
    ['marketing', 'meta_connections', 'settings:meta_connections'],
    ['whatsapp_communications', 'whatsapp_setup', 'settings:whatsapp_setup'],
    ['marketing', 'geo', 'seo_geo:geo'],
    ['marketing', 'seo', 'seo_geo:seo'],
    ['marketing', 'gmb', 'seo_geo:gbp'],
    ['marketing', 'meta', 'marketing:meta_social'],
    ['marketing', 'whatsapp_marketing', 'executive_dashboard:business_summary'],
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
    ['facilities_utilities', 'cctv_vision', 'business_intelligence:cctv_vision'],
    ['facilities_utilities', 'workforce_intelligence', 'business_intelligence:workforce_intelligence'],
    ['facilities_utilities', 'energy_management', 'business_intelligence:energy_management'],
    ['facilities_utilities', 'equipment_maintenance', 'reports_alerts:equipment_maintenance'],
    ['facilities_utilities', 'compliance_licences', 'reports_alerts:compliance_licences'],
    ['facilities_utilities', 'compliance_audit', 'reports_alerts:compliance_audit'],
    ['facilities_utilities', 'housekeeping', 'reports_alerts:housekeeping'],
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
