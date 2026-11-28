import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Beaker,
  BookOpen,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  CloudOff,
  Package,
  Plus,
  Printer,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Store,
  Upload,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { apiRequest, type WorkspaceData } from '../../lib/api';
import {
  cacheFaloodaImagesOffline,
  enqueueOfflineFaloodaOrder,
  generateIdempotencyKey,
  getOrCreateFaloodaDeviceId,
  loadApprovedFaloodaSnapshot,
  readOfflineFaloodaQueue,
  removeSyncedOfflineFaloodaOrders,
  saveApprovedFaloodaSnapshot,
  type OfflineFaloodaOrderPayload,
} from '../../lib/faloodaOffline';
import type {
  FaloodaBootstrapPayload,
  FaloodaOrder,
  FaloodaServiceMode,
  FaloodaStaffRole,
} from './falooda/faloodaTypes';
import { FaloodaSopAndPrintView } from './falooda/FaloodaSopAndPrintView';
import { FaloodaProductionAndInventoryView } from './falooda/FaloodaProductionAndInventoryView';
import { FaloodaAiAndReportsView } from './falooda/FaloodaAiAndReportsView';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

type SubTabId =
  | 'pos_kot'
  | 'catalog_costing'
  | 'visual_sop'
  | 'production'
  | 'inventory'
  | 'hygiene'
  | 'ai_qa'
  | 'reports';

interface CartItem {
  lineId: string;
  sku: string;
  name: string;
  tamilName: string;
  unitPrice: number;
  quantity: number;
  addonCodes: string[];
  includeOptionalSugar: boolean;
}

interface Props {
  workspace: WorkspaceData;
  userRole: 'owner' | 'manager' | 'operator';
  onRefresh: () => Promise<void>;
}

