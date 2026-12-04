import { useState } from 'react';
import {
  Activity,
  IndianRupee,
  Percent,
  Receipt,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { ModuleId } from '@shared/types/index.js';
import { ChartContainer } from '../components/ui/ChartContainer';
import { KpiCard } from '../components/ui/KpiCard';
import { PageHeader } from '../components/ui/PageHeader';
import { Sidebar } from '../components/Sidebar';
import { TopBar } from '../components/TopBar';
import { useFoundationStatus } from '../hooks/useFoundationStatus';
import type { DateRangePreset, InterfaceLanguage } from '../i18n/translations';
import { MODULE_NAMES_TA, TRANSLATIONS } from '../i18n/translations';
import { FRONTEND_MODULE_BOUNDARIES } from '../modules';

export function App() {
  const [language, setLanguage] = useState<InterfaceLanguage>('en');
  const [dateRange, setDateRange] = useState<DateRangePreset>('today');
  const [activeModule, setActiveModule] = useState<ModuleId>('executive-dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const { health, readiness, error, loading } = useFoundationStatus();
  const t = TRANSLATIONS[language];

  const currentMod =
    FRONTEND_MODULE_BOUNDARIES.find((m) => m.id === activeModule) ??
    FRONTEND_MODULE_BOUNDARIES[0];

  const moduleTitle =
    language === 'ta'
      ? MODULE_NAMES_TA[currentMod?.id ?? 'executive-dashboard'] ?? currentMod?.name ?? 'Executive Dashboard'
      : currentMod?.name ?? 'Executive Dashboard';

  const apiHealthy = loading ? null : error ? false : health?.status === 'ok';
  const kpiState = loading ? 'loading' : error ? 'error' : 'disconnected';

  return (
    <div className="flex min-h-screen bg-paanagam-50 text-stone-900">
      <Sidebar
        activeModule={activeModule}
        onSelectModule={setActiveModule}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        language={language}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          title={t.appTitle}
          language={language}
          onToggleLanguage={setLanguage}
          dateRange={dateRange}
          onChangeDateRange={setDateRange}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          apiHealthy={apiHealthy}
        />

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
          <PageHeader
            title={moduleTitle}
            subtitle={t.disconnectedNotice}
            statusTone={readiness?.status === 'ready' ? 'healthy' : 'neutral'}
            statusLabel={readiness?.status === 'ready' ? 'Connected' : 'Disconnected'}
            lastSyncedAt={null}
          />

          {/* Row 1: 6 Core Executive KPIs */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <KpiCard title="Net Sales" state={kpiState} subtitle={t.noDataYet} icon={<IndianRupee className="h-4 w-4" />} errorMessage={error ?? undefined} />
            <KpiCard title="Gross Profit" state={kpiState} subtitle={t.noDataYet} icon={<TrendingUp className="h-4 w-4" />} errorMessage={error ?? undefined} />
            <KpiCard title="Net Operating Profit" state={kpiState} subtitle={t.noDataYet} icon={<Wallet className="h-4 w-4" />} errorMessage={error ?? undefined} />
            <KpiCard title="Total Bills" state={kpiState} subtitle={t.noDataYet} icon={<Receipt className="h-4 w-4" />} errorMessage={error ?? undefined} />
            <KpiCard title="Avg Bill Value" state={kpiState} subtitle={t.noDataYet} icon={<Activity className="h-4 w-4" />} errorMessage={error ?? undefined} />
            <KpiCard title="Gross Margin" state={kpiState} subtitle={t.noDataYet} icon={<Percent className="h-4 w-4" />} errorMessage={error ?? undefined} />
          </div>

          {/* Row 2: Revenue & Profit Trend + Hourly Sales */}
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <ChartContainer
              title="Revenue & Profit Trend"
              subtitle={`Range: ${dateRange}`}
              state={kpiState}
              emptyMessage={t.awaitingPipeline}
              errorMessage={error ?? undefined}
            />
            <ChartContainer
              title="Hourly Sales Performance (05:00–20:00 IST)"
              subtitle={`Range: ${dateRange}`}
              state={kpiState}
              emptyMessage={t.awaitingPipeline}
              errorMessage={error ?? undefined}
            />
          </div>

          {/* Row 3: Best-Selling Products, Category Performance, Payment Breakdown */}
          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            <ChartContainer title="Best-Selling Products" state={kpiState} emptyMessage={t.awaitingPipeline} />
            <ChartContainer title="Category Performance" state={kpiState} emptyMessage={t.awaitingPipeline} />
            <ChartContainer title="Payment Breakdown" state={kpiState} emptyMessage={t.awaitingPipeline} />
          </div>

          {/* Row 4: Inventory Alerts, Operational Alerts, AI Recommendations */}
          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            <ChartContainer title="Inventory Alerts" state={kpiState} emptyMessage={t.awaitingPipeline} />
            <ChartContainer title="Operational Alerts" state={kpiState} emptyMessage={t.awaitingPipeline} />
            <ChartContainer title="AI Business Recommendations" state={kpiState} emptyMessage={t.awaitingPipeline} />
          </div>
        </main>
      </div>
    </div>
  );
}
