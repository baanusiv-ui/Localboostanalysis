import crypto from 'crypto';
import type {
  CommunicationPreferenceRecord,
  CrmCampaignRecord,
  CustomerEventRecord,
  CustomerFeedbackRecord,
  CustomerMembershipRecord,
  CustomerRecord,
  CustomerSegmentRecord,
  LoyaltyAccountRecord,
  LoyaltyTransactionRecord,
  ReferralRecord,
} from '../lib/api.ts';

export const CONSENT_POLICY_VERSION = '2026-11-v1';

export function normalizePhone(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  if (digits.length === 10) return `+91${digits}`;
  if (trimmed.startsWith('+')) return `+${digits}`;
  return `+${digits}`;
}

export function normalizeEmail(raw?: string | null): string | null {
  if (!raw) return null;
  const clean = String(raw).trim().toLowerCase();
  if (!clean.includes('@') || !clean.includes('.')) return null;
  return clean;
}

export function findDuplicateCustomer(
  customers: CustomerRecord[],
  input: {
    phone?: string | null;
    email?: string | null;
    posCustomerRef?: string | null;
    excludeCustomerId?: number;
  }
): { duplicateOf: CustomerRecord; matchedBy: 'phone' | 'email' | 'pos_ref' } | null {
  const normPhone = normalizePhone(input.phone);
  const normEmail = normalizeEmail(input.email);
  const normPosRef = input.posCustomerRef ? String(input.posCustomerRef).trim() : null;

  for (const c of customers) {
    if (c.status === 'erased') continue;
    if (input.excludeCustomerId && Number(c.id) === Number(input.excludeCustomerId)) continue;
    if (normPhone && c.normalizedPhone && c.normalizedPhone === normPhone) {
      return { duplicateOf: c, matchedBy: 'phone' };
    }
    if (normEmail && c.normalizedEmail && c.normalizedEmail === normEmail) {
      return { duplicateOf: c, matchedBy: 'email' };
    }
    if (normPosRef && c.posCustomerRef && c.posCustomerRef === normPosRef) {
      return { duplicateOf: c, matchedBy: 'pos_ref' };
    }
  }
  return null;
}

export function validateChannelSendEligibility(
  customer: CustomerRecord | undefined,
  pref: CommunicationPreferenceRecord | undefined,
  channel: 'whatsapp' | 'sms' | 'email'
): { eligible: boolean; reason?: string } {
  if (!customer) return { eligible: false, reason: 'Customer record missing.' };
  if (customer.status === 'erased') {
    return { eligible: false, reason: 'Customer record has been erased for privacy compliance.' };
  }
  if (customer.status === 'inactive') {
    return { eligible: false, reason: 'Customer profile is marked inactive.' };
  }
  if (!pref || pref.doNotContact) {
    return { eligible: false, reason: 'Customer has Do-Not-Contact enabled.' };
  }
  if (channel === 'whatsapp') {
    if (!pref.whatsappOptIn) return { eligible: false, reason: 'No active WhatsApp opt-in consent.' };
    if (!customer.normalizedPhone) return { eligible: false, reason: 'Missing phone number for WhatsApp.' };
  } else if (channel === 'sms') {
    if (!pref.smsOptIn) return { eligible: false, reason: 'No active SMS opt-in consent.' };
    if (!customer.normalizedPhone) return { eligible: false, reason: 'Missing phone number for SMS.' };
  } else if (channel === 'email') {
    if (!pref.emailOptIn) return { eligible: false, reason: 'No active Email opt-in consent.' };
    if (!customer.normalizedEmail) return { eligible: false, reason: 'Missing email address.' };
  }
  return { eligible: true };
}

export interface DefaultSegmentDefinition {
  slug: string;
  name: string;
  description: string;
  rules: Record<string, any>;
}

