import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  Globe,
  IndianRupee,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Workflow,
} from 'lucide-react';
import { apiRequest, type WorkspaceRole } from '../../lib/api';
import { canViewRestrictedFinancials } from '../../lib/pbos-rbac';

export type PbosHubMode =
  | 'orders_queue'
  | 'finance_gst'
  | 'website_manager'
  | 'internal_workflows'
  | 'firebase_migration';

interface PbosOperationsHubProps {
  mode: PbosHubMode;
  userRole: WorkspaceRole;
  outletId?: string;
}

export function PbosOperationsHubModule({
  mode,
  userRole,
  outletId = 'valayapatty-main',
}: PbosOperationsHubProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [overview, setOverview] = useState<any>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [finance, setFinance] = useState<any>(null);
  const [workflows, setWorkflows] = useState<any[]>([]);
  const [migrationStatus, setMigrationStatus] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);

  const canSeeFinance = canViewRestrictedFinancials(userRole);

  const loadModeData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (mode === 'website_manager') {
        const ov = await apiRequest<any>(`/api/v1/pbos/overview?outletId=${encodeURIComponent(outletId)}`);
        setOverview(ov);
      } else if (mode === 'orders_queue') {
        const res = await apiRequest<any>(`/api/v1/pbos/orders?outletId=${encodeURIComponent(outletId)}`);
        setOrders(res.orders || []);
      } else if (mode === 'finance_gst') {
        const res = await apiRequest<any>(`/api/v1/pbos/finance/summary?outletId=${encodeURIComponent(outletId)}`);
        setFinance(res);
      } else if (mode === 'internal_workflows') {
        const res = await apiRequest<any>(`/api/v1/pbos/workflows?outletId=${encodeURIComponent(outletId)}`);
        setWorkflows(res.workflows || []);
      } else if (mode === 'firebase_migration') {
        const res = await apiRequest<any>('/api/v1/pbos/migration/status');
        setMigrationStatus(res);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load PBOS operational data.');
    } finally {
      setLoading(false);
    }
  }, [mode, outletId]);

  useEffect(() => {
    void loadModeData();
  }, [loadModeData]);

  const handleOrderStatusChange = async (
    orderId: string,
    status: 'confirmed' | 'preparing' | 'ready' | 'completed' | 'cancelled'
  ) => {
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/pbos/orders/${encodeURIComponent(orderId)}/status`, {
        method: 'POST',
        body: JSON.stringify({ outletId, status }),
      });
      setNotice(`Order ${orderId} updated to ${status}.`);
      await loadModeData();
    } catch (err: any) {
      setError(err?.message || 'Unable to update order status.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMigrationPreflight = async () => {
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<any>('/api/v1/pbos/migration/preflight', { method: 'POST' });
      setMigrationStatus((prev: any) => ({ ...prev, lastPreflight: res.preflight }));
      setNotice('Live Firebase IAM preflight probe completed.');
    } catch (err: any) {
      setError(err?.message || 'Migration preflight failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-6 text-sm text-[#6B5142] dark:text-[#D4C2AD]">
        Loading Paanagam Business OS workspace...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/40 dark:border-red-900 p-4 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 dark:border-emerald-900 p-4 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* LIVE ORDERS & KDS */}
      {mode === 'orders_queue' && (
        <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#3478C9]/15 text-[#3478C9] flex items-center justify-center">
                <ShoppingBag className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                  Live Orders &amp; Kitchen Queue
                </h2>
                <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                  Website and WhatsApp orders sync customer status updates immediately.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadModeData()}
              className="px-3 py-2 text-xs rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] cursor-pointer"
            >
              Refresh Queue
            </button>
          </div>
          {orders.length === 0 ? (
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] py-6 text-center">
              No live orders yet. Orders placed via the public storefront (/web) appear here automatically.
            </p>
          ) : (
            <div className="space-y-3">
              {orders.map((order) => (
                <div
                  key={order.orderId}
                  className="p-4 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/50 dark:bg-[#1B120E] flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <span className="font-mono">{order.orderNumber}</span>
                      <span>· {order.customerName} ({order.customerPhoneMasked})</span>
                      <span className="uppercase text-[#3478C9]">{order.status}</span>
                    </div>
                    <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                      {order.items.map((i: any) => `${i.qty}× ${i.name}`).join(', ')} — ₹{order.totalInr}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['confirmed', 'preparing', 'ready', 'completed'] as const).map((nextSt) => (
                      <button
                        key={nextSt}
                        type="button"
                        disabled={submitting || order.status === nextSt}
                        onClick={() => handleOrderStatusChange(order.orderId, nextSt)}
                        className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] hover:bg-[#3478C9] hover:text-white cursor-pointer disabled:opacity-40"
                      >
                        Mark {nextSt}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* FINANCE & RESTRICTED CASH BALANCES */}
      {mode === 'finance_gst' && (
        <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#3478C9]/15 text-[#3478C9] flex items-center justify-center">
              <IndianRupee className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                Finance, GST &amp; Restricted Cash Reconciliation
              </h2>
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                Strictly enforced on backend and UI — blocked (403) for Cashiers, Kitchen, Marketing, and Customers.
              </p>
            </div>
          </div>
          {!canSeeFinance ? (
            <div className="p-4 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/40 text-xs flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 text-amber-700" />
              <span>Financial dashboards and restricted cash balances are accessible only to Owner, Administrator, or Manager roles.</span>
            </div>
          ) : finance ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1B120E]">
                <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">Confirmed Revenue</p>
                <p className="text-xl font-bold font-mono">₹{finance.analytics?.confirmedRevenueInr ?? 0}</p>
              </div>
              <div className="p-4 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1B120E]">
                <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">GST Total (CGST + SGST)</p>
                <p className="text-xl font-bold font-mono">₹{finance.gstBreakdown?.totalGstInr ?? 0}</p>
              </div>
              <div className="p-4 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1B120E]">
                <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">Expected Cash Drawer</p>
                <p className="text-xl font-bold font-mono">₹{finance.restrictedCashBalances?.expectedCashDrawerInr ?? 0}</p>
              </div>
              <div className="p-4 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1B120E]">
                <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">UPI + Card Settlements</p>
                <p className="text-xl font-bold font-mono">
                  ₹{((finance.restrictedCashBalances?.upiSettlementInr || 0) + (finance.restrictedCashBalances?.cardSettlementInr || 0)).toFixed(2)}
                </p>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* WEBSITE MANAGEMENT */}
      {mode === 'website_manager' && (
        <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#26966C]/15 text-[#26966C] flex items-center justify-center">
                <Globe className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                  Paanagam Bilingual Storefront Management
                </h2>
                <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                  Public route (/web) serves live Tamil + English menu, online ordering, offers, gallery &amp; QR receipts with zero internal data exposure.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <a
                href="/web"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#26966C] text-white"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open Public Storefront (/web)
              </a>
              <a
                href="/valayapatty-cafe"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21]"
              >
                SEO Landing (/valayapatty-cafe)
              </a>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3.5 rounded-lg bg-[#FFF8E7]/60 dark:bg-[#1B120E] border border-[#E8DEC8] dark:border-[#3E2B21]">
              <p className="text-[#6B5142] dark:text-[#D4C2AD]">Live Website Menu Items</p>
              <p className="text-lg font-bold font-mono text-[#26966C]">
                {(overview?.catalog || []).filter((c: any) => c.availableOnWebsite).length} / {(overview?.catalog || []).length}
              </p>
            </div>
            <div className="p-3.5 rounded-lg bg-[#FFF8E7]/60 dark:bg-[#1B120E] border border-[#E8DEC8] dark:border-[#3E2B21]">
              <p className="text-[#6B5142] dark:text-[#D4C2AD]">Supported Languages</p>
              <p className="text-lg font-bold">தமிழ் + English</p>
            </div>
            <div className="p-3.5 rounded-lg bg-[#FFF8E7]/60 dark:bg-[#1B120E] border border-[#E8DEC8] dark:border-[#3E2B21]">
              <p className="text-[#6B5142] dark:text-[#D4C2AD]">Internal Cost Isolation</p>
              <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400">Strictly Stripped</p>
            </div>
          </div>
        </div>
      )}

      {/* INTERNAL WORKFLOWS MONITOR */}
      {mode === 'internal_workflows' && (
        <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#8B65C6]/15 text-[#8B65C6] flex items-center justify-center">
                <Workflow className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                  PBOS Unified Internal Workflows
                </h2>
                <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                  Authorized internal service orchestration with idempotency, retry recovery, and zero cross-app HTTP hops.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadModeData()}
              className="px-3 py-2 text-xs rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] cursor-pointer"
            >
              Refresh Log
            </button>
          </div>
          {workflows.length === 0 ? (
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] py-4">
              No internal workflow executions recorded yet in this session. Place a Website order or trigger a loyalty/review workflow to see automated execution logs.
            </p>
          ) : (
            <div className="space-y-2">
              {workflows.slice(0, 25).map((wf) => (
                <div
                  key={wf.executionId}
                  className="p-3 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/50 dark:bg-[#1B120E] flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-semibold text-[#8B65C6]">{wf.workflow}</span>
                    <p className="text-[#3E2723] dark:text-[#FFF8E7]">{wf.summary}</p>
                  </div>
                  <div className="text-right text-[11px] text-[#6B5142] dark:text-[#D4C2AD] font-mono">
                    <div>{wf.status}</div>
                    <div>{new Date(wf.executedAt).toLocaleTimeString()}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* FIREBASE CONSOLIDATION & MIGRATION CONSOLE */}
      {mode === 'firebase_migration' && (
        <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#D97706]/15 text-[#D97706] flex items-center justify-center">
                <Database className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                  Firebase Consolidation &amp; Migration Console
                </h2>
                <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                  Master: gen-lang-client-0958063085 / ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7 · Source DBs remain strictly read-only.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={handleMigrationPreflight}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#D97706] text-white cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Run Live IAM Preflight Probe
            </button>
          </div>

          {migrationStatus?.lastPreflight?.targets && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {migrationStatus.lastPreflight.targets.map((t: any) => (
                <div
                  key={t.key}
                  className="p-3.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/50 dark:bg-[#1B120E] text-xs space-y-1"
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span>{t.label}</span>
                    <span className={t.accessible ? 'text-emerald-700' : 'text-red-700'}>
                      {t.accessible ? 'ACCESSIBLE' : `BLOCKED (${t.errorCode || 'IAM'})`}
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                    {t.projectId} / {t.databaseId}
                  </p>
                  {t.errorMessage && (
                    <p className="text-[11px] text-red-700 dark:text-red-300">{t.errorMessage}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
