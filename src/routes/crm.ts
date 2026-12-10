import crypto from 'crypto';
import { Router, type Request, type Response } from 'express';
import {
  deleteDoc,
  getDoc,
  nextNumericId,
  patchDoc,
  queryCollection,
  setDoc,
} from '../db/firestore-rest.ts';
import { decryptCredential } from '../lib/crypto.ts';
import { resolveEffectiveWhatsappPhoneNumberId } from '../lib/whatsapp.ts';
import type {
  CommunicationPreferenceRecord,
  CrmCampaignRecord,
  CustomerActivityRecord,
  CustomerConsentRecord,
  CustomerEventRecord,
  CustomerFeedbackRecord,
  CustomerImportAuditRecord,
  CustomerJourneyRecord,
  CustomerMembershipRecord,
  CustomerMessageRecord,
  CustomerRecord,
  CustomerSegmentRecord,
  Integration,
  JourneyExecutionRecord,
  LoyaltyAccountRecord,
  LoyaltyRewardRecord,
  LoyaltyTransactionRecord,
  MembershipPlanRecord,
  QrAcquisitionFormRecord,
  ReferralRecord,
  ReviewItem,
} from '../lib/api.ts';
import {
  requireAuth,
  requireRole,
  verifyRestaurantTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  checkCrmCampaignEditInvalidation,
  computeCrmAnalytics,
  computeLoyaltySummaryFromLedger,
  CONSENT_POLICY_VERSION,
  DEFAULT_CRM_SEGMENTS,
  drainPendingQrSubmissions,
  evaluateCustomerMatchesSegment,
  findDuplicateCustomer,
  normalizeEmail,
  normalizePhone,
  queuePendingQrSubmission,
  signQrFormToken,
  validateChannelSendEligibility,
  verifyQrFormToken,
} from '../services/crm-engine.ts';
import { computeReviewCommentHash, detectLanguageFromText } from '../services/reviews-intelligence.ts';
import { aiRateLimiter, handleAiRouteError } from '../middleware/ai-error.ts';
import { analyseCustomers, redactSensitiveText } from '../services/ai-provider.ts';

export const crmRouter = Router();
export const publicQrRouter = Router();

interface CustomerIdentityDoc {
  id: number;
  restaurantId: number;
  ownerUid: string;
  customerId: number;
  identityType: 'phone' | 'email' | 'pos_ref';
  normalizedValue: string;
  createdAt: string;
}

interface SegmentMembershipDoc {
  id: number;
  restaurantId: number;
  ownerUid: string;
  segmentId: number;
  customerId: number;
  assignedBy: 'rule_engine' | 'manual';
  createdAt: string;
}

// Lightweight verified public form metadata cache (signed by HMAC QR token; zero PII stored)
const qrFormMetaCache = new Map<
  string,
  {
    id: number;
    restaurantId: number;
    restaurantName: string;
    title: string;
    formType: 'customer_signup' | 'feedback' | 'loyalty_join';
    locationName: string | null;
    policyVersion: string;
    active: boolean;
  }
>();

function cacheQrMeta(restaurantName: string, form: QrAcquisitionFormRecord) {
  qrFormMetaCache.set(`${form.restaurantId}:${form.id}`, {
    id: form.id,
    restaurantId: form.restaurantId,
    restaurantName,
    title: form.title,
    formType: form.formType,
    locationName: form.locationName || null,
    policyVersion: form.policyVersion,
    active: form.active,
  });
}

async function logCrmAudit(params: {
  organisationId: number;
  restaurantId: number;
  ownerUid: string;
  actorUid: string;
  action: string;
  entityType: string;
  entityId: string | number;
  metadata?: Record<string, unknown>;
  idToken: string;
}) {
  try {
    const id = nextNumericId();
    await setDoc(
      `organisations/${params.organisationId}/auditLogs/${id}`,
      {
        id,
        organisationId: params.organisationId,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        actorUid: params.actorUid,
        action: params.action.slice(0, 120),
        entityType: params.entityType.slice(0, 80),
        entityId: String(params.entityId).slice(0, 128),
        metadata: params.metadata ?? {},
        createdAt: new Date().toISOString(),
      },
      params.idToken
    );
  } catch (err) {
    console.error('CRM audit log error:', err);
  }
}

async function recordCustomerActivity(params: {
  restaurantId: number;
  ownerUid: string;
  customerId: number;
  activityType: string;
  summary: string;
  metadata?: Record<string, unknown>;
  idToken: string;
}) {
  const id = nextNumericId();
  return setDoc<CustomerActivityRecord & { ownerUid: string }>(
    `restaurants/${params.restaurantId}/customerActivities/${id}`,
    {
      id,
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      customerId: params.customerId,
      activityType: params.activityType.slice(0, 80),
      summary: params.summary.slice(0, 500),
      metadata: params.metadata ?? {},
      createdAt: new Date().toISOString(),
    },
    params.idToken
  );
}

async function createCustomerWithIdentities(params: {
  restaurantId: number;
  ownerUid: string;
  actorUid: string;
  idToken: string;
  fullName: string;
  phone?: string | null;
  email?: string | null;
  preferredLanguage?: 'en' | 'ta' | 'bilingual';
  source: CustomerRecord['source'];
  posCustomerRef?: string | null;
  birthday?: string | null;
  anniversary?: string | null;
  dietaryPreferences?: string[];
  favouriteItems?: string[];
  tags?: string[];
  notes?: string | null;
  whatsappOptIn?: boolean;
  smsOptIn?: boolean;
  emailOptIn?: boolean;
  consentSource?: string;
  policyVersion?: string;
}): Promise<{
  customer: CustomerRecord;
  preference: CommunicationPreferenceRecord;
  loyaltyAccount: LoyaltyAccountRecord;
}> {
  const rParent = `restaurants/${params.restaurantId}`;
  const nowIso = new Date().toISOString();
  const normPhone = normalizePhone(params.phone);
  const normEmail = normalizeEmail(params.email);
  const posRef = params.posCustomerRef ? String(params.posCustomerRef).trim().slice(0, 120) : null;
  const prefLang: 'en' | 'ta' | 'bilingual' = ['en', 'ta', 'bilingual'].includes(
    String(params.preferredLanguage)
  )
    ? (params.preferredLanguage as 'en' | 'ta' | 'bilingual')
    : 'en';

  const customerId = nextNumericId();
  const customer = await setDoc<CustomerRecord & { ownerUid: string }>(
    `${rParent}/customers/${customerId}`,
    {
      id: customerId,
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      fullName: params.fullName.trim().slice(0, 160),
      phone: params.phone ? String(params.phone).trim().slice(0, 40) : null,
      normalizedPhone: normPhone,
      email: params.email ? String(params.email).trim().slice(0, 254) : null,
      normalizedEmail: normEmail,
      preferredLanguage: prefLang,
      source: params.source,
      posCustomerRef: posRef,
      birthday: params.birthday ? String(params.birthday).trim().slice(0, 20) : null,
      anniversary: params.anniversary ? String(params.anniversary).trim().slice(0, 20) : null,
      dietaryPreferences: (params.dietaryPreferences || []).slice(0, 20).map((s) => String(s).slice(0, 80)),
      favouriteItems: (params.favouriteItems || []).slice(0, 20).map((s) => String(s).slice(0, 80)),
      tags: (params.tags || []).slice(0, 30).map((s) => String(s).slice(0, 60)),
      notes: params.notes ? String(params.notes).trim().slice(0, 2000) : null,
      visitsCount: 0,
      totalSpend: 0,
      avgOrderValue: 0,
      lastVisitAt: null,
      firstVisitAt: null,
      status: 'active',
      erasedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    params.idToken
  );

  // Store normalized unique identities
  const identityPairs: Array<{ type: 'phone' | 'email' | 'pos_ref'; val: string | null }> = [
    { type: 'phone', val: normPhone },
    { type: 'email', val: normEmail },
    { type: 'pos_ref', val: posRef },
  ];
  for (const iden of identityPairs) {
    if (!iden.val) continue;
    const identityId = nextNumericId();
    await setDoc<CustomerIdentityDoc>(
      `${rParent}/customerIdentities/${identityId}`,
      {
        id: identityId,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        customerId,
        identityType: iden.type,
        normalizedValue: iden.val,
        createdAt: nowIso,
      },
      params.idToken
    );
  }

  // Strictly explicit opt-ins only (default false)
  const whatsappOptIn = Boolean(params.whatsappOptIn);
  const smsOptIn = Boolean(params.smsOptIn);
  const emailOptIn = Boolean(params.emailOptIn);
  const prefId = nextNumericId();
  const preference = await setDoc<CommunicationPreferenceRecord & { ownerUid: string }>(
    `${rParent}/communicationPreferences/${prefId}`,
    {
      id: prefId,
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      customerId,
      whatsappOptIn,
      smsOptIn,
      emailOptIn,
      doNotContact: false,
      preferredLanguage: prefLang,
      updatedAt: nowIso,
    },
    params.idToken
  );

  const channels: Array<{ channel: 'whatsapp' | 'sms' | 'email'; granted: boolean }> = [
    { channel: 'whatsapp', granted: whatsappOptIn },
    { channel: 'sms', granted: smsOptIn },
    { channel: 'email', granted: emailOptIn },
  ];
  for (const ch of channels) {
    if (!ch.granted) continue;
    const cId = nextNumericId();
    await setDoc<CustomerConsentRecord & { ownerUid: string }>(
      `${rParent}/customerConsents/${cId}`,
      {
        id: cId,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        customerId,
        channel: ch.channel,
        granted: true,
        source: String(params.consentSource || params.source).slice(0, 120),
        policyVersion: String(params.policyVersion || CONSENT_POLICY_VERSION).slice(0, 40),
        action: 'opt_in',
        recordedByUid: params.actorUid,
        createdAt: nowIso,
      },
      params.idToken
    );
  }

  // Initialize 0-balance loyalty account
  const accId = nextNumericId();
  const loyaltyAccount = await setDoc<LoyaltyAccountRecord & { ownerUid: string }>(
    `${rParent}/loyaltyAccounts/${accId}`,
    {
      id: accId,
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      customerId,
      pointsBalance: 0,
      lifetimeEarned: 0,
      lifetimeRedeemed: 0,
      lifetimeExpired: 0,
      tier: 'Welcome Member',
      updatedAt: nowIso,
    },
    params.idToken
  );

  await recordCustomerActivity({
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    customerId,
    activityType: 'profile_created',
    summary: `Customer profile created via ${params.source} (WA:${whatsappOptIn ? 'Yes' : 'No'}, SMS:${smsOptIn ? 'Yes' : 'No'}, Email:${emailOptIn ? 'Yes' : 'No'}).`,
    metadata: { source: params.source },
    idToken: params.idToken,
  });

  return { customer, preference, loyaltyAccount };
}

async function applyChannelConsentChange(params: {
  restaurantId: number;
  ownerUid: string;
  actorUid: string;
  idToken: string;
  customerId: number;
  channel: 'whatsapp' | 'sms' | 'email';
  granted: boolean;
  source: string;
  policyVersion?: string;
  doNotContact?: boolean;
}) {
  const rParent = `restaurants/${params.restaurantId}`;
  const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: params.ownerUid }];
  const nowIso = new Date().toISOString();

  const prefs = await queryCollection<CommunicationPreferenceRecord>(
    rParent,
    'communicationPreferences',
    ownerFilter,
    params.idToken
  );
  let pref = prefs.find((p) => Number(p.customerId) === Number(params.customerId));

  if (!pref) {
    const prefId = nextNumericId();
    pref = await setDoc<CommunicationPreferenceRecord & { ownerUid: string }>(
      `${rParent}/communicationPreferences/${prefId}`,
      {
        id: prefId,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        customerId: params.customerId,
        whatsappOptIn: params.channel === 'whatsapp' ? params.granted : false,
        smsOptIn: params.channel === 'sms' ? params.granted : false,
        emailOptIn: params.channel === 'email' ? params.granted : false,
        doNotContact: Boolean(params.doNotContact),
        preferredLanguage: 'en',
        updatedAt: nowIso,
      },
      params.idToken
    );
  } else {
    pref = await patchDoc<CommunicationPreferenceRecord>(
      `${rParent}/communicationPreferences/${pref.id}`,
      {
        whatsappOptIn: params.channel === 'whatsapp' ? params.granted : pref.whatsappOptIn,
        smsOptIn: params.channel === 'sms' ? params.granted : pref.smsOptIn,
        emailOptIn: params.channel === 'email' ? params.granted : pref.emailOptIn,
        doNotContact:
          params.doNotContact !== undefined ? Boolean(params.doNotContact) : pref.doNotContact,
        updatedAt: nowIso,
      },
      params.idToken
    );
  }

  const consentId = nextNumericId();
  const consentRow = await setDoc<CustomerConsentRecord & { ownerUid: string }>(
    `${rParent}/customerConsents/${consentId}`,
    {
      id: consentId,
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      customerId: params.customerId,
      channel: params.channel,
      granted: params.granted,
      source: params.source.slice(0, 120),
      policyVersion: String(params.policyVersion || CONSENT_POLICY_VERSION).slice(0, 40),
      action: params.granted ? 'opt_in' : 'withdrawn',
      recordedByUid: params.actorUid,
      createdAt: nowIso,
    },
    params.idToken
  );

  await recordCustomerActivity({
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    customerId: params.customerId,
    activityType: params.granted ? 'consent_granted' : 'consent_withdrawn',
    summary: `${params.channel.toUpperCase()} marketing consent ${params.granted ? 'granted' : 'withdrawn'} (${params.source}).`,
    metadata: { channel: params.channel, granted: params.granted },
    idToken: params.idToken,
  });

  return { pref, consentRow };
}

