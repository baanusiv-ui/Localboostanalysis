import { useCallback, useEffect, useRef, useState } from 'react';
import { onIdTokenChanged, signOut, type User } from 'firebase/auth';
import {
  auth,
  clearGoogleBusinessAccessToken,
  clearLegacyGoogleOAuthClientCache,
  consumeGoogleBusinessRedirectCallback,
  DEFAULT_GMB_ACCOUNT_EMAIL,
  parseGoogleOAuthCallbackFromUrl,
} from './lib/firebase';

clearLegacyGoogleOAuthClientCache();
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
import { CommandPaletteModal } from './components/CommandPaletteModal';
import {
  ConnectionsHubView,
  OverviewDashboardView,
  RestaurantProfileView,
} from './components/modules/DashboardAndProfile';
import {
  CompetitorWatchView,
  GoogleBusinessView,
  LocalSeoKeywordsView,
} from './components/modules/VisibilityAndReputation';
import { ReviewsIntelligenceView } from './components/modules/ReviewsIntelligenceModule';
import { PublicQrPortalView, RestaurantCrmView } from './components/modules/CrmModule';
import { ContentStudioView } from './components/modules/ContentStudioModule';
import {
  ApprovalsAndPublishingView,
  GovernanceAndAuditView,
} from './components/modules/CampaignsAndGovernance';
import { LaunchPlannerView } from './components/modules/LaunchPlannerModule';
import { GrowthGoalsView } from './components/modules/GrowthGoalsModule';
import { GrowthIntelligenceNativeView } from './components/modules/GrowthIntelligenceModule';
import { DataIntelligenceView } from './components/modules/DataIntelligenceModule';
import { GrowthConsultantView } from './components/modules/GrowthConsultantModule';
import { PosIntegrationView } from './components/modules/PosIntegrationModule';
import { WhatsAppInboxView } from './components/modules/WhatsAppInboxModule';
import { SocialIntelligenceView } from './components/modules/SocialIntelligenceModule';
import { MetaConnectionsView } from './components/modules/MetaConnectionsModule';
import {
  BotMessageSquare,
  BrainCircuit,
  Building2,
  CheckSquare,
  Compass,
  Globe,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  MessageSquare,
  MessageSquareQuote,
  PenTool,
  Rocket,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Target,
  Terminal,
  Users,
  X,
} from 'lucide-react';

interface MeResponse {
  user: { uid: string; email: string; name: string; role: 'owner' | 'manager' | 'operator' };
  organisation: { id: number; name: string; plan: string };
  restaurants: Restaurant[];
  members: OrgMember[];
}

type ModuleId =
  | 'overview'
  | 'profile'
  | 'connections'
  | 'meta_connections'
  | 'google'
  | 'seo'
  | 'reviews'
  | 'social_intelligence'
  | 'crm'
  | 'whatsapp'
  | 'competitors'
  | 'studio'
  | 'approvals'
  | 'governance'
  | 'launch'
  | 'goals'
  | 'intelligence'
  | 'data_intelligence'
  | 'consultant'
  | 'pos';

interface NavModuleItem {
  id: ModuleId;
  label: string;
  subtitle: string;
  section: string;
  keywords: string[];
  icon: typeof Rocket;
}

