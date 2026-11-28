import type { ComponentType } from 'react';
import {
  Activity,
  BarChart3,
  HeartHandshake,
  LayoutDashboard,
  MapPin,
  Megaphone,
  MessageCircle,
  Network,
  Settings,
} from 'lucide-react';

export type NavSectionId =
  | 'overview'
  | 'ecosystem'
  | 'business_analysis'
  | 'marketing'
  | 'communication'
  | 'customers_loyalty'
  | 'local_visibility'
  | 'automations'
  | 'settings';

export type MainSectionId = NavSectionId;

export interface NavSubTab {
  id: string;
  label: string;
  description: string;
  accentHex?: string;
}

export interface NavSectionDef {
  id: NavSectionId;
  label: string;
  shortLabel: string;
  subtitle: string;
  accentHex: string;
  icon: ComponentType<{ className?: string }>;
  defaultSubTab: string;
  subTabs: NavSubTab[];
}

/**
 * Paanagam Intelligence — Official Brand & Channel Colour Palette (Phase 12)
 */
export const PAANAGAM_BRAND_COLORS = {
  intelligence: '#D97706', // Amber
  pos: '#3478C9', // Blue
  website: '#26966C', // Green
  sop: '#8B65C6', // Purple
  facebook: '#1877F2', // Facebook Blue
  instagram: '#E1306C', // Instagram Pink
  whatsapp: '#25D366', // WhatsApp Green
  googleBusiness: '#4285F4', // Google Business Blue
  warmIvory: '#FFF8E7', // Background Warm Ivory
  darkWalnut: '#3E2723', // Primary Text Dark Walnut
} as const;

/**
 * Authoritative 9-section Paanagam Intelligence Navigation Hierarchy (Phase 12).
 * Every existing working module is explicitly mapped to a dedicated sub-tab with zero blank screens.
 */
