import type { ComponentType } from 'react';
import {
  BarChart3,
  Bell,
  Bot,
  Globe,
  LayoutDashboard,
  Megaphone,
  Search,
  Settings,
  Target,
  TrendingUp,
  Users,
  Workflow,
} from 'lucide-react';
import type { PbosNavSectionId, PbosRole } from '../lib/pbos-rbac';

/**
 * Paanagam Business OS (PBOS) — Intelligence & Growth — 12-Section Navigation Hierarchy
 *
 * Brand Palette:
 *   - Background: Warm Ivory (#FFF8E7)
 *   - Primary Text / Chrome: Dark Walnut (#3E2723)
 *   - Intelligence / Executive / Loyalty: Amber (#D97706)
 *   - External analytics and legacy integration accent: Blue (#3478C9)
 *   - Website Management: Green (#26966C)
 *   - Automations: Purple (#8B65C6)
 */
export type NavSectionId = PbosNavSectionId;
export type MainSectionId = NavSectionId;

export const PAANAGAM_BRAND_COLORS = {
  intelligence: '#D97706',
  pos: '#3478C9',
  website: '#26966C',
  sop: '#8B65C6',
  warmIvory: '#FFF8E7',
  darkWalnut: '#3E2723',
} as const;

export type NavGroupId = 'my_business' | 'growth' | 'ai_management' | 'settings';

export interface NavGroupConfig {
  id: NavGroupId;
  label: string;
}

export const NAV_GROUPS: readonly NavGroupConfig[] = [
  { id: 'my_business', label: 'My Business' },
  { id: 'growth', label: 'Growth' },
  { id: 'ai_management', label: 'AI & Management' },
  { id: 'settings', label: 'Settings' },
] as const;

export interface SubTabConfig {
  id: string;
  label: string;
  shortLabel?: string;
  description: string;
}

export interface NavSectionConfig {
  id: NavSectionId;
  group: NavGroupId;
  label: string;
  shortLabel: string;
  subtitle: string;
  accentHex: string;
  icon: ComponentType<{ className?: string }>;
  defaultSubTab: string;
  allowedRoles: readonly PbosRole[];
  subTabs: SubTabConfig[];
}