const ALL_MODULES: NavModuleItem[] = [
  // Workspace & Foundation
  {
    id: 'overview',
    label: 'Overview Dashboard',
    subtitle: 'KPIs, Scores & Alerts',
    section: 'Workspace & Profile',
    keywords: ['home', 'summary', 'health', 'kpis', 'metrics', 'alerts'],
    icon: LayoutDashboard,
  },
  {
    id: 'profile',
    label: 'Restaurant Profile',
    subtitle: 'Brand, Locations & Menu',
    section: 'Workspace & Profile',
    keywords: ['brand', 'menu', 'dishes', 'branches', 'address', 'paanagam'],
    icon: Building2,
  },
  {
    id: 'connections',
    label: 'Channel Connections',
    subtitle: 'Social, GMB & POS Links',
    section: 'Workspace & Profile',
    keywords: ['instagram', 'facebook', 'whatsapp', 'oauth', 'meta', 'integrations'],
    icon: Link2,
  },
  {
    id: 'meta_connections',
    label: 'Meta Accounts',
    subtitle: 'Facebook & Instagram OAuth',
    section: 'Workspace & Profile',
    keywords: ['meta', 'facebook', 'instagram', 'oauth', 'pages', 're-authenticate', 're-link', 'tokens'],
    icon: Share2,
  },
  // Visibility & Reputation
  {
    id: 'google',
    label: 'Google Business',
    subtitle: '15m Poll, Trends & CSV',
    section: 'Visibility & Reputation',
    keywords: ['gbp', 'gmb', 'maps', 'csv', 'profile', 'google'],
    icon: Globe,
  },
  {
    id: 'seo',
    label: 'Local SEO Keywords',
    subtitle: 'Tamil & English Search',
    section: 'Visibility & Reputation',
    keywords: ['search', 'ranking', 'tamil', 'keywords', 'local'],
    icon: Search,
  },
  {
    id: 'reviews',
    label: 'Reviews',
    subtitle: 'Inbox, AI Analysis & Replies',
    section: 'Visibility & Reputation',
    keywords: ['feedback', 'sentiment', 'ratings', 'complaints', 'replies', 'reviews'],
    icon: MessageSquareQuote,
  },
  {
    id: 'social_intelligence',
    label: 'Social Intelligence',
    subtitle: 'Posts, Sentiment & AI Replies',
    section: 'Visibility & Reputation',
    keywords: ['social', 'posts', 'facebook', 'instagram', 'reels', 'sentiment', 'tamil', 'tanglish', 'replies', 'engagement', 'reach'],
    icon: Share2,
  },
  {
    id: 'crm',
    label: 'CRM',
    subtitle: 'Customers, Loyalty & Retention',
    section: 'Visibility & Reputation',
    keywords: ['customers', 'crm', 'loyalty', 'qr', 'referrals', 'segments', 'consent', 'feedback'],
    icon: Users,
  },
  {
    id: 'whatsapp',
    label: 'WhatsApp Inbox',
    subtitle: 'Two-Way Chat, AI & CRM',
    section: 'Visibility & Reputation',
    keywords: ['whatsapp', 'inbox', 'chat', 'messages', 'tamil', 'webhook', 'leads', 'two-way'],
    icon: MessageSquare,
  },
  {
    id: 'competitors',
    label: 'Competitor Watch',
    subtitle: 'Local Benchmarks',
    section: 'Visibility & Reputation',
    keywords: ['rivals', 'market', 'benchmark', 'positioning'],
    icon: Compass,
  },
  // Content, Campaigns & Governance
  {
    id: 'studio',
    label: 'Content Studio',
    subtitle: 'Pomelli DNA, Copy & Media',
    section: 'Content & Governance',
    keywords: ['pomelli', 'brand dna', 'photoshoot', 'create', 'posts', 'captions', 'media', 'creative', 'campaigns', 'marketing', 'offers', 'schedule', 'promotions'],
    icon: PenTool,
  },
  {
    id: 'approvals',
    label: 'Approvals & Publishing',
    subtitle: 'Versioned Release Gate',
    section: 'Content & Governance',
    keywords: ['owner approval', 'publish', 'signoff', 'review queue'],
    icon: CheckSquare,
  },
  {
    id: 'governance',
    label: 'Governance & Audit',
    subtitle: 'RBAC, AI Runs & Logs',
    section: 'Content & Governance',
    keywords: ['audit', 'security', 'rbac', 'logs', 'roles'],
    icon: ShieldCheck,
  },
  // Growth & Operations Suite
  {
    id: 'launch',
    label: 'Launch Planner',
    subtitle: 'Checklist, Calendar & Budget',
    section: 'Growth & POS Operations',
    keywords: ['opening', 'tasks', 'checklist', 'budget', '27.12.26'],
    icon: Rocket,
  },
  {
    id: 'goals',
    label: 'Growth Goals',
    subtitle: 'Monthly & Quarterly KPIs',
    section: 'Growth & POS Operations',
    keywords: ['targets', 'milestones', 'okrs', 'retention', 'revenue'],
    icon: Target,
  },
  {
    id: 'intelligence',
    label: 'Growth Intelligence',
    subtitle: 'Sales, Peak Hours & Insights',
    section: 'Growth & POS Operations',
    keywords: ['fifo', 'food cost', 'menu matrix', 'pnl', 'profit', 'expenses', 'ai report', 'inventory', 'wastage'],
    icon: Sparkles,
  },
  {
    id: 'data_intelligence',
    label: 'Data Intelligence',
    subtitle: 'Gemini Cross-Channel Analyst',
    section: 'Growth & POS Operations',
    keywords: ['gemini', 'ga4', 'analytics', 'analyst', 'forecast', 'seo', 'meta', 'gbp', 'reports'],
    icon: BrainCircuit,
  },
  {
    id: 'consultant',
    label: 'Growth Consultant',
    subtitle: 'Tamil & English Advisor',
    section: 'Growth & POS Operations',
    keywords: ['chat', 'advisor', 'tamil', 'recommendations', 'consultant'],
    icon: BotMessageSquare,
  },
  {
    id: 'pos',
    label: 'POS Integrations',
    subtitle: 'Read-Only API & Reports',
    section: 'Growth & POS Operations',
    keywords: ['paanagam', 'bom', 'purchase lots', 'contracts', 'closing', 'sync', 'cash', 'upi'],
    icon: Terminal,
  },
];

