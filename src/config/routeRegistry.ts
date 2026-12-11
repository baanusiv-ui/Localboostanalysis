import { NAV_SECTIONS, type NavSectionId } from './navigation.ts';
import { canAccessPbosSection, hasPbosPermission, type PbosPermission } from '../lib/pbos-rbac';

export type PrimarySectionId = NavSectionId;

export interface RouteRegistryEntry {
  routeId: string;
  section: NavSectionId;
  subTab: string;
  label: string;
  mappedComponents: string[];
  requiredPermission?: PbosPermission;
}

/**
 * Single authoritative route registry for Paanagam Business OS (PBOS).
 * Maps every configured `section:subTab` across all 12 main sections to its React components.
 */
export const ROUTE_REGISTRY: Record<string, RouteRegistryEntry> = {
  'business_intelligence:eb_electricity': {
    routeId: 'business_intelligence:eb_electricity', section: 'business_intelligence', subTab: 'eb_electricity',
    label: 'EB Electricity', mappedComponents: ['FacilitiesAndUtilitiesModule'], requiredPermission: 'settings:read',
  },
  'business_intelligence:smart_plugs_iot': {
    routeId: 'business_intelligence:smart_plugs_iot', section: 'business_intelligence', subTab: 'smart_plugs_iot',
    label: 'Smart Plugs & IoT', mappedComponents: ['FacilitiesAndUtilitiesModule'], requiredPermission: 'settings:read',
  },
  'business_intelligence:cctv_nvr': {
    routeId: 'business_intelligence:cctv_nvr', section: 'business_intelligence', subTab: 'cctv_nvr',
    label: 'CCTV & NVR', mappedComponents: ['FacilitiesAndUtilitiesModule'], requiredPermission: 'settings:read',
  },
  'business_intelligence:gas_water_utilities': {
    routeId: 'business_intelligence:gas_water_utilities', section: 'business_intelligence', subTab: 'gas_water_utilities',
    label: 'Gas, Water & Utilities', mappedComponents: ['FacilitiesAndUtilitiesModule'], requiredPermission: 'settings:read',
  },
  'reports_alerts:equipment_register': {
    routeId: 'reports_alerts:equipment_register', section: 'reports_alerts', subTab: 'equipment_register',
    label: 'Equipment Register', mappedComponents: ['FacilitiesAndUtilitiesModule'], requiredPermission: 'settings:read',
  },
  'business_intelligence:cctv_vision': {
    routeId: 'business_intelligence:cctv_vision', section: 'business_intelligence', subTab: 'cctv_vision',
    label: 'CCTV & Vision', mappedComponents: ['ComplianceFacilitiesModule'], requiredPermission: 'settings:read',
  },
  'business_intelligence:workforce_intelligence': {
    routeId: 'business_intelligence:workforce_intelligence', section: 'business_intelligence', subTab: 'workforce_intelligence',
    label: 'Workforce Intelligence', mappedComponents: ['ComplianceFacilitiesModule'], requiredPermission: 'settings:read',
  },
  'business_intelligence:energy_management': {
    routeId: 'business_intelligence:energy_management', section: 'business_intelligence', subTab: 'energy_management',
    label: 'Energy Management', mappedComponents: ['ComplianceFacilitiesModule'], requiredPermission: 'settings:read',
  },
  'reports_alerts:compliance_licences': {
    routeId: 'reports_alerts:compliance_licences', section: 'reports_alerts', subTab: 'compliance_licences',
    label: 'Statutory Licences', mappedComponents: ['ComplianceFacilitiesModule', 'FacilitiesAndUtilitiesModule'], requiredPermission: 'settings:read',
  },
  'reports_alerts:compliance_audit': {
    routeId: 'reports_alerts:compliance_audit', section: 'reports_alerts', subTab: 'compliance_audit',
    label: 'Compliance Audit', mappedComponents: ['ComplianceFacilitiesModule'], requiredPermission: 'settings:read',
  },
  'reports_alerts:equipment_maintenance': {
    routeId: 'reports_alerts:equipment_maintenance', section: 'reports_alerts', subTab: 'equipment_maintenance',
    label: 'Equipment Maintenance', mappedComponents: ['ComplianceFacilitiesModule'], requiredPermission: 'settings:read',
  },
  'reports_alerts:housekeeping': {
    routeId: 'reports_alerts:housekeeping', section: 'reports_alerts', subTab: 'housekeeping',
    label: 'Housekeeping & Hygiene', mappedComponents: ['ComplianceFacilitiesModule'], requiredPermission: 'settings:read',
  },
  // 1. Executive Dashboard (4)
  'executive_dashboard:business_summary': {
    routeId: 'executive_dashboard:business_summary',
    section: 'executive_dashboard',
    subTab: 'business_summary',
    label: 'Business Summary',
    mappedComponents: ['MasterDashboardModule'],
  },
  'business_intelligence:data_intelligence': {
    routeId: 'business_intelligence:data_intelligence',
    section: 'business_intelligence',
    subTab: 'data_intelligence',
    label: 'Data Intelligence',
    mappedComponents: ['DataIntelligenceView'],
  },
  'business_intelligence:new_menu_lab': {
    routeId: 'business_intelligence:new_menu_lab',
    section: 'business_intelligence',
    subTab: 'new_menu_lab',
    label: 'New Menu Lab',
    mappedComponents: ['NewMenuLabModule'],
  },
  'sales_intelligence:sales_analytics': {
    routeId: 'sales_intelligence:sales_analytics',
    section: 'sales_intelligence',
    subTab: 'sales_analytics',
    label: 'Sales Analytics',
    mappedComponents: ['DataIntelligenceView'],
  },
  'competitor_intelligence:competitor_radar': {
    routeId: 'competitor_intelligence:competitor_radar',
    section: 'competitor_intelligence',
    subTab: 'competitor_radar',
    label: 'Competitor Radar',
    mappedComponents: ['CompetitorInsightsModule'],
  },
  'ai_advisor:advisor_brief': {
    routeId: 'ai_advisor:advisor_brief',
    section: 'ai_advisor',
    subTab: 'advisor_brief',
    label: 'AI Business Advisor',
    mappedComponents: ['MasterDashboardModule'],
  },
  'reports_alerts:priority_alerts': {
    routeId: 'reports_alerts:priority_alerts',
    section: 'reports_alerts',
    subTab: 'priority_alerts',
    label: 'Priority Alerts',
    mappedComponents: ['MasterDashboardModule'],
  },
  'reports_alerts:scheduled_reports': {
    routeId: 'reports_alerts:scheduled_reports',
    section: 'reports_alerts',
    subTab: 'scheduled_reports',
    label: 'Scheduled Reports',
    mappedComponents: ['MasterReportsModule'],
  },
  'executive_dashboard:data_intelligence': {
    routeId: 'executive_dashboard:data_intelligence',
    section: 'executive_dashboard',
    subTab: 'data_intelligence',
    label: 'Data Intelligence & Reports',
    mappedComponents: ['DataIntelligenceView'],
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

  // 4. Website Management (2)
  'website_management:storefront_manager': {
    routeId: 'website_management:storefront_manager',
    section: 'website_management',
    subTab: 'storefront_manager',
    label: 'Storefront & Live Menu',
    mappedComponents: ['WebsiteAdminOverviewModule'],
  },
  'website_management:public_preview': {
    routeId: 'website_management:public_preview',
    section: 'website_management',
    subTab: 'public_preview',
    label: 'Live Website Preview',
    mappedComponents: ['PublicValayapattyCafePage'],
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
  'settings:meta_connections': {
    routeId: 'settings:meta_connections',
    section: 'settings',
    subTab: 'meta_connections',
    label: 'Meta Connections',
    mappedComponents: ['MetaConnectionsView'],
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
  'settings:google_services': {
    routeId: 'settings:google_services',
    section: 'settings',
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

  'settings:whatsapp_setup': {
    routeId: 'settings:whatsapp_setup',
    section: 'settings',
    subTab: 'whatsapp_setup',
    label: 'PBOS WhatsApp',
    mappedComponents: ['ConnectionsHubView'],
  },
  'settings:whatsapp_inbox': {
    routeId: 'settings:whatsapp_inbox',
    section: 'settings',
    subTab: 'whatsapp_inbox',
    label: 'PBOS WhatsApp Inbox',
    mappedComponents: ['WhatsAppInboxView'],
  },
  // Settings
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

export function canAccessPbosRoute(role: string | null | undefined, target: ResolvedNavTarget): boolean {
  const entry = ROUTE_REGISTRY[`${target.section}:${target.subTab}`];
  return Boolean(entry && canAccessPbosSection(role, entry.section) &&
    (!entry.requiredPermission || hasPbosPermission(role, entry.requiredPermission)));
}

/**
 * Full backward-compatible redirect map covering all previous 9-section and 5-section
 * bookmarks, module `onNavigate` calls, and deep links into the 12-section PBOS hierarchy.
 */
export const LEGACY_ROUTE_REDIRECTS: Record<string, ResolvedNavTarget> = {
  'facilities_utilities:eb_electricity': { section: 'business_intelligence', subTab: 'eb_electricity' },
  'facilities_utilities:smart_plugs_iot': { section: 'business_intelligence', subTab: 'smart_plugs_iot' },
  'facilities_utilities:cctv_nvr': { section: 'business_intelligence', subTab: 'cctv_nvr' },
  'facilities_utilities:gas_water_utilities': { section: 'business_intelligence', subTab: 'gas_water_utilities' },
  'facilities_utilities:equipment_register': { section: 'reports_alerts', subTab: 'equipment_register' },
  'facilities_utilities:cctv_vision': { section: 'business_intelligence', subTab: 'cctv_vision' },
  'facilities_utilities:workforce_intelligence': { section: 'business_intelligence', subTab: 'workforce_intelligence' },
  'facilities_utilities:energy_management': { section: 'business_intelligence', subTab: 'energy_management' },
  'facilities_utilities:compliance_licences': { section: 'reports_alerts', subTab: 'compliance_licences' },
  'facilities_utilities:compliance_audit': { section: 'reports_alerts', subTab: 'compliance_audit' },
  'facilities_utilities:equipment_maintenance': { section: 'reports_alerts', subTab: 'equipment_maintenance' },
  'facilities_utilities:housekeeping': { section: 'reports_alerts', subTab: 'housekeeping' },
  'whatsapp_communications:whatsapp_inbox': { section: 'settings', subTab: 'whatsapp_inbox' },
  'whatsapp_communications:receipts': { section: 'business_intelligence', subTab: 'data_intelligence' },
  whatsapp_communications: { section: 'settings', subTab: 'whatsapp_inbox' },
  'finance:financial_economics': { section: 'sales_intelligence', subTab: 'sales_analytics' },
  'orders:live_queue': { section: 'sales_intelligence', subTab: 'sales_analytics' },
  'marketing:meta_connections': { section: 'settings', subTab: 'meta_connections' },
  'seo_geo:google_services': { section: 'settings', subTab: 'google_services' },
  'whatsapp_communications:whatsapp_setup': { section: 'settings', subTab: 'whatsapp_setup' },
  'connectivity:whatsapp_services': { section: 'settings', subTab: 'whatsapp_setup' },
  // Previous 9-section Overview -> Executive Dashboard
  'overview:business_summary': { section: 'executive_dashboard', subTab: 'business_summary' },
  'overview:connection_health': { section: 'executive_dashboard', subTab: 'connection_health' },
  'overview:priority_alerts': { section: 'executive_dashboard', subTab: 'priority_alerts' },
  'overview:summary': { section: 'executive_dashboard', subTab: 'business_summary' },
  'overview:alerts': { section: 'executive_dashboard', subTab: 'priority_alerts' },
  'overview:tasks': { section: 'executive_dashboard', subTab: 'priority_alerts' },
  overview: { section: 'executive_dashboard', subTab: 'business_summary' },

  // Previous 9-section Ecosystem -> Automations / Executive Dashboard
  'ecosystem:registry': { section: 'automations', subTab: 'active_workflows' },
  'ecosystem:routing_monitor': { section: 'automations', subTab: 'active_workflows' },
  'ecosystem:device_sync': { section: 'executive_dashboard', subTab: 'connection_health' },
  'ecosystem:pos': { section: 'business_intelligence', subTab: 'data_intelligence' },
  'ecosystem:website': { section: 'website_management', subTab: 'storefront_manager' },
  'ecosystem:sop': { section: 'executive_dashboard', subTab: 'business_summary' },
  'ecosystem:connections': { section: 'executive_dashboard', subTab: 'connection_health' },
  'ecosystem:connections_all': { section: 'executive_dashboard', subTab: 'connection_health' },
  ecosystem: { section: 'automations', subTab: 'active_workflows' },

  // Previous 9-section Business Analysis -> Executive Dashboard / Finance
  'business_analysis:data_intelligence': { section: 'executive_dashboard', subTab: 'data_intelligence' },
  'business_analysis:financial_economics': { section: 'business_intelligence', subTab: 'data_intelligence' },
  'business_analysis:menu_engineering': { section: 'executive_dashboard', subTab: 'data_intelligence' },
  'business_analysis:new_menu_lab': { section: 'business_intelligence', subTab: 'new_menu_lab' },
  business_analysis: { section: 'executive_dashboard', subTab: 'data_intelligence' },

  // Previous 9-section Communication -> WhatsApp and Communications
  'communication:whatsapp_inbox': { section: 'settings', subTab: 'whatsapp_inbox' },
  'communication:receipts': { section: 'executive_dashboard', subTab: 'business_summary' },
  'communication:whatsapp_setup': { section: 'settings', subTab: 'whatsapp_setup' },
  communication: { section: 'executive_dashboard', subTab: 'business_summary' },

  // Previous 9-section Local Visibility -> SEO and GEO
  'local_visibility:gbp': { section: 'seo_geo', subTab: 'gbp' },
  'local_visibility:seo': { section: 'seo_geo', subTab: 'seo' },
  'local_visibility:geo': { section: 'seo_geo', subTab: 'geo' },
  'local_visibility:google_services': { section: 'settings', subTab: 'google_services' },
  'local_visibility:google_business_profile': { section: 'seo_geo', subTab: 'gbp' },
  'local_visibility:reviews': { section: 'seo_geo', subTab: 'gbp' },
  'local_visibility:competitors': { section: 'seo_geo', subTab: 'seo' },
  local_visibility: { section: 'seo_geo', subTab: 'gbp' },

  // Previous 5-tab Marketing / Analysis / Connectivity
  'marketing:geo': { section: 'seo_geo', subTab: 'geo' },
  'marketing:seo': { section: 'seo_geo', subTab: 'seo' },
  'marketing:gmb': { section: 'seo_geo', subTab: 'gbp' },
  'marketing:meta': { section: 'marketing', subTab: 'meta_social' },
  'marketing:whatsapp_marketing': { section: 'settings', subTab: 'whatsapp_inbox' },
  'marketing:loyalty_crm': { section: 'customers_loyalty', subTab: 'crm' },
  'marketing:content_studio': { section: 'marketing', subTab: 'meta_social' },
  'marketing:campaigns': { section: 'marketing', subTab: 'meta_social' },
  'marketing:social_publishing': { section: 'marketing', subTab: 'content_calendar' },
  'marketing:calendar': { section: 'marketing', subTab: 'content_calendar' },
  'marketing:approvals': { section: 'marketing', subTab: 'content_calendar' },
  'analysis:menu_engineering': { section: 'executive_dashboard', subTab: 'data_intelligence' },
  'analysis:new_menu_lab': { section: 'business_intelligence', subTab: 'new_menu_lab' },
  'analysis:data_intelligence': { section: 'executive_dashboard', subTab: 'data_intelligence' },
  'analysis:financial_economics': { section: 'business_intelligence', subTab: 'data_intelligence' },
  analysis: { section: 'executive_dashboard', subTab: 'data_intelligence' },
  'connectivity:ecosystem': { section: 'automations', subTab: 'active_workflows' },
  'connectivity:google_services': { section: 'settings', subTab: 'google_services' },
  'connectivity:meta_services': { section: 'settings', subTab: 'meta_connections' },
  'connectivity:device_sync': { section: 'executive_dashboard', subTab: 'connection_health' },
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
  'customers:whatsapp': { section: 'settings', subTab: 'whatsapp_inbox' },
  'customers:loyalty': { section: 'customers_loyalty', subTab: 'loyalty' },
  'customers:win_back': { section: 'customers_loyalty', subTab: 'win_back' },
  customers: { section: 'customers_loyalty', subTab: 'crm' },
  'automations:self_healing': { section: 'automations', subTab: 'system_diagnostics' },
  'settings:profile': { section: 'settings', subTab: 'business_profile' },
  'settings:backups': { section: 'settings', subTab: 'backup_and_restore' },
  'settings:firebase_config': { section: 'settings', subTab: 'firebase_and_security' },
  'settings:project_connections': { section: 'settings', subTab: 'firebase_migration' },
  'settings:external_integrations': { section: 'settings', subTab: 'meta_connections' },
  'settings:connected_services': { section: 'executive_dashboard', subTab: 'connection_health' },
  'settings:health': { section: 'automations', subTab: 'system_diagnostics' },
  'settings:governance': { section: 'settings', subTab: 'users_and_permissions' },
  'settings:ai': { section: 'settings', subTab: 'ai_preferences' },
  'settings:device_sync': { section: 'executive_dashboard', subTab: 'connection_health' },

  // Retired module redirects
  billing: { section: 'business_intelligence', subTab: 'data_intelligence' },
  'finance:accounting_ledger': { section: 'business_intelligence', subTab: 'data_intelligence' },
  'finance:daily_expenses': { section: 'business_intelligence', subTab: 'data_intelligence' },
  'finance:capital_assets': { section: 'business_intelligence', subTab: 'data_intelligence' },
  'finance:bank_reconciliation': { section: 'business_intelligence', subTab: 'data_intelligence' },
  inventory_purchases: { section: 'executive_dashboard', subTab: 'business_summary' },
  recipes_sop: { section: 'executive_dashboard', subTab: 'business_summary' },
  staff_operations: { section: 'executive_dashboard', subTab: 'business_summary' },
  facilities_utilities: { section: 'reports_alerts', subTab: 'compliance_licences' },

  // Single-token legacy module identifiers
  command_center: { section: 'executive_dashboard', subTab: 'business_summary' },
  growth_intelligence: { section: 'executive_dashboard', subTab: 'data_intelligence' },
  data_intelligence: { section: 'executive_dashboard', subTab: 'data_intelligence' },
  financial_economics: { section: 'business_intelligence', subTab: 'data_intelligence' },
  content_studio: { section: 'marketing', subTab: 'meta_social' },
  social_intelligence: { section: 'marketing', subTab: 'meta_social' },
  meta_accounts: { section: 'settings', subTab: 'meta_connections' },
  google_business: { section: 'seo_geo', subTab: 'gbp' },
  reviews_intelligence: { section: 'seo_geo', subTab: 'gbp' },
  whatsapp_inbox: { section: 'settings', subTab: 'whatsapp_inbox' },
  crm: { section: 'customers_loyalty', subTab: 'crm' },
  local_seo: { section: 'seo_geo', subTab: 'seo' },
  competitors: { section: 'seo_geo', subTab: 'seo' },
  connections_hub: { section: 'executive_dashboard', subTab: 'connection_health' },
  governance: { section: 'settings', subTab: 'users_and_permissions' },
  digital_growth: { section: 'seo_geo', subTab: 'digital_growth' },
  'marketing:whatsapp': { section: 'settings', subTab: 'whatsapp_inbox' },
  restaurant_profile: { section: 'settings', subTab: 'business_profile' },
  connections: { section: 'executive_dashboard', subTab: 'connection_health' },
  channel_connections: { section: 'executive_dashboard', subTab: 'connection_health' },
  marketing_studio: { section: 'marketing', subTab: 'meta_social' },
  studio: { section: 'marketing', subTab: 'meta_social' },
  approvals: { section: 'marketing', subTab: 'content_calendar' },
  campaigns: { section: 'marketing', subTab: 'meta_social' },
  google: { section: 'settings', subTab: 'google_services' },
  meta_connections: { section: 'settings', subTab: 'meta_connections' },
  pos: { section: 'business_intelligence', subTab: 'data_intelligence' },
  launch: { section: 'executive_dashboard', subTab: 'business_summary' },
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

  if (Object.prototype.hasOwnProperty.call(LEGACY_ROUTE_REDIRECTS, combinedKey)) {
    return LEGACY_ROUTE_REDIRECTS[combinedKey];
  }
  if (Object.prototype.hasOwnProperty.call(LEGACY_ROUTE_REDIRECTS, candidateSection)) {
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
