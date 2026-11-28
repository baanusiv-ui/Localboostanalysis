import {
  BarChart3,
  LayoutDashboard,
  Megaphone,
  Network,
  Settings,
} from 'lucide-react';

export type MainSectionId =
  | 'overview'
  | 'marketing'
  | 'analysis'
  | 'connectivity'
  | 'settings'
  | 'ecosystem'
  | 'communication'
  | 'customers'
  | 'local_visibility'
  | 'automations';

export interface SubTabDef {
  id: string;
  label: string;
  keywords: string[];
}

export interface MainSectionDef {
  id: MainSectionId;
  label: string;
  subtitle: string;
  icon: typeof LayoutDashboard;
  subTabs: SubTabDef[];
}

/**
 * Permanent 5-tab Paanagam Intelligence navigation hierarchy.
 */
export const NAV_SECTIONS: MainSectionDef[] = [
  {
    id: 'overview',
    label: 'Overview',
    subtitle: 'POS Performance, GBP, Meta, WhatsApp & Gemini Recommendations',
    icon: LayoutDashboard,
    subTabs: [
      { id: 'business_summary', label: 'Business summary', keywords: ['home', 'kpi', 'dashboard', 'briefing', 'sales'] },
      { id: 'connection_health', label: 'Connection health', keywords: ['firebase', 'pos', 'website', 'sop', 'status'] },
      { id: 'priority_alerts', label: 'Priority alerts', keywords: ['warnings', 'errors', 'action', 'notifications'] },
    ],
  },
  {
    id: 'marketing',
    label: 'Marketing',
    subtitle: 'GEO, SEO, GMB, Meta, WhatsApp, Loyalty & Content Calendar',
    icon: Megaphone,
    subTabs: [
      { id: 'geo', label: 'GEO', keywords: ['ai search', 'aeo', 'citations', 'schema', 'local visibility'] },
      { id: 'seo', label: 'SEO', keywords: ['search console', 'keywords', 'audit', 'indexing', 'ai seo'] },
      { id: 'gmb', label: 'GMB', keywords: ['google business profile', 'products', 'services', 'reviews'] },
      { id: 'meta', label: 'Meta', keywords: ['facebook', 'instagram', 'campaigns', 'publishing'] },
      { id: 'whatsapp_marketing', label: 'WhatsApp', keywords: ['inbox', 'orders', 'receipts', 'templates', 'automated replies'] },
      { id: 'loyalty_crm', label: 'Loyalty and CRM', keywords: ['rewards', 'segmentation', 'streaks', 'vip', 'win-back'] },
      { id: 'content_calendar', label: 'Content calendar', keywords: ['scheduled', 'published', 'media library', 'calendar'] },
    ],
  },
  {
    id: 'analysis',
    label: 'Analysis',
    subtitle: 'Menu Engineering, New Menu Lab & Data Intelligence',
    icon: BarChart3,
    subTabs: [
      { id: 'menu_engineering', label: 'Menu engineering', keywords: ['stars', 'plowhorses', 'puzzles', 'dogs', 'margin'] },
      { id: 'new_menu_lab', label: 'New menu lab', keywords: ['gemini', 'recipes', 'bom', 'trial', 'approval'] },
      { id: 'data_intelligence', label: 'Data intelligence', keywords: ['analytics', 'sales', 'trends', 'forecasting'] },
      { id: 'financial_economics', label: 'Financial economics', keywords: ['unit economics', 'costs', 'food cost', 'profit'] },
    ],
  },
  {
    id: 'connectivity',
    label: 'Connectivity',
    subtitle: 'Ecosystem (POS, Website, SOP), Google, Meta, WhatsApp & Diagnostics',
    icon: Network,
    subTabs: [
      { id: 'ecosystem', label: 'Ecosystem', keywords: ['intelligence', 'pos', 'website', 'sop', 'routing'] },
      { id: 'google_services', label: 'Google services', keywords: ['oauth', 'gmb', 'search console'] },
      { id: 'meta_services', label: 'Meta services', keywords: ['facebook page', 'instagram business', 'token vault'] },
      { id: 'whatsapp_services', label: 'WhatsApp', keywords: ['waba', 'phone number id', 'webhook'] },
      { id: 'device_sync', label: 'Device synchronization', keywords: ['android', 'windows', 'sync cursor'] },
      { id: 'system_diagnostics', label: 'System diagnostics', keywords: ['health', 'latency', 'logs', 'api diagnostics'] },
    ],
  },
  {
    id: 'settings',
    label: 'Settings',
    subtitle: 'Profile, AI Preferences, Users, Firebase & Backups',
    icon: Settings,
    subTabs: [
      { id: 'business_profile', label: 'Business profile', keywords: ['nap', 'address', 'phone', 'hours', 'logo'] },
      { id: 'ai_preferences', label: 'AI preferences', keywords: ['gemini', 'provider', 'model', 'quota', 'advanced'] },
      { id: 'users_and_permissions', label: 'Users and permissions', keywords: ['owner', 'roles', 'login', 'audit'] },
      { id: 'firebase_and_security', label: 'Firebase and security', keywords: ['firebase', 'database', 'security', 'rules'] },
      { id: 'backup_and_restore', label: 'Backup and restore', keywords: ['encrypted', 'aes-256', 'google drive'] },
      { id: 'audit_logs', label: 'Audit logs', keywords: ['security events', 'admin changes', 'history'] },
    ],
  },
];

export const ECOSYSTEM_APP_COLORS = {
  intelligence: { hex: '#D97706', label: 'Amber Orange' },
  pos: { hex: '#3478C9', label: 'Blue' },
  website: { hex: '#26966C', label: 'Green' },
  sop: { hex: '#8B65C6', label: 'Purple' },
} as const;
