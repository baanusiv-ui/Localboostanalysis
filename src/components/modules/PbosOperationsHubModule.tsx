import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Boxes,
  CheckCircle2,
  CloudOff,
  Database,
  ExternalLink,
  Globe,
  IndianRupee,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  UserCheck,
  Workflow,
} from 'lucide-react';
import { apiRequest, type WorkspaceRole } from '../../lib/api';
import { canViewRestrictedFinancials } from '../../lib/pbos-rbac';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';
import { auth } from '../../lib/firebase';
import { EncryptedOfflineBillQueue, isRetryableBillingError, type OfflineSyncAcknowledgment } from '../../lib/pbos-offline-queue';

export type PbosHubMode =
  | 'billing_pos'
  | 'orders_queue'
  | 'inventory_fifo'
  | 'finance_gst'
  | 'recipes_bom_sop'
  | 'staff_shifts'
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
  const [bills, setBills] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [inventory, setInventory] = useState<any[]>([]);
  const [procurementAlerts, setProcurementAlerts] = useState<any[]>([]);
  const [recipes, setRecipes] = useState<any[]>([]);
  const [finance, setFinance] = useState<any>(null);
  const [workflows, setWorkflows] = useState<any[]>([]);
  const [migrationStatus, setMigrationStatus] = useState<any>(null);

  // Interactive form states
  const [cart, setCart] = useState<Record<string, number>>({});
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [paymentMode, setPaymentMode] = useState<'upi' | 'cash' | 'card' | 'split'>('upi');
  const [whatsappOptIn, setWhatsappOptIn] = useState(false);
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<any[]>([]);
  const userId = auth.currentUser?.uid;
  const offlineVault = useMemo(() => userId ? new EncryptedOfflineBillQueue(userId, outletId) : null, [userId, outletId]);
  const [queueReady, setQueueReady] = useState(false);
  const [lastBill, setLastBill] = useState<any>(null);
  const [declaredCash, setDeclaredCash] = useState('');
  const [shiftResponse, setShiftResponse] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);

  const canSeeFinance = canViewRestrictedFinancials(userRole);

  useEffect(() => {
    let active = true;
    setQueueReady(false);
    setOfflineQueue([]);
    if (!offlineVault) return;
    void offlineVault.list().then((items) => {
      if (active) { setOfflineQueue(items); setQueueReady(true); }
    }).catch((err) => { if (active) setError(`Offline recovery unavailable: ${err.message}. Existing records have been retained.`); });
    // Legacy plaintext records have no trustworthy user/outlet ownership. Preserve for admin review.
    try {
      if (localStorage.getItem('pbos_offline_pos_bills_v1')) {
        setNotice('Legacy offline bills require administrator review before encrypted import. They have been retained.');
      }
    } catch { setNotice('Legacy offline storage could not be inspected. Contact your administrator before clearing browser data.'); }
    return () => { active = false; };
  }, [offlineVault]);

  const loadModeData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const ov = await apiRequest<any>(`/api/v1/pbos/overview?outletId=${encodeURIComponent(outletId)}`);
      setOverview(ov);

      if (mode === 'billing_pos') {
        const res = await apiRequest<any>(`/api/v1/pbos/bills?outletId=${encodeURIComponent(outletId)}`);
        setBills(res.bills || []);
      } else if (mode === 'orders_queue') {
        const res = await apiRequest<any>(`/api/v1/pbos/orders?outletId=${encodeURIComponent(outletId)}`);
        setOrders(res.orders || []);
      } else if (mode === 'inventory_fifo') {
        const res = await apiRequest<any>(`/api/v1/pbos/inventory?outletId=${encodeURIComponent(outletId)}`);
        setInventory(res.inventory || []);
        setProcurementAlerts(res.procurementAlerts || []);
      } else if (mode === 'recipes_bom_sop') {
        const res = await apiRequest<any>(`/api/v1/pbos/recipes?outletId=${encodeURIComponent(outletId)}`);
        setRecipes(res.recipes || []);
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

  const handleCreateBill = async () => {
    if (!offlineVault || !queueReady) {
      setError('Encrypted recovery storage must be available before recording a bill.');
      return;
    }
    const items = Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([sku, qty]) => ({ sku, qty }));
    if (items.length === 0) {
      setError('Select at least one menu item to create a bill.');
      return;
    }

    const idempotencyKey = `pos-${outletId}-${crypto.randomUUID()}`;
    const payload = {
      outletId,
      sourceChannel: navigator.onLine ? 'pos_counter' : 'pos_offline',
      paymentMode,
      paymentStatus: paymentConfirmed ? 'confirmed' as const : 'pending' as const,
      customerName: customerName.trim() || 'Walk-in Guest',
      customerPhone: customerPhone.trim(),
      whatsappOptIn,
      items,
      idempotencyKey,
      offlineCreatedAt: navigator.onLine ? null : new Date().toISOString(),
    };

    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      // Capture before sending, including online requests: a crash after a server commit
      // must replay the same key rather than charge the customer a second time.
      await offlineVault.enqueue(payload);
      setOfflineQueue(await offlineVault.list());
      setCart({});
      setCustomerName('');
      setCustomerPhone('');
      setPaymentConfirmed(false);
      setWhatsappOptIn(false);
      if (!navigator.onLine) {
        setNotice('Bill saved in encrypted device storage. Payment will be reconciled when online.');
        return;
      }
      const res = await apiRequest<any>('/api/v1/pbos/bills', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!res.bill?.billId || res.bill.idempotencyKey !== idempotencyKey || res.bill.outletId !== outletId) {
        throw new Error('Missing durable bill acknowledgment; recovery record retained.');
      }
      await offlineVault.acknowledge([{ idempotencyKey, status: res.duplicate ? 'duplicate' : 'committed', billId: res.bill.billId }], [idempotencyKey]);
      setOfflineQueue(await offlineVault.list());
      setLastBill(res.bill);
      setCart({});
      setCustomerName('');
      setCustomerPhone('');
      setNotice(
        `Bill ${res.bill.billNumber} saved (₹${res.bill.grandTotalInr}); payment ${res.bill.paymentStatus}.`
      );
      await loadModeData();
    } catch (err: any) {
      try {
        if (!isRetryableBillingError(err) && Number(err?.status) >= 400 && Number(err?.status) < 500) {
          await offlineVault.acknowledge([{ idempotencyKey, status: 'rejected' }], [idempotencyKey]);
        }
        setOfflineQueue(await offlineVault.list());
      } catch (storageError: any) {
        setQueueReady(false);
        setError(`${err?.message || 'Billing failed'}. Recovery storage also failed: ${storageError?.message}. Retain this device and contact your administrator.`);
        return;
      }
      setError(`${err?.message || 'Billing failed'}. Check encrypted recovery before creating this bill again.`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSyncOfflineQueue = async () => {
    if (!offlineVault || !queueReady) return;
    setSubmitting(true);
    setError(null);
    try {
      const batch = (await offlineVault.list()).filter((bill) => !bill.syncBlocked).slice(0, 100);
      if (!batch.length) { setNotice('Retained bills require administrator review; automatic retry is blocked.'); return; }
      const res = await apiRequest<any>('/api/v1/pbos/bills/offline-sync', {
        method: 'POST',
        body: JSON.stringify({ outletId, offlineBills: batch }),
      });
      if (!Array.isArray(res.acknowledgments)) throw new Error('Server did not acknowledge individual bills; queue retained.');
      await offlineVault.acknowledge(res.acknowledgments as OfflineSyncAcknowledgment[], batch.map((b) => b.idempotencyKey));
      const remaining = await offlineVault.list();
      setOfflineQueue(remaining);
      setNotice(
        `Synced ${res.syncedCount} bill(s); ${res.duplicateSkippedCount} duplicate(s) prevented; ${remaining.length} retained, including ${remaining.filter((b) => b.syncBlocked).length} requiring review.`
      );
      await loadModeData();
    } catch (err: any) {
      setError(err?.message || 'Offline sync failed — queue retained safely.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOrderStatusChange = async (
    orderId: string,
    status: 'confirmed' | 'preparing' | 'ready' | 'completed' | 'cancelled'
  ) => {
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/pbos/orders/${encodeURIComponent(orderId)}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      setNotice(`Order updated to '${status}' — customer live status synced immediately.`);
      await loadModeData();
    } catch (err: any) {
      setError(err?.message || 'Unable to update order status.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdjustInventory = async (ingredientCode: string, quantityDelta: number) => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<any>('/api/v1/pbos/inventory/adjust', {
        method: 'POST',
        body: JSON.stringify({ outletId, ingredientCode, quantityDelta }),
      });
      setNotice(
        res.procurementAlert?.status === 'active'
          ? `Procurement Manager Alert: ${res.procurementAlert.ingredientName} (${res.procurementAlert.currentQuantity} ${res.procurementAlert.unit}) is below safety threshold (${res.procurementAlert.safetyThreshold} ${res.procurementAlert.unit}).`
          : res.workflowLog?.summary || 'Inventory updated and Website availability synced.'
      );
      await loadModeData();
    } catch (err: any) {
      setError(err?.message || 'Inventory update failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcknowledgeProcurementAlert = async (alertId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/pbos/inventory/procurement-alerts/${encodeURIComponent(alertId)}/acknowledge`, {
        method: 'POST',
        body: JSON.stringify({ outletId }),
      });
      setNotice('Procurement reorder alert acknowledged by manager.');
      await loadModeData();
    } catch (err: any) {
      setError(err?.message || 'Failed to acknowledge procurement alert.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRepublishRecipe = async (recipe: any) => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<any>('/api/v1/pbos/recipes/publish', {
        method: 'POST',
        body: JSON.stringify({
          outletId,
          sku: recipe.sku,
          bomIngredients: recipe.bomIngredients,
        }),
      });
      setNotice(res.workflowLog?.summary || 'Recipe published and BOM cost recalculated.');
      await loadModeData();
    } catch (err: any) {
      setError(err?.message || 'Recipe publish failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleShiftClose = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<any>('/api/v1/pbos/shifts/close', {
        method: 'POST',
        body: JSON.stringify({ outletId, declaredCashInr: Number(declaredCash || 0) }),
      });
      setShiftResponse(res);
      setDeclaredCash('');
      setNotice(
        res.blindSubmission
          ? res.message
          : `Shift ${res.shiftClosing?.shiftId} reconciled (Variance: ₹${res.shiftClosing?.varianceInr}).`
      );
    } catch (err: any) {
      setError(err?.message || 'Shift closing failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMigrationPreflight = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<any>('/api/v1/pbos/migration/preflight', { method: 'POST' });
      setMigrationStatus((prev: any) => ({ ...(prev || {}), lastPreflight: res.report }));
      setNotice(
        res.report?.allAccessible
          ? 'All 4 Firebase databases verified accessible.'
          : 'Preflight completed — review IAM permission status below before running live migration.'
      );
    } catch (err: any) {
      setError(err?.message || 'Migration preflight failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !overview) {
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

      {/* MODE 1: POS BILLING, BILL QR & OFFLINE SYNC */}
      {mode === 'billing_pos' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#3478C9]/15 text-[#3478C9] flex items-center justify-center">
                <Receipt className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                  PBOS POS Counter Billing &amp; Bill QR
                </h2>
                <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                  GST billing, automatic WhatsApp receipts, privacy-protected Bill QR, and offline recovery.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {offlineQueue.length > 0 && (
                <button
                  type="button"
                  onClick={handleSyncOfflineQueue}
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-amber-600 text-white cursor-pointer"
                >
                  <CloudOff className="w-3.5 h-3.5" />
                  Sync {offlineQueue.length} Offline Bill(s)
                </button>
              )}
              <button
                type="button"
                onClick={() => void loadModeData()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3E2723] dark:text-[#FFF8E7] cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#3E2723] dark:text-[#FFF8E7]">
                Active Menu Items (Live Inventory Availability)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(overview?.catalog || []).map((item: any) => {
                  const qty = cart[item.sku] || 0;
                  const soldOut = item.availability === 'sold_out';
                  return (
                    <div
                      key={item.sku}
                      className={`p-3 rounded-lg border ${
                        soldOut
                          ? 'border-red-200 bg-red-50/40 dark:border-red-900/50 opacity-65'
                          : 'border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/60 dark:bg-[#1B120E]'
                      } flex items-center justify-between gap-2`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#3E2723] dark:text-[#FFF8E7] truncate">
                          {item.name}
                        </p>
                        <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD] truncate">
                          {item.tamilName} · ₹{item.priceInr}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={qty <= 0}
                          onClick={() => setCart((c) => ({ ...c, [item.sku]: Math.max(0, (c[item.sku] || 0) - 1) }))}
                          className="w-7 h-7 rounded bg-white dark:bg-[#2C1E17] border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-bold cursor-pointer disabled:opacity-40"
                        >
                          -
                        </button>
                        <span className="w-6 text-center text-xs font-mono font-semibold">{qty}</span>
                        <button
                          type="button"
                          disabled={soldOut}
                          onClick={() => setCart((c) => ({ ...c, [item.sku]: (c[item.sku] || 0) + 1 }))}
                          className="w-7 h-7 rounded bg-[#3478C9] text-white text-xs font-bold cursor-pointer disabled:opacity-40"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
              <h3 className="text-sm font-semibold text-[#3E2723] dark:text-[#FFF8E7]">
                Bill Checkout &amp; Receipt Dispatch
              </h3>
              <div className="space-y-2.5">
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Customer name (optional)"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/50 dark:bg-[#1B120E]"
                />
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="Mobile for WhatsApp receipt & loyalty"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/50 dark:bg-[#1B120E]"
                />
                <select
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value as any)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/50 dark:bg-[#1B120E]"
                >
                  <option value="upi">UPI Payment</option>
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                  <option value="split">Split (UPI + Cash)</option>
                </select>
                <label className="flex items-center gap-2 text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                  <input type="checkbox" checked={paymentConfirmed} onChange={(e) => setPaymentConfirmed(e.target.checked)} />
                  Payment verified as received (otherwise save as pending)
                </label>
                <label className="flex items-center gap-2 text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                  <input
                    type="checkbox"
                    checked={whatsappOptIn}
                    onChange={(e) => setWhatsappOptIn(e.target.checked)}
                  />
                  Customer opted in for automatic WhatsApp receipt
                </label>
              </div>
              <button
                type="button"
                disabled={submitting || !queueReady}
                onClick={handleCreateBill}
                className="w-full py-2.5 px-4 rounded-lg bg-[#3478C9] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Processing Bill...' : paymentConfirmed ? 'Record Verified Payment & Issue Receipt' : 'Save Bill — Payment Pending'}
              </button>

              {lastBill && (
                <div className="p-3 rounded-lg bg-[#FFF8E7] dark:bg-[#1B120E] border border-[#E8DEC8] dark:border-[#3E2B21] space-y-2 text-xs">
                  <div className="flex items-center justify-between font-semibold">
                    <span>{lastBill.billNumber}</span>
                    <span>₹{lastBill.grandTotalInr}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={lastBill.receiptQrPath}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#3478C9] underline"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      Open Bill QR Receipt
                    </a>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1 text-[#3E2723] dark:text-[#FFF8E7] underline ml-auto cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {bills.length > 0 && (
            <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#3E2723] dark:text-[#FFF8E7]">
                Recent PBOS Bills ({bills.length})
              </h3>
              <ResponsiveTableContainer>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#E8DEC8] dark:border-[#3E2B21] text-left text-[#6B5142] dark:text-[#D4C2AD]">
                      <th className="py-2 pr-3">Bill #</th>
                      <th className="py-2 pr-3">Channel</th>
                      <th className="py-2 pr-3">Mode</th>
                      <th className="py-2 pr-3">Total (incl. GST)</th>
                      <th className="py-2 pr-3">WhatsApp Receipt</th>
                      <th className="py-2">QR Receipt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bills.slice(0, 12).map((b) => (
                      <tr key={b.billId} className="border-b border-[#E8DEC8]/60 dark:border-[#3E2B21]/60">
                        <td className="py-2 pr-3 font-mono font-medium">{b.billNumber}</td>
                        <td className="py-2 pr-3">{b.sourceChannel}</td>
                        <td className="py-2 pr-3 uppercase">{b.paymentMode}</td>
                        <td className="py-2 pr-3 font-semibold">₹{b.grandTotalInr}</td>
                        <td className="py-2 pr-3">{b.whatsappReceiptStatus}</td>
                        <td className="py-2">
                          <a href={b.receiptQrPath} className="text-[#3478C9] underline">
                            View QR
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ResponsiveTableContainer>
            </div>
          )}
        </div>
      )}

      {/* MODE 2: LIVE ORDERS & KDS */}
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
                  Website orders automatically create linked POS orders; status updates sync to customers immediately.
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

      {/* MODE 3: FIFO INVENTORY & EXPIRY */}
      {mode === 'inventory_fifo' && (
        <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#3478C9]/15 text-[#3478C9] flex items-center justify-center">
              <Boxes className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                FIFO Inventory, Expiry &amp; Website Stock Sync
              </h2>
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                Every stock adjustment automatically updates affected menu item availability on the live Website.
              </p>
            </div>
          </div>
          {procurementAlerts.filter((a) => a.status !== 'resolved').length > 0 && (
            <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/30 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
                  <span>
                    Automated Procurement Manager Reorder Alerts (
                    {procurementAlerts.filter((a) => a.status !== 'resolved').length})
                  </span>
                </div>
                <span className="text-[11px] font-mono text-amber-800 dark:text-amber-300">
                  Notify Role: Procurement Manager
                </span>
              </div>
              <div className="space-y-2">
                {procurementAlerts
                  .filter((a) => a.status !== 'resolved')
                  .map((alert) => (
                    <div
                      key={alert.alertId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 dark:border-amber-800/60 bg-white dark:bg-[#221712] px-3 py-2 text-xs"
                    >
                      <div className="space-y-0.5">
                        <p className="font-semibold text-[#3E2723] dark:text-[#FFF8E7]">
                          {alert.ingredientName} ({alert.ingredientCode}) — {alert.currentQuantity}{' '}
                          {alert.unit} remaining
                        </p>
                        <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD] font-mono">
                          Safety Threshold: {alert.safetyThreshold} {alert.unit} · Suggested Reorder:{' '}
                          {alert.suggestedReorderQty} {alert.unit} · Trigger: {alert.triggerSource}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {alert.status === 'acknowledged' ? (
                          <span className="px-2 py-1 rounded bg-emerald-100 text-emerald-800 text-[11px] font-medium">
                            Acknowledged
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleAcknowledgeProcurementAlert(alert.alertId)}
                            className="px-2.5 py-1 rounded bg-[#3E2723] text-[#FFF8E7] text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Acknowledge Reorder
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {inventory.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/40 dark:bg-[#1B120E] p-6 text-center space-y-3">
              <p className="text-sm font-medium text-[#3E2723] dark:text-[#FFF8E7]">
                No FIFO inventory batches recorded for this outlet yet.
              </p>
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] max-w-md mx-auto">
                Record your first purchase lot or import outlet inventory to track FIFO expiry dates, safety reorder alerts, and live website stock sync.
              </p>
              <button
                type="button"
                onClick={() => void loadModeData()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-[#3E2723] dark:text-[#FFF8E7] cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh Inventory
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {inventory.map((batch) => (
                <div
                  key={batch.ingredientCode}
                  className="p-4 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/50 dark:bg-[#1B120E] space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#3E2723] dark:text-[#FFF8E7]">
                        {batch.ingredientName}
                      </p>
                      <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD] font-mono">
                        {batch.ingredientCode} · Reorder &le; {batch.reorderThreshold} {batch.unit} · Safety &le;{' '}
                        {batch.safetyThreshold ?? Math.round(batch.reorderThreshold * 1.25 * 100) / 100}{' '}
                        {batch.unit}
                      </p>
                    </div>
                    <span className="text-sm font-bold font-mono text-[#3478C9]">
                      {batch.totalQuantity} {batch.unit}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                    Active FIFO Lots: {(Array.isArray(batch.lots) ? batch.lots : []).map((l: any) => `${l.lotId} (${l.quantity}${batch.unit}, exp ${l.expiryDate})`).join(' · ') || 'None'}
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleAdjustInventory(batch.ingredientCode, 5)}
                      className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg bg-[#26966C] text-white cursor-pointer"
                    >
                      +5 {batch.unit} Purchase Lot
                    </button>
                    <button
                      type="button"
                      disabled={submitting || batch.totalQuantity <= 0}
                      onClick={() => handleAdjustInventory(batch.ingredientCode, -2)}
                      className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] cursor-pointer disabled:opacity-40"
                    >
                      -2 {batch.unit} FIFO Usage
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODE 4: FINANCE & RESTRICTED CASH BALANCES */}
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

      {/* MODE 5: RECIPES, BOM COSTING & SOP */}
      {mode === 'recipes_bom_sop' && (
        <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#8B65C6]/15 text-[#8B65C6] flex items-center justify-center">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                Approved Recipes, BOM Costing &amp; Bilingual SOP Library
              </h2>
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                Publishing any recipe version automatically updates approved BOM and recalculates product unit costs.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {recipes.map((rcp) => (
              <div
                key={rcp.recipeId}
                className="p-4 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/50 dark:bg-[#1B120E] space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-[#3E2723] dark:text-[#FFF8E7]">
                      {rcp.productName} <span className="text-[11px] font-mono text-[#8B65C6]">v{rcp.version}</span>
                    </p>
                    <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">{rcp.tamilName}</p>
                  </div>
                  {canSeeFinance && (
                    <div className="text-right text-xs font-mono">
                      <p className="font-semibold">Cost ₹{rcp.calculatedUnitCostInr}</p>
                      <p className="text-emerald-700 dark:text-emerald-400">Margin {rcp.grossMarginPct}%</p>
                    </div>
                  )}
                </div>
                <ul className="text-xs text-[#6B5142] dark:text-[#D4C2AD] list-disc pl-4 space-y-0.5">
                  {(rcp.sopStepsEn || []).slice(0, 3).map((s: string, i: number) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
                {canSeeFinance && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleRepublishRecipe(rcp)}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#8B65C6] text-white cursor-pointer"
                  >
                    Publish New Version &amp; Recalculate BOM Cost
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MODE 6: STAFF SHIFT CLOSING */}
      {mode === 'staff_shifts' && (
        <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#8B65C6]/15 text-[#8B65C6] flex items-center justify-center">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                Staff Shift Closing &amp; Blind Cash Handover
              </h2>
              <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                Cashiers submit counted cash blindly without viewing restricted expected cash balances.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 max-w-md">
            <input
              type="number"
              min="0"
              step="0.01"
              value={declaredCash}
              onChange={(e) => setDeclaredCash(e.target.value)}
              placeholder="Enter counted drawer cash (INR)"
              className="flex-1 px-3 py-2 text-xs rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7]/50 dark:bg-[#1B120E]"
            />
            <button
              type="button"
              disabled={submitting}
              onClick={handleShiftClose}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#3E2723] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] cursor-pointer"
            >
              Submit Shift Close
            </button>
          </div>
          {shiftResponse && (
            <pre className="p-3 rounded-lg bg-[#FFF8E7] dark:bg-[#1B120E] border border-[#E8DEC8] dark:border-[#3E2B21] text-[11px] overflow-x-auto">
              {JSON.stringify(shiftResponse, null, 2)}
            </pre>
          )}
        </div>
      )}

      {/* MODE 7: WEBSITE MANAGEMENT */}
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
              <p className="text-[#6B5142] dark:text-[#D4C2AD]">Internal BOM/Cost Isolation</p>
              <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400">Strictly Stripped</p>
            </div>
          </div>
        </div>
      )}

      {/* MODE 8: INTERNAL WORKFLOWS MONITOR */}
      {mode === 'internal_workflows' && (
        <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#8B65C6]/15 text-[#8B65C6] flex items-center justify-center">
                <Workflow className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-[#3E2723] dark:text-[#FFF8E7]">
                  PBOS Unified Internal Workflows (All 9 Automatic Flows)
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
              No internal workflow executions recorded yet in this session. Create a bill, place a Website order, adjust inventory, or publish a recipe to see instant automated execution.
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

      {/* MODE 9: FIREBASE CONSOLIDATION & MIGRATION CONSOLE */}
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
