import { useState } from 'react';
import { Activity, AlertTriangle, IndianRupee, TrendingUp } from 'lucide-react';
import type { ModuleId } from '@shared/types/index.js';
import { ChartContainer } from '../components/ui/ChartContainer';
import { KpiCard } from '../components/ui/KpiCard';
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

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">
          <div className="mb-6 flex items-start justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-paanagam-900">{moduleTitle}</h2>
              <p className="mt-1 text-sm text-stone-600">{t.disconnectedNotice}</p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              title="Revenue (INR)"
              state={loading ? 'loading' : error ? 'error' : 'disconnected'}
              subtitle={t.noDataYet}
              icon={<IndianRupee className="h-4 w-4" />}
              errorMessage={error ?? undefined}
            />
            <KpiCard
              title="Orders / Volume"
              state={loading ? 'loading' : error ? 'error' : 'disconnected'}
              subtitle={t.noDataYet}
              icon={<TrendingUp className="h-4 w-4" />}
              errorMessage={error ?? undefined}
            />
            <KpiCard
              title="API Health"
              state={loading ? 'loading' : error ? 'error' : 'ready'}
              value={health?.status === 'ok' ? 'Healthy' : 'Offline'}
              subtitle={health ? `Phase ${health.phase}` : undefined}
              icon={<Activity className="h-4 w-4" />}
              errorMessage={error ?? undefined}
            />
            <KpiCard
              title="Integrations"
              state={loading ? 'loading' : error ? 'error' : 'ready'}
              value={readiness?.status === 'ready' ? 'Connected' : 'Degraded'}
              subtitle={
                readiness
                  ? `FB: ${readiness.dependencies.firebaseAdmin.status}`
                  : t.awaitingPipeline
              }
              icon={<AlertTriangle className="h-4 w-4" />}
              errorMessage={error ?? undefined}
            />
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <ChartContainer
              title={`${moduleTitle} — Trend`}
              subtitle={`Range: ${dateRange}`}
              state={loading ? 'loading' : error ? 'error' : 'disconnected'}
              emptyMessage={t.awaitingPipeline}
              errorMessage={error ?? undefined}
            />
            <ChartContainer
              title={t.systemStatus}
              subtitle="Genuine backend readiness"
              state={loading ? 'loading' : error ? 'error' : 'ready'}
              errorMessage={error ?? undefined}
            >
              {readiness && (
                <ul className="w-full space-y-2 text-sm text-stone-700">
                  <li className="flex justify-between border-b border-stone-200 pb-1.5">
                    <span>Firebase Admin</span>
                    <span className="font-mono text-xs">{readiness.dependencies.firebaseAdmin.status}</span>
                  </li>
                  <li className="flex justify-between border-b border-stone-200 pb-1.5">
                    <span>AIRouter</span>
                    <span className="font-mono text-xs">{readiness.dependencies.aiRouter.status}</span>
                  </li>
                  <li className="flex justify-between">
                    <span>Make EU2</span>
                    <span className="font-mono text-xs">{readiness.dependencies.makeEu2.status}</span>
                  </li>
                </ul>
              )}
            </ChartContainer>
          </div>
        </main>
      </div>
    </div>
  );
}