async function appendLoyaltyTransactionAndRecalc(params: {
  restaurantId: number;
  ownerUid: string;
  actorUid: string;
  idToken: string;
  customerId: number;
  txType: LoyaltyTransactionRecord['txType'];
  pointsDelta: number;
  reason: string;
  rewardId?: number | null;
  expiresAt?: string | null;
  referenceId?: string | null;
}) {
  const rParent = `restaurants/${params.restaurantId}`;
  const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: params.ownerUid }];
  const nowIso = new Date().toISOString();

  const [accounts, txs] = await Promise.all([
    queryCollection<LoyaltyAccountRecord>(rParent, 'loyaltyAccounts', ownerFilter, params.idToken),
    queryCollection<LoyaltyTransactionRecord>(rParent, 'loyaltyTransactions', ownerFilter, params.idToken),
  ]);

  let account = accounts.find((a) => Number(a.customerId) === Number(params.customerId));
  if (!account) {
    const accId = nextNumericId();
    account = await setDoc<LoyaltyAccountRecord & { ownerUid: string }>(
      `${rParent}/loyaltyAccounts/${accId}`,
      {
        id: accId,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        customerId: params.customerId,
        pointsBalance: 0,
        lifetimeEarned: 0,
        lifetimeRedeemed: 0,
        lifetimeExpired: 0,
        tier: 'Welcome Member',
        updatedAt: nowIso,
      },
      params.idToken
    );
  }

  const customerTxs = txs.filter((t) => Number(t.customerId) === Number(params.customerId));
  const preSummary = computeLoyaltySummaryFromLedger(customerTxs);

  if (params.txType === 'redeem') {
    const cost = Math.abs(Math.round(params.pointsDelta));
    if (cost <= 0) throw new Error('Redemption points cost must be greater than zero.');
    if (preSummary.pointsBalance < cost) {
      throw new Error(
        `Insufficient loyalty balance (${preSummary.pointsBalance} pts available, ${cost} pts required).`
      );
    }
  }

  const signedDelta =
    params.txType === 'redeem' || params.txType === 'expire'
      ? -Math.abs(Math.round(params.pointsDelta))
      : Math.round(params.pointsDelta);

  const syntheticTx: LoyaltyTransactionRecord = {
    id: nextNumericId(),
    restaurantId: params.restaurantId,
    customerId: params.customerId,
    loyaltyAccountId: account.id,
    txType: params.txType,
    pointsDelta: signedDelta,
    balanceAfter: 0,
    reason: params.reason.slice(0, 300),
    rewardId: params.rewardId ?? null,
    expiresAt: params.expiresAt ?? null,
    referenceId: params.referenceId ?? null,
    actorUid: params.actorUid,
    createdAt: nowIso,
  };

  const nextSummary = computeLoyaltySummaryFromLedger([...customerTxs, syntheticTx]);
  syntheticTx.balanceAfter = nextSummary.pointsBalance;

  const savedTx = await setDoc<LoyaltyTransactionRecord & { ownerUid: string }>(
    `${rParent}/loyaltyTransactions/${syntheticTx.id}`,
    {
      ...syntheticTx,
      ownerUid: params.ownerUid,
    },
    params.idToken
  );

  const updatedAccount = await patchDoc<LoyaltyAccountRecord>(
    `${rParent}/loyaltyAccounts/${account.id}`,
    {
      pointsBalance: nextSummary.pointsBalance,
      lifetimeEarned: nextSummary.lifetimeEarned,
      lifetimeRedeemed: nextSummary.lifetimeRedeemed,
      lifetimeExpired: nextSummary.lifetimeExpired,
      tier: nextSummary.tier,
      updatedAt: nowIso,
    },
    params.idToken
  );

  await recordCustomerActivity({
    restaurantId: params.restaurantId,
    ownerUid: params.ownerUid,
    customerId: params.customerId,
    activityType: `loyalty_${params.txType}`,
    summary: `${params.txType.toUpperCase()}: ${signedDelta >= 0 ? `+${signedDelta}` : signedDelta} pts (${params.reason}). Balance: ${nextSummary.pointsBalance} pts.`,
    metadata: { pointsDelta: signedDelta, balanceAfter: nextSummary.pointsBalance },
    idToken: params.idToken,
  });

  return { transaction: savedTx, account: updatedAccount };
}

async function processPendingQrSubmissionsIntoFirestore(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
}) {
  const pending = drainPendingQrSubmissions(params.restaurantId);
  if (pending.length === 0) return;

  const rParent = `restaurants/${params.restaurantId}`;
  const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: params.ownerUid }];
  const [customers, forms] = await Promise.all([
    queryCollection<CustomerRecord>(rParent, 'customers', ownerFilter, params.idToken).catch(() => [] as CustomerRecord[]),
    queryCollection<QrAcquisitionFormRecord>(rParent, 'qrAcquisitionForms', ownerFilter, params.idToken).catch(() => [] as QrAcquisitionFormRecord[]),
  ]);

  for (const sub of pending) {
    let customer: CustomerRecord | undefined;
    const dup = findDuplicateCustomer(customers, {
      phone: sub.phone,
      email: sub.email,
    });
    if (dup) {
      customer = dup.duplicateOf;
      // Only update consents explicitly checked by guest during this submission
      if (sub.whatsappOptIn) {
        await applyChannelConsentChange({
          restaurantId: params.restaurantId,
          ownerUid: params.ownerUid,
          actorUid: 'guest_qr',
          idToken: params.idToken,
          customerId: customer.id,
          channel: 'whatsapp',
          granted: true,
          source: `qr_form_${sub.formId}`,
          policyVersion: CONSENT_POLICY_VERSION,
        });
      }
      if (sub.smsOptIn) {
        await applyChannelConsentChange({
          restaurantId: params.restaurantId,
          ownerUid: params.ownerUid,
          actorUid: 'guest_qr',
          idToken: params.idToken,
          customerId: customer.id,
          channel: 'sms',
          granted: true,
          source: `qr_form_${sub.formId}`,
          policyVersion: CONSENT_POLICY_VERSION,
        });
      }
      if (sub.emailOptIn) {
        await applyChannelConsentChange({
          restaurantId: params.restaurantId,
          ownerUid: params.ownerUid,
          actorUid: 'guest_qr',
          idToken: params.idToken,
          customerId: customer.id,
          channel: 'email',
          granted: true,
          source: `qr_form_${sub.formId}`,
          policyVersion: CONSENT_POLICY_VERSION,
        });
      }
    } else {
      const created = await createCustomerWithIdentities({
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        actorUid: 'guest_qr',
        idToken: params.idToken,
        fullName: sub.fullName,
        phone: sub.phone,
        email: sub.email,
        preferredLanguage: sub.preferredLanguage,
        source: sub.formType === 'feedback' ? 'feedback_form' : 'qr_signup',
        whatsappOptIn: sub.whatsappOptIn,
        smsOptIn: sub.smsOptIn,
        emailOptIn: sub.emailOptIn,
        consentSource: `qr_form_${sub.formId}`,
        policyVersion: CONSENT_POLICY_VERSION,
      });
      customer = created.customer;
      customers.push(customer);
    }

    if (sub.formType === 'feedback' && sub.comment && sub.rating) {
      const fbId = nextNumericId();
      await setDoc(
        `${rParent}/customerFeedbacks/${fbId}`,
        {
          id: fbId,
          restaurantId: params.restaurantId,
          ownerUid: params.ownerUid,
          customerId: customer.id,
          guestName: sub.fullName.slice(0, 160),
          rating: Math.min(5, Math.max(1, Number(sub.rating))),
          category: String(sub.category || 'Food').slice(0, 80),
          comment: sub.comment.slice(0, 4000),
          source: 'qr_form',
          resolutionStatus: 'open',
          linkedReviewId: null,
          createdAt: sub.submittedAt,
        },
        params.idToken
      );
      await recordCustomerActivity({
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        customerId: customer.id,
        activityType: 'private_feedback_submitted',
        summary: `Submitted ${sub.rating}★ private QR feedback (${sub.category || 'General'}).`,
        idToken: params.idToken,
      });
    }

    const matchingForm = forms.find((f) => Number(f.id) === Number(sub.formId));
    if (matchingForm) {
      await patchDoc(
        `${rParent}/qrAcquisitionForms/${matchingForm.id}`,
        { submissionsCount: Number(matchingForm.submissionsCount || 0) + 1 },
        params.idToken
      ).catch(() => null);
    }
  }
}

async function resolveMessagingProviderStatus(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
}) {
  const rParent = `restaurants/${params.restaurantId}`;
  const [waCred, waInts] = await Promise.all([
    getDoc<Record<string, any>>(`${rParent}/credentials/whatsapp`, params.idToken).catch(() => null),
    queryCollection<Integration>(
      rParent,
      'integrations',
      [
        { field: 'ownerUid', op: 'EQUAL', value: params.ownerUid },
        { field: 'provider', op: 'EQUAL', value: 'whatsapp' },
      ],
      params.idToken
    ).catch(() => []),
  ]);

  const waInt = waInts[0];
  let waToken: string | null = null;
  if (waCred) {
    try {
      const dec = decryptCredential<{ accessToken?: string }>(
        waCred.encryptedPayload,
        waCred.iv,
        waCred.authTag
      );
      if (dec?.accessToken) waToken = dec.accessToken;
    } catch {}
  }
  const phoneNumberId = resolveEffectiveWhatsappPhoneNumberId(waInt?.metadata?.phoneNumberId);
  if (!waToken && (process.env.WHATSAPP_ACCESS_TOKEN || '').trim()) {
    waToken = process.env.WHATSAPP_ACCESS_TOKEN!.trim();
  }

  return {
    whatsapp: {
      connected: Boolean(phoneNumberId && waToken),
      status: Boolean(phoneNumberId && waToken) ? 'Connected' : 'Not Connected',
      phoneNumberId: phoneNumberId || null,
      detail: Boolean(phoneNumberId && waToken)
        ? 'WhatsApp Cloud API ready for owner-approved consented campaigns.'
        : 'Configure WhatsApp Cloud API in Channel Connections before sending WhatsApp campaigns.',
    },
    sms: {
      connected: Boolean(process.env.SMS_GATEWAY_WEBHOOK_URL && process.env.SMS_GATEWAY_API_KEY),
      status:
        process.env.SMS_GATEWAY_WEBHOOK_URL && process.env.SMS_GATEWAY_API_KEY
          ? 'Connected'
          : 'Not Connected',
      detail:
        process.env.SMS_GATEWAY_WEBHOOK_URL && process.env.SMS_GATEWAY_API_KEY
          ? 'SMS Gateway webhook configured.'
          : 'No SMS gateway provider configured (cannot simulate SMS sends).',
    },
    email: {
      connected: Boolean(process.env.EMAIL_PROVIDER_API_KEY && process.env.EMAIL_FROM_ADDRESS),
      status:
        process.env.EMAIL_PROVIDER_API_KEY && process.env.EMAIL_FROM_ADDRESS
          ? 'Connected'
          : 'Not Connected',
      detail:
        process.env.EMAIL_PROVIDER_API_KEY && process.env.EMAIL_FROM_ADDRESS
          ? 'Transactional Email API configured.'
          : 'No Email provider configured (cannot simulate Email sends).',
    },
  };
}

// =========================================================================
// PUBLIC MOBILE QR ACQUISITION ENDPOINTS (HMAC-Verified, Zero PII Leaks)
// =========================================================================