export const DEFAULT_CRM_SEGMENTS: DefaultSegmentDefinition[] = [
  {
    slug: 'new_customers',
    name: 'New Customers',
    description: 'Guests on their first visit or joined within the last 30 days.',
    rules: { maxVisits: 1, maxDaysSinceJoin: 30 },
  },
  {
    slug: 'regular_customers',
    name: 'Regular Customers',
    description: 'Repeat diners with 2 to 4 verified visits.',
    rules: { minVisits: 2, maxVisits: 4 },
  },
  {
    slug: 'loyal_customers',
    name: 'Loyal Customers',
    description: 'Frequent guests with 5+ visits, 250+ loyalty points, or active membership.',
    rules: { minVisits: 5 },
  },
  {
    slug: 'high_value_customers',
    name: 'High-Value Customers',
    description: 'Guests with cumulative verified spend >= ₹3,000.',
    rules: { minSpend: 3000 },
  },
  {
    slug: 'at_risk_customers',
    name: 'At-Risk Customers',
    description: 'Previous repeat visitors (2+ visits) inactive for 30–60 days.',
    rules: { minVisits: 2, minDaysSinceVisit: 30, maxDaysSinceVisit: 60 },
  },
  {
    slug: 'inactive_customers',
    name: 'Inactive Customers',
    description: 'Guests with no recorded visit in more than 60 days.',
    rules: { minDaysSinceVisit: 61 },
  },
  {
    slug: 'recovered_customers',
    name: 'Recovered Customers',
    description: 'Previously lapsed guests who returned within the last 14 days.',
    rules: { tag: 'recovered', maxDaysSinceVisit: 14 },
  },
  {
    slug: 'birthday_customers',
    name: 'Birthday Customers',
    description: 'Guests whose recorded birthday falls in the current calendar month.',
    rules: { birthdayThisMonth: true },
  },
];

export function evaluateCustomerMatchesSegment(params: {
  customer: CustomerRecord;
  segment: CustomerSegmentRecord;
  loyaltyAccount?: LoyaltyAccountRecord;
  memberships?: CustomerMembershipRecord[];
  manualMemberIds?: Set<number>;
  pref?: CommunicationPreferenceRecord;
  referenceDate?: Date;
}): boolean {
  const { customer, segment, loyaltyAccount, memberships, manualMemberIds, pref } = params;
  if (customer.status === 'erased') return false;
  if (segment.segmentType === 'manual') {
    return Boolean(manualMemberIds?.has(customer.id));
  }

  const ref = params.referenceDate || new Date();
  const rules = segment.rules || {};
  const visits = Number(customer.visitsCount || 0);
  const spend = Number(customer.totalSpend || 0);

  const daysSince = (iso?: string | null): number | null => {
    if (!iso) return null;
    const ms = new Date(iso).getTime();
    if (Number.isNaN(ms)) return null;
    return Math.floor((ref.getTime() - ms) / 86400000);
  };

  const daysSinceVisit = daysSince(customer.lastVisitAt);
  const daysSinceJoin = daysSince(customer.createdAt);

  if (segment.slug === 'new_customers') {
    return visits <= 1 && (daysSinceJoin === null || daysSinceJoin <= 30);
  }
  if (segment.slug === 'regular_customers') {
    return visits >= 2 && visits < 5;
  }
  if (segment.slug === 'loyal_customers') {
    const hasMembership = Boolean(memberships?.some((m) => m.customerId === customer.id && m.status === 'active'));
    return visits >= 5 || Number(loyaltyAccount?.pointsBalance || 0) >= 250 || hasMembership;
  }
  if (segment.slug === 'high_value_customers') {
    return spend >= Number(rules.minSpend || 3000);
  }
  if (segment.slug === 'at_risk_customers') {
    return visits >= 2 && daysSinceVisit !== null && daysSinceVisit >= 30 && daysSinceVisit <= 60;
  }
  if (segment.slug === 'inactive_customers') {
    if (daysSinceVisit !== null) return daysSinceVisit > 60;
    return visits === 0 && daysSinceJoin !== null && daysSinceJoin > 60;
  }
  if (segment.slug === 'recovered_customers') {
    return (
      (customer.tags || []).includes('recovered') &&
      daysSinceVisit !== null &&
      daysSinceVisit <= 14
    );
  }
  if (segment.slug === 'birthday_customers') {
    if (!customer.birthday) return false;
    const monthStr = String(ref.getUTCMonth() + 1).padStart(2, '0');
    const parts = customer.birthday.split('-');
    return (parts.length >= 2 && parts[1] === monthStr) || customer.birthday.slice(0, 2) === monthStr;
  }

  // Generic custom dynamic rules evaluation
  if (rules.minVisits !== undefined && visits < Number(rules.minVisits)) return false;
  if (rules.maxVisits !== undefined && visits > Number(rules.maxVisits)) return false;
  if (rules.minSpend !== undefined && spend < Number(rules.minSpend)) return false;
  if (rules.minDaysSinceVisit !== undefined) {
    if (daysSinceVisit === null || daysSinceVisit < Number(rules.minDaysSinceVisit)) return false;
  }
  if (rules.maxDaysSinceVisit !== undefined) {
    if (daysSinceVisit === null || daysSinceVisit > Number(rules.maxDaysSinceVisit)) return false;
  }
  if (rules.preferredLanguage && customer.preferredLanguage !== rules.preferredLanguage) return false;
  if (rules.tag && !(customer.tags || []).includes(String(rules.tag))) return false;
  if (rules.optedInChannel) {
    if (!pref || pref.doNotContact) return false;
    if (rules.optedInChannel === 'whatsapp' && !pref.whatsappOptIn) return false;
    if (rules.optedInChannel === 'sms' && !pref.smsOptIn) return false;
    if (rules.optedInChannel === 'email' && !pref.emailOptIn) return false;
  }
  return true;
}

