import type { ComponentType } from 'react';
import {
  Globe,
  IndianRupee,
  LayoutDashboard,
  Megaphone,
  MessageCircle,
  Search,
  Settings,
  ShoppingBag,
  Users,
  Workflow,
} from 'lucide-react';
import type { PbosNavSectionId, PbosRole } from '../lib/pbos-rbac';

/**
 * Paanagam Business OS (PBOS) — Unified 14-Section Navigation Hierarchy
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
        description: 'Live revenue, GST, orders, and Gemini executive brief',
      },
      {
        id: 'priority_alerts',
        label: 'Priority Alerts',
        shortLabel: 'Alerts',
        description: 'Inventory, expiry, review escalation, and health alerts',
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
    id: 'orders',
    group: 'core',
    label: 'Orders',
    shortLabel: 'Orders',
    subtitle: 'Live Website & Kitchen Queue',
    accentHex: PAANAGAM_BRAND_COLORS.pos,
    icon: ShoppingBag,
    defaultSubTab: 'live_queue',
    allowedRoles: ['owner', 'administrator', 'manager', 'cashier', 'kitchen_staff', 'operator', 'viewer'],
    subTabs: [
      {
        id: 'live_queue',
        label: 'Live Orders & KDS',
        shortLabel: 'Live Queue',
        description: 'Unified Website and WhatsApp orders with instant customer status sync',
      },
    ],
  },
  {
    id: 'finance',
    group: 'core',
    label: 'Finance',
    shortLabel: 'Finance',
    subtitle: 'GST, P&L & Cash Reconciliation',
    accentHex: PAANAGAM_BRAND_COLORS.pos,
    icon: IndianRupee,
    defaultSubTab: 'gst_reconciliation',
    allowedRoles: ['owner', 'administrator', 'manager', 'accountant'],
    subTabs: [
      {
        id: 'gst_reconciliation',
        label: 'GST & Cash Reconciliation',
        shortLabel: 'GST & Cash',
        description: 'Restricted cash drawer balances, UPI/Card totals, and GST summary',
      },
      {
        id: 'financial_economics',
        label: 'Unit Economics & P&L',
        shortLabel: 'Unit Economics',
        description: 'Contribution margins, outlet profitability, and food cost analysis',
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
    label: 'Customers and Loyalty',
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
    label: 'Marketing',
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
        shortLabel: 'Social Studio',
        description: 'Social performance, AI Content Studio, and Meta campaigns',
      },
      {
        id: 'content_calendar',
        label: 'Marketing Calendar',
        shortLabel: 'Calendar & Approvals',
        description: 'Scheduled posts, native calendar workflow, and approvals',
      },
      {
        id: 'marketing_os',
        label: 'AI Marketing OS',
        shortLabel: 'AI Marketing OS',
        description: '20-Skill Gemini Router, Brand Guardian, Transactional Outbox & 10 Make Scenarios',
      },
      {
        id: 'meta_connections',
        label: 'Meta Connections',
        shortLabel: 'Setup',
        description: 'Facebook Page and Instagram Business account configuration',
      },
    ],
  },
  {
    id: 'whatsapp_communications',
    group: 'growth',
    label: 'WhatsApp and Communications',
    shortLabel: 'WhatsApp',
    subtitle: 'Inbox, Ordering & Auto Receipts',
    accentHex: '#25D366',
    icon: MessageCircle,
    defaultSubTab: 'whatsapp_inbox',
    allowedRoles: ['owner', 'administrator', 'manager', 'marketing_staff', 'operator'],
    subTabs: [
      {
        id: 'whatsapp_inbox',
        label: 'WhatsApp Inbox & Ordering',
        shortLabel: 'Inbox',
        description: 'Live customer conversations, tags, and order intake',
      },
      {
        id: 'receipts',
        label: 'Automatic Receipts',
        shortLabel: 'Receipts',
        description: 'Payment-triggered WhatsApp receipt status (submitted vs delivered)',
      },
      {
        id: 'whatsapp_setup',
        label: 'WhatsApp Cloud API',
        shortLabel: 'Setup',
        description: 'Meta WhatsApp Business API credentials and webhook status',
      },
    ],
  },
  {
    id: 'seo_geo',
    group: 'growth',
    label: 'Digital Growth',
    shortLabel: 'Digital Growth',
    subtitle: 'GBP, Reviews, Local SEO & AI',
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
        label: 'Google Business Profile & Reviews',
        shortLabel: 'Google & Reviews',
        description: 'GBP health, Gemini sentiment analysis, and bilingual review replies',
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
      {
        id: 'google_services',
        label: 'Google Connections',
        shortLabel: 'Setup',
        description: 'Google OAuth and verified Business Profile accounts',
      },
    ],
  },
  {
    id: 'automations',
    group: 'system',
    label: 'Automations',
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
    id: 'settings',
    group: 'system',
    label: 'Settings',
    shortLabel: 'Settings',
    subtitle: 'Roles, Migration, Backups & Audit',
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
  { id: 'executive_dashboard', label: 'Overview' },
  { id: 'orders', label: 'Orders' },
  { id: 'finance', label: 'Finance' },
  { id: 'customers_loyalty', label: 'Customers' },
  { id: 'whatsapp_communications', label: 'WhatsApp' },
  { id: 'marketing', label: 'Marketing' },
  { id: 'seo_geo', label: 'Digital Growth' },
  { id: 'website_management', label: 'Website' },
  { id: 'automations', label: 'Automations' },
  { id: 'settings', label: 'Settings' },
];

export const MOBILE_PRIMARY_SECTIONS: readonly NavSectionId[] = [
  'executive_dashboard',
  'orders',
  'whatsapp_communications',
  'marketing',
] as const;

export function resolveDefaultWorkspaceForRole(role: PbosRole | string | undefined): PbosWorkspaceId {
  return role === 'owner' ? 'intelligence' : 'pos';
}