const VALID_MODULE_IDS = new Set<string>(ALL_MODULES.map((m) => m.id));

export default function App() {
  const qrParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  if (qrParams?.get('qr') === '1' && qrParams.get('restaurantId') && qrParams.get('formId')) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-8">
        <PublicQrPortalView
          restaurantId={Number(qrParams.get('restaurantId'))}
          formId={Number(qrParams.get('formId'))}
          sig={String(qrParams.get('sig') || '')}
        />
      </div>
    );
  }
  return <AuthenticatedApp />;
}

function AuthenticatedApp() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [me, setMe] = useState<MeResponse | null>(null);
  const [activeRestaurantId, setActiveRestaurantId] = useState<number | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeModule, setActiveModule] = useState<ModuleId>('overview');
  const [studioSubTab, setStudioSubTab] = useState<'studio' | 'campaigns'>('studio');
  const [studioDraftCampaignId, setStudioDraftCampaignId] = useState<number | null>(null);
  const [gmbConnectionStatus, setGmbConnectionStatus] =
    useState<GmbConnectionStatusResponse | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const activeRestaurantIdRef = useRef<number | null>(null);
  activeRestaurantIdRef.current = activeRestaurantId;
  const loadedUidRef = useRef<string | null>(null);

  const isMacPlatform =
    typeof navigator !== 'undefined' &&
    /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent || '');

  const handleNavigate = useCallback((nextId: string) => {
    if (nextId === 'campaigns') {
      setActiveModule('studio');
      setStudioSubTab('campaigns');
      setMobileMenuOpen(false);
      return;
    }
    if (nextId === 'studio') {
      setActiveModule('studio');
      setStudioSubTab('studio');
      setMobileMenuOpen(false);
      return;
    }
    if (VALID_MODULE_IDS.has(nextId)) {
      setActiveModule(nextId as ModuleId);
      setMobileMenuOpen(false);
    }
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
        const ws = await apiRequest<WorkspaceData>(
          `/api/v1/restaurants/${targetId}/workspace`
        );
        setWorkspace(ws);
        // Automatic startup Google Business Profile connection verification via backend
        apiRequest<GmbConnectionStatusResponse>(
          `/api/v1/restaurants/${targetId}/google/connection-status`
        )
          .then((status) => setGmbConnectionStatus(status))
          .catch(() => {});
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Unable to load LocalBoost workspace.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    parseGoogleOAuthCallbackFromUrl();
    consumeGoogleBusinessRedirectCallback().catch(() => {});

    let settled = false;
    const readyTimer = window.setTimeout(() => {
      if (!settled) {
        setAuthReady(true);
      }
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
    if (gmbStatus) {
      setGmbConnectionStatus(gmbStatus);
    }
  }, [activeRestaurantId, firebaseUser]);

  // Global silent background GMB token keep-alive (keeps access token proactively refreshed before expiry
  // across all tabs and pages without requiring the user to manually refresh or reconnect).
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
        // Silent background keep-alive: ignore transient network blips
      }
    };

    const intervalId = window.setInterval(() => {
      void runSilentKeepAlive();
    }, 20 * 60 * 1000); // Every 20 minutes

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
    await signOut(auth);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Initializing LocalBoost...
      </div>
    );
  }

  if (!firebaseUser) {
    return <AuthGate errorMessage={authError} />;
  }

  const posConnected = workspace?.integrations?.some(
    (i) => i.provider === 'pos' && i.status === 'connected'
  );
  const gmbConnected = gmbConnectionStatus?.state === 'CONNECTED';
  const gmbSyncFailed = workspace?.gbpSyncState?.sync_status === 'failed';
  const waConnected = workspace?.integrations?.some(
    (i) => i.provider === 'whatsapp' && i.status === 'connected'
  );
  const pendingContentApprovals =
    workspace?.contentItems?.filter(
      (c) => c.approvalStatus === 'pending_approval' || c.approvalStatus === 'ready_for_review'
    ).length || 0;
  const pendingExternalCount =
    workspace?.externalActionApprovals?.filter(
      (a) => a.status === 'pending_owner_approval'
    ).length || 0;
  const unrepliedReviewsCount =
    workspace?.reviews?.filter((r) => r.replyStatus === 'none' || r.replyStatus === 'draft')
      .length || 0;
  const openTasksCount =
    workspace?.launchTasks?.filter((t) => t.status !== 'completed').length || 0;

  const currentNav = ALL_MODULES.find((m) => m.id === activeModule) || ALL_MODULES[0];
  const sections = Array.from(new Set(ALL_MODULES.map((m) => m.section)));

  const getMetricBadge = (id: ModuleId): string | null => {
    if (id === 'google') return gmbConnected ? (gmbSyncFailed ? 'ERR' : '💚') : null;
    if (id === 'whatsapp') return waConnected ? 'LIVE' : null;
    if (id === 'reviews' && unrepliedReviewsCount > 0) return `${unrepliedReviewsCount}`;
    if (id === 'approvals' && pendingContentApprovals > 0) return `${pendingContentApprovals}`;
    if (id === 'launch' && openTasksCount > 0) return `${openTasksCount}`;
    if (id === 'consultant' && pendingExternalCount > 0) return `${pendingExternalCount}`;
    if (id === 'pos') return posConnected ? 'ON' : 'OFF';
    return null;
  };

  const SidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      <div className="h-14 px-5 border-b border-slate-200 flex items-center justify-between">
        <div>
          <span className="font-display text-base font-bold tracking-tight text-slate-900">
            LocalBoost
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 border-b border-slate-100">
        <label className="block text-[11px] font-medium text-slate-400 px-2 mb-1">
          {me?.organisation?.name || 'Restaurant Workspace'}
        </label>
        <select
          value={activeRestaurantId || ''}
          onChange={(e) => handleSelectRestaurant(Number(e.target.value))}
          className="w-full px-2.5 py-1.5 text-xs font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-md"
        >
          {(me?.restaurants || []).filter(Boolean).map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
        {sections.map((sectionName) => (
          <div key={sectionName} className="space-y-0.5">
            <p className="px-2.5 text-[11px] font-medium text-slate-400 mb-1">
              {sectionName}
            </p>
            {ALL_MODULES.filter((m) => m.section === sectionName).map((item) => {
              const Icon = item.icon;
              const isActive = activeModule === item.id;
              const metricBadge = getMetricBadge(item.id);

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveModule(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="text-left truncate">
                      <span className="block truncate">{item.label}</span>
                      <span
                        className={`block text-[10px] font-normal truncate ${
                          isActive ? 'text-slate-300' : 'text-slate-400'
                        }`}
                      >
                        {item.subtitle}
                      </span>
                    </span>
                  </span>
                  {metricBadge !== null && (
                    <span
                      className={`font-mono tabular-nums text-[11px] ml-2 ${
                        isActive
                          ? 'text-slate-200'
                          : item.id === 'pos'
                            ? posConnected
                              ? 'text-emerald-700 font-semibold'
                              : 'text-red-600 font-semibold'
                            : 'text-slate-500'
                      }`}
                    >
                      {metricBadge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="p-4 border-t border-slate-200 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-900 truncate">
            {me?.user?.name || firebaseUser.email}
          </p>
          <p className="text-[11px] text-slate-500 capitalize">
            Role: {me?.user?.role || 'owner'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleSignOut}
          title="Sign Out"
          className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer shrink-0"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  const role = me?.user?.role || 'owner';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 h-full shadow-xl">{SidebarContent}</div>
          <div
            className="flex-1 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 bg-white border-b border-slate-200 px-3 sm:px-8 flex items-center justify-between gap-2 sm:gap-6 sticky top-0 z-30">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 cursor-pointer shrink-0"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 truncate">
              <span className="font-medium text-slate-900 truncate">
                {workspace?.restaurant?.name || 'Workspace'}
              </span>
              <span aria-hidden="true">/</span>
              <span className="truncate">{currentNav.section}</span>
              <span aria-hidden="true">/</span>
              <span className="truncate text-slate-900 font-medium">{currentNav.label}</span>
            </div>
            <span className="sm:hidden text-xs font-semibold text-slate-900 truncate">
              {currentNav.label}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              title="Quick jump between modules (Cmd+K / Ctrl+K)"
              className="inline-flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-50 hover:bg-slate-100 hover:text-slate-900 border border-slate-200 rounded-md cursor-pointer whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5 text-slate-400" />
              <span className="hidden md:inline">Jump to...</span>
              <kbd className="hidden sm:inline px-1.5 py-0.5 text-[10px] font-mono text-slate-500 bg-white border border-slate-200 rounded">
                {isMacPlatform ? '⌘K' : 'Ctrl+K'}
              </kbd>
            </button>
            <button
              type="button"
              onClick={() => setActiveModule('studio')}
              className="hidden sm:inline-flex px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap"
            >
              Content Studio
            </button>
            <button
              type="button"
              onClick={() => setActiveModule('consultant')}
              className="px-2.5 sm:px-3.5 py-1.5 text-xs font-medium bg-blue-700 hover:bg-blue-800 text-white rounded-md cursor-pointer whitespace-nowrap"
            >
              <span className="sm:hidden">AI Consultant</span>
              <span className="hidden sm:inline">Ask Growth Consultant</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
          {loading && !workspace ? (
            <div className="space-y-4">
              <div className="h-36 bg-white border border-slate-200 rounded-lg animate-pulse" />
              <div className="h-64 bg-white border border-slate-200 rounded-lg animate-pulse" />
            </div>
          ) : loadError ? (
            <div className="bg-white border border-red-200 rounded-lg p-6 space-y-3">
              <p className="text-sm font-medium text-red-800">{loadError}</p>
              <button
                type="button"
                onClick={() => fetchSessionAndWorkspace()}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md cursor-pointer"
              >
                Retry Connection
              </button>
            </div>
          ) : workspace ? (
            <>
              {activeModule === 'overview' && (
                <OverviewDashboardView
                  workspace={workspace}
                  userRole={role}
                  onRefresh={refreshWorkspace}
                  onNavigate={handleNavigate}
                  onSelectRestaurant={handleSelectRestaurant}
                />
              )}
              {activeModule === 'profile' && (
                <RestaurantProfileView
                  workspace={workspace}
                  userRole={role}
                  onRefresh={refreshWorkspace}
                />
              )}
              {activeModule === 'connections' && (
                <ConnectionsHubView
                  workspace={workspace}
                  userRole={role}
                  onRefresh={refreshWorkspace}
                  onNavigate={handleNavigate}
                  gmbConnectionStatus={gmbConnectionStatus}
                  onGmbConnectionStatusChange={setGmbConnectionStatus}
                />
              )}
              {activeModule === 'meta_connections' && (
                <MetaConnectionsView
                  workspace={workspace}
                  userRole={role}
                  onRefresh={refreshWorkspace}
                  onNavigate={handleNavigate}
                />
              )}
              {activeModule === 'google' && (
                <GoogleBusinessView
                  workspace={workspace}
                  userRole={role}
                  onRefresh={refreshWorkspace}
                  onNavigate={handleNavigate}
                  gmbConnectionStatus={gmbConnectionStatus}
                  onGmbConnectionStatusChange={setGmbConnectionStatus}
                />
              )}
              {activeModule === 'seo' && (
                <LocalSeoKeywordsView
                  workspace={workspace}
                  onRefresh={refreshWorkspace}
                />
              )}
              {activeModule === 'reviews' && (
                <ReviewsIntelligenceView
                  workspace={workspace}
                  userRole={role}
                  onRefresh={refreshWorkspace}
                  onNavigate={handleNavigate}
                />
              )}
              {activeModule === 'social_intelligence' && (
                <SocialIntelligenceView
                  workspace={workspace}
                  userRole={role}
                  onRefresh={refreshWorkspace}
                  onNavigate={handleNavigate}
                />
              )}
              {activeModule === 'crm' && (
                <RestaurantCrmView
                  workspace={workspace}
                  userRole={role}
                  onRefresh={refreshWorkspace}
                  onNavigate={handleNavigate}
                />
              )}
              {activeModule === 'whatsapp' && (
                <WhatsAppInboxView
                  workspace={workspace}
                  userRole={role}
                  onNavigate={handleNavigate}
                />
              )}
              {activeModule === 'competitors' && (
                <CompetitorWatchView
                  workspace={workspace}
                  userRole={role}
                  onRefresh={refreshWorkspace}
                  onNavigate={handleNavigate}
                />
              )}
              {activeModule === 'studio' && (
                <ContentStudioView
                  workspace={workspace}
                  userRole={role}
                  activeTab={studioSubTab}
                  onTabChange={setStudioSubTab}
                  onRefresh={refreshWorkspace}
                  onNavigate={handleNavigate}
                  initialCampaignId={studioDraftCampaignId}
                  onClearInitialCampaign={() => setStudioDraftCampaignId(null)}
                  onDraftForCampaign={(campaignId) => {
                    setStudioDraftCampaignId(campaignId);
                    setStudioSubTab('studio');
                  }}
                />
              )}
              {activeModule === 'approvals' && (
                <ApprovalsAndPublishingView
                  workspace={workspace}
                  userRole={role}
                  onRefresh={refreshWorkspace}
                  onNavigate={handleNavigate}
                />
              )}
              {activeModule === 'governance' && (
                <GovernanceAndAuditView
                  workspace={workspace}
                  members={me?.members || []}
                  userRole={role}
                  onRefresh={refreshWorkspace}
                />
              )}
              {activeModule === 'launch' && (
                <LaunchPlannerView
                  workspace={workspace}
                  userRole={role}
                  onRefresh={refreshWorkspace}
                />
              )}
              {activeModule === 'goals' && (
                <GrowthGoalsView
                  workspace={workspace}
                  onRefresh={refreshWorkspace}
                  onNavigate={handleNavigate}
                />
              )}
              {activeModule === 'intelligence' && (
                <GrowthIntelligenceNativeView
                  workspace={workspace}
                  onRefresh={refreshWorkspace}
                  onNavigate={handleNavigate}
                />
              )}
              {activeModule === 'data_intelligence' && (
                <DataIntelligenceView
                  workspace={workspace}
                  userRole={role}
                  onRefresh={refreshWorkspace}
                  onNavigate={handleNavigate}
                />
              )}
              {activeModule === 'consultant' && (
                <GrowthConsultantView
                  workspace={workspace}
                  userRole={role}
                  onRefresh={refreshWorkspace}
                  onNavigate={handleNavigate}
                />
              )}
              {activeModule === 'pos' && (
                <PosIntegrationView workspace={workspace} onRefresh={refreshWorkspace} />
              )}
            </>
          ) : null}
        </main>
      </div>

      <CommandPaletteModal
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        modules={ALL_MODULES.map((m) => ({
          ...m,
          badge: getMetricBadge(m.id),
        }))}
        activeModuleId={activeModule}
        onSelectModule={handleNavigate}
      />
    </div>
  );
}