export const NAV_SECTIONS: NavSectionConfig[] = [
  {
    id: 'executive_dashboard',
    group: 'my_business',
    label: 'Executive Dashboard',
    shortLabel: 'Today',
    subtitle: 'Sales, orders and what needs attention',
    accentHex: PAANAGAM_BRAND_COLORS.intelligence,
    icon: LayoutDashboard,
    defaultSubTab: 'business_summary',
    allowedRoles: ['owner', 'administrator', 'manager', 'viewer'],
    subTabs: [
      {
        id: 'business_summary',
        label: 'Business Summary',
        shortLabel: 'Summary',
        description: 'Revenue analytics, channel performance, and Gemini executive brief',
      },
      {
        id: 'data_intelligence',
        label: 'Data Intelligence & Reports',
        shortLabel: 'Reports & AI',
        description: 'Daily, weekly, and monthly Gemini hospitality analytics',
      },
      {
        id: 'connection_health',
        label: 'Connection Health',
        shortLabel: 'Connections',
        description: 'Verified live status of integrations and legacy ecosystem bridges',
      },
    ],
  },
  {
    id: 'business_intelligence',
    group: 'my_business',
    label: 'Business Intelligence',
    shortLabel: 'Business Insights',
    subtitle: 'How the café is performing',
    accentHex: PAANAGAM_BRAND_COLORS.intelligence,
    icon: BarChart3,
    defaultSubTab: 'data_intelligence',
    allowedRoles: ['owner', 'administrator', 'manager', 'viewer'],
    subTabs: [
      {
        id: 'data_intelligence',
        label: 'Data Intelligence',
        shortLabel: 'Data BI',
        description: 'Cross-channel café performance and hospitality analytics',
      },
      {
        id: 'new_menu_lab',
        label: 'New Menu Lab',
        shortLabel: 'Menu Lab',
        description: 'Owner-gated menu engineering and item performance analytics',
      },
      {
        id: 'cctv_vision',
        label: 'CCTV & Vision',
        shortLabel: 'CCTV',
        description: 'Approved camera zones and vision monitoring',
      },
      {
        id: 'workforce_intelligence',
        label: 'Workforce Intelligence',
        shortLabel: 'Workforce',
        description: 'Operational workforce insights',
      },
      {
        id: 'energy_management',
        label: 'Energy Monitoring',
        shortLabel: 'Energy',
        description: 'Energy devices and protected equipment monitoring',
      },
    ],
  },
  {
    id: 'sales_intelligence',
    group: 'my_business',
    label: 'Sales Intelligence',
    shortLabel: 'Sales',
    subtitle: 'Revenue trends and busy hours',
    accentHex: PAANAGAM_BRAND_COLORS.intelligence,
    icon: TrendingUp,
    defaultSubTab: 'sales_analytics',
    allowedRoles: ['owner', 'administrator', 'manager', 'viewer'],
    subTabs: [
      {
        id: 'sales_analytics',
        label: 'Sales Analytics',
        shortLabel: 'Analytics',
        description: 'Read-only revenue trends, peak hours, and channel mix analytics',
      },
    ],
  },
  {
    id: 'website_management',
    group: 'growth',
    label: 'Website Management',
    shortLabel: 'Website',
    subtitle: 'Your online menu and storefront',
    accentHex: PAANAGAM_BRAND_COLORS.website,
    icon: Globe,
    defaultSubTab: 'storefront_manager',
    allowedRoles: ['owner', 'administrator', 'manager', 'marketing_staff', 'viewer'],
    subTabs: [
      {
        id: 'storefront_manager',
        label: 'Storefront & Live Menu',
        shortLabel: 'Storefront',
        description: 'Manage Tamil/English public website (/web), live availability, and offers',
      },
      {
        id: 'public_preview',
        label: 'Live Website Preview',
        shortLabel: 'Preview',
        description: 'Preview the customer-facing Valayapatty Café storefront',
      },
    ],
  },
  {
    id: 'customers_loyalty',
    group: 'my_business',
    label: 'Customers & Loyalty',
    shortLabel: 'Customers',
    subtitle: 'Regulars, rewards and win-backs',
    accentHex: PAANAGAM_BRAND_COLORS.intelligence,
    icon: Users,
    defaultSubTab: 'crm',
    allowedRoles: ['owner', 'administrator', 'manager', 'marketing_staff', 'operator'],
    subTabs: [
      {
        id: 'crm',
        label: 'Customer CRM',
        shortLabel: 'Directory',
        description: 'Customer directory, visit history, and consent management',
      },
      {
        id: 'loyalty',
        label: 'Personalized Loyalty',
        shortLabel: 'Loyalty',
        description: 'Automated reward tiers, points ledger, and redemption controls',
      },
      {
        id: 'win_back',
        label: 'Win-Back Campaigns',
        shortLabel: 'Win-Back',
        description: 'Inactivity detection and consented win-back recommendations',
      },
    ],
  },
  {
    id: 'marketing',
    group: 'growth',
    label: 'Marketing Intelligence',
    shortLabel: 'Marketing',
    subtitle: 'Social posts and campaigns',
    accentHex: '#E1306C',
    icon: Megaphone,
    defaultSubTab: 'meta_social',
    allowedRoles: ['owner', 'administrator', 'manager', 'marketing_staff', 'viewer'],
    subTabs: [
      {
        id: 'meta_social',
        label: 'Facebook & Instagram',
        shortLabel: 'Social Insights',
        description: 'Facebook and Instagram performance and organic account insights',
      },
      {
        id: 'content_studio',
        label: 'Content Studio',
        shortLabel: 'Studio',
        description: 'AI content creation and campaign preparation',
      },
      {
        id: 'content_calendar',
        label: 'Marketing Calendar',
        shortLabel: 'Calendar',
        description: 'Scheduled publishing jobs',
      },
      {
        id: 'publishing_approvals',
        label: 'Publishing & Approvals',
        shortLabel: 'Approvals',
        description: 'Owner approval, compliance and publishing queue',
      },
      {
        id: 'marketing_os',
        label: 'AI Marketing OS',
        shortLabel: 'AI Marketing OS',
        description: '20-Skill AI Router, Brand Guardian, Content Approval & Native Scheduling',
      },
    ],
  },
  {
    id: 'competitor_intelligence',
    group: 'growth',
    label: 'Competitor Intelligence',
    shortLabel: 'Competitors',
    subtitle: 'What nearby cafés are doing',
    accentHex: PAANAGAM_BRAND_COLORS.intelligence,
    icon: Target,
    defaultSubTab: 'competitor_radar',
    allowedRoles: ['owner', 'administrator', 'manager', 'marketing_staff', 'viewer'],
    subTabs: [
      {
        id: 'competitor_radar',
        label: 'Competitor Radar',
        shortLabel: 'Radar',
        description: 'Local café benchmarking, ratings, and positioning signals',
      },
    ],
  },
  {
    id: 'ai_advisor',
    group: 'ai_management',
    label: 'AI Business Advisor',
    shortLabel: 'AI Advisor',
    subtitle: 'Daily advice for your café',
    accentHex: PAANAGAM_BRAND_COLORS.intelligence,
    icon: Bot,
    defaultSubTab: 'advisor_brief',
    allowedRoles: ['owner', 'administrator', 'manager', 'viewer'],
    subTabs: [
      {
        id: 'advisor_brief',
        label: 'AI Business Advisor',
        shortLabel: 'Advisor',
        description: 'AIRouter-powered executive recommendations and growth actions',
      },
    ],
  },
  {
    id: 'seo_geo',
    group: 'growth',
    label: 'Digital Growth Intelligence',
    shortLabel: 'Google & Reviews',
    subtitle: 'Google profile, reviews and search',
    accentHex: '#4285F4',
    icon: Search,
    defaultSubTab: 'growth_overview',
    allowedRoles: ['owner', 'administrator', 'manager', 'marketing_staff', 'viewer'],
    subTabs: [
      {
        id: 'growth_overview',
        label: 'Growth Overview',
        shortLabel: 'Overview',
        description: '19 optimization disciplines and evidence availability',
      },
      {
        id: 'gbp',
        label: 'Google Business Profile',
        shortLabel: 'Google Profile',
        description: 'Profile health, performance and local visibility',
      },
      {
        id: 'review_intelligence',
        label: 'Review Intelligence',
        shortLabel: 'Reputation',
        description: 'Review analytics, sentiment and corrective actions',
      },
      {
        id: 'review_responder',
        label: 'Review Responder',
        shortLabel: 'Replies',
        description: 'Owner-gated review response and reply templates',
      },
      {
        id: 'seo',
        label: 'Local SEO & Competitors',
        shortLabel: 'Local SEO',
        description: 'Local keywords, competitor intelligence, and rankings',
      },
      {
        id: 'geo',
        label: 'GEO & AI Visibility',
        shortLabel: 'AI Search (GEO)',
        description: 'AI search readiness, Schema.org JSON-LD, and crawler health',
      },
      {
        id: 'digital_growth',
        label: 'Digital Growth Hub',
        shortLabel: 'Growth Hub',
        description: 'Unified 19-discipline Growth, Search, GEO/AEO, Voice, CRO, ORM & Retention Engine',
      },
    ],
  },
  {
    id: 'automations',
    group: 'ai_management',
    label: 'Automation Centre',
    shortLabel: 'Automations',
    subtitle: 'Automatic tasks and their status',
    accentHex: PAANAGAM_BRAND_COLORS.sop,
    icon: Workflow,
    defaultSubTab: 'internal_workflows',
    allowedRoles: ['owner', 'administrator', 'manager'],
    subTabs: [
      {
        id: 'internal_workflows',
        label: 'PBOS Internal Workflows',
        shortLabel: 'Workflows',
        description: 'Live execution monitor for all 9 automatic PBOS internal workflows',
      },
      {
        id: 'active_workflows',
        label: 'Ecosystem & Bridge Flows',
        shortLabel: 'Ecosystem',
        description: 'External API routing, legacy bridge monitor, and transition registry',
      },
      {
        id: 'failures',
        label: 'Failed Events & Recovery',
        shortLabel: 'Recovery',
        description: 'Retry queue and dead-letter recovery monitor',
      },
      {
        id: 'system_diagnostics',
        label: 'Self-Healing & Diagnostics',
        shortLabel: 'Diagnostics',
        description: 'Runtime health, anomaly detection, and automatic recovery',
      },
    ],
  },
  {
    id: 'reports_alerts',
    group: 'my_business',
    label: 'Reports & Alerts',
    shortLabel: 'Reports & Alerts',
    subtitle: 'Alerts, reports and compliance',
    accentHex: PAANAGAM_BRAND_COLORS.intelligence,
    icon: Bell,
    defaultSubTab: 'priority_alerts',
    allowedRoles: ['owner', 'administrator', 'manager', 'viewer'],
    subTabs: [
      {
        id: 'priority_alerts',
        label: 'Priority Alerts',
        shortLabel: 'Alerts',
        description: 'Review escalation, integration health, and anomaly alerts',
      },
      {
        id: 'scheduled_reports',
        label: 'Scheduled Reports',
        shortLabel: 'Reports',
        description: 'Daily, weekly, and monthly executive intelligence exports',
      },
      {
        id: 'equipment_maintenance',
        label: 'Equipment Maintenance',
        shortLabel: 'Maintenance',
        description: 'Equipment register and preventive maintenance',
      },
      {
        id: 'compliance_licences',
        label: 'Compliance & Licences',
        shortLabel: 'Licences',
        description: 'Statutory register, renewal and expiry monitoring',
      },
      {
        id: 'compliance_audit',
        label: 'Compliance Audit',
        shortLabel: 'Audit',
        description: 'Facility inspections and audit trails',
      },
      {
        id: 'housekeeping',
        label: 'Housekeeping & Hygiene',
        shortLabel: 'Hygiene',
        description: 'Housekeeping tasks and daily checklists',
      },
    ],
  },
  {
    id: 'settings',
    group: 'settings',
    label: 'Settings & Connections',
    shortLabel: 'Settings',
    subtitle: 'Profile, connections and team',
    accentHex: PAANAGAM_BRAND_COLORS.darkWalnut,
    icon: Settings,
    defaultSubTab: 'business_profile',
    allowedRoles: ['owner', 'administrator', 'manager'],
    subTabs: [
      {
        id: 'business_profile',
        label: 'Business & Outlet Profile',
        shortLabel: 'Profile',
        description: 'Paanagam Café identity, outlets, opening hours, and brand colors',
      },
      {
        id: 'meta_connections',
        label: 'Meta Connections',
        shortLabel: 'Meta',
        description: 'Facebook Page and Instagram Business account configuration',
      },
      {
        id: 'google_services',
        label: 'Google Connections',
        shortLabel: 'Google',
        description: 'Google OAuth and verified Business Profile accounts',
      },
      {
        id: 'whatsapp_setup',
        label: 'PBOS WhatsApp Connection',
        shortLabel: 'WhatsApp',
        description: 'Dedicated PBOS WhatsApp configuration (separate from POS)',
      },
      {
        id: 'users_and_permissions',
        label: 'Users & 7-Role Permissions',
        shortLabel: 'Team & Roles',
        description: 'Manage user roles and access permissions',
      },
      {
        id: 'ai_preferences',
        label: 'Gemini AI & Theme',
        shortLabel: 'AI & Theme',
        description: 'Built-in Gemini configuration and Warm Ivory / Dark Walnut theme',
      },
      {
        id: 'firebase_and_security',
        label: 'Firebase & Security',
        shortLabel: 'Security',
        description: 'Master Firebase project, Firestore rules, and HMAC credentials',
      },
      {
        id: 'backup_and_restore',
        label: 'Encrypted Backups',
        shortLabel: 'Backups',
        description: 'AES-256-GCM encrypted workspace snapshots and recovery',
      },
      {
        id: 'audit_logs',
        label: 'Audit Logs',
        shortLabel: 'Audit Logs',
        description: 'Immutable administrative, migration, and security audit trail',
      },
      {
        id: 'firebase_migration',
        label: 'Firebase Consolidation & Migration',
        shortLabel: 'Migration',
        description: 'Preflight, backup, idempotent migration, reconciliation, and rollback',
      },
    ],
  },
];

