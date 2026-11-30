import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Bot,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  ExternalLink,
  FileCode2,
  Globe,
  Info,
  Instagram,
  LineChart as LineChartIcon,
  MapPin,
  MessageSquareHeart,
  Mic,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Users,
  Wrench,
  XCircle,
} from 'lucide-react';
import {
  apiRequest,
  type GmbConnectionStatusResponse,
  type WorkspaceData,
} from '../../lib/api';
import { auth } from '../../lib/firebase';
import { ResponsiveTableContainer } from '../ResponsiveTableContainer';
import { SmartGmbConnectionPanel } from '../SmartGmbConnectionPanel';
import { MasterConnectedServicesModule } from '../modules/MasterConnectedServicesModule';
import { CompetitorWatchView, GoogleBusinessView } from '../modules/VisibilityAndReputation';
import { ReviewsIntelligenceView } from '../modules/ReviewsIntelligenceModule';
import { SocialIntelligenceView } from '../modules/SocialIntelligenceModule';
import { MakeAutomationModule } from '../modules/MakeAutomationModule';

export type GrowthStatusState =
  | 'healthy'
  | 'warning'
  | 'critical'
  | 'disconnected'
  | 'insufficient_data';

export type GrowthDateRangePreset = 'daily' | 'weekly' | 'monthly' | 'custom';

export type GrowthSubTabId =
  | 'growth_overview'
  | 'search_intelligence'
  | 'ai_visibility'
  | 'local_intelligence'
  | 'voice_search'
  | 'competitor_intelligence'
  | 'social_content'
  | 'conversion_intelligence'
  | 'reputation_sentiment'
  | 'customer_retention'
  | 'technical_audit'
  | 'recommendations'
  | 'reports_alerts'
  | 'settings_connections';

interface GrowthDisciplineSummary {
  code: string;
  name: string;
  shortLabel: string;
  category: string;
  status: GrowthStatusState;
  dataSourceKind: 'observed' | 'estimated_readiness' | 'disconnected' | 'insufficient_data';
  observedMetricLabel: string;
  estimatedReadinessPct: number | null;
  summary: string;
  primaryAction: string;
  targetSubTab: GrowthSubTabId;
}

interface GrowthRecommendationRecord {
  id: string;
  outletId: string;
  discipline: string;
  priority: 'P1' | 'P2' | 'P3';
  title: string;
  evidence: string;
  expectedBenefit: string;
  dataBasis: 'observed' | 'technical_audit' | 'estimated_readiness';
  status: 'open' | 'in_progress' | 'applied' | 'dismissed';
  patchSnippet?: string | null;
  aiStudioPrompt?: string | null;
  targetSubTab: GrowthSubTabId;
  createdAt: string;
  updatedAt: string;
}

interface GrowthTechnicalAuditReport {
  auditId: string;
  outletId: string;
  targetUrl: string;
  httpStatus: number | null;
  latencyMs: number | null;
  reachable: boolean;
  errorMessage: string | null;
  auditedAt: string;
  overallStatus: GrowthStatusState;
  estimatedTechnicalReadinessPct: number;
  summary: {
    passedCount: number;
    warningCount: number;
    failedCount: number;
    title: string | null;
    metaDescription: string | null;
    canonicalUrl: string | null;
    htmlLang: string | null;
    hreflangCount: number;
    h1Count: number;
    tamilCharactersDetected: number;
    englishWordsDetected: number;
    jsonLdBlocksCount: number;
    jsonLdTypes: string[];
    totalImages: number;
    imagesMissingAlt: number;
    imagesMissingDimensions: number;
    videoElementsCount: number;
    robotsTxtPresent: boolean | null;
    sitemapXmlPresent: boolean | null;
    sitemapUrlCount: number | null;
    checkedLinksCount: number;
    brokenLinks: Array<{ url: string; status: number | null; reason: string }>;
    securityHeadersPresent: string[];
    securityHeadersMissing: string[];
  };
  checks: Array<{
    id: string;
    group: string;
    label: string;
    status: 'pass' | 'warn' | 'fail' | 'info';
    observedValue: string;
    recommendation: string;
  }>;
  websitePatchSuggestions: Array<{
    id: string;
    title: string;
    severity: 'P1' | 'P2' | 'P3';
    fileHint: string;
    patchCode: string;
  }>;
  aiStudioPrompts: Array<{
    id: string;
    title: string;
    targetArea: string;
    promptText: string;
  }>;
}

interface GrowthContentQueueItem {
  id: string;
  outletId: string;
  kind:
    | 'social_post'
    | 'voice_qa'
    | 'geo_faq'
    | 'reply_draft'
    | 'make_scheduled_post'
    | 'retention_offer_draft';
  channel: 'instagram' | 'facebook' | 'google_business' | 'whatsapp' | 'website_faq' | 'make_router';
  language: 'ta' | 'en' | 'tanglish' | 'bilingual';
  title: string;
  hook?: string | null;
  alternativeHooks?: string[];
  captionOrBody: string;
  cta?: string | null;
  hashtags: string[];
  imagePrompt?: string | null;
  videoScript?: string | null;
  analyticsAppliedSummary?: string | null;
  scheduledForIst?: string | null;
  makeJobId?: string | null;
  lastDryRunJobId?: string | null;
  publishedPostIds?: Partial<Record<'facebook' | 'instagram' | 'google_business', string>> | null;
  approvalStatus: 'pending_human_approval' | 'approved_ready' | 'rejected' | 'published';
  requiresHumanApproval: true;
  approvedByUid: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  generatedByModel: string;
  createdAt: string;
  updatedAt: string;
}

interface GrowthConfigRecord {
  id: string;
  outletId: string;
  publicWebsiteUrl: string;
  searchConsoleSiteUrl: string;
  bingSiteUrl: string;
  bingWebmasterConnected: boolean;
  googleSearchConsoleConnected: boolean;
  autoAuditFrequency: 'manual' | 'daily' | 'weekly';
  alertThresholds: {
    minRatingThreshold: number;
    pendingPaymentWarnPct: number;
    inactivityWinBackDays: number;
  };
}

interface DigitalGrowthWorkspaceResponse {
  ok: boolean;
  outletId: string;
  businessIdentity: {
    name: string;
    tagline: string;
    address: string;
    tamilAddress: string;
    corridor: string;
    phone: string;
    openingDate: string;
    openingHours: string;
    canonicalUrl: string;
    configuredAuditUrl: string;
    geoCoordinatesVerified: boolean;
  };
  dateFilter: {
    range: GrowthDateRangePreset;
    startIso: string;
    endIso: string;
    prevStartIso: string;
    prevEndIso: string;
    days: number;
  };
  overview: {
    disciplinesCount: number;
    healthyCount: number;
    warningCount: number;
    criticalCount: number;
    disconnectedCount: number;
    insufficientDataCount: number;
    estimatedOverallReadinessPct: number;
    periodComparison: {
      confirmedOrdersCurrent: number;
      confirmedOrdersPrevious: number;
      confirmedRevenueInrCurrent: number;
      confirmedRevenueInrPrevious: number;
      webAndWhatsappRequestsCurrent: number;
      webAndWhatsappRequestsPrevious: number;
    };
    timeSeries: Array<{
      date: string;
      confirmedOrders: number;
      websiteRequests: number;
      whatsappRequests: number;
      confirmedRevenueInr: number;
      reviewsCount: number;
    }>;
    disciplines: GrowthDisciplineSummary[];
    deferredModules: Array<{
      code: string;
      name: string;
      status: string;
      reason: string;
    }>;
  };
  searchIntelligence: {
    googleSearchConsole: {
      connected: boolean;
      siteUrl: string;
      status: GrowthStatusState;
      impressions: number | null;
      clicks: number | null;
      ctrPct: number | null;
      avgPosition: number | null;
      note: string;
    };
    bingWebmaster: {
      connected: boolean;
      siteUrl: string;
      status: GrowthStatusState;
      impressions: number | null;
      clicks: number | null;
    };
    keywords: Array<{
      term: string;
      tamilTerm: string;
      language: 'en' | 'ta' | 'tanglish';
      branded: boolean;
      intent: string;
      priority: 'P1' | 'P2';
      targetPage: string;
    }>;
    keywordSummary: {
      total: number;
      tamilCount: number;
      englishCount: number;
      tanglishCount: number;
      brandedCount: number;
      nonBrandedCount: number;
    };
    indexingAndTechnical: {
      sitemapPresent: boolean | null;
      sitemapUrlCount: number | null;
      robotsPresent: boolean | null;
      canonicalUrl: string | null;
      brokenLinksCount: number;
      cwvNote: string;
      latencyMs: number | null;
    } | null;
  };
  aiVisibility: {
    dataIntegrityBanner: string;
    estimatedReadinessPct: number;
    engines: Array<{
      engine: string;
      observedMentionStatus: string;
      estimatedReadinessPct: number;
      keySignals: string[];
    }>;
    faqs: Array<{ id: string; questionEn: string; answerEn: string; questionTa: string; answerTa: string }>;
    structuredDataCompleteness: {
      schemaTypesPublished: string[];
      geoCoordinatesPublished: boolean;
      aggregateRatingOmittedReason: string;
      menuItemsSyncedCount: number;
    };
    contentGaps: string[];
  };
  localIntelligence: {
    gbpStatus: GrowthStatusState;
    placeName: string;
    lastGbpSyncAt: string | null;
    metrics: {
      searchViews: number | null;
      mapsViews: number | null;
      directionRequests: number | null;
      websiteClicks: number | null;
      callClicks: number | null;
    };
    napChecklist: Array<{ field: string; expected: string; verified: boolean }>;
    seasonalEvents: Array<{
      id: string;
      seasonEn: string;
      seasonTa: string;
      windowLabel: string;
      campaignAngleEn: string;
      campaignAngleTa: string;
    }>;
    guardrailNote: string;
  };
  voiceSearch: {
    queries: Array<{
      id: string;
      language: 'en' | 'ta' | 'tanglish';
      intent: string;
      spokenQuery: string;
      conciseVoiceAnswer: string;
      wordCount: number;
      isSpeakableConcise: boolean;
      faqSchemaCovered: boolean;
      recommendedAction: string;
    }>;
    stats: {
      totalQueries: number;
      tamilCount: number;
      englishCount: number;
      tanglishCount: number;
      speakableReadyCount: number;
    };
  };
  socialContentIntelligence: {
    accounts: Array<{ id: string; platform: string; account_name: string; status: string }>;
    makeAutomation: {
      webhookConfigured: boolean;
      scenarioStatus: string;
      scenarioName: string;
      autoDaily6AmIstEnabled: boolean;
      creditsUsedThisMonth: number;
      monthlyCreditsLimit: number;
      activeScenariosCount: number;
      maxActiveScenarios: number;
      lastSuccessfulExecutionAt: string | null;
      status: GrowthStatusState;
    };
    analyticsFeedback?: {
      hasObservedData: boolean;
      totalPostsAnalyzed: number;
      topLanguage: string;
      promptGuidanceSummary: string;
    };
    metrics: {
      totalPostsSynced: number;
      postsInSelectedRange: number;
      reelsAndVideosCount: number;
      totalReach: number | null;
      totalEngagement: number | null;
    };
    socialSearchKeywords: string[];
    recommendedPostingWindowsIst: Array<{ window: string; audience: string }>;
    contentQueue: GrowthContentQueueItem[];
  };
  conversionIntelligence: {
    strictSeparationNote: string;
    enquiriesAndRequests: {
      websiteOrderRequests: number;
      whatsappOrderRequests: number;
      pendingPaymentBills: number;
      cancelledOrders: number;
      clickTelemetryStatus: string;
    };
    confirmedConversions: {
      confirmedBillsCount: number;
      confirmedRevenueInr: number;
      confirmedGstInr: number;
      byChannel: Array<{ channel: string; bills: number; revenueInr: number }>;
    };
  };
  reputationSentiment: {
    totalReviews: number;
    averageRating: number | null;
    categoryCounts: Record<string, number>;
    categoryChartData: Array<{ category: string; count: number }>;
    reviews: Array<{
      id: string;
      authorName: string;
      rating: number;
      comment: string;
      detectedLanguage: string;
      categories: string[];
      isUrgent: boolean;
      classifiedSentiment: string;
      analyzedAt: string;
    }>;
    approvalPolicy: string;
  };
  customerRetention: {
    status: GrowthStatusState;
    hasSufficientRfmData: boolean;
    minimumRfmThreshold: number;
    totalTrackedCustomers: number;
    repeatCustomersCount: number;
    repeatRatePct: number | null;
    vipCount: number;
    inactiveWinBackCandidatesCount: number;
    consentedOptInCount: number;
    segmentCounts: Array<{ segment: string; count: number }>;
    customers: Array<{
      customerKey: string;
      customerName: string;
      phoneMasked: string;
      visits: number;
      totalSpentInr: number;
      pointsBalance: number;
      daysSinceLastVisit: number | null;
      isVip: boolean;
      isInactive: boolean;
      whatsappOptIn: boolean;
      birthdayOfferEligible: boolean;
      rfmScore: string;
      segment: string;
      estimated90dClvInr: number;
    }>;
    campaignEffectiveness: {
      trackedWinBackOffers: number;
      approvedWinBacks: number;
      consentGuardrail: string;
    };
  };
  technicalAudit: {
    configuredUrl: string;
    latestAudit: GrowthTechnicalAuditReport | null;
    auditHistoryCount: number;
  };
  recommendations: GrowthRecommendationRecord[];
  alerts: Array<{
    id: string;
    severity: 'warning' | 'critical' | 'info';
    discipline: string;
    title: string;
    detail: string;
    targetSubTab: GrowthSubTabId;
    createdAt: string;
  }>;
  config: GrowthConfigRecord;
}