publicQrRouter.get('/public/qr/:restaurantId/:formId', (req: Request, res: Response) => {
  const restaurantId = Number(req.params.restaurantId);
  const formId = Number(req.params.formId);
  const sig = String(req.query.sig || '');
  if (!restaurantId || !formId || !verifyQrFormToken(restaurantId, formId, sig)) {
    return res.status(403).json({ error: 'Invalid or expired QR acquisition signature.' });
  }
  const meta = qrFormMetaCache.get(`${restaurantId}:${formId}`);
  if (meta && !meta.active) {
    return res.status(410).json({ error: 'This QR form is currently paused by the restaurant.' });
  }
  res.json({
    restaurantId,
    formId,
    restaurantName: meta?.restaurantName || 'Paanagam Dining',
    title: meta?.title || 'Guest Check-in & Dining Club',
    formType: meta?.formType || 'customer_signup',
    locationName: meta?.locationName || null,
    policyVersion: meta?.policyVersion || CONSENT_POLICY_VERSION,
    consentDefaultsChecked: false,
  });
});

publicQrRouter.post('/public/qr/:restaurantId/:formId/submit', (req: Request, res: Response) => {
  const restaurantId = Number(req.params.restaurantId);
  const formId = Number(req.params.formId);
  const sig = String(req.body?.sig || req.query.sig || '');
  if (!restaurantId || !formId || !verifyQrFormToken(restaurantId, formId, sig)) {
    return res.status(403).json({ error: 'Invalid QR form signature.' });
  }

  const fullName = String(req.body?.fullName || '').trim();
  const phone = req.body?.phone ? String(req.body.phone).trim() : null;
  const email = req.body?.email ? String(req.body.email).trim() : null;
  if (!fullName) {
    return res.status(400).json({ error: 'Guest name is required.' });
  }
  if (!phone && !email) {
    return res.status(400).json({ error: 'Provide a phone number or email address.' });
  }
  if (phone && !normalizePhone(phone)) {
    return res.status(400).json({ error: 'Enter a valid 10-digit mobile number or international phone.' });
  }
  if (email && !normalizeEmail(email)) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }

  const meta = qrFormMetaCache.get(`${restaurantId}:${formId}`);
  const formType: 'customer_signup' | 'feedback' | 'loyalty_join' =
    meta?.formType ||
    (['customer_signup', 'feedback', 'loyalty_join'].includes(req.body?.formType)
      ? req.body.formType
      : 'customer_signup');

  const submission = {
    id: crypto.randomUUID(),
    restaurantId,
    formId,
    formType,
    fullName: fullName.slice(0, 160),
    phone,
    email,
    preferredLanguage: (['en', 'ta', 'bilingual'].includes(req.body?.preferredLanguage)
      ? req.body.preferredLanguage
      : 'en') as 'en' | 'ta' | 'bilingual',
    // Strictly require explicit unchecked opt-ins (`=== true`)
    whatsappOptIn: req.body?.whatsappOptIn === true,
    smsOptIn: req.body?.smsOptIn === true,
    emailOptIn: req.body?.emailOptIn === true,
    rating: req.body?.rating ? Number(req.body.rating) : undefined,
    category: req.body?.category ? String(req.body.category).slice(0, 80) : undefined,
    comment: req.body?.comment ? String(req.body.comment).slice(0, 4000) : undefined,
    submittedAt: new Date().toISOString(),
  };

  queuePendingQrSubmission(submission);

  res.status(201).json({
    accepted: true,
    submissionId: submission.id,
    message:
      'Thank you! Your check-in has been recorded. Marketing updates will only be sent on channels you explicitly selected.',
  });
});

// =========================================================================
// AUTHENTICATED RESTAURANT CRM WORKSPACE & ROUTES
// =========================================================================

// 1. Complete CRM Workspace Overview, Lists & Live Dynamic Segment Evaluation
crmRouter.get(
  '/restaurants/:restaurantId/crm',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      await processPendingQrSubmissionsIntoFirestore({
        restaurantId,
        ownerUid: uid,
        idToken: token,
      }).catch((e) => console.error('QR drain warning:', e));

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];

      const [
        customers,
        consents,
        preferences,
        events,
        segmentsRaw,
        segmentMemberships,
        loyaltyAccounts,
        loyaltyTransactions,
        rewardsRaw,
        membershipPlans,
        customerMemberships,
        referrals,
        campaigns,
        journeys,
        journeyExecutions,
        messages,
        feedbacks,
        activities,
        importAudits,
        qrForms,
        posIntegrations,
        providerStatuses,
      ] = await Promise.all([
        queryCollection<CustomerRecord>(rParent, 'customers', ownerFilter, token).catch(() => []),
        queryCollection<CustomerConsentRecord>(rParent, 'customerConsents', ownerFilter, token).catch(() => []),
        queryCollection<CommunicationPreferenceRecord>(rParent, 'communicationPreferences', ownerFilter, token).catch(() => []),
        queryCollection<CustomerEventRecord>(rParent, 'customerEvents', ownerFilter, token).catch(() => []),
        queryCollection<CustomerSegmentRecord>(rParent, 'customerSegments', ownerFilter, token).catch(() => []),
        queryCollection<SegmentMembershipDoc>(rParent, 'segmentMemberships', ownerFilter, token).catch(() => []),
        queryCollection<LoyaltyAccountRecord>(rParent, 'loyaltyAccounts', ownerFilter, token).catch(() => []),
        queryCollection<LoyaltyTransactionRecord>(rParent, 'loyaltyTransactions', ownerFilter, token).catch(() => []),
        queryCollection<LoyaltyRewardRecord>(rParent, 'loyaltyRewards', ownerFilter, token).catch(() => []),
        queryCollection<MembershipPlanRecord>(rParent, 'membershipPlans', ownerFilter, token).catch(() => []),
        queryCollection<CustomerMembershipRecord>(rParent, 'customerMemberships', ownerFilter, token).catch(() => []),
        queryCollection<ReferralRecord>(rParent, 'referrals', ownerFilter, token).catch(() => []),
        queryCollection<CrmCampaignRecord>(rParent, 'crmCampaigns', ownerFilter, token).catch(() => []),
        queryCollection<CustomerJourneyRecord>(rParent, 'customerJourneys', ownerFilter, token).catch(() => []),
        queryCollection<JourneyExecutionRecord>(rParent, 'journeyExecutions', ownerFilter, token).catch(() => []),
        queryCollection<CustomerMessageRecord>(rParent, 'customerMessages', ownerFilter, token).catch(() => []),
        queryCollection<CustomerFeedbackRecord>(rParent, 'customerFeedbacks', ownerFilter, token).catch(() => []),
        queryCollection<CustomerActivityRecord>(rParent, 'customerActivities', ownerFilter, token).catch(() => []),
        queryCollection<CustomerImportAuditRecord>(rParent, 'customerImportAudits', ownerFilter, token).catch(() => []),
        queryCollection<QrAcquisitionFormRecord>(rParent, 'qrAcquisitionForms', ownerFilter, token).catch(() => []),
        queryCollection<Integration>(
          rParent,
          'integrations',
          [
            { field: 'ownerUid', op: 'EQUAL', value: uid },
            { field: 'provider', op: 'EQUAL', value: 'pos' },
          ],
          token
        ).catch(() => []),
        resolveMessagingProviderStatus({ restaurantId, ownerUid: uid, idToken: token }),
      ]);

      const nowIso = new Date().toISOString();

      // Bootstrap the 8 default CRM dynamic segments if not yet created
      let segments = [...segmentsRaw];
      const existingSlugs = new Set(segments.map((s) => s.slug));
      for (const def of DEFAULT_CRM_SEGMENTS) {
        if (existingSlugs.has(def.slug)) continue;
        const id = nextNumericId();
        const createdSeg = await setDoc<CustomerSegmentRecord & { ownerUid: string }>(
          `${rParent}/customerSegments/${id}`,
          {
            id,
            restaurantId,
            ownerUid: uid,
            name: def.name,
            slug: def.slug,
            description: def.description,
            segmentType: 'system_dynamic',
            rules: def.rules,
            memberCount: 0,
            updatedAt: nowIso,
          },
          token
        );
        segments.push(createdSeg);
      }

      // Bootstrap 2 configuration-only loyalty reward catalog items if none exist (0 customer points fabricated)
      let rewards = [...rewardsRaw];
      if (rewards.length === 0) {
        const starterRewards = [
          {
            title: 'Complimentary Filter Coffee or Paanagam',
            tamilTitle: 'இலவச பில்டர் காபி அல்லது பானகம்',
            pointsCost: 100,
            description: 'Redeemable on dine-in or takeaway orders above ₹200.',
          },
          {
            title: 'Signature Tiffin Platter Voucher',
            tamilTitle: 'சிறப்பு டிபன் தட்டு சலுகை',
            pointsCost: 250,
            description: 'Redeemable for one signature platter at any branch.',
          },
        ];
        for (const sr of starterRewards) {
          const rid = nextNumericId();
          const savedR = await setDoc<LoyaltyRewardRecord & { ownerUid: string }>(
            `${rParent}/loyaltyRewards/${rid}`,
            {
              id: rid,
              restaurantId,
              ownerUid: uid,
              ...sr,
              active: true,
              createdAt: nowIso,
            },
            token
          );
          rewards.push(savedR);
        }
      }

      // Evaluate live counts per segment without extra DB writes
      const prefMap = new Map<number, CommunicationPreferenceRecord>();
      for (const p of preferences) prefMap.set(Number(p.customerId), p);
      const loyaltyMap = new Map<number, LoyaltyAccountRecord>();
      for (const la of loyaltyAccounts) loyaltyMap.set(Number(la.customerId), la);

      const evaluatedSegments = segments.map((seg) => {
        const manualSet = new Set(
          segmentMemberships
            .filter((m) => Number(m.segmentId) === Number(seg.id))
            .map((m) => Number(m.customerId))
        );
        const matchingCustomerIds: number[] = [];
        for (const c of customers) {
          if (
            evaluateCustomerMatchesSegment({
              customer: c,
              segment: seg,
              loyaltyAccount: loyaltyMap.get(c.id),
              memberships: customerMemberships,
              manualMemberIds: manualSet,
              pref: prefMap.get(c.id),
            })
          ) {
            matchingCustomerIds.push(c.id);
          }
        }
        return {
          ...seg,
          memberCount: matchingCustomerIds.length,
          memberCustomerIds: matchingCustomerIds,
        };
      });

      // Hydrate QR URLs and populate verification cache
      const hydratedQrForms = qrForms.map((f) => {
        cacheQrMeta(restaurant.name, f);
        const sig = signQrFormToken(restaurantId, f.id);
        return {
          ...f,
          signature: sig,
          publicUrl: `?qr=1&restaurantId=${restaurantId}&formId=${f.id}&sig=${sig}`,
        };
      });

      const analytics = computeCrmAnalytics({
        customers,
        preferences,
        events,
        loyaltyAccounts,
        memberships: customerMemberships,
        referrals,
        feedbacks,
        campaigns,
      });

      res.json({
        customers: customers.sort((a, b) => Number(b.id) - Number(a.id)),
        consents: consents.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
        preferences,
        events: events.sort((a, b) => String(b.eventDate).localeCompare(String(a.eventDate))),
        segments: evaluatedSegments,
        segmentMemberships,
        loyaltyAccounts,
        loyaltyTransactions: loyaltyTransactions.sort((a, b) =>
          String(b.createdAt).localeCompare(String(a.createdAt))
        ),
        rewards,
        membershipPlans,
        customerMemberships,
        referrals: referrals.sort((a, b) => Number(b.id) - Number(a.id)),
        campaigns: campaigns.sort((a, b) => Number(b.id) - Number(a.id)),
        journeys,
        journeyExecutions: journeyExecutions.sort((a, b) => Number(b.id) - Number(a.id)),
        messages: messages.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
        feedbacks: feedbacks.sort((a, b) => Number(b.id) - Number(a.id)),
        activities: activities.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
        importAudits: importAudits.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
        qrForms: hydratedQrForms,
        posIntegration: posIntegrations[0] || null,
        providerStatuses,
        analytics,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load Restaurant CRM workspace.' });
    }
  }
);