export type PbosWorkspaceId = 'intelligence' | 'pos';

export interface WorkspaceSidebarItem {
  id: NavSectionId;
  label: string;
}

/**
 * Paanagam Intelligence — Owner grouped navigation order.
 */
export const INTELLIGENCE_SIDEBAR_ITEMS: readonly WorkspaceSidebarItem[] = [
  { id: 'executive_dashboard', label: 'Executive Dashboard' },
  { id: 'business_intelligence', label: 'Business Intelligence' },
  { id: 'sales_intelligence', label: 'Sales Intelligence' },
  { id: 'customers_loyalty', label: 'Customers & Loyalty' },
  { id: 'marketing', label: 'Marketing Intelligence' },
  { id: 'seo_geo', label: 'Digital Growth Intelligence' },
  { id: 'competitor_intelligence', label: 'Competitor Intelligence' },
  { id: 'ai_advisor', label: 'AI Business Advisor' },
  { id: 'website_management', label: 'Website Management' },
  { id: 'automations', label: 'Automation Centre' },
  { id: 'reports_alerts', label: 'Reports & Alerts' },
  { id: 'settings', label: 'Settings & Connections' },
];

export const MOBILE_PRIMARY_SECTIONS: readonly NavSectionId[] = [
  'executive_dashboard',
  'seo_geo',
  'ai_advisor',
  'reports_alerts',
] as const;

