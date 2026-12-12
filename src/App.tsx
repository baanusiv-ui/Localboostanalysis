import { MetaOrganicInsightsPanel } from './components/modules/MetaOrganicInsightsPanel';
import { PosSignedExportPanel } from './components/modules/PosSignedExportPanel';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onIdTokenChanged, signOut, type User } from 'firebase/auth';
import {
  auth,
  clearGoogleBusinessAccessToken,
  clearGoogleDriveAccessToken,
  clearLegacyGoogleOAuthClientCache,
  consumeGoogleBusinessRedirectCallback,
  DEFAULT_GMB_ACCOUNT_EMAIL,
  parseGoogleOAuthCallbackFromUrl,
  parseGoogleOAuthError,
} from './lib/firebase';
import {
  apiRequest,
  setActiveOrganisationHeader,
  setAuthToken,
  setTokenRefresher,
  type GmbConnectionStatusResponse,
  type OrgMember,
  type Restaurant,
  type WorkspaceData,
  type WorkspaceRole,
} from './lib/api';
import { canAccessPbosSection } from './lib/pbos-rbac';
import { AuthGate } from './components/AuthGate';
import { CommandPaletteModal, type CommandPaletteModuleItem } from './components/CommandPaletteModal';
import { ModuleErrorBoundary } from './components/ErrorBoundary';
import { clearCachesAndReload } from './lib/bundleRecovery';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls';
import { OwnerDashboardChatWidget } from './components/OwnerDashboardChatWidget';
import { useTheme } from './hooks/useTheme';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Menu,
  Moon,
  MoreHorizontal,
  Search,
  Sun,
  X,
} from 'lucide-react';
import {
  INTELLIGENCE_SIDEBAR_ITEMS,
  MOBILE_PRIMARY_SECTIONS,
  NAV_GROUPS,
  NAV_SECTIONS,
  resolveDefaultWorkspaceForRole,
  type MainSectionId,
} from './config/navigation';
import { resolveNavigationTarget, type PrimarySectionId } from './config/routeRegistry';

const MakeAutomationModule = lazy(() =>
  import('./components/modules/MakeAutomationModule').then((m) => ({
    default: m.MakeAutomationModule,
  }))
);
const NewMenuLabModule = lazy(() =>
  import('./components/modules/NewMenuLabModule').then((m) => ({
    default: m.NewMenuLabModule,
  }))
);
const MarketingOsModule = lazy(() =>
  import('./components/modules/MarketingOsModule').then((m) => ({
    default: m.MarketingOsModule,
  }))
);
const DigitalGrowthDashboard = lazy(() =>
  import('./components/growth/DigitalGrowthDashboard').then((m) => ({
    default: m.DigitalGrowthDashboard,
  }))
);
const GrowthOverview = lazy(() => import('./components/modules/GrowthOverview'));

clearLegacyGoogleOAuthClientCache();

// Lazy-loaded Paanagam Intelligence modules for fast initial load
const MasterDashboardModule = lazy(() =>
  import('./components/modules/MasterDashboardModule').then((m) => ({
    default: m.MasterDashboardModule,
  }))
);
const EcosystemConnectionsModule = lazy(() =>
  import('./components/modules/EcosystemConnectionsModule').then((m) => ({
    default: m.EcosystemConnectionsModule,
  }))
);
const MasterBackupRestoreModule = lazy(() =>
  import('./components/modules/MasterBackupRestoreModule').then((m) => ({
    default: m.MasterBackupRestoreModule,
  }))
);
const MasterSystemHealthModule = lazy(() =>
  import('./components/modules/MasterSystemHealthModule').then((m) => ({
    default: m.MasterSystemHealthModule,
  }))
);
const MasterReportsModule = lazy(() =>
  import('./components/modules/MasterReportsModule').then((m) => ({
    default: m.MasterReportsModule,
  }))
);
const MasterAiPreferencesView = lazy(() =>
  import('./components/modules/MasterAiPreferencesAndScheduler').then((m) => ({
    default: m.MasterAiPreferencesView,
  }))
);
const MasterScheduledPostsView = lazy(() =>
  import('./components/modules/MasterAiPreferencesAndScheduler').then((m) => ({
    default: m.MasterScheduledPostsView,
  }))
);

const ConnectionsHubView = lazy(() =>
  import('./components/modules/DashboardAndProfile').then((m) => ({
    default: m.ConnectionsHubView,
  }))
);
const RestaurantProfileView = lazy(() =>
  import('./components/modules/DashboardAndProfile').then((m) => ({
    default: m.RestaurantProfileView,
  }))
);
const GoogleBusinessView = lazy(() =>
  import('./components/modules/VisibilityAndReputation').then((m) => ({
    default: m.GoogleBusinessView,
  }))
);
const LocalSeoKeywordsView = lazy(() =>
  import('./components/modules/VisibilityAndReputation').then((m) => ({
    default: m.LocalSeoKeywordsView,
  }))
);
const CompetitorWatchView = lazy(() =>
  import('./components/modules/VisibilityAndReputation').then((m) => ({
    default: m.CompetitorWatchView,
  }))
);
const ReviewsIntelligenceView = lazy(() =>
  import('./components/modules/ReviewsIntelligenceModule').then((m) => ({
    default: m.ReviewsIntelligenceView,
  }))
);
const ReviewResponderView = lazy(() =>
  import('./components/modules/ReviewResponderModule').then((m) => ({
    default: m.ReviewResponderView,
  }))
);
const RestaurantCrmView = lazy(() =>
  import('./components/modules/CrmModule').then((m) => ({
    default: m.RestaurantCrmView,
  }))
);
const PublicQrPortalView = lazy(() =>
  import('./components/modules/CrmModule').then((m) => ({
    default: m.PublicQrPortalView,
  }))
);
const ContentStudioView = lazy(() =>
  import('./components/modules/ContentStudioModule').then((m) => ({
    default: m.ContentStudioView,
  }))
);
const ApprovalsAndPublishingView = lazy(() =>
  import('./components/modules/CampaignsAndGovernance').then((m) => ({
    default: m.ApprovalsAndPublishingView,
  }))
);
const GovernanceAndAuditView = lazy(() =>
  import('./components/modules/CampaignsAndGovernance').then((m) => ({
    default: m.GovernanceAndAuditView,
  }))
);
const WhatsAppInboxView = lazy(() =>
  import('./components/modules/WhatsAppInboxModule').then((m) => ({
    default: m.WhatsAppInboxView,
  }))
);
const SocialIntelligenceView = lazy(() =>
  import('./components/modules/SocialIntelligenceModule').then((m) => ({
    default: m.SocialIntelligenceView,
  }))
);
const MetaConnectionsView = lazy(() =>
  import('./components/modules/MetaConnectionsModule').then((m) => ({
    default: m.MetaConnectionsView,
  }))
);
const PublicLegalPage = lazy(() =>
  import('./components/PublicLegalPage').then((m) => ({
    default: m.PublicLegalPage,
  }))
);
const DataIntelligenceView = lazy(() =>
  import('./components/modules/DataIntelligenceModule').then((m) => ({
    default: m.DataIntelligenceView,
  }))
);
const SearchAndAiVisibilityView = lazy(() =>
  import('./components/modules/SearchAndAiVisibilityModule').then((m) => ({
    default: m.SearchAndAiVisibilityView,
  }))
);
const PublicValayapattyCafePage = lazy(() =>
  import('./components/PublicValayapattyCafePage').then((m) => ({
    default: m.PublicValayapattyCafePage,
  }))
);
const FinancialPerformanceUnitEconomics = lazy(() =>
  import('./components/modules/FinancialPerformanceUnitEconomics').then((m) => ({
    default: m.FinancialPerformanceUnitEconomics,
  }))
);
const MasterFirebaseConfigModule = lazy(() =>
  import('./components/modules/MasterFirebaseConfigModule').then((m) => ({
    default: m.MasterFirebaseConfigModule,
  }))
);
const MasterConnectedServicesModule = lazy(() =>
  import('./components/modules/MasterConnectedServicesModule').then((m) => ({
    default: m.MasterConnectedServicesModule,
  }))
);
const SmartGmbConnectionPanel = lazy(() =>
  import('./components/SmartGmbConnectionPanel').then((m) => ({
    default: m.SmartGmbConnectionPanel,
  }))
);
const PbosOperationsHubModule = lazy(() =>
  import('./components/modules/PbosOperationsHubModule').then((m) => ({
    default: m.PbosOperationsHubModule,
  }))
);
const PublicWebsitePage = lazy(() =>
  import('./components/PublicWebsitePage').then((m) => ({
    default: m.PublicWebsitePage,
  }))
);
const ComplianceFacilitiesModule = lazy(() =>
  import('./components/modules/ComplianceFacilitiesModule').then((m) => ({
    default: m.ComplianceFacilitiesModule,
  }))
);