// 2. Create Customer (Strict Duplicate Prevention + Explicit Unchecked Consent)
crmRouter.post(
  '/restaurants/:restaurantId/crm/customers',
  requireAuth,
  requireRole(['owner', 'manager', 'operator']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const {
        fullName,
        phone,
        email,
        preferredLanguage = 'en',
        source = 'manual',
        posCustomerRef,
        birthday,
        anniversary,
        dietaryPreferences = [],
        favouriteItems = [],
        tags = [],
        notes,
        whatsappOptIn = false,
        smsOptIn = false,
        emailOptIn = false,
        consentSource,
      } = req.body || {};

      if (!fullName || !String(fullName).trim()) {
        return res.status(400).json({ error: 'Customer full name is required.' });
      }
      if (phone && !normalizePhone(phone)) {
        return res.status(400).json({ error: 'Invalid phone number format.' });
      }
      if (email && !normalizeEmail(email)) {
        return res.status(400).json({ error: 'Invalid email address format.' });
      }

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const existingCustomers = await queryCollection<CustomerRecord>(rParent, 'customers', ownerFilter, token);

      const dup = findDuplicateCustomer(existingCustomers, { phone, email, posCustomerRef });
      if (dup) {
        return res.status(409).json({
          error: `Duplicate customer detected (matches '${dup.duplicateOf.fullName}' by ${dup.matchedBy}).`,
          duplicateCustomerId: dup.duplicateOf.id,
          matchedBy: dup.matchedBy,
        });
      }

      const validSource: CustomerRecord['source'] = [
        'qr_signup',
        'manual',
        'authorized_import',
        'pos_linked',
        'referral',
        'feedback_form',
      ].includes(source)
        ? source
        : 'manual';

      const created = await createCustomerWithIdentities({
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        idToken: token,
        fullName: String(fullName),
        phone,
        email,
        preferredLanguage,
        source: validSource,
        posCustomerRef,
        birthday,
        anniversary,
        dietaryPreferences,
        favouriteItems,
        tags,
        notes,
        whatsappOptIn: whatsappOptIn === true,
        smsOptIn: smsOptIn === true,
        emailOptIn: emailOptIn === true,
        consentSource: consentSource || `${validSource}_entry`,
      });

      res.status(201).json(created);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to create customer profile.' });
    }
  }
);

// 3. Update Customer Profile (With Duplicate Check on Updated Contact)
crmRouter.patch(
  '/restaurants/:restaurantId/crm/customers/:customerId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const customerId = Number(req.params.customerId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const existing = await getDoc<CustomerRecord>(`${rParent}/customers/${customerId}`, token);
      if (!existing) return res.status(404).json({ error: 'Customer not found.' });
      if (existing.status === 'erased') {
        return res.status(400).json({ error: 'Erased customer profiles cannot be edited.' });
      }

      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const allCustomers = await queryCollection<CustomerRecord>(rParent, 'customers', ownerFilter, token);

      const nextPhone = req.body?.phone !== undefined ? req.body.phone : existing.phone;
      const nextEmail = req.body?.email !== undefined ? req.body.email : existing.email;
      const nextPosRef =
        req.body?.posCustomerRef !== undefined ? req.body.posCustomerRef : existing.posCustomerRef;

      const dup = findDuplicateCustomer(allCustomers, {
        phone: nextPhone,
        email: nextEmail,
        posCustomerRef: nextPosRef,
        excludeCustomerId: customerId,
      });
      if (dup) {
        return res.status(409).json({
          error: `Contact details conflict with existing customer '${dup.duplicateOf.fullName}' (${dup.matchedBy}).`,
        });
      }

      const nowIso = new Date().toISOString();
      const updated = await patchDoc<CustomerRecord>(
        `${rParent}/customers/${customerId}`,
        {
          fullName: req.body?.fullName ? String(req.body.fullName).trim().slice(0, 160) : existing.fullName,
          phone: nextPhone ? String(nextPhone).trim().slice(0, 40) : null,
          normalizedPhone: normalizePhone(nextPhone),
          email: nextEmail ? String(nextEmail).trim().slice(0, 254) : null,
          normalizedEmail: normalizeEmail(nextEmail),
          preferredLanguage: ['en', 'ta', 'bilingual'].includes(req.body?.preferredLanguage)
            ? req.body.preferredLanguage
            : existing.preferredLanguage,
          posCustomerRef: nextPosRef ? String(nextPosRef).trim().slice(0, 120) : null,
          birthday: req.body?.birthday !== undefined ? req.body.birthday : existing.birthday,
          anniversary: req.body?.anniversary !== undefined ? req.body.anniversary : existing.anniversary,
          dietaryPreferences: Array.isArray(req.body?.dietaryPreferences)
            ? req.body.dietaryPreferences.slice(0, 20)
            : existing.dietaryPreferences,
          favouriteItems: Array.isArray(req.body?.favouriteItems)
            ? req.body.favouriteItems.slice(0, 20)
            : existing.favouriteItems,
          tags: Array.isArray(req.body?.tags) ? req.body.tags.slice(0, 30) : existing.tags,
          notes: req.body?.notes !== undefined ? req.body.notes : existing.notes,
          status: ['active', 'inactive'].includes(req.body?.status) ? req.body.status : existing.status,
          updatedAt: nowIso,
        },
        token
      );

      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update customer profile.' });
    }
  }
);

// 4. Explicit Consent Opt-In / Withdrawal (Append-Only Ledger)
crmRouter.post(
  '/restaurants/:restaurantId/crm/customers/:customerId/consent',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const customerId = Number(req.params.customerId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const { channel, granted, source = 'crm_owner_console', policyVersion, doNotContact } = req.body || {};
      if (!['whatsapp', 'sms', 'email'].includes(channel)) {
        return res.status(400).json({ error: 'Channel must be whatsapp, sms, or email.' });
      }
      if (typeof granted !== 'boolean') {
        return res.status(400).json({ error: 'Explicit boolean granted flag is required.' });
      }

      const customer = await getDoc<CustomerRecord>(
        `restaurants/${restaurantId}/customers/${customerId}`,
        token
      );
      if (!customer) return res.status(404).json({ error: 'Customer not found.' });

      const result = await applyChannelConsentChange({
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        idToken: token,
        customerId,
        channel,
        granted,
        source: String(source),
        policyVersion,
        doNotContact,
      });

      res.json(result);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to record consent update.' });
    }
  }
);

// 5. Authorized Customer Import (JSON / Parsed CSV) With Deduplication & Import Audit
crmRouter.post(
  '/restaurants/:restaurantId/crm/customers/import',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rows = Array.isArray(req.body?.customers) ? req.body.customers : [];
      if (rows.length === 0) {
        return res.status(400).json({ error: 'Provide an array of authorized customer records to import.' });
      }

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const existingCustomers = await queryCollection<CustomerRecord>(rParent, 'customers', ownerFilter, token);

      let importedCount = 0;
      let duplicatesSkipped = 0;

      for (const row of rows.slice(0, 100)) {
        const fullName = String(row.fullName || '').trim();
        if (!fullName) continue;
        const dup = findDuplicateCustomer(existingCustomers, {
          phone: row.phone,
          email: row.email,
          posCustomerRef: row.posCustomerRef,
        });
        if (dup) {
          duplicatesSkipped += 1;
          continue;
        }
        const created = await createCustomerWithIdentities({
          restaurantId,
          ownerUid: uid,
          actorUid: uid,
          idToken: token,
          fullName,
          phone: row.phone || null,
          email: row.email || null,
          preferredLanguage: row.preferredLanguage || 'en',
          source: 'authorized_import',
          posCustomerRef: row.posCustomerRef || null,
          tags: Array.isArray(row.tags) ? row.tags : [],
          whatsappOptIn: row.whatsappOptIn === true,
          smsOptIn: row.smsOptIn === true,
          emailOptIn: row.emailOptIn === true,
          consentSource: String(row.consentSource || 'authorized_import'),
        });
        existingCustomers.push(created.customer);
        importedCount += 1;
      }

      const auditId = nextNumericId();
      const audit = await setDoc<CustomerImportAuditRecord & { ownerUid: string }>(
        `${rParent}/customerImportAudits/${auditId}`,
        {
          id: auditId,
          restaurantId,
          ownerUid: uid,
          operationType: 'customer_import',
          actorUid: uid,
          recordsProcessed: rows.length,
          recordsLinked: importedCount,
          anonymousSkipped: 0,
          duplicatesSkipped,
          details: `Authorized import: ${importedCount} created, ${duplicatesSkipped} duplicate(s) skipped.`,
          createdAt: new Date().toISOString(),
        },
        token
      );

      res.status(201).json({ importedCount, duplicatesSkipped, audit });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Authorized customer import failed.' });
    }
  }
);

// 6. Customer Data Export (Owner-Only Privacy Portability)
crmRouter.get(
  '/restaurants/:restaurantId/crm/customers/:customerId/export',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const customerId = Number(req.params.customerId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const customer = await getDoc<CustomerRecord>(`${rParent}/customers/${customerId}`, token);
      if (!customer) return res.status(404).json({ error: 'Customer not found.' });

      const [consents, prefs, events, txs, feedbacks, messages, activities] = await Promise.all([
        queryCollection<CustomerConsentRecord>(rParent, 'customerConsents', ownerFilter, token),
        queryCollection<CommunicationPreferenceRecord>(rParent, 'communicationPreferences', ownerFilter, token),
        queryCollection<CustomerEventRecord>(rParent, 'customerEvents', ownerFilter, token),
        queryCollection<LoyaltyTransactionRecord>(rParent, 'loyaltyTransactions', ownerFilter, token),
        queryCollection<CustomerFeedbackRecord>(rParent, 'customerFeedbacks', ownerFilter, token),
        queryCollection<CustomerMessageRecord>(rParent, 'customerMessages', ownerFilter, token),
        queryCollection<CustomerActivityRecord>(rParent, 'customerActivities', ownerFilter, token),
      ]);

      const auditId = nextNumericId();
      await setDoc(
        `${rParent}/customerImportAudits/${auditId}`,
        {
          id: auditId,
          restaurantId,
          ownerUid: uid,
          operationType: 'data_export',
          actorUid: uid,
          recordsProcessed: 1,
          recordsLinked: 1,
          anonymousSkipped: 0,
          duplicatesSkipped: 0,
          details: `Exported personal CRM bundle for customer #${customerId}.`,
          createdAt: new Date().toISOString(),
        },
        token
      );

      res.json({
        exportedAt: new Date().toISOString(),
        restaurant: restaurant.name,
        customer,
        communicationPreference: prefs.find((p) => Number(p.customerId) === customerId) || null,
        consentHistory: consents.filter((c) => Number(c.customerId) === customerId),
        posEvents: events.filter((e) => Number(e.customerId) === customerId),
        loyaltyTransactions: txs.filter((t) => Number(t.customerId) === customerId),
        feedbacks: feedbacks.filter((f) => Number(f.customerId) === customerId),
        communications: messages.filter((m) => Number(m.customerId) === customerId),
        activities: activities.filter((a) => Number(a.customerId) === customerId),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Customer export failed.' });
    }
  }
);

// 7. Customer Data Erasure / Anonymisation (Owner-Only Privacy Compliance)
crmRouter.post(
  '/restaurants/:restaurantId/crm/customers/:customerId/erasure',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const customerId = Number(req.params.customerId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const existing = await getDoc<CustomerRecord>(`${rParent}/customers/${customerId}`, token);
      if (!existing) return res.status(404).json({ error: 'Customer not found.' });

      const nowIso = new Date().toISOString();
      const updated = await patchDoc<CustomerRecord>(
        `${rParent}/customers/${customerId}`,
        {
          fullName: `Erased Guest #${customerId}`,
          phone: null,
          normalizedPhone: null,
          email: null,
          normalizedEmail: null,
          posCustomerRef: null,
          birthday: null,
          anniversary: null,
          dietaryPreferences: [],
          favouriteItems: [],
          tags: ['erased'],
          notes: 'Customer PII erased under owner privacy request.',
          status: 'erased',
          erasedAt: nowIso,
          updatedAt: nowIso,
        },
        token
      );

      // Remove lookup identities so future contacts are never linked back
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const [identities, prefs] = await Promise.all([
        queryCollection<CustomerIdentityDoc>(rParent, 'customerIdentities', ownerFilter, token),
        queryCollection<CommunicationPreferenceRecord>(rParent, 'communicationPreferences', ownerFilter, token),
      ]);

      for (const iden of identities.filter((i) => Number(i.customerId) === customerId)) {
        await deleteDoc(`${rParent}/customerIdentities/${iden.id}`, token).catch(() => null);
      }

      const pref = prefs.find((p) => Number(p.customerId) === customerId);
      if (pref) {
        await patchDoc(
          `${rParent}/communicationPreferences/${pref.id}`,
          {
            whatsappOptIn: false,
            smsOptIn: false,
            emailOptIn: false,
            doNotContact: true,
            updatedAt: nowIso,
          },
          token
        );
      }

      for (const ch of ['whatsapp', 'sms', 'email'] as const) {
        const cid = nextNumericId();
        await setDoc(
          `${rParent}/customerConsents/${cid}`,
          {
            id: cid,
            restaurantId,
            ownerUid: uid,
            customerId,
            channel: ch,
            granted: false,
            source: 'privacy_erasure',
            policyVersion: CONSENT_POLICY_VERSION,
            action: 'withdrawn',
            recordedByUid: uid,
            createdAt: nowIso,
          },
          token
        );
      }

      const auditId = nextNumericId();
      await setDoc(
        `${rParent}/customerImportAudits/${auditId}`,
        {
          id: auditId,
          restaurantId,
          ownerUid: uid,
          operationType: 'data_erasure',
          actorUid: uid,
          recordsProcessed: 1,
          recordsLinked: 0,
          anonymousSkipped: 0,
          duplicatesSkipped: 0,
          details: `Erased PII & withdrew all marketing consents for customer #${customerId}.`,
          createdAt: nowIso,
        },
        token
      );

      res.json({ erased: true, customer: updated });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Customer data erasure failed.' });
    }
  }
);

