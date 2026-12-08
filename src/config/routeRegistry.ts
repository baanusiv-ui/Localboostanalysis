import { NAV_SECTIONS, type NavSectionId } from './navigation.ts';

export type PrimarySectionId = NavSectionId;

export interface RouteRegistryEntry {
  routeId: string;
  section: NavSectionId;
  subTab: string;
  label: string;
  mappedComponents: string[];
}

/**
 * Single authoritative route registry for Paanagam Business OS (PBOS).
 * Maps every configured `section:subTab` across all 14 main sections to its React components.
 */
export const ROUTE_REGISTRY: Record<string, RouteRegistryEntry> = {
  // 1. Executive Dashboard (4)
  'executive_dashboard:business_summary': {
    routeId: 'executive_dashboard:business_summary',
    section: 'executive_dashboard',
    subTab: 'business_summary',
    label: 'Business Summary',
    mappedComponents: ['MasterDashboardModule'],
  },
  'executive_dashboard:data_intelligence': {
    routeId: 'executive_dashboard:data_intelligence',
    section: 'executive_dashboard',
    subTab: 'data_intelligence',
    label: 'Data Intelligence & Reports',
    mappedComponents: ['DataIntelligenceView', 'MasterReportsModule'],
  },
  'executive_dashboard:priority_alerts': {
    routeId: 'executive_dashboard:priority_alerts',
    section: 'executive_dashboard',
    subTab: 'priority_alerts',
    label: 'Priority Alerts',
    mappedComponents: ['MasterDashboardModule'],
  },
  'executive_dashboard:connection_health': {
    routeId: 'executive_dashboard:connection_health',
    section: 'executive_dashboard',
    subTab: 'connection_health',
    label: 'Connection Health',
    mappedComponents: ['EcosystemConnectionsModule'],
  },

  // 2. Billing (2)
  'billing:pos_counter': {
    routeId: 'billing:pos_counter',
    section: 'billing',
    subTab: 'pos_counter',
    label: 'POS Billing & Bill QR',
    mappedComponents: ['CanonicalPosBillingModule', 'OriginalPosBilling'],
  },
  'billing:device_sync': {
    routeId: 'billing:device_sync',
    section: 'billing',
    subTab: 'device_sync',
    label: 'Devices & Offline Sync',
    mappedComponents: ['DeviceAndSyncAdminPanel'],
  },

  // 3. Orders (1)
  'orders:live_queue': {
    routeId: 'orders:live_queue',
    section: 'orders',
    subTab: 'live_queue',
    label: 'Live Orders & KDS',
    mappedComponents: ['PbosOperationsHubModule'],
  },

  // 4. Inventory and Purchases (1)
  'inventory_purchases:fifo_stock': {
    routeId: 'inventory_purchases:fifo_stock',
    section: 'inventory_purchases',
    subTab: 'fifo_stock',
    label: 'FIFO Inventory & Expiry',
    mappedComponents: ['PbosOperationsHubModule'],
  },

  // 5. Finance (5)
  'finance:accounting_ledger': { routeId: 'finance:accounting_ledger', section: 'finance', subTab: 'accounting_ledger', label: 'Accounting & General Ledger', mappedComponents: ['CanonicalAccountingModule'] },
  'finance:daily_expenses': { routeId: 'finance:daily_expenses', section: 'finance', subTab: 'daily_expenses', label: 'Daily Operating Expenses', mappedComponents: ['CanonicalAccountingModule'] },
  'finance:capital_assets': { routeId: 'finance:capital_assets', section: 'finance', subTab: 'capital_assets', label: 'Capital & Fixed Assets', mappedComponents: ['CanonicalCapitalModule'] },
  'finance:bank_reconciliation': { routeId: 'finance:bank_reconciliation', section: 'finance', subTab: 'bank_reconciliation', label: 'Bank Reconciliation', mappedComponents: ['CanonicalBankReconciliationModule'] },
  'finance:gst_reconciliation': {
    routeId: 'finance:gst_reconciliation',
    section: 'finance',
    subTab: 'gst_reconciliation',
    label: 'GST & Cash Reconciliation',
    mappedComponents: ['PbosOperationsHubModule'],
  },
  'finance:financial_economics': {
    routeId: 'finance:financial_economics',
    section: 'finance',
    subTab: 'financial_economics',
    label: 'Unit Economics & P&L',
    mappedComponents: ['FinancialPerformanceUnitEconomics'],
  },

  // 6. Recipes and SOP (3)
  'recipes_sop:bom_sop_library': {
    routeId: 'recipes_sop:bom_sop_library',
    section: 'recipes_sop',
    subTab: 'bom_sop_library',
    label: 'Recipes, BOM & SOP Training',
    mappedComponents: ['PbosOperationsHubModule'],
  },
  'recipes_sop:menu_engineering': {
    routeId: 'recipes_sop:menu_engineering',
    section: 'recipes_sop',
    subTab: 'menu_engineering',
    label: 'Menu Engineering',
    mappedComponents: ['GrowthIntelligenceNativeView'],
  },
  'recipes_sop:new_menu_lab': {
    routeId: 'recipes_sop:new_menu_lab',
    section: 'recipes_sop',
    subTab: 'new_menu_lab',
    label: 'New Menu Lab',
    mappedComponents: ['NewMenuLabModule'],
  },

  // 7. Staff and Operations (2)
  'staff_operations:shift_closing': {
    routeId: 'staff_operations:shift_closing',
    section: 'staff_operations',
    subTab: 'shift_closing',
    label: 'Shift Closing & Handover',
    mappedComponents: ['CanonicalShiftModule'],
  },
  'staff_operations:launch_ops': {
    routeId: 'staff_operations:launch_ops',
    section: 'staff_operations',
    subTab: 'launch_ops',
    label: 'Operations & Task Planner',
    mappedComponents: ['LaunchPlannerView'],
  },

  // 8. Website Management (2)
  'website_management:storefront_manager': {
    routeId: 'website_management:storefront_manager',
    section: 'website_management',
    subTab: 'storefront_manager',
    label: 'Storefront & Live Menu',
    mappedComponents: ['PbosOperationsHubModule'],
  },
  'website_management:public_preview': {
    routeId: 'website_management:public_preview',
    section: 'website_management',
    subTab: 'public_preview',
    label: 'Live Website Preview',
    mappedComponents: ['PublicValayapattyCafePage'],
  },

  // Facilities & Utilities (6)
  'facilities_utilities:equipment_register': {
    routeId: 'facilities_utilities:equipment_register',
    section: 'facilities_utilities',
    subTab: 'equipment_register',
    label: 'Equipment Register',
    mappedComponents: ['FacilitiesAndUtilitiesModule'],
  },
  'facilities_utilities:eb_electricity': {
    routeId: 'facilities_utilities:eb_electricity',
    section: 'facilities_utilities',
    subTab: 'eb_electricity',
    label: 'EB Electricity',
    mappedComponents: ['FacilitiesAndUtilitiesModule'],
  },
  'facilities_utilities:smart_plugs_iot': {
    routeId: 'facilities_utilities:smart_plugs_iot',
    section: 'facilities_utilities',
    subTab: 'smart_plugs_iot',
    label: 'Smart Plugs & IoT',
    mappedComponents: ['FacilitiesAndUtilitiesModule'],
  },
  'facilities_utilities:cctv_nvr': {
    routeId: 'facilities_utilities:cctv_nvr',
    section: 'facilities_utilities',
    subTab: 'cctv_nvr',
    label: 'CCTV & NVR',
    mappedComponents: ['FacilitiesAndUtilitiesModule'],
  },
  'facilities_utilities:gas_water_utilities': {
    routeId: 'facilities_utilities:gas_water_utilities',
    section: 'facilities_utilities',
    subTab: 'gas_water_utilities',
    label: 'Gas, Water & Utilities',
    mappedComponents: ['FacilitiesAndUtilitiesModule'],
  },
  'facilities_utilities:compliance_licences': {
    routeId: 'facilities_utilities:compliance_licences',
    section: 'facilities_utilities',
    subTab: 'compliance_licences',
    label: 'Compliance & Licences',
    mappedComponents: ['FacilitiesAndUtilitiesModule'],
  },

  // 9. Customers and Loyalty (3)
  'customers_loyalty:crm': {
    routeId: 'customers_loyalty:crm',
    section: 'customers_loyalty',
    subTab: 'crm',
    label: 'Customer CRM',
    mappedComponents: ['RestaurantCrmView'],
  },
  'customers_loyalty:loyalty': {
    routeId: 'customers_loyalty:loyalty',
    section: 'customers_loyalty',
    subTab: 'loyalty',
    label: 'Personalized Loyalty',
    mappedComponents: ['EcosystemConnectionsModule'],
  },
  'customers_loyalty:win_back': {
    routeId: 'customers_loyalty:win_back',
    section: 'customers_loyalty',
    subTab: 'win_back',
    label: 'Win-Back Campaigns',
    mappedComponents: ['EcosystemConnectionsModule'],
  },

  // 10. Marketing (3)
  'marketing:marketing_os': {
    routeId: 'marketing:marketing_os',
    section: 'marketing',
    subTab: 'marketing_os',
    label: 'AI Marketing OS',
    mappedComponents: ['MarketingOsModule'],
  },
  'marketing:meta_social': {
    routeId: 'marketing:meta_social',
    section: 'marketing',
    subTab: 'meta_social',
    label: 'Facebook & Instagram',
    mappedComponents: ['SocialIntelligenceView', 'ContentStudioView'],
  },
  'marketing:content_calendar': {
    routeId: 'marketing:content_calendar',
    section: 'marketing',
    subTab: 'content_calendar',
    label: 'Marketing Calendar',
    mappedComponents: ['MasterScheduledPostsView', 'ApprovalsAndPublishingView'],
  },
  'marketing:meta_connections': {
    routeId: 'marketing:meta_connections',
    section: 'marketing',
    subTab: 'meta_connections',
    label: 'Meta Connections',
    mappedComponents: ['MetaConnectionsView'],
  },

  // 11. WhatsApp and Communications (3)
  'whatsapp_communications:whatsapp_inbox': {
    routeId: 'whatsapp_communications:whatsapp_inbox',
    section: 'whatsapp_communications',
    subTab: 'whatsapp_inbox',
    label: 'WhatsApp Inbox & Ordering',
    mappedComponents: ['WhatsAppInboxView'],
  },
  'whatsapp_communications:receipts': {
    routeId: 'whatsapp_communications:receipts',
    section: 'whatsapp_communications',
    subTab: 'receipts',
    label: 'Automatic Receipts',
    mappedComponents: ['EcosystemConnectionsModule'],
  },
  'whatsapp_communications:whatsapp_setup': {
    routeId: 'whatsapp_communications:whatsapp_setup',
    section: 'whatsapp_communications',
    subTab: 'whatsapp_setup',
    label: 'WhatsApp Cloud API',
    mappedComponents: ['ConnectionsHubView'],
  },

  // 12. SEO and GEO (4)
  'seo_geo:growth_overview': { routeId: 'seo_geo:growth_overview', section: 'seo_geo', subTab: 'growth_overview', label: 'Growth Overview', mappedComponents: ['GrowthOverview'] },
  'seo_geo:digital_growth': {
    routeId: 'seo_geo:digital_growth',
    section: 'seo_geo',
    subTab: 'digital_growth',
    label: 'Digital Growth Hub',
    mappedComponents: ['DigitalGrowthDashboard'],
  },
  'seo_geo:gbp': {
    routeId: 'seo_geo:gbp',
    section: 'seo_geo',
    subTab: 'gbp',
    label: 'Google Business Profile & Reviews',
    mappedComponents: ['GoogleBusinessView', 'ReviewResponderView', 'ReviewsIntelligenceView'],
  },
  'seo_geo:seo': {
    routeId: 'seo_geo:seo',
    section: 'seo_geo',
    subTab: 'seo',
    label: 'Local SEO & Competitors',
    mappedComponents: ['LocalSeoKeywordsView', 'SearchAndAiVisibilityView', 'CompetitorWatchView'],
  },
  'seo_geo:geo': {
    routeId: 'seo_geo:geo',
    section: 'seo_geo',
    subTab: 'geo',
    label: 'GEO & AI Visibility',
    mappedComponents: ['SearchAndAiVisibilityView'],
  },
  'seo_geo:google_services': {
    routeId: 'seo_geo:google_services',
    section: 'seo_geo',
    subTab: 'google_services',
    label: 'Google Connections',
    mappedComponents: ['SmartGmbConnectionPanel', 'MasterConnectedServicesModule'],
  },

  // 13. Automations (4)
  'automations:internal_workflows': {
    routeId: 'automations:internal_workflows',
    section: 'automations',
    subTab: 'internal_workflows',
    label: 'PBOS Internal Workflows',
    mappedComponents: ['PbosOperationsHubModule'],
  },
  'automations:active_workflows': {
    routeId: 'automations:active_workflows',
    section: 'automations',
    subTab: 'active_workflows',
    label: 'Ecosystem & Bridge Flows',
    mappedComponents: ['EcosystemConnectionsModule'],
  },
  'automations:system_diagnostics': {
    routeId: 'automations:system_diagnostics',
    section: 'automations',
    subTab: 'system_diagnostics',
    label: 'Self-Healing & Diagnostics',
    mappedComponents: ['MasterSystemHealthModule'],
  },
  'automations:make_automation': {
    routeId: 'automations:make_automation',
    section: 'automations',
    subTab: 'make_automation',
    label: 'Make.com Social Automation',
    mappedComponents: ['MakeAutomationModule'],
  },
  'automations:failures': {
    routeId: 'automations:failures',
    section: 'automations',
    subTab: 'failures',
    label: 'Failed Events & Recovery',
    mappedComponents: ['EcosystemConnectionsModule'],
  },

  // 14. Settings (7)
  'settings:business_profile': {
    routeId: 'settings:business_profile',
    section: 'settings',
    subTab: 'business_profile',
    label: 'Business & Outlet Profile',
    mappedComponents: ['RestaurantProfileView'],
  },
  'settings:firebase_migration': {
    routeId: 'settings:firebase_migration',
    section: 'settings',
    subTab: 'firebase_migration',
    label: 'Firebase Consolidation & Migration',
    mappedComponents: ['PbosOperationsHubModule'],
  },
  'settings:users_and_permissions': {
    routeId: 'settings:users_and_permissions',
    section: 'settings',
    subTab: 'users_and_permissions',
    label: 'Users & 7-Role Permissions',
    mappedComponents: ['GovernanceAndAuditView'],
  },
  'settings:ai_preferences': {
    routeId: 'settings:ai_preferences',
    section: 'settings',
    subTab: 'ai_preferences',
    label: 'Gemini AI & Theme',
    mappedComponents: ['MasterAiPreferencesView'],
  },
  'settings:firebase_and_security': {
    routeId: 'settings:firebase_and_security',
    section: 'settings',
    subTab: 'firebase_and_security',
    label: 'Firebase & Security',
    mappedComponents: ['MasterFirebaseConfigModule'],
  },
  'settings:backup_and_restore': {
    routeId: 'settings:backup_and_restore',
    section: 'settings',
    subTab: 'backup_and_restore',
    label: 'Encrypted Backups',
    mappedComponents: ['MasterBackupRestoreModule'],
  },
  'settings:audit_logs': {
    routeId: 'settings:audit_logs',
    section: 'settings',
    subTab: 'audit_logs',
    label: 'Audit Logs',
    mappedComponents: ['GovernanceAndAuditView'],
  },
};