export function computeLoyaltySummaryFromLedger(
  transactions: LoyaltyTransactionRecord[],
  referenceDate: Date = new Date()
): {
  pointsBalance: number;
  lifetimeEarned: number;
  lifetimeRedeemed: number;
  lifetimeExpired: number;
  tier: string;
} {
  const ordered = [...transactions].sort((a, b) =>
    String(a.createdAt).localeCompare(String(b.createdAt))
  );

  let balance = 0;
  let lifetimeEarned = 0;
  let lifetimeRedeemed = 0;
  let lifetimeExpired = 0;

  for (const tx of ordered) {
    const delta = Number(tx.pointsDelta || 0);
    if (tx.txType === 'earn' || tx.txType === 'referral_bonus' || (tx.txType === 'adjust' && delta > 0)) {
      const isExpiredLot =
        tx.expiresAt && new Date(tx.expiresAt).getTime() <= referenceDate.getTime();
      lifetimeEarned += Math.max(0, delta);
      if (isExpiredLot) {
        lifetimeExpired += Math.max(0, delta);
      } else {
        balance += Math.max(0, delta);
      }
    } else if (tx.txType === 'redeem') {
      const used = Math.abs(delta);
      lifetimeRedeemed += used;
      balance = Math.max(0, balance - used);
    } else if (tx.txType === 'expire') {
      const exp = Math.abs(delta);
      lifetimeExpired += exp;
      balance = Math.max(0, balance - exp);
    } else if (tx.txType === 'adjust' && delta < 0) {
      balance = Math.max(0, balance - Math.abs(delta));
    }
  }

  const tier =
    lifetimeEarned >= 1000
      ? 'Platinum Guest'
      : lifetimeEarned >= 500
        ? 'Gold Regular'
        : lifetimeEarned >= 150
          ? 'Silver Member'
          : 'Welcome Member';

  return {
    pointsBalance: balance,
    lifetimeEarned,
    lifetimeRedeemed,
    lifetimeExpired,
    tier,
  };
}

