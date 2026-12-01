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
        id: 'falooda_pos',
        label: 'Specialty Counter POS',
        description: 'Falooda & specialty beverage counter with KOT and offline cache',
      },
      {
        id: 'held_bills',
        label: 'Held Bills',
        description: 'Manage held carts, resume customer checkout, or cancel orders',
      },
      {
        id: 'refunds',
        label: 'Refunds & Returns',
        description: 'Commercial bill refunds, stock restock/wastage handling, and reversal journals',
      },
      {
        id: 'shifts',
        label: 'Shift Management',
        description: 'Active cashier shift status, float verification, and shift handover',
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
    subtitle: 'Financial Statements, Ledger & Compliance',
    accentHex: PAANAGAM_BRAND_COLORS.pos,
    icon: IndianRupee,
    defaultSubTab: 'overview',
    allowedRoles: ['owner', 'administrator', 'manager'],
    subTabs: [
      {
        id: 'overview',
        label: 'Financial Overview',
        description: 'Executive revenue, GST collected, cash balances, and unit economics',
      },
      {
        id: 'accounts',
        label: 'Chart of Accounts',
        description: 'Master chart of accounts with real-time running ledger balances',
      },
      {
        id: 'general_ledger',
        label: 'General Ledger',
        description: 'Audited double-entry journal entries with debit and credit reconciliation',
      },
      {
        id: 'financial_statements',
        label: 'Financial Statements',
        description: 'Authoritative Trial Balance, Profit & Loss, Balance Sheet, and Cash Flow',
      },
      {
        id: 'investments',
        label: 'Investments & Capital',
        description: 'Owner equity contributions, partner capital, loans, and ROI metrics',
      },
      {
        id: 'bank_reconciliation',
        label: 'Bank Reconciliation',
        description: 'Bank statement CSV import, UTR settlement matching, PG fees, and reversal audit',
      },
      {
        id: 'gst_reports',
        label: 'GST Compliance & HSN',
        description: 'Invoice-wise GST register, HSN 2106 summary, GSTR-1 and GSTR-3B preparation',
      },
      {
        id: 'exports',
        label: 'Financial Exports',
        description: 'Statutory CSV exports for GSTR-1, Trial Balance, Expenses, and Ledger',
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
        description: 'Blind cashier denomination count, float validation, and variance calculation',
      },
      {
        id: 'petty_cash',
        label: 'Petty Cash Vouchers',
        description: 'Cashier voucher creation, receipts, and managerial approval workflows',
      },
      {
        id: 'daily_expenses',
        label: 'Daily Operating Expenses',
        description: 'Salaries, rent, electricity, marketing, and utilities expense register',
      },
      {
        id: 'shift_reconciliation',
        label: 'Shift Reconciliation',
        description: 'Management shift audit reports, WhatsApp closing dispatch, and variance history',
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
    subtitle: 'AI Marketing OS, Meta & Calendar',
    accentHex: '#E1306C',
    icon: Megaphone,
    defaultSubTab: 'marketing_os',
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
        description: 'Scheduled posts, Make.com automation workflow, and approvals',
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
    label: 'SEO and GEO',
    shortLabel: 'Growth',
    subtitle: 'Digital Growth Intelligence · 19 Disciplines',
    accentHex: '#4285F4',
    icon: Search,
    defaultSubTab: 'digital_growth',
    allowedRoles: ['owner', 'administrator', 'manager', 'marketing_staff', 'viewer'],
    subTabs: [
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