export const MOBILE_TAB_LABELS: Partial<Record<NavSectionId, string>> = {
  executive_dashboard: 'Home',
  seo_geo: 'Growth',
  ai_advisor: 'AI Advisor',
  reports_alerts: 'Alerts',
};

/** Mobile bottom bar: Home, Growth, AI Advisor, Alerts (+ More, which opens the full menu). */
export interface MobileTabConfig {
  id: 'home' | 'growth' | 'ai' | 'alerts';
  label: string;
  group: NavGroupId;
  preferredSection: NavSectionId;
  /** Named after one section: hidden, never substituted, when the role cannot see it. */
  exact?: boolean;
}

export const MOBILE_BOTTOM_TABS: readonly MobileTabConfig[] = [
  { id: 'home', label: 'Home', group: 'my_business', preferredSection: 'executive_dashboard' },
  { id: 'growth', label: 'Growth', group: 'growth', preferredSection: 'seo_geo' },
  { id: 'ai', label: 'AI Advisor', group: 'ai_management', preferredSection: 'ai_advisor', exact: true },
  { id: 'alerts', label: 'Alerts', group: 'my_business', preferredSection: 'reports_alerts', exact: true },
] as const;

/**
 * Bottom-bar tabs for the sections a role can already see. At most one tab is active:
 * a section with its own tab wins over the tab that merely shares its group.
 */
