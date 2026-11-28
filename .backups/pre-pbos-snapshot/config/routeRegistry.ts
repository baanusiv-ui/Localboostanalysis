import { NAV_SECTIONS, type NavSectionId } from './navigation';

export type PrimarySectionId = NavSectionId;

export interface RouteRegistryEntry {
  routeId: string;
  section: NavSectionId;
  subTab: string;
  label: string;
  mappedComponents: string[];
}

/**
 * Single authoritative route registry for Paanagam Intelligence (Phase 12).
 * Maps every configured `section:subTab` across all 9 main sections (32 sub-tabs) to its components.
 */
export const ROUTE_REGISTRY: Record<string, RouteRegistryEntry> = {
  // 1. Overview (3)
  'overview:business_summary': {
    routeId: 'overview:business_summary',
    section: 'overview',
    subTab: 'business_summary',
    label: 'Business Summary',
    mappedComponents: ['MasterDashboardModule'],
  },
  'overview:connection_health': {
    routeId: 'overview:connection_health',
    section: 'overview',
    subTab: 'connection_health',
    label: 'Connection Health',
    mappedComponents: ['EcosystemConnectionsModule'],
  },
  'overview:priority_alerts': {
    routeId: 'overview:priority_alerts',
    section: 'overview',
    subTab: 'priority_alerts',
    label: 'Priority Alerts',
    mappedComponents: ['MasterDashboardModule'],
  },

  // 2. Ecosystem (3)
  'ecosystem:registry': {
    routeId: 'ecosystem:registry',
    section: 'ecosystem',
    subTab: 'registry',
    label: '4-App Registry',
    mappedComponents: ['EcosystemConnectionsModule'],
  },
  'ecosystem:routing_monitor': {
    routeId: 'ecosystem:routing_monitor',
    section: 'ecosystem',
    subTab: 'routing_monitor',
    label: 'Stateless Routing',
    mappedComponents: ['EcosystemConnectionsModule'],
  },
  'ecosystem:device_sync': {
    routeId: 'ecosystem:device_sync',
    section: 'ecosystem',
    subTab: 'device_sync',
    label: 'Device & Sync',
    mappedComponents: ['DeviceAndSyncAdminPanel'],
  },

  // 3. Business Analysis (4)
  'business_analysis:data_intelligence': {
    routeId: 'business_analysis:data_intelligence',
    section: 'business_analysis',
    subTab: 'data_intelligence',
    label: 'Data Intelligence',
    mappedComponents: ['DataIntelligenceView', 'MasterReportsModule'],
  },
  'business_analysis:financial_economics': {
    routeId: 'business_analysis:financial_economics',
    section: 'business_analysis',
    subTab: 'financial_economics',
    label: 'Financial & Unit Economics',
    mappedComponents: ['FinancialPerformanceUnitEconomics'],
  },
  'business_analysis:menu_engineering': {
    routeId: 'business_analysis:menu_engineering',
    section: 'business_analysis',
    subTab: 'menu_engineering',
    label: 'Menu Engineering',
    mappedComponents: ['GrowthIntelligenceNativeView'],
  },
  'business_analysis:new_menu_lab': {
    routeId: 'business_analysis:new_menu_lab',
    section: 'business_analysis',
    subTab: 'new_menu_lab',
    label: 'New Menu Lab',
    mappedComponents: ['NewMenuLabModule'],
  },

  // 4. Marketing (3)
  'marketing:meta_social': {
    routeId: 'marketing:meta_social',
    section: 'marketing',
    subTab: 'meta_social',
    label: 'Facebook & Instagram',
    mappedComponents: ['SocialIntelligenceView', 'ContentStudioView'],
  },
  'marketing:meta_connections': {
    routeId: 'marketing:meta_connections',
    section: 'marketing',
    subTab: 'meta_connections',
    label: 'Meta Connections',
    mappedComponents: ['MetaConnectionsView'],
  },
  'marketing:content_calendar': {
    routeId: 'marketing:content_calendar',
    section: 'marketing',
    subTab: 'content_calendar',
    label: 'Content Calendar',
    mappedComponents: ['MasterScheduledPostsView', 'ApprovalsAndPublishingView'],
  },

  // 5. Communication (3)
  'communication:whatsapp_inbox': {
    routeId: 'communication:whatsapp_inbox',
    section: 'communication',
    subTab: 'whatsapp_inbox',
    label: 'WhatsApp Inbox',
    mappedComponents: ['WhatsAppInboxView'],
  },
  'communication:receipts': {
    routeId: 'communication:receipts',
    section: 'communication',
    subTab: 'receipts',
    label: 'Receipts & Delivery',
    mappedComponents: ['EcosystemConnectionsModule'],
  },
  'communication:whatsapp_setup': {
    routeId: 'communication:whatsapp_setup',
    section: 'communication',
    subTab: 'whatsapp_setup',
    label: 'WhatsApp Cloud API',
    mappedComponents: ['ConnectionsHubView'],
  },

  // 6. Customers and Loyalty (3)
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

  // 7. Local Visibility (4)
  'local_visibility:gbp': {
    routeId: 'local_visibility:gbp',
    section: 'local_visibility',
    subTab: 'gbp',
    label: 'Google Business Profile',
    mappedComponents: ['GoogleBusinessView', 'ReviewResponderView', 'ReviewsIntelligenceView'],
  },
  'local_visibility:seo': {
    routeId: 'local_visibility:seo',
    section: 'local_visibility',
    subTab: 'seo',
    label: 'Local SEO & Competitors',
    mappedComponents: ['LocalSeoKeywordsView', 'SearchAndAiVisibilityView', 'CompetitorWatchView'],
  },
  'local_visibility:geo': {
    routeId: 'local_visibility:geo',
    section: 'local_visibility',
    subTab: 'geo',
    label: 'GEO & AI Visibility',
    mappedComponents: ['SearchAndAiVisibilityView'],
  },
  'local_visibility:google_services': {
    routeId: 'local_visibility:google_services',
    section: 'local_visibility',
    subTab: 'google_services',
    label: 'Google Connections',
    mappedComponents: ['SmartGmbConnectionPanel', 'MasterConnectedServicesModule'],
  },

  // 8. Automations (3)
  'automations:active_workflows': {
    routeId: 'automations:active_workflows',
    section: 'automations',
    subTab: 'active_workflows',
    label: 'Active Data Flows',
    mappedComponents: ['EcosystemConnectionsModule'],
  },
  'automations:system_diagnostics': {
    routeId: 'automations:system_diagnostics',
    section: 'automations',
    subTab: 'system_diagnostics',
    label: 'Self-Healing & Diagnostics',
    mappedComponents: ['MasterSystemHealthModule'],
  },
  'automations:failures': {
    routeId: 'automations:failures',
    section: 'automations',
    subTab: 'failures',
    label: 'Failed Events & Recovery',
    mappedComponents: ['EcosystemConnectionsModule'],
  },

  // 9. Settings (6)
  'settings:business_profile': {
    routeId: 'settings:business_profile',
    section: 'settings',
    subTab: 'business_profile',
    label: 'Business Profile',
    mappedComponents: ['RestaurantProfileView'],
  },
  'settings:ai_preferences': {
    routeId: 'settings:ai_preferences',
    section: 'settings',
    subTab: 'ai_preferences',
    label: 'AI & Theme Preferences',
    mappedComponents: ['MasterAiPreferencesView'],
  },
  'settings:users_and_permissions': {
    routeId: 'settings:users_and_permissions',
    section: 'settings',
    subTab: 'users_and_permissions',
    label: 'Users & Permissions',
    mappedComponents: ['GovernanceAndAuditView'],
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
 * Legacy and V3 5-tab redirect map so old bookmarks, deep links, and internal `onNavigate`
 * calls always land on the exact corresponding route inside the 9-section hierarchy.
 */
const LEGACY_ROUTE_REDIRECTS: Record<string, ResolvedNavTarget> = {
  // Previous 5-tab Marketing -> 9-section routes
  'marketing:geo': { section: 'local_visibility', subTab: 'geo' },
  'marketing:seo': { section: 'local_visibility', subTab: 'seo' },
  'marketing:gmb': { section: 'local_visibility', subTab: 'gbp' },
  'marketing:meta': { section: 'marketing', subTab: 'meta_social' },
  'marketing:whatsapp_marketing': { section: 'communication', subTab: 'whatsapp_inbox' },
  'marketing:loyalty_crm': { section: 'customers_loyalty', subTab: 'crm' },

  // Previous 5-tab Analysis -> Business Analysis
  'analysis:menu_engineering': { section: 'business_analysis', subTab: 'menu_engineering' },
  'analysis:new_menu_lab': { section: 'business_analysis', subTab: 'new_menu_lab' },
  'analysis:data_intelligence': { section: 'business_analysis', subTab: 'data_intelligence' },
  'analysis:financial_economics': { section: 'business_analysis', subTab: 'financial_economics' },
  analysis: { section: 'business_analysis', subTab: 'data_intelligence' },

  // Previous 5-tab Connectivity -> Ecosystem / Channel sections / Automations
  'connectivity:ecosystem': { section: 'ecosystem', subTab: 'registry' },
  'connectivity:google_services': { section: 'local_visibility', subTab: 'google_services' },
  'connectivity:meta_services': { section: 'marketing', subTab: 'meta_connections' },
  'connectivity:whatsapp_services': { section: 'communication', subTab: 'whatsapp_setup' },
  'connectivity:device_sync': { section: 'ecosystem', subTab: 'device_sync' },
  'connectivity:system_diagnostics': { section: 'automations', subTab: 'system_diagnostics' },
  connectivity: { section: 'ecosystem', subTab: 'registry' },

  // Legacy Overview aliases
  'overview:summary': { section: 'overview', subTab: 'business_summary' },
  'overview:alerts': { section: 'overview', subTab: 'priority_alerts' },
  'overview:tasks': { section: 'overview', subTab: 'priority_alerts' },
  'overview:kpi_alerts': { section: 'overview', subTab: 'priority_alerts' },
  'overview:daily_action_plan': { section: 'overview', subTab: 'priority_alerts' },

  // Legacy Ecosystem aliases
  'ecosystem:pos': { section: 'ecosystem', subTab: 'registry' },
  'ecosystem:website': { section: 'ecosystem', subTab: 'registry' },
  'ecosystem:sop': { section: 'ecosystem', subTab: 'registry' },
  'ecosystem:connections': { section: 'ecosystem', subTab: 'registry' },
  'ecosystem:connections_all': { section: 'ecosystem', subTab: 'registry' },

  // Legacy Local Visibility & Local Growth aliases
  'local_visibility:google_business_profile': { section: 'local_visibility', subTab: 'gbp' },
  'local_visibility:reviews': { section: 'local_visibility', subTab: 'gbp' },
  'local_visibility:competitors': { section: 'local_visibility', subTab: 'seo' },
  'local_growth:gbp': { section: 'local_visibility', subTab: 'gbp' },
  'local_growth:seo': { section: 'local_visibility', subTab: 'seo' },
  'local_growth:geo': { section: 'local_visibility', subTab: 'geo' },
  'local_growth:competitors': { section: 'local_visibility', subTab: 'seo' },
  'local_growth:recommendations': { section: 'business_analysis', subTab: 'data_intelligence' },
  local_growth: { section: 'local_visibility', subTab: 'gbp' },
  search_ai: { section: 'local_visibility', subTab: 'geo' },

  // Legacy Customers & Loyalty aliases
  'customers:crm': { section: 'customers_loyalty', subTab: 'crm' },
  'customers:reviews': { section: 'local_visibility', subTab: 'gbp' },
  'customers:whatsapp': { section: 'communication', subTab: 'whatsapp_inbox' },
  'customers:loyalty': { section: 'customers_loyalty', subTab: 'loyalty' },
  'customers:win_back': { section: 'customers_loyalty', subTab: 'win_back' },
  customers: { section: 'customers_loyalty', subTab: 'crm' },

  // Legacy Marketing aliases
  'marketing:content_studio': { section: 'marketing', subTab: 'meta_social' },
  'marketing:campaigns': { section: 'marketing', subTab: 'meta_social' },
  'marketing:social_publishing': { section: 'marketing', subTab: 'content_calendar' },
  'marketing:analytics': { section: 'business_analysis', subTab: 'data_intelligence' },
  'marketing:calendar': { section: 'marketing', subTab: 'content_calendar' },
  'marketing:approvals': { section: 'marketing', subTab: 'content_calendar' },

  // Legacy Automations aliases
  'automations:self_healing': { section: 'automations', subTab: 'system_diagnostics' },

  // Legacy Reports & Analytics aliases
  'reports:daily': { section: 'business_analysis', subTab: 'data_intelligence' },
  'reports:weekly': { section: 'business_analysis', subTab: 'data_intelligence' },
  'reports:monthly': { section: 'business_analysis', subTab: 'data_intelligence' },
  reports: { section: 'business_analysis', subTab: 'data_intelligence' },
  analytics: { section: 'business_analysis', subTab: 'data_intelligence' },
  'analytics:financials': { section: 'business_analysis', subTab: 'financial_economics' },
  'analytics:menu_engineering': { section: 'business_analysis', subTab: 'menu_engineering' },
  'analytics:data_intelligence': { section: 'business_analysis', subTab: 'data_intelligence' },

  // Legacy Settings aliases
  'settings:profile': { section: 'settings', subTab: 'business_profile' },
  'settings:backups': { section: 'settings', subTab: 'backup_and_restore' },
  'settings:firebase_config': { section: 'settings', subTab: 'firebase_and_security' },
  'settings:project_connections': { section: 'ecosystem', subTab: 'registry' },
  'settings:external_integrations': { section: 'marketing', subTab: 'meta_connections' },
  'settings:connected_services': { section: 'ecosystem', subTab: 'registry' },
  'settings:health': { section: 'automations', subTab: 'system_diagnostics' },
  'settings:governance': { section: 'settings', subTab: 'users_and_permissions' },
  'settings:ai': { section: 'settings', subTab: 'ai_preferences' },
  'settings:device_sync': { section: 'ecosystem', subTab: 'device_sync' },

  // Single-token legacy module identifiers
  command_center: { section: 'overview', subTab: 'business_summary' },
  growth_intelligence: { section: 'business_analysis', subTab: 'menu_engineering' },
  data_intelligence: { section: 'business_analysis', subTab: 'data_intelligence' },
  financial_economics: { section: 'business_analysis', subTab: 'financial_economics' },
  content_studio: { section: 'marketing', subTab: 'meta_social' },
  social_intelligence: { section: 'marketing', subTab: 'meta_social' },
  meta_accounts: { section: 'marketing', subTab: 'meta_connections' },
  google_business: { section: 'local_visibility', subTab: 'gbp' },
  reviews_intelligence: { section: 'local_visibility', subTab: 'gbp' },
  whatsapp_inbox: { section: 'communication', subTab: 'whatsapp_inbox' },
  crm: { section: 'customers_loyalty', subTab: 'crm' },
  local_seo: { section: 'local_visibility', subTab: 'seo' },
  competitors: { section: 'local_visibility', subTab: 'seo' },
  connections_hub: { section: 'ecosystem', subTab: 'registry' },
  governance: { section: 'settings', subTab: 'users_and_permissions' },
  restaurant_profile: { section: 'settings', subTab: 'business_profile' },
};

export function resolveNavigationTarget(
  sectionOrCombined: string,
  explicitSubTab?: string
): ResolvedNavTarget {
  const rawFirst = String(sectionOrCombined || '').trim();
  const rawSecond = explicitSubTab ? String(explicitSubTab).trim() : undefined;

  if (!rawFirst) {
    return { section: 'overview', subTab: 'business_summary' };
  }

  let candidateSection = rawFirst;
  let candidateSubTab = rawSecond;

  if (rawFirst.includes(':') && !rawSecond) {
    const [sec, sub] = rawFirst.split(':');
    candidateSection = sec.trim();
    candidateSubTab = sub?.trim() || undefined;
  }

  const combinedKey = candidateSubTab ? `${candidateSection}:${candidateSubTab}` : candidateSection;

  // 1. Direct canonical match
  if (VALID_ROUTE_IDS.has(combinedKey)) {
    const entry = ROUTE_REGISTRY[combinedKey];
    return { section: entry.section, subTab: entry.subTab };
  }

  // 2. Legacy exact redirect
  if (LEGACY_ROUTE_REDIRECTS[combinedKey]) {
    return LEGACY_ROUTE_REDIRECTS[combinedKey];
  }
  if (LEGACY_ROUTE_REDIRECTS[candidateSection]) {
    return LEGACY_ROUTE_REDIRECTS[candidateSection];
  }

  // 3. Valid canonical section with default sub-tab
  const matchedSection = NAV_SECTIONS.find((s) => s.id === candidateSection);
  if (matchedSection) {
    if (candidateSubTab && matchedSection.subTabs.some((t) => t.id === candidateSubTab)) {
      return { section: matchedSection.id, subTab: candidateSubTab };
    }
    return { section: matchedSection.id, subTab: matchedSection.defaultSubTab };
  }

  // 4. Safe non-blank fallback
  return { section: 'overview', subTab: 'business_summary' };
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
