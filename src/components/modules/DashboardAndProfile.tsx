import React, { useEffect, useRef, useState } from 'react';
import {
  apiRequest,
  type GmbConnectionStatusResponse,
  type Integration,
  type MetaDiagnosticsReport,
  type WhatsAppDiagnosticsReport,
  type WorkspaceData,
} from '../../lib/api';
import { SmartGmbConnectionPanel } from '../SmartGmbConnectionPanel';
import { GoogleSeoAuditWidget } from '../GoogleSeoAuditWidget';
import { WhatsAppStatusCard } from '../WhatsAppStatusCard';
import { WhatsAppInboxCard } from '../WhatsAppInboxCard';
import { WhatsAppAutoRepliesConfigCard } from '../WhatsAppAutoRepliesConfigCard';
import { WhatsAppInquiryAnalyticsDashboard } from '../WhatsAppInquiryAnalyticsDashboard';
import {
  Activity,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Copy,
  Database,
  Globe,
  Link2,
  MapPin,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  UtensilsCrossed,
  XCircle,
} from 'lucide-react';

const DEFAULT_META_ID = (import.meta.env.VITE_META_APP_ID || '29188659877407279').trim();

interface DbDiagnosticsResponse {
  status: 'healthy' | 'degraded' | 'error';
  region: string;
  engine: string;
  latencyMs: number;
  checkedAt: string;
  error?: string;
}