// 8. Read-Only POS Customer Activity Sync (Anonymous Bills Stay Anonymous; Zero Implied Consent)
crmRouter.post(
  '/restaurants/:restaurantId/crm/pos-sync',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];

      let incomingTxns: Array<{
        externalTransactionId: string;
        customerRefId?: string | null;
        eventDate: string;
        locationName?: string | null;
        items?: Array<{ name: string; qty: number; price: number }>;
        totalAmount: number;
        status?: 'confirmed' | 'refunded' | 'cancelled';
      }> = Array.isArray(req.body?.transactions) ? req.body.transactions : [];

      let syncSourceLabel = 'authorized_pos_read_only_batch';

      // If no manual payload supplied, check read-only POS connection via GET only
      if (incomingTxns.length === 0) {
        const [posCred, posInts] = await Promise.all([
          getDoc<Record<string, any>>(`${rParent}/credentials/pos`, token).catch(() => null),
          queryCollection<Integration>(
            rParent,
            'integrations',
            [
              { field: 'ownerUid', op: 'EQUAL', value: uid },
              { field: 'provider', op: 'EQUAL', value: 'pos' },
            ],
            token
          ).catch(() => []),
        ]);
        const posInt = posInts[0];
        const baseUrl = String(posInt?.metadata?.apiBaseUrl || '').trim();
        if (!posCred || !baseUrl) {
          return res.status(409).json({
            error:
              'Paanagam POS is not connected yet. Connect your read-only POS integration or supply verified POS transactions to link.',
            code: 'POS_NOT_CONNECTED',
          });
        }
        const dec = decryptCredential<{ apiKey: string }>(
          posCred.encryptedPayload,
          posCred.iv,
          posCred.authTag
        );
        const targetUrl = `${baseUrl.replace(/\/$/, '')}/integration/localboost/v1/sales/transactions`;
        const apiRes = await fetch(targetUrl, {
          method: 'GET',
          headers: { Authorization: `Bearer ${dec.apiKey}` },
        }).catch(() => null);

        if (!apiRes || !apiRes.ok) {
          return res.status(502).json({
            error: `Read-only POS GET ${targetUrl} unavailable (${apiRes?.status || 'network error'}).`,
          });
        }
        const json: any = await apiRes.json();
        const records = Array.isArray(json.records) ? json.records : [];
        incomingTxns = records.map((rec: any) => ({
          externalTransactionId: String(rec.id || rec.transactionId || rec.billNumber || ''),
          customerRefId: rec.customerRefId || rec.customer_id || null,
          eventDate: String(rec.transactionAt || rec.createdAt || new Date().toISOString()).slice(0, 10),
          locationName: rec.branchName || null,
          items: Array.isArray(rec.items) ? rec.items : [],
          totalAmount: Number(rec.totalAmountPaise ? rec.totalAmountPaise / 100 : rec.totalAmount || 0),
          status:
            rec.status === 'refunded' || rec.status === 'cancelled' ? rec.status : 'confirmed',
        }));
        syncSourceLabel = 'paanagam_pos_readonly_get';
      }

      const [customers, existingEvents] = await Promise.all([
        queryCollection<CustomerRecord>(rParent, 'customers', ownerFilter, token),
        queryCollection<CustomerEventRecord>(rParent, 'customerEvents', ownerFilter, token).catch(() => [] as CustomerEventRecord[]),
      ]);

      const seenDedupe = new Set(existingEvents.map((e) => e.dedupeKey));
      const touchedCustomerIds = new Set<number>();

      let linkedCount = 0;
      let anonymousSkipped = 0;
      let duplicatesSkipped = 0;
      const nowIso = new Date().toISOString();

      for (const tx of incomingTxns.slice(0, 200)) {
        const extId = String(tx.externalTransactionId || '').trim();
        if (!extId) continue;
        const dedupeKey = crypto
          .createHash('sha256')
          .update(`${restaurantId}:pos_order:${extId}`)
          .digest('hex')
          .slice(0, 48);

        if (seenDedupe.has(dedupeKey)) {
          duplicatesSkipped += 1;
          continue;
        }
        seenDedupe.add(dedupeKey);

        const customerRefId = tx.customerRefId ? String(tx.customerRefId).trim() : null;
        const matchedCustomer = customerRefId
          ? customers.find(
              (c) => c.status !== 'erased' && c.posCustomerRef && c.posCustomerRef === customerRefId
            ) || null
          : null;

        const status: 'confirmed' | 'refunded' | 'cancelled' =
          tx.status === 'refunded' || tx.status === 'cancelled' ? tx.status : 'confirmed';

        const eventType: CustomerEventRecord['eventType'] =
          status === 'refunded' ? 'refund' : status === 'cancelled' ? 'cancelled' : 'pos_order';

        // Store event cleanly — anonymous POS transactions keep customerId = null and NEVER fabricate CRM profiles
        const evId = nextNumericId();
        const savedEvent = await setDoc<CustomerEventRecord & { ownerUid: string }>(
          `${rParent}/customerEvents/${evId}`,
          {
            id: evId,
            restaurantId,
            ownerUid: uid,
            customerId: matchedCustomer ? matchedCustomer.id : null,
            posCustomerRef: customerRefId,
            externalTransactionId: extId.slice(0, 160),
            eventType,
            eventDate: String(tx.eventDate || nowIso.slice(0, 10)).slice(0, 40),
            locationName: tx.locationName ? String(tx.locationName).slice(0, 160) : null,
            items: Array.isArray(tx.items) ? tx.items.slice(0, 40) : [],
            totalAmount: Number(tx.totalAmount || 0),
            status,
            dedupeKey,
            createdAt: nowIso,
          },
          token
        );
        existingEvents.push(savedEvent);

        if (matchedCustomer) {
          linkedCount += 1;
          touchedCustomerIds.add(matchedCustomer.id);
        } else {
          // Anonymous or unlinked POS transaction: kept anonymous without creating customer profile
          anonymousSkipped += 1;
        }
      }

      // Recalculate visit count, total spend & AOV for touched matched customers (excluding refunded/cancelled)
      for (const cid of touchedCustomerIds) {
        const cust = customers.find((c) => c.id === cid);
        if (!cust) continue;
        const confirmedOrders = existingEvents.filter(
          (e) => Number(e.customerId) === cid && e.status === 'confirmed' && e.eventType === 'pos_order'
        );
        const visitsCount = confirmedOrders.length;
        const totalSpend = Number(
          confirmedOrders.reduce((acc, e) => acc + Number(e.totalAmount || 0), 0).toFixed(2)
        );
        const avgOrderValue = visitsCount > 0 ? Number((totalSpend / visitsCount).toFixed(2)) : 0;
        const dates = confirmedOrders.map((e) => e.eventDate).sort();

        await patchDoc(
          `${rParent}/customers/${cid}`,
          {
            visitsCount,
            totalSpend,
            avgOrderValue,
            firstVisitAt: dates[0] || cust.firstVisitAt,
            lastVisitAt: dates[dates.length - 1] || cust.lastVisitAt,
            updatedAt: nowIso,
          },
          token
        );

        await recordCustomerActivity({
          restaurantId,
          ownerUid: uid,
          customerId: cid,
          activityType: 'pos_sync_linked',
          summary: `Synced verified POS activity (${visitsCount} confirmed order(s), ₹${totalSpend.toFixed(0)} lifetime). Marketing consent untouched.`,
          idToken: token,
        });
      }

      const auditId = nextNumericId();
      const audit = await setDoc<CustomerImportAuditRecord & { ownerUid: string }>(
        `${rParent}/customerImportAudits/${auditId}`,
        {
          id: auditId,
          restaurantId,
          ownerUid: uid,
          operationType: 'pos_customer_sync',
          actorUid: uid,
          recordsProcessed: incomingTxns.length,
          recordsLinked: linkedCount,
          anonymousSkipped,
          duplicatesSkipped,
          details: `Read-only POS sync (${syncSourceLabel}): ${linkedCount} linked, ${anonymousSkipped} anonymous kept anonymous, ${duplicatesSkipped} duplicate(s) skipped.`,
          createdAt: nowIso,
        },
        token
      );

      res.json({
        synced: true,
        linkedCount,
        anonymousSkipped,
        duplicatesSkipped,
        audit,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'POS read-only CRM sync failed.' });
    }
  }
);

// 9. Customer Groups & Segments (Create Custom Dynamic or Manual Group + Membership Toggle)
crmRouter.post(
  '/restaurants/:restaurantId/crm/segments',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const { name, description, segmentType = 'custom_dynamic', rules = {} } = req.body || {};
      if (!name || !String(name).trim()) {
        return res.status(400).json({ error: 'Group / segment name is required.' });
      }

      const id = nextNumericId();
      const slug =
        String(name)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .slice(0, 70) + `_${id}`;

      const saved = await setDoc<CustomerSegmentRecord & { ownerUid: string }>(
        `restaurants/${restaurantId}/customerSegments/${id}`,
        {
          id,
          restaurantId,
          ownerUid: uid,
          name: String(name).trim().slice(0, 120),
          slug,
          description: description ? String(description).slice(0, 400) : null,
          segmentType: segmentType === 'manual' ? 'manual' : 'custom_dynamic',
          rules: typeof rules === 'object' && rules ? rules : {},
          memberCount: 0,
          updatedAt: new Date().toISOString(),
        },
        token
      );
      res.status(201).json(saved);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to create customer group.' });
    }
  }
);

crmRouter.post(
  '/restaurants/:restaurantId/crm/segments/:segmentId/members',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const segmentId = Number(req.params.segmentId);
      const customerId = Number(req.body?.customerId);
      const action = req.body?.action === 'remove' ? 'remove' : 'add';
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const existing = await queryCollection<SegmentMembershipDoc>(
        rParent,
        'segmentMemberships',
        ownerFilter,
        token
      );
      const match = existing.find(
        (m) => Number(m.segmentId) === segmentId && Number(m.customerId) === customerId
      );

      if (action === 'remove') {
        if (match) await deleteDoc(`${rParent}/segmentMemberships/${match.id}`, token);
        return res.json({ removed: true });
      }

      if (match) return res.json(match);
      const id = nextNumericId();
      const saved = await setDoc<SegmentMembershipDoc>(
        `${rParent}/segmentMemberships/${id}`,
        {
          id,
          restaurantId,
          ownerUid: uid,
          segmentId,
          customerId,
          assignedBy: 'manual',
          createdAt: new Date().toISOString(),
        },
        token
      );
      res.status(201).json(saved);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update segment membership.' });
    }
  }
);

// 10. Loyalty Rewards Catalog & Immutable Append-Only Ledger (Earn, Redeem, Adjust, Expiry)
crmRouter.post(
  '/restaurants/:restaurantId/crm/rewards',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const { title, tamilTitle = '', pointsCost, description = '' } = req.body || {};
      if (!title || !Number(pointsCost) || Number(pointsCost) <= 0) {
        return res.status(400).json({ error: 'Reward title and positive points cost are required.' });
      }

      const id = nextNumericId();
      const saved = await setDoc<LoyaltyRewardRecord & { ownerUid: string }>(
        `restaurants/${restaurantId}/loyaltyRewards/${id}`,
        {
          id,
          restaurantId,
          ownerUid: uid,
          title: String(title).trim().slice(0, 160),
          tamilTitle: String(tamilTitle).slice(0, 200),
          pointsCost: Math.round(Number(pointsCost)),
          description: String(description).slice(0, 500),
          active: true,
          createdAt: new Date().toISOString(),
        },
        token
      );
      res.status(201).json(saved);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to create loyalty reward.' });
    }
  }
);

crmRouter.post(
  '/restaurants/:restaurantId/crm/loyalty/earn',
  requireAuth,
  requireRole(['owner', 'manager', 'operator']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const customerId = Number(req.body?.customerId);
      const points = Math.round(Number(req.body?.points || 0));
      const reason = String(req.body?.reason || 'Verified visit points earned').trim();
      const expiresAt = req.body?.expiresAt ? String(req.body.expiresAt).slice(0, 40) : null;
      if (!customerId || points <= 0) {
        return res.status(400).json({ error: 'Valid customer ID and positive points are required.' });
      }

      const result = await appendLoyaltyTransactionAndRecalc({
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        idToken: token,
        customerId,
        txType: 'earn',
        pointsDelta: points,
        reason,
        expiresAt,
        referenceId: req.body?.referenceId ? String(req.body.referenceId).slice(0, 160) : null,
      });
      res.status(201).json(result);
    } catch (error: any) {
      res.status(400).json({ error: error.message || 'Failed to credit loyalty points.' });
    }
  }
);