export function FaloodaPosModule({ workspace, userRole }: Props) {
  const restaurantId = workspace.restaurant.id;
  const restaurantName = workspace.restaurant.name || 'Paanagam Café';

  const allowedTerminalRoles: FaloodaStaffRole[] = useMemo(() => {
    if (userRole === 'owner') return ['admin', 'manager', 'cashier', 'kitchen_staff'];
    if (userRole === 'manager') return ['manager', 'cashier', 'kitchen_staff'];
    return ['cashier', 'kitchen_staff'];
  }, [userRole]);

  const [staffRole, setStaffRole] = useState<FaloodaStaffRole>(allowedTerminalRoles[0]);
  const [outletId, setOutletId] = useState<string>('main');
  const [serviceMode, setServiceMode] = useState<FaloodaServiceMode>('dine_in');
  const [activeTab, setActiveTab] = useState<SubTabId>('pos_kot');

  const [data, setData] = useState<FaloodaBootstrapPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [offlineQueue, setOfflineQueue] = useState<OfflineFaloodaOrderPayload[]>([]);
  const [cachedImagesCount, setCachedImagesCount] = useState<number>(0);

  const [banner, setBanner] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  // POS Cart & Checkout state
  const [cart, setCart] = useState<CartItem[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'upi' | 'card'>('upi');
  const [customerName, setCustomerName] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [billingBusy, setBillingBusy] = useState<boolean>(false);
  const [receiptOrder, setReceiptOrder] = useState<FaloodaOrder | null>(null);
  const [cancelTargetOrderId, setCancelTargetOrderId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState<string>('');

  // Admin Catalog / Rates / Outlet forms
  const [priceEdits, setPriceEdits] = useState<Record<string, string>>({});
  const [rateEdits, setRateEdits] = useState<Record<string, { rate: string; unit: string; supplier: string }>>({});
  const [targetFcInput, setTargetFcInput] = useState<string>('35');
  const [overheadInput, setOverheadInput] = useState<string>('0');
  const [newOutletName, setNewOutletName] = useState<string>('');
  const [newOutletCity, setNewOutletCity] = useState<string>('');
  const [catalogBusy, setCatalogBusy] = useState<boolean>(false);

  const notify = useCallback((text: string, tone: 'ok' | 'err' = 'ok') => {
    setBanner({ tone, text });
    window.setTimeout(() => {
      setBanner((prev) => (prev?.text === text ? null : prev));
    }, 6000);
  }, []);

  const faloodaApi = useCallback(
    async <T = any,>(subPath: string, init: RequestInit = {}): Promise<T> => {
      return apiRequest<T>(`/api/v1/restaurants/${restaurantId}/falooda${subPath}`, {
        ...init,
        headers: {
          'X-Falooda-Role': staffRole,
          ...(init.headers || {}),
        },
      });
    },
    [restaurantId, staffRole]
  );

  const onApiPost = useCallback(
    async <T = any,>(subPath: string, body: unknown): Promise<T> => {
      return faloodaApi<T>(subPath, {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    [faloodaApi]
  );

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    try {
      const payload = await faloodaApi<FaloodaBootstrapPayload>(
        `/bootstrap?outletId=${encodeURIComponent(outletId)}&serviceMode=${serviceMode}`
      );
      setData(payload);
      if (payload.config.targetFoodCostPct !== undefined) {
        setTargetFcInput(String(payload.config.targetFoodCostPct));
      }
      if (payload.config.allocatedOverheadPerServing !== undefined) {
        setOverheadInput(String(payload.config.allocatedOverheadPerServing));
      }
      saveApprovedFaloodaSnapshot(restaurantId, payload);

      // Cache all 12 Falooda WebP images + reference poster for offline Android/Windows POS continuity
      const assetUrls = [
        ...payload.products.map((p) => p.imagePath),
        payload.referencePosterPath,
      ];
      cacheFaloodaImagesOffline(assetUrls).then((count) => {
        if (count > 0) setCachedImagesCount(count);
      });
    } catch (err: any) {
      const cached = loadApprovedFaloodaSnapshot<FaloodaBootstrapPayload>(restaurantId);
      if (cached?.snapshot) {
        setData(cached.snapshot);
        notify('Offline mode active: loaded cached Falooda catalog & approved recipes.', 'err');
      } else {
        notify(err?.message || 'Unable to load Falooda POS module.', 'err');
      }
    } finally {
      setLoading(false);
    }
  }, [faloodaApi, outletId, serviceMode, restaurantId, notify]);

  useEffect(() => {
    setOfflineQueue(readOfflineFaloodaQueue(restaurantId));
  }, [restaurantId]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  // Online/offline listeners + automatic queue sync
  const syncOfflineOrders = useCallback(async () => {
    const queued = readOfflineFaloodaQueue(restaurantId);
    if (queued.length === 0) return;
    try {
      const resp = await onApiPost<{
        processed: number;
        results: Array<{ idempotencyKey: string; status: string; error?: string }>;
      }>('/orders/sync-queue', { orders: queued });

      const syncedKeys = resp.results
        .filter((r) => r.status === 'synced' || r.status === 'duplicate_skipped')
        .map((r) => r.idempotencyKey);

      if (syncedKeys.length > 0) {
        removeSyncedOfflineFaloodaOrders(syncedKeys);
        setOfflineQueue(readOfflineFaloodaQueue(restaurantId));
        notify(`Synced ${syncedKeys.length} offline Falooda order(s) without duplicates.`);
        await loadBootstrap();
      }
      const failedCount = resp.results.filter((r) => r.status === 'failed').length;
      if (failedCount > 0) {
        notify(
          `${failedCount} queued offline order(s) failed sync (e.g., draft item or insufficient stock).`,
          'err'
        );
      }
    } catch (err: any) {
      notify(err?.message || 'Offline queue sync deferred until connection restores.', 'err');
    }
  }, [restaurantId, onApiPost, notify, loadBootstrap]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void syncOfflineOrders();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [syncOfflineOrders]);

  // Visible tabs strictly filtered by staff RBAC permissions
  const visibleTabs = useMemo(() => {
    const perms = data?.permissions;
    const tabs: Array<{ id: SubTabId; label: string; icon: typeof ShoppingBag }> = [];

    if (!perms || perms.canBillAndUpdateOrders || staffRole === 'kitchen_staff') {
      tabs.push({
        id: 'pos_kot',
        label: staffRole === 'kitchen_staff' ? 'Kitchen KOT Queue' : 'POS Billing & KOT',
        icon: ShoppingBag,
      });
    }
    if (perms?.canApproveCatalog || perms?.canViewCostingAndProfit) {
      tabs.push({ id: 'catalog_costing', label: 'Catalog, Drafts & Costing', icon: UtensilsCrossed });
    }
    if (perms?.canViewRecipesAndSop) {
      tabs.push({ id: 'visual_sop', label: 'Visual SOP & Print A4', icon: BookOpen });
    }
    if (perms?.canManageProductionAndInventory) {
      tabs.push({ id: 'production', label: 'Batch Production', icon: Beaker });
      tabs.push({ id: 'inventory', label: 'Inventory FIFO/FEFO', icon: Package });
    }
    if (perms?.canSubmitHygieneAndQaPhoto || perms?.canVerifySopAndQa) {
      tabs.push({ id: 'hygiene', label: 'Hygiene Checklists', icon: ClipboardCheck });
      tabs.push({ id: 'ai_qa', label: 'AI Visual QA & Insights', icon: Camera });
    }
    if (perms?.canViewRevenueAndReports) {
      tabs.push({ id: 'reports', label: 'Reports & Export', icon: BarChart3 });
    }
    return tabs;
  }, [data?.permissions, staffRole]);

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some((t) => t.id === activeTab)) {
      setActiveTab(visibleTabs[0].id);
    }
  }, [visibleTabs, activeTab]);

  // Cart helpers
  const addToCart = (sku: string) => {
    if (!data) return;
    const prod = data.products.find((p) => p.sku === sku);
    const costing = data.costings.find((c) => c.sku === sku);
    if (!prod || !costing) return;

    if (prod.approvalStatus !== 'approved') {
      notify(
        `${prod.name} is in DRAFT status. Admin must approve draft products before live POS billing.`,
        'err'
      );
      return;
    }
    if (!costing.inStock) {
      notify(
        `${prod.name} is currently out of stock (blocking: ${costing.blockingIngredients.join(', ')}).`,
        'err'
      );
      return;
    }

    setCart((prev) => [
      ...prev,
      {
        lineId: `${sku}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sku: prod.sku,
        name: prod.name,
        tamilName: prod.tamilName,
        unitPrice: costing.sellingPriceGross,
        quantity: 1,
        addonCodes: [],
        includeOptionalSugar: false,
      },
    ]);
  };

  const toggleCartAddon = (lineId: string, addonCode: string) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.lineId !== lineId) return item;
        const exists = item.addonCodes.includes(addonCode);
        const nextAddons = exists
          ? item.addonCodes.filter((c) => c !== addonCode)
          : [...item.addonCodes, addonCode];
        const noSugar = nextAddons.includes('ADD-NO-SUGAR');
        return {
          ...item,
          addonCodes: nextAddons,
          includeOptionalSugar: noSugar ? false : item.includeOptionalSugar,
        };
      })
    );
  };

  const cartSummary = useMemo(() => {
    const addonMap = new Map((data?.addons || []).map((a) => [a.code, a]));
    let gross = 0;
    for (const item of cart) {
      const addonSum = item.addonCodes.reduce(
        (s, code) => s + (addonMap.get(code)?.priceDelta || 0),
        0
      );
      gross += (item.unitPrice + addonSum) * item.quantity;
    }
    const gstPct =
      data?.outlets.find((o) => o.id === outletId)?.gstRatePct ?? data?.config.defaultGstPct ?? 5;
    const net = Math.round((gross / (1 + gstPct / 100)) * 100) / 100;
    const gst = Math.round((gross - net) * 100) / 100;
    return { gross: Math.round(gross * 100) / 100, net, gst, gstPct };
  }, [cart, data, outletId]);

  const handlePlaceOrder = async () => {
    if (cart.length === 0) return;
    const idempotencyKey = generateIdempotencyKey();
    const orderPayload = {
      idempotencyKey,
      outletId,
      serviceMode,
      paymentMethod,
      customerName: customerName.trim() || 'Walk-in Guest',
      customerPhone: customerPhone.trim(),
      deviceId: getOrCreateFaloodaDeviceId(),
      items: cart.map((c) => ({
        sku: c.sku,
        quantity: c.quantity,
        addonCodes: c.addonCodes,
        includeOptionalSugar: c.includeOptionalSugar,
      })),
    };

    if (!isOnline) {
      const queued = enqueueOfflineFaloodaOrder({
        ...orderPayload,
        restaurantId,
        cashierName: staffRole,
        offlineCreatedAt: new Date().toISOString(),
        estimatedTotal: cartSummary.gross,
        items: cart.map((c) => ({
          sku: c.sku,
          name: c.name,
          quantity: c.quantity,
          addonCodes: c.addonCodes,
          includeOptionalSugar: c.includeOptionalSugar,
        })),
      });
      setOfflineQueue(queued);
      setCart([]);
      setCustomerName('');
      setCustomerPhone('');
      notify(`Offline order queued (${idempotencyKey.slice(0, 12)}). Will auto-sync when online.`);
      return;
    }

    setBillingBusy(true);
    try {
      const res = await onApiPost<{ order: FaloodaOrder; duplicateReplayed: boolean }>(
        '/orders',
        orderPayload
      );
      setCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setReceiptOrder(res.order);
      notify(`Order ${res.order.kotNumber} billed (₹${res.order.grandTotal}) & sent to Kitchen KOT.`);
      await loadBootstrap();
    } catch (err: any) {
      // If network error, safely enqueue offline
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const queued = enqueueOfflineFaloodaOrder({
          ...orderPayload,
          restaurantId,
          cashierName: staffRole,
          offlineCreatedAt: new Date().toISOString(),
          estimatedTotal: cartSummary.gross,
          items: cart.map((c) => ({
            sku: c.sku,
            name: c.name,
            quantity: c.quantity,
            addonCodes: c.addonCodes,
            includeOptionalSugar: c.includeOptionalSugar,
          })),
        });
        setOfflineQueue(queued);
        setCart([]);
        notify('Network dropped — order safely stored in durable offline queue.', 'err');
      } else {
        notify(err?.message || 'Unable to complete billing.', 'err');
      }
    } finally {
      setBillingBusy(false);
    }
  };

  const handleAdvanceKot = async (
    orderId: string,
    nextStatus: 'PREPARING' | 'READY' | 'SERVED'
  ) => {
    try {
      await faloodaApi(`/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      notify(`Order ${orderId} marked ${nextStatus}.`);
      await loadBootstrap();
    } catch (err: any) {
      notify(err?.message || 'Failed to update KOT status.', 'err');
    }
  };

  const handleConfirmCancelRefund = async (mode: 'CANCELLED' | 'REFUNDED') => {
    if (!cancelTargetOrderId) return;
    if (!cancelReason.trim()) {
      notify('Enter a reason for cancellation/refund.', 'err');
      return;
    }
    try {
      const updated = await onApiPost<FaloodaOrder>(
        `/orders/${cancelTargetOrderId}/cancel-refund`,
        { mode, reason: cancelReason.trim() }
      );
      setCancelTargetOrderId(null);
      setCancelReason('');
      notify(
        updated.stockRestoredOnCancel
          ? `Order ${updated.kotNumber} ${mode} (pre-prep stock restored).`
          : `Order ${updated.kotNumber} ${mode} (assembled Falooda disposed as wastage — never resold).`
      );
      await loadBootstrap();
    } catch (err: any) {
      notify(err?.message || 'Cancel/refund failed.', 'err');
    }
  };

  // Admin Catalog handlers
  const handleApproveAllDrafts = async () => {
    setCatalogBusy(true);
    try {
      const res = await onApiPost<{ approvedCount: number }>('/products/approve', {
        approveAll: true,
      });
      notify(`Approved ${res.approvedCount} Falooda products for live POS billing.`);
      await loadBootstrap();
    } catch (err: any) {
      notify(err?.message || 'Approval failed.', 'err');
    } finally {
      setCatalogBusy(false);
    }
  };

  const handleApproveSingle = async (sku: string) => {
    setCatalogBusy(true);
    try {
      await onApiPost('/products/approve', { skus: [sku] });
      notify(`${sku} approved for live POS billing.`);
      await loadBootstrap();
    } catch (err: any) {
      notify(err?.message || 'Approval failed.', 'err');
    } finally {
      setCatalogBusy(false);
    }
  };

  const handleSavePrice = async (sku: string) => {
    const val = Number(priceEdits[sku]);
    if (!Number.isFinite(val) || val <= 0) {
      notify('Enter a valid positive selling price.', 'err');
      return;
    }
    setCatalogBusy(true);
    try {
      await faloodaApi(`/products/${sku}`, {
        method: 'PATCH',
        body: JSON.stringify({ sellingPrice: val, changeNote: 'Admin price update' }),
      });
      notify(`${sku} selling price updated to ₹${val} (recipe version archived).`);
      await loadBootstrap();
    } catch (err: any) {
      notify(err?.message || 'Price update failed.', 'err');
    } finally {
      setCatalogBusy(false);
    }
  };

  const handleReplaceImage = (sku: string) => (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') return;
      setCatalogBusy(true);
      try {
        await onApiPost(`/products/${sku}/image`, { imageDataUrl: reader.result });
        notify(`${sku} product image replaced and normalized to 2:3 WebP.`);
        await loadBootstrap();
      } catch (err: any) {
        notify(err?.message || 'Image replacement failed.', 'err');
      } finally {
        setCatalogBusy(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveIngredientRate = async (code: string, defaultUnit: string) => {
    const edit = rateEdits[code];
    if (!edit || edit.rate.trim() === '') {
      notify('Enter actual supplier purchase rate.', 'err');
      return;
    }
    setCatalogBusy(true);
    try {
      await faloodaApi(`/ingredients/${code}/rate`, {
        method: 'PATCH',
        body: JSON.stringify({
          purchaseRatePerUnit: Number(edit.rate),
          rateUnit: edit.unit || defaultUnit,
          supplierName: edit.supplier || undefined,
        }),
      });
      notify(`Purchase rate updated for ${code}. Food costing recalculated.`);
      await loadBootstrap();
    } catch (err: any) {
      notify(err?.message || 'Rate update failed.', 'err');
    } finally {
      setCatalogBusy(false);
    }
  };

  const handleSaveCostingConfig = async () => {
    setCatalogBusy(true);
    try {
      await faloodaApi('/config', {
        method: 'PATCH',
        body: JSON.stringify({
          targetFoodCostPct: Number(targetFcInput || 35),
          allocatedOverheadPerServing: Number(overheadInput || 0),
        }),
      });
      notify('Food costing target % & allocated overhead updated.');
      await loadBootstrap();
    } catch (err: any) {
      notify(err?.message || 'Config update failed.', 'err');
    } finally {
      setCatalogBusy(false);
    }
  };

  const handleAddOutlet = async () => {
    if (!newOutletName.trim()) {
      notify('Enter new outlet name.', 'err');
      return;
    }
    setCatalogBusy(true);
    try {
      const created = await onApiPost<{ id: string; name: string }>('/outlets', {
        name: newOutletName.trim(),
        city: newOutletCity.trim() || 'Namakkal',
      });
      setNewOutletName('');
      setNewOutletCity('');
      setOutletId(created.id);
      notify(`Added outlet "${created.name}" with independent stock & pricing.`);
      await loadBootstrap();
    } catch (err: any) {
      notify(err?.message || 'Failed to add outlet.', 'err');
    } finally {
      setCatalogBusy(false);
    }
  };

  const draftCount = (data?.products || []).filter((p) => p.approvalStatus === 'draft').length;

  return (
    <div className="space-y-5">
      {/* Branded Paanagam POS Header + Outlet & Staff RBAC Switcher */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 print:hidden">
        <div className="flex items-center gap-3.5 min-w-0">
          <img
            src={data?.brandLogoPath || '/src/assets/images/restaurant_brand_mark_1794876830447.jpg'}
            alt="Paanagam Café"
            className="w-11 h-11 rounded-lg object-cover border border-slate-200 shrink-0"
          />
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-slate-900 truncate">
              Paanagam Falooda POS · பலூடா தொகுதி
            </h2>
            <p className="text-xs text-slate-600 truncate">
              12 Standardized SKUs · Master SOP {data?.masterSopCode || 'PC-BEV-012'} · FIFO/FEFO Inventory · Offline Ready ({cachedImagesCount}/13 assets cached)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Outlet selector */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5">
            <Store className="w-3.5 h-3.5 text-slate-500" />
            <select
              value={outletId}
              onChange={(e) => setOutletId(e.target.value)}
              className="text-xs font-medium bg-transparent text-slate-900 focus:outline-none"
            >
              {(data?.outlets || [{ id: 'main', name: 'Paanagam Flagship Outlet', city: 'Namakkal' }]).map(
                (o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                )
              )}
            </select>
          </div>

          {/* Staff Terminal Role Selector (enforced server-side against workspace role ceiling) */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-blue-700" />
            <select
              value={staffRole}
              onChange={(e) => setStaffRole(e.target.value as FaloodaStaffRole)}
              className="text-xs font-medium bg-transparent text-slate-900 focus:outline-none"
              aria-label="Staff Terminal Role"
            >
              {allowedTerminalRoles.map((r) => (
                <option key={r} value={r}>
                  Role: {r === 'kitchen_staff' ? 'Kitchen Staff' : r.charAt(0).toUpperCase() + r.slice(1)}
                </option>
              ))}
            </select>
          </div>

          {!isOnline && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-300 px-2.5 py-1.5 rounded-md">
              <CloudOff className="w-3.5 h-3.5" /> Offline Mode
            </span>
          )}

          {offlineQueue.length > 0 && (
            <button
              type="button"
              onClick={syncOfflineOrders}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-700 hover:bg-amber-800 text-white rounded-md cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Sync {offlineQueue.length} Offline Order(s)
            </button>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          className={`px-4 py-3 rounded-lg border text-xs font-medium flex items-center justify-between gap-2 print:hidden ${
            banner.tone === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Draft Products Admin Gate Notice */}
      {draftCount > 0 && data?.permissions.canApproveCatalog && (
        <div className="bg-amber-50 border border-amber-300 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
          <div className="flex items-start gap-2.5 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                {draftCount} of 12 Falooda SKU(s) are in DRAFT status awaiting Administrator approval
              </p>
              <p className="text-amber-800 mt-0.5">
                Per PBOS safety rules, new products, recipes, and prices remain in draft until reviewed and approved by Admin.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={catalogBusy}
            onClick={handleApproveAllDrafts}
            className="px-4 py-2 text-xs font-semibold bg-amber-800 hover:bg-amber-900 text-white rounded-md cursor-pointer shrink-0 disabled:opacity-50"
          >
            Approve All 12 Falooda SKUs
          </button>
        </div>
      )}

      {/* Role-Gated Sub-Navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-slate-200 print:hidden">
        {visibleTabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-t-md border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
                active
                  ? 'border-slate-900 text-slate-900 bg-white'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {loading && !data ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-56 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
      ) : data ? (
        <>
          {/* TAB 1: POS BILLING & KOT */}
          {activeTab === 'pos_kot' && (
            <div className="space-y-6">
              {data.permissions.canBillAndUpdateOrders && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                  {/* 12 Falooda Image Tiles */}
                  <div className="xl:col-span-8 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-700">
                        Category: Falooda / பலூடா (12 Products)
                      </p>
                      <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-md p-1">
                        <button
                          type="button"
                          onClick={() => setServiceMode('dine_in')}
                          className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                            serviceMode === 'dine_in'
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Dine-In (350–400ml Glass)
                        </button>
                        <button
                          type="button"
                          onClick={() => setServiceMode('takeaway')}
                          className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                            serviceMode === 'takeaway'
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Takeaway (+Cup Packaging)
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                      {data.products.map((prod) => {
                        const costing = data.costings.find((c) => c.sku === prod.sku);
                        const isDraft = prod.approvalStatus === 'draft';
                        const inStock = costing?.inStock ?? false;
                        const maxServings = costing?.maxServingsAvailable ?? 0;

                        return (
                          <button
                            key={prod.sku}
                            type="button"
                            onClick={() => addToCart(prod.sku)}
                            className={`text-left bg-white border rounded-lg overflow-hidden transition-colors flex flex-col cursor-pointer ${
                              isDraft || !inStock
                                ? 'border-slate-200 opacity-75 hover:border-amber-400'
                                : 'border-slate-200 hover:border-slate-900'
                            }`}
                          >
                            <div className="aspect-[2/3] w-full bg-white p-2 flex items-center justify-center border-b border-slate-100 relative">
                              <img
                                src={prod.imagePath}
                                alt={prod.name}
                                loading="lazy"
                                className="w-full h-full object-contain"
                              />
                              <span className="absolute top-2 left-2 text-[10px] font-mono font-semibold text-slate-600 bg-white/90 px-1.5 py-0.5 rounded border border-slate-200">
                                {prod.sku}
                              </span>
                            </div>
                            <div className="p-2.5 flex-1 flex flex-col justify-between gap-1.5">
                              <div>
                                <p className="text-xs font-semibold text-slate-900 leading-snug">
                                  {prod.name}
                                </p>
                                <p className="text-[11px] text-slate-600 leading-snug">
                                  {prod.tamilName}
                                </p>
                              </div>
                              <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                                <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                                  ₹{costing?.sellingPriceGross ?? prod.sellingPrice}
                                </span>
                                <span
                                  className={`text-[10px] font-semibold ${
                                    isDraft
                                      ? 'text-amber-700'
                                      : inStock
                                        ? 'text-emerald-700'
                                        : 'text-red-700'
                                  }`}
                                >
                                  {isDraft ? 'DRAFT' : inStock ? `Stock: ${maxServings}` : 'OUT'}
                                </span>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* POS Cart & GST Billing Panel */}
                  <div className="xl:col-span-4 bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-4 h-fit sticky top-20">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                        <h3 className="text-sm font-semibold text-slate-900">
                          Current Bill ({serviceMode === 'dine_in' ? 'Dine-In' : 'Takeaway'})
                        </h3>
                        <span className="text-xs font-mono text-slate-500">
                          {cart.reduce((s, c) => s + c.quantity, 0)} items
                        </span>
                      </div>

                      {cart.length === 0 ? (
                        <p className="text-xs text-slate-500 py-6 text-center">
                          Tap any approved in-stock Falooda tile to add to bill.
                        </p>
                      ) : (
                        <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                          {cart.map((item) => {
                            const hasOptionalSugar = item.sku === 'FAL-002';
                            return (
                              <div
                                key={item.lineId}
                                className="border border-slate-200 rounded-md p-2.5 text-xs space-y-2"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div>
                                    <p className="font-semibold text-slate-900">{item.name}</p>
                                    <p className="text-[11px] text-slate-500">{item.tamilName}</p>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCart((prev) =>
                                          prev
                                            .map((x) =>
                                              x.lineId === item.lineId
                                                ? { ...x, quantity: x.quantity - 1 }
                                                : x
                                            )
                                            .filter((x) => x.quantity > 0)
                                        )
                                      }
                                      className="w-6 h-6 bg-slate-100 hover:bg-slate-200 rounded font-bold cursor-pointer"
                                    >
                                      −
                                    </button>
                                    <span className="font-mono font-semibold w-5 text-center">
                                      {item.quantity}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCart((prev) =>
                                          prev.map((x) =>
                                            x.lineId === item.lineId
                                              ? { ...x, quantity: x.quantity + 1 }
                                              : x
                                          )
                                        )
                                      }
                                      className="w-6 h-6 bg-slate-100 hover:bg-slate-200 rounded font-bold cursor-pointer"
                                    >
                                      +
                                    </button>
                                  </div>
                                </div>

                                {/* Add-ons */}
                                <div className="flex flex-wrap gap-1">
                                  {data.addons.map((addon) => {
                                    const active = item.addonCodes.includes(addon.code);
                                    return (
                                      <button
                                        key={addon.code}
                                        type="button"
                                        onClick={() => toggleCartAddon(item.lineId, addon.code)}
                                        className={`px-2 py-0.5 text-[10px] rounded border cursor-pointer ${
                                          active
                                            ? 'bg-slate-900 text-white border-slate-900'
                                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-400'
                                        }`}
                                      >
                                        {addon.name}
                                        {addon.priceDelta > 0 ? ` +₹${addon.priceDelta}` : ''}
                                      </button>
                                    );
                                  })}
                                </div>

                                {hasOptionalSugar && !item.addonCodes.includes('ADD-NO-SUGAR') && (
                                  <label className="flex items-center gap-1.5 text-[11px] text-amber-800 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={item.includeOptionalSugar}
                                      onChange={(e) =>
                                        setCart((prev) =>
                                          prev.map((x) =>
                                            x.lineId === item.lineId
                                              ? { ...x, includeOptionalSugar: e.target.checked }
                                              : x
                                          )
                                        )
                                      }
                                    />
                                    Add optional 5 g sugar (deducts sugar only if selected)
                                  </label>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="space-y-3 border-t border-slate-200 pt-3">
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          placeholder="Customer Name"
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                        />
                        <input
                          type="text"
                          placeholder="Mobile (optional)"
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        {(['upi', 'cash', 'card'] as const).map((pm) => (
                          <button
                            key={pm}
                            type="button"
                            onClick={() => setPaymentMethod(pm)}
                            className={`py-1.5 text-xs font-semibold uppercase rounded-md border cursor-pointer ${
                              paymentMethod === pm
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-700 border-slate-200'
                            }`}
                          >
                            {pm}
                          </button>
                        ))}
                      </div>

                      <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-xs space-y-1">
                        <div className="flex justify-between text-slate-600">
                          <span>Taxable Value</span>
                          <span className="font-mono tabular-nums">₹{cartSummary.net}</span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>GST ({cartSummary.gstPct}% incl.)</span>
                          <span className="font-mono tabular-nums">₹{cartSummary.gst}</span>
                        </div>
                        <div className="flex justify-between text-sm font-bold text-slate-900 pt-1 border-t border-slate-200">
                          <span>Grand Total</span>
                          <span className="font-mono tabular-nums">₹{cartSummary.gross}</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={cart.length === 0 || billingBusy}
                        onClick={handlePlaceOrder}
                        className="w-full py-2.5 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-md cursor-pointer disabled:opacity-50"
                      >
                        {billingBusy
                          ? 'Processing KOT & FEFO Stock...'
                          : isOnline
                            ? `Confirm Bill & Print KOT (₹${cartSummary.gross})`
                            : `Queue Offline Bill (₹${cartSummary.gross})`}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Live KOT Queue Board */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Kitchen Order Tickets (KOT) · NEW → PREPARING → READY → SERVED
                  </h3>
                  <button
                    type="button"
                    onClick={() => loadBootstrap()}
                    className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Refresh
                  </button>
                </div>

                {data.orders.length === 0 ? (
                  <p className="text-xs text-slate-500">No Falooda orders placed yet in this outlet.</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {data.orders.slice(0, 18).map((ord) => (
                      <div
                        key={ord.orderId}
                        className={`border rounded-lg p-3.5 text-xs space-y-2 ${
                          ord.status === 'CANCELLED' || ord.status === 'REFUNDED'
                            ? 'border-red-200 bg-red-50/30'
                            : ord.status === 'READY'
                              ? 'border-emerald-300 bg-emerald-50/30'
                              : 'border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-slate-900">
                            {ord.kotNumber} · {ord.serviceMode === 'takeaway' ? 'TAKEAWAY' : 'DINE-IN'}
                          </span>
                          <span className="font-mono text-[11px] font-semibold uppercase text-blue-800">
                            {ord.status}
                          </span>
                        </div>
                        <div className="space-y-1 text-slate-800">
                          {ord.items.map((it, i) => (
                            <p key={i}>
                              <strong>{it.quantity}×</strong> {it.name} ({it.tamilName})
                              {it.addons.length > 0 && (
                                <span className="block text-[10px] text-slate-500">
                                  + {it.addons.map((a) => a.name).join(', ')}
                                </span>
                              )}
                            </p>
                          ))}
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {ord.customerName} · {ord.paymentMethod.toUpperCase()} · ₹{ord.grandTotal} ·{' '}
                          {new Date(ord.createdAt).toLocaleTimeString()}
                        </p>

                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
                          {ord.status === 'NEW' && (
                            <button
                              type="button"
                              onClick={() => handleAdvanceKot(ord.orderId, 'PREPARING')}
                              className="px-2.5 py-1 text-[11px] font-semibold bg-amber-700 text-white rounded cursor-pointer"
                            >
                              Start Preparing
                            </button>
                          )}
                          {ord.status === 'PREPARING' && (
                            <button
                              type="button"
                              onClick={() => handleAdvanceKot(ord.orderId, 'READY')}
                              className="px-2.5 py-1 text-[11px] font-semibold bg-emerald-700 text-white rounded cursor-pointer"
                            >
                              Mark Ready
                            </button>
                          )}
                          {ord.status === 'READY' && (
                            <button
                              type="button"
                              onClick={() => handleAdvanceKot(ord.orderId, 'SERVED')}
                              className="px-2.5 py-1 text-[11px] font-semibold bg-slate-900 text-white rounded cursor-pointer"
                            >
                              Mark Served
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setReceiptOrder(ord)}
                            className="px-2 py-1 text-[11px] font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded cursor-pointer"
                          >
                            Receipt
                          </button>
                          {data.permissions.canRefundOrCancel &&
                            ord.status !== 'CANCELLED' &&
                            ord.status !== 'REFUNDED' && (
                              <button
                                type="button"
                                onClick={() => setCancelTargetOrderId(ord.orderId)}
                                className="px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 rounded cursor-pointer ml-auto"
                              >
                                Cancel/Refund
                              </button>
                            )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: CATALOG, DRAFT APPROVAL, COSTING & SUPPLIER RATES */}
          {activeTab === 'catalog_costing' && (
            <div className="space-y-6">
              {/* Costing Settings & Multi-Outlet Manager */}
              {data.permissions.canEditPricingAndRates && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                      Automatic Food Costing Policy (Never Auto-Modifies Selling Price)
                    </h4>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">
                          Target Food Cost % (Default 35%)
                        </label>
                        <input
                          type="number"
                          min={10}
                          max={80}
                          value={targetFcInput}
                          onChange={(e) => setTargetFcInput(e.target.value)}
                          className="w-full px-3 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-600 mb-1">
                          Optional Allocated Overhead (₹ / Serving)
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="0.5"
                          value={overheadInput}
                          onChange={(e) => setOverheadInput(e.target.value)}
                          className="w-full px-3 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={catalogBusy}
                      onClick={handleSaveCostingConfig}
                      className="px-4 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-md cursor-pointer"
                    >
                      Save Costing Settings
                    </button>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                      <Plus className="w-3.5 h-3.5" /> Add Outlet (Central Recipes + Outlet Stock/Pricing)
                    </h4>
                    <div className="grid grid-cols-2 gap-3">
                      <input
                        type="text"
                        placeholder="Outlet Name (e.g., Paanagam Salem)"
                        value={newOutletName}
                        onChange={(e) => setNewOutletName(e.target.value)}
                        className="px-3 py-1.5 text-xs border border-slate-200 rounded-md"
                      />
                      <input
                        type="text"
                        placeholder="City"
                        value={newOutletCity}
                        onChange={(e) => setNewOutletCity(e.target.value)}
                        className="px-3 py-1.5 text-xs border border-slate-200 rounded-md"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={catalogBusy}
                      onClick={handleAddOutlet}
                      className="px-4 py-1.5 text-xs font-semibold bg-blue-700 text-white rounded-md cursor-pointer"
                    >
                      Create Outlet
                    </button>
                  </div>
                </div>
              )}

              {/* 12 Products Costing, Draft Approval & Image Replacement Table */}
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-slate-900">
                    12 Falooda SKUs — Approval, Food Costing &amp; Suggested Price
                  </h4>
                  <span className="text-xs text-slate-500">
                    Suggested Price shown for Admin review only (never auto-applied)
                  </span>
                </div>
                <ResponsiveTableContainer>
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="text-left px-3 py-2.5 font-medium">SKU &amp; Image</th>
                        <th className="text-left px-3 py-2.5 font-medium">Status</th>
                        <th className="text-right px-3 py-2.5 font-medium">Selling Price</th>
                        <th className="text-right px-3 py-2.5 font-medium">Net (Excl Tax)</th>
                        <th className="text-right px-3 py-2.5 font-medium">Recipe Cost</th>
                        <th className="text-right px-3 py-2.5 font-medium">Gross Profit</th>
                        <th className="text-right px-3 py-2.5 font-medium">Food Cost %</th>
                        <th className="text-right px-3 py-2.5 font-medium">Suggested</th>
                        {data.permissions.canApproveCatalog && (
                          <th className="text-right px-3 py-2.5 font-medium">Admin Actions</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.products.map((prod) => {
                        const c = data.costings.find((x) => x.sku === prod.sku);
                        return (
                          <tr key={prod.sku}>
                            <td className="px-3 py-2.5">
                              <div className="flex items-center gap-2.5">
                                <img
                                  src={prod.imagePath}
                                  alt={prod.name}
                                  className="w-8 h-12 object-contain bg-white border border-slate-200 rounded shrink-0"
                                />
                                <div>
                                  <p className="font-semibold text-slate-900">
                                    <span className="font-mono text-slate-500 mr-1">{prod.sku}</span>
                                    {prod.name}
                                  </p>
                                  <p className="text-[11px] text-slate-500">
                                    {prod.tamilName} · v{prod.recipeVersion}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              {prod.approvalStatus === 'approved' ? (
                                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Live
                                </span>
                              ) : (
                                <span className="font-semibold text-amber-700">DRAFT</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold">
                              {data.permissions.canEditPricingAndRates ? (
                                <div className="inline-flex items-center gap-1">
                                  <input
                                    type="number"
                                    value={priceEdits[prod.sku] ?? String(c?.sellingPriceGross ?? prod.sellingPrice)}
                                    onChange={(e) =>
                                      setPriceEdits((prev) => ({ ...prev, [prod.sku]: e.target.value }))
                                    }
                                    className="w-16 px-1.5 py-1 text-right font-mono text-xs border border-slate-200 rounded"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleSavePrice(prod.sku)}
                                    className="px-1.5 py-1 text-[10px] bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                                  >
                                    Save
                                  </button>
                                </div>
                              ) : (
                                `₹${c?.sellingPriceGross ?? prod.sellingPrice}`
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600">
                              {c?.netSellingPriceExclTax !== null && c?.netSellingPriceExclTax !== undefined
                                ? `₹${c.netSellingPriceExclTax}`
                                : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                              {c?.totalRecipeCost !== null && c?.totalRecipeCost !== undefined ? (
                                `₹${c.totalRecipeCost}`
                              ) : (
                                <span
                                  className="text-amber-700 text-[11px]"
                                  title={`Missing purchase rates: ${(c?.missingRateIngredients || []).join(', ')}`}
                                >
                                  Pending ({c?.missingRateIngredients.length || 0} rates)
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                              {c?.grossProfit !== null && c?.grossProfit !== undefined
                                ? `₹${c.grossProfit}`
                                : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                              {c?.foodCostPct !== null && c?.foodCostPct !== undefined ? (
                                <span
                                  className={
                                    c.foodCostPct > (c.targetFoodCostPct || 35)
                                      ? 'text-red-700 font-semibold'
                                      : 'text-emerald-700 font-semibold'
                                  }
                                >
                                  {c.foodCostPct}%
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-blue-700">
                              {c?.suggestedSellingPrice ? `₹${c.suggestedSellingPrice}` : '—'}
                            </td>
                            {data.permissions.canApproveCatalog && (
                              <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  {prod.approvalStatus === 'draft' && (
                                    <button
                                      type="button"
                                      onClick={() => handleApproveSingle(prod.sku)}
                                      className="px-2 py-1 text-[10px] font-semibold bg-emerald-700 text-white rounded cursor-pointer"
                                    >
                                      Approve
                                    </button>
                                  )}
                                  <label className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded cursor-pointer">
                                    <Upload className="w-3 h-3" /> Photo
                                    <input
                                      type="file"
                                      accept="image/jpeg,image/png,image/webp"
                                      onChange={handleReplaceImage(prod.sku)}
                                      className="hidden"
                                    />
                                  </label>
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </ResponsiveTableContainer>
              </div>

              {/* Supplier Purchase Rates Editor (Admin Only — Never Invented) */}
              {data.permissions.canEditPricingAndRates && (
                <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200">
                    <h4 className="text-sm font-semibold text-slate-900">
                      Supplier Purchase Rates (Enter Actual Purchase Rates — Never Auto-Invented)
                    </h4>
                  </div>
                  <ResponsiveTableContainer scrollClassName="max-h-96 overflow-y-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                        <tr>
                          <th className="text-left px-4 py-2 font-medium">Ingredient</th>
                          <th className="text-right px-4 py-2 font-medium">Current Rate / Base</th>
                          <th className="text-right px-4 py-2 font-medium">Enter Supplier Rate (₹)</th>
                          <th className="text-left px-4 py-2 font-medium">Supplier</th>
                          <th className="text-right px-4 py-2 font-medium">Save</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.ingredients
                          .filter((i) => i.kind !== 'semi_finished')
                          .map((ing) => {
                            const edit = rateEdits[ing.code] || {
                              rate: '',
                              unit: ing.displayUnit,
                              supplier: ing.supplierName,
                            };
                            return (
                              <tr key={ing.code}>
                                <td className="px-4 py-2">
                                  <span className="font-mono font-semibold text-slate-800">{ing.code}</span>{' '}
                                  {ing.name}
                                </td>
                                <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-600">
                                  {ing.purchaseRatePerBaseUnit !== null
                                    ? `₹${ing.purchaseRatePerBaseUnit}/${ing.baseUnit}`
                                    : 'Not set'}
                                </td>
                                <td className="px-4 py-2 text-right whitespace-nowrap">
                                  <input
                                    type="number"
                                    step="0.01"
                                    placeholder="₹"
                                    value={edit.rate}
                                    onChange={(e) =>
                                      setRateEdits((prev) => ({
                                        ...prev,
                                        [ing.code]: { ...edit, rate: e.target.value },
                                      }))
                                    }
                                    className="w-20 px-2 py-1 text-right font-mono border border-slate-200 rounded mr-1"
                                  />
                                  <select
                                    value={edit.unit}
                                    onChange={(e) =>
                                      setRateEdits((prev) => ({
                                        ...prev,
                                        [ing.code]: { ...edit, unit: e.target.value },
                                      }))
                                    }
                                    className="px-1.5 py-1 border border-slate-200 rounded bg-white"
                                  >
                                    {ing.baseUnit === 'g' && (
                                      <>
                                        <option value="kg">per kg</option>
                                        <option value="g">per g</option>
                                      </>
                                    )}
                                    {ing.baseUnit === 'ml' && (
                                      <>
                                        <option value="l">per l</option>
                                        <option value="ml">per ml</option>
                                      </>
                                    )}
                                    {ing.baseUnit === 'pcs' && <option value="pcs">per pcs</option>}
                                  </select>
                                </td>
                                <td className="px-4 py-2">
                                  <input
                                    type="text"
                                    placeholder="Supplier"
                                    value={edit.supplier}
                                    onChange={(e) =>
                                      setRateEdits((prev) => ({
                                        ...prev,
                                        [ing.code]: { ...edit, supplier: e.target.value },
                                      }))
                                    }
                                    className="w-36 px-2 py-1 border border-slate-200 rounded"
                                  />
                                </td>
                                <td className="px-4 py-2 text-right">
                                  <button
                                    type="button"
                                    disabled={catalogBusy}
                                    onClick={() => handleSaveIngredientRate(ing.code, ing.displayUnit)}
                                    className="px-2.5 py-1 text-[11px] font-semibold bg-slate-900 text-white rounded cursor-pointer"
                                  >
                                    Update
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </ResponsiveTableContainer>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: VISUAL SOP & PRINT A4 */}
          {activeTab === 'visual_sop' && (
            <FaloodaSopAndPrintView
              data={data}
              restaurantName={restaurantName}
              onApiPost={onApiPost}
              onRefresh={loadBootstrap}
              onNotify={notify}
            />
          )}

          {/* TABS 4, 5, 6: PRODUCTION, INVENTORY, HYGIENE */}
          {(activeTab === 'production' || activeTab === 'inventory' || activeTab === 'hygiene') && (
            <FaloodaProductionAndInventoryView
              data={data}
              mode={activeTab}
              onApiPost={onApiPost}
              onRefresh={loadBootstrap}
              onNotify={notify}
            />
          )}

          {/* TABS 7, 8: AI VISUAL QA / BUSINESS ANALYSIS & REPORTS */}
          {(activeTab === 'ai_qa' || activeTab === 'reports') && (
            <FaloodaAiAndReportsView
              data={data}
              restaurantId={restaurantId}
              mode={activeTab}
              onApiPost={onApiPost}
              onRefresh={loadBootstrap}
              onNotify={notify}
            />
          )}
        </>
      ) : null}

      {/* Printable GST Receipt Modal */}
      {receiptOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 max-w-sm w-full p-5 space-y-3 text-xs">
            <div className="text-center border-b border-slate-200 pb-3">
              <img
                src={data?.brandLogoPath || '/src/assets/images/restaurant_brand_mark_1794876830447.jpg'}
                alt="Paanagam"
                className="w-10 h-10 rounded mx-auto mb-1.5 object-cover"
              />
              <p className="font-bold text-sm text-slate-900">{restaurantName}</p>
              <p className="text-[11px] text-slate-500">
                GST Tax Invoice · {receiptOrder.kotNumber} · {receiptOrder.serviceMode.toUpperCase()}
              </p>
            </div>
            <div className="space-y-1.5">
              {receiptOrder.items.map((it, i) => (
                <div key={i} className="flex justify-between gap-2">
                  <div>
                    <p className="font-medium text-slate-900">
                      {it.quantity}× {it.name} ({it.tamilName})
                    </p>
                    {it.addons.length > 0 && (
                      <p className="text-[10px] text-slate-500">
                        + {it.addons.map((a) => a.name).join(', ')}
                      </p>
                    )}
                  </div>
                  <span className="font-mono tabular-nums">₹{it.lineSubtotal}</span>
                </div>
              ))}
            </div>
            <div className="border-t border-slate-200 pt-2 space-y-1">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal (Excl. Tax)</span>
                <span className="font-mono">₹{receiptOrder.subtotal}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>GST ({receiptOrder.taxPct}%)</span>
                <span className="font-mono">₹{receiptOrder.taxAmount}</span>
              </div>
              <div className="flex justify-between font-bold text-sm text-slate-900">
                <span>Grand Total ({receiptOrder.paymentMethod.toUpperCase()})</span>
                <span className="font-mono">₹{receiptOrder.grandTotal}</span>
              </div>
            </div>
            <div className="flex gap-2 pt-2 print:hidden">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 bg-slate-900 text-white rounded-md font-semibold cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Print Receipt
              </button>
              <button
                type="button"
                onClick={() => setReceiptOrder(null)}
                className="px-4 py-2 bg-slate-100 text-slate-800 rounded-md font-medium cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel / Refund Confirmation Modal (Never resells leftover assembled Falooda) */}
      {cancelTargetOrderId && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-lg border border-slate-200 max-w-md w-full p-5 space-y-3 text-xs">
            <h4 className="text-sm font-semibold text-slate-900">
              Cancel or Refund Order {cancelTargetOrderId}
            </h4>
            <p className="text-slate-600">
              If the order is still NEW (unassembled), stock is restored. If already PREPARING, READY, or SERVED, leftover assembled Falooda is strictly logged as wastage and NEVER resold.
            </p>
            <input
              type="text"
              placeholder="Reason (e.g., Guest changed order, Quality issue)"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-md"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setCancelTargetOrderId(null);
                  setCancelReason('');
                }}
                className="px-3 py-1.5 bg-slate-100 rounded-md cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => handleConfirmCancelRefund('CANCELLED')}
                className="px-3 py-1.5 bg-amber-700 text-white font-semibold rounded-md cursor-pointer"
              >
                Cancel Order
              </button>
              <button
                type="button"
                onClick={() => handleConfirmCancelRefund('REFUNDED')}
                className="px-3 py-1.5 bg-red-700 text-white font-semibold rounded-md cursor-pointer"
              >
                Issue Refund
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
