import { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { AnalyticsDashboard } from '../components/AnalyticsDashboard';
import { MetaMarketingDashboard } from '../components/MetaMarketingDashboard';
import { OwnerLogin } from '../components/OwnerLogin';
import {
  Activity,
  IndianRupee,
  Percent,
  Receipt,
  RefreshCw,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { ModuleId } from '@shared/types/index.js';
import { ChartContainer } from '../components/ui/ChartContainer';
import { KpiCard } from '../components/ui/KpiCard';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Sidebar } from '../components/Sidebar';
import { TopBar } from '../components/TopBar';
import { useFoundationStatus } from '../hooks/useFoundationStatus';
import type { DateRangePreset, InterfaceLanguage } from '../i18n/translations';
import { MODULE_NAMES_TA, TRANSLATIONS } from '../i18n/translations';
import { FRONTEND_MODULE_BOUNDARIES } from '../modules';
import { fetchAuthenticatedModule } from '../services/apiClient';
import { getFirebaseClientAuth } from '../services/firebaseClient';
import { formatPaiseToInr } from '../utils/currency';

interface LiveIntegrationItem {
  id: string;
  name: string;
  configured: boolean;
  status: 'connected' | 'degraded' | 'not_configured' | 'disconnected' | 'checking' | 'on_hold' | 'excluded';
  lastVerifiedAt: string;
  lastSyncedAt: string | null;
  latencyMs: number | null;
  diagnostic: string;
  recommendedAction: string | null;
}

const CONNECTIONS_LIST = [
  { id: 'firebase', name: 'Firebase (Auth & Firestore)', note: 'Owner authentication & persistence' },
  { id: 'pos', name: 'Paanagam AI POS', note: 'baanusiv-ui/paanagam-ai-pos (read-only)' },
  { id: 'website', name: 'Paanagam Website', note: '96degree.co.in (read-only)' },
  { id: 'sop', name: 'SOP System', note: 'Preparation & hygiene checklists' },
  { id: 'meta', name: 'Meta Business', note: 'Facebook & Instagram insights' },
  { id: 'whatsapp', name: 'WhatsApp Business', note: 'Paanagam (+91 98436 77065)' },
  { id: 'gbp', name: 'Google Business Profile', note: 'Reviews, ratings & search visibility' },
  { id: 'ga4', name: 'Google Analytics 4', note: 'Website traffic & conversions' },
  { id: 'airouter', name: 'AIRouter', note: 'Consolidated AI business analysis' },
  { id: 'make_eu2', name: 'Make EU2', note: 'Authorized automation workflows' },
] as const;

export function App() {
  const [language, setLanguage] = useState<InterfaceLanguage>('en');
  const [dateRange, setDateRange] = useState<DateRangePreset>('today');
  const [activeModule, setActiveModule] = useState<ModuleId>('executive-dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [ownerToken, setOwnerToken] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [liveIntegrations, setLiveIntegrations] = useState<LiveIntegrationItem[] | null>(null);
  const [refreshingIntegrations, setRefreshingIntegrations] = useState(false);
  const [integrationsError, setIntegrationsError] = useState<string | null>(null);
  const [execSummary, setExecSummary] = useState<{
    netSalesPaise?: number | null;
    transactionCount?: number | null;
  } | null>(null);
  const [execDataState, setExecDataState] = useState<'ready' | 'disconnected'>('disconnected');

  const firebaseAuth = getFirebaseClientAuth();

  async function refreshIntegrationStatuses(token: string) {
    setRefreshingIntegrations(true);
    setIntegrationsError(null);
    try {
      const res = await fetchAuthenticatedModule<{ integrations: LiveIntegrationItem[] }>(
        '/api/v1/intelligence/integrations/status',
        token,
      );
      setLiveIntegrations(res.integrations);
    } catch (err) {
      setLiveIntegrations(null);
      setIntegrationsError(err instanceof Error ? err.message : 'Failed to load integration statuses.');
    } finally {
      setRefreshingIntegrations(false);
    }
  }

  useEffect(() => {
    if (ownerToken && activeModule === 'settings-connections') {
      void refreshIntegrationStatuses(ownerToken);
    }
    if (ownerToken && activeModule === 'executive-dashboard') {
      const rangeMap: Record<DateRangePreset, string> = {
        today: 'daily',
        '7d': 'weekly',
        '30d': 'monthly',
        month: 'monthly',
      };
      fetchAuthenticatedModule<{
        dataState?: 'ready' | 'disconnected';
        kpis?: { summary?: { netSalesPaise?: number; transactionCount?: number } };
      }>(`/api/v1/intelligence/executive?range=${rangeMap[dateRange]}`, ownerToken)
        .then((res) => {
          setExecSummary(res.kpis?.summary ?? null);
          setExecDataState(res.dataState === 'ready' ? 'ready' : 'disconnected');
        })
        .catch(() => {
          setExecSummary(null);
          setExecDataState('disconnected');
        });
    }
  }, [ownerToken, activeModule, dateRange]);

  useEffect(() => {
    if (!firebaseAuth) {
      setAuthChecked(true);
      return;
    }
    const unsub = onAuthStateChanged(firebaseAuth, async (user) => {
      if (user) {
        const token = await user.getIdToken();
        setOwnerToken(token);
      } else {
        setOwnerToken(null);
      }
      setAuthChecked(true);
    });
    return () => unsub();
  }, [firebaseAuth]);

  const { health, readiness, error, loading } = useFoundationStatus();
  const t = TRANSLATIONS[language];

  if (firebaseAuth && !authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-paanagam-50 text-sm text-stone-600">
        Verifying owner session...
      </div>
    );
  }

  if (firebaseAuth && !ownerToken) {
    return (
      <OwnerLogin
        onLoginSuccess={(token) => {
          setOwnerToken(token);
        }}
      />
    );
  }

  const currentMod =
    FRONTEND_MODULE_BOUNDARIES.find((m) => m.id === activeModule) ??
    FRONTEND_MODULE_BOUNDARIES[0];

  const moduleTitle =
    language === 'ta'
      ? MODULE_NAMES_TA[currentMod?.id ?? 'executive-dashboard'] ?? currentMod?.name ?? 'Executive Dashboard'
      : currentMod?.name ?? 'Executive Dashboard';

  const apiHealthy = loading ? null : error ? false : health?.status === 'ok';
  const cardState = loading ? 'loading' : 'disconnected';

  return (
    <div className="flex min-h-screen overflow-x-hidden bg-paanagam-50 text-stone-900">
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

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 sm:px-6">
          {/* Single Global Connection Banner */}
          {(error || readiness?.status !== 'ready') && !loading && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <span>
                {error
                  ? 'Backend API is currently unreachable. Start the server on port 4000 and retry.'
                  : t.disconnectedNotice}
              </span>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-white px-2.5 py-1 font-medium text-amber-900 hover:bg-amber-100"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry
              </button>
            </div>
          )}

          <PageHeader
            title={moduleTitle}
            subtitle={t.subtitle}
            statusTone={readiness?.status === 'ready' || execDataState === 'ready' ? 'healthy' : 'neutral'}
            statusLabel={readiness?.status === 'ready' || execDataState === 'ready' ? 'Connected' : 'Disconnected'}
            lastSyncedAt={execDataState === 'ready' ? 'Live POS' : null}
          />

          {activeModule === 'executive-dashboard' && (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
                <KpiCard
                  title="Net Sales"
                  state={loading ? 'loading' : execSummary?.netSalesPaise !== undefined && execSummary?.netSalesPaise !== null ? 'ready' : 'disconnected'}
                  value={execSummary?.netSalesPaise !== undefined && execSummary?.netSalesPaise !== null ? formatPaiseToInr(execSummary.netSalesPaise) : undefined}
                  subtitle={execSummary ? 'Live POS' : t.noDataYet}
                  icon={<IndianRupee className="h-4 w-4" />}
                />
                <KpiCard title="Gross Profit" state={cardState} subtitle={t.noDataYet} icon={<TrendingUp className="h-4 w-4" />} />
                <KpiCard title="Net Operating Profit" state={cardState} subtitle={t.noDataYet} icon={<Wallet className="h-4 w-4" />} />
                <KpiCard
                  title="Total Bills"
                  state={loading ? 'loading' : execSummary?.transactionCount !== undefined && execSummary?.transactionCount !== null ? 'ready' : 'disconnected'}
                  value={execSummary?.transactionCount !== undefined && execSummary?.transactionCount !== null ? String(execSummary.transactionCount) : undefined}
                  subtitle={execSummary ? 'Live POS' : t.noDataYet}
                  icon={<Receipt className="h-4 w-4" />}
                />
                <KpiCard title="Avg Bill Value" state={cardState} subtitle={t.noDataYet} icon={<Activity className="h-4 w-4" />} />
                <KpiCard title="Gross Margin" state={cardState} subtitle={t.noDataYet} icon={<Percent className="h-4 w-4" />} />
              </div>

              <div className="mt-5 grid gap-5 lg:grid-cols-2">
                <ChartContainer title="Revenue & Profit Trend" subtitle={`Range: ${dateRange}`} state={cardState} emptyMessage={t.awaitingPipeline} />
                <ChartContainer title="Hourly Sales Performance (05:00–20:00 IST)" subtitle={`Range: ${dateRange}`} state={cardState} emptyMessage={t.awaitingPipeline} />
              </div>

              <div className="mt-5 grid gap-5 lg:grid-cols-3">
                <ChartContainer title="Best-Selling Products" state={cardState} emptyMessage={t.awaitingPipeline} />
                <ChartContainer title="Category Performance" state={cardState} emptyMessage={t.awaitingPipeline} />
                <ChartContainer title="Payment Breakdown" state={cardState} emptyMessage={t.awaitingPipeline} />
              </div>

              <div className="mt-5 grid gap-5 lg:grid-cols-3">
                <ChartContainer title="Inventory Alerts" state={cardState} emptyMessage={t.awaitingPipeline} />
                <ChartContainer title="Operational Alerts" state={cardState} emptyMessage={t.awaitingPipeline} />
                <ChartContainer title="AI Business Recommendations" state={cardState} emptyMessage={t.awaitingPipeline} />
              </div>
            </>
          )}

          {activeModule === 'sales-intelligence' && (
            <div className="grid gap-5 lg:grid-cols-2">
              <ChartContainer title="Hourly & Peak-Hour Sales (05:00–20:00 IST)" subtitle={`Range: ${dateRange}`} state={cardState} emptyMessage={t.awaitingPipeline} />
              <ChartContainer title="Dine-In vs Takeaway Split" state={cardState} emptyMessage={t.awaitingPipeline} />
              <ChartContainer title="Payment Method Breakdown (Cash / UPI / Card)" state={cardState} emptyMessage={t.awaitingPipeline} />
              <ChartContainer title="Discounts, Refunds & Break-Even" state={cardState} emptyMessage={t.awaitingPipeline} />
            </div>
          )}

          {activeModule === 'finance-intelligence' && (
            <div className="grid gap-5 lg:grid-cols-2">
              <ChartContainer title="Profit & Margin Trends (Integer Paise)" subtitle={`Range: ${dateRange}`} state={cardState} emptyMessage={t.awaitingPipeline} />
              <ChartContainer title="Fixed vs Variable Operating Expenses" state={cardState} emptyMessage={t.awaitingPipeline} />
              <ChartContainer title="Cash & UPI Reconciliation" state={cardState} emptyMessage={t.awaitingPipeline} />
              <ChartContainer title="Budget vs Actual & Break-Even" state={cardState} emptyMessage={t.awaitingPipeline} />
            </div>
          )}

          {activeModule === 'inventory-intelligence' && (
            <div className="grid gap-5 lg:grid-cols-2">
              <ChartContainer title="Stock Coverage Days & Reorder Queue" state={cardState} emptyMessage={t.awaitingPipeline} />
              <ChartContainer title="Low-Stock & Out-of-Stock Alerts" state={cardState} emptyMessage={t.awaitingPipeline} />
              <ChartContainer title="FIFO Valuation & Supplier Purchases" state={cardState} emptyMessage={t.awaitingPipeline} />
              <ChartContainer title="Wastage & Yield Analysis" state={cardState} emptyMessage={t.awaitingPipeline} />
            </div>
          )}

          {activeModule === 'recipe-sop-intelligence' && (
            <div className="grid gap-5 lg:grid-cols-2">
              <ChartContainer title="Master Ingredient Costing & Recipe Variance" state={cardState} emptyMessage={t.awaitingPipeline} />
              <ChartContainer title="SOP Opening, Closing & Hygiene Compliance" state={cardState} emptyMessage={t.awaitingPipeline} />
            </div>
          )}

          {activeModule === 'staff-operations' && (
            <div className="grid gap-5 lg:grid-cols-2">
              <ChartContainer title="Attendance & Shift Coverage (05:00–20:00 IST)" state={cardState} emptyMessage={t.awaitingPipeline} />
              <ChartContainer title="Sales per Labour Hour & Labour Cost %" state={cardState} emptyMessage={t.awaitingPipeline} />
            </div>
          )}

          {activeModule === 'customer-intelligence' && (
            <div className="grid gap-5 lg:grid-cols-2">
              <ChartContainer title="RFM Segmentation & Repeat Purchase Rate" state={cardState} emptyMessage={t.awaitingPipeline} />
              <ChartContainer title="Customer Lifetime Value (CLV) & Win-Back Queue" state={cardState} emptyMessage={t.awaitingPipeline} />
            </div>
          )}

          {activeModule === 'digital-growth-intelligence' && <AnalyticsDashboard />}

          {activeModule === 'settings-connections' && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-xs text-stone-500">
                  Live owner-authenticated integration verification (Asia/Kolkata)
                </p>
                {ownerToken && (
                  <button
                    type="button"
                    onClick={() => void refreshIntegrationStatuses(ownerToken)}
                    disabled={refreshingIntegrations}
                    className="inline-flex items-center gap-1.5 rounded-md border border-paanagam-300 bg-white px-3 py-1.5 text-xs font-medium text-paanagam-900 hover:bg-paanagam-100 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshingIntegrations ? 'animate-spin' : ''}`} />
                    {refreshingIntegrations ? 'Refreshing...' : 'Refresh All'}
                  </button>
                )}
              </div>

              {integrationsError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {integrationsError}
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {(liveIntegrations ?? CONNECTIONS_LIST.map((c) => ({
                  id: c.id,
                  name: c.name,
                  configured: false,
                  status: 'checking' as const,
                  lastVerifiedAt: '',
                  lastSyncedAt: null,
                  latencyMs: null,
                  diagnostic: c.note,
                  recommendedAction: null,
                }))).map((conn) => {
                  const tone =
                    conn.status === 'connected'
                      ? 'healthy'
                      : conn.status === 'degraded' || conn.status === 'on_hold'
                        ? 'warning'
                        : conn.status === 'disconnected'
                          ? 'critical'
                          : 'neutral';

                  return (
                    <div key={conn.id} className="rounded-xl border border-paanagam-200 bg-white p-4 shadow-sm">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold text-paanagam-900">{conn.name}</h3>
                          <p className="mt-0.5 text-xs text-stone-500">{conn.diagnostic}</p>
                        </div>
                        <StatusBadge tone={tone} label={conn.status.replace('_', ' ')} />
                      </div>
                      <p className="mt-3 text-xs text-stone-500">
                        Last verified: {conn.lastVerifiedAt ? new Date(conn.lastVerifiedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : 'Pending'}
                      </p>
                      {conn.recommendedAction && (
                        <p className="mt-1 text-xs text-amber-800">{conn.recommendedAction}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {activeModule === 'marketing-intelligence' && (
            <MetaMarketingDashboard
              language={language}
              dateRange={dateRange}
            />
          )}

          {![
            'executive-dashboard',
            'sales-intelligence',
            'finance-intelligence',
            'inventory-intelligence',
            'recipe-sop-intelligence',
            'staff-operations',
            'customer-intelligence',
            'marketing-intelligence',
            'settings-connections',
            'digital-growth-intelligence',
          ].includes(activeModule) && (
            <div className="grid gap-5 lg:grid-cols-2">
              <ChartContainer title={`${moduleTitle} — Overview`} subtitle={`Range: ${dateRange}`} state={cardState} emptyMessage={t.awaitingPipeline} />
              <ChartContainer title={`${moduleTitle} — Insights & Actions`} state={cardState} emptyMessage={t.awaitingPipeline} />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