crmRouter.post(
  '/restaurants/:restaurantId/crm/loyalty/redeem',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const customerId = Number(req.body?.customerId);
      const rewardId = req.body?.rewardId ? Number(req.body.rewardId) : null;
      let pointsCost = Number(req.body?.points || 0);
      let reason = String(req.body?.reason || 'Reward redemption').trim();

      if (rewardId) {
        const reward = await getDoc<LoyaltyRewardRecord>(
          `restaurants/${restaurantId}/loyaltyRewards/${rewardId}`,
          token
        );
        if (!reward) return res.status(404).json({ error: 'Reward not found.' });
        pointsCost = reward.pointsCost;
        reason = `Redeemed: ${reward.title}`;
      }

      if (!customerId || pointsCost <= 0) {
        return res.status(400).json({ error: 'Customer ID and positive redemption points required.' });
      }

      const result = await appendLoyaltyTransactionAndRecalc({
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        idToken: token,
        customerId,
        txType: 'redeem',
        pointsDelta: -Math.abs(pointsCost),
        reason,
        rewardId,
      });
      res.status(201).json(result);
    } catch (error: any) {
      res.status(400).json({ error: error.message || 'Loyalty redemption failed.' });
    }
  }
);

crmRouter.post(
  '/restaurants/:restaurantId/crm/loyalty/adjust',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const customerId = Number(req.body?.customerId);
      const pointsDelta = Math.round(Number(req.body?.pointsDelta || 0));
      const txType = req.body?.txType === 'expire' ? 'expire' : 'adjust';
      const reason = String(req.body?.reason || 'Owner manual ledger adjustment').trim();
      if (!customerId || pointsDelta === 0) {
        return res.status(400).json({ error: 'Customer ID and non-zero pointsDelta are required.' });
      }

      const result = await appendLoyaltyTransactionAndRecalc({
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        idToken: token,
        customerId,
        txType,
        pointsDelta,
        reason,
      });
      res.status(201).json(result);
    } catch (error: any) {
      res.status(400).json({ error: error.message || 'Loyalty ledger adjustment failed.' });
    }
  }
);

// 11. Membership Plans & Customer Subscriptions
crmRouter.post(
  '/restaurants/:restaurantId/crm/memberships/plans',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const { name, price = 0, durationDays = 30, benefits = [] } = req.body || {};
      if (!name || Number(durationDays) <= 0) {
        return res.status(400).json({ error: 'Plan name and valid duration (days) are required.' });
      }
      const id = nextNumericId();
      const saved = await setDoc<MembershipPlanRecord & { ownerUid: string }>(
        `restaurants/${restaurantId}/membershipPlans/${id}`,
        {
          id,
          restaurantId,
          ownerUid: uid,
          name: String(name).trim().slice(0, 160),
          price: Math.max(0, Number(price)),
          durationDays: Math.round(Number(durationDays)),
          benefits: Array.isArray(benefits) ? benefits.slice(0, 20).map(String) : [],
          active: true,
          createdAt: new Date().toISOString(),
        },
        token
      );
      res.status(201).json(saved);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to create membership plan.' });
    }
  }
);

crmRouter.post(
  '/restaurants/:restaurantId/crm/memberships/assign',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const customerId = Number(req.body?.customerId);
      const planId = Number(req.body?.planId);
      const plan = await getDoc<MembershipPlanRecord>(
        `restaurants/${restaurantId}/membershipPlans/${planId}`,
        token
      );
      if (!plan) return res.status(404).json({ error: 'Membership plan not found.' });

      const now = new Date();
      const endsAt = new Date(now.getTime() + plan.durationDays * 86400000).toISOString().slice(0, 10);
      const id = nextNumericId();
      const saved = await setDoc<CustomerMembershipRecord & { ownerUid: string }>(
        `restaurants/${restaurantId}/customerMemberships/${id}`,
        {
          id,
          restaurantId,
          ownerUid: uid,
          customerId,
          planId,
          planName: plan.name,
          status: 'active',
          startsAt: now.toISOString().slice(0, 10),
          endsAt,
          createdAt: now.toISOString(),
        },
        token
      );

      await recordCustomerActivity({
        restaurantId,
        ownerUid: uid,
        customerId,
        activityType: 'membership_assigned',
        summary: `Enrolled in membership plan '${plan.name}' valid until ${endsAt}.`,
        idToken: token,
      });
      res.status(201).json(saved);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to assign membership.' });
    }
  }
);

// 12. Referrals (Strict Self-Referral & Duplicate Reward Prevention)
crmRouter.post(
  '/restaurants/:restaurantId/crm/referrals',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const referrerCustomerId = Number(req.body?.referrerCustomerId);
      const referredCustomerId = Number(req.body?.referredCustomerId);
      const referrerPoints = Math.max(0, Math.round(Number(req.body?.referrerPoints ?? 75)));
      const referredPoints = Math.max(0, Math.round(Number(req.body?.referredPoints ?? 50)));

      if (!referrerCustomerId || !referredCustomerId) {
        return res.status(400).json({ error: 'Both referrer and referred customer IDs are required.' });
      }
      if (referrerCustomerId === referredCustomerId) {
        return res.status(400).json({ error: 'Self-referral is blocked by policy.' });
      }

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const existingRefs = await queryCollection<ReferralRecord>(rParent, 'referrals', ownerFilter, token);
      if (existingRefs.some((r) => Number(r.referredCustomerId) === referredCustomerId)) {
        return res.status(409).json({
          error: 'Duplicate referral claim blocked: this guest has already been linked to a referral.',
        });
      }

      const id = nextNumericId();
      const saved = await setDoc<ReferralRecord & { ownerUid: string }>(
        `${rParent}/referrals/${id}`,
        {
          id,
          restaurantId,
          ownerUid: uid,
          referrerCustomerId,
          referredCustomerId,
          referralCode: String(req.body?.referralCode || `PAAN-${referrerCustomerId}`).slice(0, 60),
          status: 'completed',
          referrerPoints,
          referredPoints,
          rewardedAt: null,
          createdAt: new Date().toISOString(),
        },
        token
      );
      res.status(201).json(saved);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to log referral.' });
    }
  }
);

crmRouter.post(
  '/restaurants/:restaurantId/crm/referrals/:referralId/reward',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const referralId = Number(req.params.referralId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const refDoc = await getDoc<ReferralRecord>(`${rParent}/referrals/${referralId}`, token);
      if (!refDoc) return res.status(404).json({ error: 'Referral record not found.' });
      if (refDoc.status === 'rewarded' || refDoc.rewardedAt) {
        return res.status(409).json({ error: 'Referral bonus has already been credited once.' });
      }
      if (refDoc.referrerCustomerId === refDoc.referredCustomerId) {
        return res.status(400).json({ error: 'Self-referral cannot be rewarded.' });
      }

      if (refDoc.referrerPoints > 0) {
        await appendLoyaltyTransactionAndRecalc({
          restaurantId,
          ownerUid: uid,
          actorUid: uid,
          idToken: token,
          customerId: refDoc.referrerCustomerId,
          txType: 'referral_bonus',
          pointsDelta: refDoc.referrerPoints,
          reason: `Referral reward (${refDoc.referralCode})`,
          referenceId: `ref:${refDoc.id}:referrer`,
        });
      }
      if (refDoc.referredPoints > 0) {
        await appendLoyaltyTransactionAndRecalc({
          restaurantId,
          ownerUid: uid,
          actorUid: uid,
          idToken: token,
          customerId: refDoc.referredCustomerId,
          txType: 'referral_bonus',
          pointsDelta: refDoc.referredPoints,
          reason: `Welcome referral bonus (${refDoc.referralCode})`,
          referenceId: `ref:${refDoc.id}:referred`,
        });
      }

      const nowIso = new Date().toISOString();
      const updated = await patchDoc<ReferralRecord>(
        `${rParent}/referrals/${referralId}`,
        { status: 'rewarded', rewardedAt: nowIso },
        token
      );
      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to reward referral.' });
    }
  }
);

// 13. Private Customer Feedback (Kept Separate From Public Reviews; Optional Link When Approved)
crmRouter.post(
  '/restaurants/:restaurantId/crm/feedback',
  requireAuth,
  requireRole(['owner', 'manager', 'operator']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const {
        customerId = null,
        guestName,
        rating,
        category = 'Food',
        comment,
        source = 'kiosk',
      } = req.body || {};
      if (!guestName || !comment || Number(rating) < 1 || Number(rating) > 5) {
        return res.status(400).json({ error: 'Guest name, 1-5 rating, and feedback comment are required.' });
      }

      const id = nextNumericId();
      const nowIso = new Date().toISOString();
      const saved = await setDoc<CustomerFeedbackRecord & { ownerUid: string }>(
        `restaurants/${restaurantId}/customerFeedbacks/${id}`,
        {
          id,
          restaurantId,
          ownerUid: uid,
          customerId: customerId ? Number(customerId) : null,
          guestName: String(guestName).trim().slice(0, 160),
          rating: Math.round(Number(rating)),
          category: String(category).slice(0, 80),
          comment: String(comment).trim().slice(0, 4000),
          source: ['qr_form', 'kiosk', 'staff_logged'].includes(source) ? source : 'kiosk',
          resolutionStatus: 'open',
          linkedReviewId: null,
          createdAt: nowIso,
        },
        token
      );

      if (customerId) {
        await recordCustomerActivity({
          restaurantId,
          ownerUid: uid,
          customerId: Number(customerId),
          activityType: 'private_feedback_logged',
          summary: `Logged private feedback (${rating}★ — ${category}).`,
          idToken: token,
        });
      }

      res.status(201).json(saved);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to save private feedback.' });
    }
  }
);

crmRouter.patch(
  '/restaurants/:restaurantId/crm/feedback/:feedbackId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const feedbackId = Number(req.params.feedbackId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const existing = await getDoc<CustomerFeedbackRecord>(
        `${rParent}/customerFeedbacks/${feedbackId}`,
        token
      );
      if (!existing) return res.status(404).json({ error: 'Feedback not found.' });

      const resolutionStatus = ['open', 'in_review', 'resolved'].includes(req.body?.resolutionStatus)
        ? req.body.resolutionStatus
        : existing.resolutionStatus;

      let linkedReviewId = existing.linkedReviewId;
      if (req.body?.promoteToReviewsInbox === true && !linkedReviewId) {
        const revId = nextNumericId();
        const nowIso = new Date().toISOString();
        await setDoc<ReviewItem & { ownerUid: string }>(
          `${rParent}/reviews/${revId}`,
          {
            id: revId,
            restaurantId,
            ownerUid: uid,
            authorName: existing.guestName,
            rating: existing.rating,
            source: 'Paanagam QR Feedback',
            sourceReviewId: `crm_fb_${existing.id}`,
            locationName: null,
            comment: existing.comment,
            originalCommentHash: computeReviewCommentHash(existing.comment),
            reviewDate: existing.createdAt.slice(0, 10),
            sentiment: existing.rating >= 4 ? 'positive' : existing.rating === 3 ? 'neutral' : 'negative',
            topics: [existing.category],
            complaintFlag: existing.rating <= 2,
            replyDraft: '',
            replyStatus: 'none',
            workflowStatus: existing.rating <= 2 ? 'needs_attention' : 'new',
            language: detectLanguageFromText(existing.comment),
            approvedByUid: null,
            approvedAt: null,
            publishedAt: null,
            updatedAt: nowIso,
            createdAt: nowIso,
          } as any,
          token
        );
        linkedReviewId = revId;
      }

      const updated = await patchDoc<CustomerFeedbackRecord>(
        `${rParent}/customerFeedbacks/${feedbackId}`,
        { resolutionStatus, linkedReviewId },
        token
      );
      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update feedback.' });
    }
  }
);

// 14. QR Acquisition Forms + Authenticated Kiosk Direct Submit
crmRouter.post(
  '/restaurants/:restaurantId/crm/qr-forms',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const { title, formType = 'customer_signup', locationName = null } = req.body || {};
      if (!title || !String(title).trim()) {
        return res.status(400).json({ error: 'QR form title is required.' });
      }
      const validType: QrAcquisitionFormRecord['formType'] = [
        'customer_signup',
        'feedback',
        'loyalty_join',
      ].includes(formType)
        ? formType
        : 'customer_signup';

      const id = nextNumericId();
      const saved = await setDoc<QrAcquisitionFormRecord & { ownerUid: string }>(
        `restaurants/${restaurantId}/qrAcquisitionForms/${id}`,
        {
          id,
          restaurantId,
          ownerUid: uid,
          title: String(title).trim().slice(0, 160),
          formType: validType,
          locationName: locationName ? String(locationName).slice(0, 160) : null,
          policyVersion: CONSENT_POLICY_VERSION,
          active: true,
          submissionsCount: 0,
          createdAt: new Date().toISOString(),
        },
        token
      );

      cacheQrMeta(restaurant.name, saved);
      const sig = signQrFormToken(restaurantId, saved.id);
      res.status(201).json({
        ...saved,
        signature: sig,
        publicUrl: `?qr=1&restaurantId=${restaurantId}&formId=${saved.id}&sig=${sig}`,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to create QR acquisition form.' });
    }
  }
);