export function resolveMobileTabs<S extends { id: NavSectionId; group: NavGroupId; subTabs: readonly unknown[] }>(
  visibleSections: readonly S[],
  activeSectionId: NavSectionId,
): Array<MobileTabConfig & { target: S; active: boolean }> {
  const usable = visibleSections.filter((s) => s.subTabs.length > 0);
  const dedicated = new Set(MOBILE_BOTTOM_TABS.filter((t) => t.exact).map((t) => t.preferredSection));
  const activeGroup = usable.find((s) => s.id === activeSectionId)?.group;
  return MOBILE_BOTTOM_TABS.flatMap((tab) => {
    const target =
      usable.find((s) => s.id === tab.preferredSection) ??
      (tab.exact ? undefined : usable.find((s) => s.group === tab.group && !dedicated.has(s.id)));
    if (!target) return [];
    const active = tab.exact
      ? activeSectionId === tab.preferredSection
      : activeGroup === tab.group && !dedicated.has(activeSectionId);
    return [{ ...tab, target, active }];
  });
}

export function resolveDefaultWorkspaceForRole(role: PbosRole | string | undefined): PbosWorkspaceId {
  // Compatibility API: PBOS has no standalone POS workspace.
  void role;
  return 'intelligence';
}

/** Presentational groups; only tabs already visible to the current role can be displayed. */
export const SUBTAB_GROUPS: Partial<Record<NavSectionId, ReadonlyArray<{ label: string; ids: readonly string[] }>>> = {
  business_intelligence: [
    { label: 'Business analytics', ids: ['data_intelligence', 'new_menu_lab'] },
    { label: 'Facilities monitoring', ids: ['cctv_vision', 'workforce_intelligence', 'energy_management'] },
  ],
  marketing: [
    { label: 'Insights and creation', ids: ['meta_social', 'content_studio', 'marketing_os'] },
    { label: 'Publishing', ids: ['content_calendar', 'publishing_approvals'] },
  ],
  seo_geo: [
    { label: 'Growth and search', ids: ['growth_overview', 'seo', 'geo', 'digital_growth'] },
    { label: 'Google and reputation', ids: ['gbp', 'review_intelligence', 'review_responder'] },
  ],
  reports_alerts: [
    { label: 'Intelligence', ids: ['priority_alerts', 'scheduled_reports'] },
    { label: 'Facilities and compliance', ids: ['equipment_maintenance', 'compliance_licences', 'compliance_audit', 'housekeeping'] },
  ],
  settings: [
    { label: 'Business', ids: ['business_profile'] },
    { label: 'Connections', ids: ['meta_connections', 'google_services', 'whatsapp_setup'] },
    { label: 'Team and AI', ids: ['users_and_permissions', 'ai_preferences'] },
    { label: 'Security and data', ids: ['firebase_and_security', 'backup_and_restore', 'audit_logs', 'firebase_migration'] },
  ],
};