function toLegacyModuleRole(role: WorkspaceRole): 'owner' | 'manager' | 'operator' {
  if (role === 'owner' || role === 'administrator') return 'owner';
  if (role === 'manager') return 'manager';
  return 'operator';
}

interface MeResponse {
  user: { uid: string; email: string; name: string; role: WorkspaceRole };
  organisation: { id: number; name: string; plan: string };
  restaurants: Restaurant[];
  members: OrgMember[];
}

interface NavRouteState {
  section: PrimarySectionId;
  subTab: string;
}

function ModuleSkeleton() {
  return (
    <div className="space-y-4">
      <div className="h-32 rounded-xl bg-[#FFF8E7] dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] animate-pulse" />
      <div className="h-56 rounded-xl bg-[#FFF8E7] dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] animate-pulse" />
    </div>
  );
}

export default function App() {
  const urlParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';

  if (
    urlParams?.get('public') === 'privacy-policy' ||
    pathname === '/privacy-policy' ||
    pathname === '/privacy-policy/'
  ) {
    return (
      <Suspense fallback={<ModuleSkeleton />}>
        <PublicLegalPage page="privacy-policy" />
      </Suspense>
    );
  }

  if (
    urlParams?.get('public') === 'data-deletion' ||
    pathname === '/data-deletion' ||
    pathname === '/data-deletion/'
  ) {
    return (
      <Suspense fallback={<ModuleSkeleton />}>
        <PublicLegalPage page="data-deletion" />
      </Suspense>
    );
  }

  if (
    urlParams?.get('public') === 'valayapatty-cafe' ||
    pathname === '/valayapatty-cafe' ||
    pathname === '/valayapatty-cafe/'
  ) {
    return (
      <Suspense fallback={<ModuleSkeleton />}>
        <PublicValayapattyCafePage />
      </Suspense>
    );
  }

  if (
    pathname === '/web' ||
    pathname === '/web/' ||
    pathname === '/public' ||
    pathname === '/public/' ||
    pathname === '/menu' ||
    pathname === '/menu/' ||
    urlParams?.get('public') === 'storefront'
  ) {
    return (
      <Suspense fallback={<ModuleSkeleton />}>
        <PublicWebsitePage />
      </Suspense>
    );
  }

  const receiptMatch = pathname.match(/^\/receipt\/([a-f0-9]{16,64})\/?$/i);
  if (receiptMatch) {
    return (
      <Suspense fallback={<ModuleSkeleton />}>
        <PublicWebsitePage receiptToken={receiptMatch[1]} />
      </Suspense>
    );
  }

  if (urlParams?.get('qr') === '1' && urlParams.get('restaurantId') && urlParams.get('formId')) {
    return (
      <div className="min-h-screen bg-[#FFFBF2] dark:bg-[#17100C] px-4 py-8">
        <Suspense fallback={<ModuleSkeleton />}>
          <PublicQrPortalView
            restaurantId={Number(urlParams.get('restaurantId'))}
            formId={Number(urlParams.get('formId'))}
            sig={String(urlParams.get('sig') || '')}
          />
        </Suspense>
      </div>
    );
  }
  return <AuthenticatedApp />;
}