export function checkCrmCampaignEditInvalidation(
  existing: CrmCampaignRecord,
  patch: Partial<Pick<CrmCampaignRecord, 'name' | 'channel' | 'segmentId' | 'language' | 'messageBody' | 'scheduledAt'>>
): { changed: boolean; wasPreviouslyApproved: boolean; nextVersion: number } {
  const changed =
    (patch.messageBody !== undefined && patch.messageBody.trim() !== existing.messageBody.trim()) ||
    (patch.channel !== undefined && patch.channel !== existing.channel) ||
    (patch.segmentId !== undefined && Number(patch.segmentId || 0) !== Number(existing.segmentId || 0)) ||
    (patch.scheduledAt !== undefined && String(patch.scheduledAt || '') !== String(existing.scheduledAt || ''));

  const wasPreviouslyApproved =
    existing.status === 'approved' || existing.approvedVersion !== null;

  return {
    changed,
    wasPreviouslyApproved,
    nextVersion: changed ? Number(existing.version || 1) + 1 : Number(existing.version || 1),
  };
}

const QR_SIGNING_SECRET = (() => {
  const configured = (
    process.env.QR_SIGNING_SECRET ||
    process.env.CREDENTIAL_ENCRYPTION_KEY ||
    process.env.CREDENTIAL_VAULT_SECRET ||
    ''
  ).trim();
  if (configured) return configured;
  console.warn(
    '[security] QR_SIGNING_SECRET is not set; using an ephemeral process-local CSPRNG HMAC secret.'
  );
  return crypto.randomBytes(32).toString('hex');
})();

export function signQrFormToken(restaurantId: number, formId: number): string {
  return crypto
    .createHmac('sha256', QR_SIGNING_SECRET)
    .update(`qr:${restaurantId}:${formId}`)
    .digest('hex')
    .slice(0, 24);
}

export function verifyQrFormToken(restaurantId: number, formId: number, sig: string): boolean {
  const expected = signQrFormToken(restaurantId, formId);
  if (expected.length !== String(sig || '').length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(String(sig)));
}

export interface PendingQrSubmission {
  id: string;
  restaurantId: number;
  formId: number;
  formType: 'customer_signup' | 'feedback' | 'loyalty_join';
  fullName: string;
  phone: string | null;
  email: string | null;
  preferredLanguage: 'en' | 'ta' | 'bilingual';
  whatsappOptIn: boolean;
  smsOptIn: boolean;
  emailOptIn: boolean;
  rating?: number;
  category?: string;
  comment?: string;
  submittedAt: string;
}

const pendingQrQueue = new Map<number, PendingQrSubmission[]>();

export function queuePendingQrSubmission(sub: PendingQrSubmission) {
  const list = pendingQrQueue.get(sub.restaurantId) || [];
  list.push(sub);
  pendingQrQueue.set(sub.restaurantId, list.slice(-200));
}

export function drainPendingQrSubmissions(restaurantId: number): PendingQrSubmission[] {
  const list = pendingQrQueue.get(restaurantId) || [];
  pendingQrQueue.delete(restaurantId);
  return list;
}