export function OverviewDashboardView({
  workspace,
  userRole,
  onRefresh,
  onNavigate,
  onSelectRestaurant,
}: {
  workspace: WorkspaceData;
  userRole: 'owner' | 'manager' | 'operator';
  onRefresh: () => Promise<void>;
  onNavigate: (moduleId: string) => void;
  onSelectRestaurant?: (restaurantId: number) => Promise<void>;
}) {
  const [showNewRestaurant, setShowNewRestaurant] = useState(false);
  const [creatingRestaurant, setCreatingRestaurant] = useState(false);
  const [newRestForm, setNewRestForm] = useState({
    name: '',
    city: 'Namakkal',
    address: '',
    phone: '',
    cuisines: 'South Indian, Heritage Beverages',
    serviceArea: 'Valaiyappatti, Namakkal',
    website: '',
  });

  const [dbDiag, setDbDiag] = useState<DbDiagnosticsResponse | null>(null);
  const [checkingDb, setCheckingDb] = useState(false);
  const [connectingPos, setConnectingPos] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  const posIntegrations = workspace.integrations.filter((i) => i.provider === 'pos');
  const posIntegration =
    posIntegrations.find((i) => i.status === 'connected') ||
    posIntegrations.find((i) => i.status === 'error') ||
    posIntegrations[0];
  const gmbIntegration = workspace.integrations.find((i) => i.provider === 'google_business');
  const posConnected = posIntegration?.status === 'connected';
  const posErrored = posIntegration?.status === 'error';
  const gmbConnected = gmbIntegration?.status === 'connected';

  const totalNetPosSales = workspace.posSalesSummaries
    .filter((s) => s.periodType === 'daily')
    .reduce((sum, s) => sum + Number(s.netSales || 0), 0);

  const openRecs = workspace.recommendations.filter((r) => r.status === 'open').slice(0, 4);
  const pendingContent = workspace.contentItems.filter(
    (c) => c.approvalStatus === 'pending_approval' || c.approvalStatus === 'ready_for_review'
  );
  const pendingExternal = workspace.externalActionApprovals.filter(
    (a) => a.status === 'pending_owner_approval'
  );

  const handleCreateRestaurant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRestForm.name.trim()) return;
    setCreatingRestaurant(true);
    setBannerError(null);
    try {
      const created = await apiRequest<{ id: number; name: string }>('/api/v1/restaurants', {
        method: 'POST',
        body: JSON.stringify({
          name: newRestForm.name.trim(),
          city: newRestForm.city.trim(),
          address: newRestForm.address.trim(),
          phone: newRestForm.phone.trim(),
          cuisineCategories: newRestForm.cuisines
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          serviceArea: newRestForm.serviceArea.trim(),
          website: newRestForm.website.trim(),
        }),
      });
      setShowNewRestaurant(false);
      setNewRestForm({
        name: '',
        city: 'Namakkal',
        address: '',
        phone: '',
        cuisines: 'South Indian, Heritage Beverages',
        serviceArea: 'Valaiyappatti, Namakkal',
        website: '',
      });
      setBannerSuccess(`Created restaurant workspace "${created.name}".`);
      if (onSelectRestaurant) {
        await onSelectRestaurant(created.id);
      } else {
        await onRefresh();
      }
    } catch (err: any) {
      setBannerError(err?.message || 'Failed to create restaurant.');
    } finally {
      setCreatingRestaurant(false);
    }
  };

  const handleCheckDb = async () => {
    setCheckingDb(true);
    setBannerError(null);
    try {
      const res = await apiRequest<DbDiagnosticsResponse>('/api/v1/system/db-diagnostics');
      setDbDiag(res);
    } catch (err: any) {
      setBannerError(err?.message || 'Database check failed.');
    } finally {
      setCheckingDb(false);
    }
  };

  const handleQuickConnectPos = async () => {
    setConnectingPos(true);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const res = await apiRequest<{
        connected: boolean;
        sync: { httpStatus: number; latencyMs: number; discoveredMenuCount: number };
      }>(`/api/v1/restaurants/${workspace.restaurant.id}/pos/connect`, {
        method: 'POST',
        body: JSON.stringify({
          posProvider: 'paanagam_readonly',
          baseUrl: 'https://pos.paanagam.in',
          menuEndpoint: '/integration/localboost/v1/menu',
          ordersEndpoint: '/integration/localboost/v1/sales/transactions',
          authType: 'bearer',
          headerName: 'Authorization',
          importMenuToCatalog: true,
        }),
      });
      await onRefresh();
      setBannerSuccess(
        `Connected Paanagam POS in read-only GET mode (HTTP ${res.sync.httpStatus}, ${res.sync.latencyMs} ms).`
      );
    } catch (err: any) {
      setBannerError(err?.message || 'Failed to connect Paanagam POS.');
    } finally {
      setConnectingPos(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">
            Overview Dashboard
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Unified command center across visibility, content studio, approvals, launch milestones, growth goals, and read-only POS telemetry.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCheckDb}
            disabled={checkingDb}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Database className="w-3.5 h-3.5" />
            <span>{checkingDb ? 'Checking DB...' : 'Verify Cloud DB'}</span>
          </button>
          {userRole !== 'operator' && (
            <button
              type="button"
              onClick={() => setShowNewRestaurant((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Restaurant</span>
            </button>
          )}
        </div>
      </div>

      {bannerError && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
          {bannerError}
        </div>
      )}
      {bannerSuccess && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-800">
          {bannerSuccess}
        </div>
      )}

      {dbDiag && (
        <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2 text-slate-700">
            {dbDiag.status === 'healthy' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <Activity className="w-4 h-4 text-amber-600 shrink-0" />
            )}
            <span className="font-medium text-slate-900">Database Status: {dbDiag.status}</span>
            <span aria-hidden="true">·</span>
            <span>{dbDiag.engine}</span>
            <span aria-hidden="true">·</span>
            <span>Region {dbDiag.region}</span>
          </div>
          <div className="font-mono tabular-nums text-slate-600">
            Round-trip {dbDiag.latencyMs} ms · Checked {new Date(dbDiag.checkedAt).toLocaleTimeString()}
          </div>
        </div>
      )}

      {showNewRestaurant && (
        <form
          onSubmit={handleCreateRestaurant}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Create Additional Restaurant Workspace</h2>
            <button
              type="button"
              onClick={() => setShowNewRestaurant(false)}
              className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Restaurant Name *</label>
              <input
                type="text"
                required
                value={newRestForm.name}
                onChange={(e) => setNewRestForm({ ...newRestForm, name: e.target.value })}
                placeholder="e.g. Paanagam Express"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
              <input
                type="text"
                value={newRestForm.city}
                onChange={(e) => setNewRestForm({ ...newRestForm, city: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
              <input
                type="text"
                value={newRestForm.phone}
                onChange={(e) => setNewRestForm({ ...newRestForm, phone: e.target.value })}
                placeholder="+91 ..."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Street Address</label>
              <input
                type="text"
                value={newRestForm.address}
                onChange={(e) => setNewRestForm({ ...newRestForm, address: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Website</label>
              <input
                type="url"
                value={newRestForm.website}
                onChange={(e) => setNewRestForm({ ...newRestForm, website: e.target.value })}
                placeholder="https://..."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={creatingRestaurant}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
            >
              {creatingRestaurant ? 'Creating...' : 'Create Workspace'}
            </button>
          </div>
        </form>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Growth Score</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">
            {workspace.metrics.growthScore}/100
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            Foundation {workspace.metrics.growthBreakdown.profileFoundation.score}/30
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Launch Readiness</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">
            {workspace.metrics.launchReadinessScore}/100
          </p>
          <button
            type="button"
            onClick={() => onNavigate('launch')}
            className="text-[11px] text-blue-700 hover:underline mt-1 cursor-pointer"
          >
            Open Launch Planner
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Verified Rating</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">
            {workspace.metrics.avgRating !== null ? `${workspace.metrics.avgRating}★` : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
            {workspace.metrics.totalReviews} reviews logged
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">POS Net Sales</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">
            ₹{totalNetPosSales.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {posConnected ? 'POS Connected (Read-Only)' : 'Imported POS Ledger'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Pending Approvals</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">
            {workspace.metrics.pendingApprovals}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('approvals')}
            className="text-[11px] text-blue-700 hover:underline mt-1 cursor-pointer"
          >
            Review Queue
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Published Content</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">
            {workspace.metrics.publishedPosts}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
            {workspace.metrics.activeCampaigns} active campaigns
          </p>
        </div>
      </div>

      {/* Live Channel & Telemetry Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            {gmbConnected ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <Globe className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            )}
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Google Business Profile · {gmbConnected ? 'OAuth Connected' : 'Maps Audit Ready'}
              </p>
              <p className="text-xs text-slate-600 mt-0.5">
                {workspace.googleProfile?.placeName || workspace.restaurant.name} · Completeness{' '}
                <span className="font-mono tabular-nums font-medium">
                  {workspace.googleProfile?.completenessScore ?? 0}%
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('google')}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap"
          >
            <span>Open GMB</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            {posConnected ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            )}
            <div>
              <p className="text-sm font-semibold text-slate-900">
                POS API Connection ·{' '}
                {posConnected
                  ? 'Green (Connected)'
                  : posErrored
                    ? 'Red (Probe Error)'
                    : 'Red (Disconnected)'}
              </p>
              <p className="text-xs text-slate-600 mt-0.5 font-mono tabular-nums">
                {posErrored && posIntegration?.metadata?.lastErrorMessage
                  ? String(posIntegration.metadata.lastErrorMessage)
                  : `Last Transmission: ${
                      posIntegration?.metadata?.lastTransmissionAt || posIntegration?.lastSyncAt
                        ? new Date(
                            String(
                              posIntegration?.metadata?.lastTransmissionAt || posIntegration?.lastSyncAt
                            )
                          ).toLocaleString()
                        : 'No live API transmission yet'
                    }`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!posConnected && userRole !== 'operator' && (
              <button
                type="button"
                onClick={handleQuickConnectPos}
                disabled={connectingPos}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${connectingPos ? 'animate-spin' : ''}`} />
                <span>{connectingPos ? 'Connecting...' : 'Connect Paanagam POS'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('pos')}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap"
            >
              <span>POS Console</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Google SEO Audit Score & Top 3 Urgent Optimization Tasks */}
      <GoogleSeoAuditWidget
        workspace={workspace}
        onNavigate={onNavigate}
        onRefresh={onRefresh}
      />

      {/* Priority Recommendations & Pending Owner Approvals */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Open Evidence-Backed Recommendations</h2>
            <button
              type="button"
              onClick={() => onNavigate('intelligence')}
              className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
            >
              View All Intelligence
            </button>
          </div>
          {openRecs.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              No open recommendations. Run Growth Intelligence to analyze current POS and Google metrics.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {openRecs.map((rec) => (
                <div key={rec.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900">
                      {rec.priority ? `${rec.priority} · ` : ''}
                      {rec.opportunity}
                    </span>
                    <span className="text-slate-500">{rec.category}</span>
                  </div>
                  <p className="text-xs text-slate-600">{rec.evidence}</p>
                  <p className="text-[11px] text-slate-500">Expected: {rec.expectedBenefit}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Owner Approval &amp; Publishing Queue</h2>
            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => onNavigate('studio')}
                className="font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
              >
                Content Studio
              </button>
              <button
                type="button"
                onClick={() => onNavigate('approvals')}
                className="font-medium text-blue-700 hover:underline cursor-pointer"
              >
                Approvals ({pendingContent.length + pendingExternal.length})
              </button>
            </div>
          </div>

          {pendingContent.length === 0 && pendingExternal.length === 0 ? (
            <div className="py-4 space-y-2">
              <p className="text-xs text-slate-500">
                All content drafts and external consultant actions are caught up.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('studio')}
                className="px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
              >
                Draft Campaign Post in Content Studio
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {pendingContent.slice(0, 3).map((item) => (
                <div key={`c-${item.id}`} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 truncate">{item.title}</p>
                    <p className="text-[11px] text-slate-500">
                      {item.platform} · v{item.version} · {item.approvalStatus.replace(/_/g, ' ')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('approvals')}
                    className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer shrink-0"
                  >
                    Review
                  </button>
                </div>
              ))}
              {pendingExternal.slice(0, 3).map((act) => (
                <div key={`e-${act.id}`} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 truncate">{act.summary}</p>
                    <p className="text-[11px] text-slate-500">
                      {act.targetSystem} · {act.requestedByModule}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('consultant')}
                    className="px-2.5 py-1 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 rounded-md cursor-pointer shrink-0"
                  >
                    Approve
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const STUDIO_IMAGE_PRESETS = [
  {
    label: 'Brand Mark',
    url: '/src/assets/images/restaurant_brand_mark_1794876830447.jpg',
  },
  {
    label: 'Dining Room Interior',
    url: '/src/assets/images/dining_room_interior_1794876832350.jpg',
  },
  {
    label: 'Signature Culinary Spread',
    url: '/src/assets/images/signature_chefs_thali_1794876831876.jpg',
  },
];

function buildProfileFormState(r: WorkspaceData['restaurant']) {
  const colors = r.brandColors || { primary: '#0F172A', secondary: '#F8FAFC', accent: '#1D4ED8' };
  return {
    name: r.name || '',
    cuisines: (r.cuisineCategories || []).join(', '),
    services: (r.services || []).join(', '),
    brandDescription: r.brandDescription || '',
    brandVoice: r.brandVoice || 'Warm & inviting',
    targetCustomers: r.targetCustomers || '',
    serviceArea: r.serviceArea || '',
    languages: (r.languages || ['English', 'Tamil']).join(', '),
    website: r.website || '',
    logoUrl: r.logoUrl || '',
    coverImageUrl: r.coverImageUrl || '',
    primaryColor: colors.primary || '#0F172A',
    secondaryColor: colors.secondary || '#F8FAFC',
    accentColor: colors.accent || '#1D4ED8',
  };
}

export function RestaurantProfileView({
  workspace,
  userRole,
  onRefresh,
}: {
  workspace: WorkspaceData;
  userRole: 'owner' | 'manager' | 'operator';
  onRefresh: () => Promise<void>;
}) {
  const r = workspace.restaurant;
  const [profileForm, setProfileForm] = useState(() => buildProfileFormState(r));
  const [savingProfile, setSavingProfile] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);

  const [locForm, setLocForm] = useState({
    name: '',
    address: '',
    city: '',
    phone: '',
    email: '',
    weekdayHours: '07:00 – 22:00',
    weekendHours: '07:00 – 22:30',
    isPrimary: false,
  });
  const [addingLoc, setAddingLoc] = useState(false);
  const [editingLocId, setEditingLocId] = useState<number | null>(null);
  const [editLocForm, setEditLocForm] = useState({
    name: '',
    address: '',
    city: '',
    phone: '',
    email: '',
    weekdayHours: '',
    weekendHours: '',
    isPrimary: false,
  });
  const [savingLocId, setSavingLocId] = useState<number | null>(null);
  const [confirmDeleteLocId, setConfirmDeleteLocId] = useState<number | null>(null);
  const [deletingLocId, setDeletingLocId] = useState<number | null>(null);

  const [menuForm, setMenuForm] = useState({
    name: '',
    tamilName: '',
    category: 'Beverages',
    price: '',
    description: '',
    isSignature: false,
  });
  const [addingMenu, setAddingMenu] = useState(false);
  const [menuSearch, setMenuSearch] = useState('');
  const [editingMenuId, setEditingMenuId] = useState<number | null>(null);
  const [editMenuForm, setEditMenuForm] = useState({
    name: '',
    tamilName: '',
    category: '',
    price: '',
    description: '',
    isSignature: false,
  });
  const [savingMenuId, setSavingMenuId] = useState<number | null>(null);
  const [confirmDeleteMenuId, setConfirmDeleteMenuId] = useState<number | null>(null);
  const [deletingMenuId, setDeletingMenuId] = useState<number | null>(null);

  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const canEdit = userRole === 'owner' || userRole === 'manager';

  // Keep form synced whenever active restaurant changes or workspace reloads
  const baselineSnapshot = JSON.stringify(buildProfileFormState(r));
  useEffect(() => {
    setProfileForm(buildProfileFormState(r));
    setEditingLocId(null);
    setConfirmDeleteLocId(null);
    setEditingMenuId(null);
    setConfirmDeleteMenuId(null);
    setCoverFailed(false);
    setLogoFailed(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.id, baselineSnapshot]);

  useEffect(() => {
    setCoverFailed(false);
  }, [profileForm.coverImageUrl]);

  useEffect(() => {
    setLogoFailed(false);
  }, [profileForm.logoUrl]);

  const hasProfileChanges = JSON.stringify(profileForm) !== baselineSnapshot;

  const handleResetProfile = () => {
    setProfileForm(buildProfileFormState(r));
    setMessage(null);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!profileForm.name.trim()) {
      setMessage({ type: 'err', text: 'Restaurant name is required.' });
      return;
    }
    setSavingProfile(true);
    setMessage(null);
    try {
      await apiRequest(`/api/v1/restaurants/${r.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: profileForm.name.trim(),
          cuisineCategories: profileForm.cuisines
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          services: profileForm.services
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          brandDescription: profileForm.brandDescription.trim(),
          brandVoice: profileForm.brandVoice.trim(),
          targetCustomers: profileForm.targetCustomers.trim(),
          serviceArea: profileForm.serviceArea.trim(),
          languages: profileForm.languages
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          website: profileForm.website.trim(),
          logoUrl: profileForm.logoUrl.trim(),
          coverImageUrl: profileForm.coverImageUrl.trim(),
          brandColors: {
            primary: profileForm.primaryColor.trim() || '#0F172A',
            secondary: profileForm.secondaryColor.trim() || '#F8FAFC',
            accent: profileForm.accentColor.trim() || '#1D4ED8',
          },
        }),
      });
      await onRefresh();
      setMessage({ type: 'ok', text: 'Restaurant profile updated and saved.' });
    } catch (err: any) {
      setMessage({ type: 'err', text: err?.message || 'Failed to save restaurant profile.' });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAddLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setAddingLoc(true);
    setMessage(null);
    try {
      await apiRequest(`/api/v1/restaurants/${r.id}/locations`, {
        method: 'POST',
        body: JSON.stringify({
          name: locForm.name.trim(),
          address: locForm.address.trim(),
          city: locForm.city.trim(),
          phone: locForm.phone.trim(),
          email: locForm.email.trim(),
          openingHours: {
            'Mon–Fri': locForm.weekdayHours.trim(),
            'Sat–Sun': locForm.weekendHours.trim(),
          },
          isPrimary: locForm.isPrimary,
        }),
      });
      setLocForm({
        name: '',
        address: '',
        city: '',
        phone: '',
        email: '',
        weekdayHours: '07:00 – 22:00',
        weekendHours: '07:00 – 22:30',
        isPrimary: false,
      });
      await onRefresh();
      setMessage({ type: 'ok', text: 'Storefront location added.' });
    } catch (err: any) {
      setMessage({ type: 'err', text: err?.message || 'Failed to add location.' });
    } finally {
      setAddingLoc(false);
    }
  };

  const startEditLocation = (loc: WorkspaceData['locations'][number]) => {
    const hours = loc.openingHours || {};
    const entries = Object.entries(hours);
    setEditingLocId(loc.id);
    setConfirmDeleteLocId(null);
    setEditLocForm({
      name: loc.name || '',
      address: loc.address || '',
      city: loc.city || '',
      phone: loc.phone || '',
      email: loc.email || '',
      weekdayHours: hours['Mon–Fri'] || hours['Mon-Fri'] || entries[0]?.[1] || '07:00 – 22:00',
      weekendHours: hours['Sat–Sun'] || hours['Sat-Sun'] || entries[1]?.[1] || '07:00 – 22:30',
      isPrimary: Boolean(loc.isPrimary),
    });
  };

  const handleSaveEditLocation = async (e: React.FormEvent, locationId: number) => {
    e.preventDefault();
    if (!canEdit) return;
    setSavingLocId(locationId);
    setMessage(null);
    try {
      await apiRequest(`/api/v1/restaurants/${r.id}/locations/${locationId}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editLocForm.name.trim(),
          address: editLocForm.address.trim(),
          city: editLocForm.city.trim(),
          phone: editLocForm.phone.trim(),
          email: editLocForm.email.trim(),
          openingHours: {
            'Mon–Fri': editLocForm.weekdayHours.trim(),
            'Sat–Sun': editLocForm.weekendHours.trim(),
          },
          isPrimary: editLocForm.isPrimary,
        }),
      });
      setEditingLocId(null);
      await onRefresh();
      setMessage({ type: 'ok', text: 'Storefront location updated.' });
    } catch (err: any) {
      setMessage({ type: 'err', text: err?.message || 'Failed to update location.' });
    } finally {
      setSavingLocId(null);
    }
  };

  const handleDeleteLocation = async (locationId: number) => {
    if (!canEdit) return;
    setDeletingLocId(locationId);
    setMessage(null);
    try {
      await apiRequest(`/api/v1/restaurants/${r.id}/locations/${locationId}`, {
        method: 'DELETE',
      });
      setConfirmDeleteLocId(null);
      await onRefresh();
      setMessage({ type: 'ok', text: 'Storefront location removed.' });
    } catch (err: any) {
      setMessage({ type: 'err', text: err?.message || 'Failed to remove location.' });
    } finally {
      setDeletingLocId(null);
    }
  };

  const handleAddMenu = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setAddingMenu(true);
    setMessage(null);
    try {
      const normalizedPrice = menuForm.price.trim().startsWith('₹')
        ? menuForm.price.trim()
        : `₹${menuForm.price.trim()}`;
      await apiRequest(`/api/v1/restaurants/${r.id}/menu`, {
        method: 'POST',
        body: JSON.stringify({
          name: menuForm.name.trim(),
          tamilName: menuForm.tamilName.trim(),
          category: menuForm.category.trim(),
          price: normalizedPrice,
          description: menuForm.description.trim(),
          isSignature: menuForm.isSignature,
        }),
      });
      setMenuForm({
        name: '',
        tamilName: '',
        category: 'Beverages',
        price: '',
        description: '',
        isSignature: false,
      });
      await onRefresh();
      setMessage({ type: 'ok', text: 'Menu item added to catalog.' });
    } catch (err: any) {
      setMessage({ type: 'err', text: err?.message || 'Failed to add menu item.' });
    } finally {
      setAddingMenu(false);
    }
  };

  const startEditMenuItem = (item: WorkspaceData['menuItems'][number]) => {
    setEditingMenuId(item.id);
    setConfirmDeleteMenuId(null);
    setEditMenuForm({
      name: item.name || '',
      tamilName: item.tamilName || '',
      category: item.category || '',
      price: item.price || '',
      description: item.description || '',
      isSignature: Boolean(item.isSignature),
    });
  };

  const handleSaveEditMenu = async (e: React.FormEvent, itemId: number) => {
    e.preventDefault();
    if (!canEdit) return;
    setSavingMenuId(itemId);
    setMessage(null);
    try {
      const trimmedPrice = editMenuForm.price.trim();
      const normalizedPrice = trimmedPrice.startsWith('₹') ? trimmedPrice : `₹${trimmedPrice}`;
      await apiRequest(`/api/v1/restaurants/${r.id}/menu/${itemId}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editMenuForm.name.trim(),
          tamilName: editMenuForm.tamilName.trim(),
          category: editMenuForm.category.trim(),
          price: normalizedPrice,
          description: editMenuForm.description.trim(),
          isSignature: editMenuForm.isSignature,
        }),
      });
      setEditingMenuId(null);
      await onRefresh();
      setMessage({ type: 'ok', text: 'Menu item updated.' });
    } catch (err: any) {
      setMessage({ type: 'err', text: err?.message || 'Failed to update menu item.' });
    } finally {
      setSavingMenuId(null);
    }
  };

  const handleDeleteMenuItem = async (itemId: number) => {
    if (!canEdit) return;
    setDeletingMenuId(itemId);
    setMessage(null);
    try {
      await apiRequest(`/api/v1/restaurants/${r.id}/menu/${itemId}`, {
        method: 'DELETE',
      });
      setConfirmDeleteMenuId(null);
      await onRefresh();
      setMessage({ type: 'ok', text: 'Menu item removed from catalog.' });
    } catch (err: any) {
      setMessage({ type: 'err', text: err?.message || 'Failed to remove menu item.' });
    } finally {
      setDeletingMenuId(null);
    }
  };

  const filteredMenuItems = workspace.menuItems.filter((item) => {
    const q = menuSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      (item.tamilName || '').toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q)
    );
  });

  const previewCoverUrl = profileForm.coverImageUrl.trim() || r.coverImageUrl;
  const previewLogoUrl = profileForm.logoUrl.trim() || r.logoUrl;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">
            Restaurant Profile &amp; Menu Catalog
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Edit brand identity, storefront outlets, and Tamil/English menu items used across SEO, Content Studio, and Growth Consultant.
          </p>
        </div>
        {hasProfileChanges && (
          <span className="text-xs font-medium text-amber-800 whitespace-nowrap shrink-0">
            Unsaved brand profile edits
          </span>
        )}
      </div>

      {message && (
        <div
          className={`p-3 rounded-md border text-xs flex items-center justify-between gap-3 ${
            message.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span>{message.text}</span>
          <button
            type="button"
            onClick={() => setMessage(null)}
            className="text-[11px] font-medium underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Brand Identity & Cover */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="h-44 bg-slate-900 relative">
          {!coverFailed && previewCoverUrl ? (
            <img
              src={previewCoverUrl}
              alt={`${profileForm.name || r.name} dining room`}
              referrerPolicy="no-referrer"
              onError={() => setCoverFailed(true)}
              className="w-full h-full object-cover opacity-80"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-r from-slate-900 to-slate-800 flex items-center px-6 text-slate-300 text-xs">
              <Building2 className="w-5 h-5 mr-2" />
              <span>{profileForm.name || r.name}</span>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent flex items-end p-5">
            <div className="flex items-end gap-4 min-w-0">
              <div className="w-14 h-14 rounded-lg border border-white/25 bg-slate-900 overflow-hidden shrink-0 flex items-center justify-center">
                {!logoFailed && previewLogoUrl ? (
                  <img
                    src={previewLogoUrl}
                    alt={`${profileForm.name || r.name} mark`}
                    referrerPolicy="no-referrer"
                    onError={() => setLogoFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Building2 className="w-6 h-6 text-slate-200" />
                )}
              </div>
              <div className="text-white min-w-0">
                <h2 className="font-display text-xl font-semibold truncate">
                  {profileForm.name || r.name}
                </h2>
                <p className="text-xs text-slate-200 mt-0.5 truncate">
                  {profileForm.cuisines || (r.cuisineCategories || []).join(' · ') || 'South Indian Hospitality'}
                  {profileForm.serviceArea ? ` · ${profileForm.serviceArea}` : ''}
                </p>
              </div>
            </div>
          </div>
        </div>

        <form onSubmit={handleSaveProfile} className="p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Restaurant Name *
              </label>
              <input
                type="text"
                required
                maxLength={160}
                disabled={!canEdit}
                value={profileForm.name}
                onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Website URL</label>
              <input
                type="text"
                maxLength={500}
                disabled={!canEdit}
                value={profileForm.website}
                onChange={(e) => setProfileForm({ ...profileForm, website: e.target.value })}
                placeholder="https://..."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Cuisine Categories (comma-separated)
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={profileForm.cuisines}
                onChange={(e) => setProfileForm({ ...profileForm, cuisines: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Services (Dine-in, Takeaway, Catering...)
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={profileForm.services}
                onChange={(e) => setProfileForm({ ...profileForm, services: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Brand Voice</label>
              <input
                type="text"
                maxLength={500}
                disabled={!canEdit}
                value={profileForm.brandVoice}
                onChange={(e) => setProfileForm({ ...profileForm, brandVoice: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Service Area</label>
              <input
                type="text"
                maxLength={300}
                disabled={!canEdit}
                value={profileForm.serviceArea}
                onChange={(e) => setProfileForm({ ...profileForm, serviceArea: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Target Diners</label>
              <input
                type="text"
                maxLength={500}
                disabled={!canEdit}
                value={profileForm.targetCustomers}
                onChange={(e) => setProfileForm({ ...profileForm, targetCustomers: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Supported Languages</label>
              <input
                type="text"
                disabled={!canEdit}
                value={profileForm.languages}
                onChange={(e) => setProfileForm({ ...profileForm, languages: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Brand Description</label>
              <textarea
                rows={3}
                maxLength={2000}
                disabled={!canEdit}
                value={profileForm.brandDescription}
                onChange={(e) => setProfileForm({ ...profileForm, brandDescription: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>

            {/* Visual Assets & Brand Palette */}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Logo Image Path / URL</label>
              <input
                type="text"
                maxLength={500}
                disabled={!canEdit}
                value={profileForm.logoUrl}
                onChange={(e) => setProfileForm({ ...profileForm, logoUrl: e.target.value })}
                placeholder="/src/assets/images/restaurant_brand_mark_..."
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
              {canEdit && (
                <div className="flex flex-wrap gap-2 mt-1.5">
                  {STUDIO_IMAGE_PRESETS.map((preset) => (
                    <button
                      key={`logo-${preset.label}`}
                      type="button"
                      onClick={() => setProfileForm({ ...profileForm, logoUrl: preset.url })}
                      className="text-[11px] text-blue-700 hover:underline cursor-pointer"
                    >
                      Use {preset.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Cover Banner Path / URL</label>
              <input
                type="text"
                maxLength={500}
                disabled={!canEdit}
                value={profileForm.coverImageUrl}
                onChange={(e) => setProfileForm({ ...profileForm, coverImageUrl: e.target.value })}
                placeholder="/src/assets/images/dining_room_interior_..."
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
              {canEdit && (
                <div className="flex flex-wrap gap-2 mt-1.5">
                  {STUDIO_IMAGE_PRESETS.map((preset) => (
                    <button
                      key={`cover-${preset.label}`}
                      type="button"
                      onClick={() => setProfileForm({ ...profileForm, coverImageUrl: preset.url })}
                      className="text-[11px] text-blue-700 hover:underline cursor-pointer"
                    >
                      Use {preset.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="md:col-span-2 pt-2 border-t border-slate-100">
              <p className="text-xs font-medium text-slate-700 mb-2">Brand Color Palette</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="color"
                    disabled={!canEdit}
                    value={/^#[0-9a-fA-F]{6}$/.test(profileForm.primaryColor) ? profileForm.primaryColor : '#0F172A'}
                    onChange={(e) => setProfileForm({ ...profileForm, primaryColor: e.target.value })}
                    className="w-8 h-8 rounded border border-slate-300 cursor-pointer shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <span className="block text-[11px] text-slate-500">Primary Color</span>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={profileForm.primaryColor}
                      onChange={(e) => setProfileForm({ ...profileForm, primaryColor: e.target.value })}
                      className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                    />
                  </div>
                </label>

                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="color"
                    disabled={!canEdit}
                    value={/^#[0-9a-fA-F]{6}$/.test(profileForm.secondaryColor) ? profileForm.secondaryColor : '#F8FAFC'}
                    onChange={(e) => setProfileForm({ ...profileForm, secondaryColor: e.target.value })}
                    className="w-8 h-8 rounded border border-slate-300 cursor-pointer shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <span className="block text-[11px] text-slate-500">Secondary Surface</span>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={profileForm.secondaryColor}
                      onChange={(e) => setProfileForm({ ...profileForm, secondaryColor: e.target.value })}
                      className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                    />
                  </div>
                </label>

                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="color"
                    disabled={!canEdit}
                    value={/^#[0-9a-fA-F]{6}$/.test(profileForm.accentColor) ? profileForm.accentColor : '#1D4ED8'}
                    onChange={(e) => setProfileForm({ ...profileForm, accentColor: e.target.value })}
                    className="w-8 h-8 rounded border border-slate-300 cursor-pointer shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <span className="block text-[11px] text-slate-500">Accent Color</span>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={profileForm.accentColor}
                      onChange={(e) => setProfileForm({ ...profileForm, accentColor: e.target.value })}
                      className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                    />
                  </div>
                </label>
              </div>
            </div>
          </div>

          {canEdit && (
            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={!hasProfileChanges || savingProfile}
                onClick={handleResetProfile}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-md cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
              <button
                type="submit"
                disabled={savingProfile || !hasProfileChanges}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingProfile ? 'Saving...' : 'Save Brand Profile'}</span>
              </button>
            </div>
          )}
        </form>
      </div>

      {/* Storefront Locations & Menu Catalog */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-slate-500" />
              <span>Locations ({workspace.locations.length})</span>
            </h2>
          </div>

          <div className="divide-y divide-slate-100">
            {workspace.locations.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">
                No storefront locations recorded yet. Add your primary outlet below.
              </p>
            ) : (
              workspace.locations.map((loc) =>
                editingLocId === loc.id ? (
                  <form
                    key={loc.id}
                    onSubmit={(e) => void handleSaveEditLocation(e, loc.id)}
                    className="py-3 first:pt-0 last:pb-0 space-y-2.5"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        placeholder="Outlet Name *"
                        value={editLocForm.name}
                        onChange={(e) => setEditLocForm({ ...editLocForm, name: e.target.value })}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                      <input
                        type="text"
                        required
                        placeholder="City *"
                        value={editLocForm.city}
                        onChange={(e) => setEditLocForm({ ...editLocForm, city: e.target.value })}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                      <input
                        type="text"
                        required
                        placeholder="Street Address *"
                        value={editLocForm.address}
                        onChange={(e) => setEditLocForm({ ...editLocForm, address: e.target.value })}
                        className="sm:col-span-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                      <input
                        type="text"
                        placeholder="Phone"
                        value={editLocForm.phone}
                        onChange={(e) => setEditLocForm({ ...editLocForm, phone: e.target.value })}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                      <input
                        type="email"
                        placeholder="Contact Email"
                        value={editLocForm.email}
                        onChange={(e) => setEditLocForm({ ...editLocForm, email: e.target.value })}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                      <input
                        type="text"
                        placeholder="Mon–Fri Hours"
                        value={editLocForm.weekdayHours}
                        onChange={(e) =>
                          setEditLocForm({ ...editLocForm, weekdayHours: e.target.value })
                        }
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                      <input
                        type="text"
                        placeholder="Sat–Sun Hours"
                        value={editLocForm.weekendHours}
                        onChange={(e) =>
                          setEditLocForm({ ...editLocForm, weekendHours: e.target.value })
                        }
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editLocForm.isPrimary}
                          onChange={(e) =>
                            setEditLocForm({ ...editLocForm, isPrimary: e.target.checked })
                          }
                        />
                        <span>Primary Outlet</span>
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingLocId(null)}
                          className="px-2.5 py-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingLocId === loc.id}
                          className="px-3 py-1 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
                        >
                          {savingLocId === loc.id ? 'Saving...' : 'Save Location'}
                        </button>
                      </div>
                    </div>
                  </form>
                ) : (
                  <div key={loc.id} className="py-3 first:pt-0 last:pb-0 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-900">{loc.name}</span>
                        <span className="text-slate-400 mx-1.5" aria-hidden="true">·</span>
                        <span className="text-slate-500">
                          {loc.isPrimary ? 'Primary Outlet' : 'Branch'}
                        </span>
                      </div>
                      {canEdit && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEditLocation(loc)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                          {confirmDeleteLocId === loc.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={deletingLocId === loc.id}
                                onClick={() => void handleDeleteLocation(loc.id)}
                                className="text-[11px] font-medium text-red-700 hover:underline cursor-pointer"
                              >
                                {deletingLocId === loc.id ? 'Removing...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteLocId(null)}
                                className="text-[11px] text-slate-500 hover:text-slate-900 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteLocId(loc.id)}
                              className="inline-flex items-center gap-1 text-[11px] text-red-600 hover:text-red-800 cursor-pointer"
                              aria-label={`Delete ${loc.name}`}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <p className="text-slate-600">
                      {loc.address}, {loc.city}
                    </p>
                    <p className="text-slate-500 font-mono tabular-nums">
                      {loc.phone || 'Phone not set'}
                      {loc.email ? ` · ${loc.email}` : ''}
                      {Object.keys(loc.openingHours || {}).length > 0
                        ? ` · ${Object.entries(loc.openingHours)
                            .map(([k, v]) => `${k}: ${v}`)
                            .join(' | ')}`
                        : ''}
                    </p>
                  </div>
                )
              )
            )}
          </div>

          {canEdit && (
            <form onSubmit={handleAddLocation} className="pt-4 border-t border-slate-200 space-y-3">
              <p className="text-xs font-medium text-slate-800">Add Storefront Location</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  placeholder="Outlet Name *"
                  value={locForm.name}
                  onChange={(e) => setLocForm({ ...locForm, name: e.target.value })}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                />
                <input
                  type="text"
                  required
                  placeholder="City *"
                  value={locForm.city}
                  onChange={(e) => setLocForm({ ...locForm, city: e.target.value })}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                />
                <input
                  type="text"
                  required
                  placeholder="Street Address *"
                  value={locForm.address}
                  onChange={(e) => setLocForm({ ...locForm, address: e.target.value })}
                  className="sm:col-span-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                />
                <input
                  type="text"
                  placeholder="Phone"
                  value={locForm.phone}
                  onChange={(e) => setLocForm({ ...locForm, phone: e.target.value })}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                />
                <input
                  type="email"
                  placeholder="Contact Email"
                  value={locForm.email}
                  onChange={(e) => setLocForm({ ...locForm, email: e.target.value })}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                />
                <input
                  type="text"
                  placeholder="Mon–Fri Hours"
                  value={locForm.weekdayHours}
                  onChange={(e) => setLocForm({ ...locForm, weekdayHours: e.target.value })}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                />
                <input
                  type="text"
                  placeholder="Sat–Sun Hours"
                  value={locForm.weekendHours}
                  onChange={(e) => setLocForm({ ...locForm, weekendHours: e.target.value })}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={locForm.isPrimary}
                    onChange={(e) => setLocForm({ ...locForm, isPrimary: e.target.checked })}
                  />
                  <span>Set as Primary Outlet</span>
                </label>
                <button
                  type="submit"
                  disabled={addingLoc}
                  className="px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
                >
                  {addingLoc ? 'Adding...' : 'Add Location'}
                </button>
              </div>
            </form>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <UtensilsCrossed className="w-4 h-4 text-slate-500" />
              <span>Menu &amp; Signature Dishes ({workspace.menuItems.length})</span>
            </h2>
            {workspace.menuItems.length > 0 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={menuSearch}
                  onChange={(e) => setMenuSearch(e.target.value)}
                  placeholder="Filter dishes..."
                  className="pl-7 pr-2.5 py-1 text-xs border border-slate-200 rounded-md w-40"
                />
              </div>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 pr-1">
            {filteredMenuItems.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">
                {workspace.menuItems.length === 0
                  ? 'No menu items added yet.'
                  : 'No dishes match your filter.'}
              </p>
            ) : (
              filteredMenuItems.map((item) =>
                editingMenuId === item.id ? (
                  <form
                    key={item.id}
                    onSubmit={(e) => void handleSaveEditMenu(e, item.id)}
                    className="py-3 first:pt-0 last:pb-0 space-y-2.5"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        placeholder="English Dish Name *"
                        value={editMenuForm.name}
                        onChange={(e) => setEditMenuForm({ ...editMenuForm, name: e.target.value })}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                      <input
                        type="text"
                        placeholder="Tamil Name (தமிழ் பெயர்)"
                        value={editMenuForm.tamilName}
                        onChange={(e) =>
                          setEditMenuForm({ ...editMenuForm, tamilName: e.target.value })
                        }
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                      <input
                        type="text"
                        required
                        placeholder="Category *"
                        value={editMenuForm.category}
                        onChange={(e) =>
                          setEditMenuForm({ ...editMenuForm, category: e.target.value })
                        }
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                      <input
                        type="text"
                        required
                        placeholder="Price (e.g. ₹65) *"
                        value={editMenuForm.price}
                        onChange={(e) =>
                          setEditMenuForm({ ...editMenuForm, price: e.target.value })
                        }
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono"
                      />
                      <input
                        type="text"
                        placeholder="Short description"
                        value={editMenuForm.description}
                        onChange={(e) =>
                          setEditMenuForm({ ...editMenuForm, description: e.target.value })
                        }
                        className="sm:col-span-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editMenuForm.isSignature}
                          onChange={(e) =>
                            setEditMenuForm({ ...editMenuForm, isSignature: e.target.checked })
                          }
                        />
                        <span>Signature Dish</span>
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingMenuId(null)}
                          className="px-2.5 py-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingMenuId === item.id}
                          className="px-3 py-1 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
                        >
                          {savingMenuId === item.id ? 'Saving...' : 'Save Dish'}
                        </button>
                      </div>
                    </div>
                  </form>
                ) : (
                  <div key={item.id} className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">
                        {item.name}
                        {item.tamilName ? ` (${item.tamilName})` : ''}
                      </p>
                      <p className="text-slate-500">
                        {item.category}
                        {item.isSignature ? ' · Signature' : ''}
                        {item.description ? ` · ${item.description}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {item.price}
                      </span>
                      {canEdit && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEditMenuItem(item)}
                            className="text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                            aria-label={`Edit ${item.name}`}
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          {confirmDeleteMenuId === item.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingMenuId === item.id}
                                onClick={() => void handleDeleteMenuItem(item.id)}
                                className="text-[11px] font-medium text-red-700 hover:underline cursor-pointer"
                              >
                                {deletingMenuId === item.id ? '...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteMenuId(null)}
                                className="text-[11px] text-slate-500 hover:text-slate-900 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteMenuId(item.id)}
                              className="text-[11px] text-red-600 hover:text-red-800 cursor-pointer"
                              aria-label={`Delete ${item.name}`}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              )
            )}
          </div>

          {canEdit && (
            <form onSubmit={handleAddMenu} className="pt-4 border-t border-slate-200 space-y-3">
              <p className="text-xs font-medium text-slate-800">Add Menu Item</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  placeholder="English Dish Name *"
                  value={menuForm.name}
                  onChange={(e) => setMenuForm({ ...menuForm, name: e.target.value })}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                />
                <input
                  type="text"
                  placeholder="Tamil Name (தமிழ் பெயர்)"
                  value={menuForm.tamilName}
                  onChange={(e) => setMenuForm({ ...menuForm, tamilName: e.target.value })}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                />
                <input
                  type="text"
                  required
                  placeholder="Category *"
                  value={menuForm.category}
                  onChange={(e) => setMenuForm({ ...menuForm, category: e.target.value })}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                />
                <input
                  type="text"
                  required
                  placeholder="Price (e.g. ₹65) *"
                  value={menuForm.price}
                  onChange={(e) => setMenuForm({ ...menuForm, price: e.target.value })}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono"
                />
                <input
                  type="text"
                  placeholder="Short description"
                  value={menuForm.description}
                  onChange={(e) => setMenuForm({ ...menuForm, description: e.target.value })}
                  className="sm:col-span-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                />
              </div>
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={menuForm.isSignature}
                    onChange={(e) => setMenuForm({ ...menuForm, isSignature: e.target.checked })}
                  />
                  <span>Mark as Signature Dish</span>
                </label>
                <button
                  type="submit"
                  disabled={addingMenu}
                  className="px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
                >
                  {addingMenu ? 'Adding...' : 'Add Dish'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export function ConnectionsHubView({
  workspace,
  userRole,
  onRefresh,
  onNavigate,
  gmbConnectionStatus,
  onGmbConnectionStatusChange,
}: {
  workspace: WorkspaceData;
  userRole: 'owner' | 'manager' | 'operator';
  onRefresh: () => Promise<void>;
  onNavigate: (moduleId: string) => void;
  gmbConnectionStatus?: GmbConnectionStatusResponse | null;
  onGmbConnectionStatusChange?: (status: GmbConnectionStatusResponse) => void;
}) {
  const [handles, setHandles] = useState<Record<string, string>>({});
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const canManage = userRole === 'owner' || userRole === 'manager';

  const getIntegration = (provider: string): Integration | undefined =>
    workspace.integrations.find((i) => i.provider === provider);

  const fbInt = getIntegration('facebook');
  const igInt = getIntegration('instagram');
  const waInt = getIntegration('whatsapp');
  const activeMetaId = String(
    fbInt?.metadata?.metaId || igInt?.metadata?.metaId || DEFAULT_META_ID
  );

  const [metaForm, setMetaForm] = useState({
    metaId: activeMetaId,
    facebookPageName: String(
      fbInt?.metadata?.facebookPageName || workspace.restaurant.name || 'Paanagam (பானகம்)'
    ),
    instagramHandle: String(igInt?.metadata?.instagramHandle || '@paanagam.cafe'),
  });
  const [savingMeta, setSavingMeta] = useState(false);
  const [authorizingMeta, setAuthorizingMeta] = useState(false);
  const [metaDirectToken, setMetaDirectToken] = useState('');
  const [savingMetaToken, setSavingMetaToken] = useState(false);
  const [runningMetaDiag, setRunningMetaDiag] = useState(false);
  const [metaDiag, setMetaDiag] = useState<MetaDiagnosticsReport | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [showMetaChecklist, setShowMetaChecklist] = useState(false);
  const processedMetaTsRef = useRef<number>(0);

  const [waForm, setWaForm] = useState({
    displayPhoneNumber: String(waInt?.metadata?.displayPhoneNumber || waInt?.accountIdentity || '+91 78717 97171'),
    phoneNumberId:
      waInt?.metadata?.phoneNumberId && waInt.metadata.phoneNumberId !== '1353107624562971'
        ? String(waInt.metadata.phoneNumberId)
        : '779454168588200',
    wabaId: String(waInt?.metadata?.wabaId || '659350459843324'),
    webhookVerifyToken: String(waInt?.metadata?.webhookVerifyToken || 'localboost_wa_verify'),
    defaultTestRecipient: String(waInt?.metadata?.defaultTestRecipient || ''),
    accessToken: '',
  });
  const [savingWa, setSavingWa] = useState(false);
  const [runningWaDiag, setRunningWaDiag] = useState(false);
  const [waDiag, setWaDiag] = useState<WhatsAppDiagnosticsReport | null>(null);
  const [waTestForm, setWaTestForm] = useState({
    recipientPhone: String(waInt?.metadata?.defaultTestRecipient || '917871797171'),
    mode: 'template' as 'template' | 'text',
    templateName: 'hello_world',
    languageCode: 'en_US',
    messageText: `Hello from ${workspace.restaurant.name} via LocalBoost WhatsApp Cloud API.`,
    confirmOwnerSend: false,
  });
  const [sendingWaTest, setSendingWaTest] = useState(false);
  const [waInboxRefreshKey, setWaInboxRefreshKey] = useState(0);
  const [waAutoReplyRefreshKey, setWaAutoReplyRefreshKey] = useState(0);

  const redirectUri =
    typeof window !== 'undefined' ? `${window.location.origin}/auth/meta/callback` : '/auth/meta/callback';
  const currentAppDomain =
    typeof window !== 'undefined' ? window.location.hostname : 'ais-dev-gcrimvoqaxc2hy6q52kzfw-628429809448.asia-east1.run.app';
  const devRedirectUri = 'https://ais-dev-gcrimvoqaxc2hy6q52kzfw-628429809448.asia-east1.run.app/auth/meta/callback';
  const sharedRedirectUri = 'https://ais-pre-gcrimvoqaxc2hy6q52kzfw-628429809448.asia-east1.run.app/auth/meta/callback';
  const devWaWebhookUrl = 'https://ais-dev-gcrimvoqaxc2hy6q52kzfw-628429809448.asia-east1.run.app/api/webhooks/whatsapp';
  const sharedWaWebhookUrl = 'https://ais-pre-gcrimvoqaxc2hy6q52kzfw-628429809448.asia-east1.run.app/api/webhooks/whatsapp';

  useEffect(() => {
    setMetaForm({
      metaId: String(fbInt?.metadata?.metaId || igInt?.metadata?.metaId || DEFAULT_META_ID),
      facebookPageName: String(
        fbInt?.metadata?.facebookPageName || workspace.restaurant.name || 'Paanagam (பானகம்)'
      ),
      instagramHandle: String(igInt?.metadata?.instagramHandle || '@paanagam.cafe'),
    });
  }, [
    fbInt?.metadata?.metaId,
    fbInt?.metadata?.facebookPageName,
    igInt?.metadata?.metaId,
    igInt?.metadata?.instagramHandle,
    workspace.restaurant.name,
  ]);

  useEffect(() => {
    const processCallbackPayload = async (data: any) => {
      if (!data || data.type !== 'META_OAUTH_CALLBACK') {
        return;
      }
      const eventTs = Number(data.ts || Date.now());
      if (processedMetaTsRef.current === eventTs) {
        return;
      }
      processedMetaTsRef.current = eventTs;

      if (data.error) {
        setAuthorizingMeta(false);
        setStatusMsg({
          type: 'err',
          text: `Meta OAuth declined or failed: ${data.errorDescription || data.error}`,
        });
        return;
      }

      try {
        setAuthorizingMeta(true);
        const exchangeRes = await apiRequest<{
          connected: boolean;
          metaId: string;
          facebookIdentity: string;
          instagramIdentity: string;
        }>(`/api/v1/restaurants/${workspace.restaurant.id}/meta/oauth/exchange`, {
          method: 'POST',
          body: JSON.stringify({
            metaId: metaForm.metaId.trim() || DEFAULT_META_ID,
            code: data.code || undefined,
            accessToken: data.accessToken || undefined,
            expiresIn: data.expiresIn || undefined,
            redirectUri,
          }),
        });
        await onRefresh();
        setStatusMsg({
          type: 'ok',
          text: `Meta OAuth2 connected (${exchangeRes.facebookIdentity} · ${exchangeRes.instagramIdentity}). Token vaulted in AES-256-GCM.`,
        });
      } catch (err: any) {
        setStatusMsg({
          type: 'err',
          text: err?.message || 'Failed to exchange Meta OAuth credentials.',
        });
      } finally {
        setAuthorizingMeta(false);
      }
    };

    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin || '';
      if (!origin.endsWith('.run.app') && !origin.includes('localhost')) {
        return;
      }
      void processCallbackPayload(event.data);
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === 'localboost_meta_oauth_result' && event.newValue) {
        try {
          const parsed = JSON.parse(event.newValue);
          localStorage.removeItem('localboost_meta_oauth_result');
          void processCallbackPayload(parsed);
        } catch {
          // ignore malformed storage event
        }
      }
    };

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('localboost_meta_oauth');
        bc.onmessage = (ev) => {
          void processCallbackPayload(ev.data);
        };
      }
    } catch {
      bc = null;
    }

    window.addEventListener('message', handleMessage);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('storage', handleStorage);
      if (bc) bc.close();
    };
  }, [metaForm.metaId, onRefresh, redirectUri, workspace.restaurant.id]);

  const handleSaveMetaConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setSavingMeta(true);
    setStatusMsg(null);
    try {
      const res = await apiRequest<{ configured: boolean; metaId: string }>(
        `/api/v1/restaurants/${workspace.restaurant.id}/meta/configure`,
        {
          method: 'POST',
          body: JSON.stringify({
            metaId: metaForm.metaId.trim() || DEFAULT_META_ID,
            facebookPageName: metaForm.facebookPageName.trim(),
            instagramHandle: metaForm.instagramHandle.trim(),
          }),
        }
      );
      await onRefresh();
      setStatusMsg({
        type: 'ok',
        text: `Configured Meta ID ${res.metaId} for Facebook Pages, Instagram Business, and WhatsApp Business.`,
      });
    } catch (err: any) {
      setStatusMsg({
        type: 'err',
        text: err?.message || 'Failed to save Meta configuration.',
      });
    } finally {
      setSavingMeta(false);
    }
  };

  const handleStartMetaOAuthPopup = async () => {
    if (!canManage) return;
    setAuthorizingMeta(true);
    setStatusMsg(null);
    try {
      const query = new URLSearchParams({
        metaId: metaForm.metaId.trim() || DEFAULT_META_ID,
        redirectUri,
      });
      const { url } = await apiRequest<{ url: string }>(
        `/api/v1/restaurants/${workspace.restaurant.id}/meta/oauth/url?${query.toString()}`
      );

      const authWindow = window.open(url, 'meta_oauth_popup', 'width=640,height=720');
      if (!authWindow) {
        setAuthorizingMeta(false);
        setStatusMsg({
          type: 'err',
          text: 'Browser blocked the Meta OAuth popup window. Allow popups or paste a Meta Graph Access Token directly below.',
        });
      }
    } catch (err: any) {
      setAuthorizingMeta(false);
      setStatusMsg({
        type: 'err',
        text: err?.message || 'Could not initiate Meta OAuth authorization.',
      });
    }
  };

  const handleSaveMetaDirectToken = async () => {
    if (!canManage) return;
    const trimmed = metaDirectToken.trim();
    if (!trimmed) {
      setStatusMsg({
        type: 'err',
        text: 'Paste a valid Meta Graph User, Page, or System User Access Token first.',
      });
      return;
    }
    setSavingMetaToken(true);
    setStatusMsg(null);
    try {
      const exchangeRes = await apiRequest<{
        connected: boolean;
        metaId: string;
        facebookPage: string | null;
        instagramHandle: string | null;
        pagesDiscovered: number;
      }>(`/api/v1/restaurants/${workspace.restaurant.id}/meta/oauth/exchange`, {
        method: 'POST',
        body: JSON.stringify({
          metaId: metaForm.metaId.trim() || DEFAULT_META_ID,
          redirectUri,
          accessToken: trimmed,
        }),
      });
      setMetaDirectToken('');
      await onRefresh();
      setStatusMsg({
        type: 'ok',
        text: `Meta Graph token verified & encrypted in AES-256-GCM vault (Meta ID ${exchangeRes.metaId}). Discovered ${exchangeRes.pagesDiscovered} Facebook Page(s)${exchangeRes.facebookPage ? ` (${exchangeRes.facebookPage})` : ''}${exchangeRes.instagramHandle ? ` and Instagram ${exchangeRes.instagramHandle}` : ''}.`,
      });
    } catch (err: any) {
      setStatusMsg({
        type: 'err',
        text: err?.message || 'Meta Graph API rejected the access token.',
      });
    } finally {
      setSavingMetaToken(false);
    }
  };

  const handleRunMetaDiagnostics = async () => {
    setRunningMetaDiag(true);
    setStatusMsg(null);
    try {
      const query = new URLSearchParams({ redirectUri });
      const report = await apiRequest<MetaDiagnosticsReport>(
        `/api/v1/restaurants/${workspace.restaurant.id}/meta/diagnostics?${query.toString()}`
      );
      setMetaDiag(report);
    } catch (err: any) {
      setStatusMsg({
        type: 'err',
        text: err?.message || 'Meta diagnostics failed.',
      });
    } finally {
      setRunningMetaDiag(false);
    }
  };

  const handleCopyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(key);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      setStatusMsg({ type: 'err', text: `Copy manually: ${value}` });
    }
  };

  useEffect(() => {
    setWaForm((prev) => ({
      ...prev,
      displayPhoneNumber: String(
        waInt?.metadata?.displayPhoneNumber ||
          (waInt?.status === 'connected' ? waInt.accountIdentity : '') ||
          prev.displayPhoneNumber ||
          '+91 78717 97171'
      ),
      phoneNumberId:
        waInt?.metadata?.phoneNumberId && waInt.metadata.phoneNumberId !== '1353107624562971'
          ? String(waInt.metadata.phoneNumberId)
          : prev.phoneNumberId && prev.phoneNumberId !== '1353107624562971'
            ? prev.phoneNumberId
            : '779454168588200',
      wabaId: String(waInt?.metadata?.wabaId || prev.wabaId || '659350459843324'),
      webhookVerifyToken: String(
        waInt?.metadata?.webhookVerifyToken || prev.webhookVerifyToken || 'localboost_wa_verify'
      ),
      defaultTestRecipient: String(waInt?.metadata?.defaultTestRecipient || prev.defaultTestRecipient || ''),
    }));
  }, [
    waInt?.accountIdentity,
    waInt?.status,
    waInt?.metadata?.displayPhoneNumber,
    waInt?.metadata?.phoneNumberId,
    waInt?.metadata?.wabaId,
    waInt?.metadata?.webhookVerifyToken,
    waInt?.metadata?.defaultTestRecipient,
  ]);

  const handleSaveWaConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setSavingWa(true);
    setStatusMsg(null);
    try {
      const res = await apiRequest<{ configured: boolean; accountIdentity: string; hasVaultToken: boolean }>(
        `/api/v1/restaurants/${workspace.restaurant.id}/whatsapp/configure`,
        {
          method: 'POST',
          body: JSON.stringify({
            displayPhoneNumber: waForm.displayPhoneNumber.trim(),
            phoneNumberId: waForm.phoneNumberId.trim(),
            wabaId: waForm.wabaId.trim(),
            webhookVerifyToken: waForm.webhookVerifyToken.trim() || 'localboost_wa_verify',
            defaultTestRecipient: waForm.defaultTestRecipient.trim(),
            accessToken: waForm.accessToken.trim() || undefined,
          }),
        }
      );
      setWaForm((prev) => ({ ...prev, accessToken: '' }));
      await onRefresh();
      setStatusMsg({
        type: 'ok',
        text: res.hasVaultToken
          ? `WhatsApp Business configured (${res.accountIdentity}) with AES-256-GCM encrypted Cloud API token.`
          : `WhatsApp Business IDs saved (${res.accountIdentity}). Add a Cloud API token or authorize via Meta OAuth2 to send messages.`,
      });
    } catch (err: any) {
      setStatusMsg({
        type: 'err',
        text: err?.message || 'Failed to save WhatsApp Business configuration.',
      });
    } finally {
      setSavingWa(false);
    }
  };

  const handleClearWaToken = async () => {
    if (!canManage) return;
    setSavingWa(true);
    setStatusMsg(null);
    try {
      await apiRequest(`/api/v1/restaurants/${workspace.restaurant.id}/whatsapp/configure`, {
        method: 'POST',
        body: JSON.stringify({
          displayPhoneNumber: waForm.displayPhoneNumber.trim(),
          phoneNumberId: waForm.phoneNumberId.trim(),
          wabaId: waForm.wabaId.trim(),
          webhookVerifyToken: waForm.webhookVerifyToken.trim() || 'localboost_wa_verify',
          clearAccessToken: true,
        }),
      });
      setWaForm((prev) => ({ ...prev, accessToken: '' }));
      await onRefresh();
      setStatusMsg({
        type: 'ok',
        text: 'Cleared vaulted WhatsApp Cloud API token. Live Inbox & Auto-Replies will run in Sandbox mode until a fresh System User token is saved.',
      });
    } catch (err: any) {
      setStatusMsg({
        type: 'err',
        text: err?.message || 'Failed to clear WhatsApp token.',
      });
    } finally {
      setSavingWa(false);
    }
  };

  const handleRunWaDiagnostics = async () => {
    setRunningWaDiag(true);
    setStatusMsg(null);
    try {
      const report = await apiRequest<WhatsAppDiagnosticsReport>(
        `/api/v1/restaurants/${workspace.restaurant.id}/whatsapp/diagnostics`
      );
      setWaDiag(report);
    } catch (err: any) {
      setStatusMsg({
        type: 'err',
        text: err?.message || 'WhatsApp diagnostics failed.',
      });
    } finally {
      setRunningWaDiag(false);
    }
  };

  const handleSendWaTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    if (!waTestForm.confirmOwnerSend) {
      setStatusMsg({
        type: 'err',
        text: 'Confirm owner approval checkbox before sending a live WhatsApp test message.',
      });
      return;
    }
    setSendingWaTest(true);
    setStatusMsg(null);
    try {
      const res = await apiRequest<{ sent: boolean; messageId: string | null; recipient: string }>(
        `/api/v1/restaurants/${workspace.restaurant.id}/whatsapp/test-send`,
        {
          method: 'POST',
          body: JSON.stringify({
            recipientPhone: waTestForm.recipientPhone.trim(),
            mode: waTestForm.mode,
            templateName: waTestForm.templateName.trim() || 'hello_world',
            languageCode: waTestForm.languageCode.trim() || 'en_US',
            messageText: waTestForm.messageText.trim(),
            confirmOwnerSend: true,
          }),
        }
      );
      setWaTestForm((prev) => ({ ...prev, confirmOwnerSend: false }));
      setWaInboxRefreshKey((prev) => prev + 1);
      setStatusMsg({
        type: 'ok',
        text: `WhatsApp message dispatched to ${res.recipient}${res.messageId ? ` (wamid: ${res.messageId})` : ''}.`,
      });
    } catch (err: any) {
      setStatusMsg({
        type: 'err',
        text: err?.message || 'WhatsApp test send failed.',
      });
    } finally {
      setSendingWaTest(false);
    }
  };

  const channels: Array<{
    provider: string;
    label: string;
    placeholder: string;
    dedicatedModule?: { id: string; cta: string };
  }> = [
    {
      provider: 'instagram',
      label: 'Instagram Business',
      placeholder: '@paanagam.cafe',
    },
    {
      provider: 'facebook',
      label: 'Facebook Page',
      placeholder: 'Paanagam (பானகம்)',
    },
    {
      provider: 'whatsapp',
      label: 'WhatsApp Business',
      placeholder: '+91 78717 97171',
    },
    {
      provider: 'pos',
      label: 'POS Read-Only API',
      placeholder: 'Managed via AES-256-GCM POS Vault',
      dedicatedModule: { id: 'pos', cta: 'Open Read-Only POS Integrations' },
    },
  ];

  const handleConnect = async (provider: string) => {
    const accountIdentity = (handles[provider] || '').trim();
    if (!accountIdentity) {
      setStatusMsg({ type: 'err', text: `Enter an account handle or business identity for ${provider}.` });
      return;
    }
    setBusyProvider(provider);
    setStatusMsg(null);
    try {
      await apiRequest(`/api/v1/restaurants/${workspace.restaurant.id}/integrations/${provider}/connect`, {
        method: 'POST',
        body: JSON.stringify({ accountIdentity }),
      });
      await onRefresh();
      setStatusMsg({ type: 'ok', text: `Connected ${provider} (${accountIdentity}).` });
    } catch (err: any) {
      setStatusMsg({ type: 'err', text: err?.message || `Failed to connect ${provider}.` });
    } finally {
      setBusyProvider(null);
    }
  };

  const handleDisconnect = async (provider: string) => {
    setBusyProvider(provider);
    setStatusMsg(null);
    try {
      await apiRequest(`/api/v1/restaurants/${workspace.restaurant.id}/integrations/${provider}/disconnect`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await onRefresh();
      setStatusMsg({ type: 'ok', text: `Disconnected ${provider}.` });
    } catch (err: any) {
      setStatusMsg({ type: 'err', text: err?.message || `Failed to disconnect ${provider}.` });
    } finally {
      setBusyProvider(null);
    }
  };

  const metaConnected = fbInt?.status === 'connected' || igInt?.status === 'connected';
  const metaTokenActive =
    fbInt?.metadata?.storageMode === 'server_encrypted_aes256_gcm' ||
    igInt?.metadata?.storageMode === 'server_encrypted_aes256_gcm' ||
    Boolean(fbInt?.metadata?.lastOAuthExchangeAt || igInt?.metadata?.lastOAuthExchangeAt);
  const waConnected = waInt?.status === 'connected';
  const gmbConnected = getIntegration('google_business')?.status === 'connected';
  const posConnected = getIntegration('pos')?.status === 'connected';

  const [expandedChannels, setExpandedChannels] = useState<Record<string, boolean>>({});

  const toggleExpand = (provider: string) => {
    setExpandedChannels((prev) => ({ ...prev, [provider]: !prev[provider] }));
  };

  return (
    <div className="space-y-6 min-w-0 max-w-full overflow-x-hidden">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">
            Channel Connections Hub
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Configure Meta Business Suite (Facebook Pages, Instagram Business, WhatsApp), Google Business Profile, and Read-Only POS telemetry.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onRefresh()}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {statusMsg && (
        <div
          className={`p-3 rounded-md border text-xs ${
            statusMsg.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Smart Google Business Profile Connection Card (Minimal 💚 when connected & healthy; shows error/OAuth config when failing or disconnected) */}
      <SmartGmbConnectionPanel
        restaurantId={workspace.restaurant.id}
        canManage={canManage}
        initialStatus={gmbConnectionStatus ?? null}
        syncState={workspace.gbpSyncState ?? null}
        onStatusChange={onGmbConnectionStatusChange}
        onWorkspaceRefresh={onRefresh}
      />

      {/* 1. Meta Business Suite & Graph OAuth2 Card */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="relative flex h-3.5 w-3.5 shrink-0">
                {metaTokenActive ? (
                  <>
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-500 border-2 border-white" />
                  </>
                ) : metaConnected ? (
                  <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-blue-500 border-2 border-white" />
                ) : (
                  <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-slate-300 border-2 border-white" />
                )}
              </span>
              <h2 className="text-base font-semibold text-slate-900">
                Meta Business Suite (Facebook &amp; Instagram Graph OAuth2)
              </h2>
            </div>
            <p className="text-xs text-slate-600 break-words">
              {metaTokenActive ? (
                <span>
                  Connected Account:{' '}
                  <strong className="text-slate-900">
                    FB: {fbInt?.accountIdentity || metaForm.facebookPageName} · IG:{' '}
                    {igInt?.accountIdentity || metaForm.instagramHandle}
                  </strong>{' '}
                  <span className="font-mono break-all">(Meta ID: {activeMetaId})</span>
                </span>
              ) : metaConnected ? (
                <span>
                  Meta ID linked ({activeMetaId}) for{' '}
                  <strong className="text-slate-900">
                    {metaForm.facebookPageName} &amp; {metaForm.instagramHandle}
                  </strong>
                  . Authorize Meta OAuth2 or vault a Meta Graph Access Token below to enable live Facebook &amp; Instagram post syncing.
                </span>
              ) : (
                <span>Connect your Facebook Page and Instagram Business handle for automated publishing and reputation sync.</span>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {metaTokenActive && !expandedChannels['meta'] ? (
              <button
                type="button"
                onClick={() => toggleExpand('meta')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                <span>Configure</span>
              </button>
            ) : metaTokenActive && expandedChannels['meta'] ? (
              <button
                type="button"
                onClick={() => toggleExpand('meta')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                <span>Collapse</span>
              </button>
            ) : null}
            <div className="flex items-center gap-1.5 text-xs font-medium">
              {metaTokenActive ? (
                <span className="inline-flex items-center gap-1 text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Connected</span>
                </span>
              ) : metaConnected ? (
                <span className="inline-flex items-center gap-1 text-blue-700 bg-blue-50 px-2.5 py-1 rounded-full border border-blue-200">
                  <Activity className="w-3.5 h-3.5" />
                  <span>ID Linked · Token Needed</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-amber-700 bg-amber-50 px-2.5 py-1 rounded-full border border-amber-200">
                  <Activity className="w-3.5 h-3.5" />
                  <span>Not Connected</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {(!metaTokenActive || expandedChannels['meta']) && (
          <form onSubmit={handleSaveMetaConfig} className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-slate-100">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Meta App / Business ID
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={metaForm.metaId}
                onChange={(e) => setMetaForm({ ...metaForm, metaId: e.target.value })}
                placeholder="29188659877407279"
                className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Facebook Page Display Name
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={metaForm.facebookPageName}
                onChange={(e) => setMetaForm({ ...metaForm, facebookPageName: e.target.value })}
                placeholder="Paanagam (பானகம்)"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Instagram Business Handle
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={metaForm.instagramHandle}
                onChange={(e) => setMetaForm({ ...metaForm, instagramHandle: e.target.value })}
                placeholder="@paanagam.cafe"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>

            <div className="md:col-span-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 min-w-0">
                <span className="shrink-0">Active Callback URI:</span>
                <code className="font-mono text-[11px] text-slate-800 bg-slate-50 border border-slate-200 rounded px-2 py-1 truncate max-w-full">
                  {redirectUri}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopyValue('active_uri', redirectUri)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedField === 'active_uri' ? 'Copied' : 'Copy URI'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowMetaChecklist((v) => !v)}
                  className="text-xs font-medium text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
                >
                  {showMetaChecklist ? 'Hide Whitelist Checklist' : 'Fix "URL Blocked" Checklist'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleRunMetaDiagnostics}
                  disabled={runningMetaDiag}
                  className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap"
                >
                  {runningMetaDiag ? 'Probing...' : 'Run Meta Diagnostics'}
                </button>
                {canManage && (
                  <>
                    <button
                      type="submit"
                      disabled={savingMeta}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{savingMeta ? 'Saving...' : 'Save Meta ID'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleStartMetaOAuthPopup}
                      disabled={authorizingMeta}
                      className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer whitespace-nowrap"
                    >
                      {authorizingMeta ? 'Waiting for Meta Popup...' : 'Authorize with Meta OAuth2'}
                    </button>
                  </>
                )}
              </div>
            </div>

            {canManage && (
              <div className="md:col-span-3 pt-3 border-t border-slate-100 space-y-2">
                <label className="block text-xs font-medium text-slate-700">
                  Direct Meta Graph Access Token (System User / Page / User Token — AES-256-GCM Encrypted)
                </label>
                <p className="text-[11px] text-slate-500">
                  Recommended on mobile or preview browsers if OAuth popups are blocked. Paste a Meta Graph API token with{' '}
                  <span className="font-mono">pages_read_engagement</span> / <span className="font-mono">instagram_basic</span>; it is verified live and stored encrypted on the server.
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="password"
                    autoComplete="off"
                    value={metaDirectToken}
                    onChange={(e) => setMetaDirectToken(e.target.value)}
                    placeholder="EAAG..."
                    className="flex-1 px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveMetaDirectToken()}
                    disabled={savingMetaToken || !metaDirectToken.trim()}
                    className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {savingMetaToken ? 'Verifying & Encrypting...' : 'Verify & Vault Token'}
                  </button>
                </div>
              </div>
            )}
          </form>
        )}

        {showMetaChecklist && (!metaTokenActive || expandedChannels['meta']) && (
          <div className="pt-4 border-t border-slate-200 space-y-3 text-xs">
            <p className="font-semibold text-slate-900">
              Meta for Developers Whitelist Checklist (App ID {metaForm.metaId || DEFAULT_META_ID})
            </p>
            <p className="text-slate-600">
              If Facebook shows &ldquo;URL Blocked&rdquo;, enable <strong>Client OAuth Login = Yes</strong> and{' '}
              <strong>Web OAuth Login = Yes</strong> under Facebook Login &gt; Settings, then copy and save these exact values:
            </p>
            <div className="divide-y divide-slate-100">
              <div className="py-2 first:pt-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-slate-800">1. App Settings &gt; Basic &gt; App Domains</p>
                  <p className="font-mono text-[11px] text-slate-600 break-all">{currentAppDomain}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyValue('domain', currentAppDomain)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedField === 'domain' ? 'Copied Domain' : 'Copy Domain'}</span>
                </button>
              </div>
              <div className="py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-slate-800">2. Valid OAuth Redirect URIs (Development)</p>
                  <p className="font-mono text-[11px] text-slate-600 break-all">{devRedirectUri}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyValue('dev_uri', devRedirectUri)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedField === 'dev_uri' ? 'Copied Dev URI' : 'Copy Dev URI'}</span>
                </button>
              </div>
              <div className="py-2 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-slate-800">3. Valid OAuth Redirect URIs (Shared / Mobile)</p>
                  <p className="font-mono text-[11px] text-slate-600 break-all">{sharedRedirectUri}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyValue('shared_uri', sharedRedirectUri)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedField === 'shared_uri' ? 'Copied Shared URI' : 'Copy Shared URI'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {metaDiag && (!metaTokenActive || expandedChannels['meta']) && (
          <div className="pt-4 border-t border-slate-200 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900">Meta Diagnostics Report</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">ID {metaDiag.configuredMetaId}</span>
                <span aria-hidden="true">·</span>
                <span>
                  AES-256-GCM Vault: <strong className="text-slate-900">{metaDiag.vault?.integrity ?? 'unknown'}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Server App Secret:{' '}
                  <strong className="text-slate-900">
                    {metaDiag.hasAppSecret ? 'Configured (Code Flow)' : 'Not Set (Implicit Token Flow)'}
                  </strong>
                </span>
              </div>
              <span className="font-mono tabular-nums text-slate-500">
                Checked {metaDiag.checkedAt ? new Date(metaDiag.checkedAt).toLocaleTimeString() : 'just now'}
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {(Array.isArray(metaDiag.liveProbes) ? metaDiag.liveProbes : []).map((probe) => (
                <div key={probe.id} className="py-2 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-medium text-slate-900 break-words">
                      {probe.label} · <span className="font-mono text-[11px] text-slate-500 break-all">{probe.endpoint}</span>
                    </p>
                    <p className="text-slate-600 break-words">{probe.detail}</p>
                  </div>
                  <div className="flex items-center gap-1.5 font-medium shrink-0">
                    {probe.status === 'pass' ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700">Pass</span>
                      </>
                    ) : probe.status === 'warning' ? (
                      <>
                        <Activity className="w-3.5 h-3.5 text-amber-600" />
                        <span className="text-amber-700">Ready for OAuth</span>
                      </>
                    ) : (
                      <>
                        <XCircle className="w-3.5 h-3.5 text-red-600" />
                        <span className="text-red-700">Fail</span>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <WhatsAppStatusCard
        restaurantId={workspace.restaurant.id}
        integration={waInt}
        onRunDiagnostics={handleRunWaDiagnostics}
        diagnostics={waDiag}
        loadingDiagnostics={runningWaDiag}
        savedVerifyToken={waForm.webhookVerifyToken}
        onOpenInbox={() => onNavigate('whatsapp')}
        onSendTestMessageClick={() => {
          setExpandedChannels((prev) => ({ ...prev, whatsapp: true }));
          window.setTimeout(() => {
            document.getElementById('wa-test-send-section')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 120);
        }}
      />

      <WhatsAppInboxCard
        restaurantId={workspace.restaurant.id}
        restaurantName={workspace.restaurant.name}
        whatsappPhone={
          waInt?.metadata?.displayPhoneNumber ||
          waInt?.accountIdentity ||
          workspace.locations.find((l) => l.isPrimary)?.phone ||
          '+91 78717 97171'
        }
        canManage={canManage}
        refreshSignal={waInboxRefreshKey}
        onAutoReplyTriggered={() => setWaAutoReplyRefreshKey((prev) => prev + 1)}
      />

      <WhatsAppAutoRepliesConfigCard
        restaurantId={workspace.restaurant.id}
        restaurantName={workspace.restaurant.name}
        canManage={canManage}
        refreshSignal={waAutoReplyRefreshKey}
      />

      <WhatsAppInquiryAnalyticsDashboard
        restaurantId={workspace.restaurant.id}
        restaurantName={workspace.restaurant.name}
        refreshSignal={waInboxRefreshKey + waAutoReplyRefreshKey}
      />

      {/* 2. WhatsApp Business Cloud API Configuration Card */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="relative flex h-3.5 w-3.5 shrink-0">
                {waConnected ? (
                  <>
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-500 border-2 border-white" />
                  </>
                ) : (
                  <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-slate-300 border-2 border-white" />
                )}
              </span>
              <h2 className="text-base font-semibold text-slate-900">
                WhatsApp Business Cloud API (Meta Graph v21.0)
              </h2>
            </div>
            <p className="text-xs text-slate-600 break-words">
              {waConnected ? (
                <span>
                  Connected Phone:{' '}
                  <strong className="text-slate-900">
                    {waInt?.accountIdentity || waForm.displayPhoneNumber}
                  </strong>{' '}
                  <span className="font-mono break-all">
                    (Phone ID: {waInt?.metadata?.phoneNumberId || waForm.phoneNumberId})
                  </span>
                </span>
              ) : (
                <span>Configure WhatsApp Business Cloud API for automated notifications and customer inquiries.</span>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {waConnected && !expandedChannels['whatsapp'] ? (
              <button
                type="button"
                onClick={() => toggleExpand('whatsapp')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                <span>Configure &amp; Test Send</span>
              </button>
            ) : waConnected && expandedChannels['whatsapp'] ? (
              <button
                type="button"
                onClick={() => toggleExpand('whatsapp')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                <span>Collapse</span>
              </button>
            ) : null}
            <div className="flex items-center gap-1.5 text-xs font-medium">
              {waConnected ? (
                <span className="inline-flex items-center gap-1 text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Connected</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-amber-700 bg-amber-50 px-2.5 py-1 rounded-full border border-amber-200">
                  <Activity className="w-3.5 h-3.5" />
                  <span>Not Connected</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {(!waConnected || expandedChannels['whatsapp']) && (
          <form onSubmit={handleSaveWaConfig} className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-slate-100">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Business Display Number
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={waForm.displayPhoneNumber}
                onChange={(e) => setWaForm({ ...waForm, displayPhoneNumber: e.target.value })}
                placeholder="+91 78717 97171"
                className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Phone Number ID (Meta API Setup)
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={waForm.phoneNumberId}
                onChange={(e) => setWaForm({ ...waForm, phoneNumberId: e.target.value })}
                placeholder="e.g. 512345678901234"
                className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                WhatsApp Business Account (WABA ID)
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={waForm.wabaId}
                onChange={(e) => setWaForm({ ...waForm, wabaId: e.target.value })}
                placeholder="e.g. 498765432109876"
                className="w-full px-3 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Cloud API System User Access Token (Write-only · Encrypted in AES-256-GCM)
              </label>
              <input
                type="password"
                disabled={!canManage}
                value={waForm.accessToken}
                onChange={(e) => setWaForm({ ...waForm, accessToken: e.target.value })}
                placeholder={
                  waInt?.metadata?.hasVaultToken
                    ? '•••••••••••••••• (Token stored encrypted; leave blank to keep existing)'
                    : 'Paste Meta System User permanent token'
                }
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Webhook Verify Token
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={waForm.webhookVerifyToken}
                onChange={(e) => setWaForm({ ...waForm, webhookVerifyToken: e.target.value })}
                placeholder="localboost_wa_verify"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>

            <div className="md:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-slate-600">
                Tokens are encrypted server-side with AES-256-GCM and never returned to the browser.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleRunWaDiagnostics}
                  disabled={runningWaDiag}
                  className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md cursor-pointer whitespace-nowrap"
                >
                  {runningWaDiag ? 'Probing Graph...' : 'Run WhatsApp Diagnostics'}
                </button>
                {canManage && waInt?.metadata?.hasVaultToken && (
                  <button
                    type="button"
                    onClick={handleClearWaToken}
                    disabled={savingWa}
                    className="px-3 py-2 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    Clear Token (Use Sandbox)
                  </button>
                )}
                {canManage && (
                  <button
                    type="submit"
                    disabled={savingWa}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingWa ? 'Saving...' : 'Save WhatsApp Config'}</span>
                  </button>
                )}
              </div>
            </div>
          </form>
        )}

        {/* Webhook Callback Configuration for Meta App Dashboard */}
        {(!waConnected || expandedChannels['whatsapp']) && (
          <div className="pt-4 border-t border-slate-200 space-y-2.5 text-xs">
            <p className="font-semibold text-slate-900">
              Meta App Dashboard &gt; WhatsApp &gt; Configuration Webhook URLs &amp; Verify Token
            </p>
            <div className="divide-y divide-slate-100">
              <div className="py-2 first:pt-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-slate-800">Shared / Production Webhook Callback URL (Primary)</p>
                  <p className="font-mono text-[11px] text-slate-600 break-all">{sharedWaWebhookUrl}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyValue('wa_shared_hook', sharedWaWebhookUrl)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedField === 'wa_shared_hook' ? 'Copied' : 'Copy Shared URL'}</span>
                </button>
              </div>
              <div className="py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-slate-800">Development Webhook Callback URL</p>
                  <p className="font-mono text-[11px] text-slate-600 break-all">{devWaWebhookUrl}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyValue('wa_dev_hook', devWaWebhookUrl)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedField === 'wa_dev_hook' ? 'Copied' : 'Copy Dev URL'}</span>
                </button>
              </div>
              <div className="py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-slate-800">Saved Webhook Verify Token</p>
                  <p className="font-mono text-[11px] text-slate-600 break-all">
                    {waForm.webhookVerifyToken || 'localboost_wa_verify'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleCopyValue('wa_verify_token', waForm.webhookVerifyToken || 'localboost_wa_verify')
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedField === 'wa_verify_token' ? 'Copied' : 'Copy Verify Token'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Owner-Approved Test Message Dispatch */}
        {canManage && (!waConnected || expandedChannels['whatsapp']) && (
          <form
            id="wa-test-send-section"
            onSubmit={handleSendWaTest}
            className="pt-4 border-t border-slate-200 space-y-3 text-xs"
          >
            <p className="font-semibold text-slate-900">
              Send Owner-Approved Test WhatsApp Message
            </p>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Recipient E.164 Digits
                </label>
                <input
                  type="text"
                  value={waTestForm.recipientPhone}
                  onChange={(e) => setWaTestForm({ ...waTestForm, recipientPhone: e.target.value })}
                  placeholder="917871797171"
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Message Mode
                </label>
                <select
                  value={waTestForm.mode}
                  onChange={(e) =>
                    setWaTestForm({
                      ...waTestForm,
                      mode: e.target.value === 'text' ? 'text' : 'template',
                    })
                  }
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="template">Approved Template</option>
                  <option value="text">Session Text</option>
                </select>
              </div>
              {waTestForm.mode === 'template' ? (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Template Name
                    </label>
                    <input
                      type="text"
                      value={waTestForm.templateName}
                      onChange={(e) => setWaTestForm({ ...waTestForm, templateName: e.target.value })}
                      placeholder="hello_world"
                      className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Language Code
                    </label>
                    <input
                      type="text"
                      value={waTestForm.languageCode}
                      onChange={(e) => setWaTestForm({ ...waTestForm, languageCode: e.target.value })}
                      placeholder="en_US"
                      className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                    />
                  </div>
                </>
              ) : (
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Message Body
                  </label>
                  <input
                    type="text"
                    value={waTestForm.messageText}
                    onChange={(e) => setWaTestForm({ ...waTestForm, messageText: e.target.value })}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={waTestForm.confirmOwnerSend}
                  onChange={(e) =>
                    setWaTestForm({ ...waTestForm, confirmOwnerSend: e.target.checked })
                  }
                />
                <span>Owner Approval: Authorize live dispatch via Meta WhatsApp Cloud API</span>
              </label>
              <button
                type="submit"
                disabled={sendingWaTest || !waForm.phoneNumberId}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap self-start sm:self-center"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sendingWaTest ? 'Dispatching...' : 'Send Test Message'}</span>
              </button>
            </div>
          </form>
        )}

        {waDiag && (!waConnected || expandedChannels['whatsapp']) && (
          <div className="pt-4 border-t border-slate-200 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900">WhatsApp Cloud API Report</span>
                <span aria-hidden="true">·</span>
                <span>
                  Vault: <strong className="text-slate-900">{waDiag.vault?.integrity ?? 'unknown'}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Quality Rating: <strong className="text-slate-900">{waDiag.qualityRating ?? 'Unknown'}</strong>
                </span>
              </div>
              <span className="font-mono tabular-nums text-slate-500">
                Checked {waDiag.checkedAt ? new Date(waDiag.checkedAt).toLocaleTimeString() : 'just now'}
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {(Array.isArray(waDiag.liveProbes) ? waDiag.liveProbes : []).map((probe) => (
                <div key={probe.id} className="py-2 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-medium text-slate-900 break-words">
                      {probe.label} · <span className="font-mono text-[11px] text-slate-500 break-all">{probe.endpoint}</span>
                    </p>
                    <p className="text-slate-600 break-words">{probe.detail}</p>
                  </div>
                  <div className="flex items-center gap-1.5 font-medium shrink-0">
                    {probe.status === 'pass' ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700">Pass</span>
                      </>
                    ) : probe.status === 'warning' ? (
                      <>
                        <Activity className="w-3.5 h-3.5 text-amber-600" />
                        <span className="text-amber-700">Action Needed</span>
                      </>
                    ) : (
                      <>
                        <XCircle className="w-3.5 h-3.5 text-red-600" />
                        <span className="text-red-700">Fail</span>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {waDiag.templates.length > 0 && (
              <div className="pt-2 border-t border-slate-100">
                <p className="font-medium text-slate-800 mb-1.5">Synced WABA Templates</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {waDiag.templates.map((tpl) => (
                    <div
                      key={`${tpl.name}-${tpl.language}`}
                      className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-2.5 py-2 bg-slate-50 border border-slate-200 rounded min-w-0"
                    >
                      <span className="font-mono text-[11px] text-slate-800 break-all min-w-0">
                        {tpl.name}
                      </span>
                      <span className="text-[11px] font-medium text-emerald-700 whitespace-nowrap shrink-0">
                        {tpl.language} · {tpl.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3, 4, 5. Other Channels (Google Business Profile, Instagram, Facebook, POS) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {channels.map((ch) => {
          const intRow = getIntegration(ch.provider);
          const isConnected = intRow?.status === 'connected';
          const isExpanded = !isConnected || Boolean(expandedChannels[ch.provider]);
          const channelMetaId = intRow?.metadata?.metaId ? String(intRow.metadata.metaId) : null;
          return (
            <div key={ch.provider} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="relative flex h-3.5 w-3.5 shrink-0">
                      {isConnected ? (
                        <>
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                          <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-500 border-2 border-white" />
                        </>
                      ) : (
                        <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-slate-300 border-2 border-white" />
                      )}
                    </span>
                    <h2 className="text-sm font-semibold text-slate-900">{ch.label}</h2>
                  </div>
                  <p className="text-xs text-slate-500">
                    {isConnected ? (
                      <span>
                        Identity: <strong className="text-slate-800">{intRow?.accountIdentity || 'Connected'}</strong>
                        {channelMetaId ? ` · Meta ID ${channelMetaId}` : ''}
                      </span>
                    ) : (
                      <span>Not configured. Connect below to enable live integration.</span>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isConnected && !expandedChannels[ch.provider] ? (
                    <button
                      type="button"
                      onClick={() => toggleExpand(ch.provider)}
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded cursor-pointer"
                    >
                      Configure
                    </button>
                  ) : isConnected && expandedChannels[ch.provider] ? (
                    <button
                      type="button"
                      onClick={() => toggleExpand(ch.provider)}
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded cursor-pointer"
                    >
                      Collapse
                    </button>
                  ) : null}

                  <span className="inline-flex items-center gap-1 text-xs font-medium">
                    {isConnected ? (
                      <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                        Connected
                      </span>
                    ) : (
                      <span className="text-slate-600 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                        Disconnected
                      </span>
                    )}
                  </span>
                </div>
              </div>

              {isConnected && intRow?.lastSyncAt && !isExpanded && (
                <p className="text-[11px] font-mono tabular-nums text-slate-400">
                  Last Synced: {new Date(intRow.lastSyncAt).toLocaleString()}
                </p>
              )}

              {isExpanded && (
                <>
                  {intRow?.lastSyncAt && (
                    <p className="text-[11px] font-mono tabular-nums text-slate-500">
                      Last Synced: {new Date(intRow.lastSyncAt).toLocaleString()}
                    </p>
                  )}

                  {ch.provider !== 'pos' && canManage && (
                    <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                      <input
                        type="text"
                        value={handles[ch.provider] ?? (isConnected ? intRow?.accountIdentity || '' : '')}
                        onChange={(e) => setHandles({ ...handles, [ch.provider]: e.target.value })}
                        placeholder={ch.placeholder}
                        className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                      <button
                        type="button"
                        disabled={busyProvider === ch.provider}
                        onClick={() => handleConnect(ch.provider)}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
                      >
                        {busyProvider === ch.provider ? 'Saving...' : isConnected ? 'Update' : 'Connect'}
                      </button>
                      {isConnected && (
                        <button
                          type="button"
                          disabled={busyProvider === ch.provider}
                          onClick={() => handleDisconnect(ch.provider)}
                          className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-md cursor-pointer whitespace-nowrap"
                        >
                          Disconnect
                        </button>
                      )}
                    </div>
                  )}

                  {ch.dedicatedModule && (
                    <div className="pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => onNavigate(ch.dedicatedModule!.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                      >
                        <span>{ch.dedicatedModule.cta}</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
