import {
  BarChart3,
  Bell,
  Bot,
  ChefHat,
  ChevronLeft,
  ChevronRight,
  Compass,
  LayoutDashboard,
  Megaphone,
  MessageSquare,
  Package,
  Settings,
  TrendingUp,
  Users,
  Wallet,
  Workflow,
  X,
} from 'lucide-react';
import type { ModuleId } from '@shared/types/index.js';
import { BUSINESS_CONFIG } from '@shared/constants/business.js';
import type { InterfaceLanguage } from '../i18n/translations';
import { MODULE_NAMES_TA } from '../i18n/translations';
import { FRONTEND_MODULE_BOUNDARIES } from '../modules';

const MODULE_ICONS: Record<ModuleId, typeof LayoutDashboard> = {
  'executive-dashboard': LayoutDashboard,
  'sales-intelligence': TrendingUp,
  'finance-intelligence': Wallet,
  'inventory-intelligence': Package,
  'recipe-sop-intelligence': ChefHat,
  'staff-operations': Users,
  'customer-intelligence': Users,
  'marketing-intelligence': Megaphone,
  'digital-growth-intelligence': BarChart3,
  'whatsapp-crm': MessageSquare,
  'competitor-intelligence': Compass,
  'ai-business-advisor': Bot,
  'automation-centre': Workflow,
  'reports-alerts': Bell,
  'settings-connections': Settings,
};

const NAV_GROUPS: ReadonlyArray<{ label: string; ids: readonly ModuleId[] }> = [
  { label: 'Business', ids: ['executive-dashboard', 'sales-intelligence', 'finance-intelligence'] },
  { label: 'Operations', ids: ['inventory-intelligence', 'recipe-sop-intelligence', 'staff-operations'] },
  {
    label: 'Growth',
    ids: [
      'customer-intelligence',
      'marketing-intelligence',
      'digital-growth-intelligence',
      'whatsapp-crm',
      'competitor-intelligence',
    ],
  },
  { label: 'Intelligence', ids: ['ai-business-advisor', 'automation-centre', 'reports-alerts'] },
  { label: 'Administration', ids: ['settings-connections'] },
];

interface SidebarProps {
  activeModule: ModuleId;
  onSelectModule: (id: ModuleId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  language: InterfaceLanguage;
}

export function Sidebar({
  activeModule,
  onSelectModule,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  language,
}: SidebarProps) {
  const navContent = (
    <div className="flex h-full flex-col border-r border-paanagam-200 bg-white">
      <div className="flex items-center justify-between border-b border-paanagam-200 px-4 py-4">
        {!collapsed && (
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-paanagam-900">
              {BUSINESS_CONFIG.applicationName}
            </p>
            <p className="truncate text-xs text-stone-500">{BUSINESS_CONFIG.tagline}</p>
          </div>
        )}
        <button
          type="button"
          onClick={onToggleCollapse}
          className="hidden rounded-md p-1.5 text-stone-500 hover:bg-paanagam-100 hover:text-paanagam-900 lg:inline-flex"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-md p-1.5 text-stone-500 hover:bg-paanagam-100 lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-4 overflow-y-auto p-2" aria-label="Primary modules">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            {!collapsed && (
              <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                {group.label}
              </p>
            )}
            <div className="space-y-0.5">
              {group.ids.map((id) => {
                const mod = FRONTEND_MODULE_BOUNDARIES.find((m) => m.id === id);
                if (!mod) return null;
                const Icon = MODULE_ICONS[mod.id] ?? LayoutDashboard;
                const isActive = activeModule === mod.id;
                const label =
                  language === 'ta'
                    ? `${mod.number}. ${MODULE_NAMES_TA[mod.id] ?? mod.name}`
                    : `${mod.number}. ${mod.name}`;

                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => {
                      onSelectModule(mod.id);
                      onCloseMobile();
                    }}
                    title={label}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition ${
                      isActive
                        ? 'bg-paanagam-700 text-white'
                        : 'text-stone-700 hover:bg-paanagam-100 hover:text-paanagam-900'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {!collapsed && <span className="truncate">{label}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
    </div>
  );

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 w-72 transform transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        } ${collapsed ? 'lg:w-16' : 'lg:w-64'}`}
      >
        {navContent}
      </aside>
    </>
  );
}