export function computeCrmAnalytics(params: {
  customers: CustomerRecord[];
  preferences: CommunicationPreferenceRecord[];
  events: CustomerEventRecord[];
  loyaltyAccounts: LoyaltyAccountRecord[];
  memberships: CustomerMembershipRecord[];
  referrals: ReferralRecord[];
  feedbacks: CustomerFeedbackRecord[];
  campaigns: CrmCampaignRecord[];
}) {
  const activeCustomers = params.customers.filter((c) => c.status !== 'erased');
  const erasedCount = params.customers.filter((c) => c.status === 'erased').length;
  const totalCustomers = activeCustomers.length;

  const prefMap = new Map<number, CommunicationPreferenceRecord>();
  for (const p of params.preferences) prefMap.set(Number(p.customerId), p);

  let whatsappOptedIn = 0;
  let smsOptedIn = 0;
  let emailOptedIn = 0;
  let repeatCustomersCount = 0;
  let totalClv = 0;
  let dormantCount = 0;
  const nowMs = Date.now();

  for (const c of activeCustomers) {
    const p = prefMap.get(c.id);
    if (p && !p.doNotContact) {
      if (p.whatsappOptIn) whatsappOptedIn += 1;
      if (p.smsOptIn) smsOptedIn += 1;
      if (p.emailOptIn) emailOptedIn += 1;
    }
    if (Number(c.visitsCount || 0) >= 2) repeatCustomersCount += 1;
    totalClv += Number(c.totalSpend || 0);
    const lastMs = c.lastVisitAt ? new Date(c.lastVisitAt).getTime() : null;
    if (lastMs && (nowMs - lastMs) / 86400000 > 60) {
      dormantCount += 1;
    }
  }

  const repeatCustomerRatePct =
    totalCustomers > 0 ? Math.round((repeatCustomersCount / totalCustomers) * 100) : null;
  const avgCustomerLifetimeValue =
    totalCustomers > 0 ? Number((totalClv / totalCustomers).toFixed(2)) : null;

  const totalPointsOutstanding = params.loyaltyAccounts.reduce(
    (acc, a) => acc + Number(a.pointsBalance || 0),
    0
  );
  const totalPointsEarned = params.loyaltyAccounts.reduce(
    (acc, a) => acc + Number(a.lifetimeEarned || 0),
    0
  );
  const totalPointsRedeemed = params.loyaltyAccounts.reduce(
    (acc, a) => acc + Number(a.lifetimeRedeemed || 0),
    0
  );
  const loyaltyRedemptionRatePct =
    totalPointsEarned > 0 ? Math.round((totalPointsRedeemed / totalPointsEarned) * 100) : null;

  const anonymousPosEventsCount = params.events.filter((e) => !e.customerId).length;
  const linkedPosEventsCount = params.events.filter((e) => Boolean(e.customerId)).length;

  const avgFeedbackRating =
    params.feedbacks.length > 0
      ? Number(
          (
            params.feedbacks.reduce((acc, f) => acc + Number(f.rating || 0), 0) /
            params.feedbacks.length
          ).toFixed(2)
        )
      : null;

  return {
    totalCustomers,
    erasedCount,
    repeatCustomersCount,
    repeatCustomerRatePct,
    avgCustomerLifetimeValue,
    totalCustomerSpend: Number(totalClv.toFixed(2)),
    dormantCount,
    consentReach: {
      whatsappOptedIn,
      smsOptedIn,
      emailOptedIn,
      anyChannelOptedIn: activeCustomers.filter((c) => {
        const p = prefMap.get(c.id);
        return p && !p.doNotContact && (p.whatsappOptIn || p.smsOptIn || p.emailOptIn);
      }).length,
    },
    loyalty: {
      enrolledAccounts: params.loyaltyAccounts.length,
      totalPointsOutstanding,
      totalPointsEarned,
      totalPointsRedeemed,
      redemptionRatePct: loyaltyRedemptionRatePct,
    },
    activeMembershipsCount: params.memberships.filter((m) => m.status === 'active').length,
    referralsCount: params.referrals.length,
    rewardedReferralsCount: params.referrals.filter((r) => r.status === 'rewarded').length,
    feedbacksCount: params.feedbacks.length,
    avgFeedbackRating,
    unresolvedFeedbacksCount: params.feedbacks.filter((f) => f.resolutionStatus !== 'resolved').length,
    campaignsCount: params.campaigns.length,
    sentCampaignsCount: params.campaigns.filter((c) => c.status === 'sent').length,
    posLinkage: {
      linkedEventsCount: linkedPosEventsCount,
      anonymousEventsCount: anonymousPosEventsCount,
    },
  };
}