export interface DigitalGrowthDashboardProps {
  restaurantId: number;
  workspace: WorkspaceData;
  userRole: 'owner' | 'manager' | 'operator';
  canManage: boolean;
  onRefresh: () => Promise<void> | void;
  onNavigate: (target: string, subTab?: string) => void;
  gmbConnectionStatus: GmbConnectionStatusResponse | null;
  onGmbConnectionStatusChange: (status: GmbConnectionStatusResponse) => void;
  initialSubTab?: GrowthSubTabId;
}

const GROWTH_SUBTABS: Array<{
  id: GrowthSubTabId;
  label: string;
  icon: typeof TrendingUp;
}> = [
  { id: 'growth_overview', label: 'Growth Overview', icon: TrendingUp },
  { id: 'search_intelligence', label: 'Search Intelligence', icon: Search },
  { id: 'ai_visibility', label: 'AI Visibility', icon: Bot },
  { id: 'local_intelligence', label: 'Local Intelligence', icon: MapPin },
  { id: 'voice_search', label: 'Voice Search', icon: Mic },
  { id: 'competitor_intelligence', label: 'Competitor Intelligence', icon: LineChartIcon },
  { id: 'social_content', label: 'Social & Content', icon: Instagram },
  { id: 'conversion_intelligence', label: 'Conversion Intelligence', icon: Sparkles },
  { id: 'reputation_sentiment', label: 'Reputation & Sentiment', icon: MessageSquareHeart },
  { id: 'customer_retention', label: 'Customer Retention', icon: Users },
  { id: 'technical_audit', label: 'Technical Audit', icon: Wrench },
  { id: 'recommendations', label: 'Recommendations', icon: CheckCircle2 },
  { id: 'reports_alerts', label: 'Reports & Alerts', icon: ShieldAlert },
  { id: 'settings_connections', label: 'Settings & Connections', icon: Settings },
];

const STATUS_DISPLAY: Record<
  GrowthStatusState,
  { label: string; dotClass: string; textClass: string; bgClass: string }
> = {
  healthy: {
    label: 'Healthy',
    dotClass: 'bg-emerald-500',
    textClass: 'text-emerald-800 dark:text-emerald-300',
    bgClass: 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800',
  },
  warning: {
    label: 'Warning',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-800 dark:text-amber-300',
    bgClass: 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800',
  },
  critical: {
    label: 'Critical',
    dotClass: 'bg-rose-600',
    textClass: 'text-rose-800 dark:text-rose-300',
    bgClass: 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800',
  },
  disconnected: {
    label: 'Disconnected',
    dotClass: 'bg-stone-400',
    textClass: 'text-stone-700 dark:text-stone-300',
    bgClass: 'bg-stone-100 dark:bg-stone-800/70 border-stone-300 dark:border-stone-700',
  },
  insufficient_data: {
    label: 'Insufficient Data',
    dotClass: 'bg-sky-500',
    textClass: 'text-sky-800 dark:text-sky-300',
    bgClass: 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800',
  },
};

