import { useCallback, useEffect, useMemo, useState } from 'react';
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
  type CommunicationPreferenceRecord,
  type CrmAiInsightsResponse,
  type CrmCampaignRecord,
  type CustomerActivityRecord,
  type CustomerConsentRecord,
  type CustomerEventRecord,
  type CustomerFeedbackRecord,
  type CustomerImportAuditRecord,
  type CustomerJourneyRecord,
  type CustomerMembershipRecord,
  type CustomerMessageRecord,
  type CustomerRecord,
  type CustomerSegmentRecord,
  type JourneyExecutionRecord,
  type LoyaltyAccountRecord,
  type LoyaltyRewardRecord,
  type LoyaltyTransactionRecord,
  type MembershipPlanRecord,
  type QrAcquisitionFormRecord,
  type ReferralRecord,
  type WorkspaceData,
  type WhatsappAutoReplyAnalytics,
} from '../../lib/api';
import {
  Copy,
  Download,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { WhatsAppAutoRepliesConfigCard } from '../WhatsAppAutoRepliesConfigCard';
import {
  RecentAutoReplyTriggersWidget,
  WhatsAppAutoReplyAnalyticsSection,
} from '../WhatsAppAutoReplyAnalyticsSection';

type CrmTab =
  | 'overview'
  | 'customers'
  | 'groups'
  | 'loyalty'
  | 'memberships'
  | 'campaigns'
  | 'journeys'
  | 'qr'
  | 'referrals'
  | 'feedback'
  | 'communications'
  | 'analytics'
  | 'settings';

interface SegmentWithMembers extends CustomerSegmentRecord {
  memberCustomerIds?: number[];
}

interface CrmWorkspacePayload {
  customers: CustomerRecord[];
  consents: CustomerConsentRecord[];
  preferences: CommunicationPreferenceRecord[];
  events: CustomerEventRecord[];
  segments: SegmentWithMembers[];
  segmentMemberships: Array<{ id: number; segmentId: number; customerId: number; assignedBy: string }>;
  loyaltyAccounts: LoyaltyAccountRecord[];
  loyaltyTransactions: LoyaltyTransactionRecord[];
  rewards: LoyaltyRewardRecord[];
  membershipPlans: MembershipPlanRecord[];
  customerMemberships: CustomerMembershipRecord[];
  referrals: ReferralRecord[];
  campaigns: CrmCampaignRecord[];
  journeys: CustomerJourneyRecord[];
  journeyExecutions: JourneyExecutionRecord[];
  messages: CustomerMessageRecord[];
  feedbacks: CustomerFeedbackRecord[];
  activities: CustomerActivityRecord[];
  importAudits: CustomerImportAuditRecord[];
  qrForms: QrAcquisitionFormRecord[];
  posIntegration: Record<string, any> | null;
  providerStatuses: {
    whatsapp: { connected: boolean; status: string; detail: string };
    sms: { connected: boolean; status: string; detail: string };
    email: { connected: boolean; status: string; detail: string };
  };
  analytics: {
    totalCustomers: number;
    erasedCount: number;
    repeatCustomersCount: number;
    repeatCustomerRatePct: number | null;
    avgCustomerLifetimeValue: number | null;
    totalCustomerSpend: number;
    dormantCount: number;
    consentReach: {
      whatsappOptedIn: number;
      smsOptedIn: number;
      emailOptedIn: number;
      anyChannelOptedIn: number;
    };
    loyalty: {
      enrolledAccounts: number;
      totalPointsOutstanding: number;
      totalPointsEarned: number;
      totalPointsRedeemed: number;
      redemptionRatePct: number | null;
    };
    activeMembershipsCount: number;
    referralsCount: number;
    rewardedReferralsCount: number;
    feedbacksCount: number;
    avgFeedbackRating: number | null;
    unresolvedFeedbacksCount: number;
    campaignsCount: number;
    sentCampaignsCount: number;
    posLinkage: {
      linkedEventsCount: number;
      anonymousEventsCount: number;
    };
  };
}

const CRM_TABS: Array<{ id: CrmTab; label: string }> = [
  { id: 'overview', label: 'CRM Overview' },
  { id: 'customers', label: 'Customers' },
  { id: 'groups', label: 'Customer Groups' },
  { id: 'loyalty', label: 'Loyalty' },
  { id: 'memberships', label: 'Memberships' },
  { id: 'campaigns', label: 'Campaigns' },
  { id: 'journeys', label: 'Customer Journeys' },
  { id: 'qr', label: 'QR Acquisition' },
  { id: 'referrals', label: 'Referrals' },
  { id: 'feedback', label: 'Feedback' },
  { id: 'communications', label: 'Communications' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'settings', label: 'Settings' },
];

export function RestaurantCrmView({
  workspace,
  userRole,
  onRefresh,
  onNavigate,
}: {
  workspace: WorkspaceData;
  userRole: string;
  onRefresh: () => Promise<void>;
  onNavigate?: (moduleId: string) => void;
}) {
  const restaurantId = workspace.restaurant.id;
  const isOwner = userRole === 'owner';
  const canEdit = userRole === 'owner' || userRole === 'manager';

  const [activeTab, setActiveTab] = useState<CrmTab>('overview');
  const [data, setData] = useState<CrmWorkspacePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Customers tab state
  const [custSearch, setCustSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustEmail, setNewCustEmail] = useState('');
  const [newCustPosRef, setNewCustPosRef] = useState('');
  const [newCustLang, setNewCustLang] = useState<'en' | 'ta' | 'bilingual'>('en');
  const [newCustBirthday, setNewCustBirthday] = useState('');
  const [newCustTags, setNewCustTags] = useState('');
  const [newCustWaOpt, setNewCustWaOpt] = useState(false);
  const [newCustSmsOpt, setNewCustSmsOpt] = useState(false);
  const [newCustEmailOpt, setNewCustEmailOpt] = useState(false);
  const [confirmEraseId, setConfirmEraseId] = useState<number | null>(null);
  const [exportedBundle, setExportedBundle] = useState<string | null>(null);

  // Groups state
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupType, setNewGroupType] = useState<'custom_dynamic' | 'manual'>('custom_dynamic');
  const [newGroupMinVisits, setNewGroupMinVisits] = useState('2');
  const [newGroupMinSpend, setNewGroupMinSpend] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null);

  // Loyalty state
  const [loyaltyCustId, setLoyaltyCustId] = useState('');
  const [loyaltyPoints, setLoyaltyPoints] = useState('50');
  const [loyaltyReason, setLoyaltyReason] = useState('Dine-in visit points');
  const [loyaltyExpiry, setLoyaltyExpiry] = useState('');
  const [newRewardTitle, setNewRewardTitle] = useState('');
  const [newRewardTamil, setNewRewardTamil] = useState('');
  const [newRewardCost, setNewRewardCost] = useState('150');

  // Membership state
  const [planName, setPlanName] = useState('');
  const [planPrice, setPlanPrice] = useState('499');
  const [planDays, setPlanDays] = useState('30');
  const [planBenefits, setPlanBenefits] = useState('10% Priority Dine-In Discount, Birthday Dessert');
  const [assignCustId, setAssignCustId] = useState('');
  const [assignPlanId, setAssignPlanId] = useState('');

  // Campaign state
  const [campName, setCampName] = useState('');
  const [campChannel, setCampChannel] = useState<'whatsapp' | 'sms' | 'email'>('whatsapp');
  const [campSegId, setCampSegId] = useState('');
  const [campLang, setCampLang] = useState<'en' | 'ta' | 'bilingual'>('bilingual');
  const [campBody, setCampBody] = useState('');
  const [editingCampId, setEditingCampId] = useState<number | null>(null);
  const [editingCampBody, setEditingCampBody] = useState('');

  // Journey state
  const [jName, setJName] = useState('');
  const [jTrigger, setJTrigger] = useState<'winback_30d' | 'new_signup' | 'loyal_milestone' | 'birthday'>('winback_30d');
  const [jChannel, setJChannel] = useState<'whatsapp' | 'sms' | 'email'>('whatsapp');
  const [jCopy, setJCopy] = useState('Vanakkam {{name}}! We miss serving you at Paanagam.');

  // QR Form state
  const [qrTitle, setQrTitle] = useState('');
  const [qrType, setQrType] = useState<'customer_signup' | 'feedback' | 'loyalty_join'>('customer_signup');
  const [qrLocation, setQrLocation] = useState('');
  const [previewQrForm, setPreviewQrForm] = useState<QrAcquisitionFormRecord | null>(null);

  // Referral state
  const [referrerId, setReferrerId] = useState('');
  const [referredId, setReferredId] = useState('');
  const [refCode, setRefCode] = useState('');

  // Private Feedback state
  const [fbGuestName, setFbGuestName] = useState('');
  const [fbRating, setFbRating] = useState(4);
  const [fbCat, setFbCat] = useState('Food');
  const [fbComment, setFbComment] = useState('');
  const [importJsonText, setImportJsonText] = useState('');

  // Auto-reply analytics state
  const [autoReplyAnalytics, setAutoReplyAnalytics] = useState<WhatsappAutoReplyAnalytics | null>(null);
  const [loadingAutoReplyAnalytics, setLoadingAutoReplyAnalytics] = useState(false);

  // CRM AI Insights state (anonymized aggregates routed through Central AI Gateway)
  const [crmAiInsights, setCrmAiInsights] = useState<CrmAiInsightsResponse | null>(null);
  const [loadingCrmInsights, setLoadingCrmInsights] = useState(false);

  const handleGenerateCrmInsights = async () => {
    setLoadingCrmInsights(true);
    setError(null);
    try {
      const result = await apiRequest<CrmAiInsightsResponse>(
        `/api/v1/restaurants/${restaurantId}/crm/ai-insights`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        }
      );
      setCrmAiInsights(result);
      setNotice(
        `Generated anonymized CRM Intelligence via ${result.provider.toUpperCase()} (${result.model}). Draft campaigns require owner approval.`
      );
    } catch (err: any) {
      setError(err?.message || 'Unable to generate CRM AI insights.');
    } finally {
      setLoadingCrmInsights(false);
    }
  };

  const loadAutoReplyAnalytics = useCallback(async () => {
    setLoadingAutoReplyAnalytics(true);
    try {
      const analyticsPayload = await apiRequest<WhatsappAutoReplyAnalytics>(
        `/api/v1/restaurants/${restaurantId}/whatsapp/auto-replies/analytics`
      );
      setAutoReplyAnalytics(analyticsPayload);
    } catch {
      // Keep non-fatal if auto-reply analytics cannot be fetched yet
    } finally {
      setLoadingAutoReplyAnalytics(false);
    }
  }, [restaurantId]);

  const loadCrm = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [payload] = await Promise.all([
        apiRequest<CrmWorkspacePayload>(`/api/v1/restaurants/${restaurantId}/crm`),
        loadAutoReplyAnalytics(),
      ]);
      setData(payload);
    } catch (err: any) {
      setError(err?.message || 'Failed to load Restaurant CRM data.');
    } finally {
      setLoading(false);
    }
  }, [restaurantId, loadAutoReplyAnalytics]);

  useEffect(() => {
    loadCrm();
  }, [loadCrm]);

  useEffect(() => {
    if (activeTab === 'analytics' || activeTab === 'overview') {
      void loadAutoReplyAnalytics();
    }
  }, [activeTab, loadAutoReplyAnalytics]);

  const prefMap = useMemo(() => {
    const m = new Map<number, CommunicationPreferenceRecord>();
    for (const p of data?.preferences || []) m.set(Number(p.customerId), p);
    return m;
  }, [data?.preferences]);

  const loyaltyMap = useMemo(() => {
    const m = new Map<number, LoyaltyAccountRecord>();
    for (const a of data?.loyaltyAccounts || []) m.set(Number(a.customerId), a);
    return m;
  }, [data?.loyaltyAccounts]);

  const customerMap = useMemo(() => {
    const m = new Map<number, CustomerRecord>();
    for (const c of data?.customers || []) m.set(Number(c.id), c);
    return m;
  }, [data?.customers]);

  const filteredCustomers = useMemo(() => {
    const list = data?.customers || [];
    const q = custSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (c) =>
        c.fullName.toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.posCustomerRef || '').toLowerCase().includes(q)
    );
  }, [data?.customers, custSearch]);

  const selectedCustomer = selectedCustomerId ? customerMap.get(selectedCustomerId) || null : null;

  async function runAction(key: string, fn: () => Promise<void>, successText?: string) {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
      await loadCrm();
      if (successText) setNotice(successText);
    } catch (err: any) {
      setError(err?.message || 'CRM action failed.');
    } finally {
      setBusy(null);
    }
  }

  async function handleCreateCustomer(e: React.FormEvent) {
    e.preventDefault();
    await runAction(
      'create_cust',
      async () => {
        await apiRequest(`/api/v1/restaurants/${restaurantId}/crm/customers`, {
          method: 'POST',
          body: JSON.stringify({
            fullName: newCustName,
            phone: newCustPhone || null,
            email: newCustEmail || null,
            posCustomerRef: newCustPosRef || null,
            preferredLanguage: newCustLang,
            birthday: newCustBirthday || null,
            tags: newCustTags
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            source: 'manual',
            whatsappOptIn: newCustWaOpt,
            smsOptIn: newCustSmsOpt,
            emailOptIn: newCustEmailOpt,
          }),
        });
        setShowAddCustomer(false);
        setNewCustName('');
        setNewCustPhone('');
        setNewCustEmail('');
        setNewCustPosRef('');
        setNewCustBirthday('');
        setNewCustTags('');
        setNewCustWaOpt(false);
        setNewCustSmsOpt(false);
        setNewCustEmailOpt(false);
      },
      'Customer profile saved with explicit channel consent records.'
    );
  }

  async function handleToggleConsent(
    customerId: number,
    channel: 'whatsapp' | 'sms' | 'email',
    nextGranted: boolean
  ) {
    await runAction(
      `consent_${customerId}_${channel}`,
      async () => {
        await apiRequest(`/api/v1/restaurants/${restaurantId}/crm/customers/${customerId}/consent`, {
          method: 'POST',
          body: JSON.stringify({
            channel,
            granted: nextGranted,
            source: 'crm_owner_console',
          }),
        });
      },
      `${channel.toUpperCase()} consent updated and appended to immutable audit ledger.`
    );
  }

  async function handleToggleDnd(customerId: number, currentDnd: boolean) {
    const pref = prefMap.get(customerId);
    await runAction(
      `dnd_${customerId}`,
      async () => {
        await apiRequest(`/api/v1/restaurants/${restaurantId}/crm/customers/${customerId}/consent`, {
          method: 'POST',
          body: JSON.stringify({
            channel: 'whatsapp',
            granted: !currentDnd ? false : Boolean(pref?.whatsappOptIn),
            doNotContact: !currentDnd,
            source: 'do_not_contact_toggle',
          }),
        });
      },
      !currentDnd ? 'Do-Not-Contact enabled for this guest.' : 'Do-Not-Contact cleared.'
    );
  }

  async function handleExportCustomer(customerId: number) {
    setBusy(`export_${customerId}`);
    setError(null);
    try {
      const bundle = await apiRequest<Record<string, any>>(
        `/api/v1/restaurants/${restaurantId}/crm/customers/${customerId}/export`
      );
      setExportedBundle(JSON.stringify(bundle, null, 2));
      setNotice('Customer portability JSON bundle prepared below.');
      await loadCrm();
    } catch (err: any) {
      setError(err?.message || 'Export failed.');
    } finally {
      setBusy(null);
    }
  }

  async function handleEraseCustomer(customerId: number) {
    await runAction(
      `erase_${customerId}`,
      async () => {
        await apiRequest(`/api/v1/restaurants/${restaurantId}/crm/customers/${customerId}/erasure`, {
          method: 'POST',
        });
        setConfirmEraseId(null);
      },
      'Customer PII anonymized, identities removed, and all consents withdrawn.'
    );
  }

  async function handlePosSync() {
    await runAction(
      'pos_sync',
      async () => {
        const res = await apiRequest<{
          linkedCount: number;
          anonymousSkipped: number;
          duplicatesSkipped: number;
        }>(`/api/v1/restaurants/${restaurantId}/crm/pos-sync`, {
          method: 'POST',
          body: JSON.stringify({}),
        });
        setNotice(
          `POS Sync complete: ${res.linkedCount} linked, ${res.anonymousSkipped} anonymous bills kept anonymous, ${res.duplicatesSkipped} duplicates skipped.`
        );
      }
    );
  }

  const channelReachChartData = useMemo(() => {
    const reach = data?.analytics.consentReach;
    if (!reach) return [];
    return [
      { channel: 'WhatsApp', optedIn: reach.whatsappOptedIn },
      { channel: 'SMS', optedIn: reach.smsOptedIn },
      { channel: 'Email', optedIn: reach.emailOptedIn },
    ];
  }, [data?.analytics]);

  const selectedCustomerDetails = useMemo(() => {
    if (!selectedCustomer || !data) return null;
    const cid = selectedCustomer.id;
    const pref = prefMap.get(cid);
    const loyalty = loyaltyMap.get(cid);
    const consents = data.consents.filter((c) => Number(c.customerId) === cid);
    const events = data.events.filter((e) => Number(e.customerId) === cid);
    const txs = data.loyaltyTransactions.filter((t) => Number(t.customerId) === cid);
    const memberships = data.customerMemberships.filter((m) => Number(m.customerId) === cid);
    const groups = data.segments.filter((s) => s.memberCustomerIds?.includes(cid));
    const referrals = data.referrals.filter(
      (r) => Number(r.referrerCustomerId) === cid || Number(r.referredCustomerId) === cid
    );
    const feedbacks = data.feedbacks.filter((f) => Number(f.customerId) === cid);
    const messages = data.messages.filter((m) => Number(m.customerId) === cid);
    const activities = data.activities.filter((a) => Number(a.customerId) === cid);
    return {
      pref,
      loyalty,
      consents,
      events,
      txs,
      memberships,
      groups,
      referrals,
      feedbacks,
      messages,
      activities,
    };
  }, [selectedCustomer, data, prefMap, loyaltyMap]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Restaurant CRM &amp; Guest Retention
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Consented guest profiles, read-only POS visit linkage, immutable loyalty ledger, QR
            capture, and owner-approved retention campaigns for {workspace.restaurant.name}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowAddCustomer(true);
              setActiveTab('customers');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Add Guest
          </button>
          <button
            type="button"
            onClick={() => loadCrm()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Banners */}
      {error && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <span>{error}</span>
          <button type="button" aria-label="Dismiss error" onClick={() => setError(null)} className="min-w-[44px] text-rose-600">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {notice && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-emerald-600">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 13-Tab Navigation */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200 pb-2">
        {CRM_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {loading && !data ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Loading verified CRM workspace...
        </div>
      ) : null}

      {/* TAB 1: CRM OVERVIEW */}
      {activeTab === 'overview' && data && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Active Guest Profiles</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {data.analytics.totalCustomers}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {data.analytics.erasedCount} privacy-erased
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Repeat Customer Rate</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {data.analytics.repeatCustomerRatePct !== null
                  ? `${data.analytics.repeatCustomerRatePct}%`
                  : 'N/A'}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {data.analytics.repeatCustomersCount} repeat guest(s)
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Consented Reach (Any)</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700">
                {data.analytics.consentReach.anyChannelOptedIn}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                WA {data.analytics.consentReach.whatsappOptedIn} · SMS{' '}
                {data.analytics.consentReach.smsOptedIn} · Email{' '}
                {data.analytics.consentReach.emailOptedIn}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Loyalty Points Outstanding</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {data.analytics.loyalty.totalPointsOutstanding.toLocaleString('en-IN')}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Avg CLV{' '}
                {data.analytics.avgCustomerLifetimeValue !== null
                  ? `₹${data.analytics.avgCustomerLifetimeValue.toLocaleString('en-IN')}`
                  : 'N/A'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-semibold text-slate-900">Channel Opt-In Reach</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Strictly reflects active explicit guest consent flags (POS orders never grant
                implied opt-in).
              </p>
              <div className="mt-4 h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={channelReachChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="channel" tick={{ fontSize: 12 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="optedIn" fill="#0f172a" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-semibold text-slate-900">
                Data Governance &amp; POS Separation
              </h3>
              <div className="mt-4 space-y-3 text-xs text-slate-700">
                <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
                  <span>Read-Only POS Linked Orders</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {data.analytics.posLinkage.linkedEventsCount}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
                  <span>Anonymous Walk-In Bills (Kept Anonymous)</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {data.analytics.posLinkage.anonymousEventsCount}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
                  <span>Open Private Feedback Items</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {data.analytics.unresolvedFeedbacksCount}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
                  <span>WhatsApp Cloud API</span>
                  <span
                    className={`rounded px-2 py-0.5 font-semibold ${
                      data.providerStatuses.whatsapp.connected
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {data.providerStatuses.whatsapp.status}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <RecentAutoReplyTriggersWidget
            analytics={autoReplyAnalytics}
            loading={loadingAutoReplyAnalytics}
            onRefresh={loadAutoReplyAnalytics}
            onOpenAnalytics={() => setActiveTab('analytics')}
            onOpenSettings={() => setActiveTab('settings')}
          />
        </div>
      )}

      {/* TAB 2: CUSTOMERS + 10-SECTION DETAIL */}
      {activeTab === 'customers' && data && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={custSearch}
                onChange={(e) => setCustSearch(e.target.value)}
                placeholder="Search guest by name, phone, email, or POS customer ref..."
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowAddCustomer((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {showAddCustomer ? 'Close Form' : 'New Guest'}
            </button>
          </div>

          {showAddCustomer && (
            <form
              onSubmit={handleCreateCustomer}
              className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
            >
              <h3 className="text-sm font-semibold text-slate-900">
                Create Consented Guest Profile
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <input
                  required
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                  placeholder="Full Name *"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  value={newCustPhone}
                  onChange={(e) => setNewCustPhone(e.target.value)}
                  placeholder="Mobile (+919876543210)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="email"
                  value={newCustEmail}
                  onChange={(e) => setNewCustEmail(e.target.value)}
                  placeholder="Email (optional)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  value={newCustPosRef}
                  onChange={(e) => setNewCustPosRef(e.target.value)}
                  placeholder="POS Customer Ref ID (optional)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  value={newCustLang}
                  onChange={(e) => setNewCustLang(e.target.value as any)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="en">Preferred: English</option>
                  <option value="ta">Preferred: Tamil (தமிழ்)</option>
                  <option value="bilingual">Preferred: Bilingual</option>
                </select>
                <input
                  value={newCustBirthday}
                  onChange={(e) => setNewCustBirthday(e.target.value)}
                  placeholder="Birthday (YYYY-MM-DD or MM-DD)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <input
                value={newCustTags}
                onChange={(e) => setNewCustTags(e.target.value)}
                placeholder="Tags (comma-separated, e.g. filter-coffee-lover, family-dining)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-xs font-semibold text-slate-700">
                  Explicit Marketing Opt-Ins (Unchecked by default — only check if guest explicitly
                  consented)
                </div>
                <div className="mt-2 flex flex-wrap gap-5 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={newCustWaOpt}
                      onChange={(e) => setNewCustWaOpt(e.target.checked)}
                    />
                    WhatsApp Updates Opt-In
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={newCustSmsOpt}
                      onChange={(e) => setNewCustSmsOpt(e.target.checked)}
                    />
                    SMS Offers Opt-In
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={newCustEmailOpt}
                      onChange={(e) => setNewCustEmailOpt(e.target.checked)}
                    />
                    Email Newsletter Opt-In
                  </label>
                </div>
              </div>
              <button
                type="submit"
                disabled={busy === 'create_cust'}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                {busy === 'create_cust' ? 'Saving...' : 'Save Guest Profile'}
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Customer List */}
            <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-4 py-3 text-xs font-semibold text-slate-700">
                Guests ({filteredCustomers.length})
              </div>
              {filteredCustomers.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No customer records stored yet. Add an authenticated guest or share a Dining QR
                  check-in form.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[620px] overflow-y-auto">
                  {filteredCustomers.map((c) => {
                    const p = prefMap.get(c.id);
                    const l = loyaltyMap.get(c.id);
                    const isSel = selectedCustomer?.id === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setSelectedCustomerId(c.id);
                          setExportedBundle(null);
                        }}
                        className={`w-full px-4 py-3 text-left transition-colors ${
                          isSel ? 'bg-slate-100' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900">
                            {c.fullName}
                          </span>
                          <span className="font-mono text-xs tabular-nums text-slate-600">
                            {l?.pointsBalance || 0} pts
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span>{c.normalizedPhone || c.normalizedEmail || 'No contact'}</span>
                          <span>·</span>
                          <span className="tabular-nums">
                            {c.visitsCount} visits · ₹{Number(c.totalSpend || 0).toFixed(0)}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
                          {c.status === 'erased' ? (
                            <span className="rounded bg-rose-50 px-1.5 py-0.5 font-medium text-rose-700">
                              Erased
                            </span>
                          ) : (
                            <>
                              {p?.doNotContact && (
                                <span className="rounded bg-rose-50 px-1.5 py-0.5 font-medium text-rose-700">
                                  Do Not Contact
                                </span>
                              )}
                              {p?.whatsappOptIn && !p.doNotContact && (
                                <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-700">
                                  WA Opt-In
                                </span>
                              )}
                              {p?.smsOptIn && !p.doNotContact && (
                                <span className="rounded bg-sky-50 px-1.5 py-0.5 font-medium text-sky-700">
                                  SMS Opt-In
                                </span>
                              )}
                              {p?.emailOptIn && !p.doNotContact && (
                                <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-medium text-indigo-700">
                                  Email Opt-In
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 10-Section Customer Profile Detail */}
            <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5">
              {!selectedCustomer || !selectedCustomerDetails ? (
                <div className="py-20 text-center text-sm text-slate-500">
                  Select a guest to inspect their complete 10-section profile, consent history,
                  POS orders, loyalty ledger, and privacy controls.
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                    <div>
                      <h3 className="text-lg font-bold text-slate-900">
                        {selectedCustomer.fullName}
                      </h3>
                      <div className="mt-1 text-xs text-slate-600">
                        {selectedCustomer.normalizedPhone || 'No phone'} ·{' '}
                        {selectedCustomer.normalizedEmail || 'No email'} · Lang:{' '}
                        {selectedCustomer.preferredLanguage.toUpperCase()} · POS Ref:{' '}
                        {selectedCustomer.posCustomerRef || 'Unlinked'}
                      </div>
                    </div>
                    {isOwner && selectedCustomer.status !== 'erased' && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleExportCustomer(selectedCustomer.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Export Data
                        </button>
                        {confirmEraseId === selectedCustomer.id ? (
                          <button
                            type="button"
                            onClick={() => handleEraseCustomer(selectedCustomer.id)}
                            className="inline-flex items-center gap-1 rounded-md bg-rose-700 px-2.5 py-1.5 text-xs font-semibold text-white"
                          >
                            Confirm Erasure
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmEraseId(selectedCustomer.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-rose-300 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Erase PII
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {exportedBundle && (
                    <pre className="max-h-48 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3 text-[11px] text-emerald-300">
                      {exportedBundle}
                    </pre>
                  )}

                  {/* Section 1 & 2: Consent Preferences & History */}
                  <div className="rounded-lg border border-slate-200 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                        2. Marketing Consent &amp; Preferences
                      </span>
                      {canEdit && selectedCustomer.status !== 'erased' && (
                        <button
                          type="button"
                          onClick={() =>
                            handleToggleDnd(
                              selectedCustomer.id,
                              Boolean(selectedCustomerDetails.pref?.doNotContact)
                            )
                          }
                          className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {selectedCustomerDetails.pref?.doNotContact
                            ? 'Clear Do-Not-Contact'
                            : 'Mark Do-Not-Contact'}
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      {(['whatsapp', 'sms', 'email'] as const).map((ch) => {
                        const isOn =
                          ch === 'whatsapp'
                            ? selectedCustomerDetails.pref?.whatsappOptIn
                            : ch === 'sms'
                              ? selectedCustomerDetails.pref?.smsOptIn
                              : selectedCustomerDetails.pref?.emailOptIn;
                        return (
                          <div
                            key={ch}
                            className="flex items-center justify-between rounded border border-slate-200 px-2.5 py-2"
                          >
                            <span className="font-semibold uppercase">{ch}</span>
                            {canEdit && selectedCustomer.status !== 'erased' ? (
                              <button
                                type="button"
                                onClick={() =>
                                  handleToggleConsent(selectedCustomer.id, ch, !isOn)
                                }
                                className={`rounded px-2 py-0.5 font-semibold ${
                                  isOn
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {isOn ? 'Opted In' : 'Off'}
                              </button>
                            ) : (
                              <span>{isOn ? 'Opted In' : 'Off'}</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Consent Audit Entries ({selectedCustomerDetails.consents.length}):{' '}
                      {selectedCustomerDetails.consents
                        .slice(0, 3)
                        .map(
                          (c) =>
                            `${c.channel}:${c.action} (${c.createdAt.slice(0, 10)})`
                        )
                        .join(' · ') || 'None'}
                    </div>
                  </div>

                  {/* Sections 3, 4, 5, 6 */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="font-semibold text-slate-700">
                        3. POS Visit History ({selectedCustomerDetails.events.length})
                      </div>
                      <div className="mt-1 font-mono tabular-nums text-slate-900">
                        {selectedCustomer.visitsCount} visits · Spend ₹
                        {Number(selectedCustomer.totalSpend || 0).toFixed(0)} · AOV ₹
                        {Number(selectedCustomer.avgOrderValue || 0).toFixed(0)}
                      </div>
                      <div className="mt-2 space-y-1 text-[11px] text-slate-500">
                        {selectedCustomerDetails.events.slice(0, 3).map((ev) => (
                          <div key={ev.id}>
                            {ev.eventDate} · #{ev.externalTransactionId} · ₹{ev.totalAmount} (
                            {ev.status})
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="font-semibold text-slate-700">
                        4. Loyalty Account ({selectedCustomerDetails.loyalty?.tier || 'Welcome'})
                      </div>
                      <div className="mt-1 font-mono tabular-nums text-slate-900">
                        Balance: {selectedCustomerDetails.loyalty?.pointsBalance || 0} pts · Earned:{' '}
                        {selectedCustomerDetails.loyalty?.lifetimeEarned || 0}
                      </div>
                      <div className="mt-2 space-y-1 text-[11px] text-slate-500">
                        {selectedCustomerDetails.txs.slice(0, 3).map((t) => (
                          <div key={t.id}>
                            {t.txType}: {t.pointsDelta >= 0 ? `+${t.pointsDelta}` : t.pointsDelta}{' '}
                            pts — {t.reason}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="font-semibold text-slate-700">5. Memberships</div>
                      <div className="mt-1 text-slate-600">
                        {selectedCustomerDetails.memberships
                          .map((m) => `${m.planName} (${m.status} until ${m.endsAt})`)
                          .join(', ') || 'No active membership'}
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="font-semibold text-slate-700">6. Customer Groups</div>
                      <div className="mt-1 text-slate-600">
                        {selectedCustomerDetails.groups.map((g) => g.name).join(', ') ||
                          'No matching segments yet'}
                      </div>
                    </div>
                  </div>

                  {/* Sections 7, 8, 9, 10 */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="font-semibold text-slate-700">
                        7 &amp; 8. Referrals ({selectedCustomerDetails.referrals.length}) &amp;
                        Private Feedback ({selectedCustomerDetails.feedbacks.length})
                      </div>
                      <div className="mt-1 space-y-1 text-[11px] text-slate-600">
                        {selectedCustomerDetails.feedbacks.slice(0, 2).map((f) => (
                          <div key={f.id}>
                            {f.rating}★ ({f.category}): {f.comment.slice(0, 80)}
                          </div>
                        ))}
                        {selectedCustomerDetails.referrals.slice(0, 2).map((r) => (
                          <div key={r.id}>
                            Referral {r.referralCode} — {r.status}
                          </div>
                        ))}
                        {selectedCustomerDetails.feedbacks.length === 0 &&
                          selectedCustomerDetails.referrals.length === 0 && <span>None recorded.</span>}
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="font-semibold text-slate-700">
                        9 &amp; 10. Communications ({selectedCustomerDetails.messages.length}) &amp;
                        Timeline ({selectedCustomerDetails.activities.length})
                      </div>
                      <div className="mt-1 max-h-28 overflow-y-auto space-y-1 text-[11px] text-slate-600">
                        {selectedCustomerDetails.activities.slice(0, 5).map((a) => (
                          <div key={a.id}>
                            {a.createdAt.slice(0, 10)} · {a.summary}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: CUSTOMER GROUPS */}
      {activeTab === 'groups' && data && (
        <div className="space-y-5">
          {canEdit && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction(
                  'create_group',
                  async () => {
                    await apiRequest(`/api/v1/restaurants/${restaurantId}/crm/segments`, {
                      method: 'POST',
                      body: JSON.stringify({
                        name: newGroupName,
                        segmentType: newGroupType,
                        rules:
                          newGroupType === 'custom_dynamic'
                            ? {
                                ...(newGroupMinVisits ? { minVisits: Number(newGroupMinVisits) } : {}),
                                ...(newGroupMinSpend ? { minSpend: Number(newGroupMinSpend) } : {}),
                              }
                            : {},
                      }),
                    });
                    setNewGroupName('');
                  },
                  'Customer group saved.'
                );
              }}
              className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 gap-3 sm:grid-cols-5 items-end"
            >
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  New Group Name
                </label>
                <input
                  required
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="e.g. Weekend Filter Coffee Regulars"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Type</label>
                <select
                  value={newGroupType}
                  onChange={(e) => setNewGroupType(e.target.value as any)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="custom_dynamic">Dynamic Rule</option>
                  <option value="manual">Manual List</option>
                </select>
              </div>
              {newGroupType === 'custom_dynamic' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Min Visits / Spend
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      value={newGroupMinVisits}
                      onChange={(e) => setNewGroupMinVisits(e.target.value)}
                      placeholder="Visits"
                      className="w-1/2 rounded-lg border border-slate-300 px-2 py-2 text-sm"
                    />
                    <input
                      type="number"
                      value={newGroupMinSpend}
                      onChange={(e) => setNewGroupMinSpend(e.target.value)}
                      placeholder="₹ Spend"
                      className="w-1/2 rounded-lg border border-slate-300 px-2 py-2 text-sm"
                    />
                  </div>
                </div>
              )}
              <button
                type="submit"
                className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
              >
                Create Group
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {data.segments.map((seg) => (
              <div key={seg.id} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{seg.name}</div>
                    <div className="text-[11px] text-slate-500">
                      {seg.segmentType === 'manual'
                        ? 'Manual Segment'
                        : seg.segmentType === 'system_dynamic'
                          ? 'Default Dynamic'
                          : 'Custom Dynamic'}
                    </div>
                  </div>
                  <div className="font-mono text-lg font-bold tabular-nums text-slate-900">
                    {seg.memberCount}
                  </div>
                </div>
                {seg.description && (
                  <p className="mt-2 text-xs text-slate-600">{seg.description}</p>
                )}
                {seg.segmentType === 'manual' && canEdit && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedGroupId(selectedGroupId === seg.id ? null : seg.id)
                    }
                    className="mt-3 text-xs font-semibold text-slate-700 underline"
                  >
                    Manage Manual Members
                  </button>
                )}
                {selectedGroupId === seg.id && (
                  <div className="mt-3 space-y-1 border-t border-slate-100 pt-2 max-h-40 overflow-y-auto">
                    {data.customers
                      .filter((c) => c.status === 'active')
                      .map((c) => {
                        const inSeg = Boolean(seg.memberCustomerIds?.includes(c.id));
                        return (
                          <div key={c.id} className="flex items-center justify-between text-xs">
                            <span>{c.fullName}</span>
                            <button
                              type="button"
                              onClick={() =>
                                runAction(`seg_mem_${seg.id}_${c.id}`, async () => {
                                  await apiRequest(
                                    `/api/v1/restaurants/${restaurantId}/crm/segments/${seg.id}/members`,
                                    {
                                      method: 'POST',
                                      body: JSON.stringify({
                                        customerId: c.id,
                                        action: inSeg ? 'remove' : 'add',
                                      }),
                                    }
                                  );
                                })
                              }
                              className="text-slate-700 font-semibold"
                            >
                              {inSeg ? 'Remove' : 'Add'}
                            </button>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: LOYALTY */}
      {activeTab === 'loyalty' && data && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5 space-y-5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction(
                  'loyalty_earn',
                  async () => {
                    await apiRequest(`/api/v1/restaurants/${restaurantId}/crm/loyalty/earn`, {
                      method: 'POST',
                      body: JSON.stringify({
                        customerId: Number(loyaltyCustId),
                        points: Number(loyaltyPoints),
                        reason: loyaltyReason,
                        expiresAt: loyaltyExpiry || null,
                      }),
                    });
                  },
                  'Points credited to append-only loyalty ledger.'
                );
              }}
              className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
            >
              <h3 className="text-sm font-semibold text-slate-900">
                Credit Loyalty Points (Append-Only Ledger)
              </h3>
              <select
                required
                value={loyaltyCustId}
                onChange={(e) => setLoyaltyCustId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Select guest...</option>
                {data.customers
                  .filter((c) => c.status === 'active')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} ({loyaltyMap.get(c.id)?.pointsBalance || 0} pts)
                    </option>
                  ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  required
                  value={loyaltyPoints}
                  onChange={(e) => setLoyaltyPoints(e.target.value)}
                  placeholder="Points"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  value={loyaltyExpiry}
                  onChange={(e) => setLoyaltyExpiry(e.target.value)}
                  placeholder="Expiry YYYY-MM-DD (opt)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <input
                required
                value={loyaltyReason}
                onChange={(e) => setLoyaltyReason(e.target.value)}
                placeholder="Reason (e.g. Verified dine-in bill)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
                >
                  Credit Points
                </button>
                {canEdit && loyaltyCustId && (
                  <button
                    type="button"
                    onClick={() =>
                      runAction(
                        'loyalty_redeem',
                        async () => {
                          await apiRequest(
                            `/api/v1/restaurants/${restaurantId}/crm/loyalty/redeem`,
                            {
                              method: 'POST',
                              body: JSON.stringify({
                                customerId: Number(loyaltyCustId),
                                points: Number(loyaltyPoints),
                                reason: loyaltyReason || 'Counter reward redemption',
                              }),
                            }
                          );
                        },
                        'Loyalty points redeemed cleanly.'
                      )
                    }
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700"
                  >
                    Redeem Points
                  </button>
                )}
              </div>
            </form>

            {canEdit && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runAction(
                    'add_reward',
                    async () => {
                      await apiRequest(`/api/v1/restaurants/${restaurantId}/crm/rewards`, {
                        method: 'POST',
                        body: JSON.stringify({
                          title: newRewardTitle,
                          tamilTitle: newRewardTamil,
                          pointsCost: Number(newRewardCost),
                        }),
                      });
                      setNewRewardTitle('');
                      setNewRewardTamil('');
                    },
                    'Reward added to catalogue.'
                  );
                }}
                className="rounded-xl border border-slate-200 bg-white p-4 space-y-2"
              >
                <h3 className="text-sm font-semibold text-slate-900">Rewards Catalogue</h3>
                {data.rewards.map((rw) => (
                  <div
                    key={rw.id}
                    className="flex items-center justify-between rounded border border-slate-200 px-3 py-2 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">{rw.title}</div>
                      {rw.tamilTitle && <div className="text-slate-500">{rw.tamilTitle}</div>}
                    </div>
                    <span className="font-mono font-bold tabular-nums">{rw.pointsCost} pts</span>
                  </div>
                ))}
                <div className="grid grid-cols-3 gap-2 pt-2">
                  <input
                    required
                    value={newRewardTitle}
                    onChange={(e) => setNewRewardTitle(e.target.value)}
                    placeholder="Reward Title"
                    className="col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    required
                    value={newRewardCost}
                    onChange={(e) => setNewRewardCost(e.target.value)}
                    placeholder="Pts"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
                >
                  Add Reward
                </button>
              </form>
            )}
          </div>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">
              Immutable Loyalty Ledger ({data.loyaltyTransactions.length})
            </h3>
            {data.loyaltyTransactions.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                No loyalty transactions recorded yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto text-xs">
                {data.loyaltyTransactions.map((tx) => {
                  const cust = customerMap.get(tx.customerId);
                  return (
                    <div key={tx.id} className="flex items-center justify-between py-2.5">
                      <div>
                        <span className="font-semibold text-slate-900">
                          {cust?.fullName || `Guest #${tx.customerId}`}
                        </span>{' '}
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] uppercase">
                          {tx.txType}
                        </span>
                        <div className="text-slate-500 mt-0.5">{tx.reason}</div>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <div
                          className={
                            tx.pointsDelta >= 0 ? 'text-emerald-700 font-bold' : 'text-rose-700 font-bold'
                          }
                        >
                          {tx.pointsDelta >= 0 ? `+${tx.pointsDelta}` : tx.pointsDelta}
                        </div>
                        <div className="text-[11px] text-slate-500">Bal {tx.balanceAfter}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: MEMBERSHIPS */}
      {activeTab === 'memberships' && data && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {canEdit && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction(
                  'create_plan',
                  async () => {
                    await apiRequest(`/api/v1/restaurants/${restaurantId}/crm/memberships/plans`, {
                      method: 'POST',
                      body: JSON.stringify({
                        name: planName,
                        price: Number(planPrice),
                        durationDays: Number(planDays),
                        benefits: planBenefits.split(',').map((s) => s.trim()).filter(Boolean),
                      }),
                    });
                    setPlanName('');
                  },
                  'Membership plan created.'
                );
              }}
              className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
            >
              <h3 className="text-sm font-semibold text-slate-900">Create Dining Membership Plan</h3>
              <input
                required
                value={planName}
                onChange={(e) => setPlanName(e.target.value)}
                placeholder="Plan Name (e.g. Paanagam Tiffin Club)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  value={planPrice}
                  onChange={(e) => setPlanPrice(e.target.value)}
                  placeholder="Price (₹)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  value={planDays}
                  onChange={(e) => setPlanDays(e.target.value)}
                  placeholder="Duration (days)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <input
                value={planBenefits}
                onChange={(e) => setPlanBenefits(e.target.value)}
                placeholder="Benefits (comma-separated)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
              >
                Save Plan
              </button>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Assign Membership ({data.membershipPlans.length} Plans ·{' '}
              {data.customerMemberships.length} Subscriptions)
            </h3>
            {canEdit && (
              <div className="flex flex-wrap gap-2">
                <select
                  value={assignCustId}
                  onChange={(e) => setAssignCustId(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                >
                  <option value="">Select guest...</option>
                  {data.customers
                    .filter((c) => c.status === 'active')
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName}
                      </option>
                    ))}
                </select>
                <select
                  value={assignPlanId}
                  onChange={(e) => setAssignPlanId(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                >
                  <option value="">Select plan...</option>
                  {data.membershipPlans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (₹{p.price})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!assignCustId || !assignPlanId}
                  onClick={() =>
                    runAction(
                      'assign_plan',
                      async () => {
                        await apiRequest(
                          `/api/v1/restaurants/${restaurantId}/crm/memberships/assign`,
                          {
                            method: 'POST',
                            body: JSON.stringify({
                              customerId: Number(assignCustId),
                              planId: Number(assignPlanId),
                            }),
                          }
                        );
                      },
                      'Guest enrolled in membership plan.'
                    )
                  }
                  className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  Enroll
                </button>
              </div>
            )}
            <div className="divide-y divide-slate-100 text-xs">
              {data.customerMemberships.map((m) => (
                <div key={m.id} className="flex justify-between py-2">
                  <span>
                    {customerMap.get(m.customerId)?.fullName || `Guest #${m.customerId}`} —{' '}
                    <strong>{m.planName}</strong>
                  </span>
                  <span className="font-mono text-slate-600">
                    {m.status} · Ends {m.endsAt}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: CRM CAMPAIGNS */}
      {activeTab === 'campaigns' && data && (
        <div className="space-y-6">
          {canEdit && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction(
                  'create_camp',
                  async () => {
                    await apiRequest(`/api/v1/restaurants/${restaurantId}/crm/campaigns`, {
                      method: 'POST',
                      body: JSON.stringify({
                        name: campName,
                        channel: campChannel,
                        segmentId: campSegId ? Number(campSegId) : null,
                        language: campLang,
                        messageBody: campBody,
                      }),
                    });
                    setCampName('');
                    setCampBody('');
                  },
                  'Campaign queued for mandatory owner approval.'
                );
              }}
              className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  Create Consented Retention Campaign (Owner Approval Required Before Send)
                </h3>
                <span className="text-xs text-slate-500">
                  WhatsApp: {data.providerStatuses.whatsapp.status} · SMS:{' '}
                  {data.providerStatuses.sms.status} · Email: {data.providerStatuses.email.status}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <input
                  required
                  value={campName}
                  onChange={(e) => setCampName(e.target.value)}
                  placeholder="Campaign Name"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  value={campChannel}
                  onChange={(e) => setCampChannel(e.target.value as any)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="whatsapp">WhatsApp</option>
                  <option value="sms">SMS</option>
                  <option value="email">Email</option>
                </select>
                <select
                  value={campSegId}
                  onChange={(e) => setCampSegId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">All Consented Guests</option>
                  {data.segments.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.memberCount})
                    </option>
                  ))}
                </select>
                <select
                  value={campLang}
                  onChange={(e) => setCampLang(e.target.value as any)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="bilingual">Tamil + English</option>
                  <option value="en">English</option>
                  <option value="ta">Tamil</option>
                </select>
              </div>
              <textarea
                required
                rows={3}
                value={campBody}
                onChange={(e) => setCampBody(e.target.value)}
                placeholder="Write authentic restaurant message (sent strictly to active consented opt-ins)..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
              >
                Save Draft for Owner Approval
              </button>
            </form>
          )}

          <div className="space-y-3">
            {data.campaigns.map((camp) => (
              <div key={camp.id} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      {camp.name}{' '}
                      <span className="font-mono text-xs text-slate-500">
                        v{camp.version} · {camp.channel.toUpperCase()}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-600">
                      Status: <strong>{camp.status}</strong> · Eligible Consented Audience:{' '}
                      <span className="font-mono">{camp.eligibleCount}</span> · Sent:{' '}
                      <span className="font-mono">{camp.sentCount}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCampId(editingCampId === camp.id ? null : camp.id);
                          setEditingCampBody(camp.messageBody);
                        }}
                        className="rounded border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700"
                      >
                        Edit Copy
                      </button>
                    )}
                    {isOwner && camp.status !== 'approved' && camp.status !== 'sent' && (
                      <button
                        type="button"
                        onClick={() =>
                          runAction(
                            `app_camp_${camp.id}`,
                            async () => {
                              await apiRequest(
                                `/api/v1/restaurants/${restaurantId}/crm/campaigns/${camp.id}/approval`,
                                {
                                  method: 'POST',
                                  body: JSON.stringify({ decision: 'approve' }),
                                }
                              );
                            },
                            `Approved campaign v${camp.version}.`
                          )
                        }
                        className="rounded bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white"
                      >
                        Approve v{camp.version}
                      </button>
                    )}
                    {isOwner &&
                      camp.status === 'approved' &&
                      camp.approvedVersion === camp.version && (
                        <button
                          type="button"
                          onClick={() =>
                            runAction(
                              `send_camp_${camp.id}`,
                              async () => {
                                await apiRequest(
                                  `/api/v1/restaurants/${restaurantId}/crm/campaigns/${camp.id}/send`,
                                  { method: 'POST' }
                                );
                              },
                              'Campaign delivery executed with live consent verification.'
                            )
                          }
                          className="inline-flex items-center gap-1 rounded bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white"
                        >
                          <Send className="h-3 w-3" />
                          Send Now
                        </button>
                      )}
                  </div>
                </div>
                {editingCampId === camp.id ? (
                  <div className="mt-3 space-y-2">
                    <textarea
                      rows={2}
                      value={editingCampBody}
                      onChange={(e) => setEditingCampBody(e.target.value)}
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        runAction(
                          `save_camp_${camp.id}`,
                          async () => {
                            await apiRequest(
                              `/api/v1/restaurants/${restaurantId}/crm/campaigns/${camp.id}`,
                              {
                                method: 'PATCH',
                                body: JSON.stringify({ messageBody: editingCampBody }),
                              }
                            );
                            setEditingCampId(null);
                          },
                          'Campaign edited (prior approval automatically invalidated).'
                        )
                      }
                      className="rounded bg-slate-900 px-3 py-1 text-xs font-semibold text-white"
                    >
                      Save Edit (Re-Approval Required)
                    </button>
                  </div>
                ) : (
                  <p className="mt-2 rounded bg-slate-50 p-2.5 text-xs text-slate-700">
                    {camp.messageBody}
                  </p>
                )}
                {camp.lastSendError && (
                  <p className="mt-2 text-xs text-rose-700">{camp.lastSendError}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 7: CUSTOMER JOURNEYS */}
      {activeTab === 'journeys' && data && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Customer Journeys (Prepares Recommendations Only — Zero Auto-Send)
              </h3>
              <p className="text-xs text-slate-500">
                Evaluates guest lifecycle triggers and stages explicit owner-approval
                recommendations.
              </p>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={() =>
                  runAction(
                    'eval_journeys',
                    async () => {
                      await apiRequest(
                        `/api/v1/restaurants/${restaurantId}/crm/journeys/evaluate`,
                        { method: 'POST' }
                      );
                    },
                    'Journey triggers evaluated and queued for owner review.'
                  )
                }
                className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
              >
                Evaluate Active Triggers
              </button>
            )}
          </div>

          {canEdit && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction(
                  'create_journey',
                  async () => {
                    await apiRequest(`/api/v1/restaurants/${restaurantId}/crm/journeys`, {
                      method: 'POST',
                      body: JSON.stringify({
                        name: jName,
                        triggerType: jTrigger,
                        channel: jChannel,
                        templateCopy: jCopy,
                      }),
                    });
                    setJName('');
                  },
                  'Customer journey rule saved (owner approval enforced).'
                );
              }}
              className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <input
                  required
                  value={jName}
                  onChange={(e) => setJName(e.target.value)}
                  placeholder="Journey Name (e.g. 30-Day Win-Back)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  value={jTrigger}
                  onChange={(e) => setJTrigger(e.target.value as any)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="winback_30d">Inactive 30+ Days</option>
                  <option value="new_signup">New QR Sign-up Welcome</option>
                  <option value="loyal_milestone">5+ Visits Milestone</option>
                  <option value="birthday">Birthday Month</option>
                </select>
                <select
                  value={jChannel}
                  onChange={(e) => setJChannel(e.target.value as any)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="whatsapp">WhatsApp</option>
                  <option value="sms">SMS</option>
                  <option value="email">Email</option>
                </select>
              </div>
              <input
                required
                value={jCopy}
                onChange={(e) => setJCopy(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-800"
              >
                Add Journey Trigger
              </button>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600 mb-3">
              Prepared Recommendations Queue ({data.journeyExecutions.length})
            </h4>
            <div className="divide-y divide-slate-100 text-xs">
              {data.journeyExecutions.map((ex) => (
                <div key={ex.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {customerMap.get(ex.customerId)?.fullName || `Guest #${ex.customerId}`} ·{' '}
                      <span className="uppercase">{ex.status}</span>
                    </div>
                    <div className="text-slate-600">{ex.recommendedMessage}</div>
                  </div>
                  {isOwner && ex.status === 'awaiting_owner_approval' && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          runAction(`j_app_${ex.id}`, async () => {
                            await apiRequest(
                              `/api/v1/restaurants/${restaurantId}/crm/journey-executions/${ex.id}/decision`,
                              { method: 'POST', body: JSON.stringify({ decision: 'approve' }) }
                            );
                          })
                        }
                        className="rounded bg-emerald-700 px-2.5 py-1 text-white font-semibold"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          runAction(`j_dis_${ex.id}`, async () => {
                            await apiRequest(
                              `/api/v1/restaurants/${restaurantId}/crm/journey-executions/${ex.id}/decision`,
                              { method: 'POST', body: JSON.stringify({ decision: 'dismiss' }) }
                            );
                          })
                        }
                        className="rounded border border-slate-300 px-2.5 py-1 text-slate-700 font-semibold"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 8: QR ACQUISITION */}
      {activeTab === 'qr' && data && (
        <div className="space-y-6">
          {canEdit && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction(
                  'create_qr',
                  async () => {
                    await apiRequest(`/api/v1/restaurants/${restaurantId}/crm/qr-forms`, {
                      method: 'POST',
                      body: JSON.stringify({
                        title: qrTitle,
                        formType: qrType,
                        locationName: qrLocation || null,
                      }),
                    });
                    setQrTitle('');
                  },
                  'Signed QR capture portal created.'
                );
              }}
              className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 gap-3 sm:grid-cols-4 items-end"
            >
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  QR Table / Counter Form Title
                </label>
                <input
                  required
                  value={qrTitle}
                  onChange={(e) => setQrTitle(e.target.value)}
                  placeholder="e.g. Anna Nagar Table Tent — Filter Coffee Club"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <select
                value={qrType}
                onChange={(e) => setQrType(e.target.value as any)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="customer_signup">Guest Check-In &amp; Opt-In</option>
                <option value="loyalty_join">Loyalty Club Join</option>
                <option value="feedback">Private Dining Feedback</option>
              </select>
              <button
                type="submit"
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
              >
                Create QR Link
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {data.qrForms.map((f) => (
              <div key={f.id} className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-bold text-slate-900">{f.title}</div>
                  <span className="font-mono text-xs text-slate-600">
                    {f.submissionsCount} scans/submits
                  </span>
                </div>
                <div className="text-xs text-slate-500">
                  Type: {f.formType} · Policy: {f.policyVersion}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      const full = `${window.location.origin}/${f.publicUrl || ''}`;
                      navigator.clipboard?.writeText(full);
                      setNotice('Copied signed QR form URL.');
                    }}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700"
                  >
                    <Copy className="h-3 w-3" />
                    Copy Mobile URL
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewQrForm(previewQrForm?.id === f.id ? null : f)}
                    className="inline-flex items-center gap-1 rounded bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white"
                  >
                    <QrCode className="h-3 w-3" />
                    {previewQrForm?.id === f.id ? 'Hide Kiosk Preview' : 'Open Kiosk Preview'}
                  </button>
                </div>
              </div>
            ))}
          </div>

          {previewQrForm && (
            <div className="rounded-xl border border-slate-300 bg-slate-50 p-4">
              <PublicQrPortalView
                restaurantId={restaurantId}
                formId={previewQrForm.id}
                sig={previewQrForm.signature || ''}
                embeddedFormMeta={{
                  restaurantName: workspace.restaurant.name,
                  title: previewQrForm.title,
                  formType: previewQrForm.formType,
                  policyVersion: previewQrForm.policyVersion,
                }}
                onSubmitted={() => {
                  loadCrm();
                }}
              />
            </div>
          )}
        </div>
      )}

      {/* TAB 9: REFERRALS */}
      {activeTab === 'referrals' && data && (
        <div className="space-y-5">
          {canEdit && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction(
                  'add_ref',
                  async () => {
                    await apiRequest(`/api/v1/restaurants/${restaurantId}/crm/referrals`, {
                      method: 'POST',
                      body: JSON.stringify({
                        referrerCustomerId: Number(referrerId),
                        referredCustomerId: Number(referredId),
                        referralCode: refCode || undefined,
                      }),
                    });
                  },
                  'Referral recorded cleanly.'
                );
              }}
              className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 gap-3 sm:grid-cols-4 items-end"
            >
              <select
                required
                value={referrerId}
                onChange={(e) => setReferrerId(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Referrer Guest...</option>
                {data.customers
                  .filter((c) => c.status === 'active')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName}
                    </option>
                  ))}
              </select>
              <select
                required
                value={referredId}
                onChange={(e) => setReferredId(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Referred Guest...</option>
                {data.customers
                  .filter((c) => c.status === 'active')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName}
                    </option>
                  ))}
              </select>
              <input
                value={refCode}
                onChange={(e) => setRefCode(e.target.value)}
                placeholder="Referral Code (optional)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
              >
                Log Referral
              </button>
            </form>
          )}
          <div className="rounded-xl border border-slate-200 bg-white p-4 divide-y divide-slate-100 text-xs">
            {data.referrals.map((r) => (
              <div key={r.id} className="flex items-center justify-between py-2.5">
                <div>
                  <strong>{customerMap.get(r.referrerCustomerId)?.fullName || r.referrerCustomerId}</strong>{' '}
                  referred{' '}
                  <strong>{customerMap.get(r.referredCustomerId)?.fullName || r.referredCustomerId}</strong>{' '}
                  ({r.referralCode}) · {r.status}
                </div>
                {canEdit && r.status !== 'rewarded' && (
                  <button
                    type="button"
                    onClick={() =>
                      runAction(
                        `rew_ref_${r.id}`,
                        async () => {
                          await apiRequest(
                            `/api/v1/restaurants/${restaurantId}/crm/referrals/${r.id}/reward`,
                            { method: 'POST' }
                          );
                        },
                        'Referral bonus credited to both ledger accounts.'
                      )
                    }
                    className="rounded bg-emerald-700 px-2.5 py-1 text-white font-semibold"
                  >
                    Credit Referral Bonus
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 10: PRIVATE FEEDBACK */}
      {activeTab === 'feedback' && data && (
        <div className="space-y-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction(
                'log_fb',
                async () => {
                  await apiRequest(`/api/v1/restaurants/${restaurantId}/crm/feedback`, {
                    method: 'POST',
                    body: JSON.stringify({
                      guestName: fbGuestName,
                      rating: fbRating,
                      category: fbCat,
                      comment: fbComment,
                      source: 'kiosk',
                    }),
                  });
                  setFbGuestName('');
                  setFbComment('');
                },
                'Private feedback stored separately from public platform reviews.'
              );
            }}
            className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900">
              Private Feedback Desk (Separate From Public Reviews)
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                required
                value={fbGuestName}
                onChange={(e) => setFbGuestName(e.target.value)}
                placeholder="Guest Name"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                value={fbRating}
                onChange={(e) => setFbRating(Number(e.target.value))}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {n} Stars
                  </option>
                ))}
              </select>
              <input
                value={fbCat}
                onChange={(e) => setFbCat(e.target.value)}
                placeholder="Topic (Food / Service / Waiting Time)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <textarea
              required
              rows={2}
              value={fbComment}
              onChange={(e) => setFbComment(e.target.value)}
              placeholder="Private guest note..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
            >
              Log Private Feedback
            </button>
          </form>

          <div className="space-y-2">
            {data.feedbacks.map((fb) => (
              <div
                key={fb.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-4 text-xs"
              >
                <div>
                  <div className="font-semibold text-slate-900">
                    {fb.guestName} · {fb.rating}★ ({fb.category}) · {fb.resolutionStatus}
                  </div>
                  <p className="mt-1 text-slate-600">{fb.comment}</p>
                </div>
                {canEdit && (
                  <div className="flex gap-2">
                    {fb.resolutionStatus !== 'resolved' && (
                      <button
                        type="button"
                        onClick={() =>
                          runAction(`res_fb_${fb.id}`, async () => {
                            await apiRequest(
                              `/api/v1/restaurants/${restaurantId}/crm/feedback/${fb.id}`,
                              {
                                method: 'PATCH',
                                body: JSON.stringify({ resolutionStatus: 'resolved' }),
                              }
                            );
                          })
                        }
                        className="rounded border border-slate-300 px-2.5 py-1 font-semibold text-slate-700"
                      >
                        Mark Resolved
                      </button>
                    )}
                    {!fb.linkedReviewId && (
                      <button
                        type="button"
                        onClick={() =>
                          runAction(
                            `link_fb_${fb.id}`,
                            async () => {
                              await apiRequest(
                                `/api/v1/restaurants/${restaurantId}/crm/feedback/${fb.id}`,
                                {
                                  method: 'PATCH',
                                  body: JSON.stringify({ promoteToReviewsInbox: true }),
                                }
                              );
                            },
                            'Linked into Reviews Intelligence Inbox.'
                          )
                        }
                        className="rounded bg-slate-900 px-2.5 py-1 font-semibold text-white"
                      >
                        Link to Reviews Inbox
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 11: COMMUNICATIONS LOG */}
      {activeTab === 'communications' && data && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Communication &amp; Consent Enforcement Ledger ({data.messages.length})
          </h3>
          {data.messages.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              No outbound CRM campaign messages have been executed yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {data.messages.map((m) => (
                <div key={m.id} className="flex justify-between py-2.5">
                  <div>
                    <span className="font-semibold">
                      {customerMap.get(m.customerId)?.fullName || `Guest #${m.customerId}`}
                    </span>{' '}
                    · {m.channel.toUpperCase()} · <strong>{m.status}</strong>
                    {m.errorMessage && <div className="text-rose-700">{m.errorMessage}</div>}
                  </div>
                  <div className="text-slate-500 font-mono">{m.createdAt.slice(0, 16)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 12: CRM ANALYTICS */}
      {activeTab === 'analytics' && data && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 text-xs">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-slate-500">Total Verified Guest Spend</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                ₹{data.analytics.totalCustomerSpend.toLocaleString('en-IN')}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-slate-500">Loyalty Redemption Rate</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {data.analytics.loyalty.redemptionRatePct !== null
                  ? `${data.analytics.loyalty.redemptionRatePct}%`
                  : 'N/A'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-slate-500">Average Private Feedback Rating</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {data.analytics.avgFeedbackRating !== null
                  ? `${data.analytics.avgFeedbackRating} ★`
                  : 'N/A'}
              </div>
            </div>
          </div>

          {/* Anonymized AI CRM Intelligence Panel */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-blue-700" />
                  <span>AI CRM Retention &amp; CLV Intelligence (Central AI Gateway)</span>
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Analyses anonymized guest cohorts, loyalty redemption, and scrubbed feedback themes with zero customer PII sent to AI models.
                </p>
              </div>
              {canEdit && (
                <button
                  type="button"
                  disabled={loadingCrmInsights}
                  onClick={handleGenerateCrmInsights}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{loadingCrmInsights ? 'Analysing CRM Data...' : 'Generate AI CRM Insights'}</span>
                </button>
              )}
            </div>

            {crmAiInsights ? (
              <div className="space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
                  <span>
                    Provider: {crmAiInsights.provider.toUpperCase()} · {crmAiInsights.model}
                    {crmAiInsights.fallbackTriggered ? ' · Fallback Used' : ''}
                  </span>
                  <span>Owner Approval Required for All Recommended Campaigns</span>
                </div>

                <p className="p-3 rounded-md bg-slate-50 border border-slate-200 text-slate-800 leading-relaxed">
                  {crmAiInsights.executiveSummary}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="border border-slate-200 rounded-md p-3 space-y-1.5">
                    <h4 className="font-semibold text-slate-900">Churn Risks</h4>
                    <ul className="space-y-1 text-slate-600 list-disc pl-4">
                      {crmAiInsights.churnRisks.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="border border-slate-200 rounded-md p-3 space-y-1.5">
                    <h4 className="font-semibold text-slate-900">Repeat Visit Drivers</h4>
                    <ul className="space-y-1 text-slate-600 list-disc pl-4">
                      {crmAiInsights.repeatVisitDrivers.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="border border-slate-200 rounded-md p-3 space-y-1.5">
                    <h4 className="font-semibold text-slate-900">CLV Growth Opportunities</h4>
                    <ul className="space-y-1 text-slate-600 list-disc pl-4">
                      {crmAiInsights.clvOpportunities.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                {crmAiInsights.recommendedCampaigns.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="font-semibold text-slate-900">
                      Recommended Draft Campaigns (Consent &amp; Owner Approval Required)
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {crmAiInsights.recommendedCampaigns.map((camp, idx) => (
                        <div key={idx} className="border border-slate-200 rounded-md p-3 space-y-1 bg-slate-50/60">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">{camp.title}</span>
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-900">
                              Owner Approval Draft
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 font-mono">
                            {camp.channel} · Target: {camp.targetSegment}
                          </p>
                          {camp.tamilHook && <p className="text-slate-800">{camp.tamilHook}</p>}
                          <p className="text-slate-700">{camp.englishMessage}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Click &ldquo;Generate AI CRM Insights&rdquo; to synthesise churn risks, loyalty opportunities, and consent-compliant draft campaigns from verified CRM metrics.
              </p>
            )}
          </div>

          <WhatsAppAutoReplyAnalyticsSection
            analytics={autoReplyAnalytics}
            loading={loadingAutoReplyAnalytics}
            onRefresh={loadAutoReplyAnalytics}
            onOpenSettings={() => setActiveTab('settings')}
          />
        </div>
      )}

      {/* TAB 13: CRM SETTINGS, POS SYNC & AUTHORIZED IMPORT */}
      {activeTab === 'settings' && data && (
        <div className="space-y-6">
          <WhatsAppAutoRepliesConfigCard
            restaurantId={restaurantId}
            restaurantName={workspace.restaurant.name}
            canManage={canEdit}
          />

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Read-Only Paanagam POS Customer Activity Sync
            </h3>
            <p className="text-xs text-slate-600">
              Links confirmed POS bills strictly by verified Customer Ref ID. Anonymous POS
              transactions remain anonymous and never fabricate CRM profiles or marketing opt-ins.
            </p>
            <div className="flex flex-wrap gap-2">
              {canEdit && (
                <button
                  type="button"
                  onClick={handlePosSync}
                  disabled={busy === 'pos_sync'}
                  className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
                >
                  {busy === 'pos_sync' ? 'Syncing...' : 'Sync Verified POS Transactions'}
                </button>
              )}
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('pos')}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700"
                >
                  Configure Read-Only POS Integration
                </button>
              )}
            </div>
          </div>

          {canEdit && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction(
                  'import_cust',
                  async () => {
                    const parsed = JSON.parse(importJsonText);
                    await apiRequest(`/api/v1/restaurants/${restaurantId}/crm/customers/import`, {
                      method: 'POST',
                      body: JSON.stringify({
                        customers: Array.isArray(parsed) ? parsed : parsed.customers || [],
                      }),
                    });
                    setImportJsonText('');
                  },
                  'Authorized customer import completed with deduplication audit.'
                );
              }}
              className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
            >
              <h3 className="text-sm font-semibold text-slate-900">
                Authorized Customer Import (JSON Array)
              </h3>
              <textarea
                rows={4}
                value={importJsonText}
                onChange={(e) => setImportJsonText(e.target.value)}
                placeholder='[{"fullName":"Karthik","phone":"+919876543210","whatsappOptIn":true,"consentSource":"paper_loyalty_card"}]'
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
              />
              <button
                type="submit"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800"
              >
                Import Verified Records
              </button>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">
              CRM Sync, Import, Export &amp; Erasure Audit Ledger ({data.importAudits.length})
            </h3>
            <div className="divide-y divide-slate-100 text-xs">
              {data.importAudits.map((a) => (
                <div key={a.id} className="flex justify-between py-2">
                  <span>
                    <strong className="uppercase">{a.operationType}</strong> — {a.details}
                  </span>
                  <span className="font-mono text-slate-500">{a.createdAt.slice(0, 16)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// =========================================================================
// PUBLIC BILINGUAL MOBILE QR GUEST CHECK-IN & FEEDBACK PORTAL (?qr=1)
// =========================================================================

export function PublicQrPortalView({
  restaurantId,
  formId,
  sig,
  embeddedFormMeta,
  onSubmitted,
}: {
  restaurantId: number;
  formId: number;
  sig: string;
  embeddedFormMeta?: {
    restaurantName: string;
    title: string;
    formType: 'customer_signup' | 'feedback' | 'loyalty_join';
    policyVersion: string;
  };
  onSubmitted?: () => void;
}) {
  const [lang, setLang] = useState<'en' | 'ta'>('en');
  const [meta, setMeta] = useState(
    embeddedFormMeta || {
      restaurantName: 'Paanagam Dining',
      title: 'Guest Check-In & Feedback',
      formType: 'customer_signup' as const,
      policyVersion: '2026-11-v1',
    }
  );
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [rating, setRating] = useState(5);
  const [category, setCategory] = useState('Food');
  const [comment, setComment] = useState('');
  // Unchecked by default per non-negotiable consent governance
  const [whatsappOptIn, setWhatsappOptIn] = useState(false);
  const [smsOptIn, setSmsOptIn] = useState(false);
  const [emailOptIn, setEmailOptIn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (embeddedFormMeta) return;
    fetch(`/api/v1/public/qr/${restaurantId}/${formId}?sig=${encodeURIComponent(sig)}`)
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!ok) throw new Error(j.error || 'Invalid QR link.');
        setMeta(j);
      })
      .catch((e) => setError(e.message));
  }, [restaurantId, formId, sig, embeddedFormMeta]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/public/qr/${restaurantId}/${formId}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sig,
          formType: meta.formType,
          fullName,
          phone: phone || null,
          email: email || null,
          preferredLanguage: lang,
          whatsappOptIn,
          smsOptIn,
          emailOptIn,
          rating: meta.formType === 'feedback' ? rating : undefined,
          category: meta.formType === 'feedback' ? category : undefined,
          comment: meta.formType === 'feedback' ? comment : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Submission failed.');
      setSuccessMsg(json.message);
      setFullName('');
      setPhone('');
      setEmail('');
      setComment('');
      setWhatsappOptIn(false);
      setSmsOptIn(false);
      setEmailOptIn(false);
      onSubmitted?.();
    } catch (err: any) {
      setError(err?.message || 'Unable to submit.');
    } finally {
      setSubmitting(false);
    }
  }

  const isTa = lang === 'ta';

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            {meta.restaurantName}
          </div>
          <h2 className="text-lg font-bold text-slate-900">{meta.title}</h2>
        </div>
        <div className="flex rounded-lg border border-slate-200 text-xs">
          <button
            type="button"
            onClick={() => setLang('en')}
            className={`px-2.5 py-1 font-semibold ${
              lang === 'en' ? 'bg-slate-900 text-white' : 'text-slate-600'
            }`}
          >
            EN
          </button>
          <button
            type="button"
            onClick={() => setLang('ta')}
            className={`px-2.5 py-1 font-semibold ${
              lang === 'ta' ? 'bg-slate-900 text-white' : 'text-slate-600'
            }`}
          >
            தமிழ்
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}
      {successMsg ? (
        <div className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          {successMsg}
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-sm">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {isTa ? 'உங்கள் பெயர் *' : 'Your Name *'}
            </label>
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {isTa ? 'அலைபேசி எண் (Mobile)' : 'Mobile Number'}
            </label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {isTa ? 'மின்னஞ்சல் (விருப்பம்)' : 'Email (optional)'}
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </div>

          {meta.formType === 'feedback' && (
            <div className="space-y-2 rounded-lg border border-slate-200 p-3">
              <div className="text-xs font-semibold text-slate-700">
                {isTa ? 'தனியார் கருத்து (Private Feedback)' : 'Private Dining Feedback'}
              </div>
              <div className="flex gap-2">
                <select
                  value={rating}
                  onChange={(e) => setRating(Number(e.target.value))}
                  className="rounded border border-slate-300 px-2 py-1 text-xs"
                >
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n} ★
                    </option>
                  ))}
                </select>
                <input
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="flex-1 rounded border border-slate-300 px-2 py-1 text-xs"
                />
              </div>
              <textarea
                rows={2}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder={isTa ? 'உங்கள் அனுபவத்தை பகிரவும்...' : 'Share your dining experience...'}
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
          )}

          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <div className="font-semibold">
              {isTa
                ? 'விருப்ப தகவல் அனுமதி (அனைத்தும் இயல்பாக தேர்ந்தெடுக்கப்படாதவை):'
                : 'Optional Updates Permission (all unchecked by default):'}
            </div>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={whatsappOptIn}
                onChange={(e) => setWhatsappOptIn(e.target.checked)}
              />
              <span>WhatsApp offers &amp; seasonal festival updates</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={smsOptIn}
                onChange={(e) => setSmsOptIn(e.target.checked)}
              />
              <span>SMS loyalty balance &amp; table updates</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={emailOptIn}
                onChange={(e) => setEmailOptIn(e.target.checked)}
              />
              <span>Email menu launches &amp; dining club news</span>
            </label>
            <div className="text-[11px] text-slate-500">
              Privacy Policy {meta.policyVersion}: You can withdraw consent or request data erasure
              at any time.
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-slate-900 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {submitting ? 'Submitting...' : isTa ? 'சமர்ப்பிக்கவும்' : 'Submit Check-In'}
          </button>
        </form>
      )}
    </div>
  );
}
