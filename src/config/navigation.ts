import type { ComponentType } from 'react';
import {
  BookOpen,
  Boxes,
  Globe,
  IndianRupee,
  LayoutDashboard,
  Megaphone,
  MessageCircle,
  Receipt,
  Search,
  Settings,
  ShoppingBag,
  Users,
  UserCheck,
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

export interface SubTabConfig {
  id: string;
  label: string;
  description: string;
}

export interface NavSectionConfig {
  id: NavSectionId;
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
    label: 'Executive Dashboard',
    shortLabel: 'Dashboard',
    subtitle: 'KPIs, Gemini AI & Priority Alerts',
    accentHex: PAANAGAM_BRAND_COLORS.intelligence,
    icon: LayoutDashboard,
    defaultSubTab: 'business_summary',
    allowedRoles: ['owner', 'administrator', 'manager', 'viewer'],
    subTabs: [
      {
        id: 'business_summary',
        label: 'Business Summary',
        description: 'Live revenue, GST, orders, and Gemini executive brief',
      },
      {
        id: 'data_intelligence',
        label: 'Data Intelligence & Reports',
        description: 'Daily, weekly, and monthly Gemini hospitality analytics',
      },
      {
        id: 'priority_alerts',
        label: 'Priority Alerts',
        description: 'Inventory, expiry, review escalation, and health alerts',
      },
      {
        id: 'connection_health',
        label: 'Connection Health',
        description: 'Verified live status of integrations and legacy ecosystem bridges',
      },
    ],
  },
  {
    id: 'billing',
    label: 'Billing',
    shortLabel: 'Billing',
    subtitle: 'POS Billing, Bill QR & Offline Sync',
    accentHex: PAANAGAM_BRAND_COLORS.pos,
    icon: Receipt,
    defaultSubTab: 'pos_counter',
    allowedRoles: ['owner', 'administrator', 'manager', 'cashier', 'operator'],
    subTabs: [
      {
        id: 'pos_counter',
        label: 'POS Billing & Bill QR',
        description: 'Fast GST billing, printable QR receipts, and offline queue recovery',
      },
      {
        id: 'device_sync',
        label: 'Devices & Offline Sync',
        description: 'Standalone POS terminals and offline bill synchronization',
      },
    ],
  },
  {
    id: 'orders',
    label: 'Orders',
    shortLabel: 'Orders',
    subtitle: 'Live POS, Website & Kitchen Queue',
    accentHex: PAANAGAM_BRAND_COLORS.pos,
    icon: ShoppingBag,
    defaultSubTab: 'live_queue',
    allowedRoles: ['owner', 'administrator', 'manager', 'cashier', 'kitchen_staff', 'operator', 'viewer'],
    subTabs: [
      {
        id: 'live_queue',
        label: 'Live Orders & KDS',
        description: 'Unified Website, WhatsApp, and POS orders with instant customer status sync',
      },
    ],
  },
  {
    id: 'inventory_purchases',
    label: 'Inventory and Purchases',
    shortLabel: 'Inventory',
    subtitle: 'FIFO Stock, Expiry & Purchases',
    accentHex: PAANAGAM_BRAND_COLORS.pos,
    icon: Boxes,
    defaultSubTab: 'fifo_stock',
    allowedRoles: ['owner', 'administrator', 'manager', 'kitchen_staff', 'operator', 'viewer'],
    subTabs: [
      {
        id: 'fifo_stock',
        label: 'FIFO Inventory & Expiry',
        description: 'Batch expiry tracking and automatic live Website menu availability sync',
      },
    ],
  },
  {
    id: 'finance',
    label: 'Finance',
    shortLabel: 'Finance',
    subtitle: 'GST, P&L & Cash Reconciliation',
    accentHex: PAANAGAM_BRAND_COLORS.pos,
    icon: IndianRupee,
    defaultSubTab: 'gst_reconciliation',
    allowedRoles: ['owner', 'administrator', 'manager', 'accountant'],
    subTabs: [
      { id: 'accounting_ledger', label: 'Accounting & General Ledger', description: 'Posted journals, trial balance, reconciled profitability and CSV exports' },
      { id: 'daily_expenses', label: 'Daily Operating Expenses', description: 'Approved expenses with durable funding and accounting entries' },
      { id: 'capital_assets', label: 'Capital & Fixed Assets', description: 'Recorded equity, business loans, acquisitions and asset QR labels' },
      { id: 'bank_reconciliation', label: 'Bank Reconciliation', description: 'Original UTR matching backed by canonical paise tenders and settlement journals' },
      {
        id: 'gst_reconciliation',
        label: 'GST & Cash Reconciliation',
        description: 'Restricted cash drawer balances, UPI/Card totals, and GST summary',
      },
      {
        id: 'financial_economics',
        label: 'Unit Economics & P&L',
        description: 'Contribution margins, outlet profitability, and food cost analysis',
      },
    ],
  },
  {
    id: 'recipes_sop',
    label: 'Recipes and SOP',
    shortLabel: 'Recipes',
    subtitle: 'BOM Costing, SOPs & Training',
    accentHex: PAANAGAM_BRAND_COLORS.sop,
    icon: BookOpen,
    defaultSubTab: 'bom_sop_library',
    allowedRoles: ['owner', 'administrator', 'manager', 'cashier', 'kitchen_staff', 'operator', 'viewer'],
    subTabs: [
      {
        id: 'bom_sop_library',
        label: 'Recipes, BOM & SOP Training',
        description: 'Publish recipes to auto-recalculate BOM unit costs with bilingual SOPs',
      },
      {
        id: 'menu_engineering',
        label: 'Menu Engineering',
        description: 'Profitability matrix and item velocity intelligence',
      },
      {
        id: 'new_menu_lab',
        label: 'New Menu Lab',
        description: 'R&D recipe experiments and seasonal launch costing',
      },
    ],
  },
  {
    id: 'staff_operations',
    label: 'Staff and Operations',
    shortLabel: 'Staff',
    subtitle: 'Shift Closing & Daily Ops',
    accentHex: PAANAGAM_BRAND_COLORS.sop,
    icon: UserCheck,
    defaultSubTab: 'shift_closing',
    allowedRoles: ['owner', 'administrator', 'manager', 'cashier', 'operator'],
    subTabs: [
      {
        id: 'shift_closing',
        label: 'Shift Closing & Handover',
        description: 'Blind cashier cash submission and management shift reconciliation',
      },
      {
        id: 'launch_ops',
        label: 'Operations & Task Planner',
        description: 'Daily operational checklists, launch tasks, and readiness tracker',
      },
    ],
  },
  {
    id: 'website_management',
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
        description: 'Manage Tamil/English public website (/web), live availability, and offers',
      },
      {
        id: 'public_preview',
        label: 'Live Website Preview',
        description: 'Preview the customer-facing Valayapatty Café storefront',
      },
    ],
  },
  {
    id: 'facilities_utilities',
    label: 'Facilities & Utilities',
    shortLabel: 'Facilities',
    subtitle: 'Equipment, EB, Smart Plugs, CCTV, Gas & Compliance',
    accentHex: PAANAGAM_BRAND_COLORS.sop,
    icon: Boxes,
    defaultSubTab: 'equipment_register',
    allowedRoles: ['owner', 'administrator'],
    subTabs: [
      { id: 'equipment_register', label: 'Equipment Register', description: 'Fixed-asset-linked equipment, warranty, AMC & maintenance' },
      { id: 'eb_electricity', label: 'EB Electricity', description: 'Meter readings, period-allocated bills, tariffs & alerts' },
      { id: 'smart_plugs_iot', label: 'Smart Plugs & IoT', description: 'Monitoring-only telemetry & critical equipment protection' },
      { id: 'cctv_nvr', label: 'CCTV & NVR', description: 'Camera health, POS event bookmarks & privacy-safe footfall' },
      { id: 'gas_water_utilities', label: 'Gas, Water & Utilities', description: 'Weight-based LPG cylinder tracking, water & recurring utilities' },
      { id: 'compliance_licences', label: 'Compliance & Licences', description: 'FSSAI, GST, trade licence, fire safety & renewals' },
    ],
  },
  {
    id: 'customers_loyalty',
    label: 'Customers and Loyalty',
    shortLabel: 'Loyalty',
    subtitle: 'CRM, Rewards & Win-Back',
    accentHex: PAANAGAM_BRAND_COLORS.intelligence,
    icon: Users,
    defaultSubTab: 'crm',
    allowedRoles: ['owner', 'administrator', 'manager', 'marketing_staff', 'operator'],
    subTabs: [
      {
        id: 'crm',
        label: 'Customer CRM',
        description: 'Customer directory, visit history, and consent management',
      },
      {
        id: 'loyalty',
        label: 'Personalized Loyalty',
        description: 'Automated reward tiers, points ledger, and redemption controls',
      },
      {
        id: 'win_back',
        label: 'Win-Back Campaigns',
        description: 'Inactivity detection and consented win-back recommendations',
      },
    ],
  },
  {
    id: 'marketing',
    label: 'Marketing',
    shortLabel: 'Marketing',
    subtitle: 'Meta Social, Calendar & Content',
    accentHex: '#E1306C',
    icon: Megaphone,
    defaultSubTab: 'meta_social',
    allowedRoles: ['owner', 'administrator', 'manager', 'marketing_staff', 'viewer'],
    subTabs: [
      {
        id: 'marketing_os',
        label: 'AI Marketing OS',
        description: '20-Skill Gemini Router, Brand Guardian, Transactional Outbox & 10 Make Scenarios',
      },
      {
        id: 'meta_social',
        label: 'Facebook & Instagram',
        description: 'Social performance, AI Content Studio, and Meta campaigns',
      },
      {
        id: 'content_calendar',
        label: 'Marketing Calendar',
        description: 'Scheduled posts, native calendar workflow, and approvals',
      },
      {
        id: 'meta_connections',
        label: 'Meta Connections',
        description: 'Facebook Page and Instagram Business account configuration',
      },
    ],
  },
  {
    id: 'whatsapp_communications',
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
        description: 'Live customer conversations, tags, and order intake',
      },
      {
        id: 'receipts',
        label: 'Automatic Receipts',
        description: 'Payment-triggered WhatsApp receipt status (submitted vs delivered)',
      },
      {
        id: 'whatsapp_setup',
        label: 'WhatsApp Cloud API',
        description: 'Meta WhatsApp Business API credentials and webhook status',
      },
    ],
  },
  {
    id: 'seo_geo',
    label: 'Digital Growth',
    shortLabel: 'Growth',
    subtitle: 'GBP, Reviews, Local SEO & AI',
    accentHex: '#4285F4',
    icon: Search,
    defaultSubTab: 'growth_overview',
    allowedRoles: ['owner', 'administrator', 'manager', 'marketing_staff', 'viewer'],
    subTabs: [
      {
        id: 'growth_overview',
        label: 'Growth Overview',
        description: '19 optimization disciplines and evidence availability',
      },
      {
        id: 'digital_growth',
        label: 'Digital Growth Hub',
        description: 'Unified 19-discipline Growth, Search, GEO/AEO, Voice, CRO, ORM & Retention Engine',
      },
      {
        id: 'gbp',
        label: 'Google Business Profile & Reviews',
        description: 'GBP health, Gemini sentiment analysis, and bilingual review replies',
      },
      {
        id: 'seo',
        label: 'Local SEO & Competitors',
        description: 'Local keywords, competitor intelligence, and rankings',
      },
      {
        id: 'geo',
        label: 'GEO & AI Visibility',
        description: 'AI search readiness, Schema.org JSON-LD, and crawler health',
      },
      {
        id: 'google_services',
        label: 'Google Connections',
        description: 'Google OAuth and verified Business Profile accounts',
      },
    ],
  },
  {
    id: 'automations',
    label: 'Automations',
    shortLabel: 'Auto',
    subtitle: '9 PBOS Flows & Self-Healing',
    accentHex: PAANAGAM_BRAND_COLORS.sop,
    icon: Workflow,
    defaultSubTab: 'internal_workflows',
    allowedRoles: ['owner', 'administrator', 'manager'],
    subTabs: [
      {
        id: 'internal_workflows',
        label: 'PBOS Internal Workflows',
        description: 'Live execution monitor for all 9 automatic PBOS internal workflows',
      },
      {
        id: 'active_workflows',
        label: 'Ecosystem & Bridge Flows',
        description: 'External API routing, legacy bridge monitor, and transition registry',
      },
      {
        id: 'system_diagnostics',
        label: 'Self-Healing & Diagnostics',
        description: 'Runtime health, anomaly detection, and automatic recovery',
      },
      {
        id: 'make_automation',
        label: 'Make.com Social Automation',
        description: 'Event-driven Make webhooks, 6 AM IST Gemini Post Writer, blueprints, and Free-Plan monitor',
      },
      {
        id: 'failures',
        label: 'Failed Events & Recovery',
        description: 'Retry queue and dead-letter recovery monitor',
      },
    ],
  },
  {
    id: 'settings',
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
        description: 'Paanagam Café identity, outlets, opening hours, and brand colors',
      },
      {
        id: 'firebase_migration',
        label: 'Firebase Consolidation & Migration',
        description: 'Preflight, backup, idempotent migration, reconciliation, and rollback',
      },
      {
        id: 'users_and_permissions',
        label: 'Users & 7-Role Permissions',
        description: 'Manage Owner, Administrator, Manager, Cashier, Kitchen, Marketing & Customer roles',
      },
      {
        id: 'ai_preferences',
        label: 'Gemini AI & Theme',
        description: 'Built-in Gemini configuration and Warm Ivory / Dark Walnut theme',
      },
      {
        id: 'firebase_and_security',
        label: 'Firebase & Security',
        description: 'Master Firebase project, Firestore rules, and HMAC credentials',
      },
      {
        id: 'backup_and_restore',
        label: 'Encrypted Backups',
        description: 'AES-256-GCM encrypted workspace snapshots and recovery',
      },
      {
        id: 'audit_logs',
        label: 'Audit Logs',
        description: 'Immutable administrative, migration, and security audit trail',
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
 * Paanagam Intelligence — Owner-only 10-item simplified sidebar.
 */
export const INTELLIGENCE_SIDEBAR_ITEMS: readonly WorkspaceSidebarItem[] = [
  { id: 'executive_dashboard', label: 'Overview' },
  { id: 'billing', label: 'POS' },
  { id: 'inventory_purchases', label: 'Inventory & Purchases' },
  { id: 'recipes_sop', label: 'Menu, Recipes & SOP' },
  { id: 'finance', label: 'Finance & Accounting' },
  { id: 'staff_operations', label: 'Staff & Operations' },
  { id: 'facilities_utilities', label: 'Facilities & Utilities' },
  { id: 'customers_loyalty', label: 'Customers & Loyalty' },
  { id: 'marketing', label: 'Marketing & Growth' },
  { id: 'whatsapp_communications', label: 'WhatsApp' },
  { id: 'settings', label: 'Settings' },
];

export const POS_CASHIER_SUBTABS: readonly SubTabConfig[] = [
  { id: 'pos_billing', label: 'Billing', description: 'Canonical POS billing & checkout' },
  { id: 'bills_and_receipts', label: 'Bills and receipts', description: 'Issued bills & QR/WhatsApp receipts' },
  { id: 'held_bills', label: 'Held bills', description: 'Suspended & resumed bills' },
  { id: 'my_shift', label: 'My shift', description: 'Blind cashier shift open & close' },
];

export const POS_MANAGER_SUBTABS: readonly SubTabConfig[] = [
  { id: 'pos_billing', label: 'Billing', description: 'Canonical POS billing & checkout' },
  { id: 'bills_and_refunds', label: 'Bills and refunds', description: 'Issued bills & authorized refunds' },
  { id: 'held_bills', label: 'Held bills', description: 'Suspended & resumed bills' },
  { id: 'stock_and_purchases', label: 'Stock and purchases', description: 'Outlet stock & purchase entries' },
  { id: 'pos_operating_expenses', label: 'POS operating expenses', description: 'Outlet operating expenses' },
  { id: 'shift_reconciliation', label: 'Shift reconciliation', description: 'Cashier shift reconciliation' },
];

export function resolveDefaultWorkspaceForRole(role: PbosRole | string | undefined): PbosWorkspaceId {
  return role === 'owner' ? 'intelligence' : 'pos';
}