function StatusMarker({ status }: { status: GrowthStatusState }) {
  const cfg = STATUS_DISPLAY[status] || STATUS_DISPLAY.insufficient_data;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-medium ${cfg.bgClass} ${cfg.textClass}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dotClass}`} />
      {cfg.label}
    </span>
  );
}

function formatInr(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return '—';
  return `₹${Number(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function DigitalGrowthDashboard({
  restaurantId,
  workspace,
  userRole,
  canManage,
  onRefresh,
  onNavigate,
  gmbConnectionStatus,
  onGmbConnectionStatusChange,
  initialSubTab = 'growth_overview',
}: DigitalGrowthDashboardProps) {
  const [activeSubTab, setActiveSubTab] = useState<GrowthSubTabId>(initialSubTab);
  const [dateRange, setDateRange] = useState<GrowthDateRangePreset>('weekly');
  const [customStart, setCustomStart] = useState<string>('');
  const [customEnd, setCustomEnd] = useState<string>('');

  const [growthData, setGrowthData] = useState<DigitalGrowthWorkspaceResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<{ kind: 'success' | 'info' | 'error'; text: string } | null>(null);

  // Live audit form
  const [auditUrlInput, setAuditUrlInput] = useState<string>('');
  const [auditRunning, setAuditRunning] = useState<boolean>(false);

  // AI content generator form
  const [aiKind, setAiKind] = useState<GrowthContentQueueItem['kind']>('social_post');
  const [aiChannel, setAiChannel] = useState<GrowthContentQueueItem['channel']>('instagram');
  const [aiLanguage, setAiLanguage] = useState<GrowthContentQueueItem['language']>('bilingual');
  const [aiTopic, setAiTopic] = useState<string>(
    'Early morning 5 AM Valayapatty Degree Filter Coffee & Karupatti Coffee on Trichy Road'
  );
  const [aiGenerating, setAiGenerating] = useState<boolean>(false);

  // Recommendation filter
  const [recDisciplineFilter, setRecDisciplineFilter] = useState<string>('ALL');

  // Settings form
  const [cfgPublicUrl, setCfgPublicUrl] = useState<string>('');
  const [cfgGscSiteUrl, setCfgGscSiteUrl] = useState<string>('');
  const [cfgBingUrl, setCfgBingUrl] = useState<string>('');
  const [cfgGscConnected, setCfgGscConnected] = useState<boolean>(false);
  const [cfgBingConnected, setCfgBingConnected] = useState<boolean>(false);
  const [cfgSaving, setCfgSaving] = useState<boolean>(false);
  const [dispatchingMakeId, setDispatchingMakeId] = useState<string | null>(null);

  // Copy feedback
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = new URLSearchParams({
        restaurantId: String(restaurantId),
        range: dateRange,
      });
      if (dateRange === 'custom' && customStart && customEnd) {
        qs.set('startDate', customStart);
        qs.set('endDate', customEnd);
      }
      const res = await apiRequest<DigitalGrowthWorkspaceResponse>(
        `/api/v1/pbos/growth/workspace?${qs.toString()}`
      );
      setGrowthData(res);
      setAuditUrlInput((prev) => prev || res.technicalAudit.configuredUrl || res.businessIdentity.canonicalUrl);
      setCfgPublicUrl(res.config.publicWebsiteUrl);
      setCfgGscSiteUrl(res.config.searchConsoleSiteUrl);
      setCfgBingUrl(res.config.bingSiteUrl);
      setCfgGscConnected(res.config.googleSearchConsoleConnected);
      setCfgBingConnected(res.config.bingWebmasterConnected);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load Digital Growth Intelligence workspace.');
    } finally {
      setLoading(false);
    }
  }, [restaurantId, dateRange, customStart, customEnd]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2200);
    } catch {
      setBannerMsg({ kind: 'error', text: 'Clipboard permission denied; copy manually from box.' });
    }
  };

  const handleRunLiveAudit = async () => {
    if (!canManage) return;
    setAuditRunning(true);
    setBannerMsg(null);
    try {
      const target = auditUrlInput.trim() || growthData?.technicalAudit.configuredUrl;
      await apiRequest('/api/v1/pbos/growth/audit', {
        method: 'POST',
        body: JSON.stringify({ targetUrl: target }),
      });
      setBannerMsg({ kind: 'success', text: `Live HTTP technical audit completed for ${target}.` });
      await loadWorkspace();
      setActiveSubTab('technical_audit');
    } catch (err: any) {
      setBannerMsg({ kind: 'error', text: err?.message || 'Live technical audit failed.' });
    } finally {
      setAuditRunning(false);
    }
  };

  const handleGenerateAiContent = async (
    overrideKind?: GrowthContentQueueItem['kind'],
    overrideChannel?: GrowthContentQueueItem['channel'],
    overrideLang?: GrowthContentQueueItem['language'],
    overrideTopic?: string
  ) => {
    if (!canManage) return;
    const topicVal = (overrideTopic ?? aiTopic).trim();
    if (!topicVal) {
      setBannerMsg({ kind: 'error', text: 'Enter a topic before generating content.' });
      return;
    }
    setAiGenerating(true);
    setBannerMsg(null);
    try {
      await apiRequest('/api/v1/pbos/growth/ai-content/generate', {
        method: 'POST',
        body: JSON.stringify({
          kind: overrideKind ?? aiKind,
          channel: overrideChannel ?? aiChannel,
          language: overrideLang ?? aiLanguage,
          topic: topicVal,
        }),
      });
      setBannerMsg({
        kind: 'success',
        text: 'Gemini draft created and placed in the Human Approval Queue. Nothing is auto-published.',
      });
      await loadWorkspace();
    } catch (err: any) {
      setBannerMsg({ kind: 'error', text: err?.message || 'AI content generation failed.' });
    } finally {
      setAiGenerating(false);
    }
  };

  const handleDecideQueueItem = async (itemId: string, decision: 'approve' | 'reject') => {
    if (!canManage) return;
    try {
      await apiRequest(`/api/v1/pbos/growth/ai-content/${encodeURIComponent(itemId)}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      setBannerMsg({
        kind: 'info',
        text: decision === 'approve' ? 'Draft marked Approved & Ready.' : 'Draft rejected.',
      });
      await loadWorkspace();
    } catch (err: any) {
      setBannerMsg({ kind: 'error', text: err?.message || 'Decision failed.' });
    }
  };

  const handleUpdateRecStatus = async (
    recId: string,
    status: GrowthRecommendationRecord['status']
  ) => {
    if (!canManage) return;
    try {
      await apiRequest(`/api/v1/pbos/growth/recommendations/${encodeURIComponent(recId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadWorkspace();
    } catch (err: any) {
      setBannerMsg({ kind: 'error', text: err?.message || 'Could not update recommendation.' });
    }
  };

  const handleDispatchToMake = async (itemId: string, dryRun: boolean) => {
    if (!canManage) return;
    setDispatchingMakeId(itemId);
    setBannerMsg(null);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>('/api/v1/pbos/make/dispatch', {
        method: 'POST',
        body: JSON.stringify({
          outletId: growthData?.outletId,
          itemId,
          dryRun,
        }),
      });
      setBannerMsg({ kind: res.ok ? 'success' : 'error', text: res.message });
      await loadWorkspace();
    } catch (err: any) {
      setBannerMsg({ kind: 'error', text: err?.message || 'Could not dispatch to Make.' });
    } finally {
      setDispatchingMakeId(null);
    }
  };

  const handleSaveConfig = async () => {
    if (!canManage) return;
    setCfgSaving(true);
    setBannerMsg(null);
    try {
      await apiRequest('/api/v1/pbos/growth/config', {
        method: 'PATCH',
        body: JSON.stringify({
          publicWebsiteUrl: cfgPublicUrl.trim(),
          searchConsoleSiteUrl: cfgGscSiteUrl.trim(),
          bingSiteUrl: cfgBingUrl.trim(),
          googleSearchConsoleConnected: cfgGscConnected,
          bingWebmasterConnected: cfgBingConnected,
        }),
      });
      setBannerMsg({ kind: 'success', text: 'Digital Growth settings saved securely.' });
      await loadWorkspace();
    } catch (err: any) {
      setBannerMsg({ kind: 'error', text: err?.message || 'Failed to save Digital Growth settings.' });
    } finally {
      setCfgSaving(false);
    }
  };

  const handleDownloadExport = async (format: 'csv' | 'json') => {
    try {
      const token = await auth.currentUser?.getIdToken().catch(() => null);
      const qs = new URLSearchParams({
        restaurantId: String(restaurantId),
        range: dateRange,
        format,
      });
      if (dateRange === 'custom' && customStart && customEnd) {
        qs.set('startDate', customStart);
        qs.set('endDate', customEnd);
      }
      const res = await fetch(`/api/v1/pbos/growth/export?${qs.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(`Export failed (HTTP ${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `paanagam-growth-report-${dateRange}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setBannerMsg({ kind: 'error', text: err?.message || 'Export download failed.' });
    }
  };

  const filteredRecommendations = useMemo(() => {
    const list = growthData?.recommendations || [];
    if (recDisciplineFilter === 'ALL') return list;
    return list.filter((r) => r.discipline === recDisciplineFilter);
  }, [growthData, recDisciplineFilter]);

  const cardClass =
    'rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] p-4 shadow-xs';

  return (
    <div className="space-y-5 text-[#3E2723] dark:text-[#FFF8E7]">
      {/* Header & Global Controls */}
      <div className={cardClass}>
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B5142] dark:text-[#D4C2AD]">
              <span className="font-semibold text-[#D97706]">Digital Growth Intelligence</span>
              <span>·</span>
              <span>19 Active Disciplines</span>
              <span>·</span>
              <span>ASO Deferred</span>
              <span>·</span>
              <span>{growthData?.businessIdentity.corridor || 'Valayapatty, Namakkal'}</span>
            </div>
            <h2 className="font-display text-xl font-bold tracking-tight">
              {growthData?.businessIdentity.name || 'Paanagam Café — Growth Command'}
            </h2>
            <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
              {growthData?.businessIdentity.address ||
                '3/15 Trichy Road, Valayapatty, Namakkal, Tamil Nadu 637020'}{' '}
              · Opening {growthData?.businessIdentity.openingDate || '27.12.2026'} · Hours{' '}
              {growthData?.businessIdentity.openingHours || '05:00 – 20:00'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D] p-0.5 text-xs">
              {(['daily', 'weekly', 'monthly', 'custom'] as GrowthDateRangePreset[]).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDateRange(preset)}
                  className={`px-2.5 py-1.5 rounded-md font-medium capitalize transition-colors ${
                    dateRange === preset
                      ? 'bg-[#D97706] text-white'
                      : 'text-[#6B5142] dark:text-[#D4C2AD] hover:bg-[#F3E9D2] dark:hover:bg-[#2C1E17]'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            {dateRange === 'custom' && (
              <div className="flex items-center gap-1.5 text-xs">
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="px-2 py-1.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D]"
                />
                <span>to</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="px-2 py-1.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D]"
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => void loadWorkspace()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D] text-xs font-medium hover:bg-[#F3E9D2] dark:hover:bg-[#2C1E17] disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadExport('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D] text-xs font-medium hover:bg-[#F3E9D2] dark:hover:bg-[#2C1E17]"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>

            {canManage && (
              <button
                type="button"
                onClick={() => void handleRunLiveAudit()}
                disabled={auditRunning}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#26966C] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-60"
              >
                <Globe className={`w-3.5 h-3.5 ${auditRunning ? 'animate-spin' : ''}`} />
                {auditRunning ? 'Auditing...' : 'Run Live Site Audit'}
              </button>
            )}
          </div>
        </div>

        {/* Subtab Bar — 14 Organized Digital Growth Subtabs */}
        <div className="mt-4 pt-3 border-t border-[#E8DEC8] dark:border-[#3E2B21] flex flex-wrap gap-1.5">
          {GROWTH_SUBTABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#3E2723] text-[#FFF8E7] dark:bg-[#D97706] dark:text-white'
                    : 'bg-[#FFF8E7] dark:bg-[#19110D] text-[#6B5142] dark:text-[#D4C2AD] border border-[#E8DEC8] dark:border-[#3E2B21] hover:bg-[#F3E9D2] dark:hover:bg-[#2C1E17]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Feedback Banner */}
      {bannerMsg && (
        <div
          className={`rounded-xl border p-3 text-xs flex items-center justify-between gap-2 ${
            bannerMsg.kind === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              : bannerMsg.kind === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
          }`}
        >
          <span>{bannerMsg.text}</span>
          <button
            type="button"
            onClick={() => setBannerMsg(null)}
            className="text-[11px] font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-4 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {loading && !growthData ? (
        <div className="space-y-4">
          <div className="h-28 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] animate-pulse" />
          <div className="h-64 rounded-xl bg-white dark:bg-[#221712] border border-[#E8DEC8] dark:border-[#3E2B21] animate-pulse" />
        </div>
      ) : growthData ? (
        <>
          {/* 1. GROWTH OVERVIEW */}
          {activeSubTab === 'growth_overview' && (
            <div className="space-y-5">
              {/* Top KPI Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
                <div className={cardClass}>
                  <div className="text-[11px] font-medium text-[#6B5142] dark:text-[#D4C2AD]">
                    19 Disciplines Health
                  </div>
                  <div className="mt-1 text-2xl font-bold tabular-nums">
                    {growthData.overview.healthyCount}
                    <span className="text-sm font-normal text-[#6B5142] dark:text-[#D4C2AD]">
                      {' '}
                      / {growthData.overview.disciplinesCount} Healthy
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
                    {growthData.overview.warningCount} Warn · {growthData.overview.criticalCount} Critical ·{' '}
                    {growthData.overview.disconnectedCount} Disconnected
                  </div>
                </div>

                <div className={cardClass}>
                  <div className="text-[11px] font-medium text-[#6B5142] dark:text-[#D4C2AD]">
                    Estimated GEO / AEO Readiness
                  </div>
                  <div className="mt-1 text-2xl font-bold tabular-nums text-[#D97706]">
                    {growthData.overview.estimatedOverallReadinessPct}%
                  </div>
                  <div className="mt-1 text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                    Estimated readiness score (not external AI rank)
                  </div>
                </div>

                <div className={cardClass}>
                  <div className="text-[11px] font-medium text-[#6B5142] dark:text-[#D4C2AD]">
                    Confirmed Orders ({growthData.dateFilter.range} · {growthData.dateFilter.days}d)
                  </div>
                  <div className="mt-1 text-2xl font-bold tabular-nums text-[#26966C]">
                    {growthData.overview.periodComparison.confirmedOrdersCurrent}
                  </div>
                  <div className="mt-1 text-[11px] text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
                    Previous period: {growthData.overview.periodComparison.confirmedOrdersPrevious}
                  </div>
                </div>

                <div className={cardClass}>
                  <div className="text-[11px] font-medium text-[#6B5142] dark:text-[#D4C2AD]">
                    Confirmed PBOS Revenue
                  </div>
                  <div className="mt-1 text-2xl font-bold tabular-nums">
                    {formatInr(growthData.overview.periodComparison.confirmedRevenueInrCurrent)}
                  </div>
                  <div className="mt-1 text-[11px] text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
                    Prev: {formatInr(growthData.overview.periodComparison.confirmedRevenueInrPrevious)}
                  </div>
                </div>

                <div className={cardClass}>
                  <div className="text-[11px] font-medium text-[#6B5142] dark:text-[#D4C2AD]">
                    Web & WhatsApp Order Requests
                  </div>
                  <div className="mt-1 text-2xl font-bold tabular-nums text-[#3478C9]">
                    {growthData.overview.periodComparison.webAndWhatsappRequestsCurrent}
                  </div>
                  <div className="mt-1 text-[11px] text-[#6B5142] dark:text-[#D4C2AD] tabular-nums">
                    Separate from settled revenue · Prev:{' '}
                    {growthData.overview.periodComparison.webAndWhatsappRequestsPrevious}
                  </div>
                </div>
              </div>

              {/* Trend Chart */}
              <div className={cardClass}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="font-display text-sm font-bold">
                      Daily Growth Activity ({growthData.dateFilter.range} · {growthData.dateFilter.days}d)
                    </h3>
                    <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                      Observed confirmed PBOS bills, website/WhatsApp requests, and reviews collected
                    </p>
                  </div>
                  <span className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                    Zero synthetic external traffic data
                  </span>
                </div>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={growthData.overview.timeSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E8DEC8" opacity={0.5} />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                      <YAxis yAxisId="left" tick={{ fontSize: 11 }} />
                      <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Bar
                        yAxisId="left"
                        dataKey="confirmedOrders"
                        name="Confirmed Orders"
                        fill="#26966C"
                        radius={[4, 4, 0, 0]}
                      />
                      <Bar
                        yAxisId="left"
                        dataKey="websiteRequests"
                        name="Web Requests"
                        fill="#3478C9"
                        radius={[4, 4, 0, 0]}
                      />
                      <Bar
                        yAxisId="left"
                        dataKey="whatsappRequests"
                        name="WhatsApp Requests"
                        fill="#D97706"
                        radius={[4, 4, 0, 0]}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="confirmedRevenueInr"
                        name="Confirmed Revenue (₹)"
                        stroke="#3E2723"
                        strokeWidth={2}
                        dot={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* 19-Discipline Status Matrix */}
              <div className={cardClass}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="font-display text-sm font-bold">
                      19 Optimization Disciplines — Live Intelligence Matrix
                    </h3>
                    <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                      Clearly separates Observed Measurements from Estimated Readiness Scores
                    </p>
                  </div>
                </div>
                <ResponsiveTableContainer ariaLabel="19 optimization disciplines status table">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E8DEC8] dark:border-[#3E2B21] text-[11px] uppercase tracking-wider text-[#6B5142] dark:text-[#D4C2AD]">
                      <th className="py-2 pr-3">Discipline</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Basis</th>
                      <th className="py-2 pr-3">Observed Signal / Telemetry</th>
                      <th className="py-2 pr-3">Readiness (Est.)</th>
                      <th className="py-2 text-right">Drill-Down</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8DEC8]/70 dark:divide-[#3E2B21]">
                    {growthData.overview.disciplines.map((disc) => (
                      <tr key={disc.code} className="hover:bg-[#FFF8E7]/60 dark:hover:bg-[#19110D]/50">
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold">{disc.name}</div>
                          <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">{disc.code}</div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <StatusMarker status={disc.status} />
                        </td>
                        <td className="py-2.5 pr-3 capitalize text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                          {disc.dataSourceKind.replace('_', ' ')}
                        </td>
                        <td className="py-2.5 pr-3 max-w-xs">{disc.observedMetricLabel}</td>
                        <td className="py-2.5 pr-3 tabular-nums">
                          {disc.estimatedReadinessPct !== null ? `${disc.estimatedReadinessPct}%` : '—'}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setActiveSubTab(disc.targetSubTab)}
                            className="text-[#3478C9] hover:underline font-medium"
                          >
                            {disc.primaryAction}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </ResponsiveTableContainer>
              </div>

              {/* ASO Explicit Deferral Banner */}
              <div className={cardClass}>
                <div className="flex items-start gap-2.5 text-xs">
                  <Info className="w-4 h-4 text-[#8B65C6] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">
                      ASO (App Store Optimization) — Explicitly Deferred:
                    </span>{' '}
                    {growthData.overview.deferredModules[0]?.reason ||
                      'Deferred until a public customer-facing mobile application exists.'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 2. SEARCH INTELLIGENCE */}
          {activeSubTab === 'search_intelligence' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className={cardClass}>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-bold">Google Search Console</h3>
                    <StatusMarker status={growthData.searchIntelligence.googleSearchConsole.status} />
                  </div>
                  <p className="mt-1 text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                    {growthData.searchIntelligence.googleSearchConsole.note}
                  </p>
                  <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                    <div className="p-2 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D]">
                      <div className="text-[10px] text-[#6B5142] dark:text-[#D4C2AD]">Impressions</div>
                      <div className="text-sm font-bold tabular-nums">
                        {growthData.searchIntelligence.googleSearchConsole.impressions ?? '—'}
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D]">
                      <div className="text-[10px] text-[#6B5142] dark:text-[#D4C2AD]">Clicks</div>
                      <div className="text-sm font-bold tabular-nums">
                        {growthData.searchIntelligence.googleSearchConsole.clicks ?? '—'}
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D]">
                      <div className="text-[10px] text-[#6B5142] dark:text-[#D4C2AD]">CTR</div>
                      <div className="text-sm font-bold tabular-nums">
                        {growthData.searchIntelligence.googleSearchConsole.ctrPct !== null
                          ? `${growthData.searchIntelligence.googleSearchConsole.ctrPct}%`
                          : '—'}
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D]">
                      <div className="text-[10px] text-[#6B5142] dark:text-[#D4C2AD]">Avg Pos</div>
                      <div className="text-sm font-bold tabular-nums">
                        {growthData.searchIntelligence.googleSearchConsole.avgPosition ?? '—'}
                      </div>
                    </div>
                  </div>
                </div>

                <div className={cardClass}>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-bold">Bing Webmaster & Live Index Hygiene</h3>
                    <StatusMarker status={growthData.searchIntelligence.bingWebmaster.status} />
                  </div>
                  <p className="mt-1 text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                    {growthData.searchIntelligence.bingWebmaster.connected
                      ? `Site: ${growthData.searchIntelligence.bingWebmaster.siteUrl}`
                      : 'Bing Webmaster disconnected — impressions & clicks remain null.'}
                  </p>
                  {growthData.searchIntelligence.indexingAndTechnical ? (
                    <div className="mt-3 text-xs space-y-1">
                      <div>
                        robots.txt:{' '}
                        <strong>
                          {growthData.searchIntelligence.indexingAndTechnical.robotsPresent
                            ? 'Present'
                            : 'Missing'}
                        </strong>{' '}
                        · sitemap.xml:{' '}
                        <strong>
                          {growthData.searchIntelligence.indexingAndTechnical.sitemapPresent
                            ? `Present (${growthData.searchIntelligence.indexingAndTechnical.sitemapUrlCount ?? 0} URLs)`
                            : 'Missing'}
                        </strong>
                      </div>
                      <div>
                        Canonical:{' '}
                        <span className="font-mono text-[11px]">
                          {growthData.searchIntelligence.indexingAndTechnical.canonicalUrl || 'Not detected'}
                        </span>
                      </div>
                      <div className="text-[#6B5142] dark:text-[#D4C2AD]">
                        {growthData.searchIntelligence.indexingAndTechnical.cwvNote} (Measured HTTP:{' '}
                        {growthData.searchIntelligence.indexingAndTechnical.latencyMs ?? '—'} ms)
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleRunLiveAudit()}
                      className="mt-3 px-3 py-1.5 rounded-lg bg-[#3478C9] text-white text-xs font-medium"
                    >
                      Inspect Live Canonical, Robots & Sitemap
                    </button>
                  )}
                </div>
              </div>

              {/* Multilingual Keyword Matrix */}
              <div className={cardClass}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="font-display text-sm font-bold">
                      Valayapatty & Namakkal Keyword Strategy (Tamil, English & Tanglish)
                    </h3>
                    <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                      {growthData.searchIntelligence.keywordSummary.total} curated opportunities ·{' '}
                      {growthData.searchIntelligence.keywordSummary.brandedCount} Branded ·{' '}
                      {growthData.searchIntelligence.keywordSummary.nonBrandedCount} Non-branded
                    </p>
                  </div>
                </div>
                <ResponsiveTableContainer ariaLabel="Local keyword opportunities table">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E8DEC8] dark:border-[#3E2B21] text-[11px] uppercase text-[#6B5142] dark:text-[#D4C2AD]">
                      <th className="py-2 pr-3">Keyword (English / Tanglish)</th>
                      <th className="py-2 pr-3">Tamil Equivalent</th>
                      <th className="py-2 pr-3">Brand Split</th>
                      <th className="py-2 pr-3">Intent</th>
                      <th className="py-2 pr-3">Priority</th>
                      <th className="py-2">Target Page</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8DEC8]/70 dark:divide-[#3E2B21]">
                    {growthData.searchIntelligence.keywords.map((kw, idx) => (
                      <tr key={`${kw.term}-${idx}`}>
                        <td className="py-2 pr-3 font-medium">{kw.term}</td>
                        <td className="py-2 pr-3">{kw.tamilTerm}</td>
                        <td className="py-2 pr-3">{kw.branded ? 'Branded' : 'Non-Branded'}</td>
                        <td className="py-2 pr-3 capitalize">{kw.intent.replace('_', ' ')}</td>
                        <td className="py-2 pr-3 font-semibold">{kw.priority}</td>
                        <td className="py-2 font-mono text-[11px]">{kw.targetPage}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </ResponsiveTableContainer>
              </div>
            </div>
          )}

          {/* 3. AI VISIBILITY (GEO / AEO / LLMO) */}
          {activeSubTab === 'ai_visibility' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
                <Info className="w-4 h-4 shrink-0" />
                <span>{growthData.aiVisibility.dataIntegrityBanner}</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                {growthData.aiVisibility.engines.map((eng) => (
                  <div key={eng.engine} className={cardClass}>
                    <div className="text-xs font-bold">{eng.engine}</div>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span className="text-2xl font-bold tabular-nums text-[#D97706]">
                        {eng.estimatedReadinessPct}%
                      </span>
                      <span className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                        Est. Readiness
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                      Observed: {eng.observedMentionStatus}
                    </p>
                    <ul className="mt-2 space-y-1 text-[11px]">
                      {eng.keySignals.map((sig) => (
                        <li key={sig} className="flex items-center gap-1.5">
                          <CheckCircle2 className="w-3 h-3 text-[#26966C] shrink-0" />
                          <span>{sig}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className={cardClass}>
                  <h3 className="font-display text-sm font-bold mb-2">
                    Published Schema.org Structured Data & Entity Gaps
                  </h3>
                  <div className="text-xs space-y-2">
                    <div>
                      Schema Types:{' '}
                      <span className="font-mono">
                        {growthData.aiVisibility.structuredDataCompleteness.schemaTypesPublished.join(', ')}
                      </span>
                    </div>
                    <div>
                      Menu Entities Synced:{' '}
                      <strong className="tabular-nums">
                        {growthData.aiVisibility.structuredDataCompleteness.menuItemsSyncedCount}
                      </strong>
                    </div>
                    <div>
                      Verified GeoCoordinates:{' '}
                      <strong>
                        {growthData.aiVisibility.structuredDataCompleteness.geoCoordinatesPublished
                          ? 'Published'
                          : 'Pending Owner GPS Confirmation'}
                      </strong>
                    </div>
                    <p className="text-[#6B5142] dark:text-[#D4C2AD]">
                      AggregateRating Policy:{' '}
                      {growthData.aiVisibility.structuredDataCompleteness.aggregateRatingOmittedReason}
                    </p>
                    <div className="pt-2 border-t border-[#E8DEC8] dark:border-[#3E2B21]">
                      <div className="font-semibold mb-1">Recommended AI Content Gaps</div>
                      <ul className="list-disc pl-4 space-y-1 text-[#6B5142] dark:text-[#D4C2AD]">
                        {growthData.aiVisibility.contentGaps.map((g) => (
                          <li key={g}>{g}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>

                <div className={cardClass}>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h3 className="font-display text-sm font-bold">
                      Bilingual Tamil & English GEO / AEO FAQs
                    </h3>
                    {canManage && (
                      <button
                        type="button"
                        disabled={aiGenerating}
                        onClick={() =>
                          void handleGenerateAiContent(
                            'geo_faq',
                            'website_faq',
                            'bilingual',
                            'Morning 5 AM Valayapatty highway stop filter coffee & traditional snacks FAQ'
                          )
                        }
                        className="px-2.5 py-1 rounded-lg bg-[#D97706] text-white text-[11px] font-medium"
                      >
                        Draft Bilingual FAQ
                      </button>
                    )}
                  </div>
                  <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                    {growthData.aiVisibility.faqs.map((faq) => (
                      <div
                        key={faq.id}
                        className="p-2.5 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D] border border-[#E8DEC8] dark:border-[#3E2B21] text-xs space-y-1"
                      >
                        <div className="font-semibold">{faq.questionEn}</div>
                        <div className="text-[#6B5142] dark:text-[#D4C2AD]">{faq.answerEn}</div>
                        <div className="font-semibold pt-1">{faq.questionTa}</div>
                        <div className="text-[#6B5142] dark:text-[#D4C2AD]">{faq.answerTa}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 4. LOCAL INTELLIGENCE */}
          {activeSubTab === 'local_intelligence' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className={cardClass}>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h3 className="font-display text-sm font-bold">
                      Valayapatty & Trichy Road NAP Consistency Audit
                    </h3>
                    <StatusMarker status={growthData.localIntelligence.gbpStatus} />
                  </div>
                  <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mb-3">
                    {growthData.localIntelligence.guardrailNote}
                  </p>
                  <div className="space-y-2">
                    {growthData.localIntelligence.napChecklist.map((item) => (
                      <div
                        key={item.field}
                        className="flex items-start justify-between gap-2 p-2 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D] text-xs"
                      >
                        <div>
                          <div className="font-semibold">{item.field}</div>
                          <div className="text-[#6B5142] dark:text-[#D4C2AD]">{item.expected}</div>
                        </div>
                        {item.verified ? (
                          <CheckCircle2 className="w-4 h-4 text-[#26966C] shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className={cardClass}>
                  <h3 className="font-display text-sm font-bold mb-2">
                    GBP Live Performance & Namakkal Seasonal Opportunities
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center mb-3">
                    {[
                      ['Search Views', growthData.localIntelligence.metrics.searchViews],
                      ['Maps Views', growthData.localIntelligence.metrics.mapsViews],
                      ['Directions', growthData.localIntelligence.metrics.directionRequests],
                      ['Website Clicks', growthData.localIntelligence.metrics.websiteClicks],
                      ['Call Clicks', growthData.localIntelligence.metrics.callClicks],
                    ].map(([label, val]) => (
                      <div key={String(label)} className="p-2 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D]">
                        <div className="text-[10px] text-[#6B5142] dark:text-[#D4C2AD]">{label}</div>
                        <div className="text-sm font-bold tabular-nums">{val ?? '—'}</div>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-2">
                    {growthData.localIntelligence.seasonalEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className="p-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs"
                      >
                        <div className="font-semibold">
                          {ev.seasonEn} · {ev.seasonTa}
                        </div>
                        <div className="text-[11px] text-[#D97706]">{ev.windowLabel}</div>
                        <div className="text-[#6B5142] dark:text-[#D4C2AD]">{ev.campaignAngleEn}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <GoogleBusinessView
                workspace={workspace}
                userRole={userRole}
                onRefresh={async () => { await onRefresh(); }}
                onNavigate={onNavigate}
                gmbConnectionStatus={gmbConnectionStatus}
                onGmbConnectionStatusChange={onGmbConnectionStatusChange}
              />
            </div>
          )}

          {/* 5. VOICE SEARCH */}
          {activeSubTab === 'voice_search' && (
            <div className="space-y-5">
              <div className={cardClass}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="font-display text-sm font-bold">
                      Voice Search Optimization (VSO) — Tamil, English & Tanglish Spoken Queries
                    </h3>
                    <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                      {growthData.voiceSearch.stats.speakableReadyCount} /{' '}
                      {growthData.voiceSearch.stats.totalQueries} concise answers under 35 spoken words
                    </p>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      disabled={aiGenerating}
                      onClick={() =>
                        void handleGenerateAiContent(
                          'voice_qa',
                          'website_faq',
                          'ta',
                          'வளையப்பட்டி திருச்சி சாலையில் காலை 5 மணிக்கு பில்டர் காபி மற்றும் கருப்பட்டி காபி'
                        )
                      }
                      className="px-3 py-1.5 rounded-lg bg-[#D97706] text-white text-xs font-semibold"
                    >
                      Generate Tamil Voice Q&A Draft
                    </button>
                  )}
                </div>
                <ResponsiveTableContainer ariaLabel="Voice search spoken Q&A table">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E8DEC8] dark:border-[#3E2B21] text-[11px] uppercase text-[#6B5142] dark:text-[#D4C2AD]">
                      <th className="py-2 pr-3">Lang</th>
                      <th className="py-2 pr-3">Spoken Voice Query</th>
                      <th className="py-2 pr-3">Speakable Answer</th>
                      <th className="py-2 pr-3">Words</th>
                      <th className="py-2">Schema</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8DEC8]/70 dark:divide-[#3E2B21]">
                    {growthData.voiceSearch.queries.map((q) => (
                      <tr key={q.id}>
                        <td className="py-2.5 pr-3 uppercase font-semibold">{q.language}</td>
                        <td className="py-2.5 pr-3 font-medium">{q.spokenQuery}</td>
                        <td className="py-2.5 pr-3 max-w-md text-[#6B5142] dark:text-[#D4C2AD]">
                          {q.conciseVoiceAnswer}
                        </td>
                        <td className="py-2.5 pr-3 tabular-nums">{q.wordCount}</td>
                        <td className="py-2.5">
                          {q.faqSchemaCovered ? 'In FAQPage' : 'Pending FAQ'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </ResponsiveTableContainer>
              </div>
            </div>
          )}

          {/* 6. COMPETITOR INTELLIGENCE */}
          {activeSubTab === 'competitor_intelligence' && (
            <div className="space-y-4">
              <div className={cardClass}>
                <h3 className="font-display text-sm font-bold">
                  Local & AI Competitor Benchmarking Guardrail
                </h3>
                <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mt-1">
                  Uses only workspace-tracked and authorized Google Business Profile competitor signals near Valayapatty & Namakkal. No fabricated traffic estimates.
                </p>
              </div>
              <CompetitorWatchView
                workspace={workspace}
                userRole={userRole}
                onRefresh={async () => { await onRefresh(); }}
                onNavigate={onNavigate}
              />
            </div>
          )}

          {/* 7. SOCIAL AND CONTENT INTELLIGENCE */}
          {activeSubTab === 'social_content' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className={cardClass}>
                  <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">Synced Posts & Reels</div>
                  <div className="mt-1 text-2xl font-bold tabular-nums">
                    {growthData.socialContentIntelligence.metrics.totalPostsSynced}
                  </div>
                  <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                    Reels / Videos: {growthData.socialContentIntelligence.metrics.reelsAndVideosCount}
                  </div>
                </div>
                <div className={cardClass}>
                  <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">Observed Reach & Engagement</div>
                  <div className="mt-1 text-2xl font-bold tabular-nums">
                    {growthData.socialContentIntelligence.metrics.totalReach !== null
                      ? growthData.socialContentIntelligence.metrics.totalReach.toLocaleString('en-IN')
                      : '—'}
                  </div>
                  <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                    Engagements:{' '}
                    {growthData.socialContentIntelligence.metrics.totalEngagement !== null
                      ? growthData.socialContentIntelligence.metrics.totalEngagement.toLocaleString('en-IN')
                      : '—'}
                  </div>
                </div>
                <div className={cardClass}>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">Make.com Automation</span>
                    <StatusMarker status={growthData.socialContentIntelligence.makeAutomation.status} />
                  </div>
                  <div className="mt-1 text-xs font-semibold capitalize">
                    {growthData.socialContentIntelligence.makeAutomation.webhookConfigured
                      ? `${growthData.socialContentIntelligence.makeAutomation.scenarioStatus} · ${growthData.socialContentIntelligence.makeAutomation.creditsUsedThisMonth}/${growthData.socialContentIntelligence.makeAutomation.monthlyCreditsLimit} ops`
                      : 'Not Configured — Setup in Settings'}
                  </div>
                  <div className="mt-1 text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                    06:00 IST Daily Writer: {growthData.socialContentIntelligence.makeAutomation.autoDaily6AmIstEnabled ? 'On' : 'Paused'} · Best Windows: 05:30–07:30 · 16:00–18:30
                  </div>
                </div>
              </div>

              {/* AI Bilingual Content Studio + Human Approval Queue */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className={cardClass}>
                  <h3 className="font-display text-sm font-bold mb-2">
                    Gemini Social Media Post Writer (Tamil / English / Bilingual / Tanglish)
                  </h3>
                  <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mb-3">
                    Generates hooks, 3 alternative hooks, captions, CTAs, hashtags, image prompts, and Reels scripts informed by analytics. Drafts stay locked in Human Approval Queue before Make dispatch.
                  </p>
                  <div className="space-y-3 text-xs">
                    <div className="grid grid-cols-3 gap-2">
                      <select
                        value={aiKind}
                        onChange={(e) => setAiKind(e.target.value as any)}
                        className="px-2.5 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D]"
                      >
                        <option value="social_post">Social Post / Reel</option>
                        <option value="make_scheduled_post">Make Scheduled Post</option>
                        <option value="voice_qa">Voice Search Q&A</option>
                        <option value="geo_faq">Website Bilingual FAQ</option>
                        <option value="retention_offer_draft">Loyalty Offer Draft</option>
                      </select>
                      <select
                        value={aiChannel}
                        onChange={(e) => setAiChannel(e.target.value as any)}
                        className="px-2.5 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D]"
                      >
                        <option value="make_router">Make Router (FB+IG+GBP)</option>
                        <option value="instagram">Instagram</option>
                        <option value="facebook">Facebook</option>
                        <option value="google_business">Google Business</option>
                        <option value="whatsapp">WhatsApp (Opted-in)</option>
                      </select>
                      <select
                        value={aiLanguage}
                        onChange={(e) => setAiLanguage(e.target.value as any)}
                        className="px-2.5 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D]"
                      >
                        <option value="bilingual">Tamil + English</option>
                        <option value="ta">Pure Tamil</option>
                        <option value="tanglish">Tanglish</option>
                        <option value="en">English</option>
                      </select>
                    </div>
                    <textarea
                      rows={3}
                      value={aiTopic}
                      onChange={(e) => setAiTopic(e.target.value)}
                      placeholder="Describe campaign, menu item, morning coffee hook, or festival offer..."
                      className="w-full px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D]"
                    />
                    <button
                      type="button"
                      disabled={!canManage || aiGenerating}
                      onClick={() => void handleGenerateAiContent()}
                      className="px-4 py-2 rounded-lg bg-[#D97706] text-white font-semibold disabled:opacity-60"
                    >
                      {aiGenerating ? 'Generating Draft...' : 'Generate Draft (Requires Approval)'}
                    </button>
                  </div>
                </div>

                <div className={cardClass}>
                  <h3 className="font-display text-sm font-bold mb-2">
                    Human Approval Queue ({growthData.socialContentIntelligence.contentQueue.length})
                  </h3>
                  <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                    {growthData.socialContentIntelligence.contentQueue.length === 0 ? (
                      <div className="text-xs text-[#6B5142] dark:text-[#D4C2AD] py-6 text-center">
                        No queued AI drafts yet. Generate a draft to review it here before publishing.
                      </div>
                    ) : (
                      growthData.socialContentIntelligence.contentQueue.map((item) => (
                        <div
                          key={item.id}
                          className="p-3 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D] border border-[#E8DEC8] dark:border-[#3E2B21] text-xs space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold">{item.title}</span>
                            <span className="text-[11px] font-semibold capitalize">
                              {item.approvalStatus.replace(/_/g, ' ')}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                            {item.channel} · {item.language.toUpperCase()} · {item.kind}
                          </div>
                          {item.hook && (
                            <div className="text-[11px] font-semibold text-[#3E2723] dark:text-[#FFF8E7]">
                              Primary Hook: {item.hook}
                            </div>
                          )}
                          <p className="whitespace-pre-wrap">{item.captionOrBody}</p>
                          {item.cta && (
                            <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                              CTA: {item.cta}
                            </div>
                          )}
                          {Array.isArray(item.alternativeHooks) && item.alternativeHooks.length > 0 && (
                            <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                              Alternative Hooks: {item.alternativeHooks.join(' | ')}
                            </div>
                          )}
                          {item.imagePrompt && (
                            <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                              Creative Prompt: {item.imagePrompt}
                            </div>
                          )}
                          {item.hashtags.length > 0 && (
                            <div className="text-[11px] text-[#3478C9]">{item.hashtags.join(' ')}</div>
                          )}
                          {canManage && item.approvalStatus === 'pending_human_approval' && (
                            <div className="flex items-center gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => void handleDecideQueueItem(item.id, 'approve')}
                                className="px-2.5 py-1 rounded-md bg-emerald-600 text-white text-[11px] font-medium"
                              >
                                Approve Draft
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDecideQueueItem(item.id, 'reject')}
                                className="px-2.5 py-1 rounded-md bg-rose-600 text-white text-[11px] font-medium"
                              >
                                Reject
                              </button>
                            </div>
                          )}
                          {canManage && item.approvalStatus === 'approved_ready' && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                disabled={
                                  dispatchingMakeId === item.id ||
                                  !growthData.socialContentIntelligence.makeAutomation.webhookConfigured
                                }
                                onClick={() => void handleDispatchToMake(item.id, true)}
                                className="px-2.5 py-1 rounded-md border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#231812] text-[11px] font-medium disabled:opacity-50"
                              >
                                {dispatchingMakeId === item.id ? 'Testing...' : 'Send Dry Run to Make'}
                              </button>
                              <button
                                type="button"
                                disabled={
                                  dispatchingMakeId === item.id ||
                                  !growthData.socialContentIntelligence.makeAutomation.webhookConfigured ||
                                  Boolean(item.makeJobId)
                                }
                                onClick={() => void handleDispatchToMake(item.id, false)}
                                className="px-2.5 py-1 rounded-md bg-[#3E2723] dark:bg-[#D97706] text-white text-[11px] font-medium disabled:opacity-50"
                              >
                                {item.makeJobId ? `Queued (${item.makeJobId})` : 'Schedule via Make'}
                              </button>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <SocialIntelligenceView
                workspace={workspace}
                userRole={userRole}
                onRefresh={async () => { await onRefresh(); }}
                onNavigate={onNavigate}
              />
            </div>
          )}

          {/* 8. CONVERSION INTELLIGENCE */}
          {activeSubTab === 'conversion_intelligence' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-xs text-emerald-900 dark:text-emerald-200">
                {growthData.conversionIntelligence.strictSeparationNote}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className={cardClass}>
                  <h3 className="font-display text-sm font-bold mb-2">
                    Enquiries & Order Requests (Unconfirmed Pipeline)
                  </h3>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="p-2.5 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D]">
                      <div className="text-[#6B5142] dark:text-[#D4C2AD]">Website Order Requests</div>
                      <div className="text-xl font-bold tabular-nums">
                        {growthData.conversionIntelligence.enquiriesAndRequests.websiteOrderRequests}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D]">
                      <div className="text-[#6B5142] dark:text-[#D4C2AD]">WhatsApp Order Requests</div>
                      <div className="text-xl font-bold tabular-nums">
                        {growthData.conversionIntelligence.enquiriesAndRequests.whatsappOrderRequests}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D]">
                      <div className="text-[#6B5142] dark:text-[#D4C2AD]">Pending Payment Bills</div>
                      <div className="text-xl font-bold tabular-nums text-amber-700 dark:text-amber-300">
                        {growthData.conversionIntelligence.enquiriesAndRequests.pendingPaymentBills}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D]">
                      <div className="text-[#6B5142] dark:text-[#D4C2AD]">Cancelled Orders</div>
                      <div className="text-xl font-bold tabular-nums">
                        {growthData.conversionIntelligence.enquiriesAndRequests.cancelledOrders}
                      </div>
                    </div>
                  </div>
                  <p className="mt-2 text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                    {growthData.conversionIntelligence.enquiriesAndRequests.clickTelemetryStatus}
                  </p>
                </div>

                <div className={cardClass}>
                  <h3 className="font-display text-sm font-bold mb-2">
                    Confirmed Settled Orders & PBOS Revenue
                  </h3>
                  <div className="grid grid-cols-2 gap-3 text-xs mb-3">
                    <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30">
                      <div className="text-emerald-800 dark:text-emerald-300">Confirmed Paid Bills</div>
                      <div className="text-xl font-bold tabular-nums">
                        {growthData.conversionIntelligence.confirmedConversions.confirmedBillsCount}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30">
                      <div className="text-emerald-800 dark:text-emerald-300">Confirmed Revenue (INR)</div>
                      <div className="text-xl font-bold tabular-nums">
                        {formatInr(growthData.conversionIntelligence.confirmedConversions.confirmedRevenueInr)}
                      </div>
                    </div>
                  </div>
                  <ResponsiveTableContainer ariaLabel="Confirmed conversions by channel table">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#E8DEC8] dark:border-[#3E2B21] text-[11px] uppercase text-[#6B5142] dark:text-[#D4C2AD]">
                        <th className="py-1.5 pr-3">Channel</th>
                        <th className="py-1.5 pr-3 text-right">Confirmed Bills</th>
                        <th className="py-1.5 text-right">Confirmed Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E8DEC8]/70 dark:divide-[#3E2B21]">
                      {growthData.conversionIntelligence.confirmedConversions.byChannel.map((ch) => (
                        <tr key={ch.channel}>
                          <td className="py-1.5 pr-3 font-medium">{ch.channel}</td>
                          <td className="py-1.5 pr-3 text-right tabular-nums">{ch.bills}</td>
                          <td className="py-1.5 text-right tabular-nums">{formatInr(ch.revenueInr)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </ResponsiveTableContainer>
                </div>
              </div>
            </div>
          )}

          {/* 9. REPUTATION AND SENTIMENT */}
          {activeSubTab === 'reputation_sentiment' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className={cardClass}>
                  <h3 className="font-display text-sm font-bold mb-2">
                    Tamil, English & Tanglish Feedback Categories
                  </h3>
                  <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mb-3">
                    {growthData.reputationSentiment.totalReviews} reviews analyzed · Average rating:{' '}
                    {growthData.reputationSentiment.averageRating !== null
                      ? `${growthData.reputationSentiment.averageRating}★`
                      : 'No ratings yet'}
                  </p>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={growthData.reputationSentiment.categoryChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E8DEC8" opacity={0.5} />
                        <XAxis dataKey="category" tick={{ fontSize: 10 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="count" name="Mentions" fill="#D97706" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className={cardClass}>
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="font-display text-sm font-bold">
                      Draft Customer Reply (Human Approval Mandatory)
                    </h3>
                    {canManage && (
                      <button
                        type="button"
                        disabled={aiGenerating}
                        onClick={() =>
                          void handleGenerateAiContent(
                            'reply_draft',
                            'google_business',
                            'bilingual',
                            'Grateful Tamil + English reply thanking guest for visiting Paanagam Café Valayapatty'
                          )
                        }
                        className="px-2.5 py-1 rounded-lg bg-[#D97706] text-white text-[11px] font-medium"
                      >
                        Draft Reply for Approval
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mb-3">
                    {growthData.reputationSentiment.approvalPolicy}
                  </p>
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {growthData.reputationSentiment.reviews.length === 0 ? (
                      <div className="text-xs text-[#6B5142] dark:text-[#D4C2AD] py-6 text-center">
                        No reviews collected yet. Honest empty state maintained (zero simulated reviews).
                      </div>
                    ) : (
                      growthData.reputationSentiment.reviews.slice(0, 12).map((rev) => (
                        <div
                          key={rev.id}
                          className="p-2.5 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D] text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">
                              {rev.authorName} · {rev.rating}★ ({rev.detectedLanguage})
                            </span>
                            {rev.isUrgent && (
                              <span className="text-rose-700 dark:text-rose-300 font-bold">
                                URGENT
                              </span>
                            )}
                          </div>
                          <p>{rev.comment}</p>
                          <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                            Buckets: {rev.categories.join(', ')}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <ReviewsIntelligenceView
                workspace={workspace}
                userRole={userRole}
                onRefresh={async () => { await onRefresh(); }}
                onNavigate={onNavigate}
              />
            </div>
          )}

          {/* 10. CUSTOMER RETENTION */}
          {activeSubTab === 'customer_retention' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div className={cardClass}>
                  <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">Tracked Customers</div>
                  <div className="text-2xl font-bold tabular-nums">
                    {growthData.customerRetention.totalTrackedCustomers}
                  </div>
                  <StatusMarker status={growthData.customerRetention.status} />
                </div>
                <div className={cardClass}>
                  <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">Repeat Rate</div>
                  <div className="text-2xl font-bold tabular-nums">
                    {growthData.customerRetention.repeatRatePct !== null
                      ? `${growthData.customerRetention.repeatRatePct}%`
                      : '—'}
                  </div>
                  <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                    {growthData.customerRetention.repeatCustomersCount} repeat guests
                  </div>
                </div>
                <div className={cardClass}>
                  <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">VIP Guests</div>
                  <div className="text-2xl font-bold tabular-nums text-[#D97706]">
                    {growthData.customerRetention.vipCount}
                  </div>
                </div>
                <div className={cardClass}>
                  <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">Win-Back Candidates</div>
                  <div className="text-2xl font-bold tabular-nums">
                    {growthData.customerRetention.inactiveWinBackCandidatesCount}
                  </div>
                </div>
                <div className={cardClass}>
                  <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">WhatsApp Opt-In</div>
                  <div className="text-2xl font-bold tabular-nums text-[#26966C]">
                    {growthData.customerRetention.consentedOptInCount}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className={cardClass}>
                  <h3 className="font-display text-sm font-bold mb-2">RFM Segment Distribution</h3>
                  <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mb-3">
                    {growthData.customerRetention.hasSufficientRfmData
                      ? 'Derived from verified PBOS purchase & loyalty records.'
                      : `Insufficient data for full RFM cohorts (minimum ${growthData.customerRetention.minimumRfmThreshold} active guests required).`}
                  </p>
                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={growthData.customerRetention.segmentCounts}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E8DEC8" opacity={0.5} />
                        <XAxis dataKey="segment" tick={{ fontSize: 10 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="count" name="Customers" fill="#26966C" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className={cardClass}>
                  <h3 className="font-display text-sm font-bold mb-2">
                    Opt-In & Campaign Guardrails
                  </h3>
                  <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                    {growthData.customerRetention.campaignEffectiveness.consentGuardrail}
                  </p>
                  <div className="mt-3 text-xs space-y-1">
                    <div>
                      Tracked Win-Back Offers:{' '}
                      <strong className="tabular-nums">
                        {growthData.customerRetention.campaignEffectiveness.trackedWinBackOffers}
                      </strong>
                    </div>
                    <div>
                      Approved / Dispatched:{' '}
                      <strong className="tabular-nums">
                        {growthData.customerRetention.campaignEffectiveness.approvedWinBacks}
                      </strong>
                    </div>
                  </div>
                </div>
              </div>

              <div className={cardClass}>
                <h3 className="font-display text-sm font-bold mb-3">
                  Customer Loyalty, RFM & Consent Directory
                </h3>
                <ResponsiveTableContainer ariaLabel="Customer retention directory table">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E8DEC8] dark:border-[#3E2B21] text-[11px] uppercase text-[#6B5142] dark:text-[#D4C2AD]">
                      <th className="py-2 pr-3">Guest</th>
                      <th className="py-2 pr-3">Segment</th>
                      <th className="py-2 pr-3">RFM</th>
                      <th className="py-2 pr-3 text-right">Visits</th>
                      <th className="py-2 pr-3 text-right">Confirmed Spend</th>
                      <th className="py-2 pr-3 text-right">Est. 90d CLV</th>
                      <th className="py-2">Opt-In / Birthday</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8DEC8]/70 dark:divide-[#3E2B21]">
                    {growthData.customerRetention.customers.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-[#6B5142] dark:text-[#D4C2AD]">
                          No verified loyalty customer purchase records yet.
                        </td>
                      </tr>
                    ) : (
                      growthData.customerRetention.customers.map((c) => (
                        <tr key={c.customerKey}>
                          <td className="py-2 pr-3">
                            <div className="font-medium">{c.customerName}</div>
                            <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">{c.phoneMasked}</div>
                          </td>
                          <td className="py-2 pr-3">{c.segment}</td>
                          <td className="py-2 pr-3 font-mono">{c.rfmScore}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{c.visits}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{formatInr(c.totalSpentInr)}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{formatInr(c.estimated90dClvInr)}</td>
                          <td className="py-2">
                            {c.whatsappOptIn
                              ? c.birthdayOfferEligible
                                ? 'Opted-in · Birthday Eligible'
                                : 'Opted-in'
                              : 'Blocked (No Opt-in)'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                </ResponsiveTableContainer>
              </div>
            </div>
          )}

          {/* 11. TECHNICAL AUDIT */}
          {activeSubTab === 'technical_audit' && (
            <div className="space-y-5">
              <div className={cardClass}>
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-bold">
                      Live Public Website Technical Auditor (Read-Only HTTP Inspection)
                    </h3>
                    <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                      Inspects live HTML, metadata, canonicals, JSON-LD, Tamil/English parity, image alt/dimensions, broken links, robots.txt, and sitemap.xml. Never modifies Paanagam Web directly.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="url"
                      value={auditUrlInput}
                      onChange={(e) => setAuditUrlInput(e.target.value)}
                      placeholder="https://96degree.co.in/valayapatty-cafe"
                      className="px-3 py-1.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D] text-xs w-72"
                    />
                    {canManage && (
                      <button
                        type="button"
                        disabled={auditRunning}
                        onClick={() => void handleRunLiveAudit()}
                        className="px-3 py-1.5 rounded-lg bg-[#26966C] text-white text-xs font-semibold disabled:opacity-60"
                      >
                        {auditRunning ? 'Inspecting...' : 'Run Audit'}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {growthData.technicalAudit.latestAudit ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className={cardClass}>
                      <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">HTTP & Latency</div>
                      <div className="text-lg font-bold tabular-nums">
                        {growthData.technicalAudit.latestAudit.httpStatus ?? 'ERR'} ·{' '}
                        {growthData.technicalAudit.latestAudit.latencyMs ?? '—'} ms
                      </div>
                      <StatusMarker status={growthData.technicalAudit.latestAudit.overallStatus} />
                    </div>
                    <div className={cardClass}>
                      <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">Checks Passed</div>
                      <div className="text-lg font-bold tabular-nums text-[#26966C]">
                        {growthData.technicalAudit.latestAudit.summary.passedCount} /{' '}
                        {growthData.technicalAudit.latestAudit.checks.length}
                      </div>
                      <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                        Est. Technical Readiness: {growthData.technicalAudit.latestAudit.estimatedTechnicalReadinessPct}%
                      </div>
                    </div>
                    <div className={cardClass}>
                      <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">Multilingual Parity</div>
                      <div className="text-lg font-bold tabular-nums">
                        {growthData.technicalAudit.latestAudit.summary.tamilCharactersDetected} TA ·{' '}
                        {growthData.technicalAudit.latestAudit.summary.englishWordsDetected} EN
                      </div>
                    </div>
                    <div className={cardClass}>
                      <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">Media & Links</div>
                      <div className="text-lg font-bold tabular-nums">
                        {growthData.technicalAudit.latestAudit.summary.imagesMissingAlt} missing alt ·{' '}
                        {growthData.technicalAudit.latestAudit.summary.brokenLinks.length} broken
                      </div>
                    </div>
                  </div>

                  <div className={cardClass}>
                    <h4 className="font-display text-sm font-bold mb-3">Live Audit Checks</h4>
                    <div className="space-y-2">
                      {growthData.technicalAudit.latestAudit.checks.map((chk) => (
                        <div
                          key={chk.id}
                          className="p-2.5 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D] border border-[#E8DEC8] dark:border-[#3E2B21] text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div>
                            <div className="font-semibold flex items-center gap-1.5">
                              {chk.status === 'pass' ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              ) : chk.status === 'fail' ? (
                                <XCircle className="w-3.5 h-3.5 text-rose-600" />
                              ) : (
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                              )}
                              <span>{chk.label}</span>
                            </div>
                            <div className="text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">
                              Observed: {chk.observedValue}
                            </div>
                            <div className="text-[11px] mt-0.5">Fix: {chk.recommendation}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Copy-Ready Patch Snippets & Google AI Studio Prompts */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className={cardClass}>
                      <div className="flex items-center gap-2 mb-2">
                        <FileCode2 className="w-4 h-4 text-[#3478C9]" />
                        <h4 className="font-display text-sm font-bold">
                          Copy-Ready Patch Snippets for Paanagam Web
                        </h4>
                      </div>
                      <div className="space-y-3">
                        {growthData.technicalAudit.latestAudit.websitePatchSuggestions.length === 0 ? (
                          <div className="text-xs text-[#26966C]">
                            All inspected technical SEO & structured-data checks passed.
                          </div>
                        ) : (
                          growthData.technicalAudit.latestAudit.websitePatchSuggestions.map((patch) => (
                            <div
                              key={patch.id}
                              className="p-3 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D] border border-[#E8DEC8] dark:border-[#3E2B21] text-xs space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold">
                                  [{patch.severity}] {patch.title}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void handleCopy(patch.id, patch.patchCode)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#E8DEC8] dark:border-[#3E2B21] text-[11px]"
                                >
                                  {copiedId === patch.id ? (
                                    <Check className="w-3 h-3 text-emerald-600" />
                                  ) : (
                                    <ClipboardCopy className="w-3 h-3" />
                                  )}
                                  {copiedId === patch.id ? 'Copied' : 'Copy Patch'}
                                </button>
                              </div>
                              <div className="text-[11px] text-[#6B5142] dark:text-[#D4C2AD]">
                                Target: {patch.fileHint}
                              </div>
                              <pre className="p-2 rounded-md bg-stone-900 text-stone-100 text-[11px] overflow-x-auto">
                                {patch.patchCode}
                              </pre>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    <div className={cardClass}>
                      <div className="flex items-center gap-2 mb-2">
                        <Sparkles className="w-4 h-4 text-[#D97706]" />
                        <h4 className="font-display text-sm font-bold">
                          Copy-Ready Google AI Studio Prompts
                        </h4>
                      </div>
                      <div className="space-y-3">
                        {growthData.technicalAudit.latestAudit.aiStudioPrompts.map((p) => (
                          <div
                            key={p.id}
                            className="p-3 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D] border border-[#E8DEC8] dark:border-[#3E2B21] text-xs space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold">{p.title}</span>
                              <button
                                type="button"
                                onClick={() => void handleCopy(p.id, p.promptText)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#3E2723] text-[#FFF8E7] dark:bg-[#D97706] text-[11px]"
                              >
                                {copiedId === p.id ? <Check className="w-3 h-3" /> : <ClipboardCopy className="w-3 h-3" />}
                                {copiedId === p.id ? 'Copied Prompt' : 'Copy AI Studio Prompt'}
                              </button>
                            </div>
                            <p className="text-[#6B5142] dark:text-[#D4C2AD] whitespace-pre-wrap">{p.promptText}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <div className={cardClass}>
                  <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                    No live audit run yet. Click <strong>Run Audit</strong> above to inspect your configured public website URL.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* 12. RECOMMENDATIONS */}
          {activeSubTab === 'recommendations' && (
            <div className={cardClass}>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h3 className="font-display text-sm font-bold">
                    Prioritized Growth Action Backlog ({filteredRecommendations.length})
                  </h3>
                  <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                    Evidence-backed actions across all 19 optimization disciplines
                  </p>
                </div>
                <select
                  value={recDisciplineFilter}
                  onChange={(e) => setRecDisciplineFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D] text-xs"
                >
                  <option value="ALL">All Disciplines</option>
                  <option value="SEO">SEO</option>
                  <option value="GEO">GEO</option>
                  <option value="TECHNICAL_SEO">Technical SEO</option>
                  <option value="ORM">ORM</option>
                  <option value="SMO">SMO</option>
                  <option value="CUSTOMER_RETENTION">Customer Retention</option>
                </select>
              </div>
              <div className="space-y-3">
                {filteredRecommendations.map((rec) => (
                  <div
                    key={rec.id}
                    className="p-3 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D] border border-[#E8DEC8] dark:border-[#3E2B21] text-xs space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold">
                        [{rec.priority}] {rec.discipline} — {rec.title}
                      </div>
                      <span className="text-[11px] font-medium capitalize">
                        Status: {rec.status.replace('_', ' ')}
                      </span>
                    </div>
                    <div>Evidence: {rec.evidence}</div>
                    <div className="text-[#26966C]">Expected Benefit: {rec.expectedBenefit}</div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setActiveSubTab(rec.targetSubTab)}
                        className="text-[#3478C9] hover:underline font-medium"
                      >
                        Open Related Tab
                      </button>
                      {canManage &&
                        (['open', 'in_progress', 'applied', 'dismissed'] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => void handleUpdateRecStatus(rec.id, st)}
                            className={`px-2 py-0.5 rounded-md border text-[11px] capitalize ${
                              rec.status === st
                                ? 'bg-[#3E2723] text-white border-[#3E2723]'
                                : 'border-[#E8DEC8] dark:border-[#3E2B21]'
                            }`}
                          >
                            {st.replace('_', ' ')}
                          </button>
                        ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 13. REPORTS AND ALERTS */}
          {activeSubTab === 'reports_alerts' && (
            <div className="space-y-5">
              <div className={cardClass}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="font-display text-sm font-bold">
                      Active Growth Alerts ({growthData.alerts.length})
                    </h3>
                    <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD]">
                      Real-time escalations for urgent feedback, failed audits, disconnected properties, and pending payments
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleDownloadExport('csv')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#3E2723] text-[#FFF8E7] dark:bg-[#D97706] text-xs font-medium"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download CSV Report
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadExport('json')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] text-xs font-medium"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      Export JSON Snapshot
                    </button>
                  </div>
                </div>
                <div className="space-y-2">
                  {growthData.alerts.length === 0 ? (
                    <div className="text-xs text-[#26966C] py-4">
                      No active growth alerts for this window.
                    </div>
                  ) : (
                    growthData.alerts.map((al) => (
                      <div
                        key={al.id}
                        className="p-3 rounded-lg bg-[#FFF8E7] dark:bg-[#19110D] border border-[#E8DEC8] dark:border-[#3E2B21] text-xs flex items-start justify-between gap-3"
                      >
                        <div>
                          <div className="font-bold">
                            [{al.severity.toUpperCase()}] {al.discipline} — {al.title}
                          </div>
                          <div className="text-[#6B5142] dark:text-[#D4C2AD] mt-0.5">{al.detail}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveSubTab(al.targetSubTab)}
                          className="text-[#3478C9] hover:underline font-medium shrink-0"
                        >
                          Inspect
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 14. SETTINGS AND CONNECTIONS */}
          {activeSubTab === 'settings_connections' && (
            <div className="space-y-5">
              <div className={cardClass}>
                <h3 className="font-display text-sm font-bold mb-2">
                  Website URL, Google Search Console & Bing Webmaster Configuration
                </h3>
                <p className="text-xs text-[#6B5142] dark:text-[#D4C2AD] mb-4">
                  Configure the verified public website URL inspected by the Technical Audit engine and authorize external search connectors.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="font-medium">Public Website URL (Live Audit Target)</span>
                    <input
                      type="url"
                      value={cfgPublicUrl}
                      onChange={(e) => setCfgPublicUrl(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Google Search Console Property URL</span>
                    <input
                      type="url"
                      value={cfgGscSiteUrl}
                      onChange={(e) => setCfgGscSiteUrl(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium">Bing Webmaster Property URL</span>
                    <input
                      type="url"
                      value={cfgBingUrl}
                      onChange={(e) => setCfgBingUrl(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#E8DEC8] dark:border-[#3E2B21] bg-[#FFF8E7] dark:bg-[#19110D]"
                    />
                  </label>
                  <div className="flex flex-col justify-end gap-2">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={cfgGscConnected}
                        onChange={(e) => setCfgGscConnected(e.target.checked)}
                      />
                      <span>Google Search Console Authorized</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={cfgBingConnected}
                        onChange={(e) => setCfgBingConnected(e.target.checked)}
                      />
                      <span>Bing Webmaster Authorized</span>
                    </label>
                  </div>
                </div>
                {canManage && (
                  <button
                    type="button"
                    disabled={cfgSaving}
                    onClick={() => void handleSaveConfig()}
                    className="mt-4 px-4 py-2 rounded-lg bg-[#3E2723] text-[#FFF8E7] dark:bg-[#D97706] text-xs font-semibold disabled:opacity-60"
                  >
                    {cfgSaving ? 'Saving...' : 'Save Growth Configuration'}
                  </button>
                )}
              </div>

              <MakeAutomationModule
                restaurantId={restaurantId}
                outletId={growthData.outletId}
                canManage={canManage}
                onRefreshGrowth={loadWorkspace}
              />

              <SmartGmbConnectionPanel
                restaurantId={restaurantId}
                canManage={canManage}
                initialStatus={gmbConnectionStatus}
                onStatusChange={onGmbConnectionStatusChange}
                onWorkspaceRefresh={async () => { await onRefresh(); }}
              />

              <MasterConnectedServicesModule
                restaurantId={restaurantId}
                providerGroup="google"
                onOpenLegacyProviderSetup={(provider) => {
                  if (provider === 'meta') onNavigate('marketing', 'meta_connections');
                  else if (provider === 'whatsapp') onNavigate('whatsapp_communications', 'whatsapp_setup');
                  else onNavigate('seo_geo', 'google_services');
                }}
              />
            </div>
          )}
        </>
      ) : null}

      <div className="flex items-center justify-between text-[11px] text-[#6B5142] dark:text-[#D4C2AD] px-1">
        <span>
          Truthfulness Guardrail: Never fabricates search traffic, AI citations, reviews, or unconfirmed sales.
        </span>
        <a
          href={growthData?.businessIdentity.canonicalUrl || 'https://96degree.co.in/valayapatty-cafe'}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[#3478C9] hover:underline"
        >
          <span>Public Café Page</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
}