export interface ResolvedNavTarget {
  section: NavSectionId;
  subTab: string;
}

const VALID_ROUTE_IDS = new Set(Object.keys(ROUTE_REGISTRY));

/**
 * Full backward-compatible redirect map covering all previous 9-section and 5-section
 * bookmarks, module `onNavigate` calls, and deep links into the 14-section PBOS hierarchy.
 */
const LEGACY_ROUTE_REDIRECTS: Record<string, ResolvedNavTarget> = {
  // Previous 9-section Overview -> Executive Dashboard
  'overview:business_summary': { section: 'executive_dashboard', subTab: 'business_summary' },
  'overview:connection_health': { section: 'executive_dashboard', subTab: 'connection_health' },
  'overview:priority_alerts': { section: 'executive_dashboard', subTab: 'priority_alerts' },
  'overview:summary': { section: 'executive_dashboard', subTab: 'business_summary' },
  'overview:alerts': { section: 'executive_dashboard', subTab: 'priority_alerts' },
  'overview:tasks': { section: 'executive_dashboard', subTab: 'priority_alerts' },
  overview: { section: 'executive_dashboard', subTab: 'business_summary' },

  // Previous 9-section Ecosystem -> Automations / Billing / Executive Dashboard
  'ecosystem:registry': { section: 'automations', subTab: 'active_workflows' },
  'ecosystem:routing_monitor': { section: 'automations', subTab: 'active_workflows' },
  'ecosystem:device_sync': { section: 'billing', subTab: 'device_sync' },
  'ecosystem:pos': { section: 'billing', subTab: 'pos_counter' },
  'ecosystem:website': { section: 'website_management', subTab: 'storefront_manager' },
  'ecosystem:sop': { section: 'recipes_sop', subTab: 'bom_sop_library' },
  'ecosystem:connections': { section: 'executive_dashboard', subTab: 'connection_health' },
  'ecosystem:connections_all': { section: 'executive_dashboard', subTab: 'connection_health' },
  ecosystem: { section: 'automations', subTab: 'active_workflows' },

  // Previous 9-section Business Analysis -> Executive Dashboard / Finance / Recipes & SOP
  'business_analysis:data_intelligence': { section: 'executive_dashboard', subTab: 'data_intelligence' },
  'business_analysis:financial_economics': { section: 'finance', subTab: 'financial_economics' },
  'business_analysis:menu_engineering': { section: 'recipes_sop', subTab: 'menu_engineering' },
  'business_analysis:new_menu_lab': { section: 'recipes_sop', subTab: 'new_menu_lab' },
  business_analysis: { section: 'executive_dashboard', subTab: 'data_intelligence' },

  // Previous 9-section Communication -> WhatsApp and Communications
  'communication:whatsapp_inbox': { section: 'whatsapp_communications', subTab: 'whatsapp_inbox' },
  'communication:receipts': { section: 'whatsapp_communications', subTab: 'receipts' },
  'communication:whatsapp_setup': { section: 'whatsapp_communications', subTab: 'whatsapp_setup' },
  communication: { section: 'whatsapp_communications', subTab: 'whatsapp_inbox' },

  // Previous 9-section Local Visibility -> SEO and GEO
  'local_visibility:gbp': { section: 'seo_geo', subTab: 'gbp' },
  'local_visibility:seo': { section: 'seo_geo', subTab: 'seo' },
  'local_visibility:geo': { section: 'seo_geo', subTab: 'geo' },
  'local_visibility:google_services': { section: 'seo_geo', subTab: 'google_services' },
  'local_visibility:google_business_profile': { section: 'seo_geo', subTab: 'gbp' },
  'local_visibility:reviews': { section: 'seo_geo', subTab: 'gbp' },
  'local_visibility:competitors': { section: 'seo_geo', subTab: 'seo' },
  local_visibility: { section: 'seo_geo', subTab: 'gbp' },

  // Previous 5-tab Marketing / Analysis / Connectivity
  'marketing:geo': { section: 'seo_geo', subTab: 'geo' },
  'marketing:seo': { section: 'seo_geo', subTab: 'seo' },
  'marketing:gmb': { section: 'seo_geo', subTab: 'gbp' },
  'marketing:meta': { section: 'marketing', subTab: 'meta_social' },
  'marketing:whatsapp_marketing': { section: 'whatsapp_communications', subTab: 'whatsapp_inbox' },
  'marketing:loyalty_crm': { section: 'customers_loyalty', subTab: 'crm' },
  'marketing:content_studio': { section: 'marketing', subTab: 'meta_social' },
  'marketing:campaigns': { section: 'marketing', subTab: 'meta_social' },
  'marketing:social_publishing': { section: 'marketing', subTab: 'content_calendar' },
  'marketing:calendar': { section: 'marketing', subTab: 'content_calendar' },
  'marketing:approvals': { section: 'marketing', subTab: 'content_calendar' },
  'analysis:menu_engineering': { section: 'recipes_sop', subTab: 'menu_engineering' },
  'analysis:new_menu_lab': { section: 'recipes_sop', subTab: 'new_menu_lab' },
  'analysis:data_intelligence': { section: 'executive_dashboard', subTab: 'data_intelligence' },
  'analysis:financial_economics': { section: 'finance', subTab: 'financial_economics' },
  analysis: { section: 'executive_dashboard', subTab: 'data_intelligence' },
  'connectivity:ecosystem': { section: 'automations', subTab: 'active_workflows' },
  'connectivity:google_services': { section: 'seo_geo', subTab: 'google_services' },
  'connectivity:meta_services': { section: 'marketing', subTab: 'meta_connections' },
  'connectivity:whatsapp_services': { section: 'whatsapp_communications', subTab: 'whatsapp_setup' },
  'connectivity:device_sync': { section: 'billing', subTab: 'device_sync' },
  'connectivity:system_diagnostics': { section: 'automations', subTab: 'system_diagnostics' },
  connectivity: { section: 'automations', subTab: 'active_workflows' },

  // Legacy aliases
  'local_growth:gbp': { section: 'seo_geo', subTab: 'gbp' },
  'local_growth:seo': { section: 'seo_geo', subTab: 'seo' },
  'local_growth:geo': { section: 'seo_geo', subTab: 'geo' },
  'local_growth:competitors': { section: 'seo_geo', subTab: 'seo' },
  'local_growth:recommendations': { section: 'executive_dashboard', subTab: 'data_intelligence' },
  local_growth: { section: 'seo_geo', subTab: 'gbp' },
  search_ai: { section: 'seo_geo', subTab: 'geo' },
  'customers:crm': { section: 'customers_loyalty', subTab: 'crm' },
  'customers:reviews': { section: 'seo_geo', subTab: 'gbp' },
  'customers:whatsapp': { section: 'whatsapp_communications', subTab: 'whatsapp_inbox' },
  'customers:loyalty': { section: 'customers_loyalty', subTab: 'loyalty' },
  'customers:win_back': { section: 'customers_loyalty', subTab: 'win_back' },
  customers: { section: 'customers_loyalty', subTab: 'crm' },
  'automations:self_healing': { section: 'automations', subTab: 'system_diagnostics' },
  'settings:profile': { section: 'settings', subTab: 'business_profile' },
  'settings:backups': { section: 'settings', subTab: 'backup_and_restore' },
  'settings:firebase_config': { section: 'settings', subTab: 'firebase_and_security' },
  'settings:project_connections': { section: 'settings', subTab: 'firebase_migration' },
  'settings:external_integrations': { section: 'marketing', subTab: 'meta_connections' },
  'settings:connected_services': { section: 'executive_dashboard', subTab: 'connection_health' },
  'settings:health': { section: 'automations', subTab: 'system_diagnostics' },
  'settings:governance': { section: 'settings', subTab: 'users_and_permissions' },
  'settings:ai': { section: 'settings', subTab: 'ai_preferences' },
  'settings:device_sync': { section: 'billing', subTab: 'device_sync' },

  // Single-token legacy module identifiers
  command_center: { section: 'executive_dashboard', subTab: 'business_summary' },
  growth_intelligence: { section: 'recipes_sop', subTab: 'menu_engineering' },
  data_intelligence: { section: 'executive_dashboard', subTab: 'data_intelligence' },
  financial_economics: { section: 'finance', subTab: 'financial_economics' },
  content_studio: { section: 'marketing', subTab: 'meta_social' },
  social_intelligence: { section: 'marketing', subTab: 'meta_social' },
  meta_accounts: { section: 'marketing', subTab: 'meta_connections' },
  google_business: { section: 'seo_geo', subTab: 'gbp' },
  reviews_intelligence: { section: 'seo_geo', subTab: 'gbp' },
  whatsapp_inbox: { section: 'whatsapp_communications', subTab: 'whatsapp_inbox' },
  crm: { section: 'customers_loyalty', subTab: 'crm' },
  local_seo: { section: 'seo_geo', subTab: 'seo' },
  competitors: { section: 'seo_geo', subTab: 'seo' },
  connections_hub: { section: 'executive_dashboard', subTab: 'connection_health' },
  governance: { section: 'settings', subTab: 'users_and_permissions' },
  digital_growth: { section: 'seo_geo', subTab: 'digital_growth' },
  'marketing:whatsapp': { section: 'whatsapp_communications', subTab: 'whatsapp_inbox' },
  restaurant_profile: { section: 'settings', subTab: 'business_profile' },
  connections: { section: 'executive_dashboard', subTab: 'connection_health' },
  channel_connections: { section: 'executive_dashboard', subTab: 'connection_health' },
  marketing_studio: { section: 'marketing', subTab: 'meta_social' },
  studio: { section: 'marketing', subTab: 'meta_social' },
  approvals: { section: 'marketing', subTab: 'content_calendar' },
  campaigns: { section: 'marketing', subTab: 'meta_social' },
  google: { section: 'seo_geo', subTab: 'google_services' },
  meta_connections: { section: 'marketing', subTab: 'meta_connections' },
  pos: { section: 'billing', subTab: 'pos_counter' },
  launch: { section: 'staff_operations', subTab: 'launch_ops' },
  intelligence: { section: 'executive_dashboard', subTab: 'data_intelligence' },
  consultant: { section: 'executive_dashboard', subTab: 'data_intelligence' },
};

