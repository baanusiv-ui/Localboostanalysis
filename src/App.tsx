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
} from './lib/firebase';
import {
  apiRequest,
  setAuthToken,
  setTokenRefresher,
  type GmbConnectionStatusResponse,
  type OrgMember,
  type Restaurant,
  type WorkspaceData,
} from './lib/api';
import { AuthGate } from './components/AuthGate';
import { CommandPaletteModal, type CommandPaletteModuleItem } from './components/CommandPaletteModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls';
import { OwnerDashboardChatWidget } from './components/OwnerDashboardChatWidget';
import { useTheme } from './hooks/useTheme';
import {
  ArrowLeft,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Compass,
  FileBarChart2,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  MoreHorizontal,
  Search,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';

clearLegacyGoogleOAuthClientCache();

// Lazy-loaded Paanagam Intelligence & preserved legacy modules for fast initial load
const MasterDashboardModule = lazy(() =>
  import('./components/modules/MasterDashboardModule').then((m) => ({
    default: m.MasterDashboardModule,
  }))
);
const MasterConnectedServicesModule = lazy(() =>
  import('./components/modules/MasterConnectedServicesModule').then((m) => ({
    default: m.MasterConnectedServicesModule,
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
const MasterFirebaseConfigModule = lazy(() =>
  import('./components/modules/MasterFirebaseConfigModule').then((m) => ({
    default: m.MasterFirebaseConfigModule,
  }))
);
const MasterProjectConnectionsModule = lazy(() =>
  import('./components/modules/MasterProjectConnectionsModule').then((m) => ({
    default: m.MasterProjectConnectionsModule,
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
const GrowthIntelligenceNativeView = lazy(() =>
  import('./components/modules/GrowthIntelligenceModule').then((m) => ({
    default: m.GrowthIntelligenceNativeView,
  }))
);
const GrowthConsultantView = lazy(() =>
  import('./components/modules/GrowthConsultantModule').then((m) => ({
    default: m.GrowthConsultantView,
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
const MetaGmbGrowthSuiteView = lazy(() =>
  import('./components/modules/MetaGmbGrowthSuiteModule').then((m) => ({
    default: m.MetaGmbGrowthSuiteView,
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

interface MeResponse {
  user: { uid: string; email: string; name: string; role: 'owner' | 'manager' | 'operator' };
  organisation: { id: number; name: string; plan: string };
  restaurants: Restaurant[];
  members: OrgMember[];
}

type MainSectionId =
  | 'dashboard'
  | 'analytics'
  | 'marketing'
  | 'customers'
  | 'local_growth'
  | 'search_ai_visibility'
  | 'reports'
  | 'settings';

interface SubTabDef {
  id: string;
  label: string;
  keywords: string[];
}

interface MainSectionDef {
  id: MainSectionId;
  label: string;
  subtitle: string;
  icon: typeof LayoutDashboard;
  subTabs: SubTabDef[];
}

const NAV_SECTIONS: MainSectionDef[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    subtitle: 'Overview, Briefing & Alerts',
    icon: LayoutDashboard,
    subTabs: [
      { id: 'overview', label: 'Business Overview', keywords: ['home', 'kpi', 'place card', 'charts'] },
      { id: 'daily_briefing', label: 'AI Daily Briefing', keywords: ['gemini', 'tamil', 'summary', 'briefing'] },
      { id: 'action_centre', label: 'Action Centre', keywords: ['tasks', 'approvals', 'next steps'] },
      { id: 'alerts', label: 'Important Alerts', keywords: ['warnings', 'notifications', 'issues'] },
    ],
  },
  {
    id: 'analytics',
    label: 'Analytics',
    subtitle: 'Unified & Channel Telemetry',
    icon: BarChart3,
    subTabs: [
      { id: 'unified', label: 'Unified Analytics', keywords: ['overview', 'ga4', 'metrics', 'growth'] },
      { id: 'facebook', label: 'Facebook', keywords: ['meta', 'page', 'reach'] },
      { id: 'instagram', label: 'Instagram', keywords: ['ig', 'reels', 'engagement'] },
      { id: 'gbp', label: 'Google Business Profile', keywords: ['gmb', 'maps', 'calls', 'directions'] },
      { id: 'whatsapp', label: 'WhatsApp', keywords: ['messages', 'replies', 'chat'] },
      { id: 'competitors', label: 'Competitor Performance', keywords: ['benchmark', 'rivals'] },
    ],
  },
  {
    id: 'marketing',
    label: 'Marketing',
    subtitle: 'Content Studio & Publishing',
    icon: Megaphone,
    subTabs: [
      { id: 'studio', label: 'AI Content Studio', keywords: ['gemini', 'captions', 'images', 'create'] },
      { id: 'campaigns', label: 'Campaign Manager', keywords: ['offers', 'promotions', 'launch'] },
      { id: 'calendar', label: 'Content Calendar', keywords: ['schedule', 'plan', 'dates'] },
      { id: 'scheduled', label: 'Scheduled Posts', keywords: ['queue', 'ist', 'asia/kolkata', 'auto'] },
      { id: 'published', label: 'Published Posts', keywords: ['live', 'history', 'approvals'] },
      { id: 'media', label: 'Media Library', keywords: ['photos', 'assets', 'brand'] },
    ],
  },
  {
    id: 'customers',
    label: 'Customers',
    subtitle: 'Inbox, Reviews & CRM',
    icon: Users,
    subTabs: [
      { id: 'inbox', label: 'Unified Inbox', keywords: ['messages', 'guest', 'support'] },
      { id: 'whatsapp', label: 'WhatsApp Conversations', keywords: ['chat', 'templates', 'auto-reply'] },
      { id: 'leads', label: 'Customer Leads', keywords: ['crm', 'loyalty', 'qr'] },
      { id: 'reviews', label: 'Reviews', keywords: ['responder', 'google', 'meta', 'drafts', 'approve'] },
      { id: 'sentiment', label: 'Sentiment Analysis', keywords: ['positive', 'negative', 'feedback'] },
      { id: 'followups', label: 'Customer Follow-ups', keywords: ['retention', 'winback', 'crm'] },
    ],
  },
  {
    id: 'local_growth',
    label: 'Local Growth',
    subtitle: 'Maps, SEO & Competitors',
    icon: Compass,
    subTabs: [
      { id: 'place_cards', label: 'Business Place Cards', keywords: ['profile', 'google maps', 'rating'] },
      { id: 'maps', label: 'Google Maps Performance', keywords: ['gmb', 'gbp', 'directions', 'calls'] },
      { id: 'seo', label: 'Local SEO', keywords: ['keywords', 'rankings', 'search'] },
      { id: 'competitors', label: 'Competitor Intelligence', keywords: ['benchmark', 'compare'] },
      { id: 'recommendations', label: 'Growth Recommendations', keywords: ['consultant', 'ai', 'strategy', 'tamil'] },
    ],
  },
  {
    id: 'search_ai_visibility',
    label: 'Search & AI Visibility',
    subtitle: 'GEO, AEO & Local SEO Automation',
    icon: Search,
    subTabs: [
      { id: 'overview', label: 'Overview', keywords: ['geo', 'seo', 'overview', 'score'] },
      { id: 'geo_analysis', label: 'GEO Analysis', keywords: ['generative', 'ai', 'overview'] },
      { id: 'local_seo', label: 'Local SEO', keywords: ['nap', 'maps', 'address'] },
      { id: 'ai_monitoring', label: 'AI Search Monitoring', keywords: ['gemini', 'chatgpt', 'perplexity', 'monitoring'] },
      { id: 'gbp', label: 'Google Business Profile', keywords: ['gmb', 'gbp', 'reviews', 'hours'] },
      { id: 'search_console', label: 'Search Console', keywords: ['impressions', 'clicks', 'ctr'] },
      { id: 'keywords', label: 'Keywords', keywords: ['rankings', 'intent', 'tamil'] },
      { id: 'audit', label: 'Website Audit', keywords: ['schema', 'sitemap', 'robots', 'mobile'] },
      { id: 'faq', label: 'FAQ & Content', keywords: ['faq', 'answers', 'generator'] },
      { id: 'competitors', label: 'Competitor Analysis', keywords: ['namakkal', 'rivals', 'visibility'] },
      { id: 'automation', label: 'Automation', keywords: ['schedule', 'daily', 'weekly'] },
      { id: 'settings', label: 'Settings', keywords: ['crawlers', 'policy', 'config'] },
    ],
  },
  {
    id: 'reports',
    label: 'Reports',
    subtitle: 'Daily, Weekly, Monthly & Export',
    icon: FileBarChart2,
    subTabs: [
      { id: 'daily', label: 'Daily Report', keywords: ['today', 'summary'] },
      { id: 'weekly', label: 'Weekly Report', keywords: ['7d', 'week'] },
      { id: 'monthly', label: 'Monthly Report', keywords: ['30d', 'month'] },
      { id: 'custom', label: 'Custom Reports', keywords: ['date range', 'filter'] },
      { id: 'export', label: 'Export', keywords: ['csv', 'json', 'download'] },
    ],
  },
  {
    id: 'settings',
    label: 'Settings',
    subtitle: 'Connections, Backups & Health',
    icon: Settings,
    subTabs: [
      { id: 'profile', label: 'Business Profile', keywords: ['restaurant', 'address', 'hours', 'menu'] },
      { id: 'connections', label: 'Connected Services', keywords: ['oauth', 'meta', 'google', 'whatsapp', 'drive'] },
      { id: 'firebase_config', label: 'Firebase Configuration', keywords: ['firebase', 'firestore', 'backend', 'independent', 'json'] },
      { id: 'project_connections', label: 'Project Connections', keywords: ['integration centre', 'pos', 'sop', 'website', 'campaign', 'handshake', 'sync'] },
      { id: 'ai_preferences', label: 'AI Preferences', keywords: ['gemini', 'theme', 'language', 'opening day'] },
      { id: 'backups', label: 'Backup and Restore', keywords: ['aes', 'encrypted', 'drive', 'restore', 'cleanup'] },
      { id: 'health', label: 'System Health', keywords: ['diagnostics', 'self-healing', 'repair', 'circuit'] },
      { id: 'security', label: 'Security', keywords: ['owner', 'auth', 'provider', 'tokens'] },
      { id: 'audit', label: 'Audit Logs', keywords: ['governance', 'history', 'compliance'] },
    ],
  },
];

interface NavRouteState {
  section: MainSectionId;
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

  const [route, setRoute] = useState<NavRouteState>({ section: 'analytics', subTab: 'unified' });
  const [historyStack, setHistoryStack] = useState<NavRouteState[]>([]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  const [studioSubTab, setStudioSubTab] = useState<'studio' | 'campaigns'>('studio');
  const [studioDraftCampaignId, setStudioDraftCampaignId] = useState<number | null>(null);
  const [gmbConnectionStatus, setGmbConnectionStatus] =
    useState<GmbConnectionStatusResponse | null>(null);

  const activeRestaurantIdRef = useRef<number | null>(null);
  activeRestaurantIdRef.current = activeRestaurantId;
  const loadedUidRef = useRef<string | null>(null);

  const isMacPlatform =
    typeof navigator !== 'undefined' &&
    /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent || '');

  const navigateTo = useCallback((section: MainSectionId, subTab?: string) => {
    const def = NAV_SECTIONS.find((s) => s.id === section) || NAV_SECTIONS[0];
    const resolvedSub =
      subTab && def.subTabs.some((t) => t.id === subTab) ? subTab : def.subTabs[0].id;

    setRoute((prev) => {
      if (prev.section === section && prev.subTab === resolvedSub) return prev;
      setHistoryStack((h) => [...h.slice(-15), prev]);
      return { section, subTab: resolvedSub };
    });

    if (section === 'marketing') {
      setStudioSubTab(resolvedSub === 'campaigns' ? 'campaigns' : 'studio');
    }
    setMobileMenuOpen(false);
    setMoreSheetOpen(false);
  }, []);

  const handleGoBack = useCallback(() => {
    setHistoryStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRoute(last);
      return prev.slice(0, -1);
    });
  }, []);

  // Compatibility bridge for legacy module onNavigate(id) callbacks and Command Palette
  const handleLegacyOrPaletteNavigate = useCallback(
    (target: string) => {
      if (target.includes(':')) {
        const [sec, sub] = target.split(':');
        if (NAV_SECTIONS.some((s) => s.id === sec)) {
          navigateTo(sec as MainSectionId, sub);
          return;
        }
      }
      switch (target) {
        case 'overview':
        case 'dashboard':
          navigateTo('dashboard', 'overview');
          return;
        case 'reviews':
        case 'review_responder':
          navigateTo('customers', 'reviews');
          return;
        case 'whatsapp':
        case 'customer_whatsapp':
          navigateTo('customers', 'whatsapp');
          return;
        case 'crm':
          navigateTo('customers', 'leads');
          return;
        case 'studio':
        case 'marketing_studio':
          navigateTo('marketing', 'studio');
          return;
        case 'campaigns':
          navigateTo('marketing', 'campaigns');
          return;
        case 'google':
        case 'local_visibility':
          navigateTo('local_growth', 'maps');
          return;
        case 'seo':
          navigateTo('local_growth', 'seo');
          return;
        case 'competitors':
          navigateTo('local_growth', 'competitors');
          return;
        case 'consultant':
        case 'ai_assistant':
          navigateTo('local_growth', 'recommendations');
          return;
        case 'business_intelligence':
        case 'intelligence':
        case 'data_intelligence':
        case 'goals':
        case 'pos':
          navigateTo('analytics', 'unified');
          return;
        case 'growth_suite':
          navigateTo('analytics', 'facebook');
          return;
        case 'settings':
          navigateTo('settings', 'connections');
          return;
        default:
          if (NAV_SECTIONS.some((s) => s.id === target)) {
            navigateTo(target as MainSectionId);
          }
      }
    },
    [navigateTo]
  );

  // Command palette items across all 7 clean sections (Falooda POS intentionally excluded / archived)
  const paletteItems = useMemo<CommandPaletteModuleItem[]>(() => {
    const items: CommandPaletteModuleItem[] = [];
    for (const sec of NAV_SECTIONS) {
      for (const sub of sec.subTabs) {
        items.push({
          id: `${sec.id}:${sub.id}`,
          label: sub.label,
          subtitle: sec.subtitle,
          section: sec.label,
          keywords: [sec.label.toLowerCase(), ...sub.keywords],
          icon: sec.icon,
        });
      }
    }
    return items;
  }, []);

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
      const targetId =
        preferredRestaurantId ||
        activeRestaurantIdRef.current ||
        meData.restaurants[0]?.id ||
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
          setAuthError(err?.message || 'Failed to verify session.');
        }
      } else {
        loadedUidRef.current = null;
        setAuthToken(null);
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
          alt="Paanagam Intelligence"
          className="w-12 h-12 rounded-xl object-cover border border-[#D6A437]/50"
        />
        <span>Initializing Paanagam Intelligence...</span>
      </div>
    );
  }

  if (!firebaseUser) {
    return <AuthGate errorMessage={authError} />;
  }

  const activeSectionDef =
    NAV_SECTIONS.find((s) => s.id === route.section) || NAV_SECTIONS[0];
  const activeSubTabDef =
    activeSectionDef.subTabs.find((t) => t.id === route.subTab) || activeSectionDef.subTabs[0];
  const role = me?.user?.role || 'owner';

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#3B261C] text-[#FFF8E7] border-r border-[#4F3528]">
      <div className="h-14 px-4 border-b border-[#4F3528] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/src/assets/images/restaurant_brand_mark_1794876830447.jpg"
            alt="Paanagam Café"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-lg object-cover border border-[#D6A437]/60 shrink-0"
          />
          {!sidebarCollapsed && (
            <div className="min-w-0">
              <span className="font-display text-sm font-bold tracking-tight block truncate">
                Paanagam Intelligence
              </span>
              <span className="text-[10px] text-[#D6A437] block truncate">
                Paanagam Café OS
              </span>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 text-[#FFF8E7]/80 hover:text-white cursor-pointer"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setSidebarCollapsed((c) => !c)}
          className="hidden lg:inline-flex p-1.5 text-[#D4C2AD] hover:text-[#FFF8E7] cursor-pointer"
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      {!sidebarCollapsed && (
        <div className="p-3 border-b border-[#4F3528]">
          <label className="block text-[10px] uppercase tracking-wider text-[#D4C2AD] px-1 mb-1">
            {me?.organisation?.name || 'Workspace'}
          </label>
          <select
            value={activeRestaurantId || ''}
            onChange={(e) => handleSelectRestaurant(Number(e.target.value))}
            className="w-full px-2.5 py-2 text-xs font-medium text-[#FFF8E7] bg-[#2C1C14] border border-[#5B3D2E] rounded-lg"
          >
            {(me?.restaurants || []).filter(Boolean).map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
        {NAV_SECTIONS.map((sec) => {
          const Icon = sec.icon;
          const isActive = route.section === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => navigateTo(sec.id)}
              title={sidebarCollapsed ? sec.label : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 min-h-[42px] rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#D6A437] text-[#17100C]'
                  : 'text-[#F3E6D3] hover:bg-[#4F3528]/80'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {!sidebarCollapsed && (
                <span className="text-left min-w-0 truncate">
                  <span className="block truncate font-semibold">{sec.label}</span>
                  <span
                    className={`block text-[10px] truncate ${
                      isActive ? 'text-[#2B1B12]' : 'text-[#D4C2AD]'
                    }`}
                  >
                    {sec.subtitle}
                  </span>
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-[#4F3528] flex items-center justify-between gap-2">
        {!sidebarCollapsed && (
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#FFF8E7] truncate">
              {me?.user?.name || firebaseUser.email}
            </p>
            <p className="text-[11px] text-[#D4C2AD] capitalize">Owner Workspace</p>
          </div>
        )}
        <button
          type="button"
          onClick={handleSignOut}
          title="Sign Out"
          className="p-2 min-h-[38px] min-w-[38px] inline-flex items-center justify-center text-[#D4C2AD] hover:text-[#FFF8E7] hover:bg-[#4F3528] rounded-lg cursor-pointer shrink-0"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FFFBF2] dark:bg-[#17100C] text-[#3B261C] dark:text-[#FFF8E7] flex flex-col">
      <OfflineIndicator />

      <div className="flex flex-1 min-h-0">
        {/* Desktop Collapsible Sidebar */}
        <aside
          className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-all duration-200 ${
            sidebarCollapsed ? 'w-16' : 'w-64'
          }`}
        >
          {SidebarContent}
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="w-72 h-full shadow-2xl">{SidebarContent}</div>
            <div className="flex-1 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
          </div>
        )}

        {/* Main Column */}
        <div className="flex-1 min-w-0 flex flex-col pb-20 lg:pb-0">
          {/* Top Header with Breadcrumb, Back Button, Search, Theme Toggle & PWA Install */}
          <header className="h-14 bg-white/95 dark:bg-[#221712]/95 backdrop-blur-sm border-b border-[#E8DEC8] dark:border-[#3E2B21] px-3 sm:px-6 flex items-center justify-between gap-2 sticky top-0 z-30">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-[#3B261C] dark:text-[#FFF8E7] cursor-pointer shrink-0"
                aria-label="Open navigation"
              >
                <Menu className="w-5 h-5" />
              </button>

              {historyStack.length > 0 && (
                <button
                  type="button"
                  onClick={handleGoBack}
                  title="Go Back"
                  className="p-2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-[#6B5142] dark:text-[#D4C2AD] hover:text-[#3B261C] dark:hover:text-[#FFF8E7] cursor-pointer shrink-0"
                  aria-label="Go back"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              )}

              <div className="flex items-center gap-1.5 text-xs text-[#6B5142] dark:text-[#D4C2AD] truncate">
                <span className="hidden sm:inline font-semibold text-[#3B261C] dark:text-[#FFF8E7] truncate">
                  {activeSectionDef.label}
                </span>
                <span className="hidden sm:inline" aria-hidden="true">/</span>
                <span className="font-semibold sm:font-medium text-[#3B261C] dark:text-[#FFF8E7] truncate">
                  {activeSubTabDef.label}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <PWAInstallButton compact />

              <button
                type="button"
                onClick={() => setCommandPaletteOpen(true)}
                title="Quick jump (Cmd+K / Ctrl+K)"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] text-xs font-medium text-[#6B5142] dark:text-[#D4C2AD] bg-[#FFF8E7] dark:bg-[#2C1E17] border border-[#E8DEC8] dark:border-[#3E2B21] rounded-lg cursor-pointer"
              >
                <Search className="w-3.5 h-3.5 text-[#C66A32] dark:text-[#D6A437]" />
                <span className="hidden md:inline">Jump...</span>
                <kbd className="hidden sm:inline text-[10px] font-mono opacity-80">
                  {isMacPlatform ? '⌘K' : 'Ctrl+K'}
                </kbd>
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                title={theme === 'dark' ? 'Switch to Light Warm Ivory' : 'Switch to Dark Walnut'}
                className="p-2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#2C1E17] text-[#3B261C] dark:text-[#D6A437] cursor-pointer"
                aria-label="Toggle theme"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </header>

          {/* Horizontal Sub-Tab Bar */}
          <div className="bg-white dark:bg-[#1E140F] border-b border-[#E8DEC8] dark:border-[#3E2B21] px-3 sm:px-6 overflow-x-auto">
            <div className="flex items-center gap-1 py-2 min-w-max">
              {activeSectionDef.subTabs.map((tab) => {
                const active = route.subTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => navigateTo(activeSectionDef.id, tab.id)}
                    className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[#3B261C] text-[#FFF8E7] dark:bg-[#D6A437] dark:text-[#17100C]'
                        : 'text-[#6B5142] dark:text-[#D4C2AD] hover:bg-[#FFF8E7] dark:hover:bg-[#2C1E17]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Workspace Content */}
          <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
            {loading && !workspace ? (
              <ModuleSkeleton />
            ) : loadError ? (
              <div className="rounded-xl border border-red-300 dark:border-red-900 bg-white dark:bg-[#221712] p-6 space-y-3">
                <p className="text-sm font-medium text-red-800 dark:text-red-200">{loadError}</p>
                <button
                  type="button"
                  onClick={() => fetchSessionAndWorkspace()}
                  className="px-4 py-2 text-xs font-medium bg-[#3B261C] text-[#FFF8E7] rounded-lg cursor-pointer"
                >
                  Retry Connection
                </button>
              </div>
            ) : workspace ? (
              <Suspense fallback={<ModuleSkeleton />}>
                {/* 1. DASHBOARD */}
                {route.section === 'dashboard' && (
                  <MasterDashboardModule
                    restaurantId={workspace.restaurant.id}
                    subTab={route.subTab as any}
                    onNavigateTarget={(sec, sub) =>
                      navigateTo(sec as MainSectionId, sub)
                    }
                  />
                )}

                {/* 2. ANALYTICS */}
                {route.section === 'analytics' && route.subTab === 'unified' && (
                  <div className="space-y-6">
                    <DataIntelligenceView
                      workspace={workspace}
                      userRole={role}
                      onRefresh={refreshWorkspace}
                    />
                    <GrowthIntelligenceNativeView
                      workspace={workspace}
                      userRole={role}
                      onRefresh={refreshWorkspace}
                      onNavigate={handleLegacyOrPaletteNavigate}
                    />
                  </div>
                )}
                {route.section === 'analytics' &&
                  (route.subTab === 'facebook' || route.subTab === 'instagram') && (
                    <div className="space-y-6">
                      <SocialIntelligenceView
                        workspace={workspace}
                        userRole={role}
                        onRefresh={refreshWorkspace}
                        onNavigate={handleLegacyOrPaletteNavigate}
                      />
                      <MetaGmbGrowthSuiteView workspace={workspace} />
                    </div>
                  )}
                {route.section === 'analytics' && route.subTab === 'gbp' && (
                  <GoogleBusinessView
                    workspace={workspace}
                    userRole={role}
                    onRefresh={refreshWorkspace}
                    onNavigate={handleLegacyOrPaletteNavigate}
                    gmbConnectionStatus={gmbConnectionStatus}
                    onGmbConnectionStatusChange={setGmbConnectionStatus}
                  />
                )}
                {route.section === 'analytics' && route.subTab === 'whatsapp' && (
                  <WhatsAppInboxView
                    workspace={workspace}
                    userRole={role}
                    onNavigate={handleLegacyOrPaletteNavigate}
                  />
                )}
                {route.section === 'analytics' && route.subTab === 'competitors' && (
                  <CompetitorWatchView
                    workspace={workspace}
                    userRole={role}
                    onRefresh={refreshWorkspace}
                    onNavigate={handleLegacyOrPaletteNavigate}
                  />
                )}

                {/* 3. MARKETING */}
                {route.section === 'marketing' &&
                  (route.subTab === 'studio' ||
                    route.subTab === 'campaigns' ||
                    route.subTab === 'calendar' ||
                    route.subTab === 'media') && (
                    <ContentStudioView
                      workspace={workspace}
                      userRole={role}
                      activeTab={route.subTab === 'campaigns' ? 'campaigns' : studioSubTab}
                      onTabChange={setStudioSubTab}
                      onRefresh={refreshWorkspace}
                      onNavigate={handleLegacyOrPaletteNavigate}
                      initialCampaignId={studioDraftCampaignId}
                      onClearInitialCampaign={() => setStudioDraftCampaignId(null)}
                      onDraftForCampaign={(campaignId) => {
                        setStudioDraftCampaignId(campaignId);
                        setStudioSubTab('studio');
                        navigateTo('marketing', 'studio');
                      }}
                    />
                  )}
                {route.section === 'marketing' && route.subTab === 'scheduled' && (
                  <MasterScheduledPostsView restaurantId={workspace.restaurant.id} />
                )}
                {route.section === 'marketing' && route.subTab === 'published' && (
                  <ApprovalsAndPublishingView
                    workspace={workspace}
                    userRole={role}
                    onRefresh={refreshWorkspace}
                    onNavigate={handleLegacyOrPaletteNavigate}
                  />
                )}

                {/* 4. CUSTOMERS */}
                {route.section === 'customers' &&
                  (route.subTab === 'inbox' || route.subTab === 'whatsapp') && (
                    <WhatsAppInboxView
                      workspace={workspace}
                      userRole={role}
                      onNavigate={handleLegacyOrPaletteNavigate}
                    />
                  )}
                {route.section === 'customers' &&
                  (route.subTab === 'leads' || route.subTab === 'followups') && (
                    <RestaurantCrmView
                      workspace={workspace}
                      userRole={role}
                      onRefresh={refreshWorkspace}
                      onNavigate={handleLegacyOrPaletteNavigate}
                    />
                  )}
                {route.section === 'customers' && route.subTab === 'reviews' && (
                  <ReviewResponderView workspace={workspace} userRole={role} />
                )}
                {route.section === 'customers' && route.subTab === 'sentiment' && (
                  <ReviewsIntelligenceView
                    workspace={workspace}
                    userRole={role}
                    onRefresh={refreshWorkspace}
                    onNavigate={handleLegacyOrPaletteNavigate}
                  />
                )}

                {/* 5. LOCAL GROWTH */}
                {route.section === 'local_growth' && route.subTab === 'place_cards' && (
                  <MasterDashboardModule
                    restaurantId={workspace.restaurant.id}
                    subTab="overview"
                    onNavigateTarget={(sec, sub) =>
                      navigateTo(sec as MainSectionId, sub)
                    }
                  />
                )}
                {route.section === 'local_growth' && route.subTab === 'maps' && (
                  <GoogleBusinessView
                    workspace={workspace}
                    userRole={role}
                    onRefresh={refreshWorkspace}
                    onNavigate={handleLegacyOrPaletteNavigate}
                    gmbConnectionStatus={gmbConnectionStatus}
                    onGmbConnectionStatusChange={setGmbConnectionStatus}
                  />
                )}
                {route.section === 'local_growth' && route.subTab === 'seo' && (
                  <LocalSeoKeywordsView workspace={workspace} onRefresh={refreshWorkspace} />
                )}
                {route.section === 'local_growth' && route.subTab === 'competitors' && (
                  <CompetitorWatchView
                    workspace={workspace}
                    userRole={role}
                    onRefresh={refreshWorkspace}
                    onNavigate={handleLegacyOrPaletteNavigate}
                  />
                )}
                {route.section === 'local_growth' && route.subTab === 'recommendations' && (
                  <GrowthConsultantView
                    workspace={workspace}
                    userRole={role}
                    onRefresh={refreshWorkspace}
                    onNavigate={handleLegacyOrPaletteNavigate}
                  />
                )}

                {/* SEARCH & AI VISIBILITY (GEO, AEO, Local SEO) */}
                {route.section === 'search_ai_visibility' && (
                  <SearchAndAiVisibilityView
                    restaurantId={workspace.restaurant.id}
                    subTab={route.subTab}
                  />
                )}

                {/* 6. REPORTS */}
                {route.section === 'reports' && (
                  <MasterReportsModule
                    restaurantId={workspace.restaurant.id}
                    periodTab={route.subTab as any}
                  />
                )}

                {/* 7. SETTINGS */}
                {route.section === 'settings' && route.subTab === 'profile' && (
                  <RestaurantProfileView
                    workspace={workspace}
                    userRole={role}
                    onRefresh={refreshWorkspace}
                  />
                )}
                {route.section === 'settings' && route.subTab === 'connections' && (
                  <MasterConnectedServicesModule
                    restaurantId={workspace.restaurant.id}
                    onOpenLegacyProviderSetup={() => navigateTo('settings', 'security')}
                  />
                )}
                {route.section === 'settings' && route.subTab === 'firebase_config' && (
                  <MasterFirebaseConfigModule restaurantId={workspace.restaurant.id} />
                )}
                {route.section === 'settings' && route.subTab === 'project_connections' && (
                  <MasterProjectConnectionsModule restaurantId={workspace.restaurant.id} />
                )}
                {route.section === 'settings' && route.subTab === 'ai_preferences' && (
                  <MasterAiPreferencesView
                    restaurantId={workspace.restaurant.id}
                    theme={theme}
                    onChangeTheme={setTheme}
                  />
                )}
                {route.section === 'settings' && route.subTab === 'backups' && (
                  <MasterBackupRestoreModule restaurantId={workspace.restaurant.id} />
                )}
                {route.section === 'settings' && route.subTab === 'health' && (
                  <MasterSystemHealthModule restaurantId={workspace.restaurant.id} />
                )}
                {route.section === 'settings' && route.subTab === 'security' && (
                  <div className="space-y-6">
                    <ConnectionsHubView
                      workspace={workspace}
                      userRole={role}
                      onRefresh={refreshWorkspace}
                      onNavigate={handleLegacyOrPaletteNavigate}
                      gmbConnectionStatus={gmbConnectionStatus}
                      onGmbConnectionStatusChange={setGmbConnectionStatus}
                    />
                    <MetaConnectionsView
                      workspace={workspace}
                      userRole={role}
                      onRefresh={refreshWorkspace}
                      onNavigate={handleLegacyOrPaletteNavigate}
                    />
                  </div>
                )}
                {route.section === 'settings' && route.subTab === 'audit' && (
                  <GovernanceAndAuditView
                    workspace={workspace}
                    members={me?.members || []}
                    userRole={role}
                    onRefresh={refreshWorkspace}
                  />
                )}
              </Suspense>
            ) : null}

            <footer className="mt-10 pt-5 pb-6 border-t border-[#E8DEC8] dark:border-[#3E2B21] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#6B5142] dark:text-[#D4C2AD]">
              <p>© 2026 Paanagam (பானகம்) · Paanagam-Intelligence-Hub</p>
              <div className="flex flex-wrap items-center gap-5">
                <a
                  href="/valayapatty-cafe"
                  className="hover:text-[#3B261C] dark:hover:text-[#FFF8E7] underline decoration-[#D4A017] underline-offset-4"
                >
                  Valayapatty Café
                </a>
                <a
                  href="/privacy-policy"
                  className="hover:text-[#3B261C] dark:hover:text-[#FFF8E7] underline decoration-[#D4A017] underline-offset-4"
                >
                  Privacy Policy
                </a>
                <a
                  href="/data-deletion"
                  className="hover:text-[#3B261C] dark:hover:text-[#FFF8E7] underline decoration-[#D4A017] underline-offset-4"
                >
                  Data Deletion
                </a>
              </div>
            </footer>
          </main>
        </div>
      </div>

      {/* Compact Mobile Bottom Navigation Bar (5 destinations, 44px+ touch targets) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-[#221712]/95 backdrop-blur-sm border-t border-[#E8DEC8] dark:border-[#3E2B21] pb-safe"
      >
        <div className="grid grid-cols-5">
          {[
            { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
            { id: 'analytics', label: 'Analytics', icon: BarChart3 },
            { id: 'marketing', label: 'Marketing', icon: Megaphone },
            { id: 'customers', label: 'Customers', icon: Users },
          ].map((item) => {
            const Icon = item.icon;
            const active = route.section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id as MainSectionId)}
                className={`flex flex-col items-center justify-center py-2 min-h-[52px] text-[10px] font-medium cursor-pointer ${
                  active
                    ? 'text-[#C66A32] dark:text-[#D6A437]'
                    : 'text-[#6B5142] dark:text-[#D4C2AD]'
                }`}
              >
                <Icon className="w-5 h-5 mb-0.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreSheetOpen(true)}
            className={`flex flex-col items-center justify-center py-2 min-h-[52px] text-[10px] font-medium cursor-pointer ${
              ['local_growth', 'reports', 'settings'].includes(route.section)
                ? 'text-[#C66A32] dark:text-[#D6A437]'
                : 'text-[#6B5142] dark:text-[#D4C2AD]'
            }`}
          >
            <MoreHorizontal className="w-5 h-5 mb-0.5" />
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" Bottom Sheet for Local Growth, Reports, Settings */}
      {moreSheetOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/50 flex items-end"
          onClick={() => setMoreSheetOpen(false)}
        >
          <div
            className="w-full rounded-t-2xl bg-white dark:bg-[#221712] border-t border-[#E8DEC8] dark:border-[#3E2B21] p-5 pb-safe space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                More Sections
              </span>
              <button
                type="button"
                onClick={() => setMoreSheetOpen(false)}
                className="p-2 text-[#6B5142] dark:text-[#D4C2AD]"
                aria-label="Close menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2">
              {NAV_SECTIONS.filter((s) =>
                ['local_growth', 'reports', 'settings'].includes(s.id)
              ).map((sec) => {
                const Icon = sec.icon;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => navigateTo(sec.id)}
                    className="flex items-center gap-3 p-3 min-h-[48px] rounded-xl bg-[#FFF8E7] dark:bg-[#2C1E17] text-left cursor-pointer"
                  >
                    <Icon className="w-5 h-5 text-[#C66A32] dark:text-[#D6A437] shrink-0" />
                    <div>
                      <p className="text-xs font-semibold text-[#3B261C] dark:text-[#FFF8E7]">
                        {sec.label}
                      </p>
                      <p className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                        {sec.subtitle}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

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
