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
 *   - POS / Billing / Orders / Inventory / Finance: Blue (#3478C9)
 *   - Website Management: Green (#26966C)
 *   - Recipes & SOP / Staff / Automations: Purple (#8B65C6)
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

export type NavGroupId = 'core' | 'growth' | 'system';

export interface NavGroupConfig {
  id: NavGroupId;
  label: string;
}

export const NAV_GROUPS: readonly NavGroupConfig[] = [
  { id: 'core', label: 'Core' },
  { id: 'growth', label: 'Growth & Channels' },
  { id: 'system', label: 'System' },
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
    group: 'core',
    label: 'Executive Dashboard',
    shortLabel: 'Overview',
    subtitle: 'KPIs, Gemini AI & Priority Alerts',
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
        id: 'priority_alerts',
        label: 'Priority Alerts',
        shortLabel: 'Alerts',
        description: 'Review escalation, integration health, and business alerts',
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
    group: 'core',
    label: 'Business Intelligence',
    shortLabel: 'BI',
    subtitle: 'Executive Analytics & Menu Lab',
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
    group: 'core',
    label: 'Sales Intelligence',
    shortLabel: 'Sales BI',
    subtitle: 'Revenue Trends & Channel Mix (Analytics Only)',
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
    subtitle: 'Live Bilingual Storefront & Menu',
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
    group: 'growth',
    label: 'Customers & Loyalty',
    shortLabel: 'Customers',
    subtitle: 'CRM, Rewards & Win-Back',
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
    subtitle: 'Meta Social, Calendar & Content',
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
        description: '20-Skill Gemini Router, Brand Guardian, Transactional Outbox & 10 Make Scenarios',
      },
    ],
  },
  {
    id: 'competitor_intelligence',
    group: 'growth',
    label: 'Competitor Intelligence',
    shortLabel: 'Competitors',
    subtitle: 'Local Benchmarking & Market Signals',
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
    group: 'growth',
    label: 'AI Business Advisor',
    shortLabel: 'AI Advisor',
    subtitle: 'AIRouter Executive Recommendations',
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
    shortLabel: 'Digital Growth',
    subtitle: 'All 19 Disciplines, GBP, SEO & GEO',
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
    group: 'system',
    label: 'Automation Centre',
    shortLabel: 'Automations',
    subtitle: '9 PBOS Flows & Self-Healing',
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
        id: 'make_automation',
        label: 'Make.com Social Automation',
        shortLabel: 'Make.com',
        description: 'Event-driven Make webhooks, 6 AM IST Gemini Post Writer, blueprints, and Free-Plan monitor',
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
    group: 'system',
    label: 'Reports & Alerts',
    shortLabel: 'Reports',
    subtitle: 'Scheduled Digests & Priority Alerts',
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
    group: 'system',
    label: 'Settings & Connections',
    shortLabel: 'Settings',
    subtitle: 'Provider Connections, Roles, Backups & Audit',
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
        description: 'Manage Owner, Administrator, Manager, Cashier, Kitchen, Marketing & Customer roles',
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

export function resolveDefaultWorkspaceForRole(role: PbosRole | string | undefined): PbosWorkspaceId {
  return role === 'owner' ? 'intelligence' : 'pos';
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