export const NAV_SECTIONS: NavSectionDef[] = [
  {
    id: 'overview',
    label: 'Overview',
    shortLabel: 'Overview',
    subtitle: 'Business, Channels & Alerts',
    accentHex: PAANAGAM_BRAND_COLORS.intelligence,
    icon: LayoutDashboard,
    defaultSubTab: 'business_summary',
    subTabs: [
      {
        id: 'business_summary',
        label: 'Business Summary',
        description: 'Live POS sales, profit, GBP, Meta, WhatsApp, and Gemini recommendations',
        accentHex: PAANAGAM_BRAND_COLORS.intelligence,
      },
      {
        id: 'connection_health',
        label: 'Connection Health',
        description: 'Truthful 9-dimension health across the 4 ecosystem apps and external channels',
        accentHex: PAANAGAM_BRAND_COLORS.pos,
      },
      {
        id: 'priority_alerts',
        label: 'Priority Alerts',
        description: 'Critical operational anomalies, sync failures, and owner actions',
        accentHex: PAANAGAM_BRAND_COLORS.intelligence,
      },
    ],
  },
  {
    id: 'ecosystem',
    label: 'Ecosystem',
    shortLabel: 'Ecosystem',
    subtitle: '4-App Registry & Routing',
    accentHex: PAANAGAM_BRAND_COLORS.pos,
    icon: Network,
    defaultSubTab: 'registry',
    subTabs: [
      {
        id: 'registry',
        label: '4-App Registry',
        description: 'Intelligence (Amber), POS (Blue), Website (Green), and SOP (Purple) verification',
        accentHex: PAANAGAM_BRAND_COLORS.pos,
      },
      {
        id: 'routing_monitor',
        label: 'Stateless Routing',
        description: 'Real-time event gateway telemetry with zero duplicate payload storage',
        accentHex: PAANAGAM_BRAND_COLORS.website,
      },
      {
        id: 'device_sync',
        label: 'Device & Sync',
        description: 'Cross-device sync diagnostics and POS reconciliation controls',
        accentHex: PAANAGAM_BRAND_COLORS.sop,
      },
    ],
  },
  {
    id: 'business_analysis',
    label: 'Business Analysis',
    shortLabel: 'Analysis',
    subtitle: 'POS, P&L & Menu Lab',
    accentHex: PAANAGAM_BRAND_COLORS.pos,
    icon: BarChart3,
    defaultSubTab: 'data_intelligence',
    subTabs: [
      {
        id: 'data_intelligence',
        label: 'Data Intelligence',
        description: '18-dataset POS analytics, daily/weekly/monthly reports, and Gemini insights',
        accentHex: PAANAGAM_BRAND_COLORS.pos,
      },
      {
        id: 'financial_economics',
        label: 'Financial & Unit Economics',
        description: 'Food cost %, GST, LPG, electricity, labour, wastage, and cash/UPI reconciliation',
        accentHex: PAANAGAM_BRAND_COLORS.pos,
      },
      {
        id: 'menu_engineering',
        label: 'Menu Engineering',
        description: 'Stars, Plowhorses, Puzzles, Dogs, and recipe margin profitability',
        accentHex: PAANAGAM_BRAND_COLORS.sop,
      },
      {
        id: 'new_menu_lab',
        label: 'New Menu Lab',
        description: 'Recipe concepting, ingredient costing, and owner-approved SOP proposals',
        accentHex: PAANAGAM_BRAND_COLORS.intelligence,
      },
    ],
  },
  {
    id: 'marketing',
    label: 'Marketing',
    shortLabel: 'Marketing',
    subtitle: 'Facebook, Instagram & Content',
    accentHex: PAANAGAM_BRAND_COLORS.instagram,
    icon: Megaphone,
    defaultSubTab: 'meta_social',
    subTabs: [
      {
        id: 'meta_social',
        label: 'Facebook & Instagram',
        description: 'Live post intelligence, comment sentiment (Tamil/English/Tanglish), and Content Studio',
        accentHex: PAANAGAM_BRAND_COLORS.facebook,
      },
      {
        id: 'meta_connections',
        label: 'Meta Connections',
        description: 'Verified Facebook Page ID, Instagram Business ID, and Meta OAuth status',
        accentHex: PAANAGAM_BRAND_COLORS.instagram,
      },
      {
        id: 'content_calendar',
        label: 'Content Calendar',
        description: 'Scheduled posts, owner approval queue, and publishing audit',
        accentHex: PAANAGAM_BRAND_COLORS.intelligence,
      },
    ],
  },
  {
    id: 'communication',
    label: 'Communication',
    shortLabel: 'WhatsApp',
    subtitle: 'WhatsApp Cloud API & Receipts',
    accentHex: PAANAGAM_BRAND_COLORS.whatsapp,
    icon: MessageCircle,
    defaultSubTab: 'whatsapp_inbox',
    subTabs: [
      {
        id: 'whatsapp_inbox',
        label: 'WhatsApp Inbox',
        description: '6-intent bilingual WhatsApp router, manual takeover, and order confirmations',
        accentHex: PAANAGAM_BRAND_COLORS.whatsapp,
      },
      {
        id: 'receipts',
        label: 'Receipts & Delivery',
        description: 'Automatic POS payment receipts with independent API-submitted vs delivery tracking',
        accentHex: PAANAGAM_BRAND_COLORS.whatsapp,
      },
      {
        id: 'whatsapp_setup',
        label: 'WhatsApp Cloud API',
        description: 'WABA ID, Phone Number ID, webhook verification, and Meta Cloud API health',
        accentHex: PAANAGAM_BRAND_COLORS.whatsapp,
      },
    ],
  },
  {
    id: 'customers_loyalty',
    label: 'Customers and Loyalty',
    shortLabel: 'Loyalty',
    subtitle: 'CRM, Rewards & Win-Back',
    accentHex: PAANAGAM_BRAND_COLORS.intelligence,
    icon: HeartHandshake,
    defaultSubTab: 'crm',
    subTabs: [
      {
        id: 'crm',
        label: 'Customer CRM',
        description: 'Customer cohorts, visit streaks, consent controls, and feedback history',
        accentHex: PAANAGAM_BRAND_COLORS.intelligence,
      },
      {
        id: 'loyalty',
        label: 'Personalized Loyalty',
        description: 'Preserved points ledgers, VIP rewards, challenges, and POS/Website reward sync',
        accentHex: PAANAGAM_BRAND_COLORS.intelligence,
      },
      {
        id: 'win_back',
        label: 'Win-Back Campaigns',
        description: 'Dormant guest detection and owner-approved personalized win-back offers',
        accentHex: PAANAGAM_BRAND_COLORS.whatsapp,
      },
    ],
  },
  {
    id: 'local_visibility',
    label: 'Local Visibility',
    shortLabel: 'Local SEO',
    subtitle: 'GBP, SEO & AI Search (GEO)',
    accentHex: PAANAGAM_BRAND_COLORS.googleBusiness,
    icon: MapPin,
    defaultSubTab: 'gbp',
    subTabs: [
      {
        id: 'gbp',
        label: 'Google Business Profile',
        description: 'GBP insights, reviews intelligence, and owner-approved bilingual reply assistant',
        accentHex: PAANAGAM_BRAND_COLORS.googleBusiness,
      },
      {
        id: 'seo',
        label: 'Local SEO & Competitors',
        description: 'Search Console queries, sitemap/JSON-LD audit, local keywords, and competitor watch',
        accentHex: PAANAGAM_BRAND_COLORS.website,
      },
      {
        id: 'geo',
        label: 'GEO & AI Visibility',
        description: 'AI search readiness, entity clarity, and generative search recommendations',
        accentHex: PAANAGAM_BRAND_COLORS.googleBusiness,
      },
      {
        id: 'google_services',
        label: 'Google Connections',
        description: 'Google Business Profile OAuth, Search Console, and Drive backup status',
        accentHex: PAANAGAM_BRAND_COLORS.googleBusiness,
      },
    ],
  },
  {
    id: 'automations',
    label: 'Automations',
    shortLabel: 'Automations',
    subtitle: 'Live Flows & Self-Healing',
    accentHex: PAANAGAM_BRAND_COLORS.sop,
    icon: Activity,
    defaultSubTab: 'active_workflows',
    subTabs: [
      {
        id: 'active_workflows',
        label: 'Active Data Flows',
        description: 'Event-driven POS, Website, SOP, and WhatsApp automations without manual queues',
        accentHex: PAANAGAM_BRAND_COLORS.sop,
      },
      {
        id: 'system_diagnostics',
        label: 'Self-Healing & Diagnostics',
        description: 'Background monitor cycles, circuit breakers, and one-click recovery',
        accentHex: PAANAGAM_BRAND_COLORS.intelligence,
      },
      {
        id: 'failures',
        label: 'Failed Events & Recovery',
        description: 'Actionable delivery failures, uncertain receipt locks, and origin retry guidance',
        accentHex: PAANAGAM_BRAND_COLORS.sop,
      },
    ],
  },
  {
    id: 'settings',
    label: 'Settings',
    shortLabel: 'Settings',
    subtitle: 'Profile, AI & Backups',
    accentHex: PAANAGAM_BRAND_COLORS.darkWalnut,
    icon: Settings,
    defaultSubTab: 'business_profile',
    subTabs: [
      {
        id: 'business_profile',
        label: 'Business Profile',
        description: 'Paanagam café address, timings, brand voice, and outlet identity',
        accentHex: PAANAGAM_BRAND_COLORS.darkWalnut,
      },
      {
        id: 'ai_preferences',
        label: 'AI & Theme Preferences',
        description: 'Built-in server-side Gemini 4 Hydrogen configuration and display mode',
        accentHex: PAANAGAM_BRAND_COLORS.intelligence,
      },
      {
        id: 'users_and_permissions',
        label: 'Users & Permissions',
        description: 'Owner, manager, and operator access isolation',
        accentHex: PAANAGAM_BRAND_COLORS.darkWalnut,
      },
      {
        id: 'firebase_and_security',
        label: 'Firebase & Security',
        description: 'Named Firestore bindings, HMAC key fingerprints, and encryption posture',
        accentHex: PAANAGAM_BRAND_COLORS.pos,
      },
      {
        id: 'backup_and_restore',
        label: 'Encrypted Backups',
        description: 'AES-256-GCM encrypted backups excluding duplicate POS/Website/SOP payloads',
        accentHex: PAANAGAM_BRAND_COLORS.website,
      },
      {
        id: 'audit_logs',
        label: 'Audit Logs',
        description: 'Sanitized, secret-free governance and security audit trail',
        accentHex: PAANAGAM_BRAND_COLORS.darkWalnut,
      },
    ],
  },
];

export function getNavSection(sectionId: string): NavSectionDef {
  return NAV_SECTIONS.find((s) => s.id === sectionId) || NAV_SECTIONS[0];
}
