import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  apiRequest,
  type PosApiContractsResponse,
  type WorkspaceData,
} from '../../lib/api';
import { StatusText } from '../StatusText';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Lock,
  RefreshCw,
  Server,
  ShieldCheck,
  Terminal,
  Unlink,
  XCircle,
} from 'lucide-react';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';

interface PosPreset {
  id: string;
  label: string;
  authType: 'bearer' | 'api_key_header' | 'basic';
  headerName: string;
  menuPlaceholder: string;
  ordersPlaceholder: string;
  baseUrlPlaceholder: string;
  helperNote: string;
}

const POS_PRESETS: PosPreset[] = [
  {
    id: 'paanagam_readonly',
    label: 'Paanagam POS (Read-Only REST Feed)',
    authType: 'bearer',
    headerName: 'Authorization',
    menuPlaceholder: '/api/v1/catalog',
    ordersPlaceholder: '/api/v1/orders/summary',
    baseUrlPlaceholder: 'https://pos.paanagam.in',
    helperNote:
      'Strictly READ-ONLY (HTTP GET only). Reads menu catalog and order summaries without modifying any Paanagam POS database records.',
  },
  {
    id: 'petpooja',
    label: 'Petpooja POS (Read-Only)',
    authType: 'api_key_header',
    headerName: 'app-key',
    menuPlaceholder: '/fetch_menu',
    ordersPlaceholder: '/fetch_orders',
    baseUrlPlaceholder: 'https://api.petpooja.com/V1',
    helperNote:
      'Petpooja read-only REST feed authenticated via app-key header and Outlet Mapping ID.',
  },
  {
    id: 'posist',
    label: 'Posist / Restroworks (Read-Only)',
    authType: 'api_key_header',
    headerName: 'Authorization',
    menuPlaceholder: '/api/v1/menu',
    ordersPlaceholder: '/api/v1/orders',
    baseUrlPlaceholder: 'https://api.posist.com',
    helperNote:
      'Restroworks / Posist deployment base URL with read-only GET catalog & order telemetry.',
  },
  {
    id: 'square',
    label: 'Square POS (Read-Only)',
    authType: 'bearer',
    headerName: 'Authorization',
    menuPlaceholder: '/v2/catalog/list?types=ITEM',
    ordersPlaceholder: '/v2/orders',
    baseUrlPlaceholder: 'https://connect.squareup.com',
    helperNote:
      'Square Catalog read-only API using Bearer token authentication.',
  },
  {
    id: 'toast',
    label: 'Toast POS (Read-Only)',
    authType: 'bearer',
    headerName: 'Authorization',
    menuPlaceholder: '/menus/v2/menus',
    ordersPlaceholder: '/orders/v2/orders',
    baseUrlPlaceholder: 'https://ws-api.toasttab.com',
    helperNote:
      'Toast read-only menu & order analytics endpoint.',
  },
  {
    id: 'custom_rest',
    label: 'Custom Read-Only REST POS API',
    authType: 'bearer',
    headerName: 'Authorization',
    menuPlaceholder: '/api/v1/menu',
    ordersPlaceholder: '/api/v1/orders',
    baseUrlPlaceholder: 'https://api.yourpos.com',
    helperNote:
      'Connect any JSON REST POS endpoint using read-only HTTP GET requests.',
  },
];