export function resolveNavigationTarget(
  sectionOrCombined: string,
  explicitSubTab?: string
): ResolvedNavTarget {
  const rawFirst = String(sectionOrCombined || '').trim();
  const rawSecond = explicitSubTab ? String(explicitSubTab).trim() : undefined;

  if (!rawFirst) {
    return { section: 'executive_dashboard', subTab: 'business_summary' };
  }

  let candidateSection = rawFirst;
  let candidateSubTab = rawSecond;

  if (rawFirst.includes(':') && !rawSecond) {
    const [sec, sub] = rawFirst.split(':');
    candidateSection = sec.trim();
    candidateSubTab = sub?.trim() || undefined;
  }

  const combinedKey = candidateSubTab ? `${candidateSection}:${candidateSubTab}` : candidateSection;

  if (VALID_ROUTE_IDS.has(combinedKey)) {
    const entry = ROUTE_REGISTRY[combinedKey];
    return { section: entry.section, subTab: entry.subTab };
  }

  if (LEGACY_ROUTE_REDIRECTS[combinedKey]) {
    return LEGACY_ROUTE_REDIRECTS[combinedKey];
  }
  if (LEGACY_ROUTE_REDIRECTS[candidateSection]) {
    return LEGACY_ROUTE_REDIRECTS[candidateSection];
  }

  const matchedSection = NAV_SECTIONS.find((s) => s.id === candidateSection);
  if (matchedSection) {
    if (candidateSubTab && matchedSection.subTabs.some((t) => t.id === candidateSubTab)) {
      return { section: matchedSection.id, subTab: candidateSubTab };
    }
    return { section: matchedSection.id, subTab: matchedSection.defaultSubTab };
  }

  return { section: 'executive_dashboard', subTab: 'business_summary' };
}

export function getAllConfiguredRoutes(): Array<{
  routeId: string;
  section: NavSectionId;
  subTab: string;
  label: string;
}> {
  const routes: Array<{ routeId: string; section: NavSectionId; subTab: string; label: string }> = [];
  for (const sec of NAV_SECTIONS) {
    for (const sub of sec.subTabs) {
      routes.push({
        routeId: `${sec.id}:${sub.id}`,
        section: sec.id,
        subTab: sub.id,
        label: `${sec.label} / ${sub.label}`,
      });
    }
  }
  return routes;
}