// 15. Owner-Approved Retention Campaigns (Live Consent Verification + Real Provider Check)
crmRouter.post(
  '/restaurants/:restaurantId/crm/campaigns',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const {
        name,
        channel = 'whatsapp',
        segmentId = null,
        language = 'bilingual',
        messageBody,
        scheduledAt = null,
      } = req.body || {};

      if (!name || !messageBody) {
        return res.status(400).json({ error: 'Campaign name and message body are required.' });
      }
      if (!['whatsapp', 'sms', 'email'].includes(channel)) {
        return res.status(400).json({ error: 'Channel must be whatsapp, sms, or email.' });
      }

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const [customers, prefs, segments, memberships, loyaltyAccounts, custMemberships] = await Promise.all([
        queryCollection<CustomerRecord>(rParent, 'customers', ownerFilter, token),
        queryCollection<CommunicationPreferenceRecord>(rParent, 'communicationPreferences', ownerFilter, token),
        queryCollection<CustomerSegmentRecord>(rParent, 'customerSegments', ownerFilter, token),
        queryCollection<SegmentMembershipDoc>(rParent, 'segmentMemberships', ownerFilter, token),
        queryCollection<LoyaltyAccountRecord>(rParent, 'loyaltyAccounts', ownerFilter, token),
        queryCollection<CustomerMembershipRecord>(rParent, 'customerMemberships', ownerFilter, token),
      ]);

      const prefMap = new Map(prefs.map((p) => [Number(p.customerId), p]));
      const loyaltyMap = new Map(loyaltyAccounts.map((a) => [Number(a.customerId), a]));
      const targetSeg = segmentId ? segments.find((s) => Number(s.id) === Number(segmentId)) : null;
      const manualIds = targetSeg
        ? new Set(
            memberships
              .filter((m) => Number(m.segmentId) === Number(targetSeg.id))
              .map((m) => Number(m.customerId))
          )
        : undefined;

      let eligibleCount = 0;
      for (const c of customers) {
        if (
          targetSeg &&
          !evaluateCustomerMatchesSegment({
            customer: c,
            segment: targetSeg,
            loyaltyAccount: loyaltyMap.get(c.id),
            memberships: custMemberships,
            manualMemberIds: manualIds,
            pref: prefMap.get(c.id),
          })
        ) {
          continue;
        }
        if (validateChannelSendEligibility(c, prefMap.get(c.id), channel).eligible) {
          eligibleCount += 1;
        }
      }

      const id = nextNumericId();
      const saved = await setDoc<CrmCampaignRecord & { ownerUid: string }>(
        `${rParent}/crmCampaigns/${id}`,
        {
          id,
          restaurantId,
          ownerUid: uid,
          name: String(name).trim().slice(0, 160),
          channel,
          segmentId: segmentId ? Number(segmentId) : null,
          language: ['en', 'ta', 'bilingual'].includes(language) ? language : 'bilingual',
          messageBody: String(messageBody).trim().slice(0, 4000),
          scheduledAt: scheduledAt ? String(scheduledAt).slice(0, 64) : null,
          version: 1,
          status: 'awaiting_approval',
          approvedVersion: null,
          approvedByUid: null,
          approvedByEmail: null,
          approvedAt: null,
          eligibleCount,
          sentCount: 0,
          failedCount: 0,
          lastSendError: null,
          updatedAt: new Date().toISOString(),
        },
        token
      );
      res.status(201).json(saved);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to create CRM campaign.' });
    }
  }
);

crmRouter.patch(
  '/restaurants/:restaurantId/crm/campaigns/:campaignId',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const campaignId = Number(req.params.campaignId);
      const token = req.idToken!;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const existing = await getDoc<CrmCampaignRecord>(`${rParent}/crmCampaigns/${campaignId}`, token);
      if (!existing) return res.status(404).json({ error: 'CRM campaign not found.' });

      const patchFields = {
        name: req.body?.name ? String(req.body.name).trim().slice(0, 160) : existing.name,
        channel: ['whatsapp', 'sms', 'email'].includes(req.body?.channel)
          ? req.body.channel
          : existing.channel,
        segmentId:
          req.body?.segmentId !== undefined
            ? req.body.segmentId
              ? Number(req.body.segmentId)
              : null
            : existing.segmentId,
        language: ['en', 'ta', 'bilingual'].includes(req.body?.language)
          ? req.body.language
          : existing.language,
        messageBody:
          req.body?.messageBody !== undefined
            ? String(req.body.messageBody).slice(0, 4000)
            : existing.messageBody,
        scheduledAt:
          req.body?.scheduledAt !== undefined ? req.body.scheduledAt : existing.scheduledAt,
      };

      const check = checkCrmCampaignEditInvalidation(existing, patchFields);
      const updated = await patchDoc<CrmCampaignRecord>(
        `${rParent}/crmCampaigns/${campaignId}`,
        {
          ...patchFields,
          version: check.nextVersion,
          status: check.changed ? 'awaiting_approval' : existing.status,
          ...(check.changed
            ? {
                approvedVersion: null,
                approvedByUid: null,
                approvedByEmail: null,
                approvedAt: null,
              }
            : {}),
          updatedAt: new Date().toISOString(),
        },
        token
      );
      res.json({
        campaign: updated,
        approvalInvalidated: check.changed && check.wasPreviouslyApproved,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update CRM campaign.' });
    }
  }
);

crmRouter.post(
  '/restaurants/:restaurantId/crm/campaigns/:campaignId/approval',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const campaignId = Number(req.params.campaignId);
      const decision = req.body?.decision === 'reject' ? 'reject' : 'approve';
      const token = req.idToken!;
      const uid = req.user!.uid;
      const email = req.user!.email || null;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const existing = await getDoc<CrmCampaignRecord>(`${rParent}/crmCampaigns/${campaignId}`, token);
      if (!existing) return res.status(404).json({ error: 'CRM campaign not found.' });

      const nowIso = new Date().toISOString();
      const updated = await patchDoc<CrmCampaignRecord>(
        `${rParent}/crmCampaigns/${campaignId}`,
        decision === 'approve'
          ? {
              status: 'approved',
              approvedVersion: existing.version,
              approvedByUid: uid,
              approvedByEmail: email,
              approvedAt: nowIso,
              lastSendError: null,
              updatedAt: nowIso,
            }
          : {
              status: 'rejected',
              approvedVersion: null,
              approvedByUid: null,
              approvedByEmail: null,
              approvedAt: null,
              updatedAt: nowIso,
            },
        token
      );
      await logCrmAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: decision === 'approve' ? 'crm.campaign_approved' : 'crm.campaign_rejected',
        entityType: 'crm_campaign',
        entityId: campaignId,
        metadata: { version: existing.version },
        idToken: token,
      });
      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to record campaign approval.' });
    }
  }
);

crmRouter.post(
  '/restaurants/:restaurantId/crm/campaigns/:campaignId/send',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const campaignId = Number(req.params.campaignId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const campaign = await getDoc<CrmCampaignRecord>(`${rParent}/crmCampaigns/${campaignId}`, token);
      if (!campaign) return res.status(404).json({ error: 'CRM campaign not found.' });

      if (campaign.status !== 'approved' || campaign.approvedVersion !== campaign.version) {
        return res.status(403).json({
          error:
            'Campaign send blocked: explicit owner approval matching the exact message version is required before delivery.',
        });
      }

      const [customers, prefs, segments, memberships, loyaltyAccounts, custMemberships, providers] =
        await Promise.all([
          queryCollection<CustomerRecord>(rParent, 'customers', ownerFilter, token),
          queryCollection<CommunicationPreferenceRecord>(rParent, 'communicationPreferences', ownerFilter, token),
          queryCollection<CustomerSegmentRecord>(rParent, 'customerSegments', ownerFilter, token),
          queryCollection<SegmentMembershipDoc>(rParent, 'segmentMemberships', ownerFilter, token),
          queryCollection<LoyaltyAccountRecord>(rParent, 'loyaltyAccounts', ownerFilter, token),
          queryCollection<CustomerMembershipRecord>(rParent, 'customerMemberships', ownerFilter, token),
          resolveMessagingProviderStatus({ restaurantId, ownerUid: uid, idToken: token }),
        ]);

      const providerInfo = providers[campaign.channel];
      if (!providerInfo.connected) {
        await patchDoc(
          `${rParent}/crmCampaigns/${campaignId}`,
          {
            status: 'send_failed',
            lastSendError: providerInfo.detail,
            updatedAt: new Date().toISOString(),
          },
          token
        );
        return res.status(409).json({
          error: providerInfo.detail,
          code: 'MESSAGING_PROVIDER_NOT_CONNECTED',
        });
      }

      // Live re-verification of segment + per-channel opt-in + DND at exact moment of send
      const prefMap = new Map(prefs.map((p) => [Number(p.customerId), p]));
      const loyaltyMap = new Map(loyaltyAccounts.map((a) => [Number(a.customerId), a]));
      const targetSeg = campaign.segmentId
        ? segments.find((s) => Number(s.id) === Number(campaign.segmentId))
        : null;
      const manualIds = targetSeg
        ? new Set(
            memberships
              .filter((m) => Number(m.segmentId) === Number(targetSeg.id))
              .map((m) => Number(m.customerId))
          )
        : undefined;

      // Decrypt WhatsApp credentials when sending WhatsApp
      let waAccessToken = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
      const waPhoneNumberId = providers.whatsapp.phoneNumberId;
      if (campaign.channel === 'whatsapp' && !waAccessToken) {
        const waCred = await getDoc<Record<string, any>>(`${rParent}/credentials/whatsapp`, token);
        if (waCred) {
          const dec = decryptCredential<{ accessToken?: string }>(
            waCred.encryptedPayload,
            waCred.iv,
            waCred.authTag
          );
          if (dec?.accessToken) waAccessToken = dec.accessToken;
        }
      }

      const nowIso = new Date().toISOString();
      let sentCount = 0;
      let failedCount = 0;
      let blockedConsentCount = 0;

      for (const c of customers) {
        if (
          targetSeg &&
          !evaluateCustomerMatchesSegment({
            customer: c,
            segment: targetSeg,
            loyaltyAccount: loyaltyMap.get(c.id),
            memberships: custMemberships,
            manualMemberIds: manualIds,
            pref: prefMap.get(c.id),
          })
        ) {
          continue;
        }

        const eligibility = validateChannelSendEligibility(c, prefMap.get(c.id), campaign.channel);
        if (!eligibility.eligible) {
          blockedConsentCount += 1;
          const mId = nextNumericId();
          await setDoc<CustomerMessageRecord & { ownerUid: string }>(
            `${rParent}/customerMessages/${mId}`,
            {
              id: mId,
              restaurantId,
              ownerUid: uid,
              customerId: c.id,
              campaignId,
              channel: campaign.channel,
              body: campaign.messageBody,
              status: 'blocked_no_consent',
              providerMessageId: null,
              errorMessage: eligibility.reason || 'Consent withdrawn or missing.',
              createdAt: nowIso,
            },
            token
          );
          continue;
        }

        if (campaign.channel === 'whatsapp' && waPhoneNumberId && waAccessToken && c.normalizedPhone) {
          const recipient = c.normalizedPhone.replace(/\D/g, '');
          const waApiVersion =
            /^v\d+\.\d+$/.test((process.env.WHATSAPP_GRAPH_API_VERSION || process.env.WHATSAPP_API_VERSION || '').trim())
              ? (process.env.WHATSAPP_GRAPH_API_VERSION || process.env.WHATSAPP_API_VERSION || '').trim()
              : 'v27.0';
          const sendRes = await fetch(
            `https://graph.facebook.com/${waApiVersion}/${encodeURIComponent(waPhoneNumberId)}/messages`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${waAccessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                messaging_product: 'whatsapp',
                to: recipient,
                type: 'text',
                text: { preview_url: false, body: campaign.messageBody.slice(0, 1024) },
              }),
            }
          ).catch(() => null);
          const sendJson: any = sendRes ? await sendRes.json().catch(() => ({})) : {};
          const msgId = nextNumericId();
          if (sendRes?.ok && sendJson?.messages?.[0]?.id) {
            sentCount += 1;
            await setDoc(
              `${rParent}/customerMessages/${msgId}`,
              {
                id: msgId,
                restaurantId,
                ownerUid: uid,
                customerId: c.id,
                campaignId,
                channel: 'whatsapp',
                body: campaign.messageBody,
                status: 'sent',
                providerMessageId: String(sendJson.messages[0].id),
                errorMessage: null,
                createdAt: nowIso,
              },
              token
            );
          } else {
            failedCount += 1;
            await setDoc(
              `${rParent}/customerMessages/${msgId}`,
              {
                id: msgId,
                restaurantId,
                ownerUid: uid,
                customerId: c.id,
                campaignId,
                channel: 'whatsapp',
                body: campaign.messageBody,
                status: 'failed',
                providerMessageId: null,
                errorMessage: String(
                  sendJson?.error?.message || `WhatsApp Cloud API HTTP ${sendRes?.status || 502}`
                ).slice(0, 500),
                createdAt: nowIso,
              },
              token
            );
          }
        }
      }

      const updatedCampaign = await patchDoc<CrmCampaignRecord>(
        `${rParent}/crmCampaigns/${campaignId}`,
        {
          status: sentCount > 0 || failedCount === 0 ? 'sent' : 'send_failed',
          sentCount,
          failedCount,
          lastSendError:
            failedCount > 0 ? `${failedCount} message(s) rejected by messaging provider.` : null,
          updatedAt: nowIso,
        },
        token
      );

      res.json({
        campaign: updatedCampaign,
        sentCount,
        failedCount,
        blockedConsentCount,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'CRM campaign send failed.' });
    }
  }
);