function formatRelativeAge(isoTimestamp?: string | null): string {
  if (!isoTimestamp) return 'No transmission recorded';
  const parsed = new Date(isoTimestamp).getTime();
  if (Number.isNaN(parsed)) return 'Invalid timestamp';
  const diffSec = Math.max(0, Math.round((Date.now() - parsed) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.round(diffHr / 24)}d ago`;
}

function getIsoWeekKey(dateStr: string): string {
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateStr.slice(0, 7);
  const startOfYear = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const days = Math.floor((d.getTime() - startOfYear.getTime()) / 86400000);
  const week = Math.ceil((days + startOfYear.getUTCDay() + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export function PosIntegrationView({
  workspace,
  onRefresh,
}: {
  workspace: WorkspaceData;
  onRefresh: () => Promise<void>;
}) {
  const { restaurant, integrations, menuItems, auditLogs } = workspace;
  const salesSummaries = workspace.posSalesSummaries || [];
  const productStats = workspace.posProductStats || [];
  const syncLogs = workspace.posSyncLogs || [];

  const posIntegration = useMemo(() => {
    const posRows = integrations.filter((item) => item.provider === 'pos');
    return (
      posRows.find((item) => item.status === 'connected') ||
      posRows.find((item) => item.status === 'error') ||
      posRows[0] ||
      null
    );
  }, [integrations]);
  const meta = (posIntegration?.metadata || {}) as Record<string, any>;
  const isConnected = posIntegration?.status === 'connected';
  const isErrorState = posIntegration?.status === 'error';
  const hasVaultedKey = Boolean(isConnected && meta.keyHint);
  const accountIdentity =
    posIntegration?.accountIdentity ||
    (isConnected
      ? 'Paanagam POS (பானகம்) - Read-Only Live Feed'
      : 'Not Connected — Select POS Provider & Connect Below');
  const lastTransmissionAt = meta.lastTransmissionAt || posIntegration?.lastSyncAt || null;
  const autoSyncEnabled = Boolean(meta.autoSyncEnabled);

  const [activeTab, setActiveTab] = useState<
    'connection' | 'import' | 'operational' | 'contracts' | 'reports' | 'logs'
  >('connection');
  const [reportWindow, setReportWindow] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [contracts, setContracts] = useState<PosApiContractsResponse | null>(null);
  const [loadingContracts, setLoadingContracts] = useState(false);
  const [opBatchJson, setOpBatchJson] = useState('');
  const [importingOperational, setImportingOperational] = useState(false);

  const [posProvider, setPosProvider] = useState<string>(
    meta.posProvider || 'paanagam_readonly'
  );
  const [baseUrl, setBaseUrl] = useState<string>(
    meta.baseUrl || 'https://pos.paanagam.in'
  );
  const [menuEndpoint, setMenuEndpoint] = useState<string>(
    meta.menuEndpoint || '/integration/localboost/v1/menu'
  );
  const [ordersEndpoint, setOrdersEndpoint] = useState<string>(
    meta.ordersEndpoint || '/integration/localboost/v1/sales/transactions'
  );
  const [authType, setAuthType] = useState<'bearer' | 'api_key_header' | 'basic'>(
    meta.authType || 'bearer'
  );
  const [headerName, setHeaderName] = useState<string>(
    meta.headerName || 'Authorization'
  );
  const [outletId, setOutletId] = useState<string>(meta.outletId || '');
  const [apiKey, setApiKey] = useState<string>('');
  const [showKey, setShowKey] = useState<boolean>(false);
  const [importMenuToCatalog, setImportMenuToCatalog] = useState<boolean>(true);

  const [connecting, setConnecting] = useState<boolean>(false);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [pinging, setPinging] = useState<boolean>(false);
  const [togglingAuto, setTogglingAuto] = useState<boolean>(false);
  const [disconnecting, setDisconnecting] = useState<boolean>(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Read-only Sales & Product Import state (empty by default — no pre-filled mock figures)
  const [impDate, setImpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [impGross, setImpGross] = useState('');
  const [impNet, setImpNet] = useState('');
  const [impTax, setImpTax] = useState('');
  const [impDiscount, setImpDiscount] = useState('');
  const [impOrders, setImpOrders] = useState('');
  const [impDineIn, setImpDineIn] = useState('');
  const [impTakeaway, setImpTakeaway] = useState('');
  const [impUnique, setImpUnique] = useState('');
  const [impRepeat, setImpRepeat] = useState('');
  const [impPeakHour, setImpPeakHour] = useState('');
  const [impTopItemName, setImpTopItemName] = useState('');
  const [impTopItemCategory, setImpTopItemCategory] = useState('');
  const [impTopItemUnits, setImpTopItemUnits] = useState('');
  const [impTopItemRevenue, setImpTopItemRevenue] = useState('');
  const [rawBatchJson, setRawBatchJson] = useState('');
  const [importingBatch, setImportingBatch] = useState(false);

  useEffect(() => {
    const nextMeta = posIntegration?.metadata || {};
    if (nextMeta.posProvider) setPosProvider(String(nextMeta.posProvider));
    if (nextMeta.baseUrl) setBaseUrl(String(nextMeta.baseUrl));
    if (nextMeta.menuEndpoint !== undefined)
      setMenuEndpoint(String(nextMeta.menuEndpoint || ''));
    if (nextMeta.ordersEndpoint !== undefined)
      setOrdersEndpoint(String(nextMeta.ordersEndpoint || ''));
    if (
      nextMeta.authType === 'bearer' ||
      nextMeta.authType === 'api_key_header' ||
      nextMeta.authType === 'basic'
    ) {
      setAuthType(nextMeta.authType);
    }
    if (nextMeta.headerName) setHeaderName(String(nextMeta.headerName));
    if (nextMeta.outletId !== undefined)
      setOutletId(String(nextMeta.outletId || ''));
    if (posIntegration?.status === 'connected' && !nextMeta.lastErrorMessage) {
      setError(null);
    }
  }, [posIntegration?.id, posIntegration?.status, posIntegration?.lastSyncAt]);

  const handleSyncNow = useCallback(
    async (silent = false) => {
      if (!silent) {
        setError(null);
        setNotice(null);
      }
      setSyncing(true);
      try {
        const result = await apiRequest<{
          synced: boolean;
          sync: {
            httpStatus: number;
            latencyMs: number;
            discoveredMenuCount: number;
            importedMenuCount: number;
            ordersCount: number | null;
          };
        }>(`/api/v1/restaurants/${restaurant.id}/pos/sync`, {
          method: 'POST',
          body: JSON.stringify({ importMenuToCatalog }),
        });
        await onRefresh();
        if (!silent) {
          setNotice(
            `Read-only POS sync complete (HTTP ${result.sync.httpStatus}, ${result.sync.latencyMs} ms): ${result.sync.discoveredMenuCount} items scanned, ${result.sync.importedMenuCount} newly imported.`
          );
        }
      } catch (err: any) {
        if (!silent) {
          setError(err?.message || 'POS API sync failed.');
        }
      } finally {
        setSyncing(false);
      }
    },
    [restaurant.id, importMenuToCatalog, onRefresh]
  );

  // Automated 15-minute background read-only POS synchronisation when enabled & connected
  useEffect(() => {
    if (!isConnected || !autoSyncEnabled) return;
    const timer = window.setInterval(() => {
      void handleSyncNow(true);
    }, 15 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [isConnected, autoSyncEnabled, handleSyncNow]);

  const activePreset =
    POS_PRESETS.find((p) => p.id === posProvider) || POS_PRESETS[0];

  const handleSelectProvider = (nextProvider: string) => {
    setPosProvider(nextProvider);
    setError(null);
    const preset = POS_PRESETS.find((p) => p.id === nextProvider);
    if (preset && !isConnected) {
      setAuthType(preset.authType);
      setHeaderName(preset.headerName);
    }
  };

  const handleConnect = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!baseUrl.trim()) {
      setError('POS API Base URL is required.');
      return;
    }
    const requiresExplicitKey =
      !hasVaultedKey && posProvider !== 'paanagam_readonly';
    if (!apiKey.trim() && requiresExplicitKey) {
      setError('POS API key or bearer token is required for external POS providers.');
      return;
    }

    setConnecting(true);
    try {
      const result = await apiRequest<{
        connected: boolean;
        sync: {
          httpStatus: number;
          latencyMs: number;
          discoveredMenuCount: number;
          importedMenuCount: number;
          ordersCount: number | null;
        };
      }>(`/api/v1/restaurants/${restaurant.id}/pos/connect`, {
        method: 'POST',
        body: JSON.stringify({
          posProvider,
          baseUrl: baseUrl.trim(),
          menuEndpoint: menuEndpoint.trim(),
          ordersEndpoint: ordersEndpoint.trim(),
          authType,
          headerName: headerName.trim(),
          outletId: outletId.trim(),
          apiKey: apiKey.trim(),
          importMenuToCatalog,
        }),
      });
      setApiKey('');
      setShowKey(false);
      await onRefresh();
      setNotice(
        `Connected ${activePreset.label} in strict READ-ONLY mode (HTTP ${result.sync.httpStatus}, ${result.sync.latencyMs} ms). Discovered ${result.sync.discoveredMenuCount} catalog items.`
      );
    } catch (err: any) {
      setError(err?.message || 'Unable to verify or connect POS API endpoint.');
    } finally {
      setConnecting(false);
    }
  };

  const handlePingConnection = async () => {
    setPinging(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        httpStatus: number | null;
        latencyMs: number;
        checkedAt: string;
        errorMessage: string | null;
      }>(`/api/v1/restaurants/${restaurant.id}/pos/ping`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await onRefresh();
      if (res.ok) {
        setNotice(
          `Live connection verified via read-only GET (HTTP ${res.httpStatus}, ${res.latencyMs} ms).`
        );
      } else {
        setError(res.errorMessage || 'POS endpoint probe failed.');
      }
    } catch (err: any) {
      setError(err?.message || 'POS health check failed.');
    } finally {
      setPinging(false);
    }
  };

  const handleToggleAutoSync = async () => {
    setTogglingAuto(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/pos/toggle-autosync`, {
        method: 'POST',
        body: JSON.stringify({ autoSyncEnabled: !autoSyncEnabled }),
      });
      await onRefresh();
      setNotice(
        !autoSyncEnabled
          ? 'Automated 15-minute read-only POS synchronisation enabled.'
          : 'Automated POS synchronisation paused.'
      );
    } catch (err: any) {
      setError(err?.message || 'Failed to update automated sync setting.');
    } finally {
      setTogglingAuto(false);
    }
  };

  const handleDisconnect = async () => {
    setError(null);
    setNotice(null);
    setDisconnecting(true);
    try {
      await apiRequest(`/api/v1/restaurants/${restaurant.id}/pos/disconnect`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setConfirmDisconnect(false);
      setApiKey('');
      await onRefresh();
      setNotice('POS API disconnected and encrypted credentials revoked.');
    } catch (err: any) {
      setError(err?.message || 'Failed to disconnect POS API.');
    } finally {
      setDisconnecting(false);
    }
  };

  const handleImportReadOnlyBatch = async (e: FormEvent) => {
    e.preventDefault();
    setImportingBatch(true);
    setError(null);
    setNotice(null);
    try {
      let payload: {
        sourceProvider: string;
        salesSummaries: any[];
        productStats: any[];
      };

      if (rawBatchJson.trim()) {
        const parsed = JSON.parse(rawBatchJson.trim());
        payload = {
          sourceProvider: parsed.sourceProvider || activePreset.label,
          salesSummaries: Array.isArray(parsed.salesSummaries) ? parsed.salesSummaries : [],
          productStats: Array.isArray(parsed.productStats) ? parsed.productStats : [],
        };
      } else {
        const ordersNum = Math.max(1, Number(impOrders) || 0);
        const morning = Math.round(ordersNum * 0.22);
        const lunch = Math.round(ordersNum * 0.28);
        const eveningPeak = Math.max(1, ordersNum - morning - lunch);

        payload = {
          sourceProvider: activePreset.label,
          salesSummaries: [
            {
              periodDate: impDate,
              periodType: 'daily',
              grossSales: Number(impGross) || 0,
              netSales: Number(impNet) || 0,
              taxAmount: Number(impTax) || 0,
              discountAmount: Number(impDiscount) || 0,
              orderCount: Number(impOrders) || 0,
              dineInOrders: Number(impDineIn) || 0,
              takeawayOrders: Number(impTakeaway) || 0,
              uniqueCustomers: Number(impUnique) || 0,
              repeatCustomers: Number(impRepeat) || 0,
              peakHour: impPeakHour,
              hourlyOrders: {
                '10:00': morning,
                '13:00': lunch,
                [impPeakHour.slice(0, 5) || '18:00']: eveningPeak,
              },
            },
          ],
          productStats: impTopItemName.trim()
            ? [
                {
                  periodDate: impDate,
                  itemName: impTopItemName.trim(),
                  category: impTopItemCategory.trim() || 'POS Menu',
                  unitsSold: Number(impTopItemUnits) || 0,
                  revenue: Number(impTopItemRevenue) || 0,
                },
              ]
            : [],
        };
      }

      const res = await apiRequest<{
        imported: boolean;
        recordsFetched: number;
        recordsImported: number;
        duplicatesSkipped: number;
      }>(`/api/v1/restaurants/${restaurant.id}/pos/import-readonly`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setRawBatchJson('');
      await onRefresh();
      setNotice(
        `Read-only POS import processed ${res.recordsFetched} record(s): ${res.recordsImported} imported, ${res.duplicatesSkipped} duplicate(s) automatically skipped via SHA-256 deduplication.`
      );
    } catch (err: any) {
      setError(err?.message || 'Invalid JSON or failed to import read-only POS batch.');
    } finally {
      setImportingBatch(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'contracts' && !contracts) {
      setLoadingContracts(true);
      apiRequest<PosApiContractsResponse>(
        `/api/v1/restaurants/${restaurant.id}/pos/contracts`
      )
        .then(setContracts)
        .catch((err: any) => setError(err?.message || 'Failed to load POS API contracts.'))
        .finally(() => setLoadingContracts(false));
    }
  }, [activeTab, contracts, restaurant.id]);

  const handleImportOperationalBatch = async (e: FormEvent) => {
    e.preventDefault();
    if (!opBatchJson.trim()) {
      setError('Paste a valid operational JSON payload exported from your POS.');
      return;
    }
    setImportingOperational(true);
    setError(null);
    setNotice(null);
    try {
      const parsed = JSON.parse(opBatchJson.trim());
      const res = await apiRequest<{
        imported: boolean;
        recordsFetched: number;
        recordsImported: number;
        duplicatesSkipped: number;
      }>(`/api/v1/restaurants/${restaurant.id}/pos/import-operational`, {
        method: 'POST',
        body: JSON.stringify(parsed),
      });
      await onRefresh();
      setNotice(
        `Operational batch processed ${res.recordsFetched} record(s): ${res.recordsImported} imported, ${res.duplicatesSkipped} duplicates skipped via SHA-256.`
      );
    } catch (err: any) {
      setError(err?.message || 'Operational batch import failed. Verify JSON structure.');
    } finally {
      setImportingOperational(false);
    }
  };

  // Aggregated Daily / Weekly / Monthly Reports
  const aggregatedReports = useMemo(() => {
    const buckets = new Map<
      string,
      {
        period: string;
        grossSales: number;
        netSales: number;
        taxAmount: number;
        discountAmount: number;
        orderCount: number;
      }
    >();

    for (const s of salesSummaries) {
      const key =
        reportWindow === 'daily'
          ? s.periodDate.slice(0, 10)
          : reportWindow === 'weekly'
            ? getIsoWeekKey(s.periodDate)
            : s.periodDate.slice(0, 7);

      const cur = buckets.get(key) || {
        period: key,
        grossSales: 0,
        netSales: 0,
        taxAmount: 0,
        discountAmount: 0,
        orderCount: 0,
      };
      cur.grossSales += Number(s.grossSales || 0);
      cur.netSales += Number(s.netSales || 0);
      cur.taxAmount += Number(s.taxAmount || 0);
      cur.discountAmount += Number(s.discountAmount || 0);
      cur.orderCount += Number(s.orderCount || 0);
      buckets.set(key, cur);
    }

    return Array.from(buckets.values())
      .sort((a, b) => a.period.localeCompare(b.period))
      .map((row) => ({
        ...row,
        aov: row.orderCount > 0 ? Math.round(row.netSales / row.orderCount) : 0,
      }));
  }, [salesSummaries, reportWindow]);

  const handleDownloadPosReportCsv = () => {
    const rows: string[][] = [
      [
        'Window',
        'Period',
        'Gross Sales (INR)',
        'Net Sales (INR)',
        'Tax (INR)',
        'Discounts (INR)',
        'Orders',
        'Avg Order Value (INR)',
      ],
      ...aggregatedReports.map((r) => [
        reportWindow,
        r.period,
        String(Math.round(r.grossSales)),
        String(Math.round(r.netSales)),
        String(Math.round(r.taxAmount)),
        String(Math.round(r.discountAmount)),
        String(r.orderCount),
        String(r.aov),
      ]),
    ];
    const csv = rows
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `localboost-pos-${reportWindow}-report-${restaurant.id}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const posAuditLogs = useMemo(
    () =>
      auditLogs.filter(
        (l) =>
          l.action.includes('pos') ||
          l.entityType.includes('pos') ||
          (l.entityType === 'integration' && l.action.includes('pos'))
      ),
    [auditLogs]
  );

  const existingMenuNameSet = useMemo(
    () => new Set(menuItems.map((m) => m.name.trim().toLowerCase())),
    [menuItems]
  );
  const previewItems = Array.isArray(meta.syncedMenuPreview) ? meta.syncedMenuPreview : [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">
            POS Integrations (Read-Only)
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Encrypted POS API credentials, live connection monitoring, sales &amp; product imports, daily/weekly/monthly reports, duplicate prevention, and audit logs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(isConnected || isErrorState) && (
            <>
              <button
                type="button"
                onClick={handlePingConnection}
                disabled={pinging || syncing}
                className="px-3 py-2 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5" />
                <span>{pinging ? 'Probing...' : 'Ping Connection'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleSyncNow(false)}
                disabled={syncing || disconnecting}
                className="px-3.5 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white rounded-md inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'Syncing Read-Only...' : 'Sync POS Data Now'}</span>
              </button>

              {!confirmDisconnect ? (
                <button
                  type="button"
                  onClick={() => setConfirmDisconnect(true)}
                  disabled={disconnecting}
                  className="px-3.5 py-2 text-xs font-medium border border-red-300 text-red-700 hover:bg-red-50 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>Disconnect</span>
                </button>
              ) : (
                <div className="inline-flex items-center gap-2 bg-red-50 border border-red-200 px-3 py-1.5 rounded-md">
                  <span className="text-xs text-red-800">Revoke key?</span>
                  <button
                    type="button"
                    onClick={handleDisconnect}
                    disabled={disconnecting}
                    className="px-2.5 py-1 text-xs font-medium bg-red-700 hover:bg-red-800 text-white rounded cursor-pointer"
                  >
                    {disconnecting ? 'Revoking...' : 'Confirm'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDisconnect(false)}
                    className="px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* LIVE POS CONNECTION INDICATOR CARD (Unified Truth State — Never Contradicts Error Banner) */}
      <div
        className={`bg-white border rounded-lg p-5 flex flex-wrap items-center justify-between gap-5 ${
          isConnected && !error
            ? 'border-emerald-300'
            : isConnected && error
              ? 'border-amber-300'
              : 'border-red-300'
        }`}
        role="status"
        aria-live="polite"
      >
        <div className="flex items-start gap-4">
          <div
            className={`w-11 h-11 rounded-md flex items-center justify-center shrink-0 border ${
              isConnected && !error
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : isConnected && error
                  ? 'bg-amber-50 border-amber-200 text-amber-700'
                  : 'bg-red-50 border-red-200 text-red-700'
            }`}
            aria-label={
              isConnected && !error
                ? 'Green live POS status icon'
                : isConnected && error
                  ? 'Amber attention POS status icon'
                  : 'Red disconnected POS status icon'
            }
          >
            {isConnected && !error ? (
              <CheckCircle2 className="w-6 h-6 text-emerald-600" />
            ) : isConnected && error ? (
              <AlertTriangle className="w-6 h-6 text-amber-600" />
            ) : (
              <XCircle className="w-6 h-6 text-red-600" />
            )}
          </div>

          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Live POS Connection Indicator
              </span>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span
                className={`text-xs font-semibold ${
                  isConnected && !error
                    ? 'text-emerald-700'
                    : isConnected && error
                      ? 'text-amber-700'
                      : 'text-red-700'
                }`}
              >
                {isConnected && !error
                  ? 'GREEN · ONLINE (READ-ONLY GET)'
                  : isConnected && error
                    ? 'AMBER · CONNECTED WITH ACTIVE SYNC WARNING'
                    : isErrorState
                      ? 'RED · CONNECTION ERROR (PROBE FAILED)'
                      : 'RED · OFFLINE / NOT CONNECTED'}
              </span>
            </div>

            <p className="text-sm font-semibold text-slate-900">
              {accountIdentity}
            </p>

            {isErrorState && meta.lastErrorMessage && (
              <p className="text-xs font-medium text-red-700">
                Last Probe Error: {String(meta.lastErrorMessage)}
              </p>
            )}

            <p className="text-xs text-slate-600">
              <span>Last Successful Data Transmission: </span>
              <strong className="font-mono tabular-nums text-slate-900">
                {lastTransmissionAt
                  ? `${new Date(lastTransmissionAt).toLocaleString()} (${formatRelativeAge(lastTransmissionAt)})`
                  : 'Never — awaiting first verified POS transmission'}
              </strong>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="space-y-1 text-right">
            <div className="font-mono tabular-nums text-slate-800">
              {meta.lastHttpStatus ? `HTTP ${meta.lastHttpStatus}` : 'No HTTP Probe Yet'}
              {typeof meta.lastLatencyMs === 'number' ? ` · ${meta.lastLatencyMs} ms` : ''}
            </div>
            <div className="text-slate-500 inline-flex items-center gap-1">
              <Lock className="w-3 h-3 text-emerald-700" />
              <span>Read-Only Enforced · Zero POS Writes</span>
            </div>
          </div>

          {isConnected && (
            <button
              type="button"
              disabled={togglingAuto}
              onClick={handleToggleAutoSync}
              className={`px-3 py-2 text-xs font-medium rounded-md border cursor-pointer ${
                autoSyncEnabled
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              {autoSyncEnabled ? 'Auto-Sync: Every 15m (Active)' : 'Enable 15m Auto-Sync'}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg flex items-start justify-between gap-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-xs font-medium text-red-700 hover:text-red-900 underline shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {notice && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm rounded-lg flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* Telemetry Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <p className="text-xs text-slate-500">Credential Vault</p>
          <p className="text-sm font-semibold text-slate-900 inline-flex items-center gap-1.5">
            <ShieldCheck
              className={`w-4 h-4 ${
                hasVaultedKey || (isConnected && posProvider === 'paanagam_readonly')
                  ? 'text-emerald-700'
                  : 'text-slate-400'
              }`}
            />
            <span>
              {hasVaultedKey
                ? 'AES-256-GCM Encrypted'
                : isConnected && posProvider === 'paanagam_readonly'
                  ? 'Built-In Handshake Active'
                  : 'Awaiting Verified Connection'}
            </span>
          </p>
          <p className="text-xs font-mono text-slate-500">
            Key Hint: {hasVaultedKey ? meta.keyHint : posProvider === 'paanagam_readonly' && isConnected ? 'Server handshake' : 'Not vaulted yet'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <p className="text-xs text-slate-500">Sales Summary Batches</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {salesSummaries.length}
          </p>
          <p className="text-xs text-slate-500">
            Order volume:{' '}
            <span className="font-mono">
              {salesSummaries.reduce((a, s) => a + Number(s.orderCount || 0), 0)}
            </span>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <p className="text-xs text-slate-500">Product Performance SKUs</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {productStats.length}
          </p>
          <p className="text-xs text-slate-500">
            Catalog items synced: <span className="font-mono">{meta.discoveredMenuCount ?? 0}</span>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
          <p className="text-xs text-slate-500">Duplicate Prevention</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {syncLogs.reduce((acc, l) => acc + Number(l.duplicatesSkipped || 0), 0)}
          </p>
          <p className="text-xs text-slate-500">SHA-256 duplicate records skipped</p>
        </div>
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="border-b border-slate-200 flex flex-wrap gap-6">
        {(
          [
            { id: 'connection', label: 'Provider Connection & Catalog' },
            { id: 'import', label: 'Sales & Product Read-Only Import' },
            { id: 'operational', label: 'Operational Feeds (Payments, BOM, FIFO, Stock & OpEx)' },
            { id: 'contracts', label: 'Read-Only API Contracts (17)' },
            { id: 'reports', label: 'Daily / Weekly / Monthly Reports' },
            { id: 'logs', label: `Sync Errors & Audit Logs (${syncLogs.length + posAuditLogs.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`pb-3 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
              activeTab === tab.id
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: CONNECTION & CATALOG */}
      {activeTab === 'connection' && (
        <div className="space-y-6">
          <form
            onSubmit={handleConnect}
            className="bg-white border border-slate-200 rounded-lg p-6 space-y-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
                  <Server className="w-4 h-4 text-slate-600" />
                  <span>POS REST Endpoint &amp; Encrypted Credentials</span>
                </h2>
                <p className="text-xs text-slate-500 mt-1">{activePreset.helperNote}</p>
              </div>
              <span className="text-[11px] font-mono text-slate-600 bg-slate-100 px-2.5 py-1 rounded">
                READ-ONLY · HTTP GET ONLY · SSRF-Guarded
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  POS Provider
                </label>
                <select
                  value={posProvider}
                  onChange={(e) => handleSelectProvider(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                >
                  {POS_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  POS API Base URL *
                </label>
                <input
                  type="url"
                  required
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder={activePreset.baseUrlPlaceholder}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Menu / Catalog GET Endpoint Path
                </label>
                <input
                  type="text"
                  value={menuEndpoint}
                  onChange={(e) => setMenuEndpoint(e.target.value)}
                  placeholder={activePreset.menuPlaceholder}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Order Statistics GET Endpoint Path (Optional)
                </label>
                <input
                  type="text"
                  value={ordersEndpoint}
                  onChange={(e) => setOrdersEndpoint(e.target.value)}
                  placeholder={activePreset.ordersPlaceholder}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Authentication Scheme
                </label>
                <select
                  value={authType}
                  onChange={(e) =>
                    setAuthType(e.target.value as 'bearer' | 'api_key_header' | 'basic')
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                >
                  <option value="bearer">Bearer Token (Authorization: Bearer ...)</option>
                  <option value="api_key_header">Custom API Key Header</option>
                  <option value="basic">HTTP Basic Auth (username:password)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Auth Header Name
                </label>
                <input
                  type="text"
                  value={headerName}
                  onChange={(e) => setHeaderName(e.target.value)}
                  placeholder={authType === 'api_key_header' ? 'X-API-Key' : 'Authorization'}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Read-Only API Key / Access Token{' '}
                  {hasVaultedKey
                    ? '(Leave blank to keep vaulted key)'
                    : posProvider === 'paanagam_readonly'
                      ? '(Optional — leave blank to use persistent Paanagam signing key)'
                      : '*'}
                </label>
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    required={!hasVaultedKey && posProvider !== 'paanagam_readonly'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={
                      hasVaultedKey
                        ? `Vaulted key (${meta.keyHint}) active — enter new key to rotate`
                        : posProvider === 'paanagam_readonly'
                          ? 'Leave blank for built-in Paanagam POS handshake or enter custom key'
                          : 'Paste your read-only POS API credential'
                    }
                    autoComplete="off"
                    className="w-full pl-3 pr-9 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label={showKey ? 'Hide API key' : 'Show API key'}
                  >
                    {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Outlet / Store Mapping ID (Optional)
                </label>
                <input
                  type="text"
                  value={outletId}
                  onChange={(e) => setOutletId(e.target.value)}
                  placeholder="e.g. paanagam_valaiyappatti_01"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-100">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={importMenuToCatalog}
                  onChange={(e) => setImportMenuToCatalog(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>
                  Import newly discovered POS menu items into Paanagam Intelligence catalog (deduplicated)
                </span>
              </label>

              <button
                type="submit"
                disabled={connecting}
                className="px-4 py-2 text-xs font-medium bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white rounded-md inline-flex items-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>
                  {connecting
                    ? 'Verifying Read-Only GET & Encrypting...'
                    : isConnected
                      ? 'Update Credentials & Re-Sync'
                      : 'Test & Connect Read-Only POS'}
                </span>
              </button>
            </div>
          </form>

          {/* Discovered POS Catalog Preview */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
                <Terminal className="w-4 h-4 text-slate-600" />
                <span>Synced POS Catalog Preview ({menuItems.length} Total Menu Items)</span>
              </h2>
            </div>

            {previewItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                {isConnected
                  ? 'POS API responded, but no catalog array was returned on the configured Menu path.'
                  : 'Connect your read-only POS REST endpoint above to preview live catalog items.'}
              </div>
            ) : (
              <ResponsiveTableContainer>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <th className="py-2.5 px-4 font-medium">External ID</th>
                      <th className="py-2.5 px-4 font-medium">Item Name</th>
                      <th className="py-2.5 px-4 font-medium">Category</th>
                      <th className="py-2.5 px-4 font-medium">Price</th>
                      <th className="py-2.5 px-4 font-medium">Catalog Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {previewItems.map((item) => {
                      const inProfile = existingMenuNameSet.has(
                        item.name.trim().toLowerCase()
                      );
                      return (
                        <tr key={`${item.externalId}-${item.name}`}>
                          <td className="py-2.5 px-4 font-mono text-slate-500">
                            {item.externalId}
                          </td>
                          <td className="py-2.5 px-4 font-medium text-slate-900">{item.name}</td>
                          <td className="py-2.5 px-4 text-slate-600">{item.category}</td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-900">
                            {item.price}
                          </td>
                          <td className="py-2.5 px-4">
                            <StatusText
                              status={inProfile ? 'pass' : 'pending'}
                              customLabel={inProfile ? 'Imported' : 'Preview'}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </ResponsiveTableContainer>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: READ-ONLY SALES SUMMARY & PRODUCT PERFORMANCE IMPORT */}
      {activeTab === 'import' && (
        <form
          onSubmit={handleImportReadOnlyBatch}
          className="bg-white border border-slate-200 rounded-lg p-6 space-y-5"
        >
          <div className="border-b border-slate-100 pb-3">
            <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-slate-700" />
              <span>Sales Summary &amp; Product Performance Import (SHA-256 Deduplicated)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Query and reconcile verified daily POS Z-report summaries and SKU velocity in Paanagam Intelligence without writing to or altering your POS database. Re-submitting identical batches safely skips duplicates.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Business Date *
              </label>
              <input
                type="date"
                value={impDate}
                onChange={(e) => setImpDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Gross Sales (₹)
              </label>
              <input
                type="number"
                min={0}
                value={impGross}
                onChange={(e) => setImpGross(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Net Sales (₹)
              </label>
              <input
                type="number"
                min={0}
                value={impNet}
                onChange={(e) => setImpNet(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tax (₹)</label>
              <input
                type="number"
                min={0}
                value={impTax}
                onChange={(e) => setImpTax(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Discounts (₹)
              </label>
              <input
                type="number"
                min={0}
                value={impDiscount}
                onChange={(e) => setImpDiscount(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Total Orders
              </label>
              <input
                type="number"
                min={0}
                value={impOrders}
                onChange={(e) => setImpOrders(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Dine-In Orders
              </label>
              <input
                type="number"
                min={0}
                value={impDineIn}
                onChange={(e) => setImpDineIn(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Takeaway Orders
              </label>
              <input
                type="number"
                min={0}
                value={impTakeaway}
                onChange={(e) => setImpTakeaway(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Unique Diners
              </label>
              <input
                type="number"
                min={0}
                value={impUnique}
                onChange={(e) => setImpUnique(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Repeat Diners
              </label>
              <input
                type="number"
                min={0}
                value={impRepeat}
                onChange={(e) => setImpRepeat(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-slate-100">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Peak Service Hour
              </label>
              <input
                type="text"
                value={impPeakHour}
                onChange={(e) => setImpPeakHour(e.target.value)}
                placeholder="18:00-19:00"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div className="lg:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Product SKU Name
              </label>
              <input
                type="text"
                value={impTopItemName}
                onChange={(e) => setImpTopItemName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Units Sold</label>
              <input
                type="number"
                min={0}
                value={impTopItemUnits}
                onChange={(e) => setImpTopItemUnits(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                SKU Revenue (₹)
              </label>
              <input
                type="number"
                min={0}
                value={impTopItemRevenue}
                onChange={(e) => setImpTopItemRevenue(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Optional Bulk Read-Only JSON Payload (Overrides single-day fields when provided)
            </label>
            <textarea
              rows={3}
              value={rawBatchJson}
              onChange={(e) => setRawBatchJson(e.target.value)}
              placeholder='{"sourceProvider":"Paanagam POS","salesSummaries":[{"periodDate":"2026-12-01","grossSales":16200,"netSales":15400,"orderCount":74}],"productStats":[{"periodDate":"2026-12-01","itemName":"Nannari Sarbath","unitsSold":38,"revenue":2660}]}'
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={importingBatch}
              className="px-4 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-md cursor-pointer"
            >
              {importingBatch
                ? 'Importing & Checking SHA-256 Hashes...'
                : 'Import Read-Only POS Batch'}
            </button>
          </div>
        </form>
      )}

      {/* TAB 2B: OPERATIONAL FEEDS IMPORT (Payments, BOM, FIFO Lots, Stock/Wastage, Expenses) */}
      {activeTab === 'operational' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="bg-white border border-slate-200 rounded-lg p-3.5">
              <p className="text-[11px] text-slate-500">Cash/UPI Closings</p>
              <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                {workspace.posPaymentSummaries?.length ?? 0}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3.5">
              <p className="text-[11px] text-slate-500">Recipes &amp; BOM</p>
              <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                {workspace.posRecipesBom?.length ?? 0}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3.5">
              <p className="text-[11px] text-slate-500">FIFO Purchase Lots</p>
              <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                {workspace.posPurchaseLots?.length ?? 0}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3.5">
              <p className="text-[11px] text-slate-500">Stock &amp; Wastage Logs</p>
              <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                {workspace.posStockMovements?.length ?? 0}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3.5">
              <p className="text-[11px] text-slate-500">OpEx / Labour / LPG</p>
              <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                {workspace.posOperatingExpenses?.length ?? 0}
              </p>
            </div>
          </div>

          <form
            onSubmit={handleImportOperationalBatch}
            className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Import Operational Telemetry (Strict FIFO, Read-Only &amp; Deduplicated)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Ingests Payment/Cash Closing, Recipes &amp; Sub-Recipe BOM, Chronological FIFO Purchase Lots, Stock Transfers/Consumption/Wastage, and Operating/Labour/LPG Expenses.
                </p>
              </div>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-[11px] text-slate-600">
              Accounting Guardrails Enforced: Purchases are NOT counted as immediate COGS or OpEx; internal stock transfers are NEVER counted as purchases; wastage is separately valued at chronological FIFO unit cost.
            </div>

            <textarea
              rows={12}
              value={opBatchJson}
              onChange={(e) => setOpBatchJson(e.target.value)}
              placeholder='{"sourceProvider":"Paanagam POS Operational","paymentSummaries":[...],"purchaseLots":[...],"recipesBom":[...],"stockMovements":[...],"operatingExpenses":[...]}'
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
            />

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={importingOperational}
                className="px-4 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white rounded-md cursor-pointer"
              >
                {importingOperational
                  ? 'Importing Operational Telemetry...'
                  : 'Import Operational Read-Only Batch'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 2C: READ-ONLY API CONTRACTS (7 EXISTING + 10 OPERATIONAL) */}
      {activeTab === 'contracts' && (
        <div className="space-y-6">
          {loadingContracts ? (
            <div className="bg-white border border-slate-200 rounded-lg p-6 text-xs text-slate-500">
              Loading Paanagam POS Read-Only API contracts...
            </div>
          ) : contracts ? (
            <>
              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Documented Existing Paanagam Resources ({contracts.documentedExistingResources.length})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    System of Record: {contracts.systemOfRecord} · Mode: {contracts.accessMode}
                  </p>
                </div>
                <ResponsiveTableContainer>
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                        <th className="py-2 px-3 font-medium">Resource</th>
                        <th className="py-2 px-3 font-medium">Method &amp; Path</th>
                        <th className="py-2 px-3 font-medium">Status</th>
                        <th className="py-2 px-3 font-medium">Purpose</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {contracts.documentedExistingResources.map((r) => (
                        <tr key={r.resource}>
                          <td className="py-2 px-3 font-medium text-slate-900">{r.resource}</td>
                          <td className="py-2 px-3 font-mono text-blue-800">
                            {r.method} {r.path}
                          </td>
                          <td className="py-2 px-3 font-mono text-emerald-700">{r.status}</td>
                          <td className="py-2 px-3 text-slate-600">{r.purpose}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ResponsiveTableContainer>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Extended Read-Only Operational Contracts ({contracts.additionalOperationalContracts.length})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Strict read-only GET contracts designed for FIFO lot costing, BOM yield, stock movements, expenses, labour, LPG, and cash closing.
                  </p>
                </div>
                <div className="space-y-3">
                  {contracts.additionalOperationalContracts.map((c) => (
                    <div key={c.resource} className="border border-slate-200 rounded-lg p-4 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">{c.resource}</span>
                        <span className="font-mono text-blue-800">{c.method} {c.path}</span>
                      </div>
                      <p className="text-slate-600">
                        <strong className="text-slate-800">Accounting Rule:</strong> {c.accountingRule}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        Query Params: {c.requiredQueryParams.join(', ')}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* TAB 3: DAILY, WEEKLY & MONTHLY POS REPORTS */}
      {activeTab === 'reports' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Daily, Weekly &amp; Monthly POS Reports
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Aggregated order statistics, net sales, taxes, discounts, and AOV from verified read-only POS imports.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(['daily', 'weekly', 'monthly'] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setReportWindow(w)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer ${
                      reportWindow === w
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {w}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleDownloadPosReportCsv}
                  disabled={aggregatedReports.length === 0}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-800 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export {reportWindow} CSV</span>
                </button>
              </div>
            </div>

            {aggregatedReports.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No POS sales summaries available yet. Import a read-only POS summary batch in the Import tab.
              </div>
            ) : (
              <>
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={aggregatedReports}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="period" tick={{ fontSize: 11, fill: '#475569' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                      <Tooltip
                        formatter={(val: any) => [`₹${Number(val).toLocaleString('en-IN')}`, 'Net Sales']}
                      />
                      <Bar dataKey="netSales" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <ResponsiveTableContainer>
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                        <th className="py-2.5 px-4 font-medium">Period ({reportWindow})</th>
                        <th className="py-2.5 px-4 font-medium">Gross Sales</th>
                        <th className="py-2.5 px-4 font-medium">Net Sales</th>
                        <th className="py-2.5 px-4 font-medium">Taxes</th>
                        <th className="py-2.5 px-4 font-medium">Discounts</th>
                        <th className="py-2.5 px-4 font-medium">Orders</th>
                        <th className="py-2.5 px-4 font-medium text-right">Avg Order Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {aggregatedReports.map((r) => (
                        <tr key={r.period}>
                          <td className="py-2.5 px-4 font-mono font-medium text-slate-900">
                            {r.period}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">
                            ₹{Math.round(r.grossSales).toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums font-medium text-slate-900">
                            ₹{Math.round(r.netSales).toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">
                            ₹{Math.round(r.taxAmount).toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">
                            ₹{Math.round(r.discountAmount).toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-900">
                            {r.orderCount}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-900">
                            ₹{r.aov}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ResponsiveTableContainer>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: SYNC ERROR HANDLING, DUPLICATE PREVENTION & AUDIT LOGS */}
      {activeTab === 'logs' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-semibold text-slate-900">
                POS Synchronisation, Duplicate Prevention &amp; Error Logs
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Immutable execution log for read-only API syncs, connection probes, and SHA-256 deduplicated imports.
              </p>
            </div>

            {syncLogs.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No POS sync events recorded yet.
              </div>
            ) : (
              <ResponsiveTableContainer>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <th className="py-2.5 px-4 font-medium">Timestamp</th>
                      <th className="py-2.5 px-4 font-medium">Provider &amp; Mode</th>
                      <th className="py-2.5 px-4 font-medium">Status</th>
                      <th className="py-2.5 px-4 font-medium">HTTP / Latency</th>
                      <th className="py-2.5 px-4 font-medium">Imported / Deduped</th>
                      <th className="py-2.5 px-4 font-medium">Diagnostic Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {syncLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4 text-slate-900">
                          {log.provider} ·{' '}
                          <span className="font-mono text-slate-500">{log.mode}</span>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <StatusText
                            status={
                              log.status === 'success'
                                ? 'pass'
                                : log.status === 'partial'
                                  ? 'warning'
                                  : 'fail'
                            }
                            customLabel={log.status}
                          />
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {log.httpStatus ? `HTTP ${log.httpStatus}` : '—'} · {log.latencyMs} ms
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                          +{log.recordsImported} / {log.duplicatesSkipped} skipped
                        </td>
                        <td className="py-2.5 px-4 text-slate-600">
                          {log.errorMessage || 'Read-only transmission verified'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ResponsiveTableContainer>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-semibold text-slate-900">
                POS Security &amp; Governance Audit Trail
              </h2>
            </div>
            {posAuditLogs.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No POS audit events recorded yet.
              </div>
            ) : (
              <ResponsiveTableContainer>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <th className="py-2.5 px-4 font-medium">Timestamp</th>
                      <th className="py-2.5 px-4 font-medium">Action</th>
                      <th className="py-2.5 px-4 font-medium">Entity</th>
                      <th className="py-2.5 px-4 font-medium">Actor UID</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {posAuditLogs.map((a) => (
                      <tr key={a.id}>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">
                          {new Date(a.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4 font-mono font-medium text-slate-900">
                          {a.action}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600">
                          {a.entityType} #{a.entityId}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-500">{a.actorUid}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ResponsiveTableContainer>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