function AuthenticatedApp() {
  const { theme, setTheme, toggleTheme } = useTheme();

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [me, setMe] = useState<MeResponse | null>(null);
  const [activeRestaurantId, setActiveRestaurantId] = useState<number | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [route, setRoute] = useState<NavRouteState>({
    section: 'executive_dashboard',
    subTab: 'business_summary',
  });
  const [historyStack, setHistoryStack] = useState<NavRouteState[]>([]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  const [studioSubTab, setStudioSubTab] = useState<'studio' | 'campaigns'>('studio');
  const [studioDraftCampaignId, setStudioDraftCampaignId] = useState<number | null>(null);
  const [gmbConnectionStatus, setGmbConnectionStatus] =
    useState<GmbConnectionStatusResponse | null>(null);
  const [complianceUrgent30d, setComplianceUrgent30d] = useState<{
    total: number;
    expired: number;
  }>({ total: 0, expired: 0 });

  const activeRestaurantIdRef = useRef<number | null>(null);
  activeRestaurantIdRef.current = activeRestaurantId;
  const loadedUidRef = useRef<string | null>(null);

  const isMacPlatform =
    typeof navigator !== 'undefined' &&
    /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent || '');

  const navigateTo = useCallback((section: MainSectionId | string, subTab?: string) => {
    const resolved = resolveNavigationTarget(section, subTab);

    setRoute((prev) => {
      if (prev.section === resolved.section && prev.subTab === resolved.subTab) return prev;
      setHistoryStack((h) => [...h.slice(-15), prev]);
      return resolved;
    });

    if (resolved.section === 'marketing' && resolved.subTab === 'meta_social') {
      const requestedToken = `${section}:${subTab || ''}`.toLowerCase();
      if (requestedToken.includes('campaign')) {
        setStudioSubTab('campaigns');
      } else if (requestedToken.includes('studio')) {
        setStudioSubTab('studio');
      }
    }
    setMobileMenuOpen(false);
  }, []);

  const handleGoBack = useCallback(() => {
    setHistoryStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRoute(last);
      return prev.slice(0, -1);
    });
  }, []);

  const role: WorkspaceRole = me?.user?.role || 'customer';

  useEffect(() => {
    if (!activeRestaurantId || !['owner', 'administrator', 'manager'].includes(role)) {
      setComplianceUrgent30d({ total: 0, expired: 0 });
      return;
    }
    let cancelled = false;
    apiRequest<{ summary?: { totalUrgent30d?: number; expiredCount?: number } }>(
      `/api/v1/restaurants/${activeRestaurantId}/facilities/compliance-alerts`
    )
      .then((res) => {
        if (cancelled) return;
        setComplianceUrgent30d({
          total: Number(res?.summary?.totalUrgent30d || 0),
          expired: Number(res?.summary?.expiredCount || 0),
        });
      })
      .catch(() => {
        if (!cancelled) setComplianceUrgent30d({ total: 0, expired: 0 });
      });
    return () => {
      cancelled = true;
    };
  }, [activeRestaurantId, role, route.section]);
  const visibleSections = useMemo(() => {
    const workspaceMode = resolveDefaultWorkspaceForRole(role);
    return workspaceMode === 'intelligence'
      ? INTELLIGENCE_SIDEBAR_ITEMS.map((item) => {
          const base = NAV_SECTIONS.find((s) => s.id === item.id);
          return base ? { ...base, label: item.label, shortLabel: item.label } : null;
        }).filter((s): s is (typeof NAV_SECTIONS)[number] => Boolean(s))
      : NAV_SECTIONS.filter((sec) => canAccessPbosSection(role, sec.id));
  }, [role]);

  // Authoritative compatibility bridge for module callbacks, dashboard shortcuts & Command Palette
  const handleLegacyOrPaletteNavigate = useCallback(
    (target: string, subTab?: string) => {
      navigateTo(target, subTab);
    },
    [navigateTo]
  );

  // Command palette items scoped to the current role's visible Paanagam Intelligence sections
  const paletteItems = useMemo<CommandPaletteModuleItem[]>(() => {
    const items: CommandPaletteModuleItem[] = [];
    for (const sec of visibleSections) {
      for (const sub of sec.subTabs) {
        items.push({
          id: `${sec.id}:${sub.id}`,
          label: sub.label,
          subtitle: sec.subtitle,
          section: sec.label,
          keywords: [
            sec.label.toLowerCase(),
            sub.label.toLowerCase(),
            ...sub.description.toLowerCase().split(/\s+/).filter(Boolean),
          ],
          icon: sec.icon,
        });
      }
    }
    return items;
  }, [visibleSections]);

  useEffect(() => {
    if (!firebaseUser) {
      setCommandPaletteOpen(false);
      return;
    }
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      const isCmdOrCtrl = e.metaKey || e.ctrlKey;
      if (isCmdOrCtrl && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [firebaseUser]);

  const fetchSessionAndWorkspace = useCallback(async (preferredRestaurantId?: number) => {
    setLoading(true);
    setLoadError(null);
    try {
      const meData = await apiRequest<MeResponse>('/api/v1/auth/me');
      setMe(meData);
      setActiveOrganisationHeader(meData.organisation?.id ?? null);
      const targetId =
        preferredRestaurantId ||
        activeRestaurantIdRef.current ||
        meData.restaurants?.[0]?.id ||
        null;
      if (targetId) {
        activeRestaurantIdRef.current = targetId;
        setActiveRestaurantId(targetId);
        const ws = await apiRequest<WorkspaceData>(`/api/v1/restaurants/${targetId}/workspace`);
        setWorkspace(ws);
        apiRequest<GmbConnectionStatusResponse>(
          `/api/v1/restaurants/${targetId}/google/connection-status`
        )
          .then((status) => setGmbConnectionStatus(status))
          .catch(() => {});
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Unable to load Paanagam Intelligence workspace.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    parseGoogleOAuthCallbackFromUrl();
    consumeGoogleBusinessRedirectCallback().catch(() => {});

    let settled = false;
    const readyTimer = window.setTimeout(() => {
      if (!settled) setAuthReady(true);
    }, 3500);

    setTokenRefresher(async (forceRefresh = false) => {
      const current = auth.currentUser;
      if (!current) return null;
      return current.getIdToken(Boolean(forceRefresh));
    });

    const unsub = onIdTokenChanged(auth, async (user) => {
      settled = true;
      window.clearTimeout(readyTimer);
      setFirebaseUser(user);
      setAuthReady(true);

      if (user) {
        const signedInEmail = (user.email || '').trim().toLowerCase();
        if (signedInEmail !== DEFAULT_GMB_ACCOUNT_EMAIL.toLowerCase()) {
          loadedUidRef.current = null;
          setAuthToken(null);
          setActiveOrganisationHeader(null);
          clearGoogleBusinessAccessToken();
          clearGoogleDriveAccessToken();
          setMe(null);
          setWorkspace(null);
          setFirebaseUser(null);
          setAuthError(
            `Access restricted to single owner (${DEFAULT_GMB_ACCOUNT_EMAIL}). Signed out "${user.email || 'unknown account'}".`
          );
          await signOut(auth).catch(() => {});
          return;
        }
        try {
          const token = await user.getIdToken();
          setAuthToken(token);
          setAuthError(null);
          if (loadedUidRef.current !== user.uid) {
            loadedUidRef.current = user.uid;
            await fetchSessionAndWorkspace();
          }
        } catch (err: any) {
          const parsed = parseGoogleOAuthError(err);
          setAuthError(parsed.message || 'Failed to verify session.');
        }
      } else {
        loadedUidRef.current = null;
        setAuthToken(null);
        setActiveOrganisationHeader(null);
        clearGoogleBusinessAccessToken();
        clearGoogleDriveAccessToken();
        setMe(null);
        setWorkspace(null);
      }
    });

    return () => {
      window.clearTimeout(readyTimer);
      setTokenRefresher(null);
      unsub();
    };
  }, [fetchSessionAndWorkspace]);

  const refreshWorkspace = useCallback(async () => {
    if (!activeRestaurantId || !firebaseUser) return;
    const token = await firebaseUser.getIdToken();
    setAuthToken(token);
    const [meData, ws, gmbStatus] = await Promise.all([
      apiRequest<MeResponse>('/api/v1/auth/me'),
      apiRequest<WorkspaceData>(`/api/v1/restaurants/${activeRestaurantId}/workspace`),
      apiRequest<GmbConnectionStatusResponse>(
        `/api/v1/restaurants/${activeRestaurantId}/google/connection-status`
      ).catch(() => null),
    ]);
    setMe(meData);
    setWorkspace(ws);
    if (gmbStatus) setGmbConnectionStatus(gmbStatus);
  }, [activeRestaurantId, firebaseUser]);

  // Silent GMB keep-alive every 20 minutes
  useEffect(() => {
    if (!activeRestaurantId || !firebaseUser) return;
    let lastCheckedAt = Date.now();

    const runSilentKeepAlive = async () => {
      try {
        const token = await firebaseUser.getIdToken();
        setAuthToken(token);
        const status = await apiRequest<GmbConnectionStatusResponse>(
          `/api/v1/restaurants/${activeRestaurantId}/google/connection-status`
        );
        lastCheckedAt = Date.now();
        setGmbConnectionStatus(status);
      } catch {
        // Ignore transient network blips
      }
    };

    const intervalId = window.setInterval(() => void runSilentKeepAlive(), 20 * 60 * 1000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheckedAt >= 5 * 60 * 1000) {
        void runSilentKeepAlive();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [activeRestaurantId, firebaseUser]);

  const handleSelectRestaurant = useCallback(
    async (id: number) => {
      setActiveRestaurantId(id);
      if (firebaseUser) {
        const token = await firebaseUser.getIdToken();
        setAuthToken(token);
        await fetchSessionAndWorkspace(id);
      }
    },
    [fetchSessionAndWorkspace, firebaseUser]
  );

  const handleSignOut = async () => {
    clearGoogleBusinessAccessToken();
    clearGoogleDriveAccessToken();
    await signOut(auth);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#FFFBF2] dark:bg-[#17100C] flex flex-col items-center justify-center gap-3 text-sm text-[#6B5142] dark:text-[#D4C2AD]">
        <img
          src="/src/assets/images/restaurant_brand_mark_1794876830447.jpg"
          alt="Paanagam Business OS"
          className="w-12 h-12 rounded-xl object-cover border border-[#D6A437]/50"
        />
        <span>Initializing Paanagam Business OS (PBOS)...</span>
      </div>
    );
  }

  if (!firebaseUser) {
    return <AuthGate errorMessage={authError} />;
  }

  const activeSectionDef =
    visibleSections.find((s) => s.id === route.section) ||
    NAV_SECTIONS.find((s) => s.id === route.section) ||
    visibleSections[0] ||
    NAV_SECTIONS[0];
  const activeSubTabDef =
    activeSectionDef.subTabs.find((t) => t.id === route.subTab) || activeSectionDef.subTabs[0];

  const groupedSections = NAV_GROUPS.map((group) => ({
    ...group,
    items: visibleSections.filter((sec) => sec.group === group.id),
  })).filter((g) => g.items.length > 0);

  const mobilePinnedSections = MOBILE_PRIMARY_SECTIONS.map((id) =>
    visibleSections.find((sec) => sec.id === id)
  ).filter((s): s is (typeof NAV_SECTIONS)[number] => Boolean(s));
  const isRouteInMobilePinned = mobilePinnedSections.some((sec) => sec.id === route.section);

  const restaurantsList = (me?.restaurants || []).filter(Boolean);
  const activeRestaurantName =
    restaurantsList.find((r) => r.id === activeRestaurantId)?.name ||
    restaurantsList[0]?.name ||
    me?.organisation?.name ||
    'Paanagam Café';

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#3E2723] text-[#FFF8E7] border-r border-[#4F3528]">
      {/* Brand Lockup — Single-Line */}
      <div className="h-14 px-3.5 border-b border-[#4F3528] flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => navigateTo('executive_dashboard', 'business_summary')}
          className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D6A437] rounded-md"
        >
          <img
            src="/src/assets/images/restaurant_brand_mark_1794876830447.jpg"
            alt="Paanagam OS"
            referrerPolicy="no-referrer"
            className="w-7 h-7 rounded-md object-cover border border-[#D6A437]/50 shrink-0"
          />
          {!sidebarCollapsed && (
            <span className="font-display text-sm font-semibold tracking-tight whitespace-nowrap truncate">
              Paanagam OS
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-[#FFF8E7]/80 hover:text-white rounded-md cursor-pointer"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setSidebarCollapsed((c) => !c)}
          className="hidden lg:inline-flex p-1.5 min-h-[32px] min-w-[32px] items-center justify-center text-[#D4C2AD] hover:text-[#FFF8E7] hover:bg-[#4F3528]/70 rounded-md transition-colors cursor-pointer"
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      {/* Quiet Outlet Context / Switcher */}
      {!sidebarCollapsed && (
        <div className="px-3.5 py-2.5 border-b border-[#4F3528]">
          {restaurantsList.length > 1 ? (
            <select
              aria-label="Select outlet"
              value={activeRestaurantId || ''}
              onChange={(e) => handleSelectRestaurant(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 text-xs font-medium text-[#FFF8E7] bg-[#2C1C14] border border-[#5B3D2E] rounded-md focus:outline-none focus:ring-2 focus:ring-[#D6A437]"
            >
              {restaurantsList.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          ) : (
            <p className="text-xs font-medium text-[#E8D8C3] truncate px-1">{activeRestaurantName}</p>
          )}
        </div>
      )}

      {/* Grouped Single-Line Navigation */}
      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5">
        {groupedSections.length === 0 && !sidebarCollapsed && (
          <div className="px-2.5 py-3 rounded-lg bg-[#2C1C14]/80 border border-[#5B3D2E] space-y-2.5 text-xs text-[#E8D8C3]">
            <p className="leading-relaxed">
              {loadError
                ? 'Workspace navigation will load once the backend connection is restored.'
                : 'Loading Paanagam workspace navigation...'}
            </p>
            {loadError && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void fetchSessionAndWorkspace();
                  }}
                  className="px-2.5 py-1.5 rounded-md bg-[#D6A437] text-[#17100C] font-semibold cursor-pointer"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => void clearCachesAndReload()}
                  className="px-2.5 py-1.5 rounded-md border border-[#6E4B3A] text-[#FFF8E7] hover:bg-[#4F3528] cursor-pointer"
                >
                  Reload Page
                </button>
              </div>
            )}
          </div>
        )}
        {groupedSections.map((group, groupIndex) => (
          <div
            key={group.id}
            className={
              sidebarCollapsed && groupIndex > 0 ? 'pt-3 border-t border-[#4F3528]' : undefined
            }
          >
            {!sidebarCollapsed && (
              <p className="px-2.5 mb-1.5 text-[11px] font-medium text-[#C5AE96] truncate">
                {group.label}
              </p>
            )}
            <div className="space-y-0.5">
              {group.items.map((sec) => {
                const Icon = sec.icon;
                const isActive = route.section === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => navigateTo(sec.id)}
                    title={sidebarCollapsed ? sec.shortLabel : undefined}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full flex items-center ${
                      sidebarCollapsed ? 'justify-center px-2' : 'gap-2.5 px-2.5'
                    } py-2 min-h-[38px] rounded-lg text-[13px] transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D6A437] ${
                      isActive
                        ? 'bg-[#D6A437] text-[#17100C] font-semibold'
                        : 'text-[#F3E6D3] hover:bg-[#4F3528]/80 font-medium'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {!sidebarCollapsed && (
                      <span className="truncate flex-1 text-left">{sec.shortLabel}</span>
                    )}
                    {sec.id === 'facilities_utilities' && complianceUrgent30d.total > 0 && (
                      <span
                        title={`${complianceUrgent30d.total} compliance item(s) expiring within 30 days`}
                        className={`inline-flex items-center justify-center rounded-full font-mono text-[10px] font-bold px-1.5 min-w-[18px] h-[18px] shrink-0 ${
                          complianceUrgent30d.expired > 0
                            ? 'bg-red-600 text-white'
                            : 'bg-amber-500 text-[#17100C]'
                        }`}
                      >
                        {complianceUrgent30d.total}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Quiet Account Footer */}
      <div className="px-3 py-2.5 border-t border-[#4F3528] flex items-center justify-between gap-2">
        {!sidebarCollapsed && (
          <p className="text-xs text-[#E8D8C3] truncate min-w-0">
            {me?.user?.name || firebaseUser.email}
          </p>
        )}
        <button
          type="button"
          onClick={handleSignOut}
          title="Sign Out"
          aria-label="Sign out"
          className="p-2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-[#D4C2AD] hover:text-[#FFF8E7] hover:bg-[#4F3528] rounded-lg transition-colors cursor-pointer shrink-0"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  const activeRouteId = `${route.section}:${route.subTab}`;
  const activeRouteLabel = `${activeSectionDef.label} / ${activeSubTabDef.label}`;

  const renderActiveRouteContent = () => {
    if (!workspace) return null;
    const restaurantId = workspace.restaurant.id;
    const legacyRole = toLegacyModuleRole(role);
    const canManage = role === 'owner' || role === 'administrator' || role === 'manager';

    switch (activeRouteId) {
      // 1. EXECUTIVE DASHBOARD (4 sub-tabs)
      case 'ai_advisor:advisor_brief':
      case 'executive_dashboard:business_summary':
        return (
          <MasterDashboardModule
            restaurantId={restaurantId}
            workspace={workspace}
            subTab="overview"
            onNavigateTarget={(sec, sub) => navigateTo(sec, sub)}
          />
        );
      case 'business_intelligence:new_menu_lab':
        return (
          <NewMenuLabModule
            workspace={workspace}
            userRole={legacyRole}
            onRefresh={refreshWorkspace}
          />
        );
      case 'sales_intelligence:sales_analytics':
      case 'reports_alerts:scheduled_reports':
      case 'business_intelligence:data_intelligence':
      case 'executive_dashboard:data_intelligence':
        return (
          <div className="space-y-6">
            <DataIntelligenceView
              workspace={workspace}
              userRole={legacyRole}
              onRefresh={refreshWorkspace}
              onNavigate={handleLegacyOrPaletteNavigate}
            />
            <MasterReportsModule restaurantId={restaurantId} periodTab="daily" />
          </div>
        );
      case 'reports_alerts:priority_alerts':
      case 'executive_dashboard:priority_alerts':
        return (
          <MasterDashboardModule
            restaurantId={restaurantId}
            subTab="alerts"
            onNavigateTarget={(sec, sub) => navigateTo(sec, sub)}
          />
        );
      case 'competitor_intelligence:competitor_radar':
        return (
          <MasterDashboardModule
            restaurantId={restaurantId}
            workspace={workspace}
            subTab="overview"
            onNavigateTarget={(sec, sub) => navigateTo(sec, sub)}
          />
        );
      case 'executive_dashboard:connection_health':
        return (
          <EcosystemConnectionsModule
            restaurantId={restaurantId}
            mode="connections_all"
            compact
            onNavigate={(sec, sub) => navigateTo(sec, sub)}
          />
        );

      // 2. ORDERS (1 sub-tab)
      case 'orders:live_queue':
        return <PbosOperationsHubModule mode="orders_queue" userRole={role} />;

      // 3. FINANCE (2 sub-tabs — strictly blocked on backend & UI for cashiers/customers)
      case 'finance:gst_reconciliation':
        return <PbosOperationsHubModule mode="finance_gst" userRole={role} />;
      case 'finance:financial_economics':
        return (
          <FinancialPerformanceUnitEconomics
            workspace={workspace}
            userRole={legacyRole}
            onRefresh={refreshWorkspace}
            onNavigate={handleLegacyOrPaletteNavigate}
          />
        );

      // 4. WEBSITE MANAGEMENT (2 sub-tabs)
      case 'website_management:storefront_manager':
        return <PbosOperationsHubModule mode="website_manager" userRole={role} />;
      case 'website_management:public_preview':
        return <PublicValayapattyCafePage embedded />;

      // 5. CUSTOMERS AND LOYALTY (3 sub-tabs)
      case 'customers_loyalty:crm':
        return (
          <RestaurantCrmView
            workspace={workspace}
            userRole={legacyRole}
            onRefresh={refreshWorkspace}
            onNavigate={handleLegacyOrPaletteNavigate}
          />
        );
      case 'customers_loyalty:loyalty':
        return (
          <EcosystemConnectionsModule
            restaurantId={restaurantId}
            mode="personalized_loyalty"
            onNavigate={(sec, sub) => navigateTo(sec, sub)}
          />
        );
      case 'customers_loyalty:win_back':
        return (
          <EcosystemConnectionsModule
            restaurantId={restaurantId}
            mode="win_back"
            onNavigate={(sec, sub) => navigateTo(sec, sub)}
          />
        );

      // 10. MARKETING (3 sub-tabs)
      case 'marketing:marketing_os':
        return (
          <MarketingOsModule
            onNavigate={handleLegacyOrPaletteNavigate}
          />
        );
      case 'marketing:meta_social':
        return (
          <div className="space-y-6">
            {role === 'owner' && <MetaOrganicInsightsPanel key={`${me?.user.uid}:${me?.organisation.id}:${restaurantId}`} restaurantId={restaurantId} />}
            <SocialIntelligenceView
              workspace={workspace}
              userRole={legacyRole}
              onRefresh={refreshWorkspace}
              onNavigate={handleLegacyOrPaletteNavigate}
            />
            <ContentStudioView
              workspace={workspace}
              userRole={legacyRole}
              activeTab={studioSubTab}
              onTabChange={setStudioSubTab}
              onRefresh={refreshWorkspace}
              onNavigate={handleLegacyOrPaletteNavigate}
              initialCampaignId={studioDraftCampaignId}
              onClearInitialCampaign={() => setStudioDraftCampaignId(null)}
              onDraftForCampaign={(campaignId) => {
                setStudioDraftCampaignId(campaignId);
                setStudioSubTab('studio');
                navigateTo('marketing', 'meta_social');
              }}
            />
          </div>
        );
      case 'marketing:content_calendar':
        return (
          <div className="space-y-6">
            <MasterScheduledPostsView restaurantId={restaurantId} />
            <ApprovalsAndPublishingView
              workspace={workspace}
              userRole={legacyRole}
              onRefresh={refreshWorkspace}
              onNavigate={handleLegacyOrPaletteNavigate}
            />
          </div>
        );
      case 'marketing:meta_connections':
        return (
          <MetaConnectionsView
            workspace={workspace}
            userRole={legacyRole}
            onRefresh={refreshWorkspace}
            onNavigate={handleLegacyOrPaletteNavigate}
          />
        );

      // 11. WHATSAPP AND COMMUNICATIONS (3 sub-tabs)
      case 'whatsapp_communications:whatsapp_inbox':
        return (
          <WhatsAppInboxView
            workspace={workspace}
            userRole={legacyRole}
            onNavigate={handleLegacyOrPaletteNavigate}
          />
        );
      case 'whatsapp_communications:receipts':
        return (
          <EcosystemConnectionsModule
            restaurantId={restaurantId}
            mode="receipts"
            onNavigate={(sec, sub) => navigateTo(sec, sub)}
          />
        );
      case 'whatsapp_communications:whatsapp_setup':
        return (
          <ConnectionsHubView
            workspace={workspace}
            userRole={legacyRole}
            onRefresh={refreshWorkspace}
            onNavigate={handleLegacyOrPaletteNavigate}
            gmbConnectionStatus={gmbConnectionStatus}
            onGmbConnectionStatusChange={setGmbConnectionStatus}
            providerScope="whatsapp"
          />
        );

      // 12. SEO AND GEO (4 sub-tabs)
      case 'seo_geo:growth_overview':
        return <GrowthOverview key={restaurantId} restaurantId={restaurantId} organisationId={me?.organisation?.id} />;
      case 'seo_geo:digital_growth':
        return (
          <DigitalGrowthDashboard
            restaurantId={restaurantId}
            workspace={workspace}
            userRole={legacyRole}
            canManage={canManage}
            onRefresh={refreshWorkspace}
            onNavigate={handleLegacyOrPaletteNavigate}
            gmbConnectionStatus={gmbConnectionStatus}
            onGmbConnectionStatusChange={setGmbConnectionStatus}
          />
        );
      case 'seo_geo:gbp':
        return (
          <div className="space-y-6">
            <GoogleBusinessView
              workspace={workspace}
              userRole={legacyRole}
              onRefresh={refreshWorkspace}
              onNavigate={handleLegacyOrPaletteNavigate}
              gmbConnectionStatus={gmbConnectionStatus}
              onGmbConnectionStatusChange={setGmbConnectionStatus}
            />
            <ReviewResponderView workspace={workspace} userRole={legacyRole} />
            <ReviewsIntelligenceView
              workspace={workspace}
              userRole={legacyRole}
              onRefresh={refreshWorkspace}
              onNavigate={handleLegacyOrPaletteNavigate}
            />
          </div>
        );
      case 'seo_geo:seo':
        return (
          <div className="space-y-6">
            <LocalSeoKeywordsView workspace={workspace} onRefresh={refreshWorkspace} />
            <SearchAndAiVisibilityView restaurantId={restaurantId} subTab="local_seo" />
            <CompetitorWatchView
              workspace={workspace}
              userRole={legacyRole}
              onRefresh={refreshWorkspace}
              onNavigate={handleLegacyOrPaletteNavigate}
            />
          </div>
        );
      case 'seo_geo:geo':
        return <SearchAndAiVisibilityView restaurantId={restaurantId} subTab="geo_analysis" />;
      case 'seo_geo:google_services':
        return (
          <div className="space-y-6">
            <SmartGmbConnectionPanel
              restaurantId={restaurantId}
              canManage={canManage}
              initialStatus={gmbConnectionStatus}
              onStatusChange={setGmbConnectionStatus}
              onWorkspaceRefresh={refreshWorkspace}
            />
            <MasterConnectedServicesModule
              restaurantId={restaurantId}
              providerGroup="google"
              onOpenLegacyProviderSetup={(provider) => {
                if (provider === 'meta') navigateTo('marketing', 'meta_connections');
                else if (provider === 'whatsapp') navigateTo('whatsapp_communications', 'whatsapp_setup');
                else navigateTo('seo_geo', 'google_services');
              }}
            />
          </div>
        );

      // 13. AUTOMATIONS (4 sub-tabs)
      case 'automations:internal_workflows':
        return <PbosOperationsHubModule mode="internal_workflows" userRole={role} />;
      case 'automations:active_workflows':
        return (
          <EcosystemConnectionsModule
            restaurantId={restaurantId}
            mode="active_workflows"
            onNavigate={(sec, sub) => navigateTo(sec, sub)}
          />
        );
      case 'automations:system_diagnostics':
        return <MasterSystemHealthModule restaurantId={restaurantId} />;
      case 'automations:make_automation':
        return <MakeAutomationModule restaurantId={restaurantId} canManage={canManage} onRefreshGrowth={refreshWorkspace} />;
      case 'automations:failures':
        return (
          <EcosystemConnectionsModule
            restaurantId={restaurantId}
            mode="failures"
            onNavigate={(sec, sub) => navigateTo(sec, sub)}
          />
        );

      // Compliance and Facilities (6 sub-tabs — migrated from paanagam-ai-pos)
      case 'facilities_utilities:compliance_licences':
        return (
          <ComplianceFacilitiesModule
            restaurantId={restaurantId}
            mode="compliance_licences"
            canManage={canManage}
          />
        );
      case 'facilities_utilities:compliance_audit':
        return (
          <ComplianceFacilitiesModule
            restaurantId={restaurantId}
            mode="compliance_audit"
            canManage={canManage}
          />
        );
      case 'facilities_utilities:cctv_vision':
        return (
          <ComplianceFacilitiesModule
            restaurantId={restaurantId}
            mode="cctv_vision"
            canManage={canManage}
          />
        );
      case 'facilities_utilities:workforce_intelligence':
        return (
          <ComplianceFacilitiesModule
            restaurantId={restaurantId}
            mode="workforce_intelligence"
            canManage={canManage}
          />
        );
      case 'facilities_utilities:energy_management':
        return (
          <ComplianceFacilitiesModule
            restaurantId={restaurantId}
            mode="energy_management"
            canManage={canManage}
          />
        );
      case 'facilities_utilities:equipment_maintenance':
        return (
          <ComplianceFacilitiesModule
            restaurantId={restaurantId}
            mode="equipment_maintenance"
            canManage={canManage}
          />
        );
      case 'facilities_utilities:housekeeping':
        return (
          <ComplianceFacilitiesModule
            restaurantId={restaurantId}
            mode="housekeeping"
            canManage={canManage}
          />
        );

      // 14. SETTINGS (7 sub-tabs)
      case 'settings:business_profile':
        return (
          <div className="space-y-4">
            <RestaurantProfileView
              workspace={workspace}
              userRole={legacyRole}
              onRefresh={refreshWorkspace}
            />
            {role === 'owner' && restaurantId > 0 && <PosSignedExportPanel key={restaurantId} restaurantId={restaurantId} />}
          </div>
        );
      case 'settings:firebase_migration':
        return <PbosOperationsHubModule mode="firebase_migration" userRole={role} />;
      case 'settings:users_and_permissions':
        return (
          <GovernanceAndAuditView
            workspace={workspace}
            members={me?.members || []}
            userRole={role}
            onRefresh={refreshWorkspace}
            viewMode="users"
          />
        );
      case 'settings:ai_preferences':
        return (
          <MasterAiPreferencesView
            restaurantId={restaurantId}
            theme={theme}
            onChangeTheme={setTheme}
          />
        );
      case 'settings:firebase_and_security':
        return <MasterFirebaseConfigModule restaurantId={restaurantId} />;
      case 'settings:backup_and_restore':
        return <MasterBackupRestoreModule restaurantId={restaurantId} />;
      case 'settings:audit_logs':
        return (
          <GovernanceAndAuditView
            workspace={workspace}
            members={me?.members || []}
            userRole={role}
            onRefresh={refreshWorkspace}
            viewMode="audit"
          />
        );

      // Safe non-blank fallback (never silently returns null)
      default:
        return (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-white dark:bg-[#221712] p-6 space-y-3">
            <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h2 className="font-display text-base font-semibold">
                Module Route Not Registered ({activeRouteId})
              </h2>
            </div>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
              The requested view could not be matched to an active module. Return to Executive Dashboard to continue working.
            </p>
            <button
              type="button"
              onClick={() => navigateTo('executive_dashboard', 'business_summary')}
              className="px-4 py-2 text-xs font-medium bg-[#3E2723] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] rounded-lg cursor-pointer"
            >
              Return to Executive Dashboard
            </button>
          </div>
        );
    }
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#FFF8E7] dark:bg-[#17100C] text-[#3E2723] dark:text-[#FFF8E7] flex flex-col">
      <OfflineIndicator />

      <div className="flex flex-1 min-h-0">
        {/* Desktop Collapsible Sidebar */}
        <aside
          className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-all duration-200 ${
            sidebarCollapsed ? 'w-16' : 'w-60'
          }`}
        >
          {SidebarContent}
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="w-64 h-full shadow-2xl">{SidebarContent}</div>
            <div className="flex-1 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
          </div>
        )}

        {/* Main Column */}
        <div className="flex-1 min-w-0 flex flex-col pb-16 lg:pb-0">
          {/* Calm Top Header */}
          <header className="h-14 bg-white/95 dark:bg-[#221712]/95 backdrop-blur-sm border-b border-[#E8DEC8] dark:border-[#3E2B21] px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-[#3E2723] dark:text-[#FFF8E7] rounded-lg hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] cursor-pointer shrink-0"
                aria-label="Open navigation"
              >
                <Menu className="w-5 h-5" />
              </button>

              {historyStack.length > 0 && (
                <button
                  type="button"
                  onClick={handleGoBack}
                  title="Go Back"
                  className="p-1.5 min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-[#6B5142] dark:text-[#D4C2AD] hover:text-[#3E2723] dark:hover:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] transition-colors cursor-pointer shrink-0"
                  aria-label="Go back"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}

              <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0 truncate">
                {activeSectionDef.subTabs.length > 1 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => navigateTo(activeSectionDef.id, activeSectionDef.defaultSubTab)}
                      className="hidden sm:inline font-medium text-[#6B5142] dark:text-[#D4C2AD] hover:text-[#3E2723] dark:hover:text-[#FFF8E7] transition-colors whitespace-nowrap truncate cursor-pointer"
                    >
                      {activeSectionDef.shortLabel}
                    </button>
                    <span className="hidden sm:inline text-[#C5B39A] dark:text-[#5B4335]" aria-hidden="true">
                      /
                    </span>
                    <span className="font-semibold text-[#3E2723] dark:text-[#FFF8E7] whitespace-nowrap truncate">
                      {activeSubTabDef.label}
                    </span>
                  </>
                ) : (
                  <span className="font-semibold text-[#3E2723] dark:text-[#FFF8E7] whitespace-nowrap truncate">
                    {activeSectionDef.shortLabel}
                  </span>
                )}
              </nav>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {complianceUrgent30d.total > 0 && (
                <button
                  type="button"
                  onClick={() => navigateTo('facilities_utilities', 'compliance_licences')}
                  title={`${complianceUrgent30d.total} compliance item(s) expiring within 30 days`}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-bold rounded-lg border-2 cursor-pointer whitespace-nowrap shrink-0 shadow-sm ${
                    complianceUrgent30d.expired > 0
                      ? 'bg-red-600 hover:bg-red-700 border-red-700 text-white'
                      : 'bg-amber-100 hover:bg-amber-200 border-amber-500 text-amber-950 dark:bg-amber-950/75 dark:text-amber-200'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">
                    {complianceUrgent30d.expired > 0
                      ? `${complianceUrgent30d.total} Compliance Alert${complianceUrgent30d.total === 1 ? '' : 's'}`
                      : `${complianceUrgent30d.total} Expiring ≤30d`}
                  </span>
                  <span className="sm:hidden">{complianceUrgent30d.total}</span>
                </button>
              )}
              <PWAInstallButton compact />

              <button
                type="button"
                onClick={() => setCommandPaletteOpen(true)}
                title="Quick jump (Cmd+K / Ctrl+K)"
                className="inline-flex items-center gap-2 px-3 py-1.5 min-h-[36px] text-xs font-medium text-[#6B5142] dark:text-[#D4C2AD] bg-[#FFF8E7] dark:bg-[#2C1E17] border border-[#E8DEC8] dark:border-[#3E2B21] hover:border-[#D6A437]/70 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5 text-[#8E7463] dark:text-[#D4C2AD]" />
                <span className="hidden md:inline">Search</span>
                <kbd className="hidden sm:inline text-[10px] font-mono text-[#8E7463] dark:text-[#C5AE96]">
                  {isMacPlatform ? '⌘K' : 'Ctrl+K'}
                </kbd>
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                title={theme === 'dark' ? 'Switch to Light Warm Ivory' : 'Switch to Dark Walnut'}
                className="p-2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#2C1E17] text-[#3E2723] dark:text-[#D6A437] hover:bg-[#FFF8E7] dark:hover:bg-[#38271E] transition-colors cursor-pointer shrink-0"
                aria-label="Toggle theme"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </header>

          {/* Clean Underline Sub-Tab Bar (only shown when section has multiple views) */}
          {activeSectionDef.subTabs.length > 1 && (
            <div className="bg-white dark:bg-[#1E140F] border-b border-[#E8DEC8] dark:border-[#3E2B21] px-4 sm:px-6 overflow-x-auto">
              <div className="flex items-center gap-1 min-w-max" role="tablist" aria-label={activeSectionDef.label}>
                {activeSectionDef.subTabs.map((tab) => {
                  const active = route.subTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      title={tab.description}
                      onClick={() => navigateTo(activeSectionDef.id, tab.id)}
                      className={`px-3 py-2.5 min-h-[42px] border-b-2 text-[13px] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#D6A437] ${
                        active
                          ? 'border-[#3E2723] text-[#3E2723] dark:border-[#D6A437] dark:text-[#FFF8E7] font-semibold'
                          : 'border-transparent text-[#6B5142] dark:text-[#C5AE96] hover:text-[#3E2723] dark:hover:text-[#FFF8E7] hover:bg-[#FFF8E7]/70 dark:hover:bg-[#2C1E17]/60 rounded-t-md font-medium'
                      }`}
                    >
                      {tab.shortLabel || tab.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Active Workspace Content */}
          <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-20 lg:pb-8 max-w-7xl w-full mx-auto">
            {loading && !workspace ? (
              <ModuleSkeleton />
            ) : loadError ? (
              <div className="rounded-xl border border-red-300 dark:border-red-900 bg-white dark:bg-[#221712] p-6 space-y-3">
                <p className="text-sm font-medium text-red-800 dark:text-red-200">{loadError}</p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => fetchSessionAndWorkspace()}
                    className="px-4 py-2 text-xs font-medium bg-[#3E2723] text-[#FFF8E7] rounded-lg cursor-pointer"
                  >
                    Retry Connection
                  </button>
                  <button
                    type="button"
                    onClick={() => void clearCachesAndReload()}
                    className="px-4 py-2 text-xs font-medium border border-[#D8C7AE] dark:border-[#4F3528] text-[#3E2723] dark:text-[#FFF8E7] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17] rounded-lg cursor-pointer"
                  >
                    Clear Cache &amp; Reload
                  </button>
                </div>
              </div>
            ) : workspace ? (
              <ModuleErrorBoundary resetKey={activeRouteId} moduleLabel={activeRouteLabel}>
                <Suspense fallback={<ModuleSkeleton />}>{renderActiveRouteContent()}</Suspense>
              </ModuleErrorBoundary>
            ) : (
              <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-6 space-y-3">
                <p className="text-sm font-medium text-[#3E2723] dark:text-[#FFF8E7]">
                  Workspace session not loaded yet.
                </p>
                <button
                  type="button"
                  onClick={() => fetchSessionAndWorkspace()}
                  className="px-4 py-2 text-xs font-medium bg-[#3E2723] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C] rounded-lg cursor-pointer"
                >
                  Load Workspace
                </button>
              </div>
            )}

            <footer className="mt-10 pt-5 pb-6 border-t border-[#E8DEC8] dark:border-[#3E2B21] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#6B5142] dark:text-[#D4C2AD]">
              <p>© 2026 Paanagam (பானகம்) · Paanagam Business OS (PBOS)</p>
              <div className="flex flex-wrap items-center gap-5">
                <a
                  href="/web"
                  className="hover:text-[#3E2723] dark:hover:text-[#FFF8E7] underline decoration-[#26966C] underline-offset-4"
                >
                  Public Storefront (/web)
                </a>
                <a
                  href="/valayapatty-cafe"
                  className="hover:text-[#3E2723] dark:hover:text-[#FFF8E7] underline decoration-[#D97706] underline-offset-4"
                >
                  Valayapatty Café
                </a>
                <a
                  href="/privacy-policy"
                  className="hover:text-[#3E2723] dark:hover:text-[#FFF8E7] underline decoration-[#D97706] underline-offset-4"
                >
                  Privacy Policy
                </a>
                <a
                  href="/data-deletion"
                  className="hover:text-[#3E2723] dark:hover:text-[#FFF8E7] underline decoration-[#D97706] underline-offset-4"
                >
                  Data Deletion
                </a>
              </div>
            </footer>
          </main>
        </div>
      </div>

      {/* Clean 5-Slot Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-[#221712]/95 backdrop-blur-sm border-t border-[#E8DEC8] dark:border-[#3E2B21] pb-safe"
      >
        <div className="flex items-stretch">
          {mobilePinnedSections.map((sec) => {
            const Icon = sec.icon;
            const active = route.section === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => navigateTo(sec.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex-1 min-w-0 flex flex-col items-center justify-center py-2 px-1 min-h-[52px] text-[11px] transition-colors cursor-pointer border-t-2 ${
                  active
                    ? 'border-[#3E2723] dark:border-[#D6A437] text-[#3E2723] dark:text-[#FFF8E7] font-semibold'
                    : 'border-transparent text-[#6B5142] dark:text-[#C5AE96] font-medium'
                }`}
              >
                <Icon className="w-4 h-4 mb-0.5 shrink-0" />
                <span className="truncate max-w-full">{sec.shortLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className={`flex-1 min-w-0 flex flex-col items-center justify-center py-2 px-1 min-h-[52px] text-[11px] transition-colors cursor-pointer border-t-2 ${
              !isRouteInMobilePinned
                ? 'border-[#3E2723] dark:border-[#D6A437] text-[#3E2723] dark:text-[#FFF8E7] font-semibold'
                : 'border-transparent text-[#6B5142] dark:text-[#C5AE96] font-medium'
            }`}
          >
            <MoreHorizontal className="w-4 h-4 mb-0.5 shrink-0" />
            <span className="truncate max-w-full">More</span>
          </button>
        </div>
      </nav>

      <CommandPaletteModal
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        modules={paletteItems}
        activeModuleId={`${route.section}:${route.subTab}`}
        onSelectModule={handleLegacyOrPaletteNavigate}
      />

      {workspace && role === 'owner' && (
        <OwnerDashboardChatWidget
          restaurantId={workspace.restaurant.id}
          restaurantName={workspace.restaurant.name}
          userRole={role}
        />
      )}
    </div>
  );
}