// 16. Customer Journeys (Prepares Recommendations Only — Never Auto-Sends)
crmRouter.post(
  '/restaurants/:restaurantId/crm/journeys',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const {
        name,
        triggerType = 'winback_30d',
        channel = 'whatsapp',
        templateCopy,
      } = req.body || {};
      if (!name || !templateCopy) {
        return res.status(400).json({ error: 'Journey name and template message are required.' });
      }

      const id = nextNumericId();
      const saved = await setDoc<CustomerJourneyRecord & { ownerUid: string }>(
        `restaurants/${restaurantId}/customerJourneys/${id}`,
        {
          id,
          restaurantId,
          ownerUid: uid,
          name: String(name).trim().slice(0, 160),
          triggerType: [
            'new_signup',
            'post_visit_feedback',
            'winback_30d',
            'loyal_milestone',
            'birthday',
            'referral_reward',
          ].includes(triggerType)
            ? triggerType
            : 'winback_30d',
          channel: ['whatsapp', 'sms', 'email'].includes(channel) ? channel : 'whatsapp',
          templateCopy: String(templateCopy).trim().slice(0, 2000),
          active: true,
          requireOwnerApproval: true, // Enforced by design — never auto-sends
          updatedAt: new Date().toISOString(),
        },
        token
      );
      res.status(201).json(saved);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to create customer journey.' });
    }
  }
);

crmRouter.post(
  '/restaurants/:restaurantId/crm/journeys/evaluate',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];
      const [journeys, customers, prefs, existingExecs] = await Promise.all([
        queryCollection<CustomerJourneyRecord>(rParent, 'customerJourneys', ownerFilter, token),
        queryCollection<CustomerRecord>(rParent, 'customers', ownerFilter, token),
        queryCollection<CommunicationPreferenceRecord>(rParent, 'communicationPreferences', ownerFilter, token),
        queryCollection<JourneyExecutionRecord>(rParent, 'journeyExecutions', ownerFilter, token),
      ]);

      const prefMap = new Map(prefs.map((p) => [Number(p.customerId), p]));
      const existingPair = new Set(existingExecs.map((e) => `${e.journeyId}:${e.customerId}`));
      const nowMs = Date.now();
      const nowIso = new Date().toISOString();
      const currentMonth = String(new Date().getUTCMonth() + 1).padStart(2, '0');
      let preparedCount = 0;

      for (const j of journeys.filter((x) => x.active)) {
        for (const c of customers.filter((x) => x.status === 'active')) {
          if (existingPair.has(`${j.id}:${c.id}`)) continue;

          const daysSinceVisit = c.lastVisitAt
            ? Math.floor((nowMs - new Date(c.lastVisitAt).getTime()) / 86400000)
            : null;
          let matched = false;
          if (j.triggerType === 'new_signup') matched = c.visitsCount <= 1;
          if (j.triggerType === 'winback_30d') matched = daysSinceVisit !== null && daysSinceVisit >= 30;
          if (j.triggerType === 'loyal_milestone') matched = c.visitsCount >= 5;
          if (j.triggerType === 'birthday') {
            matched = Boolean(c.birthday && c.birthday.split('-')[1] === currentMonth);
          }

          if (!matched) continue;
          const elig = validateChannelSendEligibility(c, prefMap.get(c.id), j.channel);
          const execId = nextNumericId();
          await setDoc<JourneyExecutionRecord & { ownerUid: string }>(
            `${rParent}/journeyExecutions/${execId}`,
            {
              id: execId,
              restaurantId,
              ownerUid: uid,
              journeyId: j.id,
              customerId: c.id,
              status: elig.eligible ? 'awaiting_owner_approval' : 'blocked_no_consent',
              recommendedMessage: j.templateCopy.replace(/\{\{name\}\}/gi, c.fullName),
              createdAt: nowIso,
            },
            token
          );
          existingPair.add(`${j.id}:${c.id}`);
          preparedCount += 1;
        }
      }

      res.json({
        preparedCount,
        note: 'Journeys prepare owner-approval recommendations only and never auto-send.',
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Journey evaluation failed.' });
    }
  }
);

crmRouter.post(
  '/restaurants/:restaurantId/crm/journey-executions/:executionId/decision',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const executionId = Number(req.params.executionId);
      const decision = req.body?.decision === 'dismiss' ? 'dismissed' : 'approved';
      const token = req.idToken!;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const updated = await patchDoc<JourneyExecutionRecord>(
        `restaurants/${restaurantId}/journeyExecutions/${executionId}`,
        { status: decision },
        token
      );
      res.json(updated);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to update journey recommendation.' });
    }
  }
);

crmRouter.post(
  '/restaurants/:restaurantId/crm/ai-insights',
  requireAuth,
  requireRole(['owner', 'manager']),
  aiRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });

      const rParent = `restaurants/${restaurantId}`;
      const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: uid }];

      const [
        customers,
        preferences,
        segments,
        loyaltyAccounts,
        customerMemberships,
        referrals,
        feedbacks,
        campaigns,
        events,
      ] = await Promise.all([
        queryCollection<CustomerRecord>(rParent, 'customers', ownerFilter, token).catch(() => []),
        queryCollection<CommunicationPreferenceRecord>(rParent, 'communicationPreferences', ownerFilter, token).catch(() => []),
        queryCollection<CustomerSegmentRecord>(rParent, 'customerSegments', ownerFilter, token).catch(() => []),
        queryCollection<LoyaltyAccountRecord>(rParent, 'loyaltyAccounts', ownerFilter, token).catch(() => []),
        queryCollection<CustomerMembershipRecord>(rParent, 'customerMemberships', ownerFilter, token).catch(() => []),
        queryCollection<ReferralRecord>(rParent, 'referrals', ownerFilter, token).catch(() => []),
        queryCollection<CustomerFeedbackRecord>(rParent, 'customerFeedbacks', ownerFilter, token).catch(() => []),
        queryCollection<CrmCampaignRecord>(rParent, 'crmCampaigns', ownerFilter, token).catch(() => []),
        queryCollection<CustomerEventRecord>(rParent, 'customerEvents', ownerFilter, token).catch(() => []),
      ]);

      const analytics = computeCrmAnalytics({
        customers,
        preferences,
        events,
        loyaltyAccounts,
        memberships: customerMemberships,
        referrals,
        feedbacks,
        campaigns,
      });

      const anonymizedFeedbackSnippets = feedbacks
        .slice(0, 20)
        .map((f) => `[${f.rating}★/${f.category}] ${redactSensitiveText(String(f.comment || '').slice(0, 180))}`);

      const segmentStats = segments.map((s) => ({
        name: s.name,
        type: s.segmentType,
        minVisits: s.rules?.minVisits ?? null,
        minTotalSpend: s.rules?.minTotalSpend ?? null,
        inactiveDays: s.rules?.inactiveDays ?? null,
      }));

      const snapshotSummary = JSON.stringify({
        restaurantName: restaurant.name,
        totalCustomers: analytics.totalCustomers,
        repeatCustomersCount: analytics.repeatCustomersCount,
        repeatCustomerRatePct: analytics.repeatCustomerRatePct,
        dormantCount: analytics.dormantCount,
        avgCustomerLifetimeValue: analytics.avgCustomerLifetimeValue,
        totalCustomerSpend: analytics.totalCustomerSpend,
        consentReach: analytics.consentReach,
        loyalty: analytics.loyalty,
        activeMembershipsCount: analytics.activeMembershipsCount,
        referralsCount: analytics.referralsCount,
        avgFeedbackRating: analytics.avgFeedbackRating,
        segmentDefinitions: segmentStats,
        anonymizedFeedbackSnippets,
      });

      const aiResult = await analyseCustomers<{
        executiveSummary: string;
        segments: Array<{ segmentName: string; insight: string; recommendedOffer: string }>;
        churnRisks: string[];
        repeatVisitDrivers: string[];
        clvOpportunities: string[];
        recommendedCampaigns: Array<{
          title: string;
          channel: string;
          targetSegment: string;
          tamilHook: string;
          englishMessage: string;
          approvalRequired: boolean;
        }>;
      }>({
        restaurantId,
        ownerUid: uid,
        idToken: token,
        moduleId: 'crm',
        agentName: 'CRM Intelligence Agent',
        promptId: 'crm_customer_insights',
        taskType: 'business_intelligence',
        systemPrompt: `You are the Paanagam Intelligence CRM Analyst.
Analyse strictly anonymized aggregate customer metrics, loyalty stats, segment counts, and scrubbed feedback themes.
Never invent metrics not present in the verified aggregate snapshot.
All recommended outbound campaigns are drafts requiring explicit owner approval (approvalRequired: true) and consent verification.
Return strict JSON with keys:
- executiveSummary (string)
- segments (array of { segmentName, insight, recommendedOffer })
- churnRisks (array of strings)
- repeatVisitDrivers (array of strings)
- clvOpportunities (array of strings)
- recommendedCampaigns (array of { title, channel, targetSegment, tamilHook, englishMessage, approvalRequired: true })`,
        userPrompt: `Verified Anonymized CRM Snapshot:\n${snapshotSummary}`,
        inputSummary: `CRM AI Insights (${analytics.totalCustomers} guests, ${analytics.repeatCustomersCount} repeat)`,
        validate: (parsed: any) => ({
          executiveSummary: String(
            parsed?.executiveSummary ||
              `Analysed ${analytics.totalCustomers} CRM profiles with ${analytics.repeatCustomersCount} repeat guests.`
          ).slice(0, 900),
          segments: Array.isArray(parsed?.segments)
            ? parsed.segments.slice(0, 6).map((s: any) => ({
                segmentName: String(s?.segmentName || 'Core Diners').slice(0, 120),
                insight: String(s?.insight || '').slice(0, 400),
                recommendedOffer: String(s?.recommendedOffer || '').slice(0, 300),
              }))
            : [],
          churnRisks: Array.isArray(parsed?.churnRisks)
            ? parsed.churnRisks.slice(0, 6).map((x: any) => String(x).slice(0, 300))
            : [],
          repeatVisitDrivers: Array.isArray(parsed?.repeatVisitDrivers)
            ? parsed.repeatVisitDrivers.slice(0, 6).map((x: any) => String(x).slice(0, 300))
            : [],
          clvOpportunities: Array.isArray(parsed?.clvOpportunities)
            ? parsed.clvOpportunities.slice(0, 6).map((x: any) => String(x).slice(0, 300))
            : [],
          recommendedCampaigns: Array.isArray(parsed?.recommendedCampaigns)
            ? parsed.recommendedCampaigns.slice(0, 4).map((c: any) => ({
                title: String(c?.title || 'Draft Retention Campaign').slice(0, 140),
                channel: String(c?.channel || 'WhatsApp').slice(0, 60),
                targetSegment: String(c?.targetSegment || 'Opted-In Guests').slice(0, 120),
                tamilHook: String(c?.tamilHook || '').slice(0, 400),
                englishMessage: String(c?.englishMessage || '').slice(0, 500),
                approvalRequired: true,
              }))
            : [],
        }),
      });

      res.json({
        ...aiResult.response,
        approvalRequired: true,
        provider: aiResult.provider,
        model: aiResult.model,
        fallbackTriggered: aiResult.fallbackStatus.fallbackTriggered,
        generatedAt: new Date().toISOString(),
      });
    } catch (error: any) {
      return handleAiRouteError(res, error, 'CRM AI Insights generation failed.');
    }
  }
);
